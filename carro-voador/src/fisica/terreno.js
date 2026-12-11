// Terreno: chão plano em Y = altura_base (padrão 0) com rampas ao longo de +X (agente 1).
// Rampa { x0, x1, inclinacao }: entre x0 e x1 [m] o chão varia com declividade dh/dx = inclinacao
// (fração; 0,10 = 10 %; negativa = descida) e depois de x1 permanece no nível atingido
// Δh = inclinacao·(x1 − x0) [m]. Várias rampas se somam. O terreno não varia em Z.

import { normalize } from '../util/vetor.js';

export class Terreno {
  constructor({ rampas = [], altura_base_m = 0 } = {}) {
    this.altura_base_m = altura_base_m;
    this.rampas = rampas.map((r) => {
      const x0 = Math.min(r.x0, r.x1), x1 = Math.max(r.x0, r.x1);
      return { x0, x1, inclinacao: r.inclinacao };
    });
  }

  /** Altura do chão (Y do mundo, m) no ponto (x, z) [m]. */
  altura(x, z) {
    let h = this.altura_base_m;
    for (const r of this.rampas) {
      // Δh = s · (min(x, x1) − x0) para x > x0   [m]
      if (x > r.x0) h += r.inclinacao * (Math.min(x, r.x1) - r.x0);
    }
    return h;
  }

  /** Declividade dh/dx no ponto (adimensional). Nas bordas x0/x1 vale a do trecho à direita. */
  declividade(x, z) {
    let s = 0;
    for (const r of this.rampas) if (x >= r.x0 && x < r.x1) s += r.inclinacao;
    return s;
  }

  /** Normal unitária do chão no mundo: n ∝ (−dh/dx, 1, −dh/dz). */
  normal(x, z) {
    const s = this.declividade(x, z);
    return normalize([s === 0 ? 0 : -s, 1, 0]);
  }
}
