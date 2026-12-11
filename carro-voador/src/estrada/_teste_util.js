// Utilidades MÍNIMAS para os testes do modo estrada (agente 6), independentes de src/fisica/.
// Seguem a interface do contrato: estado {pos, vel, q, omega}; terreno com altura(x,z) e normal(x,z).

import { add, scale, cross, normalize, qRot, qIntegrate, m3MulV, m3Inv } from '../util/vetor.js';

/** Massa e inércia aproximadas usadas nos testes (1200 kg; Ixx 450, Iyy 1900, Izz 1700 kg·m²). */
export function massaInerciaTeste() {
  const I = [[450, 0, 0], [0, 1900, 0], [0, 0, 1700]]; // [kg·m²]
  return { massa_kg: 1200, I_cg: I, I_inv: m3Inv(I) };
}

/** CG aproximado relativo a O [m] a partir dos itens de massa (média ponderada simples). */
export function cgAproximado(projeto) {
  let m = 0;
  const s = [0, 0, 0];
  for (const it of projeto.massa.itens) {
    m += it.massa_kg;
    for (let k = 0; k < 3; k++) s[k] += it.massa_kg * it.pos_m[k];
  }
  return s.map((x) => x / m);
}

/** Integrador de corpo rígido mínimo (Euler semi-implícito), soma a gravidade (0, −m·g, 0) no mundo. */
export function integrar(estado, F_corpo, M_corpo, mi, g, dt) {
  const Fw = qRot(estado.q, F_corpo);              // [N] mundo
  const a = [Fw[0] / mi.massa_kg, Fw[1] / mi.massa_kg - g, Fw[2] / mi.massa_kg]; // [m/s²]
  const vel = add(estado.vel, scale(a, dt));
  const pos = add(estado.pos, scale(vel, dt));
  const w = estado.omega;
  const Iw = m3MulV(mi.I_cg, w);
  const alfa = m3MulV(mi.I_inv, [M_corpo[0] - cross(w, Iw)[0], M_corpo[1] - cross(w, Iw)[1], M_corpo[2] - cross(w, Iw)[2]]);
  const omega = add(w, scale(alfa, dt));
  const q = qIntegrate(estado.q, omega, dt);
  return { pos, vel, q, omega, acel_mundo: a, alfa_corpo: alfa };
}

/** Terreno mínimo: plano em Y = 0 com rampas opcionais subindo ao longo de +X. */
export class TerrenoTeste {
  constructor({ rampas = [] } = {}) { this.rampas = rampas; }
  altura(x /* , z */) {
    let h = 0; // [m]
    for (const r of this.rampas) {
      if (x > r.x0) h += r.inclinacao * (Math.min(x, r.x1) - r.x0);
    }
    return h;
  }
  normal(x /* , z */) {
    let incl = 0;
    for (const r of this.rampas) if (x > r.x0 && x < r.x1) incl += r.inclinacao;
    return normalize([-incl, 1, 0]);
  }
}

/** Arrasto aerodinâmico do teste: ½·ρ·CdA·v² oposto à velocidade (CdA = 0,30·2,1 m²), devolvido no CORPO. */
export function arrastoCorpo(estado, rho = 1.225, CdA = 0.30 * 2.1) {
  const v = estado.vel;
  const V = Math.hypot(v[0], v[1], v[2]);
  const Fw = scale(v, -0.5 * rho * CdA * V); // [N]
  const qc = [estado.q[0], -estado.q[1], -estado.q[2], -estado.q[3]];
  return qRot(qc, Fw);
}
