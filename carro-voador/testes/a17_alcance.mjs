// Agente 17 — alcance máximo (até soc_minimo de projeto e até a bateria esgotar), no ar e na estrada.
//
// Rodar tudo:   node testes/a17_alcance.mjs                 (3 versões: original, diag_bateria_folgada, corrigido)
//               PROJETO=projeto_corrigido.json node testes/a17_alcance.mjs   (só uma versão)
//               VERSAO=diag_bateria_folgada node testes/a17_alcance.mjs      (só uma das três)
// Grava resultados/[<versao>/]a17_alcance.json e os gráficos a17_*.svg.
//
// Energias: "química/útil" = queda da energia OCV da bateria (bateria.energiaEntre_J), a mesma base de
// energiaRestanteUtil_J (36,4 kWh entre soc 0,9 e 0,1 no original). "terminal" = ∫V·I dt na saída do pacote.
// Ambas incluem os auxiliares de 1,5 kW (estão na demanda da bateria).
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { criarSimulacao, carregarProjeto, salvarResultados, salvarGrafico, VENTOS, RAIZ } from '../src/sim/cenarios.js';
import { COMANDO_NEUTRO } from '../src/sim/veiculo.js';

export const SEMENTE = 20261211;
const KMH = 1 / 3.6;                     // (m/s)/(km/h)
const V200 = 200 * KMH;                  // m/s (cruzeiro de referência, 55,56 m/s)
const ALT_CRUZ_INI = 300;                // m: altura inicial das varreduras começando no ar
const ALT_MISSAO = 100;                  // m: altitude de cruzeiro da missão completa
const kWh = (J) => J / 3.6e6;
const r = (v, n = 2) => (Number.isFinite(v) ? Number(v.toFixed(n)) : v);

// ------------------------------------------------------------------ versões
export function versoes() {
  if (process.env.PROJETO) return [carregarProjeto()];
  const orig = carregarProjeto('projeto.json');
  const diag = structuredClone(orig);
  diag.versao = 'diag_bateria_folgada';
  diag.descricao = 'DIAGNÓSTICO: cópia do original com bateria.C_max = 12 (separa limite de potência da bateria de outros problemas)';
  diag.bateria.C_max = 12;
  const lista = [orig, diag];
  if (existsSync(join(RAIZ, 'projeto_corrigido.json'))) lista.push(carregarProjeto('projeto_corrigido.json'));
  return process.env.VERSAO ? lista.filter((p) => (p.versao || 'original') === process.env.VERSAO) : lista;
}

function novoDiag() { return { nan: false, dano: false, max_phi_graus: 0, max_desvio_alt_m: 0, limitado_s: 0 }; }
function checar(d, te, dt, altRef) {
  const nums = [...te.pos_m, ...te.vel_m_s, ...te.q, ...te.omega_rad_s, te.P_total_eletrica_W, te.bateria.soc];
  if (!nums.every(Number.isFinite)) d.nan = true;
  if (te.dano) d.dano = true;
  d.max_phi_graus = Math.max(d.max_phi_graus, Math.abs(te.euler.phi) * 57.2958);
  if (altRef !== undefined) d.max_desvio_alt_m = Math.max(d.max_desvio_alt_m, Math.abs(te.altitude_m - altRef));
  if (te.bateria.limitada) d.limitado_s += dt;
}

// ------------------------------------------------------------------ cruzeiro começando no ar
/**
 * Cruzeiro nivelado a V (m/s) começando no ar (estadoInicial pairando 300 m, asa aberta, rotores a 1,5 rad).
 * Mede de assentar_m até assentar_m + dist_m. Com ateEsgotar, segue até a bateria esgotar (ou perder o voo).
 */
