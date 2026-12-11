// Rotor + motor elétrico + inclinação + braço dobrável + falha + esteira (agente 2).
// Ver CONTRATO.md seção 4.2. Unidades SI. Vetores no CORPO (x frente, y cima, z direita).
//
// Resumo do modelo
// ----------------
// • Indução: teoria do momento com fluxo combinado (Glauert),
//     v_i = T / (2ρA·√(V_x² + (V_z + v_i)²))      [m/s]
//   V_z = componente axial da velocidade do CUBO relativa ao ar (> 0 = rotor avança ao longo do eixo,
//   o ar entra pelo lado de cima do disco); V_x = módulo da componente no plano do disco.
//   Descida axial em anéis de vórtice (−2·v_h < V_z < 0): polinômio empírico de Johnson/Leishman.
// • Potência de eixo: P = T·V_z + κ·T·v_i + P_perfil   (κ só nas perdas induzidas; T·V_z é potência útil),
//     P_perfil = (σ·Cd0/8)·ρ·A·(ΩR)³·(1 + 4,65·μ²)   [W]
// • Rotor de passo fixo e rotação variável: (ΩR)² = T/(C_T·ρ·A) + (V_z⁺/tan θ_ef)², θ_ef calibrado p/ η_cruzeiro.
// • Motor: atraso de 1ª ordem (τ) no empuxo/potência, saturação em P_eixo ≤ Pmax_eixo_W e
//   P_eletrica ≤ P_max_disponivel_W; η(carga) suave.
// • Efeito solo Cheeseman–Bennett, força H no plano, torque de reação, esteira para a aerodinâmica.

import { add, sub, scale, dot, norm, cross, clamp, lerp } from '../util/vetor.js';

// ---------------- Constantes de MODELO (não são parâmetros do veículo) ----------------

/** Coeficientes do polinômio empírico de anéis de vórtice (Leishman, Principles of Helicopter
 *  Aerodynamics, cap. 2, ajuste a dados de voo: v_i/v_h = κ + k1·x + k2·x² + k3·x³ + k4·x⁴, x = V_z/v_h ∈ [−2, 0]).
 *  Usamos κ = 1 aqui porque o fator κ de perdas entra só na potência. */
const VRS_K = [1.0, -1.125, -1.372, -1.718, -0.655];
/** Valor do polinômio em x = −2 (≈ 1,026); a diferença para o estado de moinho (v_i/v_h = 1 em x = −2)
 *  é removida por uma correção linear em x para que a curva seja contínua nas duas pontas. */
const VRS_P_MENOS2 = VRS_K[0] - 2 * VRS_K[1] + 4 * VRS_K[2] - 8 * VRS_K[3] + 16 * VRS_K[4];

// Ângulo efetivo de passo na ponta θ_ef (correção de rotação em fluxo axial): uma pá de passo fixo só
// produz empuxo se o ângulo de hélice na ponta, atan(V_z/ΩR), ficar abaixo do passo geométrico; logo
// ΩR ≳ V_z/tan θ_ef. θ_ef NÃO é chumbado: é calibrado no construtor para que a eficiência propulsiva no
// cruzeiro de referência seja projeto.rotores.eta_helice_cruzeiro_ref (ver constructor).
/** Piso de rotação (fração do Ω de pairar) com o motor ligado: evita Ω → 0 no cruzeiro,
 *  onde o empuxo é ~9% do de pairar. Com o piso a ponta fica ≥ 0,35·190 = 66,5 m/s. */
const FRACAO_OMEGA_MIN = 0.35;
/** Teto de μ usado nas correlações de perfil e força H (fora disso o rotor está muito fora de projeto). */
const MU_MAX = 1.0;
/** Carga (fração de Pmax_eixo) a partir da qual η motor+inversor = valor de pico. */
const CARGA_ETA_PICO = 0.60;
/** Carga em que η = valor de carga parcial. */
const CARGA_ETA_PARCIAL = 0.15;
/** η em carga zero (abaixo de 15% as perdas fixas — ferro, chaveamento — dominam e η cai). */
const ETA_CARGA_ZERO = 0.50;

// ---------------- Funções puras ----------------

