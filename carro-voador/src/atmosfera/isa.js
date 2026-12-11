// Atmosfera padrão internacional (ISA, ICAO Doc 7488) — agente 4.
//
// Camadas implementadas (altitude geopotencial h em m):
//   troposfera          0 ≤ h ≤ 11 000 m : T = T0 − L·h                 (gradiente L = 0,0065 K/m)
//   estratosfera inf.  11 000 < h ≤ 20 000 m : T = T11 = 216,65 K (isotérmica)
// Abaixo de 0 m a fórmula da troposfera é estendida (útil para terreno abaixo do nível do mar);
// acima de 20 km a camada isotérmica é estendida (fora do envelope do veículo).
//
// deltaT_K: desvio de temperatura em relação à ISA (ex.: ISA+15). Segue a convenção usual:
// a pressão continua a da ISA na altitude-pressão h, e a temperatura real é T_ISA + ΔT;
// logo a densidade cai com o calor: ρ = p/(R·(T_ISA+ΔT)).

/** Constantes da ISA padrão (valores ICAO). Podem ser substituídas por `projeto.constantes`. */
export const ISA_PADRAO = Object.freeze({
  g: 9.80665, // aceleração da gravidade padrão [m/s²]
  T0_K: 288.15, // temperatura ao nível do mar [K]
  p0_Pa: 101325, // pressão ao nível do mar [Pa]
  R_ar: 287.05287, // constante do ar seco [J/(kg·K)]
  gama: 1.4, // razão de calores específicos cp/cv [-]
  lapse_K_m: 0.0065, // gradiente térmico da troposfera [K/m]
});

// Constantes de modelo (não estão no projeto.json):
const H_TROPOPAUSA_M = 11000; // topo da troposfera [m]
const MU_REF_SUTHERLAND = 1.458e-6; // coeficiente de Sutherland β [kg/(m·s·K^0,5)]
const S_SUTHERLAND_K = 110.4; // temperatura de Sutherland [K]

/**
 * Propriedades da atmosfera padrão.
 * @param {number} h_m altitude geopotencial [m]
 * @param {number} [deltaT_K=0] desvio de temperatura em relação à ISA [K]
 * @param {object} [constantes] { g, T0_K, p0_Pa, R_ar, gama, lapse_K_m } (ex.: projeto.constantes);
 *   campos ausentes usam ISA_PADRAO.
 * @returns {{T_K:number, p_Pa:number, rho:number, a_m_s:number, mu_Pa_s:number}}
 */
export function isa(h_m, deltaT_K = 0, constantes = ISA_PADRAO) {
  const c = constantes === ISA_PADRAO ? ISA_PADRAO : { ...ISA_PADRAO, ...constantes };
  const { g, T0_K, p0_Pa, R_ar, gama, lapse_K_m: L } = c;
  const h = Number.isFinite(h_m) ? h_m : 0;
  const dT = Number.isFinite(deltaT_K) ? deltaT_K : 0;

  // Expoente da troposfera: n = g/(R·L) [-] (≈ 5,2559)
  const n = g / (R_ar * L);
  let T_isa, p;
  if (h <= H_TROPOPAUSA_M) {
    // T = T0 − L·h  [K]
    T_isa = T0_K - L * h;
    // p = p0·(T/T0)^(g/(R·L))  [Pa]
    p = p0_Pa * Math.pow(T_isa / T0_K, n);
  } else {
    // Camada isotérmica: T = T11 [K]; p = p11·exp(−g·(h − h11)/(R·T11)) [Pa]
    const T11 = T0_K - L * H_TROPOPAUSA_M;
    const p11 = p0_Pa * Math.pow(T11 / T0_K, n);
    T_isa = T11;
    p = p11 * Math.exp((-g * (h - H_TROPOPAUSA_M)) / (R_ar * T11));
  }
  const T = T_isa + dT; // temperatura real [K]
  const rho = p / (R_ar * T); // equação de estado ρ = p/(R·T) [kg/m³]
  const a = Math.sqrt(gama * R_ar * T); // velocidade do som a = √(γ·R·T) [m/s]
  // Sutherland: μ = β·T^1,5/(T + S) [Pa·s]
  const mu = (MU_REF_SUTHERLAND * Math.pow(T, 1.5)) / (T + S_SUTHERLAND_K);
  return { T_K: T, p_Pa: p, rho, a_m_s: a, mu_Pa_s: mu };
}