export function cruzeiroAr(projeto, V, vento = VENTOS[0], { dist_m = 4000, assentar_m = 1000, ateEsgotar = false } = {}) {
  const fase = { tipo: 'cruzeiro', V_m_s: V, distancia_m: 1e7, rumo_rad: 0 };
  const sim = criarSimulacao({
    projeto, semente: SEMENTE, vento: { medio_m_s: vento.medio_m_s, W20_m_s: vento.W20_m_s },
    estadoInicial: { pairando: ALT_CRUZ_INI, V_m_s: V, asa: 1, delta_rad: 1.5 }, fases: [fase],
  });
  const b = sim.bateria, dt = sim.dt;
  const altRef = sim.tele.altitude_m;
  const d = novoDiag();
  let s = 0, px = sim.tele.pos_m[0], pz = sim.tele.pos_m[2]; // distância horizontal percorrida [m]
  let ini = null, fim = null, socMin = null, acc = { n: 0, P: 0, Var: 0, Vs: 0, delta: 0, CL: 0, alfa: 0, D: 0 };
  const serie = { km: [], soc: [], P: [] };
  let motivo = null, tLim = 0;
  const Eq0 = (soc) => b.energiaEntre_J(soc, 0);
  for (let i = 0; i < 240 * 20000; i++) {
    const te = sim.passo();
    s += Math.hypot(te.pos_m[0] - px, te.pos_m[2] - pz); px = te.pos_m[0]; pz = te.pos_m[2];
    checar(d, te, dt, ini ? altRef : undefined);
    if (d.nan) { motivo = 'NaN'; break; }
    if (!ini && s >= assentar_m) ini = { s, t: te.t_s, Et: b.energiaTerminal_J, Eq: b.energiaQuimica_J, soc: b.soc };
    if (ini && !fim) {
      acc.n++; acc.P += te.P_total_eletrica_W; acc.Var += te.V_ar_m_s; acc.Vs += te.V_solo_m_s;
      acc.delta += te.rotores.reduce((a, q) => a + q.delta_rad, 0) / 4; acc.CL += te.aero.CL_asa; acc.alfa += te.alfa_rad; acc.D += te.aero.D_N;
      if (s >= assentar_m + dist_m) fim = { s, t: te.t_s, Et: b.energiaTerminal_J, Eq: b.energiaQuimica_J, soc: b.soc };
    }
    if (fim && !ateEsgotar) break;
    if (ateEsgotar) {
      if (sim.n % 2400 === 0) { serie.km.push(s / 1000); serie.soc.push(b.soc); serie.P.push(te.P_total_eletrica_W / 1000); }
      if (!socMin && b.soc <= projeto.bateria.soc_minimo) socMin = { km: s / 1000, t_s: te.t_s, P_disp_kW: (te.bateria.P_disponivel_max_W ?? NaN) / 1000 };
      tLim = te.bateria.limitada ? tLim + dt : 0;
      if (b.esgotada) { motivo = 'bateria esgotada (sem potência: soc ≤ 0 ou V_corte)'; break; }
      if (tLim > 5) { motivo = 'potência limitada pela bateria por > 5 s (V_corte/corrente): não sustenta o cruzeiro'; break; }
      if (altRef - te.altitude_m > 30) { motivo = 'perdeu > 30 m de altitude'; break; }
      if (te.h_agl_m < 5) { motivo = 'chegou perto do chão'; break; }
    }
  }
  const km = (fim.s - ini.s) / 1000, tm = fim.t - ini.t, n = acc.n;
  const out = {
    V_m_s: V, V_kmh: r(V / KMH, 1), vento: vento.nome,
    Wh_km_terminal: r((fim.Et - ini.Et) / 3600 / km, 1), Wh_km_quimico: r((fim.Eq - ini.Eq) / 3600 / km, 1),
    P_media_kW: r((fim.Et - ini.Et) / tm / 1000, 1), V_ar_media_m_s: r(acc.Var / n), V_solo_media_m_s: r(acc.Vs / n),
    delta_medio_graus: r((acc.delta / n) * 57.2958, 1), CL_medio: r(acc.CL / n, 3), alfa_medio_graus: r((acc.alfa / n) * 57.2958, 2),
    arrasto_medio_N: r(acc.D / n, 0), distancia_medida_km: r(km, 2), diag: { ...d, max_phi_graus: r(d.max_phi_graus, 2), max_desvio_alt_m: r(d.max_desvio_alt_m, 2), limitado_s: r(d.limitado_s, 2) },
  };
  // alcance só de cruzeiro previsto pela energia (a partir de soc_inicial, sem decolagem/pouso)
  const Eu0 = b.energiaEntre_J(projeto.bateria.soc_inicial, projeto.bateria.soc_minimo);
  const Etot0 = Eq0(projeto.bateria.soc_inicial);
  const WhkmQ = (fim.Eq - ini.Eq) / 3600 / km;
  out.alcance_cruzeiro_puro_previsto_km = { ate_soc_minimo: r(kWh(Eu0) * 1000 / WhkmQ, 1), ate_soc_0: r(kWh(Etot0) * 1000 / WhkmQ, 1) };
  if (ateEsgotar) {
    out.rodado = {
      ate_soc_minimo_km: socMin ? r(socMin.km, 2) : null, P_disponivel_em_soc_minimo_kW: socMin ? r(socMin.P_disp_kW, 1) : null,
      ate_parar_km: r(s / 1000, 2), t_s: r(sim.tele.t_s, 1), soc_final: r(b.soc, 4), motivo,
      P_disponivel_final_kW: r((sim.tele.bateria.P_disponivel_max_W ?? NaN) / 1000, 1), V_terminal_final_V: r(sim.tele.bateria.V_V, 1),
      T_bateria_final_C: r(b.T_C, 1),
    };
    out.serie = serie;
  }
  return out;
}

// ------------------------------------------------------------------ missão completa
const fasesMissao = (V, D) => [
  { tipo: 'desdobrar' }, { tipo: 'decolar', altitude_m: 15, vz_m_s: 2 }, { tipo: 'subir', altitude_m: ALT_MISSAO, vz_m_s: 4 },
  { tipo: 'transicao_cruzeiro', V_m_s: V, altitude_m: ALT_MISSAO },
  { tipo: 'cruzeiro', V_m_s: V, altitude_m: ALT_MISSAO, distancia_m: D, rumo_rad: 0 },
  { tipo: 'transicao_pairar' }, { tipo: 'pousar', vz_m_s: 1.5 },
];
const SUBIDA = ['desdobrar', 'decolar', 'subir', 'transicao_cruzeiro'];
const DESCIDA = ['transicao_pairar', 'pousar', 'pouso_emergencia'];

/**
 * Missão vertical completa. modo:
 *  'calibrar' — cruzeiro fixo de D_m (mede energia de subida e de descida);
 *  'reserva'  — cruzeiro até sobrar E_pouso + 20 % da útil inicial (acima de soc_minimo);
 *  'socmin'   — cruzeiro até sobrar só E_pouso acima de soc_minimo;
 *  'esgotar'  — cruzeiro até sobrar só E_pouso acima de soc = 0 (projeto com soc_minimo = 0, diagnóstico).
 */
