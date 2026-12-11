// Aerodinâmica da asa (por faixas), empenagem e corpo — agente 3.
// Interface: CONTRATO.md §4.3. Forças e momentos no CORPO (x frente, y cima, z direita), em torno do CG.
//
// Convenções usadas aqui:
//   w  = velocidade do AR sobre o ponto (corpo, m/s) = −u_local + v_esteira (vem de entrada.w_ar)
//   Para uma superfície com eixo de corda x̂ e normal n (asa: n = ŷ; deriva: n = ẑ):
//     α = atan2(w·n, −w·x̂)            [rad]  (α > 0 com o ar vindo do lado −n, i.e. "de baixo" na asa)
//     d = w_plano/|w_plano|            direção do arrasto (para onde o ar vai)
//     ŝ = x̂ × n                        eixo de envergadura (asa: ẑ; deriva: −ŷ)
//     n_L = d × ŝ                      direção da sustentação (⊥ ao escoamento no plano da seção)
//   Força da faixa:  F = q·S_f·[cl·(cos α_i·n_L + sin α_i·d) + cd·d]       [N]
//     (o vetor sustentação inclinado para trás pelo ângulo induzido α_i gera o arrasto induzido)
//   Momento da faixa: M = r × F + q·S_f·c·cm·ŝ                                [N·m]
//   q = ½·ρ·|w_plano|²                                                       [Pa]

import { add, sub, scale, dot, cross, norm, clamp, forcaZero, acumular } from '../util/vetor.js';
import {
  secao, etaComando, tauComando, razaoCmComando, dcdComando, CONST_PERFIL,
} from './perfil.js';

const CACHE_CALIBRACAO = new Map();
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];

/** Constantes de modelo (não constam no projeto.json). */
export const CONST_AERO = {
  fator_clmax_comando: 0.8, // ΔCLmax_local = 0,8·ΔCL0 da superfície de comando (flap simples típico)
  fator_AR_deriva: 2.0, // alongamento efetivo da deriva = 2·h²/S (efeito placa de extremidade: casco + cauda em T)
  eta_munk: 0.7, // redução viscosa do momento de Munk para corpo rombudo (Multhopp/Hopkins, empírico)
  q_min_Pa: 1.0, // abaixo disso a faixa é ignorada nos diagnósticos (≈ 1,3 m/s)
  q_estol_Pa: 15.0, // faixas com q menor não contam para "estolada" (≈ 5 m/s)
  fracao_estolada: 0.5,
  K_beta_arrasto: 2.5, // ganho do arrasto axial da carroceria com sin²β (hipótese, ver corpo)
  beta_lim_arrasto_rad: (20 * Math.PI) / 180, // saturação do aumento em β = 20° // fração (ponderada por q·S) de faixas em pós-estol para declarar estol
};

/** Coeficientes de massa adicional de esferoide prolato (Lamb): retorna k2 − k1 (adimensional).
 *  e = √(1 − (d/L)²);  α0 = 2(1−e²)/e³·(½ln((1+e)/(1−e)) − e);  β0 = 1/e² − (1−e²)/(2e³)·ln((1+e)/(1−e))
 *  k1 = α0/(2−α0), k2 = β0/(2−β0). */
export function lambK2menosK1(L_m, d_m) {
  if (L_m <= d_m) return 0;
  const e = Math.sqrt(1 - (d_m / L_m) ** 2);
  const ln = Math.log((1 + e) / (1 - e));
  const a0 = ((2 * (1 - e * e)) / e ** 3) * (0.5 * ln - e);
  const b0 = 1 / (e * e) - ((1 - e * e) / (2 * e ** 3)) * ln;
  return b0 / (2 - b0) - a0 / (2 - a0);
}

/** Polar de referência do enunciado: CD = CD0_referencia + CL²/(π·e·AR). */
export function polarReferencia(projeto, CL) {
  const a = projeto.asa;
  return a.CD0_referencia + (CL * CL) / (Math.PI * a.oswald_e * a.alongamento);
}

