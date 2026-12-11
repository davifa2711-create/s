// Agente 22 — pontos de casco da ponta da asa e dos braços valem mesmo com asa recolhida / braços dobrados.
// Curva no modo estrada a 30 m/s com esterço máximo: quais pontos do casco tocam o chão?
import { Simulacao, COMANDO_NEUTRO } from '../src/sim/veiculo.js';
import { carregarProjeto } from './a22_util.mjs';
const p = carregarProjeto();
const s = new Simulacao(p, {});
s.estado.vel[0] = 30;
s.comandos = { ...COMANDO_NEUTRO(), acelerador: 0.3, direcao_rad: 0.6 };
const tocados = new Map();
for (let i = 0; i < 240 * 10; i++) {
  s.passo();
  for (const pt of s._ultimoRes.resCasco.pontos) {
    const k = JSON.stringify(p.geometria.casco_pontos_m[pt.indice]);
    if (!tocados.has(k)) tocados.set(k, { t_s: +s.t.toFixed(3), phi_graus: +(s.tele.euler.phi * 57.3).toFixed(1), Fn_N: Math.round(pt.Fn_N) });
  }
}
console.log('abertura_asa =', s.abertura_asa, ' abertura_braco =', s.rotores.map((r) => r.abertura_braco));
console.log('pontos do casco que tocaram o chão (pos. de projeto, rel. O):');
for (const [k, v] of tocados) console.log(' ', k, v);
console.log('final: phi =', (s.tele.euler.phi * 57.3).toFixed(1), '°, dano =', s.dano, ', eventos =', s.eventos.map((e) => e.texto));
