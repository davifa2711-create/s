// Agente 12 — Testes 3 (transição pairar → cruzeiro a 200 km/h) e 4 (cruzeiro de 30 km a 200 km/h),
// mais uma varredura curta de velocidade de cruzeiro (35–60 m/s, 3 km cada, vento calmo).
//
// Rodar tudo (3 versões de projeto × 3 ventos):   node testes/a12_transicao_cruzeiro.mjs
// Só uma versão:  PROJETO=projeto_corrigido.json node testes/a12_transicao_cruzeiro.mjs
//                 PROJETO=diag_bateria_folgada   node testes/a12_transicao_cruzeiro.mjs   (original com C_max = 12)
// Grava resultados/a12_transicao_cruzeiro.json (+ SVG) e resultados/<versao>/... para as outras versões.
// Também é importado por testes/a12_transicao_cruzeiro.test.js (subconjunto rápido, sem gravar).
//
// Unidades: SI em todo o código (m, s, N, W, J, rad); km/h, kWh, Wh/km, °C e graus só nos campos rotulados.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarSimulacao, carregarProjeto, salvarResultados, salvarGrafico, VENTOS, RAIZ } from '../src/sim/cenarios.js';
import { qRot, add, dot, norm, scale } from '../src/util/vetor.js';
import { arrastoParasitaDetalhado } from '../src/aero/aerodinamica.js';

export const SEMENTE = 20261211;
export const V_CRUZEIRO_M_S = 55.6; // [m/s] 200 km/h
const GRAUS = 180 / Math.PI; // [graus/rad]
const ALT_TRANS_M = 150; // [m] altitude da transição
const ALT_CRUZ_M = 300; // [m] altitude do cruzeiro isolado
const V_METRICA_M_S = 15; // [m/s] α e margem de estol só contam acima desta V_ar (mesmo critério do piloto)
const r = (v, n = 3) => (v === null || v === undefined || !Number.isFinite(v) ? (v ?? null) : Number(v.toFixed(n)));

// ------------------------------------------------------------------------------------- versões
/** Lista de versões a rodar: [{ versao, projeto, rotulo }]. Respeita PROJETO=... (uma só). */
export function versoes(env = process.env.PROJETO) {
  const diag = () => {
    const p = carregarProjeto('projeto.json');
    p.bateria.C_max = 12; // [1/h] DIAGNÓSTICO: separa o limite de corrente da bateria dos outros problemas
    p.versao = 'diag_bateria_folgada';
    return { versao: p.versao, projeto: p, rotulo: 'DIAGNÓSTICO: original com bateria.C_max = 12 (não é projeto proposto)' };
  };
  if (env === 'diag_bateria_folgada') return [diag()];
  if (env) {
    const p = carregarProjeto(env);
    return [{ versao: p.versao || 'original', projeto: p, rotulo: `projeto de ${env}` }];
  }
  const lista = [{ versao: 'original', projeto: carregarProjeto('projeto.json'), rotulo: 'projeto.json como está' }, diag()];
  if (existsSync(join(RAIZ, 'projeto_corrigido.json'))) {
    const p = carregarProjeto('projeto_corrigido.json');
    lista.push({ versao: p.versao || 'corrigido', projeto: p, rotulo: 'projeto_corrigido.json (agente 23)' });
  }
  return lista;
}

// ------------------------------------------------------------------------------------- utilidades
function novaSim(projeto, vento, op) {
  return criarSimulacao({ projeto, semente: SEMENTE, vento: { medio_m_s: vento.medio_m_s, W20_m_s: vento.W20_m_s }, ...op });
}

/** Diagnóstico de sanidade numérica/estabilidade (o que o .test.js verifica). */
function novoDiag() {
  return { nan: false, max_phi_graus: 0, max_theta_graus: 0, max_omega_rad_s: 0, dano: false, passos: 0 };
}
function acumularDiag(d, te, noArPleno) {
  d.passos++;
  const v = [...te.pos_m, ...te.vel_m_s, ...te.q, ...te.omega_rad_s, te.P_total_eletrica_W, te.bateria.soc, te.alfa_rad];
  if (!v.every(Number.isFinite)) d.nan = true;
  if (noArPleno) {
    d.max_phi_graus = Math.max(d.max_phi_graus, Math.abs(te.euler.phi) * GRAUS);
    d.max_theta_graus = Math.max(d.max_theta_graus, Math.abs(te.euler.theta) * GRAUS);
    d.max_omega_rad_s = Math.max(d.max_omega_rad_s, norm(te.omega_rad_s));
  }
  if (te.dano) d.dano = true;
}

/** Força total dos rotores no mundo [N] (empuxo + H), a partir do último resultado da montagem. */
function forcaRotoresMundo(sim) {
  const rr = sim._ultimoRes?.resRot || [];
  let F = [0, 0, 0];
  for (const x of rr) F = add(F, x.F);
  return qRot(sim.estado.q, F);
}

/** Arrasto por componente da aero [N] (projeção de −F sobre a direção do vento relativo, no corpo). */
function arrastoComponentes(ra, uCG) {
  const V = norm(uCG);
  if (!ra?.componentes || V < 1) return null;
  const uh = scale(uCG, 1 / V);
  const out = {};
  for (const [k, c] of Object.entries(ra.componentes)) out[k] = c ? -dot(c.F, uh) : 0;
  return out;
}