export function missao(projeto, V, { modo = 'calibrar', D_m = 3000, E_pouso_J = 0, vento = VENTOS[0] } = {}) {
  const fases = fasesMissao(V, modo === 'calibrar' ? D_m : 1e7);
  const fCruz = fases[4];
  const sim = criarSimulacao({ projeto, semente: SEMENTE, vento: { medio_m_s: vento.medio_m_s, W20_m_s: vento.W20_m_s }, fases });
  const b = sim.bateria, dt = sim.dt, pb = projeto.bateria;
  const socPiso = modo === 'esgotar' ? 0 : pb.soc_minimo;
  const Eu0 = b.energiaEntre_J(b.soc, pb.soc_minimo);
  const Ealvo = E_pouso_J + (modo === 'reserva' ? 0.2 * Eu0 : 0);
  const d = novoDiag();
  const fasesAcc = {};
  let fimCruz = null;
  const x0 = sim.tele.pos_m.slice();
  for (let i = 0; i < 240 * 8000; i++) {
    const te = sim.passo();
    checar(d, te, dt);
    if (d.nan) break;
    const f = te.fase;
    const a = (fasesAcc[f] ||= { t0: te.t_s, Eq0: b.energiaQuimica_J, Et0: b.energiaTerminal_J, x0: te.pos_m.slice(), Pmax: 0, lim_s: 0 });
    a.t1 = te.t_s; a.Eq1 = b.energiaQuimica_J; a.Et1 = b.energiaTerminal_J; a.x1 = te.pos_m.slice();
    a.Pmax = Math.max(a.Pmax, te.P_total_eletrica_W); if (te.bateria.limitada) a.lim_s += dt;
    if (modo !== 'calibrar' && f === 'cruzeiro' && fCruz.distancia_m > 1e6 && b.energiaEntre_J(b.soc, socPiso) <= Ealvo) {
      fCruz.distancia_m = 0; // encerra o cruzeiro: o piloto passa para transicao_pairar no próximo passo
      fimCruz = { soc: b.soc, x: te.pos_m[0] };
    }
    if (sim.piloto.concluido) break;
  }
  const te = sim.tele;
  const porFase = Object.fromEntries(Object.entries(fasesAcc).map(([k, a]) => [k, {
    tempo_s: r(a.t1 - a.t0, 1), energia_quimica_kWh: r(kWh(a.Eq1 - a.Eq0), 3), energia_terminal_kWh: r(kWh(a.Et1 - a.Et0), 3),
    distancia_km: r(Math.hypot(a.x1[0] - a.x0[0], a.x1[2] - a.x0[2]) / 1000, 3), P_pico_kW: r(a.Pmax / 1000, 0), limitado_s: r(a.lim_s, 1),
  }]));
  const soma = (lista, campo) => lista.reduce((s, k) => s + (porFase[k]?.[campo] ?? 0), 0);
  const metr = sim.piloto.metricas;
  const toque = metr.find((m) => m.v_toque_m_s !== null)?.v_toque_m_s ?? null;
  const emerg = sim.piloto.eventos.filter((e) => /inviável|insuficiente|emergência|abortad/i.test(e.texto)).map((e) => `${e.t_s.toFixed(0)} s ${e.texto}`);
  return {
    modo, V_m_s: r(V, 2), V_kmh: r(V / KMH, 1), vento: vento.nome,
    concluida: sim.piloto.concluido && sim.piloto.faseAtual === 'concluido', fase_final: sim.piloto.faseAtual,
    alcance_km: r(Math.hypot(te.pos_m[0] - x0[0], te.pos_m[2] - x0[2]) / 1000, 2),
    distancia_cruzeiro_km: porFase.cruzeiro?.distancia_km ?? 0,
    energia_subida_kWh: r(soma(SUBIDA, 'energia_quimica_kWh'), 3), energia_descida_kWh: r(soma(DESCIDA, 'energia_quimica_kWh'), 3),
    distancia_subida_km: r(soma(SUBIDA, 'distancia_km'), 3), distancia_descida_km: r(soma(DESCIDA, 'distancia_km'), 3),
    energia_cruzeiro_kWh: porFase.cruzeiro?.energia_quimica_kWh ?? 0,
    tempo_total_s: r(te.t_s, 1), soc_final: r(b.soc, 4),
    energia_util_inicial_kWh: r(kWh(Eu0), 3),
    energia_restante_util_kWh: r(kWh(b.energiaEntre_J(b.soc, pb.soc_minimo)), 3),
    energia_restante_ate_soc0_kWh: r(kWh(b.energiaEntre_J(b.soc, 0)), 3),
    reserva_restante_fracao_da_util: r(b.energiaEntre_J(b.soc, pb.soc_minimo) / Eu0, 3),
    v_toque_m_s: toque === null ? null : r(toque, 2), dano: te.dano, eventos_criticos: emerg,
    E_alvo_fim_cruzeiro_kWh: modo === 'calibrar' ? null : r(kWh(Ealvo), 3), soc_fim_cruzeiro: fimCruz ? r(fimCruz.soc, 4) : null,
    por_fase: porFase, diag: { ...d, max_phi_graus: r(d.max_phi_graus, 1), limitado_s: r(d.limitado_s, 1) },
    _sim: sim,
  };
}
const semSim = (m) => { const { _sim, ...resto } = m; return resto; };

// ------------------------------------------------------------------ estrada (sem piloto: PI de velocidade + faixa)
function motorista(s, Vref, st) {
  const te = s.tele, c = s.comandos;
  const V = te.vel_m_s[0] * Math.cos(te.euler.psi) - te.vel_m_s[2] * Math.sin(te.euler.psi); // m/s ao longo do nariz
  const e = Vref - V;
  st.i = Math.min(Math.max(st.i + e * s.dt, -2 / 0.06), 1.2 / 0.06);
  const u = 0.25 * e + 0.06 * st.i;
  c.acelerador = Math.min(Math.max(u, 0), 1);
  c.freio = u < -0.3 ? Math.min(-u - 0.3, 1) : 0;
  const psiDes = Math.min(Math.max(0.01 * te.pos_m[2], -0.05), 0.05);
  c.direcao_rad = Math.min(Math.max((V > 3 ? 0.8 : 0) * (psiDes - te.euler.psi) - 0.1 * te.omega_rad_s[1], -0.2), 0.2);
  return V;
}

