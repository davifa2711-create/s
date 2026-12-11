// Vento: médio (com perfil logarítmico de camada-limite) + turbulência de Dryden + rajadas discretas.
// Agente 4. Todas as saídas no referencial do MUNDO (X, Y para cima, Z), em m/s.
//
// Referências: MIL-F-8785C §3.7 e MIL-HDBK-1797 (modelo de Dryden), forma de baixa altitude.
//
// Convenções:
//  - `medio_m_s` é o vento médio (horizontal) medido na altura de referência de 6,1 m (20 ft).
//    A componente Y é descartada (vento médio horizontal).
//  - Perfil log (se `cisalhamento`): V(h) = V_ref · ln(h/z0)/ln(h_ref/z0) para h < h_ref,
//    com z0 = 0,05 m, h_ref = 6,1 m e h limitado a ≥ 0,5 m. Para h ≥ 6,1 m, V(h) = V_ref.
//  - Turbulência: eixos u (longitudinal, alinhado ao vento médio; sem vento médio → +X do mundo),
//    v (lateral horizontal, e_v = e_u × Y) e w (vertical, +Y).
//  - Rajadas discretas: amplitude vetorial no mundo, '1-cos' ou 'degrau', várias simultâneas.

import { criarRNG } from '../util/aleatorio.js';
import { cross, norm, scale } from '../util/vetor.js';

// ---------- Constantes de modelo (não estão no projeto.json) ----------
export const FT_M = 0.3048; // 1 ft = 0,3048 m
const H_REF_M = 6.1; // altura de referência do vento médio e do W20 (20 ft) [m]
const Z0_M = 0.05; // rugosidade aerodinâmica (campo aberto / grama) [m]
const H_MIN_PERFIL_M = 0.5; // abaixo disto o perfil log usa o valor de 0,5 m [m]
const H_MIN_DRYDEN_FT = 10; // menor altura usada nas fórmulas de Dryden (evita L → 0) [ft]
const H_BAIXA_FT = 1000; // limite superior da forma de baixa altitude [ft]
const H_MEDIA_FT = 2000; // a partir daqui: média/alta altitude simplificada [ft]
const L_MEDIA_FT = 1750; // escala de comprimento de média/alta altitude [ft]
const V_MIN_M_S = 1; // velocidade mínima nas escalas de tempo τ = L/V [m/s]

// ---------- Perfil do vento médio ----------

/**
 * Fator do perfil logarítmico de camada-limite: V(h)/V(6,1 m) [-].
 * fator = ln(max(h,0,5)/z0) / ln(6,1/z0) para h < 6,1 m; 1 acima.
 */
export function fatorPerfilLog(h_m) {
  if (!(h_m < H_REF_M)) return 1; // acima de 6,1 m (ou h inválido): valor de referência
  const h = Math.max(h_m, H_MIN_PERFIL_M);
  return Math.log(h / Z0_M) / Math.log(H_REF_M / Z0_M);
}

// ---------- Parâmetros de Dryden ----------

/**
 * Intensidades e escalas de Dryden (MIL-F-8785C), com h e comprimentos em ft nas fórmulas.
 *  baixa altitude (h ≤ 1000 ft):
 *    σ_w = 0,1·W20 ;  σ_u = σ_v = σ_w / (0,177 + 0,000823·h)^0,4
 *    L_w = h [ft] ;    L_u = L_v = h / (0,177 + 0,000823·h)^1,2 [ft]
 *  média/alta altitude simplificada (h ≥ 2000 ft): σ_u = σ_v = σ_w = 0,1·W20 (constante,
 *    igual ao valor de baixa altitude em 1000 ft), L_u = L_v = L_w = 1750 ft.
 *  1000–2000 ft: interpolação linear em h entre os valores de 1000 ft e de 2000 ft.
 * h é limitado a ≥ 10 ft para que L não vá a zero junto ao chão.
 * @param {number} h_m altura acima do terreno [m]
 * @param {number} W20_m_s velocidade do vento a 20 ft [m/s]
 * @returns {{sigma_m_s:number[], L_m:number[]}} [u, v, w]
 */