/** Potência ideal de pairar [W]: P = T^1,5 / √(2ρA). T [N], rho [kg/m³], A [m²]. */
export function potenciaPairarIdeal(T, rho, A) {
  if (!(T > 0)) return 0;
  return Math.pow(T, 1.5) / Math.sqrt(2 * rho * A);
}

/** Velocidade induzida de pairar [m/s]: v_h = √(T/(2ρA)). */
export function velocidadeInduzidaPairar(T, rho, A) {
  return T > 0 ? Math.sqrt(T / (2 * rho * A)) : 0;
}

const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Razão v_i/v_h em fluxo puramente axial, x = V_z/v_h (adimensional), contínua para todo x. */
function razaoInducaoAxial(x) {
  if (x >= 0) {
    // Subida: v_i/v_h = −x/2 + √(x²/4 + 1)   (momento clássico)
    return -x / 2 + Math.sqrt((x * x) / 4 + 1);
  }
  if (x <= -2) {
    // Moinho (windmill brake): v_i/v_h = −x/2 − √(x²/4 − 1). Essa curva tem tangente vertical em x = −2;
    // entre x = −2,6 e −2 ela é misturada com o valor 1 por smoothstep (peso ∝ (x+2)²), o que deixa a
    // derivada finita e a curva contínua com o polinômio de anéis de vórtice (que vale 1 em x = −2).
    const moinho = -x / 2 - Math.sqrt(Math.max((x * x) / 4 - 1, 0));
    const s = smoothstep(-2, -2.6, x);
    return 1 + s * (moinho - 1);
  }
  // Anéis de vórtice: polinômio empírico + correção linear de continuidade em x = −2
  const p = VRS_K[0] + x * (VRS_K[1] + x * (VRS_K[2] + x * (VRS_K[3] + x * VRS_K[4])));
  return p - (VRS_P_MENOS2 - 1) * (-x / 2);
}

/** Resolve a equação de Glauert g(v) = v·√(V_x² + (V_z+v)²) = v_h² quando g é monotônica
 *  (V_z ≥ 0 ou V_x ≥ |V_z|/(2√2)). Newton com salvaguarda de bisseção. Retorna v_i [m/s]. */
function glauertMonotonico(vh, Vz, Vx) {
  const alvo = vh * vh; // [m²/s²]
  let lo = 0;
  let hi = vh + Math.max(0, -Vz); // g(hi) ≥ hi·|V_z+hi| ≥ v_h² (pois V_z+hi ≥ v_h e hi ≥ v_h)
  let v = Vz >= 0 ? Math.min(vh, hi) : 0.5 * hi;
  for (let k = 0; k < 60; k++) {
    const s = Math.sqrt(Vx * Vx + (Vz + v) * (Vz + v)); // [m/s]
    const g = v * s - alvo; // [m²/s²]
    if (Math.abs(g) <= 1e-10 * alvo) return v;
    if (g > 0) hi = v; else lo = v;
    const dg = s + (s > 1e-12 ? (v * (Vz + v)) / s : 0); // dg/dv [m/s]
    let vn = dg > 1e-12 ? v - g / dg : 0.5 * (lo + hi);
    if (!(vn > lo && vn < hi)) vn = 0.5 * (lo + hi); // fora do intervalo: bissecção
    if (Math.abs(vn - v) <= 1e-12 * (vh + 1)) return vn;
    v = vn;
  }
  return v;
}

/**
 * Velocidade induzida média no disco [m/s] (sem efeito solo).
 * T [N] (≥ 0), rho [kg/m³], A [m²], V_z [m/s] (axial, > 0 rotor subindo/avançando), V_x [m/s] (no plano, ≥ 0).
 *
 * Construção contínua em todo o domínio:
 *  • V_z ≥ 0, ou V_x grande diante da descida: Glauert (raiz única).
 *  • Descida com pouco fluxo lateral: modelo axial (subida/anéis de vórtice/moinho) multiplicado pela
 *    redução de Glauert do voo de translação nivelado, v_G(V_z=0, V_x)/v_h.
 *  • Transição por smoothstep em r = V_x/(|V_z|/(2√2)) entre 1 e 2 (na faixa r ≥ 1 Glauert é bem posto).
 */