/** Área de arrasto parasita (m²) por componente, em voo, e CD0 equivalente referido à área da asa. */
export function arrastoParasitaDetalhado(projeto) {
  const a = projeto.asa, e = projeto.empenagem, c = projeto.corpo;
  const cd0 = a.perfil.cd0_perfil;
  const comp = {
    asa_perfil_m2: cd0 * a.area_m2, // cd0_perfil·S
    empenagem_horizontal_m2: cd0 * e.horizontal.area_m2, // mesma cd0 de perfil
    empenagem_vertical_m2: cd0 * e.vertical.area_m2,
    corpo_frontal_m2: c.Cd_frontal * c.area_frontal_m2, // Cd·A da carroceria
    extras_voo_m2: c.CdA_extra_voo_m2, // braços, cubos, rodas expostas
  };
  const total = Object.values(comp).reduce((s, v) => s + v, 0);
  const S = a.area_m2;
  const CD0_por_componente = Object.fromEntries(Object.entries(comp).map(([k, v]) => [k.replace('_m2', ''), v / S]));
  return {
    componentes_m2: comp,
    CD0_por_componente,
    total_m2: total,
    area_referencia_m2: S,
    CD0_equivalente: total / S,
    CD0_referencia_projeto: a.CD0_referencia,
    razao_sobre_referencia: total / S / a.CD0_referencia,
  };
}

/**
 * Resolve o coeficiente global de sustentação C de uma superfície por linha sustentadora simplificada:
 *   C = Σ w_j·cl_j(α_j − k·C),   w_j = q_j·S_j/Σ q·S,   k = φ/(π·e·AR)    [adimensional]
 * Em regime linear dá C = a2d(α−α0)/(1 + a2d·k) (inclinação 3D). g(C) = C − F(C) é monotônica para
 * o modelo de seção usado (k·|dcl/dα| < 1), logo há raiz única: Newton com salvaguarda por bisseção.
 */
function resolverC(faixas, k) {
  let somaW = 0;
  for (const f of faixas) somaW += f.qS;
  if (somaW <= 0) return 0;
  const F = (C) => {
    let s = 0;
    for (const f of faixas) s += f.qS * secao(f.alfa_geo - k * C, f.par).cl;
    return s / somaW;
  };
  let lo = -4, hi = 4;
  // chute linear
  let C = 0;
  {
    let s = 0;
    for (const f of faixas) {
      const al = f.alfa_geo - f.par.alfa0 + f.par.dAlfa;
      s += f.qS * f.par.a * al;
    }
    C = clamp(s / somaW / (1 + faixas[0].par.a * k), -2, 2);
  }
  for (let it = 0; it < 60; it++) {
    const g = C - F(C);
    if (Math.abs(g) < 1e-9) break;
    if (g > 0) hi = C; else lo = C;
    const h = 1e-6;
    const dg = (C + h - F(C + h) - g) / h;
    let Cn = dg > 1e-6 ? C - g / dg : NaN;
    if (!(Cn > lo && Cn < hi)) Cn = 0.5 * (lo + hi);
    if (hi - lo < 1e-10) { C = Cn; break; }
    C = Cn;
  }
  return C;
}

/**
 * Calcula forças de um conjunto de faixas de uma superfície.
 * @param faixas [{ r (corpo rel. CG), S (m²), c (m), par (parâmetros de seção sem alfa_geo) }]
 * @param n      normal da superfície (ŷ asa/EH, ẑ deriva)
 * @param incid  incidência (rad)
 * @param k      fator induzido φ/(π e AR)
 * @param eps    ângulo de downwash extra (rad) — gira o escoamento local
 */