export function parametrosDryden(h_m, W20_m_s) {
  const hft = Math.max(Number.isFinite(h_m) ? h_m / FT_M : 0, H_MIN_DRYDEN_FT);
  const W20 = Math.max(Number.isFinite(W20_m_s) ? W20_m_s : 0, 0);
  const baixa = (hf) => {
    const k = 0.177 + 0.000823 * hf; // [-]
    const sw = 0.1 * W20; // σ_w [m/s]
    const suv = sw / Math.pow(k, 0.4); // σ_u = σ_v [m/s]
    const Luv = (hf / Math.pow(k, 1.2)) * FT_M; // [m]
    const Lw = hf * FT_M; // [m]
    return { sigma_m_s: [suv, suv, sw], L_m: [Luv, Luv, Lw] };
  };
  if (hft <= H_BAIXA_FT) return baixa(hft);
  const sAlta = 0.1 * W20; // σ constante na média/alta altitude [m/s]
  const LAlta = L_MEDIA_FT * FT_M; // [m]
  if (hft >= H_MEDIA_FT) return { sigma_m_s: [sAlta, sAlta, sAlta], L_m: [LAlta, LAlta, LAlta] };
  const b = baixa(H_BAIXA_FT);
  const f = (hft - H_BAIXA_FT) / (H_MEDIA_FT - H_BAIXA_FT); // fração de interpolação [-]
  return {
    sigma_m_s: b.sigma_m_s.map((s) => s + (sAlta - s) * f),
    L_m: b.L_m.map((L) => L + (LAlta - L) * f),
  };
}

// ---------- Discretização exata dos filtros ----------
//
// Componente u: H_u(s) ∝ 1/(1 + τ s), τ = L_u/V [s]. Processo de Gauss-Markov de 1ª ordem
//   com variância unitária; discretização exata (estável para qualquer dt/τ):
//   x[k+1] = a·x[k] + √(1 − a²)·n[k],  a = exp(−dt/τ),  n ~ N(0,1).
//   Autocorrelação R(ξ) = σ²·exp(−ξ/L) (forma de Dryden).
//
// Componentes v e w: H(s) ∝ (1 + √3 τ s)/(1 + τ s)², τ = L/V.
//   Decomposição em frações parciais: (1+√3τs)/(1+τs)² = √3/(1+τs) + (1−√3)/(1+τs)².
//   Estados: τ ẋ1 = −x1 + η,  τ ẋ2 = −x2 + x1 (cascata de dois 1ª ordem), η ruído branco de
//   intensidade q = 2τ (escolhida para Var(x1) = 1 no regime). Lyapunov: P11 = 1, P12 = P22 = 1/2.
//   Saída y = √3·x1 + (1−√3)·x2 tem Var(y) = 3 + (1−√3)²/2 + √3(1−√3) = 2  ⇒  vento = σ·y/√2.
//   Autocorrelação resultante R(ξ) = σ²·(1 − ξ/(2L))·exp(−ξ/L) (forma de Dryden).
//   Discretização exata: Φ = e^{−h/τ}·[[1,0],[h/τ,1]]; covariância do ruído discreto
//   Qd = (q/τ²)·∫0^h e^{−2s/τ}[[1, s/τ],[s/τ, s²/τ²]] ds, calculada com a função gama incompleta
//   regularizada g_n(x) = 1 − e^{−x}·Σ_{k≤n} x^k/k! (série para x pequeno, sem cancelamento).

/** g_n(x) = 1 − e^{−x}·Σ_{k=0..n} x^k/k! = P(n+1, x), estável para x pequeno. */
function gamaIncReg(n, x) {
  if (x > 1) {
    let soma = 0;
    let termo = 1;
    for (let k = 0; k <= n; k++) {
      soma += termo;
      termo *= x / (k + 1);
    }
    return 1 - Math.exp(-x) * soma;
  }
  // Série: e^{−x}·Σ_{k>n} x^k/k!
  let termo = 1;
  for (let k = 1; k <= n + 1; k++) termo *= x / k; // x^(n+1)/(n+1)!
  let soma = 0;
  for (let k = n + 1; k < n + 40; k++) {
    soma += termo;
    if (termo < 1e-17 * soma) break;
    termo *= x / (k + 1);
  }
  return Math.exp(-x) * soma;
}