export function resolverInducao(T, rho, A, V_z, V_x = 0) {
  const vh = velocidadeInduzidaPairar(T, rho, A);
  if (vh <= 0) return 0;
  const Vx = Math.abs(V_x);
  let w = 0; // peso do modelo empírico
  if (V_z < 0) {
    const limite = -V_z / (2 * Math.SQRT2); // [m/s] V_x mínimo para g monotônica
    const r = Vx / limite;
    w = 1 - smoothstep(1, 2, r);
  }
  let v = 0;
  if (w < 1) v += (1 - w) * glauertMonotonico(vh, V_z, Vx);
  if (w > 0) {
    const reducaoLateral = Vx > 0 ? glauertMonotonico(vh, 0, Vx) / vh : 1;
    v += w * vh * razaoInducaoAxial(V_z / vh) * reducaoLateral;
  }
  return v;
}

/** η motor+inversor em função da carga x = P_eixo/Pmax_eixo (adimensional). Suave (C¹):
 *  x ≥ 0,60 → η_pico; 0,15..0,60 → smoothstep de η_parcial a η_pico; x < 0,15 → cai em parábola
 *  até 0,50 em carga nula (perdas fixas). */
export function eficienciaMotor(x, etaPico = 0.9, etaParcial = 0.85) {
  const c = Math.max(0, x);
  if (c >= CARGA_ETA_PICO) return etaPico;
  if (c >= CARGA_ETA_PARCIAL) {
    return etaParcial + (etaPico - etaParcial) * smoothstep(CARGA_ETA_PARCIAL, CARGA_ETA_PICO, c);
  }
  const t = 1 - c / CARGA_ETA_PARCIAL;
  return etaParcial - (etaParcial - ETA_CARGA_ZERO) * t * t;
}

// ---------------- Classe Rotor ----------------