/** Recalcula a aero no estado atual SEM a esteira dos rotores (diagnóstico: quanto arrasto a esteira acrescenta). */
function aeroSemEsteira(sim) {
  const uCG = sim._uCG;
  if (!uCG) return null;
  const w_ar = (p) => scale(sim._uArCorpo(p), -1);
  return sim.aero.calcular({
    w_ar, rho: sim.tele.rho, u_ar_cg: uCG, h_solo_m: Math.max(0.05, sim.tele.h_agl_m),
    abertura_asa: sim.abertura_asa, ...sim.sup,
  });
}

// ------------------------------------------------------------------------------------- teste 3
const FASES_DECOLAGEM = [
  { tipo: 'desdobrar' },
  { tipo: 'decolar', altitude_m: 15, vz_m_s: 2 },
  { tipo: 'subir', altitude_m: ALT_TRANS_M, vz_m_s: 3 },
];
const FASES_TRANSICAO = [
  { tipo: 'transicao_cruzeiro', V_m_s: V_CRUZEIRO_M_S, altitude_m: ALT_TRANS_M },
  { tipo: 'cruzeiro', V_m_s: V_CRUZEIRO_M_S, altitude_m: ALT_TRANS_M, distancia_m: 1500, rumo_rad: 0 },
];

/**
 * Executa uma transição. modo: 'completo' (decola do chão), 'pairando' (começa pairando a 150 m, braços abertos,
 * asa fechada) ou 'lento_asa' (diagnóstico: começa a 150 m com asa aberta a 30 m/s ≈ V_estol).
 */