/** Coeficientes da discretização exata do filtro de 2ª ordem (v, w) para passo h e τ. */
function coefSegundaOrdem(h, tau) {
  const e = Math.exp(-h / tau);
  const r = 2 / tau; // [1/s]
  const x = r * h; // [-]
  const q = 2 * tau; // intensidade do ruído (Var(x1) = 1)
  // I_n = ∫0^h s^n e^{−r s} ds = n!/r^(n+1) · g_n(x)
  const I0 = gamaIncReg(0, x) / r;
  const I1 = gamaIncReg(1, x) / (r * r);
  const I2 = (2 * gamaIncReg(2, x)) / (r * r * r);
  const Q11 = (q / (tau * tau)) * I0;
  const Q12 = (q / (tau * tau * tau)) * I1;
  const Q22 = (q / (tau * tau * tau * tau)) * I2;
  // Cholesky 2×2 de Qd
  const c11 = Math.sqrt(Math.max(Q11, 0));
  const c21 = c11 > 0 ? Q12 / c11 : 0;
  const c22 = Math.sqrt(Math.max(Q22 - c21 * c21, 0));
  return { e, hTau: h / tau, c11, c21, c22 };
}

const RAIZ3 = Math.sqrt(3);
const Y_MUNDO = [0, 1, 0];

// ---------- Classe Vento ----------

export class Vento {
  /**
   * @param {object} [op]
   * @param {number[]} [op.medio_m_s=[0,0,0]] vento médio a 6,1 m, no mundo [m/s] (Y ignorado)
   * @param {number} [op.W20_m_s=0] velocidade do vento a 20 ft para a intensidade de Dryden [m/s]
   * @param {number} [op.semente=1] semente do gerador (criarRNG)
   * @param {boolean} [op.cisalhamento=true] aplica o perfil log abaixo de 6,1 m
   */
  constructor({ medio_m_s = [0, 0, 0], W20_m_s = 0, semente = 1, cisalhamento = true } = {}) {
    this.medio_m_s = [medio_m_s[0] || 0, 0, medio_m_s[2] || 0];
    this.W20_m_s = W20_m_s || 0;
    this.cisalhamento = cisalhamento;
    this.semente = semente;
    this._rng = criarRNG(semente);
    this._t = 0;
    this.rajadas = [];

    // Eixos da turbulência no mundo
    const Vh = norm(this.medio_m_s);
    this.e_u = Vh > 1e-9 ? scale(this.medio_m_s, 1 / Vh) : [1, 0, 0];
    this.e_v = cross(this.e_u, Y_MUNDO); // horizontal, perpendicular (X → Z)
    this.e_w = [0, 1, 0];

    // Estados normalizados (variância unitária no regime), iniciados na distribuição
    // estacionária para não haver transitório.
    const n = this._rng.normal;
    this._xu = n();
    const ini2 = () => {
      const x1 = n();
      const x2 = 0.5 * x1 + Math.sqrt(0.25) * n(); // Var = 1/2, Cov(x1,x2) = 1/2
      return [x1, x2];
    };
    this._xv = ini2();
    this._xw = ini2();
    this._cache = { h: NaN, tauv: NaN, tauw: NaN, cv: null, cw: null };

    // Diagnóstico do último passo
    this.componentes = { medio: [0, 0, 0], turbulencia: [0, 0, 0], rajada: [0, 0, 0], uvw_m_s: [0, 0, 0] };
    this.dryden = { sigma_m_s: [0, 0, 0], L_m: [0, 0, 0], tau_s: [0, 0, 0] };
  }

  /** Tempo simulado acumulado [s]. */
  get t() {
    return this._t;
  }

  /** Vento médio no mundo na altura h (perfil log se cisalhamento) [m/s]. */
  medio(h_agl_m) {
    const f = this.cisalhamento ? fatorPerfilLog(h_agl_m) : 1;
    return scale(this.medio_m_s, f);
  }