export class Rotor {
  /**
   * @param projeto objeto de projeto.json
   * @param indice 0..3
   * @param cg_O_m [3] posição do CG em relação à origem O (corpo) [m]
   * @param opcoes { abertura_inicial = 1 (braço aberto), delta_inicial_rad = 0 }  (extensão opcional)
   */
  constructor(projeto, indice, cg_O_m = [0, 0, 0], opcoes = {}) {
    const pr = projeto.rotores;
    const g = projeto.constantes.g; // [m/s²]
    const rho0 = projeto.constantes.rho0; // [kg/m³]
    this.indice = indice;
    this.cg_O_m = cg_O_m.slice();
    this.R = pr.diametro_m / 2; // raio [m]
    this.A = Math.PI * this.R * this.R; // área do disco [m²]
    this.sigma = pr.solidez; // solidez [-]
    this.kappa = pr.fator_inducao_kappa; // fator de perdas induzidas [-]
    this.sentido = pr.sentido[indice]; // +1 horário visto de cima
    this.Pmax_eixo_W = pr.Pmax_eixo_W; // potência TOTAL de eixo do rotor com todos os motores bons [W]
    // Motores redundantes por rotor (enrolamentos/inversores independentes); padrão 1 = comportamento original.
    this.nMotores = Math.max(1, Math.round(pr.motores_por_rotor ?? 1));
    this.motoresBons = this.nMotores;
    this._PmaxEf_W = this.Pmax_eixo_W; // teto de eixo efetivo (segue Pmax·bons/N com atraso τ) [W]
    this.T_max_N = 0; // empuxo máximo estimado na condição do último passo [N]
    this.etaPico = pr.eta_motor_inversor_pico;
    this.etaParcial = pr.eta_motor_inversor_carga_parcial;
    this.tau = pr.tau_motor_s; // [s]
    this.deltaMin = pr.inclinacao_min_rad;
    this.deltaMax = pr.inclinacao_max_rad;
    this.taxaDelta = pr.taxa_inclinacao_rad_s; // [rad/s]
    this.tDesdobrar = pr.tempo_desdobrar_s; // [s]
    this.posAberto = pr.posicoes_m[indice];
    this.posDobrado = pr.posicoes_dobrado_m[indice];

    // ---- Calibração no ponto de projeto: pairar, nível do mar, T = W/numero ----
    const Th = (projeto.massa.mtow_kg * g) / pr.numero; // [N] (≈ 2943 N)
    this.T_pairar_N = Th;
    this.Vponta_pairar = pr.velocidade_ponta_pairar_m_s; // ΩR [m/s] (190)
    this.Omega_pairar = this.Vponta_pairar / this.R; // [rad/s]
    // C_T = T/(ρ·A·(ΩR)²)  [-]
    this.C_T = Th / (rho0 * this.A * this.Vponta_pairar ** 2);
    // P_eixo de pairar = P_ideal/FM [W]; P_perfil = P_eixo − κ·T·v_h [W]
    const Pideal = potenciaPairarIdeal(Th, rho0, this.A);
    const vh = velocidadeInduzidaPairar(Th, rho0, this.A);
    const Pperfil = Pideal / pr.figura_merito - this.kappa * Th * vh;
    // Cd0 de P_perfil = (σ·Cd0/8)·ρ·A·(ΩR)³  [-]
    this.Cd0 = (8 * Pperfil) / (this.sigma * rho0 * this.A * this.Vponta_pairar ** 3);
    this.OmegaMin = FRACAO_OMEGA_MIN * this.Omega_pairar; // [rad/s]

    // ---- Calibração de θ_ef no cruzeiro de referência ----
    // V = missao_referencia.V_cruzeiro_m_s, T = referencia.arrasto_cruzeiro_N/numero (≈ 260 N), ρ0, fluxo axial.
    // P_eixo alvo = T·V/η_ref [W]; P_perfil necessário = P_alvo − T·V − κ·T·v_i [W];
    // ΩR necessário = ΩR_h·(P_perfil/P_perfil_h)^(1/3) [m/s]; tan θ_ef = V/√((ΩR)² − T/(C_T ρ A)).
    const Vc = projeto.missao_referencia?.V_cruzeiro_m_s;
    const Tc = projeto.referencia?.arrasto_cruzeiro_N / pr.numero;
    const etaRef = pr.eta_helice_cruzeiro_ref;
    this.tanThetaEf = Math.tan(1.0); // valor de reserva (θ_ef = 57°) se faltar dado no projeto
    if (Vc > 0 && Tc > 0 && etaRef > 0 && etaRef < 1) {
      const vic = resolverInducao(Tc, rho0, this.A, Vc, 0); // [m/s]
      const PperfNec = (Tc * Vc) / etaRef - Tc * Vc - this.kappa * Tc * vic; // [W]
      if (PperfNec > 0) {
        const omRnec = this.Vponta_pairar * Math.cbrt(PperfNec / Pperfil); // [m/s]
        const resto = omRnec ** 2 - Tc / (this.C_T * rho0 * this.A); // [m²/s²]
        if (resto > 0 && omRnec > this.OmegaMin * this.R) this.tanThetaEf = Vc / Math.sqrt(resto);
      }
    }
    this.thetaEf_rad = Math.atan(this.tanThetaEf);
    // Teto finito para o empuxo comandado (saneamento): 2× o empuxo de pairar à potência máxima [N]
    this.T_teto_N = 2 * Th * Math.pow(this.Pmax_eixo_W / (Pideal / pr.figura_merito), 2 / 3);

    // ---- Estado ----
    this.T_N = 0; // empuxo atual (com atraso) [N]
    this.P_eixo_W = 0;
    this.delta_rad = opcoes.delta_inicial_rad ?? 0;
    this.abertura_braco = opcoes.abertura_inicial ?? 1;
    this.falho = false;
    this.angulo_pa_rad = 0;
    this.Omega_rad_s = 0;
    this.fatorMotor = 0; // 0..1, motor ligado (com atraso τ) — escala Ω
    this.v_induzida_m_s = 0;
    this._u_plano = [0, 0, 0]; // componente no plano do disco da velocidade do cubo rel. ao ar [m/s]
  }

  /** Eixo de empuxo no corpo: (sin δ, cos δ, 0). */
  get eixo() {
    return [Math.sin(this.delta_rad), Math.cos(this.delta_rad), 0];
  }

  /** Posição do cubo no corpo relativa ao CG [m] (interpola dobrado → aberto). */
  get posicao() {
    const a = this.abertura_braco;
    return [0, 1, 2].map((k) => lerp(this.posDobrado[k], this.posAberto[k], a) - this.cg_O_m[k]);
  }

