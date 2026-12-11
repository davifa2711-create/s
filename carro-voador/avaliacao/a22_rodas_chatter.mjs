// Agente 22 — oscilação (chatter) de Ω da roda / Fx do pneu no toque com o chão.
// Solta o carro (braços dobrados, comando neutro) de várias alturas e conta inversões de sinal de Ω
// e de Fx entre passos consecutivos enquanto a roda está no chão.
import { Simulacao, COMANDO_NEUTRO } from '../src/sim/veiculo.js';
import { carregarProjeto } from './a22_util.mjs';
const p = carregarProjeto();
const casos = [[0.3, 0], [1, 0], [2, 0], [5, 0], [1, 10], [2, 20], [5, 20]];
for (const [h, vx] of casos) {
  const s = new Simulacao(p, {});
  s.estado.pos[1] += h; s.estado.vel[0] = vx;
  s.comandos = COMANDO_NEUTRO();
  let ant = null, invO = 0, invF = 0, FxMax = 0, FnMax = 0, passosChao = 0;
  for (let i = 0; i < 240 * 4; i++) {
    s.passo();
    const rr = s._ultimoRes.resRodas.rodas;
    if (ant) for (let k = 0; k < 4; k++) {
      if (!rr[k].no_chao) continue;
      passosChao++;
      if (Math.sign(rr[k].Omega_rad_s) * Math.sign(ant[k].O) < 0 && Math.abs(rr[k].Omega_rad_s) > 5) invO++;
      if (Math.sign(rr[k].Fx_N) * Math.sign(ant[k].F) < 0 && Math.abs(rr[k].Fx_N) > 2000) invF++;
      FxMax = Math.max(FxMax, Math.abs(rr[k].Fx_N)); FnMax = Math.max(FnMax, rr[k].Fz_N);
    }
    ant = rr.map((w) => ({ O: w.Omega_rad_s, F: w.Fx_N }));
  }
  console.log(`queda ${h} m, vx ${vx} m/s: v_toque=${s.v_impacto_max_m_s.toFixed(2)} m/s  Fz_max=${(FnMax / 1000).toFixed(1)} kN  |Fx|max=${(FxMax / 1000).toFixed(1)} kN  ` +
    `inversões Ω(|Ω|>5)=${invO}  inversões Fx(>2 kN)=${invF}  (roda·passos no chão=${passosChao})  vx_final=${s.estado.vel[0].toFixed(2)}`);
}