function calcularSuperficie(faixas, n, incid, k, eps, w_ar, rho) {
  const sEixo = cross(X, n); // eixo de envergadura ŝ = x̂ × n
  const acc = forcaZero();
  const vivas = [];
  for (const f of faixas) {
    const w = w_ar(f.r);
    const wc = dot(w, X), wn = dot(w, n);
    const V2 = wc * wc + wn * wn; // |w_plano|² [m²/s²]
    const q = 0.5 * rho * V2; // [Pa]
    f.q = q;
    f.qS = q * f.S;
    if (V2 < 1e-12) { f.alfa_geo = 0; f.d = null; continue; }
    const Vp = Math.sqrt(V2);
    f.d = add(scale(X, wc / Vp), scale(n, wn / Vp)); // direção do ar (= arrasto)
    f.alfa_geo = Math.atan2(wn, -wc) + incid - eps; // α geométrico local com incidência e downwash [rad]
    vivas.push(f);
  }
  const C = vivas.length ? resolverC(vivas, k) : 0;
  const ai = k * C; // ângulo induzido (uniforme) [rad]
  let sumQS = 0, sumL = 0, sumD = 0, sumEstol = 0, sumQSestol = 0;
  for (const f of faixas) {
    if (!f.d) { f.coef = { cl: 0, cd: 0, cm: 0, estol: 0, alfa: 0 }; continue; }
    const co = secao(f.alfa_geo - ai, f.par);
    co.alfa = f.alfa_geo - ai;
    f.coef = co;
    // a direção de sustentação é perpendicular ao escoamento girado pelo downwash eps e pelo induzido ai
    const nL0 = cross(f.d, sEixo);
    const ang = ai + eps;
    const cA = Math.cos(ang), sA = Math.sin(ang);
    // escoamento efetivo d_e = cos·d − sin·n_L0 ; sustentação efetiva n_Le = cos·n_L0 + sin·d
    const dE = add(scale(f.d, cA), scale(nL0, -sA));
    const nLe = add(scale(nL0, cA), scale(f.d, sA));
    // F = q·S·(cl·n_Le + cd·d_e)  [N]
    const F = add(scale(nLe, f.qS * co.cl), scale(dE, f.qS * co.cd));
    acumular(acc, F, f.r);
    // momento de arfagem da seção q·S·c·cm·ŝ  [N·m]
    const Mc = scale(sEixo, f.qS * f.c * co.cm);
    acc.M[0] += Mc[0]; acc.M[1] += Mc[1]; acc.M[2] += Mc[2];
    sumQS += f.qS;
    sumL += dot(F, nL0);
    sumD += dot(F, f.d);
    if (f.q >= CONST_AERO.q_estol_Pa) {
      sumQSestol += f.qS;
      if (co.estol > 0) sumEstol += f.qS;
    }
  }
  return {
    ...acc, C, alfa_ind: ai, sumQS,
    CL: sumQS > 0 ? sumL / sumQS : 0,
    CD: sumQS > 0 ? sumD / sumQS : 0,
    fracEstol: sumQSestol > 0 ? sumEstol / sumQSestol : 0,
  };
}