  /** Fração de potência disponível: motores bons / N (0 com o rotor parado). */
  get fracao_potencia() {
    return this.falho ? 0 : this.motoresBons / this.nMotores;
  }

  /** Falha de um motor. N = 1: rotor para (falho). N > 1: perde um motor; o teto de eixo cai para
   *  Pmax·bons/N com o atraso τ e o rotor segue girando; só fica falho quando todos falharem. */
  falhar() {
    this.motoresBons = Math.max(0, this.motoresBons - 1);
    if (this.motoresBons > 0) return;
    this.falho = true;
  }

  /** Velocidade de ponta ΩR [m/s] para empuxo T [N] e fluxo axial V_z [m/s], com o motor ligado.
   *  (ΩR)² = T/(C_T·ρ·A) + (V_z⁺/tan θ_ef)²  — 1º termo: passo fixo, T ∝ Ω²; 2º termo: com ar entrando
   *  axialmente o ângulo de hélice atan(V_z/ΩR) não pode passar do passo da pá, então a pá gira mais rápido.
   *  Piso: ΩR ≥ 0,35·ΩR_pairar. */
  rotacaoPonta(T, V_z, rho) {
    const Vzp = Math.max(0, V_z);
    const omR2 = Math.max(0, T) / (this.C_T * rho * this.A) + (Vzp / this.tanThetaEf) ** 2; // [m²/s²]
    return Math.max(Math.sqrt(omR2), this.OmegaMin * this.R);
  }

  /** Fator de efeito solo k = T_OGE/T_IGE (Cheeseman–Bennett com correção de translação):
   *  k = 1 − (R/4z)² / (1 + (V_x/v_h)²), z ≥ 0,5R distância do disco ao chão ao longo do eixo [m]. */
  fatorSolo(T, V_x, rho, h_solo_m) {
    if (!(h_solo_m < 1e6)) return 1;
    const c = Math.max(Math.cos(this.delta_rad), 0.1); // eixo inclinado: distância ao longo do eixo ≈ h/cos δ
    const z = Math.max(h_solo_m / c, 0.5 * this.R);
    const vh = Math.max(velocidadeInduzidaPairar(T, rho, this.A), 1e-3);
    return 1 - (this.R / (4 * z)) ** 2 / (1 + (V_x / vh) ** 2);
  }

  /**
   * Desempenho em regime (função pura do estado de voo; não altera o rotor).
   * T [N] empuxo real; V_z, V_x [m/s]; rho [kg/m³]; h_solo_m [m]; fatorMotor 0..1 (escala de Ω).
   * Efeito solo: a potência do empuxo T no solo é a de k·T fora do solo (T_IGE/T_OGE = 1/k a potência constante).
   */
  desempenho(T, V_z, V_x, rho, h_solo_m = Infinity, fatorMotor = 1) {
    const Tp = Math.max(0, T);
    const k = this.fatorSolo(Tp, V_x, rho, h_solo_m);
    const Toge = k * Tp; // [N]
    const v_oge = resolverInducao(Toge, rho, this.A, V_z, V_x); // [m/s]
    // Ω pela carga equivalente fora do solo: assim P_IGE(T) = P_OGE(k·T) e, a potência constante,
    // T_IGE/T_OGE = 1/k exatamente (Cheeseman–Bennett).
    const OmegaR = fatorMotor * this.rotacaoPonta(Toge, V_z, rho); // [m/s]
    const Omega = OmegaR / this.R; // [rad/s]
    const mu = OmegaR > 1e-6 ? Math.min(V_x / OmegaR, MU_MAX) : 0; // razão de avanço [-]
    // Potência útil axial T·V_z (sem perdas) + induzida com perdas κ·T·v_i  [N·m/s = W]
    const Pind = Toge * V_z + this.kappa * Toge * v_oge;
    // Perfil: (σ·Cd0/8)·ρ·A·(ΩR)³·(1 + 4,65μ²) [W]
    const Pperf = ((this.sigma * this.Cd0) / 8) * rho * this.A * OmegaR ** 3 * (1 + 4.65 * mu * mu);
    // Eixo ≥ 0: em descida rápida o rotor poderia autorrotar; a hélice de passo fixo apenas reduz a
    // potência a zero (sem regeneração).
    const P = Math.max(0, Pind + Pperf);
    // Força H no plano: (σ·Cd0/4)·ρ·A·(ΩR)²·μ [N]
    const H = ((this.sigma * this.Cd0) / 4) * rho * this.A * OmegaR ** 2 * mu;
    return { T: Tp, P, H, Omega, v_i: k * v_oge, mu, kSolo: k, Pind, Pperf };
  }

