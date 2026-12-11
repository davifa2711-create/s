// Contato do CASCO com o chão (agente 1).
// Cada ponto de projeto.geometria.casco_pontos_m (relativo a O) é convertido para relativo ao CG
// (r = p − cg_O) e, quando penetra o terreno, recebe:
//   - força normal de mola-amortecedor  Fn = max(0, k·d − c·v_n)  [N]  (só repulsiva: sem "cola");
//   - atrito de Coulomb regularizado por uma mola tangencial de aderência ("âncora" no chão):
//       Ft = −k_t·s − c_t·v_t, limitado a |Ft| ≤ μ·Fn; ao escorregar a âncora acompanha o ponto.
//     Assim o casco fica realmente parado numa rampa com inclinação < μ (sem fluência).
// Resultado { F, M } no CORPO, em torno do CG.
//
// Estabilidade a dt = 1/240 s (Euler semi-implícito, integração externa):
//   massa efetiva do corpo no ponto, na direção n:  m_ef = 1 / (1/m + (r×n)ᵀ I⁻¹ (r×n))   [kg]
//   (calculada para n = eixos do corpo; normal → eixo y, tangencial → menor entre x e z).
//   Supõe-se que até N_COMPARTILHADO pontos dividem essa massa (4 cantos do fundo): m_ref = m_ef/N.
//   Rigidez: k = min(K_NOMINAL, m_ref·(OMEGA_DT_MAX/dt)²), i.e. ω_n·dt = sqrt(k/m_ref)·dt ≤ OMEGA_DT_MAX
//   (o método é estável para ω·dt < 2; usamos grande margem).
//   Amortecimento: c = 2ζ·sqrt(k·m_ef) [N·s/m], limitado a c·dt/m_ef ≤ C_DT_MAX/n_tocando, de modo que
//   a soma Σ c_i·dt/m_ef,i (cota superior do autovalor de amortecimento do sistema) fique ≤ C_DT_MAX < 2.
//   Com os números do projeto (m = 1200 kg, I ≈ diag(1476, 2532, 1807) kg·m², dt = 1/240 s) os cantos
//   do fundo ficam com k ≈ 4,1e5 N/m (abaixo dos 2e6 nominais: com 2e6 e Σc·dt/m_ef < 2 o amortecimento
//   possível não chega ao crítico no modo vertical e o casco ricocheteia); o modo vertical com 4 pontos tem
//   ω_n ≈ 37 rad/s (ω·dt ≈ 0,15), arfagem ω_n ≈ 68 rad/s (ω·dt ≈ 0,28). Afundamento estático ≈ 7 mm;
//   queda plana a 5 m/s penetra ≈ 48 mm e não ricocheteia (verificado até 8 m/s e com 30° de rolagem).

import { sub, cross, dot, norm, scale, add, qRot, qRotInv, m3MulV } from '../util/vetor.js';
import { calcularMassaInercia } from './inercia.js';

// Constantes do modelo de contato (não estão no projeto.json); podem ser sobrescritas em `opcoes`.
export const PADRAO = {
  K_NOMINAL_N_M: 2e6, // rigidez nominal por ponto [N/m]
  ZETA: 1.5, // fator de amortecimento nominal (sobreamortecido em relação à massa efetiva do ponto → sem ricochete)
  MU: 0.5, // coeficiente de atrito de Coulomb casco–chão [-]
  N_COMPARTILHADO: 4, // nº de pontos que se supõe dividirem a massa efetiva
  OMEGA_DT_MAX: 0.35, // limite de ω_n·dt [rad] por ponto (com m_ref); escolhido para que haja folga p/ amortecer
  C_DT_MAX: 1.8, // limite de Σ c·dt/m_ef [-] (estabilidade do amortecedor explícito: < 2)
  V_DANO_M_S: 3.0, // velocidade normal de impacto que causa dano [m/s]
};

/** Massa efetiva [kg] de um corpo (m, I⁻¹) num ponto r [m] na direção unitária n (corpo). */
function massaEfetiva(mi, r, n) {
  const rxn = cross(r, n); // m
  return 1 / (1 / mi.massa_kg + dot(rxn, m3MulV(mi.I_inv, rxn)));
}

export class ContatoCasco {
  /**
   * @param projeto objeto de projeto.json
   * @param cg_O_m CG relativo a O [m]
   * @param massaInercia opcional (resultado de calcularMassaInercia); se omitido, é calculado do projeto
   * @param opcoes sobrescreve constantes de PADRAO
   */
  constructor(projeto, cg_O_m, massaInercia = null, opcoes = {}) {
    const mi = massaInercia ?? calcularMassaInercia(projeto);
    const P = { ...PADRAO, ...opcoes };
    this.par = P;
    this.dt = projeto.simulacao?.dt_s ?? 1 / 240; // s
    this.mu = P.MU;
    const w_max = P.OMEGA_DT_MAX / this.dt; // rad/s
    this.pontos = projeto.geometria.casco_pontos_m.map((p) => {
      const r = sub(p, cg_O_m); // m, relativo ao CG
      const m_ef = massaEfetiva(mi, r, [0, 1, 0]); // kg (normal)
      const m_ef_t = Math.min(massaEfetiva(mi, r, [1, 0, 0]), massaEfetiva(mi, r, [0, 0, 1])); // kg (tangencial)
      const k = Math.min(P.K_NOMINAL_N_M, (m_ef / P.N_COMPARTILHADO) * w_max * w_max); // N/m
      const k_t = Math.min(P.K_NOMINAL_N_M, (m_ef_t / P.N_COMPARTILHADO) * w_max * w_max); // N/m
      const c = 2 * P.ZETA * Math.sqrt(k * m_ef); // N·s/m
      const c_t = 2 * P.ZETA * Math.sqrt(k_t * m_ef_t); // N·s/m
      return { r, m_ef, m_ef_t, k, k_t, c, c_t, ancora: null };
    });
  }