export class Aerodinamica {
  /**
   * @param projeto  objeto de projeto.json
   * @param cg_O_m   CG relativo a O (m)
   * @param opcoes   { asa=true, empenagem=true, corpo=true } — permite isolar componentes (testes)
   */
  constructor(projeto, cg_O_m = [0, 0, 0], opcoes = {}) {
    this.projeto = projeto;
    this.cg = cg_O_m.slice();
    this.usar = { asa: true, empenagem: true, corpo: true, ...opcoes };
    const A = projeto.asa, P = A.perfil;
    this.S = A.area_m2; // [m²]
    this.b = A.envergadura_m; // [m]
    this.c = A.area_m2 / A.envergadura_m; // corda da asa retangular equivalente [m]
    this.AR = A.alongamento;
    this.e = A.oswald_e;
    this.a2d = P.inclinacao_2d_por_rad; // [1/rad]
    // inclinação 3D esperada a = a2d/(1 + a2d/(π e AR))  [1/rad]
    this.a3d = this.a2d / (1 + this.a2d / (Math.PI * this.e * this.AR));
    this.tauFlap = tauComando(A.flap.fracao_corda);
    this.tauAil = tauComando(A.aileron.fracao_corda);
    this.cmFlap = razaoCmComando(A.flap.fracao_corda);
    this.cmAil = razaoCmComando(A.aileron.fracao_corda);
    this.N = A.numero_faixas;
    // Calibração: clmax local limpo e efetividade de flap para reproduzir CLmax_limpo e CLmax_flaps 3D.
    // (cache por geometria da asa: a calibração custa ~0,1 s)
    const chave = JSON.stringify(A);
    const cal = CACHE_CALIBRACAO.get(chave);
    if (cal) { this.clmaxLocal = cal.clmaxLocal; this.kFlap = cal.kFlap; } else {
      this.clmaxLocal = A.CLmax_limpo;
      this.kFlap = 1;
      this._calibrar();
      CACHE_CALIBRACAO.set(chave, { clmaxLocal: this.clmaxLocal, kFlap: this.kFlap });
    }

    // Empenagem horizontal (2 faixas: esquerda/direita)
    const H = projeto.empenagem.horizontal, V = projeto.empenagem.vertical;
    this.H = { ...H, AR: H.envergadura_m ** 2 / H.area_m2, c: H.area_m2 / H.envergadura_m,
      tau: tauComando(H.fracao_corda_profundor), cmR: razaoCmComando(H.fracao_corda_profundor) };
    this.H.k = 1 / (Math.PI * this.e * this.H.AR);
    // Deriva (2 faixas ao longo da altura)
    this.V = { ...V, AR: (CONST_AERO.fator_AR_deriva * V.altura_m ** 2) / V.area_m2, c: V.area_m2 / V.altura_m,
      tau: tauComando(V.fracao_corda_leme), cmR: razaoCmComando(V.fracao_corda_leme) };
    this.V.k = 1 / (Math.PI * this.e * this.V.AR);

    // Corpo
    const C = projeto.corpo, G = projeto.geometria;
    const d_eq = Math.sqrt((4 * C.area_frontal_m2) / Math.PI); // diâmetro equivalente [m]
    this.k2k1 = lambK2menosK1(G.comprimento_m, d_eq);
    // constante de Munk K·Vol [m³]: M = K·Vol·ρ·(produto de componentes de velocidade)
    this.munkKV = this.k2k1 * CONST_AERO.eta_munk * C.volume_m3;
    // grades de pontos do corpo (posição de projeto, relativo a O)
    const L = G.comprimento_m, W = G.largura_m;
    this.ptsLateral = [-0.375, -0.125, 0.125, 0.375].map((f) => [f * L, 0, 0]);
    this.ptsPlanta = [];
    for (const fx of [-0.375, -0.125, 0.125, 0.375]) for (const fz of [-1 / 3, 0, 1 / 3]) this.ptsPlanta.push([fx * L, 0, fz * W]);
  }

  /** Parâmetros de seção para uma faixa da asa com os comandos dados. */
  _parAsa(zNom, flap, aileron) {
    const A = this.projeto.asa, P = A.perfil;
    const meia = this.b / 2;
    const fr = Math.abs(zNom) / meia; // posição relativa na semi-envergadura (0 raiz .. 1 ponta)
    let dcl0 = 0, dcd = 0, dcm = 0;
    if (fr <= A.flap.fracao_envergadura_interna && flap > 0) {
      // ΔCL0 = a2d·τ·η(δ)·δ·k_flap  (k_flap calibrado para o CLmax_flaps do projeto)
      dcl0 = this.a2d * this.tauFlap * etaComando(flap) * flap * this.kFlap;
      dcd = dcdComando(A.flap.fracao_corda, flap);
      dcm = this.cmFlap * dcl0;
    }
    if (fr >= 1 - A.aileron.fracao_envergadura_externa && aileron !== 0) {
      // aileron > 0: esquerdo (z<0) desce (+Δcl), direito (z>0) sobe (−Δcl) → Mx > 0
      const dAil = zNom < 0 ? aileron : -aileron;
      const d1 = this.a2d * this.tauAil * etaComando(Math.abs(dAil)) * dAil;
      dcl0 += d1;
      dcd += dcdComando(A.aileron.fracao_corda, dAil);
      dcm += this.cmAil * d1;
    }
    const fC = CONST_AERO.fator_clmax_comando;
    return {
      a: this.a2d, alfa0: P.alfa0_limpo_rad, dAlfa: dcl0 / this.a2d,
      clmax: this.clmaxLocal + fC * Math.max(0, dcl0),
      clmin: -0.8 * this.clmaxLocal + fC * Math.min(0, dcl0),
      cd0: P.cd0_perfil, dcd, cm0: P.cm0, dcm,
    };
  }