  /** Maior empuxo [N] com P_eixo(T) ≤ P_lim [W] (bisseção; P é crescente em T). */
  _empuxoPorPotencia(P_lim, Tmax, V_z, V_x, rho, h, fm) {
    if (!Number.isFinite(Tmax) || Tmax > this.T_teto_N) Tmax = this.T_teto_N;
    if (!(Tmax > 0)) return 0;
    let lo = 0;
    let hi = Tmax;
    if (this.desempenho(lo, V_z, V_x, rho, h, fm).P >= P_lim) return 0;
    for (let it = 0; it < 50; it++) {
      const m = 0.5 * (lo + hi);
      if (this.desempenho(m, V_z, V_x, rho, h, fm).P > P_lim) hi = m; else lo = m;
      if (hi - lo < 1e-6 * (Tmax + 1)) break;
    }
    return lo;
  }

  /** Maior potência de eixo [W] cuja potência elétrica P/η(P/Pmax) não passa de P_el [W]. */
  _eixoPorEletrica(P_el) {
    if (Number.isNaN(P_el) || P_el === Infinity) return Infinity;
    if (!(P_el > 0)) return 0;
    // η pela carga relativa ao teto efetivo (com um enrolamento a menos, a carga relativa sobe)
    const Pm = Math.max(this._PmaxEf_W, 1); // [W]
    const f = (P) => P / eficienciaMotor(P / Pm, this.etaPico, this.etaParcial);
    let lo = 0;
    let hi = Pm;
    if (f(hi) <= P_el) return Infinity; // não restringe abaixo de Pmax
    for (let it = 0; it < 50; it++) {
      const m = 0.5 * (lo + hi);
      if (f(m) > P_el) hi = m; else lo = m;
    }
    return lo;
  }

