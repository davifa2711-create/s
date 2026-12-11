// Agente 22 — determinismo (bit a bit), independência de ordem entre instâncias, envenenamento por NaN
// e desempenho (CPU por segundo simulado).
// Uso: node avaliacao/a22_determinismo_desempenho.mjs        (perfil: node --cpu-prof --cpu-prof-dir=/tmp/... este arquivo)
import { Simulacao, COMANDO_NEUTRO } from '../src/sim/veiculo.js';
import { PilotoAutomatico } from '../src/controle/piloto.js';
import { carregarProjeto, naoFinitos } from './a22_util.mjs';

const p = carregarProjeto();
const W = p.massa.mtow_kg * p.constantes.g;
const FASES = [{ tipo: 'desdobrar' }, { tipo: 'decolar', altitude_m: 15, vz_m_s: 2 }, { tipo: 'subir', altitude_m: 60, vz_m_s: 4 },
  { tipo: 'transicao_cruzeiro', V_m_s: 55.6, altitude_m: 60 }, { tipo: 'cruzeiro', V_m_s: 55.6, altitude_m: 60, distancia_m: 1000, rumo_rad: 0 }];

function criar(semente, comPiloto = true, vento = { medio_m_s: [0, 0, 10], W20_m_s: 15.4 }) {
  const base = new Simulacao(p, { semente, vento });
  if (!comPiloto) return base;
  return new Simulacao(p, { semente, vento, piloto: new PilotoAutomatico(p, base.mi, FASES) });
}
const assinatura = (s) => JSON.stringify([s.estado, s.bateria.soc, s.bateria.T_K, s.tele.rotores.map((r) => r.T_N)]);

// 1) mesma semente → mesmo resultado (bit a bit)
{
  const a = criar(7), b = criar(7);
  const N = 240 * 40;
  let primeiraDif = null;
  for (let i = 0; i < N; i++) {
    a.passo(); b.passo();
    if (primeiraDif === null && assinatura(a) !== assinatura(b)) primeiraDif = i;
  }
  console.log('determinismo (2 instâncias intercaladas, semente 7, 40 s, piloto + Dryden):', primeiraDif === null ? 'idênticas bit a bit' : `diferem no passo ${primeiraDif}`);
  // sequencial vs intercalado
  const c = criar(7);
  for (let i = 0; i < N; i++) c.passo();
  console.log('sequencial vs intercalado:', assinatura(c) === assinatura(a) ? 'idênticos' : 'DIFEREM');
  const d = criar(8); for (let i = 0; i < N; i++) d.passo();
  console.log('semente diferente muda o resultado:', assinatura(d) !== assinatura(a));
  console.log('fase final:', a.tele.fase, ' t =', a.t.toFixed(2), ' pos =', a.estado.pos.map((x) => x.toFixed(1)).join(','));
}

// 2) mutação de estado compartilhado: tele.pos_m é o mesmo array do estado?
{
  const s = criar(1, false);
  s.passo();
  const t = s.tele;
  console.log('tele.pos_m === estado.pos:', t.pos_m === s.estado.pos, '; tele.q === estado.q:', t.q === s.estado.q,
    '; tele.cg_O_m === mi.cg_O_m:', t.cg_O_m === s.mi.cg_O_m);
  // um consumidor que altere a telemetria altera a física?
  t.pos_m[1] += 100;
  console.log('  alterar tele.pos_m[1] (+100 m) muda estado.pos[1]:', s.estado.pos[1] > 50);
}

// 3) NaN em comando de superfície envenena a simulação para sempre
{
  const s = new Simulacao(p, { estadoInicial: { pairando: 50 } });
  const c = COMANDO_NEUTRO(); c.abertura_braco_cmd = 1; c.rotores.forEach((r) => (r.T_cmd_N = W / 4)); c.modo_rodas = 'voo';
  s.comandos = { ...c, profundor_rad: NaN };
  s.passo();
  s.comandos = c; // comando volta ao normal
  for (let i = 0; i < 240; i++) s.passo();
  console.log('profundor NaN por 1 passo → após 1 s com comando normal: sup =', JSON.stringify(s.sup), ' estado finito:', naoFinitos(s.estado).length === 0);
  const s2 = new Simulacao(p, { estadoInicial: { pairando: 50 } });
  s2.comandos = { ...c, rotores: c.rotores.map((r) => ({ ...r, T_cmd_N: Infinity })) };
  for (let i = 0; i < 240; i++) s2.passo();
  console.log('T_cmd = Infinity em todos os rotores → T_N =', s2.tele.rotores.map((r) => r.T_N.toFixed(1)).join(','), ' vz =', s2.tele.vz_m_s.toFixed(2));
}

// 4) desempenho
function medir(nome, s, t_s) {
  const n = Math.round(t_s / s.dt);
  const t0 = process.cpuUsage();
  const w0 = performance.now();
  for (let i = 0; i < n; i++) s.passo();
  const cpu = process.cpuUsage(t0);
  const ms = (cpu.user + cpu.system) / 1000;
  console.log(`desempenho ${nome}: ${(ms / t_s).toFixed(1)} ms de CPU por s simulado (${(t_s * 1000 / ms).toFixed(1)}× tempo real; parede ${(performance.now() - w0).toFixed(0)} ms), registro com ${s.registro.t.length} amostras`);
}
medir('chão parado, sem controle', criar(1, false), 20);
{
  const s = new Simulacao(p, { estadoInicial: { pairando: 50, asa: 1, V_m_s: 50, delta_rad: 1.4 } });
  const c = COMANDO_NEUTRO(); c.abertura_braco_cmd = 1; c.abertura_asa_cmd = 1; c.modo_rodas = 'voo';
  c.rotores.forEach((r) => { r.T_cmd_N = 400; r.delta_cmd_rad = 1.4; });
  s.comandos = c;
  medir('voo à frente, asa aberta, sem controle', s, 10);
}
medir('missão com piloto + Dryden', criar(3), 40);