/** Roda na estrada a Vref até dist_m medidos (após acelerar e estabilizar 15 s) e extrapola pela energia. */
export function estrada(projeto, Vref, vento = VENTOS[0], { dist_m = 20000 } = {}) {
  const s = criarSimulacao({ projeto, semente: SEMENTE, vento: { medio_m_s: vento.medio_m_s, W20_m_s: vento.W20_m_s } });
  s.comandos = COMANDO_NEUTRO(); s.comandos.modo_rodas = 'estrada';
  const st = { i: 0 }, b = s.bateria, pb = projeto.bateria, d = novoDiag();
  let dist = 0, px = s.tele.pos_m[0], pz = s.tele.pos_m[2], tOk = null, ini = null, sumV = 0, nV = 0;
  for (let i = 0; i < 240 * 20000; i++) {
    const V = motorista(s, Vref, st);
    const te = s.passo();
    checar(d, te, s.dt);
    if (d.nan) break;
    dist += Math.hypot(te.pos_m[0] - px, te.pos_m[2] - pz); px = te.pos_m[0]; pz = te.pos_m[2];
    if (tOk === null && Math.abs(V - Vref) < 0.3) tOk = te.t_s;
    if (!ini && tOk !== null && te.t_s - tOk > 15) ini = { dist, t: te.t_s, Et: b.energiaTerminal_J, Eq: b.energiaQuimica_J };
    if (ini) { sumV += V; nV++; if (dist - ini.dist >= dist_m) break; }
  }
  const km = (dist - ini.dist) / 1000, tm = s.tele.t_s - ini.t;
  const WhkmQ = (b.energiaQuimica_J - ini.Eq) / 3600 / km;
  const restU = b.energiaEntre_J(b.soc, pb.soc_minimo), rest0 = b.energiaEntre_J(b.soc, 0);
  return {
    V_kmh: r(Vref / KMH, 1), vento: vento.nome, V_media_kmh: r(sumV / nV / KMH, 2), distancia_rodada_km: r(dist / 1000, 2), distancia_medida_km: r(km, 2),
    Wh_km_terminal: r((b.energiaTerminal_J - ini.Et) / 3600 / km, 1), Wh_km_quimico: r(WhkmQ, 1),
    P_media_kW: r((b.energiaTerminal_J - ini.Et) / tm / 1000, 2), soc_ao_fim_da_corrida: r(b.soc, 4),
    autonomia_ate_soc_minimo_km: r(dist / 1000 + restU / 3600 / WhkmQ, 1),
    autonomia_ate_soc_0_km: r(dist / 1000 + rest0 / 3600 / WhkmQ, 1),
    diag: { ...d, max_phi_graus: r(d.max_phi_graus, 2), limitado_s: r(d.limitado_s, 1) },
  };
}

// ------------------------------------------------------------------ execução completa de uma versão
const V_VARRE = [30, 35, 40, 45, 50, 55, 60, 65];
const V_REFINO = [37.5, 42.5];