export function rodarTransicao(projeto, vento, modo = 'completo') {
  const op = modo === 'completo'
    ? { fases: [...FASES_DECOLAGEM, ...FASES_TRANSICAO] }
    : modo === 'pairando'
      ? { fases: FASES_TRANSICAO, estadoInicial: { pairando: ALT_TRANS_M } }
      : { fases: FASES_TRANSICAO, estadoInicial: { pairando: ALT_TRANS_M, asa: 1, V_m_s: 30, delta_rad: 0.5 } };
  const sim = novaSim(projeto, vento, op);
  const diag = novoDiag();
  const m = {
    t0: null, t1: null, alt0: null, x0: null, alt_min: Infinity, alt_max: -Infinity, P_pico_W: 0, alfa_max: -Infinity,
    alfa_faixa_max: -Infinity, margem_min: Infinity, theta_min: Infinity, theta_max: -Infinity, n_max: 0, t_limitada_s: 0,
    estolou: false, t_asa_aberta: null, t_V95: null, E0: null, E1: null, Vfim: null, dfim: null,
    t_toque: null, vz_toque: null, V_toque: null,
    pos_alt_min: Infinity, pos_alt_max: -Infinity, pos_alfa_max: -Infinity, pos_margem_min: Infinity,
  };
  const s = { t: [], V: [], alt: [], alfa: [], alfa_faixa: [], delta: [], P: [], margem: [] };
  let tDano = null, tChao = 0, k = 0;
  const dt = sim.dt;
  sim.rodar(400, (te) => {
    const fase = te.fase;
    const voando = te.h_agl_m > 3 && !te.rodas.tocando;
    acumularDiag(diag, te, voando);
    const V = te.V_ar_m_s;
    if (fase === 'transicao_cruzeiro') {
      if (m.t0 === null) { m.t0 = te.t_s; m.alt0 = te.altitude_m; m.x0 = te.pos_m.slice(); m.E0 = te.bateria.energia_usada_kWh; }
      m.t1 = te.t_s; m.E1 = te.bateria.energia_usada_kWh;
      m.alt_min = Math.min(m.alt_min, te.altitude_m); m.alt_max = Math.max(m.alt_max, te.altitude_m);
      m.P_pico_W = Math.max(m.P_pico_W, te.P_total_eletrica_W);
      if (te.bateria.limitada) m.t_limitada_s += dt;
      if (m.t_asa_aberta === null && te.abertura_asa >= 0.98) m.t_asa_aberta = te.t_s;
      if (m.t_V95 === null && V >= 0.95 * V_CRUZEIRO_M_S) m.t_V95 = te.t_s;
      m.Vfim = V; m.dfim = te.rotores.reduce((a, x) => a + x.delta_rad, 0) / 4;
      if (voando) {
        m.theta_min = Math.min(m.theta_min, te.euler.theta); m.theta_max = Math.max(m.theta_max, te.euler.theta);
        m.n_max = Math.max(m.n_max, te.fator_carga_n);
      }
      if (V > V_METRICA_M_S && te.abertura_asa > 0.5) {
        m.alfa_max = Math.max(m.alfa_max, te.alfa_rad);
        m.alfa_faixa_max = Math.max(m.alfa_faixa_max, te.aero.alfa_max_faixa_rad);
        m.margem_min = Math.min(m.margem_min, te.aero.margem_estol);
        if (te.aero.estolada) m.estolou = true;
      }
    } else if (fase === 'cruzeiro' || (fase === 'concluido' && m.t0 !== null)) {
      m.pos_alt_min = Math.min(m.pos_alt_min, te.altitude_m); m.pos_alt_max = Math.max(m.pos_alt_max, te.altitude_m);
      if (V > V_METRICA_M_S) {
        m.pos_alfa_max = Math.max(m.pos_alfa_max, te.alfa_rad);
        m.pos_margem_min = Math.min(m.pos_margem_min, te.aero.margem_estol);
      }
    }
    if (++k % 24 === 0) { // 10 Hz
      s.t.push(te.t_s); s.V.push(V); s.alt.push(te.altitude_m); s.alfa.push(te.alfa_rad * GRAUS);
      s.alfa_faixa.push(te.aero.alfa_max_faixa_rad * GRAUS);
      s.delta.push((te.rotores.reduce((a, x) => a + x.delta_rad, 0) / 4) * GRAUS);
      s.P.push(te.P_total_eletrica_W / 1000); s.margem.push(te.aero.margem_estol);
    }
    // queda: para alguns segundos depois de bater / ficar no chão
    if (te.dano && tDano === null) tDano = te.t_s;
    if (m.t0 !== null && te.rodas.tocando) {
      tChao += dt;
      if (m.t_toque === null) { m.t_toque = te.t_s - m.t0; m.vz_toque = te.vz_m_s; m.V_toque = Math.hypot(te.vel_m_s[0], te.vel_m_s[2]); }
    } else tChao = 0;
    if ((tDano !== null && te.t_s - tDano > 3) || tChao > 3) return false;
    return true;
  });
  const p = sim.piloto;
  const met = p.metricas.find((x) => x.tipo === 'transicao_cruzeiro') || null;
  const concluida = !!p.eventos.find((e) => /Fim da fase transicao_cruzeiro/.test(e.texto))
    && !p.eventos.find((e) => /tempo máximo/.test(e.texto)) && !sim.dano && m.t_toque === null;
  const abortou = p.eventos.find((e) => /inviável|abortada/.test(e.texto));
  const fim = Number.isFinite(m.alt_min);
  const medido = {
    decolou: modo === 'completo' ? m.t0 !== null : null,
    transicao_iniciada: m.t0 !== null,
    transicao_concluida: concluida,
    caiu_no_solo: m.t_toque !== null,
    queda: m.t_toque !== null ? { t_desde_inicio_s: r(m.t_toque, 2), vz_toque_m_s: r(m.vz_toque, 2), V_horizontal_toque_m_s: r(m.V_toque, 2) } : null,
    dano_casco: !!sim.dano,
    v_impacto_max_m_s: r(sim.v_impacto_max_m_s, 2),
    tempo_transicao_s: met ? r(met.tempo_s, 2) : null,
    tempo_abertura_asa_s: m.t_asa_aberta !== null ? r(m.t_asa_aberta - m.t0, 2) : null,
    tempo_aceleracao_s: m.t_asa_aberta !== null && met && concluida ? r(m.t0 + met.tempo_s - m.t_asa_aberta, 2) : null,
    tempo_ate_95pct_V_s: m.t_V95 !== null ? r(m.t_V95 - m.t0, 2) : null,
    distancia_m: met ? r(met.distancia_m, 1) : null,
    altitude_entrada_m: r(m.alt0, 2),
    perda_altitude_max_m: fim ? r(Math.max(0, m.alt0 - m.alt_min), 2) : null,
    ganho_altitude_max_m: fim ? r(Math.max(0, m.alt_max - m.alt0), 2) : null,
    alfa_max_corpo_graus: Number.isFinite(m.alfa_max) ? r(m.alfa_max * GRAUS, 2) : null,
    alfa_max_faixa_asa_graus: Number.isFinite(m.alfa_faixa_max) ? r(m.alfa_faixa_max * GRAUS, 2) : null,
    margem_estol_min: Number.isFinite(m.margem_min) ? r(m.margem_min, 3) : null,
    asa_estolou: m.estolou,
    P_pico_kW: r(m.P_pico_W / 1000, 1),
    tempo_bateria_limitada_s: r(m.t_limitada_s, 2),
    energia_transicao_kWh: m.E0 !== null ? r(m.E1 - m.E0, 3) : null,
    theta_min_max_graus: Number.isFinite(m.theta_min) ? [r(m.theta_min * GRAUS, 1), r(m.theta_max * GRAUS, 1)] : null,
    n_max: r(m.n_max, 3),
    V_final_m_s: r(m.Vfim, 2),
    inclinacao_rotores_final_graus: m.dfim !== null ? r(m.dfim * GRAUS, 1) : null,
    pos_transicao_1500m: Number.isFinite(m.pos_alt_min) ? {
      desvio_altitude_min_max_m: [r(m.pos_alt_min - ALT_TRANS_M, 2), r(m.pos_alt_max - ALT_TRANS_M, 2)],
      alfa_max_graus: Number.isFinite(m.pos_alfa_max) ? r(m.pos_alfa_max * GRAUS, 2) : null,
      margem_estol_min: Number.isFinite(m.pos_margem_min) ? r(m.pos_margem_min, 3) : null,
    } : null,
  };
  return {
    modo, medido, diag: { ...diag, dano: !!sim.dano, nome: `t3 ${modo} ${vento.nome}` }, serie: s, t0: m.t0, t1: m.t1,
    eventos: p.eventos.map((e) => `${e.t_s.toFixed(1)} s: ${e.texto}`), abortou: abortou ? abortou.texto : null,
    eventos_sim: sim.eventos.map((e) => `${e.t_s.toFixed(1)} s: ${e.texto}`),
  };
}

// ------------------------------------------------------------------------------------- teste 4 / varredura
/**
 * Cruzeiro isolado: começa no ar a 300 m, V = V_m_s, asa aberta, rotores a 1,5 rad (≈ 86°).
 * Médias "regime" excluem o primeiro km (acomodação do estado inicial).
 */