  passo(dt, entrada = {}) {
    // ---- Saneamento das entradas (NaN/Infinity não podem envenenar o estado) ----
    const fin = (x, padrao) => (Number.isFinite(x) ? x : padrao);
    const rho = fin(entrada.rho, 1.225) > 0 ? fin(entrada.rho, 1.225) : 1.225; // [kg/m³]
    const u0 = Array.isArray(entrada.u_ar_corpo) ? entrada.u_ar_corpo : [0, 0, 0];
    const u = [fin(u0[0], 0), fin(u0[1], 0), fin(u0[2], 0)]; // [m/s]
    const h = Number.isNaN(entrada.h_solo_m) ? Infinity : Math.max(0, entrada.h_solo_m ?? Infinity); // [m]
    // teto elétrico: NaN/ausente = livre; negativo = 0
    const Pdisp = Number.isNaN(entrada.P_max_disponivel_W) ? Infinity : Math.max(0, entrada.P_max_disponivel_W ?? Infinity);
    const Tcmd0 = entrada.T_cmd_N;
    // T_cmd: NaN → 0; ±Infinity e valores enormes → teto finito T_teto_N
    const T_cmd_san = Number.isNaN(Tcmd0) || Tcmd0 == null ? 0 : clamp(Tcmd0, 0, this.T_teto_N);
    entrada = { ...entrada, delta_cmd_rad: fin(entrada.delta_cmd_rad, this.delta_rad), abertura_braco_cmd: fin(entrada.abertura_braco_cmd, this.abertura_braco) };
    if (!(dt > 0) || !Number.isFinite(dt)) dt = 0;

    // ---- Braço: abertura varia a 1/tempo_desdobrar por segundo ----
    const alvoAb = clamp(entrada.abertura_braco_cmd ?? this.abertura_braco, 0, 1);
    const dAb = dt / this.tDesdobrar; // [1/passo]
    this.abertura_braco = clamp(this.abertura_braco + clamp(alvoAb - this.abertura_braco, -dAb, dAb), 0, 1);

    // ---- Inclinação com limite de faixa e de taxa ----
    const dAlvo = clamp(entrada.delta_cmd_rad ?? this.delta_rad, this.deltaMin, this.deltaMax);
    const dMax = this.taxaDelta * dt; // [rad]
    this.delta_rad += clamp(dAlvo - this.delta_rad, -dMax, dMax);

    // ---- Decomposição do fluxo ----
    const eixo = this.eixo;
    const Vz = dot(u, eixo); // [m/s] axial (> 0 ar entra por cima)
    const uPlano = sub(u, scale(eixo, Vz)); // [m/s] no plano do disco
    const Vx = norm(uPlano);
    this._u_plano = uPlano;

    // ---- Motor: atraso de 1ª ordem (discretização exata) ----
    const ativo = !this.falho && this.abertura_braco >= 1 - 1e-9;
    const a = dt > 0 ? 1 - Math.exp(-dt / this.tau) : 0; // [-]
    this.fatorMotor += ((ativo ? 1 : 0) - this.fatorMotor) * a;
    const fm = this.fatorMotor;
    // Teto de eixo efetivo com motores redundantes: P ← P + (Pmax·bons/N − P)·(1 − e^(−dt/τ))  [W]
    this._PmaxEf_W += ((this.Pmax_eixo_W * this.motoresBons) / this.nMotores - this._PmaxEf_W) * a;

    // ---- Limites de potência ----
    const P_lim = Math.min(this._PmaxEf_W, this._eixoPorEletrica(Pdisp)); // [W] de eixo
    const T_cmd = ativo ? T_cmd_san : 0;
    let saturado = false;
    let T_alvo = T_cmd;
    if (T_cmd > 0 && this.desempenho(T_cmd, Vz, Vx, rho, h, fm).P > P_lim) {
      // Saturado: o empuxo é o que a potência permite
      T_alvo = this._empuxoPorPotencia(P_lim, T_cmd, Vz, Vx, rho, h, fm);
      saturado = true;
    }
    // Atraso: T ← T + (T_alvo − T)·(1 − e^(−dt/τ))
    this.T_N += (T_alvo - this.T_N) * a;
    let r = this.desempenho(this.T_N, Vz, Vx, rho, h, fm);
    if (ativo && r.P > P_lim * (1 + 1e-9)) {
      // Teto de potência caiu (bateria): corta imediatamente
      this.T_N = this._empuxoPorPotencia(P_lim, this.T_N, Vz, Vx, rho, h, fm);
      r = this.desempenho(this.T_N, Vz, Vx, rho, h, fm);
      saturado = true;
    }
    if (ativo && r.P > P_lim * (1 + 1e-9)) {
      // Teto abaixo até da potência de perfil no piso de rotação: empuxo zero e rotação reduzida
      // (fator s ∈ [0,1] em Ω por bisseção) para que P_eixo ≤ P_lim — e portanto P_eletrica ≤ P_max_disponivel.
      this.T_N = 0;
      let lo = 0, hi = 1;
      for (let it = 0; it < 40; it++) {
        const m = 0.5 * (lo + hi);
        if (this.desempenho(0, Vz, Vx, rho, h, fm * m).P > P_lim) hi = m; else lo = m;
      }
      r = this.desempenho(0, Vz, Vx, rho, h, fm * lo);
      saturado = true;
    }
    if (ativo && r.P >= P_lim * (1 - 1e-6)) saturado = true;

    this.P_eixo_W = r.P;
    this.Omega_rad_s = r.Omega;
    this.v_induzida_m_s = r.v_i;
    this.angulo_pa_rad = (this.angulo_pa_rad + this.sentido * r.Omega * dt) % (2 * Math.PI);

    // ---- Elétrica ----
    const eta = eficienciaMotor(r.P / Math.max(this._PmaxEf_W, 1), this.etaPico, this.etaParcial);

    // Empuxo máximo estimado na condição atual (ρ, fluxo, efeito solo, teto de potência) para o controle [N]
    this.T_max_N = ativo ? this._empuxoPorPotencia(P_lim, this.T_teto_N, Vz, Vx, rho, h, fm) : 0;
    let P_el = r.P > 0 ? r.P / eta : 0; // [W]
    if (P_el > Pdisp) P_el = Pdisp; // garantia final (diferença só de arredondamento da bisseção)

    // ---- Forças e momentos ----
    // Torque [N·m] = P [W] / Ω [rad/s]. Com o motor ligado Ω ≥ Ω_min (piso) e Q = P/Ω exato. Com o motor
    // desligando (falha/braço) Ω cai junto com P; dividir por max(Ω, Ω_min) faz Q decair suavemente
    // junto com P (sem o "torque fantasma" P/Ω = constante e sem degrau final).
    const Q = r.P > 0 ? r.P / Math.max(r.Omega, this.OmegaMin) : 0;
    const Fempuxo = scale(eixo, this.T_N); // [N]
    const Fh = Vx > 1e-9 ? scale(uPlano, -r.H / Vx) : [0, 0, 0]; // H opõe-se ao movimento no plano [N]
    const F = add(Fempuxo, Fh);
    const pos = this.posicao;
    // M = r × F + sentido·Q·eixo  [N·m]  (reação: rotor horário empurra o corpo no sentido anti-horário)
    const M = add(cross(pos, F), scale(eixo, this.sentido * Q));

    return {
      F,
      M,
      T_N: this.T_N,
      H_N: r.H,
      Q_Nm: Q,
      P_eixo_W: r.P,
      P_eletrica_W: P_el,
      eta_motor: eta,
      v_induzida_m_s: r.v_i,
      Omega_rad_s: r.Omega,
      saturado,
      eixo_corpo: eixo,
      posicao_corpo_cg: pos,
      // diagnóstico extra
      delta_rad: this.delta_rad,
      abertura_braco: this.abertura_braco,
      falho: this.falho,
      fracao_potencia: this.fracao_potencia,
      T_max_N: this.T_max_N,
      mu: r.mu,
      fator_solo: r.kSolo,
      P_limite_eixo_W: P_lim,
    };
  }