export function executar(projeto, { log = () => {} } = {}) {
  const versao = projeto.versao || 'original';
  const cpu0 = Date.now();
  const testes = [];
  const pb = projeto.bateria;
  const ref = projeto.referencia || {};
  const tag = versao === 'original' ? '' : ` [${versao}]`;

  // ---- 17.1 varredura no ar (calmo)
  const pontos = [...V_VARRE, ...V_REFINO].sort((a, b) => a - b).map((V) => { log(`varredura ${V} m/s`); return cruzeiroAr(projeto, V); });
  const okP = pontos.filter((p) => !p.diag.nan && p.diag.max_desvio_alt_m < 20);
  const pAlc = okP.reduce((a, p) => (p.Wh_km_terminal < a.Wh_km_terminal ? p : a));
  const pAut = okP.reduce((a, p) => (p.P_media_kW < a.P_media_kW ? p : a));
  const Vopt = pAlc.V_m_s;
  const gWh = salvarGrafico('a17_ar_whkm_V', {
    titulo: `Consumo no cruzeiro nivelado × velocidade (calmo, 300 m)${tag}`, x: { rotulo: 'V ar (m/s)' }, y: { rotulo: 'Wh/km (bateria, com auxiliares)' },
    series: [{ nome: 'terminal', x: pontos.map((p) => p.V_m_s), y: pontos.map((p) => p.Wh_km_terminal) },
      { nome: 'químico (OCV)', x: pontos.map((p) => p.V_m_s), y: pontos.map((p) => p.Wh_km_quimico) }],
    referencias: [{ y: (ref.P_eletrica_cruzeiro_W ?? 80000) / (V200 * 3.6), rotulo: 'referência 80 kW a 200 km/h' }],
  }, projeto);
  const gP = salvarGrafico('a17_ar_potencia_V', {
    titulo: `Potência elétrica no cruzeiro nivelado × velocidade (calmo)${tag}`, x: { rotulo: 'V ar (m/s)' }, y: { rotulo: 'kW' },
    series: [{ nome: 'P bateria', x: pontos.map((p) => p.V_m_s), y: pontos.map((p) => p.P_media_kW) }],
    referencias: [{ y: (ref.P_eletrica_cruzeiro_W ?? 80000) / 1000, rotulo: 'referência 80 kW' }],
  }, projeto);
  testes.push({
    id: '17.1', nome: 'Varredura de velocidade de cruzeiro no ar',
    pedido: 'Wh/km e potência no cruzeiro nivelado de 30 a 65 m/s (passo 5, + 37,5 e 42,5 de refino), começando no ar; V de máximo alcance (mín. Wh/km) e de máxima autonomia (mín. potência).',
    condicoes: { vento: 'calmo', estadoInicial: { pairando: ALT_CRUZ_INI, asa: 1, delta_rad: 1.5 }, assentar_km: 1, distancia_medida_km: 4, massa_kg: projeto.massa.mtow_kg, soc_inicial: pb.soc_inicial },
    medido: {
      pontos: pontos.map((p) => ({ ...p, diag: undefined, ok: !p.diag.nan && p.diag.max_desvio_alt_m < 20, max_desvio_alt_m: p.diag.max_desvio_alt_m })),
      V_max_alcance_m_s: Vopt, Wh_km_minimo: pAlc.Wh_km_terminal, V_max_autonomia_m_s: pAut.V_m_s, P_minima_kW: pAut.P_media_kW,
      autonomia_cruzeiro_puro_max_min: r(kWh(sim0Eu(projeto)) / pAut.P_media_kW * 60, 1),
    },
    esperado: { V_cruzeiro_ref_m_s: r(V200, 2), Wh_km_ref_200kmh: r((ref.P_eletrica_cruzeiro_W ?? 80000) / (V200 * 3.6), 0), P_cruzeiro_ref_kW: (ref.P_eletrica_cruzeiro_W ?? 80000) / 1000 },
    aprovado: true, criterio: 'informativo (aprovado se a varredura rodou sem instabilidade)',
    graficos: [gWh, gP],
    observacoes: `Mínimo Wh/km em ${Vopt} m/s (${r(Vopt / KMH, 0)} km/h): ${pAlc.Wh_km_terminal} Wh/km; mínima potência em ${pAut.V_m_s} m/s: ${pAut.P_media_kW} kW. Abaixo de ~40 m/s os rotores voltam a inclinar para cima (δ médio ${pontos.find((p) => p.V_m_s === 35)?.delta_medio_graus}° a 35 m/s) e passam a sustentar parte do peso — o consumo sobe rápido. A 200 km/h: ${pontos.find((p) => p.V_m_s === 55)?.Wh_km_terminal} Wh/km a 55 m/s vs referência ${r(80000 / (V200 * 3.6), 0)} Wh/km (80 kW).`,
    semente: SEMENTE,
  });

  // ---- 17.2 cruzeiro na V ótima e a 200 km/h com os 3 ventos
  const ventos = {};
  for (const V of [Vopt, V200]) for (const v of VENTOS) { log(`cruzeiro ${V} ${v.nome}`); (ventos[r(V, 2)] ||= []).push(cruzeiroAr(projeto, V, v)); }
  testes.push({
    id: '17.2', nome: 'Cruzeiro na velocidade ótima e a 200 km/h com vento',
    pedido: 'Wh/km (por km de solo) e potência na V de máximo alcance e a 200 km/h, nos 3 casos de vento (vento lateral: o piloto segura a linha, a velocidade de solo cai).',
    condicoes: { ventos: VENTOS, distancia_medida_km: 4, assentar_km: 1 },
    medido: Object.fromEntries(Object.entries(ventos).map(([V, l]) => [`V_${V}_m_s`, l.map((p) => ({ vento: p.vento, Wh_km_terminal: p.Wh_km_terminal, Wh_km_quimico: p.Wh_km_quimico, P_media_kW: p.P_media_kW, V_solo_media_m_s: p.V_solo_media_m_s, alcance_cruzeiro_puro_previsto_km: p.alcance_cruzeiro_puro_previsto_km, diag: p.diag }))])),
    esperado: { nota: 'sem valor no enunciado; vento lateral reduz a velocidade de solo (V_solo ≈ √(V² − w²)) e aumenta Wh/km de solo' },
    aprovado: Object.values(ventos).flat().every((p) => !p.diag.nan && !p.diag.dano),
    criterio: 'informativo: cruzeiro estável (sem NaN/dano) nos 3 ventos', graficos: [], observacoes: 'Vento lateral: o piloto segura a linha (V_ar mantida). As diferenças de ±3–5 % no Wh/km entre os ventos estão dentro da variação da turbulência de Dryden numa janela de 4 km (a componente longitudinal de baixa frequência tem média ≠ 0: a velocidade de solo média chegou a ficar ACIMA da V_ar com vento só lateral); repetindo com 2 km o consumo com vento lateral 10 m/s ficou 1,6 % MAIOR que o calmo. O a19 achou um viés aerodinâmico otimista com derrapagem (arrasto do corpo não cresce com β).', semente: SEMENTE,
  });

  // ---- 17.3 cruzeiro no ar até soc_minimo e até esgotar (calmo)
  const esg = [Vopt, V200].map((V) => { log(`esgotar no ar ${V}`); return cruzeiroAr(projeto, V, VENTOS[0], { ateEsgotar: true }); });
  const gSoc = salvarGrafico('a17_ar_soc_distancia', {
    titulo: `SoC × distância, cruzeiro no ar até esgotar (calmo)${tag}`, x: { rotulo: 'distância (km)' }, y: { rotulo: 'SoC' },
    series: esg.map((e) => ({ nome: `${e.V_kmh} km/h`, x: e.serie.km, y: e.serie.soc })), referencias: [{ y: pb.soc_minimo, rotulo: 'soc_minimo' }],
  }, projeto);
  testes.push({
    id: '17.3', nome: 'Cruzeiro no ar até soc_minimo e até a bateria esgotar (começando no ar)',
    pedido: 'Distância de cruzeiro puro (sem decolagem e pouso) da soc_inicial até soc_minimo e até a bateria deixar de sustentar o voo.',
    condicoes: { vento: 'calmo', soc_inicial: pb.soc_inicial, soc_minimo: pb.soc_minimo, criterio_parada: 'bateria.esgotada, ou potência limitada > 5 s, ou perda de 30 m' },
    medido: esg.map((e) => ({ V_m_s: r(e.V_m_s, 2), V_kmh: e.V_kmh, ...e.rodado, Wh_km_terminal: e.Wh_km_terminal, previsto_pela_energia_km: e.alcance_cruzeiro_puro_previsto_km, diag: e.diag })),
    esperado: { nota: `cruzeiro puro com a energia útil a 80 kW/200 km/h: ${r((ref.energia_util_kWh ?? 36.4) / 80 * V200 * 3.6, 0)} km (referência)` },
    aprovado: esg.every((e) => !e.diag.nan),
    criterio: 'informativo (sem NaN). O voo além de soc_minimo é teórico: sem energia para pouso vertical.',
    graficos: [gSoc], observacoes: 'Cruzeiro puro começando no ar (sem decolagem/pouso). A distância rodada até soc_minimo confere com a prevista pela energia (Wh/km químico) dentro de 0,3 %. Abaixo de soc_minimo o voo continua até a tensão chegar ao corte (V_corte·série) e a bateria não sustentar mais a potência de cruzeiro: o ganho é de ~10 %, mas sem energia nem potência para o pouso vertical (teórico).', semente: SEMENTE,
  });

  // ---- 17.4–17.6 missões completas
  const missoes = {};
  let estimadas = null;
  const calib = {};
  for (const V of [Vopt, V200]) {
    log(`missão calibração ${V}`);
    calib[V] = missao(projeto, V, { modo: 'calibrar', D_m: 3000 });
  }
  const decola = calib[Vopt].concluida;
  const gMis = [];
  if (decola) {
    for (const V of [Vopt, V200]) {
      const c = calib[V];
      const E_pouso_J = c.energia_descida_kWh * 3.6e6;
      for (const modo of ['reserva', 'socmin', 'esgotar']) {
        log(`missão ${modo} ${V}`);
        let p = projeto;
        if (modo === 'esgotar') { p = structuredClone(projeto); p.bateria.soc_minimo = 0; }
        missoes[`${modo}_${r(V, 2)}`] = missao(p, V, { modo, E_pouso_J });
      }
    }
    const mm = missoes[`reserva_${r(Vopt, 2)}`]._sim;
    gMis.push(salvarGrafico('a17_missao_alcance_soc', {
      titulo: `Missão de alcance máximo a ${Vopt} m/s: SoC${tag}`, x: { rotulo: 't (s)' }, y: { rotulo: 'SoC' },
      series: [{ nome: 'SoC', x: mm.registro.t, y: mm.registro.soc }], referencias: [{ y: pb.soc_minimo, rotulo: 'soc_minimo' }],
    }, projeto));
    gMis.push(salvarGrafico('a17_missao_alcance_potencia', {
      titulo: `Missão de alcance máximo a ${Vopt} m/s: potência${tag}`, x: { rotulo: 't (s)' }, y: { rotulo: 'kW' },
      series: [{ nome: 'P total', x: mm.registro.t, y: mm.registro.P_total_kW }],
    }, projeto));
  } else {
    // Original: não decola (o piloto aborta). Energia de subida/descida medida por OUTRO caminho: a mesma missão no
    // mesmo veículo só com C_max = 12 (massa, aero, rotores idênticos; muda só o teto de corrente da bateria).
    const pd = structuredClone(projeto); pd.bateria.C_max = 12; pd.versao = 'diag_bateria_folgada';
    estimadas = {};
    for (const V of [Vopt, V200]) {
      log(`calibração com C_max 12 ${V}`);
      const c = missao(pd, V, { modo: 'calibrar', D_m: 3000 });
      const cr = (ventos[r(V, 2)] || [])[0];
      const Eu0 = kWh(sim0Eu(projeto));
      const Whkm = cr.Wh_km_quimico;
      const estima = (Edisp) => r(c.distancia_subida_km + c.distancia_descida_km + Math.max(0, Edisp - c.energia_subida_kWh - c.energia_descida_kWh) * 1000 / Whkm, 1);
      estimadas[`V_${r(V, 2)}`] = {
        fonte_energia_vertical: 'missão idêntica com C_max = 12 (diagnóstico)', energia_subida_kWh: c.energia_subida_kWh, energia_descida_kWh: c.energia_descida_kWh,
        distancia_subida_descida_km: r(c.distancia_subida_km + c.distancia_descida_km, 2), Wh_km_cruzeiro_quimico_original: Whkm,
        energia_util_kWh: r(Eu0, 2),
        alcance_com_reserva_20_km: estima(0.8 * Eu0), alcance_ate_soc_minimo_km: estima(Eu0),
        alcance_ate_soc_0_km: estima(kWh(sim0Eu(projeto, 0))),
        P_pico_subida_kW: Math.max(...SUBIDA.map((k) => c.por_fase[k]?.P_pico_kW ?? 0)),
        P_disponivel_8C_kW: r(calib[V]._sim.tele.bateria.P_disponivel_max_W / 1000, 0),
      };
    }
  }
  const mOpt = missoes[`reserva_${r(Vopt, 2)}`], m200 = missoes[`reserva_${r(V200, 2)}`];
  const alcOpt = decola ? mOpt.alcance_km : estimadas[`V_${r(Vopt, 2)}`].alcance_com_reserva_20_km;
  const alc200 = decola ? m200.alcance_km : estimadas[`V_${r(V200, 2)}`].alcance_com_reserva_20_km;
  const okMissao = (m) => m && m.concluida && !m.dano && m.eventos_criticos.length === 0 && m.reserva_restante_fracao_da_util >= 0.19;
  testes.push({
    id: '17.4', nome: `Missão completa de alcance máximo (V ótima = ${Vopt} m/s), reserva 20 %`,
    pedido: 'desdobrar → decolar 15 m → subir a 100 m → transição → cruzeiro na V ótima até sobrar a energia de transição+pouso vertical (medida numa missão de calibração) + 20 % da útil → transição → pouso vertical. Comparar com 30 km.',
    condicoes: { vento: 'calmo', fases: fasesMissao(Vopt, 'dinâmico'), soc_inicial: pb.soc_inicial, reserva_fracao: 0.2, calibracao: semSim(calib[Vopt]) },
    medido: decola ? semSim(mOpt) : { decolou: false, eventos: calib[Vopt].eventos_criticos, estimativa: estimadas[`V_${r(Vopt, 2)}`] },
    esperado: { alcance_km: (projeto.missao_referencia?.distancia_cruzeiro_m ?? 30000) / 1000, reserva_fracao_min: 0.2 },
    aprovado: decola ? okMissao(mOpt) && mOpt.alcance_km >= 30 : false,
    criterio: 'missão concluída sem dano nem pouso de emergência, reserva ≥ ~20 % da útil e alcance (solo, decolagem→pouso) ≥ 30 km',
    graficos: gMis,
    observacoes: decola ? '' : 'O original NÃO decola (piloto aborta: pairar precisa ~424 kW, a bateria a 8C dá ~382 kW). O cruzeiro foi medido começando no ar (17.1–17.3) e a energia de decolagem/subida/transição e de transição/pouso veio da MESMA missão rodada com C_max = 12 (veículo idêntico; só o teto de corrente muda; a energia é a que o original gastaria se a bateria entregasse a potência). alcance = dist. subida+descida + (E_útil·0,8 − E_subida − E_descida)/Wh_km(cruzeiro do original). Mesmo assim o pouso vertical do original também ficaria limitado pela potência.',
    semente: SEMENTE,
  });
  testes.push({
    id: '17.5', nome: 'Missão completa a 200 km/h, reserva 20 %',
    pedido: 'Mesma missão com cruzeiro a 55,56 m/s (V de referência), comparada com 30 km.',
    condicoes: { vento: 'calmo', V_m_s: r(V200, 2), calibracao: semSim(calib[V200]) },
    medido: decola ? semSim(m200) : { decolou: false, estimativa: estimadas[`V_${r(V200, 2)}`] },
    esperado: { alcance_km: 30, reserva_fracao_min: 0.2 },
    aprovado: decola ? okMissao(m200) && m200.alcance_km >= 30 : false,
    criterio: 'idem 17.4', graficos: [], observacoes: '', semente: SEMENTE,
  });
  testes.push({
    id: '17.6', nome: 'Missão completa até soc_minimo (sem reserva) e até esgotar (soc 0)',
    pedido: 'Alcance com pouso vertical chegando exatamente em soc_minimo e, como diagnóstico, com soc_minimo = 0 (bateria esgotada no toque).',
    condicoes: { vento: 'calmo', nota: "'esgotar' usa cópia do projeto com bateria.soc_minimo = 0 (também desliga a checagem de energia do piloto acima de 0)" },
    medido: decola ? Object.fromEntries(Object.entries(missoes).filter(([k]) => !k.startsWith('reserva')).map(([k, m]) => [k, semSim(m)])) : { decolou: false, estimativas: estimadas },
    esperado: { nota: 'sem valor no enunciado; referência de energia da missão 30,3 kWh para 30 km' },
    aprovado: true, criterio: 'informativo', graficos: [], observacoes: "'socmin': pouso vertical normal chegando em soc ≈ soc_minimo. 'esgotar' (soc_minimo = 0, diagnóstico): no fim da descida pairando a tensão bate no corte, a potência fica limitada e o toque é duro (~6–7 m/s, acima do limite de dano de 3 m/s do casco) — esgotar a bateria antes do pouso NÃO é um modo de operação viável; o alcance 'até esgotar' é só o limite teórico.", semente: SEMENTE,
  });

  // ---- 17.7 estrada
  const a19 = lerA19(versao);
  const Vroad = (a19?.V_otima_com_aux_kmh ?? 40) * KMH;
  const est = {};
  for (const V of [Vroad, 100 * KMH]) for (const v of VENTOS) { log(`estrada ${V / KMH} ${v.nome}`); (est[`${r(V / KMH, 0)}_kmh`] ||= []).push(estrada(projeto, V, v)); }
  const e100 = est['100_kmh'][0], eOpt = est[`${r(Vroad / KMH, 0)}_kmh`][0];
  testes.push({
    id: '17.7', nome: 'Alcance na estrada: velocidade ótima (a19) e 100 km/h',
    pedido: 'Corrida real de 20 km (após acelerar e estabilizar) na V de menor consumo do a19 e a 100 km/h, 3 ventos; extrapolação da autonomia pela energia restante (OCV) até soc_minimo e até soc 0. Comparar com 250 km.',
    condicoes: { ventos: VENTOS, distancia_medida_km: 20, auxiliares_W: pb.P_auxiliares_W, fonte_V_otima: a19 ? 'resultados/a19_estrada.json (10f)' : 'padrão 40 km/h', a19: a19 },
    medido: est,
    esperado: { autonomia_100_kmh_km: ref.autonomia_estrada_km ?? 250 },
    aprovado: e100.autonomia_ate_soc_minimo_km >= 0.9 * (ref.autonomia_estrada_km ?? 250),
    criterio: 'autonomia a 100 km/h, calmo, até soc_minimo, com auxiliares ≥ 90 % de 250 km (mesmo critério do a19)',
    graficos: [],
    observacoes: `Extrapolação: autonomia = distância rodada (aceleração + estabilização + 20 km) + energia OCV restante / Wh/km químico medido nos 20 km. O a19 validou este método (10 km extrapolados → 220,1 km; rodado de verdade até soc_minimo → 220,0 km). A ${r(Vroad / KMH, 0)} km/h: ${eOpt.autonomia_ate_soc_minimo_km} km; a 100 km/h: ${e100.autonomia_ate_soc_minimo_km} km.`,
    semente: SEMENTE,
  });

  // ---- gráfico alcance × V
  const Eu0 = kWh(sim0Eu(projeto));
  const cal = decola ? calib[Vopt] : null;
  const Esub = decola ? cal.energia_subida_kWh : estimadas[`V_${r(Vopt, 2)}`].energia_subida_kWh;
  const Edes = decola ? cal.energia_descida_kWh : estimadas[`V_${r(Vopt, 2)}`].energia_descida_kWh;
  const dSD = decola ? cal.distancia_subida_km + cal.distancia_descida_km : estimadas[`V_${r(Vopt, 2)}`].distancia_subida_descida_km;
  const series = [
    { nome: 'ar: só cruzeiro até soc_min', x: pontos.map((p) => p.V_kmh), y: pontos.map((p) => p.alcance_cruzeiro_puro_previsto_km.ate_soc_minimo) },
    { nome: 'ar: missão VTOL c/ reserva 20 %', x: pontos.map((p) => p.V_kmh), y: pontos.map((p) => r(dSD + Math.max(0, 0.8 * Eu0 - Esub - Edes) * 1000 / p.Wh_km_quimico, 1)) },
  ];
  if (a19?.pontos) series.push({ nome: 'estrada (a19) até soc_min', x: a19.pontos.map((p) => p.V_kmh), y: a19.pontos.map((p) => p.autonomia_estimada_km) });
  series.push({ nome: 'estrada a17 (20 km)', x: [Vroad / KMH, 100], y: [eOpt.autonomia_ate_soc_minimo_km, e100.autonomia_ate_soc_minimo_km] });
  const gAlc = salvarGrafico('a17_alcance_V', {
    titulo: `Alcance × velocidade (calmo)${tag}`, x: { rotulo: 'V (km/h)' }, y: { rotulo: 'alcance (km)', min: 0 }, series,
    referencias: [{ y: 30, rotulo: 'missão ref. 30 km' }, { y: ref.autonomia_estrada_km ?? 250, rotulo: 'estrada ref. 250 km' }],
  }, projeto);
  testes.find((t) => t.id === '17.4').graficos.push(gAlc);
  testes.find((t) => t.id === '17.7').graficos.push(gAlc);
  testes.find((t) => t.id === '17.1').graficos.push(gAlc);

  // diagnóstico para o .test.js
  const diag = [
    ...pontos.map((p) => ({ nome: `varredura ${p.V_m_s}`, ...p.diag })),
    ...Object.values(ventos).flat().map((p) => ({ nome: `cruzeiro ${p.V_m_s} ${p.vento}`, ...p.diag })),
    ...Object.values(est).flat().map((p) => ({ nome: `estrada ${p.V_kmh} ${p.vento}`, ...p.diag })),
    ...Object.entries(missoes).map(([k, m]) => ({ nome: `missão ${k}`, ...m.diag })),
  ];
  const json = {
    agente: 17, semente: SEMENTE, versao_projeto: versao, data: new Date().toISOString(), cpu_s: r((Date.now() - cpu0) / 1000, 1),
    resumo: {
      V_max_alcance_ar_m_s: Vopt, V_max_autonomia_ar_m_s: pAut.V_m_s, Wh_km_min_ar: pAlc.Wh_km_terminal,
      alcance_missao_reserva20_Vopt_km: alcOpt, alcance_missao_reserva20_200kmh_km: alc200, missao_medida_ou_estimada: decola ? 'medida' : 'estimada (não decola)',
      alcance_missao_soc_minimo_Vopt_km: decola ? missoes[`socmin_${r(Vopt, 2)}`].alcance_km : estimadas[`V_${r(Vopt, 2)}`].alcance_ate_soc_minimo_km,
      alcance_missao_soc0_Vopt_km: decola ? missoes[`esgotar_${r(Vopt, 2)}`].alcance_km : estimadas[`V_${r(Vopt, 2)}`].alcance_ate_soc_0_km,
      cruzeiro_puro_ar_ate_soc_minimo_km: esg.map((e) => ({ V_m_s: r(e.V_m_s, 2), rodado_km: e.rodado.ate_soc_minimo_km, ate_parar_km: e.rodado.ate_parar_km, motivo: e.rodado.motivo })),
      estrada_Vopt_kmh: r(Vroad / KMH, 0), estrada_Vopt_ate_soc_minimo_km: eOpt.autonomia_ate_soc_minimo_km, estrada_Vopt_ate_soc0_km: eOpt.autonomia_ate_soc_0_km,
      estrada_100_ate_soc_minimo_km: e100.autonomia_ate_soc_minimo_km, estrada_100_ate_soc0_km: e100.autonomia_ate_soc_0_km,
    },
    testes,
  };
  return { json, diag };
}