export function rodarCruzeiro(projeto, vento, V_m_s, distancia_m, { amostrarAero = true } = {}) {
  const sim = novaSim(projeto, vento, {
    fases: [{ tipo: 'cruzeiro', V_m_s, altitude_m: ALT_CRUZ_M, distancia_m, rumo_rad: 0 }],
    estadoInicial: { pairando: ALT_CRUZ_M, V_m_s, asa: 1, delta_rad: 1.5 },
  });
  const diag = novoDiag();
  const g = projeto.constantes.g, massa = sim.mi.massa_kg;
  const x_regime = Math.min(1000, 0.3 * distancia_m); // [m] início das médias de regime
  const A = { n: 0, P: 0, Peixo: 0, L: 0, D: 0, alfa: 0, CL: 0, theta: 0, delta: 0, Th: 0, Tv: 0, ThV: 0, V: 0, Vs: 0, flap: 0, prof: 0 };
  const C = { n: 0, comp: {}, D_sem: 0, L_sem: 0 };
  let E_reg0 = null, x_reg0 = null, t_reg0 = null, Tmax = -Infinity, alt_min = Infinity, alt_max = -Infinity, Vmin = Infinity, Vmax = -Infinity;
  let Pmax = 0, margem_min = Infinity, k = 0;
  const T0 = sim.tele.bateria.T_C;
  const s = { x_km: [], P: [], T: [], alt: [], V: [] };
  sim.rodar(3 * distancia_m / V_m_s + 60, (te, si) => {
    acumularDiag(diag, te, true);
    const x = te.pos_m[0];
    Tmax = Math.max(Tmax, te.bateria.T_C);
    if (++k % 24 === 0) { s.x_km.push(x / 1000); s.P.push(te.P_total_eletrica_W / 1000); s.T.push(te.bateria.T_C); s.alt.push(te.altitude_m); s.V.push(te.V_ar_m_s); }
    if (x >= x_regime) {
      if (E_reg0 === null) { E_reg0 = te.bateria.energia_usada_kWh; x_reg0 = x; t_reg0 = te.t_s; }
      A.n++;
      A.P += te.P_total_eletrica_W; A.Peixo += te.rotores.reduce((a, q) => a + q.P_eixo_W, 0);
      A.L += te.aero.L_N; A.D += te.aero.D_N; A.alfa += te.alfa_rad; A.CL += te.aero.CL_asa; A.theta += te.euler.theta;
      A.delta += te.rotores.reduce((a, q) => a + q.delta_rad, 0) / 4; A.V += te.V_ar_m_s; A.Vs += Math.hypot(te.vel_m_s[0], te.vel_m_s[2]);
      A.flap += te.flap_rad; A.prof += si.sup.profundor_rad;
      // empuxo dos rotores no mundo: componente horizontal ao longo do vento relativo horizontal e vertical
      const Fm = forcaRotoresMundo(si);
      const va = [te.vel_m_s[0] - te.vento_m_s[0], 0, te.vel_m_s[2] - te.vento_m_s[2]];
      const vh = norm(va) || 1;
      const Th = dot(Fm, scale(va, 1 / vh)); // [N]
      A.Th += Th; A.Tv += Fm[1];
      const vaa = [te.vel_m_s[0] - te.vento_m_s[0], te.vel_m_s[1] - te.vento_m_s[1], te.vel_m_s[2] - te.vento_m_s[2]];
      A.ThV += dot(Fm, vaa); // [W] potência propulsiva útil
      alt_min = Math.min(alt_min, te.altitude_m); alt_max = Math.max(alt_max, te.altitude_m);
      Vmin = Math.min(Vmin, te.V_ar_m_s); Vmax = Math.max(Vmax, te.V_ar_m_s);
      Pmax = Math.max(Pmax, te.P_total_eletrica_W); margem_min = Math.min(margem_min, te.aero.margem_estol);
      if (amostrarAero && A.n % 240 === 1) { // 1 Hz: arrasto por componente e sem esteira
        const comp = arrastoComponentes(si._ultimoRes?.resAero, si._uCG);
        const se = aeroSemEsteira(si);
        if (comp && se) {
          C.n++;
          for (const [kk, v] of Object.entries(comp)) C.comp[kk] = (C.comp[kk] || 0) + v;
          C.D_sem += se.D_N; C.L_sem += se.L_N;
        }
      }
    }
    return true;
  });
  const te = sim.tele;
  const met = sim.piloto.metricas.find((x) => x.tipo === 'cruzeiro');
  const n = Math.max(1, A.n);
  const E_tot = te.bateria.energia_usada_kWh; // [kWh] (começa em 0 neste cenário)
  const dist_km = (met?.distancia_m ?? te.pos_m[0]) / 1000;
  const E_reg = E_reg0 !== null ? E_tot - E_reg0 : null;
  const d_reg_km = x_reg0 !== null ? (te.pos_m[0] - x_reg0) / 1000 : null;
  const t_reg = t_reg0 !== null ? te.t_s - t_reg0 : null;
  const L = A.L / n, D = A.D / n;
  const Th = A.Th / n;
  const mediasComp = C.n ? Object.fromEntries(Object.entries(C.comp).map(([kk, v]) => [kk, r(v / C.n, 1)])) : null;
  const medido = {
    concluido: !!sim.piloto.concluido && !sim.dano,
    distancia_km: r(dist_km, 3),
    tempo_s: r(met?.tempo_s ?? te.t_s, 1),
    energia_kWh: r(E_tot, 3),
    consumo_Wh_km: r((E_tot * 1000) / dist_km, 1),
    P_eletrica_media_kW: r((E_tot * 3.6e6) / (met?.tempo_s ?? te.t_s) / 1000, 2),
    regime: {
      trecho_km: r(d_reg_km, 3),
      P_eletrica_media_kW: E_reg !== null ? r((E_reg * 3.6e6) / t_reg / 1000, 2) : null,
      P_eletrica_media_amostras_kW: r(A.P / n / 1000, 2),
      P_eixo_rotores_media_kW: r(A.Peixo / n / 1000, 2),
      P_pico_kW: r(Pmax / 1000, 1),
      consumo_Wh_km: E_reg !== null ? r((E_reg * 1000) / d_reg_km, 1) : null,
      V_ar_media_m_s: r(A.V / n, 2), V_ar_min_max_m_s: [r(Vmin, 2), r(Vmax, 2)], V_solo_media_m_s: r(A.Vs / n, 2),
      desvio_altitude_min_max_m: [r(alt_min - ALT_CRUZ_M, 2), r(alt_max - ALT_CRUZ_M, 2)],
      alfa_medio_graus: r((A.alfa / n) * GRAUS, 3), theta_medio_graus: r((A.theta / n) * GRAUS, 3),
      CL_medio: r(A.CL / n, 4), margem_estol_min: r(margem_min, 3),
      inclinacao_rotores_media_graus: r((A.delta / n) * GRAUS, 2),
      flap_medio_graus: r((A.flap / n) * GRAUS, 2), profundor_medio_graus: r((A.prof / n) * GRAUS, 2),
      L_N: r(L, 1), D_N: r(D, 1), L_sobre_D_aero: r(L / D, 3),
      empuxo_horizontal_rotores_N: r(Th, 1), empuxo_vertical_rotores_N: r(A.Tv / n, 1),
      peso_N: r(massa * g, 1),
      L_sobre_D_efetivo_mg_Th: r((massa * g) / Th, 3),
      eficiencia_propulsiva_TV_Peixo: r(A.ThV / Math.max(1, A.Peixo), 3),
      eficiencia_total_TV_Peletrica: r(A.ThV / Math.max(1, A.P), 3),
      arrasto_por_componente_N: mediasComp,
      sem_esteira_dos_rotores: C.n ? { D_N: r(C.D_sem / C.n, 1), L_N: r(C.L_sem / C.n, 1), L_sobre_D: r(C.L_sem / C.D_sem, 3) } : null,
    },
    T_bateria_inicial_C: r(T0, 2), T_bateria_final_C: r(te.bateria.T_C, 2), T_bateria_max_C: r(Tmax, 2),
    soc_final: r(te.bateria.soc, 4),
  };
  return { medido, diag: { ...diag, dano: !!sim.dano, nome: `cruzeiro ${V_m_s} m/s ${vento.nome}` }, serie: s,
    eventos: sim.piloto.eventos.map((e) => `${e.t_s.toFixed(1)} s: ${e.texto}`) };
}