  /** Faixas da asa para uma dada abertura (0..1). Envergadura e área efetivas ∝ abertura. */
  _faixasAsa(abertura, flap, aileron) {
    const A = this.projeto.asa;
    const N = this.N, b = this.b;
    const xqc = A.x_bordo_ataque_m - this.c / 4; // quarto de corda [m, rel. O]
    const lista = [];
    for (let i = 0; i < N; i++) {
      const zNom = -b / 2 + ((i + 0.5) * b) / N; // posição de projeto (asa aberta) [m]
      const z = zNom * abertura; // posição efetiva
      const S = (this.c * b * abertura) / N; // área efetiva da faixa [m²]
      lista.push({
        r: sub([xqc, A.y_m, z], this.cg), S, c: this.c, zNom,
        par: this._parAsa(zNom, flap, aileron),
      });
    }
    return lista;
  }

  /** CL da asa isolada em escoamento uniforme (sem efeito solo) — usado na calibração. */
  _CLasaUniforme(alfa_rad, flap) {
    const w = [-Math.cos(alfa_rad), Math.sin(alfa_rad), 0];
    const f = this._faixasAsa(1, flap, 0);
    const r = calcularSuperficie(f, Y, this.projeto.asa.incidencia_rad, 1 / (Math.PI * this.e * this.AR), 0, () => w, 2);
    return r.CL;
  }

  /** CLmax 3D (busca em α corpo). */
  CLmax3D(flap) {
    let best = -Infinity, aBest = 0;
    for (let a = 0; a <= 0.6; a += 0.01) {
      const c = this._CLasaUniforme(a, flap);
      if (c > best) { best = c; aBest = a; }
    }
    // refino por seção áurea em [aBest−0,01, aBest+0,01]
    let lo = aBest - 0.01, hi = aBest + 0.01;
    const gr = (Math.sqrt(5) - 1) / 2;
    for (let i = 0; i < 30; i++) {
      const m1 = hi - gr * (hi - lo), m2 = lo + gr * (hi - lo);
      if (this._CLasaUniforme(m1, flap) > this._CLasaUniforme(m2, flap)) hi = m2; else lo = m1;
    }
    const a = 0.5 * (lo + hi);
    return { CLmax: Math.max(best, this._CLasaUniforme(a, flap)), alfa_rad: a };
  }

  _calibrar() {
    const A = this.projeto.asa;
    // 1) clmax local limpo: bisseção para CLmax3D(0) = CLmax_limpo
    let lo = 0.5 * A.CLmax_limpo, hi = 1.5 * A.CLmax_limpo;
    for (let i = 0; i < 30; i++) {
      this.clmaxLocal = 0.5 * (lo + hi);
      if (this.CLmax3D(0).CLmax > A.CLmax_limpo) hi = this.clmaxLocal; else lo = this.clmaxLocal;
    }
    this.clmaxLocal = 0.5 * (lo + hi);
    // 2) efetividade de flap: bisseção para CLmax3D(δmax) = CLmax_flaps
    lo = 0; hi = 3;
    for (let i = 0; i < 30; i++) {
      this.kFlap = 0.5 * (lo + hi);
      if (this.CLmax3D(A.flap.deflexao_max_rad).CLmax > A.CLmax_flaps) hi = this.kFlap; else lo = this.kFlap;
    }
    this.kFlap = 0.5 * (lo + hi);
  }

