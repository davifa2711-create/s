// Agente 22 — repartição do teto de potência da bateria entre rotores (veiculo.js, passo 4):
// a fração de cada rotor é a sua parcela da potência do passo ANTERIOR. Com a bateria no limite,
// um rotor que estava com pouca potência fica preso nela (nunca recupera a parcela).
// O corpo é mantido preso (estado restaurado a cada passo) para isolar a repartição da dinâmica.
import { Simulacao, COMANDO_NEUTRO } from '../src/sim/veiculo.js';
import { carregarProjeto } from './a22_util.mjs';
const p = carregarProjeto();
for (const T_outros of [2600, 3300, 3600]) {
  const s = new Simulacao(p, { estadoInicial: { pairando: 200 } });
  const c = COMANDO_NEUTRO(); c.abertura_braco_cmd = 1; c.modo_rodas = 'voo';
  c.rotores.forEach((r, i) => (r.T_cmd_N = i === 0 ? 0 : T_outros));
  s.comandos = c;
  const fixo = JSON.parse(JSON.stringify(s.estado));
  const passo = () => { s.passo(); s.estado = JSON.parse(JSON.stringify(fixo)); };
  for (let i = 0; i < 240; i++) passo();
  c.rotores[0].T_cmd_N = T_outros; // agora o rotor 1 pede o mesmo que os outros
  const linhas = [];
  for (let i = 1; i <= 240 * 3; i++) {
    passo();
    if (i % 120 === 0) linhas.push(`  t+${(i / 240).toFixed(1)} s: T = ${s.tele.rotores.map((r) => r.T_N.toFixed(0)).join(', ')} N; P_el = ${s.tele.rotores.map((r) => (r.P_eletrica_W / 1000).toFixed(1)).join(', ')} kW; bateria limitada=${s.tele.bateria.limitada}, P_disp=${(s.tele.bateria.P_disponivel_max_W / 1000).toFixed(0)} kW`);
  }
  console.log(`T_cmd dos rotores 2–4 = ${T_outros} N; rotor 1 passa de 0 para ${T_outros} N:`);
  console.log(linhas.join('\n'));
}