  /**
   * Registra uma rajada discreta.
   * '1-cos': v(t) = A·(1 − cos(2π(t − t0)/d))/2 para t0 ≤ t ≤ t0 + d (pico A em t0 + d/2).
   * 'degrau': v(t) = A para t0 ≤ t < t0 + d (d = Infinity ou ausente → permanente).
   */
  adicionarRajada({ inicio_s, duracao_s = Infinity, amplitude_m_s, forma = '1-cos' }) {
    if (forma !== '1-cos' && forma !== 'degrau') throw new Error(`forma de rajada desconhecida: ${forma}`);
    if (forma === '1-cos' && !(duracao_s > 0 && Number.isFinite(duracao_s)))
      throw new Error('rajada 1-cos exige duracao_s finita > 0');
    this.rajadas.push({ inicio_s, duracao_s, amplitude_m_s: [...amplitude_m_s], forma });
  }

  /** Soma das rajadas discretas no instante t [m/s, mundo]. */
  rajada(t_s = this._t) {
    const r = [0, 0, 0];
    for (const g of this.rajadas) {
      const tau = t_s - g.inicio_s; // tempo desde o início [s]
      let f = 0;
      if (g.forma === '1-cos') {
        if (tau >= 0 && tau <= g.duracao_s) f = 0.5 * (1 - Math.cos((2 * Math.PI * tau) / g.duracao_s));
      } else if (tau >= 0 && tau < g.duracao_s) f = 1;
      if (f !== 0) {
        r[0] += f * g.amplitude_m_s[0];
        r[1] += f * g.amplitude_m_s[1];
        r[2] += f * g.amplitude_m_s[2];
      }
    }
    return r;
  }

  /**
   * Avança os filtros de Dryden de dt e devolve o vento total no MUNDO [m/s] no novo instante t+dt.
   * @param {number} dt passo [s]
   * @param {number} h_agl_m altura acima do terreno [m]
   * @param {number} V_ar_m_s velocidade do veículo em relação ao ar [m/s] (mínimo 1 m/s em τ = L/V)
   */
  passo(dt, h_agl_m, V_ar_m_s) {
    const h = Number.isFinite(h_agl_m) ? Math.max(h_agl_m, 0) : 0;
    const V = Math.max(Number.isFinite(V_ar_m_s) ? Math.abs(V_ar_m_s) : 0, V_MIN_M_S);
    this._t += dt;

    // Parâmetros de Dryden e escalas de tempo τ = L/V [s]
    const { sigma_m_s, L_m } = parametrosDryden(h, this.W20_m_s);
    const tau = [L_m[0] / V, L_m[1] / V, L_m[2] / V];
    this.dryden = { sigma_m_s, L_m, tau_s: tau };

    const n = this._rng.normal;
    // u: Gauss-Markov exato, a = e^{−dt/τu}
    const a = Math.exp(-dt / tau[0]);
    this._xu = a * this._xu + Math.sqrt(Math.max(1 - a * a, 0)) * n();
    // v, w: filtro de 2ª ordem exato (coeficientes em cache enquanto τ e dt não mudam)
    const c = this._cache;
    if (c.dt !== dt || c.tauv !== tau[1]) {
      c.cv = coefSegundaOrdem(dt, tau[1]);
      c.tauv = tau[1];
    }
    if (c.dt !== dt || c.tauw !== tau[2]) {
      c.cw = coefSegundaOrdem(dt, tau[2]);
      c.tauw = tau[2];
    }
    c.dt = dt;
    const avanca = (x, k) => {
      const n1 = n();
      const n2 = n();
      const x1 = k.e * x[0] + k.c11 * n1;
      const x2 = k.e * (k.hTau * x[0] + x[1]) + k.c21 * n1 + k.c22 * n2;
      x[0] = x1;
      x[1] = x2;
    };
    avanca(this._xv, c.cv);
    avanca(this._xw, c.cw);

    // Velocidades de turbulência nos eixos u, v, w [m/s]
    const uvw = [
      sigma_m_s[0] * this._xu,
      (sigma_m_s[1] / Math.SQRT2) * (RAIZ3 * this._xv[0] + (1 - RAIZ3) * this._xv[1]),
      (sigma_m_s[2] / Math.SQRT2) * (RAIZ3 * this._xw[0] + (1 - RAIZ3) * this._xw[1]),
    ];
    const turb = [0, 1, 2].map((i) => uvw[0] * this.e_u[i] + uvw[1] * this.e_v[i] + uvw[2] * this.e_w[i]);
    const med = this.medio(h);
    const raj = this.rajada(this._t);
    this.componentes = { medio: med, turbulencia: turb, rajada: raj, uvw_m_s: uvw };
    return [med[0] + turb[0] + raj[0], med[1] + turb[1] + raj[1], med[2] + turb[2] + raj[2]];
  }
}