// ------------------------------------------------------------------------------------- execução completa
const VARREDURA_V = [35, 40, 45, 50, 55.6, 60];

export function executarVersao({ versao, projeto, rotulo }, { ventos = VENTOS, varredura = true, log = () => {} } = {}) {
  const ref = projeto.referencia;
  const testes = [];
  const diags = [];
  const graf = {};
  const cond = (v) => ({ vento: v.nome, vento_medio_m_s: v.medio_m_s, W20_m_s: v.W20_m_s, semente: SEMENTE, altitude_m: ALT_TRANS_M });

  // ---------- teste 3
  const res3 = {}, res3b = {}, res3c = {};
  for (const v of ventos) {
    log(`[${versao}] t3 completo ${v.nome}`);
    res3[v.nome] = rodarTransicao(projeto, v, 'completo');
    diags.push(res3[v.nome].diag);
    log(`[${versao}] t3b pairando ${v.nome}`);
    res3b[v.nome] = rodarTransicao(projeto, v, 'pairando');
    diags.push(res3b[v.nome].diag);
    log(`[${versao}] t3c asa aberta 30 m/s ${v.nome}`);
    res3c[v.nome] = rodarTransicao(projeto, v, 'lento_asa');
    diags.push(res3c[v.nome].diag);
  }
  const decolou = Object.values(res3).every((x) => x.medido.transicao_iniciada);
  // gráficos da transição: do run completo se decolou, senão do que começa pairando
  const fonte = decolou ? res3 : res3b;
  const sufixo = decolou ? 't3' : 't3b';
  const ser = (campo, nomeFn = (n) => n) => Object.entries(fonte).map(([n, x]) => {
    const t0 = x.t0 ?? 0, fimJ = (x.t1 ?? t0) + 25; // [s] mostra 25 s depois do fim da transição
    const idx = x.serie.t.map((t, i) => (t >= t0 - 5 && t <= fimJ ? i : -1)).filter((i) => i >= 0);
    return { nome: nomeFn(n), x: idx.map((i) => x.serie.t[i] - t0), y: idx.map((i) => x.serie[campo][i]) };
  });
  const tit = decolou ? 'decolagem → 150 m → transição' : 'começa pairando a 150 m (não decola do chão)';
  graf.t3 = [
    salvarGrafico(`a12_${sufixo}_velocidade`, { titulo: `Transição: V_ar (${versao}; ${tit})`, x: { rotulo: 't desde o início da transição (s)' }, y: { rotulo: 'V_ar (m/s)' }, series: ser('V'), referencias: [{ y: V_CRUZEIRO_M_S, rotulo: '200 km/h' }, { y: ref.V_estol_m_s, rotulo: 'V estol (ref.)' }] }, projeto),
    salvarGrafico(`a12_${sufixo}_altitude`, { titulo: `Transição: altitude (${versao})`, x: { rotulo: 't desde o início da transição (s)' }, y: { rotulo: 'altitude (m)' }, series: ser('alt'), referencias: [{ y: ALT_TRANS_M, rotulo: 'alvo 150 m' }] }, projeto),
    salvarGrafico(`a12_${sufixo}_alfa`, { titulo: `Transição: α do corpo e α máx. das faixas da asa (${versao})`, x: { rotulo: 't desde o início da transição (s)' }, y: { rotulo: 'α (graus)', min: -10, max: 25 }, series: [...ser('alfa', (n) => `α corpo, ${n}`), ...ser('alfa_faixa', (n) => `α faixa máx., ${n}`)] }, projeto),
    salvarGrafico(`a12_${sufixo}_inclinacao_rotores`, { titulo: `Transição: inclinação média dos rotores δ (${versao})`, x: { rotulo: 't desde o início da transição (s)' }, y: { rotulo: 'δ (graus; 0 = para cima, 90 = para frente)' }, series: ser('delta'), referencias: [{ y: 1.2 * GRAUS, rotulo: 'δ fim da transição' }] }, projeto),
    salvarGrafico(`a12_${sufixo}_potencia`, { titulo: `Transição: potência elétrica total (${versao})`, x: { rotulo: 't desde o início da transição (s)' }, y: { rotulo: 'P elétrica (kW)' }, series: ser('P'), referencias: [{ y: ref.P_eletrica_pairar_W / 1000, rotulo: 'pairar (ref.) 365 kW' }, { y: ref.P_eletrica_cruzeiro_W / 1000, rotulo: 'cruzeiro (ref.) 80 kW' }] }, projeto),
  ];
  const criterio3 = 'Transição concluída sem tocar o solo (V_ar ≥ 0,95·55,6 m/s e δ médio ≥ 1,2 rad, sem atingir o tempo máximo de 120 s), sem dano do casco, '
    + 'perda de altitude ≤ 10 m, asa sem estol e margem de estol mínima ≥ 0,10 (contadas com V_ar > 15 m/s e asa aberta).';
  const aprova3 = (md) => md.transicao_concluida && !md.dano_casco && !md.caiu_no_solo && (md.perda_altitude_max_m ?? 1e9) <= 10 && !md.asa_estolou && (md.margem_estol_min ?? -1) >= 0.10;
  for (const v of ventos) {
    const x = res3[v.nome];
    testes.push({
      id: '3', nome: 'Transição pairar → cruzeiro a 200 km/h (decolagem do chão: desdobrar, decolar 15 m, subir 150 m)',
      pedido: 'Decolar, subir a 150 m e fazer transicao_cruzeiro a 55,6 m/s; medir tempo, distância, perda de altitude, α máx (corpo e faixa), potência de pico, margem de estol mínima.',
      condicoes: { ...cond(v), versao_projeto: versao, fases: [...FASES_DECOLAGEM, ...FASES_TRANSICAO] },
      medido: x.medido,
      esperado: { transicao_concluida: true, perda_altitude_max_m: '≤ 10', margem_estol_min: '≥ 0,10', asa_estolou: false, P_pico_kW: `≤ teto da bateria (C_max·Ah·V ≈ ${versao === 'diag_bateria_folgada' ? '~570' : '~380 no original'})`, referencia_P_pairar_kW: ref.P_eletrica_pairar_W / 1000 },
      aprovado: x.medido.transicao_iniciada ? aprova3(x.medido) : false,
      criterio: criterio3,
      graficos: decolou ? graf.t3 : [],
      observacoes: (x.abortou ? `Não decolou: ${x.abortou}. A transição foi avaliada no teste 3b (começando pairando a 150 m). ` : '')
        + `Eventos do piloto: ${x.eventos.join(' | ')}` + (x.eventos_sim.length ? ` | simulação: ${x.eventos_sim.join(' | ')}` : ''),
      semente: SEMENTE,
    });
  }
  for (const v of ventos) {
    const x = res3b[v.nome];
    testes.push({
      id: '3b', nome: 'Transição a partir de pairar a 150 m (estadoInicial { pairando: 150 }, braços abertos, asa fechada; o piloto abre a asa)',
      pedido: 'Avaliar a transição em si, sem depender da decolagem (pedido para a versão original, que não decola; rodado em todas para comparação).',
      condicoes: { ...cond(v), versao_projeto: versao, estadoInicial: { pairando: ALT_TRANS_M }, fases: FASES_TRANSICAO },
      medido: x.medido,
      esperado: { transicao_concluida: true, perda_altitude_max_m: '≤ 10', margem_estol_min: '≥ 0,10', asa_estolou: false },
      aprovado: aprova3(x.medido),
      criterio: criterio3,
      graficos: decolou ? [] : graf.t3,
      observacoes: `Eventos do piloto: ${x.eventos.join(' | ')}` + (x.eventos_sim.length ? ` | simulação: ${x.eventos_sim.join(' | ')}` : ''),
      semente: SEMENTE,
    });
  }
  for (const v of ventos) {
    const x = res3c[v.nome];
    testes.push({
      id: '3c', nome: 'DIAGNÓSTICO: transição começando a 150 m já com asa aberta a 30 m/s (≈ V_estol), δ inicial 0,5 rad',
      pedido: 'Separar a fase de baixa velocidade (pairar + abrir asa, que exige ~potência de pairar) da aceleração sustentada pela asa.',
      condicoes: { ...cond(v), versao_projeto: versao, estadoInicial: { pairando: ALT_TRANS_M, asa: 1, V_m_s: 30, delta_rad: 0.5 }, fases: FASES_TRANSICAO },
      medido: x.medido,
      esperado: { transicao_concluida: true, perda_altitude_max_m: '≤ 10', margem_estol_min: '≥ 0,10' },
      aprovado: aprova3(x.medido),
      criterio: criterio3 + ' (diagnóstico; não substitui o teste 3)',
      graficos: [],
      observacoes: `Eventos do piloto: ${x.eventos.join(' | ')}` + (x.eventos_sim.length ? ` | simulação: ${x.eventos_sim.join(' | ')}` : ''),
      semente: SEMENTE,
    });
  }

  // ---------- teste 4
  const res4 = {};
  for (const v of ventos) {
    log(`[${versao}] t4 cruzeiro 30 km ${v.nome}`);
    res4[v.nome] = rodarCruzeiro(projeto, v, V_CRUZEIRO_M_S, 30000);
    diags.push(res4[v.nome].diag);
  }
  const ser4 = (campo) => Object.entries(res4).map(([n, x]) => ({ nome: n, x: x.serie.x_km, y: x.serie[campo] }));
  graf.t4 = [
    salvarGrafico('a12_t4_potencia', { titulo: `Cruzeiro 30 km a 200 km/h: potência elétrica total (${versao})`, x: { rotulo: 'distância (km)' }, y: { rotulo: 'P elétrica (kW)', min: 0 }, series: ser4('P'), referencias: [{ y: ref.P_eletrica_cruzeiro_W / 1000, rotulo: 'esperado 80 kW' }] }, projeto),
    salvarGrafico('a12_t4_temperatura_bateria', { titulo: `Cruzeiro 30 km: temperatura da bateria (${versao})`, x: { rotulo: 'distância (km)' }, y: { rotulo: 'T bateria (°C)' }, series: ser4('T'), referencias: [{ y: projeto.bateria.T_max_C, rotulo: `T máx ${projeto.bateria.T_max_C} °C` }] }, projeto),
  ];
  for (const v of ventos) {
    const md = res4[v.nome].medido;
    const P = md.P_eletrica_media_kW, Pref = ref.P_eletrica_cruzeiro_W / 1000;
    const ok = md.concluido && Math.abs(P - Pref) <= 0.15 * Pref && md.T_bateria_max_C < projeto.bateria.T_max_C;
    const R = md.regime;
    testes.push({
      id: '4', nome: 'Cruzeiro de 30 km a 200 km/h (começa no ar a 300 m, V = 55,6 m/s, asa aberta, δ = 1,5 rad)',
      pedido: 'Potência real média × 80 kW esperados, consumo (kWh, Wh/km), temperatura da bateria, L/D real (aero e m·g/empuxo horizontal), α e CL médios.',
      condicoes: { vento: v.nome, vento_medio_m_s: v.medio_m_s, W20_m_s: v.W20_m_s, semente: SEMENTE, versao_projeto: versao, altitude_m: ALT_CRUZ_M, V_ar_m_s: V_CRUZEIRO_M_S, distancia_m: 30000, estadoInicial: { pairando: ALT_CRUZ_M, V_m_s: V_CRUZEIRO_M_S, asa: 1, delta_rad: 1.5 } },
      medido: md,
      esperado: {
        P_eletrica_media_kW: Pref, energia_kWh: ref.energia_cruzeiro_kWh, consumo_Wh_km: r((ref.energia_cruzeiro_kWh * 1000) / 30, 1),
        L_sobre_D: ref.L_sobre_D, CL: ref.CL_cruzeiro, arrasto_N: ref.arrasto_cruzeiro_N, P_mec_kW: ref.P_mec_cruzeiro_W / 1000,
        eficiencia_helice: projeto.rotores.eta_helice_cruzeiro_ref, T_bateria_max_C: `< ${projeto.bateria.T_max_C}`,
      },
      aprovado: ok,
      criterio: 'Cruzeiro concluído sem dano, P elétrica média (30 km, com 1,5 kW de auxiliares) dentro de ±15 % de 80 kW e T da bateria < T_max.',
      graficos: graf.t4,
      observacoes: `Regime (após o 1º km): P = ${R.P_eletrica_media_kW} kW (${r(R.P_eletrica_media_kW / Pref, 2)}× o esperado); `
        + `arrasto aero ${R.D_N} N × ${ref.arrasto_cruzeiro_N} N esperados; L/D aero ${R.L_sobre_D_aero} (sem a esteira dos rotores: ${R.sem_esteira_dos_rotores?.L_sobre_D}); `
        + `L/D efetivo m·g/T_h ${R.L_sobre_D_efetivo_mg_Th} × ${ref.L_sobre_D}; η propulsiva T·V/P_eixo ${R.eficiencia_propulsiva_TV_Peixo} × ${projeto.rotores.eta_helice_cruzeiro_ref}; `
        + `arrasto por componente ${JSON.stringify(R.arrasto_por_componente_N)}. Eventos: ${res4[v.nome].eventos.join(' | ')}`,
      semente: SEMENTE,
    });
  }

  // ---------- varredura de velocidade (vento calmo)
  if (varredura) {
    const calmo = ventos.find((v) => v.W20_m_s === 0 && v.medio_m_s.every((c) => c === 0)) || VENTOS[0];
    const pts = [];
    for (const V of VARREDURA_V) {
      log(`[${versao}] varredura ${V} m/s`);
      const x = rodarCruzeiro(projeto, calmo, V, 3000);
      diags.push(x.diag);
      const R = x.medido.regime;
      pts.push({
        V_m_s: V, V_km_h: r(V * 3.6, 1), concluido: x.medido.concluido,
        P_eletrica_regime_kW: R.P_eletrica_media_kW, consumo_regime_Wh_km: R.consumo_Wh_km,
        P_eletrica_media_3km_kW: x.medido.P_eletrica_media_kW, consumo_3km_Wh_km: x.medido.consumo_Wh_km,
        P_eixo_kW: R.P_eixo_rotores_media_kW, alfa_graus: R.alfa_medio_graus, CL: R.CL_medio, L_sobre_D_aero: R.L_sobre_D_aero,
        L_sobre_D_efetivo: R.L_sobre_D_efetivo_mg_Th, eta_propulsiva: R.eficiencia_propulsiva_TV_Peixo,
        inclinacao_rotores_graus: R.inclinacao_rotores_media_graus, empuxo_vertical_rotores_N: R.empuxo_vertical_rotores_N,
        flap_graus: R.flap_medio_graus, margem_estol_min: R.margem_estol_min, desvio_altitude_min_max_m: R.desvio_altitude_min_max_m,
      });
    }
    const valid = pts.filter((p) => p.concluido && Number.isFinite(p.consumo_regime_Wh_km));
    const melhor = valid.reduce((a, b) => (b.consumo_regime_Wh_km < a.consumo_regime_Wh_km ? b : a), valid[0] || {});
    graf.var = [
      salvarGrafico('a12_varredura_potencia_velocidade', { titulo: `Cruzeiro: potência elétrica × velocidade (${versao}, vento calmo, 300 m)`, x: { rotulo: 'V_ar (m/s)' }, y: { rotulo: 'P elétrica em regime (kW)', min: 0 }, series: [{ nome: 'P elétrica', x: pts.map((p) => p.V_m_s), y: pts.map((p) => p.P_eletrica_regime_kW) }], referencias: [{ y: ref.P_eletrica_cruzeiro_W / 1000, rotulo: 'ref. 80 kW a 55,6 m/s' }] }, projeto),
      salvarGrafico('a12_varredura_consumo_velocidade', { titulo: `Cruzeiro: consumo × velocidade (${versao}, vento calmo)`, x: { rotulo: 'V_ar (m/s)' }, y: { rotulo: 'consumo em regime (Wh/km)', min: 0 }, series: [{ nome: 'Wh/km', x: pts.map((p) => p.V_m_s), y: pts.map((p) => p.consumo_regime_Wh_km) }], referencias: [{ y: (ref.energia_cruzeiro_kWh * 1000) / 30, rotulo: 'ref. 400 Wh/km' }] }, projeto),
    ];
    testes.push({
      id: '4v', nome: 'Varredura de velocidade de cruzeiro (35–60 m/s, 3 km cada, vento calmo, 300 m)',
      pedido: 'P elétrica e Wh/km por velocidade (insumo para o agente de alcance).',
      condicoes: { vento: calmo.nome, semente: SEMENTE, versao_projeto: versao, altitude_m: ALT_CRUZ_M, distancia_m: 3000, V_m_s: VARREDURA_V, regime: 'médias após o 1º km' },
      medido: { pontos: pts, V_menor_consumo_m_s: melhor?.V_m_s ?? null, menor_consumo_Wh_km: melhor?.consumo_regime_Wh_km ?? null },
      esperado: { P_eletrica_kW_a_55_6_m_s: ref.P_eletrica_cruzeiro_W / 1000, consumo_Wh_km_a_55_6_m_s: r((ref.energia_cruzeiro_kWh * 1000) / 30, 1) },
      aprovado: pts.every((p) => p.concluido),
      criterio: 'Informativo: aprovado se todas as velocidades mantêm cruzeiro nivelado por 3 km sem dano.',
      graficos: graf.var,
      observacoes: 'Wh/km de bateria (inclui 1,5 kW de auxiliares) por km de solo; vento calmo, então km de solo = km de ar.',
      semente: SEMENTE,
    });
  }

  const json = {
    agente: 12, semente: SEMENTE, versao_projeto: versao, descricao_versao: rotulo, data: new Date().toISOString(),
    testes,
    arrasto_parasita_do_projeto: (() => { const a = arrastoParasitaDetalhado(projeto); return { componentes_CdA_m2: a.componentes_m2, total_CdA_m2: r(a.total_m2, 4), CD0_equivalente: r(a.CD0_equivalente, 4), CD0_referencia: a.CD0_referencia_projeto, razao: r(a.razao_sobre_referencia, 3) }; })(),
    diagnostico_simulacao: diags,
  };
  return { json, diags, res3, res3b, res3c, res4 };
}

