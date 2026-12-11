// Agente 22 — utilidades comuns dos scripts de estresse (não altera o simulador).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
export const carregarProjeto = () => JSON.parse(readFileSync(process.env.PROJETO || join(RAIZ, 'projeto.json'), 'utf8'));

/** Percorre um objeto e devolve caminhos com valores numéricos não finitos. */
export function naoFinitos(obj, caminho = '', saida = [], prof = 0) {
  if (prof > 6 || saida.length > 20) return saida;
  if (typeof obj === 'number') { if (!Number.isFinite(obj)) saida.push(`${caminho}=${obj}`); return saida; }
  if (Array.isArray(obj)) { obj.forEach((v, i) => naoFinitos(v, `${caminho}[${i}]`, saida, prof + 1)); return saida; }
  if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) naoFinitos(v, caminho ? `${caminho}.${k}` : k, saida, prof + 1);
  return saida;
}

/** Invariantes físicas de uma telemetria. Devolve lista de violações (strings). */
export function invariantes(tele, sim) {
  const v = [];
  const nf = naoFinitos(tele).filter((s) => !s.startsWith('h_rodas_m') || !s.includes('Infinity'));
  if (nf.length) v.push('não finito: ' + nf.slice(0, 5).join(', '));
  const b = tele.bateria;
  if (b.soc < 0) v.push(`SoC<0 (${b.soc})`);
  if (b.soc > 1 + 1e-9) v.push(`SoC>1 (${b.soc})`);
  if (b.T_C > 120 || b.T_C < -60) v.push(`T_bat absurda ${b.T_C}`);
  tele.rotores.forEach((r, i) => {
    if (r.P_eixo_W < -1e-9) v.push(`rotor${i + 1} P_eixo<0`);
    if (r.P_eletrica_W < -1e-9) v.push(`rotor${i + 1} P_el<0`);
    if (r.P_eixo_W > 110000 * 1.001) v.push(`rotor${i + 1} P_eixo>110kW (${r.P_eixo_W.toFixed(0)})`);
    if (r.abertura_braco < 1 - 1e-9 && r.T_N > 1) v.push(`rotor${i + 1} empuxo ${r.T_N.toFixed(1)} N com braço ${r.abertura_braco.toFixed(3)}`);
    if (r.falho && r.P_eletrica_W > 1 && sim && sim.t > (sim._tFalha?.[i] ?? 0) + 0.5) v.push(`rotor${i + 1} falho consumindo ${r.P_eletrica_W.toFixed(0)} W`);
  });
  if (tele.abertura_asa <= 0 && Math.abs(tele.aero.CL_asa) > 1e-9) v.push(`CL_asa ${tele.aero.CL_asa} com asa recolhida`);
  const q = tele.q; const nq = Math.hypot(...q);
  if (Math.abs(nq - 1) > 1e-9) v.push(`|q|=${nq}`);
  if (Math.hypot(...tele.omega_rad_s) > 50) v.push(`|ω| = ${Math.hypot(...tele.omega_rad_s).toFixed(1)} rad/s`);
  if (Math.hypot(...tele.vel_m_s) > 200) v.push(`|v| = ${Math.hypot(...tele.vel_m_s).toFixed(1)} m/s`);
  return v;
}

/** Roda uma simulação passo a passo coletando a primeira violação de cada tipo. */
export function rodarComChecagem(sim, t_s, { aoPasso, parar = false } = {}) {
  const viol = new Map();
  const n = Math.round(t_s / sim.dt);
  let i = 0;
  for (; i < n; i++) {
    if (aoPasso) aoPasso(sim, i);
    const tele = sim.passo();
    for (const s of invariantes(tele, sim)) {
      const chave = s.replace(/[-\d.e+]+/g, '#');
      if (!viol.has(chave)) viol.set(chave, { t_s: +tele.t_s.toFixed(4), msg: s });
    }
    if (parar && viol.size) break;
    if (!Number.isFinite(tele.pos_m[1])) break;
  }
  return { violacoes: [...viol.values()], tele: sim.tele, passos: i };
}

export const resumo = (t) => ({
  t: +t.t_s.toFixed(3), pos: t.pos_m.map((x) => +x.toFixed(3)), vel: t.vel_m_s.map((x) => +x.toFixed(3)),
  euler_graus: Object.fromEntries(Object.entries(t.euler).map(([k, x]) => [k, +(x * 180 / Math.PI).toFixed(2)])),
  soc: +t.bateria.soc.toFixed(5), T_bat: +t.bateria.T_C.toFixed(2), P_kW: +(t.P_total_eletrica_W / 1000).toFixed(2),
  dano: t.dano,
});
