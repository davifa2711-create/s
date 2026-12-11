// Contato do CASCO com o chão (agente 1).
// Cada ponto de projeto.geometria.casco_pontos_m (relativo a O) é convertido para relativo ao CG
// (r = p − cg_O) e, quando penetra o terreno, recebe uma força de mola-amortecedor ao longo da normal
// do chão e atrito de Coulomb regularizado no plano tangente. Resultado no CORPO, em torno do CG.
//
// Estabilidade a dt = 1/240 s: a força de cada ponto age sobre a massa efetiva do corpo naquele ponto,
//   m_ef = 1 / (1/m + (r×n)ᵀ I⁻¹ (r×n))   [kg]   (n = eixo y do corpo),
// e supõe-se que até N_COMPARTILHADO pontos dividem essa massa: m_ref = m_ef / N_COMPARTILHADO.
// A rigidez nominal (2e6 N/m) é limitada para que ω_n·dt = sqrt(k/m_ref)·dt ≤ OMEGA_DT_MAX
// (Euler semi-implícito é estável para ω·dt < 2; usamos margem grande), e o amortecimento é crítico
// c = 2 ζ sqrt(k·m_ref) [N·s/m], limitado a c·dt/m_ref ≤ C_DT_MAX. A força normal é só repulsiva
// (Fn ≥ 0, sem "cola"), o que com amortecimento crítico elimina o ricochete.

import { sub, cross, dot, norm, scale, add, qRot, qRotInv, m3MulV } from '../util/vetor.js';
import { calcularMassaInercia } from './inercia.js';

// Constantes do modelo de contato (não estão no projeto.json); podem ser sobrescritas em `opcoes`.
export const PADRAO = {
  K_NOMINAL_N_M: 2e6, // rigidez nominal por ponto [N/m]
  ZETA: 1.0, // fator de amortecimento (1 = crítico)
  MU: 0.5, // coeficiente de atrito de Coulomb casco–chão [-]
  N_COMPARTILHADO: 4, // nº de pontos que se supõe dividirem a massa efetiva
  OMEGA_DT_MAX: 0.5, // limite de ω_n·dt [rad]
  C_DT_MAX: 0.8, // limite de c·dt/m_ref [-]
  BETA_ATRITO: 0.5, // atrito regularizado: |Ft| ≤ β·m_ref·|v_t|/dt  [N]
};
const V_DANO_M_S = 3.0; // velocidade normal de impacto que causa dano [m/s]

export class ContatoCasco {
  /**
   * @param projeto objeto de projeto.json
   * @param cg_O_m CG relativo a O [m]
   * @param massaInercia opcional (resultado de calcularMassaInercia); se omitido, é calculado do projeto
   */
  constructor(projeto, cg_O_m, massaInercia = null, opcoes = {}) {
    const mi = massaInercia ?? calcularMassaInercia(projeto);
    const { K_NOMINAL_N_M, ZETA, MU, N_COMPARTILHADO, OMEGA_DT_MAX, C_DT_MAX, BETA_ATRITO } = { ...PADRAO, ...opcoes };
    this.beta = BETA_ATRITO;
    const dt = projeto.simulacao?.dt_s ?? 1 / 240; // s
    this.dt = dt;
    this.mu = MU;
    const n = [0, 1, 0];
    this.pontos = projeto.geometria.casco_pontos_m.map((p) => {
      const r = sub(p, cg_O_m); // m, relativo ao CG
      const rxn = cross(r, n);
      const m_ef = 1 / (1 / mi.massa_kg + dot(rxn, m3MulV(mi.I_inv, rxn))); // kg
      const m_ref = m_ef / N_COMPARTILHADO; // kg
      const w_max = OMEGA_DT_MAX / dt; // rad/s
      const k = Math.min(K_NOMINAL_N_M, m_ref * w_max * w_max); // N/m
      const c = Math.min(2 * ZETA * Math.sqrt(k * m_ef), (C_DT_MAX * m_ref) / dt); // N·s/m
      return { r, m_ef, m_ref, k, c };
    });
  }

  /**
   * @param estado estado do corpo rígido (pos, vel, q, omega)
   * @param terreno objeto com altura(x,z) e normal(x,z)
   * @returns { F: [N] corpo, M: [N·m] corpo em torno do CG, tocando, pior_penetracao_m,
   *            v_impacto_m_s (maior velocidade normal de aproximação entre os pontos em contato),
   *            dano, n_pontos, pontos: [{ indice, penetracao_m, Fn_N }] }
   */
  calcular(estado, terreno) {
    const F = [0, 0, 0], M = [0, 0, 0];
    let tocando = false, pior = 0, vImp = 0, nPontos = 0;
    const detalhes = [];
    for (let i = 0; i < this.pontos.length; i++) {
      const pt = this.pontos[i];
      const P = add(estado.pos, qRot(estado.q, pt.r)); // posição do ponto no mundo [m]
      const h = terreno.altura(P[0], P[2]); // m
      if (P[1] >= h) continue;
      const nW = terreno.normal(P[0], P[2]);
      const d = nW[1] * (h - P[1]); // penetração ao longo da normal [m] (chão localmente plano)
      if (d <= 0) continue;
      // Velocidade do ponto no mundo: v_p = v_cg + R (ω × r)   [m/s]
      const vp = add(estado.vel, qRot(estado.q, cross(estado.omega, pt.r)));
      const vn = dot(vp, nW); // m/s (< 0 aproximando)
      // Força normal: Fn = k·d − c·vn, só repulsiva   [N]
      const Fn = Math.max(0, pt.k * d - pt.c * vn);
      // Atrito de Coulomb regularizado: Ft = −v̂t · min(μ Fn, β m_ref |vt| / dt)   [N]
      const vt = sub(vp, scale(nW, vn));
      const vtm = norm(vt);
      let Fw = scale(nW, Fn);
      if (vtm > 1e-9 && Fn > 0) {
        const Ft = Math.min(this.mu * Fn, (this.beta * pt.m_ref * vtm) / this.dt);
        Fw = add(Fw, scale(vt, -Ft / vtm));
      }
      const Fb = qRotInv(estado.q, Fw); // N no corpo
      const Mb = cross(pt.r, Fb); // N·m
      F[0] += Fb[0]; F[1] += Fb[1]; F[2] += Fb[2];
      M[0] += Mb[0]; M[1] += Mb[1]; M[2] += Mb[2];
      tocando = true;
      nPontos++;
      if (d > pior) pior = d;
      if (-vn > vImp) vImp = -vn;
      detalhes.push({ indice: i, penetracao_m: d, Fn_N: Fn });
    }
    return {
      F, M, tocando, pior_penetracao_m: pior, v_impacto_m_s: vImp,
      dano: vImp > V_DANO_M_S, n_pontos: nPontos, pontos: detalhes,
    };
  }
}