  /**
   * Velocidade induzida pela esteira em um ponto (corpo, relativo ao CG) [m/s], no corpo.
   * Tubo de esteira: v(z) = v_i·(1 + z/√(z² + R²)) (disco atuador, de v_i no disco a 2·v_i longe),
   * raio r(z) = R·√(v_i/v(z)) (continuidade: contrai até R/√2). O tubo segue a direção
   * d = −eixo·2v_i + (vento relativo no plano = −u_plano), i.e., é transportado pelo escoamento livre.
   * A velocidade devolvida aponta em −eixo (o fluxo livre já está em w). Zero a montante e fora do tubo,
   * com bordas suaves (±10% do raio) e desvanecimento após 15R.
   */
  velocidadeEsteira(ponto_corpo_cg) {
    const vi = this.v_induzida_m_s;
    if (!(vi > 1e-6)) return [0, 0, 0];
    const eixo = this.eixo;
    const p = sub(ponto_corpo_cg, this.posicao); // [m] relativo ao cubo
    const zAx = -dot(p, eixo); // [m] profundidade a jusante ao longo do eixo
    if (zAx <= 0) return [0, 0, 0];
    const d = sub(scale(eixo, -2 * vi), this._u_plano); // [m/s] direção de transporte
    const dEixo = dot(d, eixo); // < 0
    // Ponto do disco de onde parte a linha de corrente que passa por p: q = p − t·d, q·eixo = 0
    const t = dot(p, eixo) / dEixo; // [s] (> 0)
    const q = sub(p, scale(d, t)); // [m] no plano do disco
    const vz = vi * (1 + zAx / Math.sqrt(zAx * zAx + this.R * this.R)); // [m/s]
    const rz = this.R * Math.sqrt(vi / vz); // [m]
    const rn = norm(q) / rz; // [-]
    const fBorda = 1 - smoothstep(0.9, 1.1, rn);
    const fLonge = 1 - smoothstep(10 * this.R, 15 * this.R, zAx);
    const f = fBorda * fLonge;
    if (f <= 0) return [0, 0, 0];
    return scale(eixo, -vz * f);
  }
}
