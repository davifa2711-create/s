// Agente 23 — missão curta com o piloto automático (src/controle/piloto.js) no projeto original e no corrigido.
// Uso: [FATOR_ESTEIRA=1.03] node avaliacao/a23_missao_piloto.mjs [dist_m=3000] [projeto ...]
// FATOR_ESTEIRA sobrescreve CONFIG_PILOTO.fator_esteira_pairar (1,12 fixo no piloto = download do projeto ORIGINAL).
import { Simulacao } from '../src/sim/veiculo.js';
import { PilotoAutomatico } from '../src/controle/piloto.js';
import { calcularMassaInercia } from '../src/fisica/inercia.js';
import { ler } from './a23_util.mjs';

const dist = Number(process.argv[2] || 3000);
const arqs = process.argv.slice(3).length ? process.argv.slice(3) : ['projeto.json', 'projeto_corrigido.json'];
for (const arq of arqs) {
  const p = ler(arq);
  const V = p.missao_referencia.V_cruzeiro_m_s;
  const fases = [
    { tipo: 'desdobrar' }, { tipo: 'decolar', altitude_m: 15, vz_m_s: 2 }, { tipo: 'subir', altitude_m: 100, vz_m_s: 4 },
    { tipo: 'transicao_cruzeiro', V_m_s: V, altitude_m: 100 }, { tipo: 'cruzeiro', V_m_s: V, altitude_m: 100, distancia_m: dist, rumo_rad: 0 },
    { tipo: 'transicao_pairar' }, { tipo: 'pousar', vz_m_s: 1.5 },
  ];
  const op = process.env.FATOR_ESTEIRA ? { piloto: { fator_esteira_pairar: Number(process.env.FATOR_ESTEIRA) } } : {};
  const piloto = new PilotoAutomatico(p, calcularMassaInercia(p), fases, op);
  const s = new Simulacao(p, { piloto });
  const acc = {}; let hMin = Infinity, satMax = 0, aMax = 0;
  let fase = null;
  s.rodar(Number(process.env.TMAX || 1500), (t) => {
    const f = t.fase; if (!acc[f]) acc[f] = { n: 0, P: 0, Pmax: 0, sat: 0, t0: t.t_s, V: 0, h: 0, theta: 0 };
    const a = acc[f]; a.n++; a.P += t.P_total_eletrica_W; a.Pmax = Math.max(a.Pmax, t.P_total_eletrica_W); a.V += t.V_ar_m_s; a.h += t.altitude_m;
    if (t.rotores.some((r) => r.saturado)) a.sat++; a.t1 = t.t_s;
    a.theta = Math.max(a.theta, Math.abs(t.euler.theta) * 57.3);
    if (f !== fase) fase = f;
  });
  const t = s.tele;
  console.log(`== ${arq}: concluído ${s.piloto.concluido}, t ${t.t_s.toFixed(1)} s, fase final ${t.fase}, dano ${t.dano}, energia ${t.bateria.energia_usada_kWh.toFixed(2)} kWh, SoC ${t.bateria.soc.toFixed(3)}, h ${t.h_agl_m.toFixed(2)} m`);
  console.table(Object.fromEntries(Object.entries(acc).map(([k, a]) => [k, {
    t_s: +(a.t1 - a.t0).toFixed(1), P_media_kW: +(a.P / a.n / 1e3).toFixed(1), P_max_kW: +(a.Pmax / 1e3).toFixed(1), passos_saturados: a.sat,
    V_media: +(a.V / a.n).toFixed(1), h_media: +(a.h / a.n).toFixed(1), theta_max_graus: +a.theta.toFixed(1),
  }])));
  if (s.piloto.eventos?.length) console.log('eventos:', s.piloto.eventos.slice(0, 40).map((e) => `${e.t_s}s ${e.texto}`).join(' | '));
}
