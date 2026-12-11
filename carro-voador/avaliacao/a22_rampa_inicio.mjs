// Agente 22 — estado inicial 'chao' sobre rampa: o carro é posto nivelado na altura do terreno em x = 0,
// sem acompanhar a declividade; as rodas/casco dianteiros nascem enterrados.
import { Simulacao, COMANDO_NEUTRO } from '../src/sim/veiculo.js';
import { Terreno } from '../src/fisica/terreno.js';
import { carregarProjeto } from './a22_util.mjs';
const p = carregarProjeto();
for (const inc of [0.05, 0.1, 0.2, 0.3]) {
  const s = new Simulacao(p, { terreno: new Terreno({ rampas: [{ x0: -50, x1: 50, inclinacao: inc }] }) });
  s.comandos = { ...COMANDO_NEUTRO(), freio: 1 };
  let Fmax = 0, penMax = 0, thetaMax = 0, vyMax = 0;
  for (let i = 0; i < 240 * 6; i++) {
    s.passo();
    const r = s._ultimoRes;
    Fmax = Math.max(Fmax, ...r.resRodas.forcas_normais_N);
    penMax = Math.max(penMax, r.resCasco.pior_penetracao_m);
    thetaMax = Math.max(thetaMax, Math.abs(s.tele.euler.theta));
    vyMax = Math.max(vyMax, s.estado.vel[1]);
  }
  console.log(`rampa ${(inc * 100).toFixed(0)}%: Fz roda máx ${(Fmax / 1000).toFixed(1)} kN (estática ≈ 2,9 kN), penetração casco máx ${penMax.toFixed(3)} m, ` +
    `vy máx ${vyMax.toFixed(2)} m/s, |θ| máx ${(thetaMax * 57.3).toFixed(1)}° (rampa ${(Math.atan(inc) * 57.3).toFixed(1)}°), dano=${s.dano}, x final ${s.estado.pos[0].toFixed(2)} m`);
}