// ---------- Verificação estatística ----------

/** Autocorrelação normalizada ρ(k) de uma série (média removida), para k = 0..kMax. */
function autocorrelacao(x, kMax) {
  const N = x.length;
  let m = 0;
  for (const v of x) m += v;
  m /= N;
  let c0 = 0;
  for (const v of x) c0 += (v - m) * (v - m);
  const r = new Float64Array(kMax + 1);
  for (let k = 0; k <= kMax; k++) {
    let s = 0;
    for (let i = 0; i + k < N; i++) s += (x[i] - m) * (x[i + k] - m);
    r[k] = s / c0;
  }
  return r;
}

/** Primeiro atraso (interpolado) em que ρ cruza o nível dado [s]. */
function atrasoCruzamento(r, nivel, dt) {
  for (let k = 1; k < r.length; k++) {
    if (r[k] <= nivel) return (k - 1 + (r[k - 1] - nivel) / (r[k - 1] - r[k])) * dt;
  }
  return NaN;
}

/**
 * Roda um Vento a altura e velocidade constantes e mede as estatísticas da turbulência.
 * Teoria (Dryden): u → ρ(ξ) = e^{−ξ/L}, cruza e^{−1} em τ = L_u/V;
 *                  v, w → ρ(ξ) = (1 − ξ/2L)e^{−ξ/L}, cruza 0,5·e^{−1} ≈ 0,184 em τ = L/V.
 * @returns {{sigma_medido_m_s:number[], sigma_teorico_m_s:number[], L_m:number[],
 *   tau_teorico_s:number[], tau_medido_s:number[], media_m_s:number[], n:number}}
 */
export function estatisticasDryden({
  W20_m_s,
  h_m,
  V_m_s,
  duracao_s = 600,
  dt = 1 / 240,
  semente = 1,
  medio_m_s = [0, 0, 0],
  decimacao = 12, // guarda 1 a cada `decimacao` amostras para a autocorrelação
} = {}) {
  const vento = new Vento({ medio_m_s, W20_m_s, semente, cisalhamento: false });
  const N = Math.round(duracao_s / dt);
  const series = [[], [], []];
  const soma = [0, 0, 0];
  const soma2 = [0, 0, 0];
  for (let k = 0; k < N; k++) {
    vento.passo(dt, h_m, V_m_s);
    const uvw = vento.componentes.uvw_m_s;
    for (let i = 0; i < 3; i++) {
      soma[i] += uvw[i];
      soma2[i] += uvw[i] * uvw[i];
      if (k % decimacao === 0) series[i].push(uvw[i]);
    }
  }
  const media = soma.map((s) => s / N);
  const sigma = soma2.map((s2, i) => Math.sqrt(Math.max(s2 / N - media[i] * media[i], 0)));
  const { sigma_m_s, L_m } = parametrosDryden(h_m, W20_m_s);
  const Vt = Math.max(V_m_s, V_MIN_M_S);
  const tauT = L_m.map((L) => L / Vt);
  const dtd = dt * decimacao;
  const tauM = [0, 1, 2].map((i) => {
    const kMax = Math.min(series[i].length - 1, Math.ceil((5 * tauT[i]) / dtd));
    const r = autocorrelacao(series[i], kMax);
    return atrasoCruzamento(r, i === 0 ? Math.exp(-1) : 0.5 * Math.exp(-1), dtd);
  });
  return {
    sigma_medido_m_s: sigma,
    sigma_teorico_m_s: sigma_m_s,
    L_m,
    tau_teorico_s: tauT,
    tau_medido_s: tauM,
    media_m_s: media,
    n: N,
  };
}