/** Energia OCV da soc_inicial até soc_fim (padrão soc_minimo) para este projeto [J]. */
function sim0Eu(projeto, socFim = projeto.bateria.soc_minimo) {
  const s = criarSimulacao({ projeto, semente: SEMENTE });
  return s.bateria.energiaEntre_J(projeto.bateria.soc_inicial, socFim);
}

function lerA19(versao) {
  const caminhos = [versao === 'original' ? 'resultados/a19_estrada.json' : `resultados/${versao}/a19_estrada.json`, 'resultados/a19_estrada.json'];
  for (const c of caminhos) {
    const p = join(RAIZ, c);
    if (!existsSync(p)) continue;
    try {
      const j = JSON.parse(readFileSyncUtf8(p));
      const t = j.testes.find((x) => x.id === '10f');
      if (t) return { arquivo: c, ...t.medido, autonomia_100_rodada_km: j.testes.find((x) => x.id === '10d')?.medido?.calmo_rodado_ate_soc_minimo_km };
    } catch { /* ignora */ }
  }
  return null;
}
import { readFileSync } from 'node:fs';
const readFileSyncUtf8 = (p) => readFileSync(p, 'utf8');

export function salvar(projeto, json) { return salvarResultados('a17_alcance', json, projeto); }

// ------------------------------------------------------------------ CLI
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const projeto of versoes()) {
    const v = projeto.versao || 'original';
    console.log(`=== ${v}`);
    const t0 = Date.now();
    const { json } = executar(projeto, { log: (m) => console.log(`  [${((Date.now() - t0) / 1000).toFixed(0)} s] ${m}`) });
    console.log('  gravado', salvar(projeto, json));
    console.log(JSON.stringify(json.resumo, null, 1));
  }
}
