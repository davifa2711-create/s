// Corpo rígido de 6 graus de liberdade (agente 1).
// Estado: { pos: posição do CG no mundo [m], vel: velocidade do CG no mundo [m/s],
//           q: quatérnio corpo→mundo [w,x,y,z], omega: velocidade angular no CORPO [rad/s] }.

import { add, addScaled, cross, scale, dot, m3MulV, qRot, qIntegrate, qNormalize } from '../util/vetor.js';

export function criarEstado({ pos = [0, 0, 0], vel = [0, 0, 0], q = [1, 0, 0, 0], omega = [0, 0, 0] } = {}) {
  return { pos: [...pos], vel: [...vel], q: qNormalize([...q]), omega: [...omega] };
}

/**
 * Avança o corpo rígido um passo dt (s).
 * @param F_corpo  força resultante no CORPO [N] (sem a gravidade — ela é somada aqui)
 * @param M_corpo  momento resultante no CORPO em torno do CG [N·m]
 * @param massaInercia { massa_kg, I_cg, I_inv }
 * @param g  aceleração da gravidade [m/s²] (escalar, positiva)
 * @returns novo estado (a entrada não é alterada) com os campos extras:
 *   acel_mundo [m/s²]  aceleração do CG usada na integração (inclui a gravidade),
 *   acel_especifica_mundo [m/s²]  = F/m (sem a gravidade; o que um acelerômetro mede → fator de carga),
 *   alfa_corpo [rad/s²] aceleração angular média do passo no corpo.
 *
 * Translação: Euler semi-implícito  v ← v + a·dt ;  p ← p + v_novo·dt.
 * Rotação: ω ← ω + I⁻¹(M − ω̄×Iω̄)·dt, com o termo giroscópico avaliado no ponto médio ω̄ = (ω+ω_novo)/2
 *   (resolvido por iteração de ponto fixo). Essa forma implícita do termo giroscópico conserva exatamente
 *   a energia rotacional e |L| na rotação livre (o Euler explícito ganharia energia a cada passo).
 *   Atitude: q ← q ⊗ exp(ω̄·dt/2) pelo mapa exponencial (qIntegrate).
 */
export function integrar(estado, F_corpo, M_corpo, massaInercia, g, dt) {
  const { massa_kg: m, I_cg: I, I_inv } = massaInercia;

  // --- Translação ---
  const F_mundo = qRot(estado.q, F_corpo); // N
  const a_esp = scale(F_mundo, 1 / m); // m/s²  (F/m, sem gravidade)
  const a = [a_esp[0], a_esp[1] - g, a_esp[2]]; // m/s²  (soma da gravidade (0, −g, 0))
  const vel = addScaled(estado.vel, a, dt); // m/s
  const pos = addScaled(estado.pos, vel, dt); // m

  // --- Rotação ---
  const w0 = estado.omega; // rad/s
  let w1 = w0;
  for (let it = 0; it < 20; it++) {
    const wm = scale(add(w0, w1), 0.5); // ω̄ [rad/s]
    const giro = cross(wm, m3MulV(I, wm)); // ω̄ × Iω̄  [N·m]
    const alfa = m3MulV(I_inv, [M_corpo[0] - giro[0], M_corpo[1] - giro[1], M_corpo[2] - giro[2]]); // rad/s²
    const wn = addScaled(w0, alfa, dt);
    const d = Math.abs(wn[0] - w1[0]) + Math.abs(wn[1] - w1[1]) + Math.abs(wn[2] - w1[2]);
    w1 = wn;
    if (d < 1e-13 * (1 + Math.abs(wn[0]) + Math.abs(wn[1]) + Math.abs(wn[2]))) break;
  }
  const alfa_corpo = scale([w1[0] - w0[0], w1[1] - w0[1], w1[2] - w0[2]], 1 / dt); // rad/s²
  const wm = scale(add(w0, w1), 0.5);
  const q = qIntegrate(estado.q, wm, dt);

  return { pos, vel, q, omega: w1, acel_mundo: a, acel_especifica_mundo: a_esp, alfa_corpo };
}

/**
 * Energia mecânica: cinética de translação ½ m v² [J], rotacional ½ ωᵀ I ω [J], potencial m g y [J].
 */
export function energiaMecanica(estado, massaInercia, g) {
  const m = massaInercia.massa_kg;
  const cinetica_J = 0.5 * m * dot(estado.vel, estado.vel);
  const rotacional_J = 0.5 * dot(estado.omega, m3MulV(massaInercia.I_cg, estado.omega));
  const potencial_J = m * g * estado.pos[1];
  return { cinetica_J, rotacional_J, potencial_J, total_J: cinetica_J + rotacional_J + potencial_J };
}