export function salvar(projeto, json) {
  return salvarResultados('a12_transicao_cruzeiro', json, projeto);
}

// ------------------------------------------------------------------------------------- main
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const t0 = Date.now();
  for (const ver of versoes()) {
    const R = executarVersao(ver, { log: (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s  ${s}`) });
    console.log('gravado', salvar(ver.projeto, R.json));
    for (const t of R.json.testes) {
      const md = t.medido;
      const resumo = t.id.startsWith('3')
        ? `conc=${md.transicao_concluida} t=${md.tempo_transicao_s} d=${md.distancia_m} perda=${md.perda_altitude_max_m} α=${md.alfa_max_corpo_graus}/${md.alfa_max_faixa_asa_graus} P=${md.P_pico_kW} margem=${md.margem_estol_min} dano=${md.dano_casco}`
        : t.id === '4' ? `P=${md.P_eletrica_media_kW} E=${md.energia_kWh} Wh/km=${md.consumo_Wh_km} Tmax=${md.T_bateria_max_C} L/D=${md.regime.L_sobre_D_aero}/${md.regime.L_sobre_D_efetivo_mg_Th} α=${md.regime.alfa_medio_graus} CL=${md.regime.CL_medio}`
          : md.pontos.map((p) => `${p.V_m_s}:${p.P_eletrica_regime_kW}kW/${p.consumo_regime_Wh_km}`).join(' ');
      console.log(`  ${ver.versao} ${t.id} ${t.condicoes.vento} ${t.aprovado ? 'OK' : 'REPROVADO'} ${resumo}`);
    }
  }
}
