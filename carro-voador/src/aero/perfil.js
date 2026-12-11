// Modelo de seção (perfil 2D ou superfície com inclinação dada) válido em α ∈ [−180°, 180°].
// Agente 3 — aerodinâmica. Sem dependências além de src/util/.
//
// Regiões:
//   1) Linear:          cl = a·α_lin,  α_lin = α − α0 + Δα_controle            [rad]
//   2) Arredondamento:  de r·α_s até α_s a curva vira uma parábola que chega em clmax com inclinação 0
//                       (α_s = 2·clmax/(a·(1+r)), garante continuidade de cl e dcl/dα)
//   3) Transição:       de α_s até α_s + Δ mistura suave (smoothstep) para o modelo de placa plana
//   4) Placa plana / Viterna (pós-estol): força normal cn = CD90·sin α_p →
//                       cl = (CD90/2)·sin(2α_p),  cd = cd0 + CD90·sin²α_p
//   Tudo periódico em α, logo contínuo em ±180°.

import { clamp } from '../util/vetor.js';

/** Constantes de modelo (não estão no projeto.json). */
export const CONST_PERFIL = {
  r_linear: 0.75, // fração de α_s até onde a curva é linear (adimensional)
  delta_transicao_rad: 0.30, // largura da transição estol → placa plana (rad, ≈ 17°)
  CD90: 1.28, // coeficiente de arrasto normal de placa plana de alongamento finito (Viterna, ≈ 1,11 + 0,018·AR)
};

const smoothstep = (t) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

/** Envolve um ângulo em (−π, π]. */
export const envolver = (a) => {
  let x = a;
  while (x > Math.PI) x -= 2 * Math.PI;
  while (x <= -Math.PI) x += 2 * Math.PI;
  return x;
};

/** Eficiência de superfície de comando simples em função da deflexão (queda de efetividade a grandes δ).
 *  η(δ) = 1/√(1 + (δ/0,4 rad)²)  — ajuste empírico (≈ 0,75 a 20°, 0,67 a 25°). */
export const etaComando = (delta_rad) => 1 / Math.sqrt(1 + (delta_rad / 0.4) ** 2);

/** Efetividade τ de flap/superfície simples pela teoria de perfil fino (Glauert):
 *  θf = acos(2·cf/c − 1);  τ = 1 − (θf − sin θf)/π  (adimensional). */
export const tauComando = (fracao_corda) => {
  const th = Math.acos(2 * fracao_corda - 1);
  return 1 - (th - Math.sin(th)) / Math.PI;
};

/** Razão Δcm_c/4 / Δcl de uma superfície de comando (perfil fino):
 *  Δcl/δ = 2(π − θf + sin θf),  Δcm/δ = −½·sin θf·(1 − cos θf). */
export const razaoCmComando = (fracao_corda) => {
  const th = Math.acos(2 * fracao_corda - 1);
  const dcl = 2 * (Math.PI - th + Math.sin(th));
  const dcm = -0.5 * Math.sin(th) * (1 - Math.cos(th));
  return dcm / dcl;
};

/** Arrasto de perfil adicional de comando simples deflectido (Roskam, simplificado):
 *  Δcd ≈ 0,9·(cf/c)^1,38·sin²δ (adimensional). */
export const dcdComando = (fracao_corda, delta_rad) =>
  0.9 * Math.pow(fracao_corda, 1.38) * Math.sin(delta_rad) ** 2;

/**
 * Coeficientes de seção.
 * @param {number} alfa  ângulo de ataque efetivo (rad), já descontado o induzido
 * @param {object} p     { a (1/rad), alfa0 (rad), dAlfa (rad, deslocamento por comando), clmax, clmin (<0),
 *                         cd0, dcd, cm0, dcm }
 * @returns {{cl, cd, cm, estol: number (0 colado .. 1 placa plana), alfa_lin}}
 */
export function secao(alfa, p) {
  const ae = envolver(alfa);
  const { r_linear: r, delta_transicao_rad: D, CD90 } = CONST_PERFIL;
  const a = p.a;
  // α_lin = α − α0 + Δα   [rad]
  const al = ae - p.alfa0 + p.dAlfa;
  const asp = (2 * p.clmax) / (a * (1 + r)); // α_lin de estol positivo [rad]
  const asn = (2 * -p.clmin) / (a * (1 + r)); // módulo do α_lin de estol negativo [rad]

  // Curva colada (com arredondamento parabólico até cl extremo)
  let clAtt;
  if (al >= asp) clAtt = p.clmax;
  else if (al > r * asp) clAtt = p.clmax - (a / (2 * (asp - r * asp))) * (asp - al) ** 2;
  else if (al <= -asn) clAtt = p.clmin;
  else if (al < -r * asn) clAtt = p.clmin + (a / (2 * (asn - r * asn))) * (asn + al) ** 2;
  else clAtt = a * al;

  // Fração de pós-estol
  let t = 0;
  if (al > asp) t = (al - asp) / D;
  else if (al < -asn) t = (-asn - al) / D;
  const s = smoothstep(t);

  // Placa plana (Viterna simplificado). α_p inclui metade do efeito de arqueamento/comando.
  const ap = ae + 0.5 * (p.dAlfa - p.alfa0);
  const sp = Math.sin(ap), cp = Math.cos(ap);
  const clFp = CD90 * sp * cp; // = (CD90/2)·sin 2α_p
  const cdFp = p.cd0 + CD90 * sp * sp;

  const cl = (1 - s) * clAtt + s * clFp;
  const cd = (1 - s) * (p.cd0 + p.dcd) + s * (cdFp + p.dcd);
  // Momento em torno do quarto de corda: colado cm0 + Δcm; placa plana com centro de pressão
  // x_cp/c = 0,25 + 0,25·(1 − cos α) (0,25 a 0°, 0,5 a 90°, 0,75 a 180°).
  const cn = cl * Math.cos(ae) + cd * Math.sin(ae);
  const cmFp = -cn * 0.25 * (1 - Math.cos(ae));
  const cm = (1 - s) * (p.cm0 + p.dcm) + s * cmFp;
  return { cl, cd, cm, estol: s, alfa_lin: al };
}