  /** CLmax atual (projeto), interpolado linearmente com a deflexão de flap. */
  CLmaxAtual(flap_rad) {
    const A = this.projeto.asa;
    const f = clamp(flap_rad / A.flap.deflexao_max_rad, 0, 1);
    return A.CLmax_limpo + (A.CLmax_flaps - A.CLmax_limpo) * f;
  }

  calcular(entrada) {
    const pj = this.projeto, A = pj.asa;
    const rho = entrada.rho ?? pj.constantes.rho0;
    const w_ar = entrada.w_ar;
    const abertura = clamp(entrada.abertura_asa ?? 1, 0, 1);
    const flap = clamp(entrada.flap_rad ?? 0, 0, A.flap.deflexao_max_rad);
    const ail = clamp(entrada.aileron_rad ?? 0, -A.aileron.deflexao_max_rad, A.aileron.deflexao_max_rad);
    const H = this.H, Vt = this.V;
    const prof = clamp(entrada.profundor_rad ?? 0, -H.deflexao_max_rad, H.deflexao_max_rad);
    const leme = clamp(entrada.leme_rad ?? 0, -Vt.deflexao_max_rad, Vt.deflexao_max_rad);
    const h = entrada.h_solo_m ?? Infinity;

    const tot = forcaZero();
    const somar = (r) => {
      for (let i = 0; i < 3; i++) { tot.F[i] += r.F[i]; tot.M[i] += r.M[i]; }
    };

    // Vento relativo no CG (sem esteira se fornecido): u = velocidade do carro relativa ao ar
    const u = entrada.u_ar_cg ? entrada.u_ar_cg.slice() : scale(w_ar([0, 0, 0]), -1);
    const Vcg = norm(u);
    const alfa = Math.atan2(-u[1], u[0]); // [rad]
    const beta = Vcg > 1e-9 ? Math.asin(clamp(u[2] / Vcg, -1, 1)) : 0; // [rad]
    const qcg = 0.5 * rho * Vcg * Vcg; // [Pa]

    // ---------------- Asa ----------------
    let asa = null, phi = 1, CL_asa = 0;
    const faixasOut = [];
    if (this.usar.asa && abertura > 1e-3) {
      const bEf = this.b * abertura; // envergadura efetiva [m]
      const ARef = this.AR * abertura; // AR efetivo = b²s²/(S s)
      // Efeito solo (McCormick): φ = (16h/b)²/(1 + (16h/b)²) multiplica o induzido
      const x16 = (16 * Math.max(h, 0)) / bEf;
      phi = Number.isFinite(h) ? (x16 * x16) / (1 + x16 * x16) : 1;
      const k = phi / (Math.PI * this.e * ARef);
      const fx = this._faixasAsa(abertura, flap, ail);
      asa = calcularSuperficie(fx, Y, A.incidencia_rad, k, 0, w_ar, rho);
      somar(asa);
      CL_asa = asa.CL;
      for (const f of fx) {
        faixasOut.push({ y_corpo: f.r[2], z_m: f.r[2], alfa: f.coef.alfa, cl: f.coef.cl, cd: f.coef.cd, q_Pa: f.q,
          estol: f.coef.estol });
      }
      asa.ARef = ARef;
    }

    // ---------------- Empenagem ----------------
    let eh = null, ev = null, eps = 0;
    if (this.usar.empenagem) {
      // downwash na cauda: ε = 2·CL_ref/(π·AR)·φ  [rad] (sem atraso; contrato não passa dt).
      // CL_ref = sustentação real da asa referida à área NOMINAL S (= CL_asa·abertura, pois a área efetiva
      // é S·abertura) e AR nominal: equivale a ε = 2·L/(π·q·b²). Vai a zero suavemente com a abertura
      // (sem divisão por AR_efetivo → 0) e coincide com 2·CL/(π·AR) com a asa aberta.
      if (asa) eps = ((2 * CL_asa * abertura) / (Math.PI * this.AR)) * phi;
      // profundor > 0 → bordo de fuga para baixo → +ΔCL na cauda → Mz < 0
      const dclE = this.a2d * H.tau * etaComando(Math.abs(prof)) * prof;
      const fC = CONST_AERO.fator_clmax_comando;
      const parH = {
        a: this.a2d, alfa0: 0, dAlfa: dclE / this.a2d,
        clmax: A.CLmax_limpo + fC * Math.max(0, dclE), clmin: -A.CLmax_limpo + fC * Math.min(0, dclE),
        cd0: A.perfil.cd0_perfil, dcd: dcdComando(H.fracao_corda_profundor, prof), cm0: 0, dcm: H.cmR * dclE,
      };
      const fH = [-1, 1].map((sg) => ({
        r: sub([H.x_quarto_corda_m, H.y_m, (sg * H.envergadura_m) / 4], this.cg), S: H.area_m2 / 2, c: H.c, par: parH,
      }));
      eh = calcularSuperficie(fH, Y, H.incidencia_rad, H.k, eps, w_ar, rho);
      somar(eh);
      // Deriva: normal ẑ; leme > 0 → força +z na cauda → My > 0 (nariz para a esquerda)
      const dclL = this.a2d * Vt.tau * etaComando(Math.abs(leme)) * leme;
      const parV = {
        a: this.a2d, alfa0: 0, dAlfa: dclL / this.a2d,
        clmax: A.CLmax_limpo + fC * Math.max(0, dclL), clmin: -A.CLmax_limpo + fC * Math.min(0, dclL),
        cd0: A.perfil.cd0_perfil, dcd: dcdComando(Vt.fracao_corda_leme, leme), cm0: 0, dcm: Vt.cmR * dclL,
      };
      const fV = [-1, 1].map((sg) => ({
        r: sub([Vt.x_quarto_corda_m, Vt.y_m + (sg * Vt.altura_m) / 4, 0], this.cg), S: Vt.area_m2 / 2, c: Vt.c, par: parV,
      }));
      ev = calcularSuperficie(fV, Z, 0, Vt.k, 0, w_ar, rho);
      somar(ev);
    }

    // ---------------- Corpo ----------------
    let corpo = null;
    if (this.usar.corpo) {
      const C = pj.corpo;
      corpo = forcaZero();
      // Arrasto frontal no ponto O: F_x = ½ρ·CdA_x·|w_x|·w_x  [N], CdA_x = Cd·A + CdA_extra·abertura [m²]
      // Nota: CdA_extra_voo (braços, cubos, rodas expostas em voo) é escalado pela abertura da ASA, que o
      // contrato manda usar como único sinal de "modo voo" (este módulo não recebe a abertura dos braços).
      // Aproximação: na transição real braços e asa abrem com tempos diferentes (6 s e 8 s).
      const rO = scale(this.cg, -1);
      const wO = w_ar(rO);
      // Aumento do arrasto axial com a derrapagem β (vento cruzado) típico de carrocerias de automóvel:
      //   Cd_x(β) = Cd_frontal·(1 + K_β·min(sin²β, sin²β_lim)),  K_β = 2,5, β_lim = 20°
      // Hipótese de modelo baseada em ensaios de túnel de carros de passeio (Hucho, "Aerodynamics of Road
      // Vehicles": Cd cresce ~20–40 % entre 0° e 15–20° de guinada e satura depois). sin²β = w_z²/(w_x²+w_z²)
      // no plano horizontal do corpo. A força lateral continua vindo do fluxo cruzado (Cd_lateral) abaixo.
      const wxz2 = wO[0] * wO[0] + wO[2] * wO[2];
      const s2b = wxz2 > 1e-12 ? (wO[2] * wO[2]) / wxz2 : 0;
      const fatorBeta = 1 + CONST_AERO.K_beta_arrasto * Math.min(s2b, Math.sin(CONST_AERO.beta_lim_arrasto_rad) ** 2);
      const CdAx = C.Cd_frontal * C.area_frontal_m2 * fatorBeta + C.CdA_extra_voo_m2 * abertura;
      acumular(corpo, [0.5 * rho * CdAx * Math.abs(wO[0]) * wO[0], 0, 0], rO);
      // Fluxo cruzado lateral (4 pontos ao longo de x): F_z = ½ρ·Cd_lat·(A_lat/4)·|w_z|·w_z
      for (const p of this.ptsLateral) {
        const r = sub(p, this.cg), w = w_ar(r);
        acumular(corpo, [0, 0, 0.5 * rho * C.Cd_lateral * (C.area_lateral_m2 / 4) * Math.abs(w[2]) * w[2]], r);
      }
      // Fluxo cruzado vertical (grade 4×3 na planta; capta a esteira dos rotores sobre o teto):
      // F_y = ½ρ·Cd_vert·(A_planta/12)·|w_y|·w_y
      const nP = this.ptsPlanta.length;
      for (const p of this.ptsPlanta) {
        const r = sub(p, this.cg), w = w_ar(r);
        acumular(corpo, [0, 0.5 * rho * C.Cd_vertical * (C.area_planta_m2 / nP) * Math.abs(w[1]) * w[1], 0], r);
      }
      // Momento de Munk (instável), com u no CG: Mz = −K·Vol·ρ·u_x·u_y (= q·K·Vol·sin2α no plano x-y),
      // My = +K·Vol·ρ·u_x·u_z  [N·m]; K = (k2 − k1)·η_munk
      corpo.M[2] += -this.munkKV * rho * u[0] * u[1];
      corpo.M[1] += this.munkKV * rho * u[0] * u[2];
      somar(corpo);
    }

    // ---------------- Diagnósticos ----------------
    let L_N, D_N;
    if (Vcg > 0.1) {
      const uh = scale(u, 1 / Vcg);
      D_N = -dot(tot.F, uh); // arrasto ao longo do vento relativo [N]
      let lDir = cross(Z, uh); // ⊥ ao vento, no sentido "para cima" do corpo
      const nl = norm(lDir);
      lDir = nl > 1e-9 ? scale(lDir, 1 / nl) : Y;
      L_N = dot(tot.F, lDir);
    } else {
      L_N = tot.F[1];
      D_N = -tot.F[0];
    }
    const CLmaxAt = this.CLmaxAtual(flap);
    let alfaMax = 0, temFaixa = false;
    for (const f of faixasOut) {
      if (f.q_Pa >= CONST_AERO.q_min_Pa && (!temFaixa || f.alfa > alfaMax)) { alfaMax = f.alfa; temFaixa = true; }
    }
    const asaAtiva = asa && asa.sumQS > 0;
    return {
      F: tot.F, M: tot.M, L_N, D_N,
      alfa_rad: alfa, beta_rad: beta,
      alfa_max_faixa_rad: alfaMax,
      CL_asa,
      CD_total: qcg > 1e-6 ? D_N / (qcg * this.S) : 0,
      margem_estol: asaAtiva ? 1 - CL_asa / CLmaxAt : 1,
      estolada: asaAtiva ? asa.fracEstol >= CONST_AERO.fracao_estolada : false,
      fracao_estolada: asaAtiva ? asa.fracEstol : 0,
      CLmax_atual: CLmaxAt,
      alfa_induzido_rad: asa ? asa.alfa_ind : 0,
      phi_solo: phi,
      downwash_rad: eps,
      faixas: faixasOut,
      componentes: {
        asa: asa ? { F: asa.F, M: asa.M, CL: asa.CL, CD: asa.CD } : null,
        empenagem_horizontal: eh ? { F: eh.F, M: eh.M, CL: eh.CL } : null,
        empenagem_vertical: ev ? { F: ev.F, M: ev.M, CL: ev.CL } : null,
        corpo: corpo ? { F: corpo.F, M: corpo.M } : null,
      },
    };
  }
}

export { CONST_PERFIL };