  /** Esquece as âncoras de atrito (usar ao teletransportar o corpo). */
  reiniciar() {
    for (const pt of this.pontos) pt.ancora = null;
  }

  /**
   * Chamar uma vez por passo (atualiza as âncoras de atrito estático).
   * @param estado estado do corpo rígido (pos, vel, q, omega)
   * @param terreno objeto com altura(x,z) e normal(x,z)
   * @returns { F: [N] corpo, M: [N·m] corpo em torno do CG, tocando, pior_penetracao_m,
   *            v_impacto_m_s (maior velocidade normal de aproximação entre os pontos em contato),
   *            dano (v_impacto > 3 m/s), n_pontos, pontos: [{ indice, penetracao_m, Fn_N, Ft_N }] }
   */
  calcular(estado, terreno) {
    const dt = this.dt;
    // 1) Pontos em contato.
    const ativos = [];
    for (let i = 0; i < this.pontos.length; i++) {
      const pt = this.pontos[i];
      const Pm = add(estado.pos, qRot(estado.q, pt.r)); // posição do ponto no mundo [m]
      const h = terreno.altura(Pm[0], Pm[2]); // m
      const nW = terreno.normal(Pm[0], Pm[2]);
      const d = nW[1] * (h - Pm[1]); // penetração ao longo da normal [m] (chão localmente plano)
      if (d > 0) ativos.push({ i, pt, Pm, nW, d });
      else pt.ancora = null;
    }
    const n = ativos.length;

    // 2) Forças.
    const F = [0, 0, 0], M = [0, 0, 0];
    let pior = 0, vImp = 0;
    const detalhes = [];
    for (const { i, pt, Pm, nW, d } of ativos) {
      // Velocidade do ponto no mundo: v_p = v_cg + R (ω × r)   [m/s]
      const vp = add(estado.vel, qRot(estado.q, cross(estado.omega, pt.r)));
      const vn = dot(vp, nW); // m/s (< 0 aproximando)
      // Amortecimento limitado pela estabilidade: c·dt/m_ef ≤ C_DT_MAX / n   [N·s/m]
      const c = Math.min(pt.c, (this.par.C_DT_MAX * pt.m_ef) / (n * dt));
      const c_t = Math.min(pt.c_t, (this.par.C_DT_MAX * pt.m_ef_t) / (n * dt));
      // Normal: Fn = k·d − c·vn, só repulsiva   [N]
      const Fn = Math.max(0, pt.k * d - c * vn);

      // Tangencial: mola de aderência até a âncora + amortecedor, saturada em μ·Fn   [N]
      const vt = sub(vp, scale(nW, vn)); // m/s
      if (!pt.ancora) pt.ancora = Pm;
      let s = sub(Pm, pt.ancora); // m
      s = sub(s, scale(nW, dot(s, nW))); // só a parte tangencial
      let Ft = add(scale(s, -pt.k_t), scale(vt, -c_t));
      const Ftm = norm(Ft), lim = this.mu * Fn;
      if (Ftm > lim) {
        // Escorregamento: força de Coulomb e âncora reposicionada para que a mola dê exatamente μ·Fn.
        Ft = Ftm > 1e-12 ? scale(Ft, lim / Ftm) : [0, 0, 0];
        // −k_t·s_novo = Ft  →  âncora = P + Ft/k_t  (Ft é tangencial: a âncora fica no plano do ponto)
        pt.ancora = add(Pm, scale(Ft, 1 / pt.k_t));
      }

      const Fw = add(scale(nW, Fn), Ft); // N, mundo
      const Fb = qRotInv(estado.q, Fw); // N, corpo
      const Mb = cross(pt.r, Fb); // N·m
      F[0] += Fb[0]; F[1] += Fb[1]; F[2] += Fb[2];
      M[0] += Mb[0]; M[1] += Mb[1]; M[2] += Mb[2];
      if (d > pior) pior = d;
      if (-vn > vImp) vImp = -vn;
      detalhes.push({ indice: i, penetracao_m: d, Fn_N: Fn, Ft_N: norm(Ft) });
    }
    return {
      F, M, tocando: n > 0, pior_penetracao_m: pior, v_impacto_m_s: vImp,
      dano: vImp > this.par.V_DANO_M_S, n_pontos: n, pontos: detalhes,
    };
  }
}
