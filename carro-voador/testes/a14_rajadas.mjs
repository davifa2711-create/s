// Agente 14 — Teste 7: rajadas laterais de 10 m/s (1-cos de 1, 3 e 6 s; degrau permanente) em pairar a 10 m e a 50 m
// e no meio da transição (gatilho: V_ar > 25 m/s), com turbulência de Dryden de fundo W20 = 0; 7,7; 15,4 m/s.
// Os ventos deste teste são SÓ as rajadas + Dryden (vento médio nulo). Rajada ao longo de +Z do mundo (lateral).
//
// Uso:  node testes/a14_rajadas.mjs                 (versões original, diag_bateria_folgada e corrigido)
//       PROJETO=projeto_corrigido.json node testes/a14_rajadas.mjs   (só essa versão)
// O .test.js importa executarVersao() com um subconjunto.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { carregarProjeto, criarSimulacao, salvarResultados, salvarGrafico, RAIZ } from '../src/sim/cenarios.js';

export const SEMENTE = 20261211;
export const AMPLITUDE_M_S = 10; // m/s, rajada lateral (+Z do mundo)
export const RAJADAS = [
  { id: 'c1', nome: '1-cos 1 s', forma: '1-cos', duracao_s: 1 },
  { id: 'c3', nome: '1-cos 3 s', forma: '1-cos', duracao_s: 3 },
  { id: 'c6', nome: '1-cos 6 s', forma: '1-cos', duracao_s: 6 },
  { id: 'deg', nome: 'degrau (permanente)', forma: 'degrau', duracao_s: Infinity },
];
export const W20S = [0, 7.7, 15.4]; // m/s
export const CENARIOS = ['pairar10', 'pairar50', 'transicao'];
const T_RAJADA_PAIRAR_S = 8; // s, início da rajada em pairar (depois de assentar)
const V_GATILHO_M_S = 25; // m/s, gatilho da rajada na transição
const T_APOS_S = 25; // s de observação após o fim da rajada (degrau: após o início + 5 s)
const CRIT = { desvio_m: 3, rolagem_graus: 20 };
const GRAUS = 180 / Math.PI;
const r2 = (x) => (x === null || x === undefined || !Number.isFinite(x) ? x ?? null : Math.round(x * 100) / 100);
const clone = (o) => JSON.parse(JSON.stringify(o));
const embrulha = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Versões de projeto pedidas no LEIA. */
export function versoes() {
  if (process.env.PROJETO) {
    const p = carregarProjeto();
    p.versao ||= 'original';
    return [p];
  }
  const orig = carregarProjeto('projeto.json');
  orig.versao = 'original';
  const diag = clone(orig);
  diag.versao = 'diag_bateria_folgada';
  diag.bateria.C_max = 12;
  const lista = [orig, diag];
  if (existsSync(join(RAIZ, 'projeto_corrigido.json'))) {
    const c = carregarProjeto('projeto_corrigido.json');
    c.versao ||= 'corrigido';
    lista.push(c);
  }
  return lista;
}

/** Estado inicial e fases de cada cenário. O original não sustenta pairar: na transição ele começa já em voo a 24 m/s. */
function montarCenario(projeto, cen) {
  const Vc = projeto.missao_referencia.V_cruzeiro_m_s;
  if (cen === 'pairar10' || cen === 'pairar50') {
    const h = cen === 'pairar10' ? 10 : 50;
    const ei = { pairando: h };
    const alt0 = criarSimulacao({ projeto, estadoInicial: ei }).tele.altitude_m;
    return { ei, alt0, fases: [{ tipo: 'pairar', duracao_s: 1e4, altitude_m: alt0 }], inicio: 'pairando' };
  }
  if (projeto.versao === 'original') {
    // Sem margem para pairar a 50 m (cai e danifica antes de acelerar): começa na transição, asa aberta, V = 24 m/s.
    const ei = { pairando: 50, V_m_s: 24, asa: 1, delta_rad: 0.33, theta_rad: 0.06 };
    const alt0 = criarSimulacao({ projeto, estadoInicial: ei }).tele.altitude_m;
    return {
      ei, alt0, inicio: 'em voo a 24 m/s, asa aberta, rotores a 19° (pairar inviável no original)',
      fases: [{ tipo: 'transicao_cruzeiro', V_m_s: Vc, altitude_m: alt0, rumo_rad: 0 }, { tipo: 'cruzeiro', V_m_s: Vc, altitude_m: alt0, distancia_m: 1e5, rumo_rad: 0 }],
    };
  }
  const ei = { pairando: 50 };
  const alt0 = criarSimulacao({ projeto, estadoInicial: ei }).tele.altitude_m;
  return {
    ei, alt0, inicio: 'pairando a 50 m, transição completa a partir do pairar',
    fases: [{ tipo: 'pairar', duracao_s: 3, altitude_m: alt0 }, { tipo: 'transicao_cruzeiro', V_m_s: Vc, altitude_m: alt0, rumo_rad: 0 },
      { tipo: 'cruzeiro', V_m_s: Vc, altitude_m: alt0, distancia_m: 1e5, rumo_rad: 0 }],
  };
}

/**
 * Uma execução. rajada = null → linha de base (mesma semente, mesma turbulência).
 * Devolve medidas na janela [t_g, fim] e a série 10 Hz (t relativo ao início da rajada).
 */
export function rodarCaso(projeto, cen, W20, rajada) {
  const C = montarCenario(projeto, cen);
  const sim = criarSimulacao({ projeto, estadoInicial: C.ei, fases: C.fases, semente: SEMENTE, vento: { medio_m_s: [0, 0, 0], W20_m_s: W20 } });
  const transicao = cen === 'transicao';
  let tg = transicao ? null : T_RAJADA_PAIRAR_S;
  if (!transicao && rajada) sim.vento.adicionarRajada({ inicio_s: tg, duracao_s: rajada.duracao_s, amplitude_m_s: [0, 0, AMPLITUDE_M_S], forma: rajada.forma });
  // linha de base: cobre a observação mais longa (1-cos 6 s)
  const durObs = (rajada ? (Number.isFinite(rajada.duracao_s) ? rajada.duracao_s : 5) : 6) + T_APOS_S;
  const tMax = transicao ? 120 : tg + durObs;
  const m = {
    nan: false, Pmax_W: 0, t_sat_s: 0, t_lim_s: 0, toque: false, toque_antes: false, dano_antes: false,
    phi: 0, theta: 0, psi: 0, desvio: 0, lateral: 0, perda: -Infinity, phiMaxGlobal: 0, omegaMax: 0,
    pos0: null, psi0: 0, Vg: null,
  };
  const dt = sim.dt;
  sim.rodar(tMax, (t) => {
    for (const v of [...t.pos_m, ...t.vel_m_s, ...t.omega_rad_s, t.P_total_eletrica_W]) if (!Number.isFinite(v)) m.nan = true;
    m.phiMaxGlobal = Math.max(m.phiMaxGlobal, Math.abs(t.euler.phi));
    m.omegaMax = Math.max(m.omegaMax, Math.hypot(...t.omega_rad_s));
    const toca = !!(t.rodas?.tocando) || t.h_rodas_m < 0;
    if (transicao && tg === null && t.V_ar_m_s > V_GATILHO_M_S) {
      tg = t.t_s + dt;
      if (rajada) sim.vento.adicionarRajada({ inicio_s: tg, duracao_s: rajada.duracao_s, amplitude_m_s: [0, 0, AMPLITUDE_M_S], forma: rajada.forma });
    }
    if (tg === null || t.t_s < tg - 1e-9) {
      if (toca) m.toque_antes = true;
      if (sim.dano) m.dano_antes = true;
      return true;
    }
    if (!m.pos0) { m.pos0 = t.pos_m.slice(); m.psi0 = t.euler.psi; m.Vg = t.V_ar_m_s; m.tg_sim = t.t_s; }
    // referência: ponto de espera (pairar) ou trajetória ideal (linha z = z0 na altitude alvo) na transição
    const ref = transicao ? [t.pos_m[0], C.alt0 - sim.altitude_base_m, m.pos0[2]] : [m.pos0[0], C.alt0 - sim.altitude_base_m, m.pos0[2]];
    if (!transicao) ref[1] = m.pos0[1];
    const d = Math.hypot(t.pos_m[0] - ref[0], t.pos_m[1] - ref[1], t.pos_m[2] - ref[2]);
    m.desvio = Math.max(m.desvio, d);
    m.lateral = Math.max(m.lateral, Math.abs(t.pos_m[2] - ref[2]));
    m.perda = Math.max(m.perda, ref[1] - t.pos_m[1]);
    m.phi = Math.max(m.phi, Math.abs(t.euler.phi));
    m.theta = Math.max(m.theta, Math.abs(t.euler.theta - (transicao ? 0 : 0)));
    m.psi = Math.max(m.psi, Math.abs(embrulha(t.euler.psi - m.psi0)));
    m.Pmax_W = Math.max(m.Pmax_W, t.P_total_eletrica_W);
    if (t.rotores.some((r) => r.saturado)) m.t_sat_s += dt;
    if (t.bateria.limitada) m.t_lim_s += dt;
    if (toca) m.toque = true;
    if (transicao && t.t_s > tg + durObs) return false;
    return true;
  });
  m.dano = sim.dano;
  m.v_impacto_max_m_s = sim.v_impacto_max_m_s;
  m.tg = tg;
  m.eventos = sim.piloto.eventos;
  // série 10 Hz relativa ao início da rajada
  const R = sim.registro;
  const tRel = R.t.map((x) => (tg === null ? x : x - tg));
  m.serie = { t: tRel, tAbs: R.t, x: R.x, z: R.z, y: R.altitude, phi: R.phi_graus, P: R.P_total_kW };
  m.alt0 = C.alt0;
  m.inicio = C.inicio;
  return m;
}

/** Tempo [s] após o início da rajada até a posição ficar dentro de ±tol (último instante fora), comparando duas séries. */
function tempoVolta(serie, refFn, tol = 0.5) {
  let ultimoFora = null, algum = false, tFim = 0;
  for (let i = 0; i < serie.t.length; i++) {
    if (serie.t[i] < 0) continue;
    const d = refFn(i);
    if (!Number.isFinite(d)) break;
    algum = true; tFim = serie.t[i];
    if (d > tol) ultimoFora = serie.t[i];
  }
  if (!algum) return null;
  if (ultimoFora === null) return 0;
  return tFim - ultimoFora < 3 ? null : ultimoFora; // null = não voltou até o fim da observação
}

function medirCaso(projeto, cen, W20, raj, base) {
  const m = rodarCaso(projeto, cen, W20, raj);
  const transicao = cen === 'transicao';
  const s = m.serie, b = base.serie;
  const n = Math.min(s.t.length, b.t.length);
  // desvio incremental (efeito da rajada) = diferença para a linha de base de mesma turbulência
  const dInc = (i) => (i < n ? Math.hypot(transicao ? 0 : s.x[i] - b.x[i], s.y[i] - b.y[i], s.z[i] - b.z[i]) : NaN);
  let desvioInc = 0;
  for (let i = 0; i < n; i++) if (s.t[i] >= 0) desvioInc = Math.max(desvioInc, dInc(i));
  const alt0 = s.y[s.t.findIndex((x) => x >= 0)] ?? m.alt0;
  const dAbs = (i) => Math.hypot(transicao ? 0 : s.x[i] - (m.pos0?.[0] ?? 0), s.y[i] - (transicao ? m.alt0 : alt0), s.z[i] - (m.pos0?.[2] ?? 0));
  const voo = !m.toque_antes && !m.dano_antes;
  const medido = {
    t_inicio_rajada_s: r2(m.tg), V_ar_no_inicio_m_s: r2(m.Vg),
    voando_no_inicio_da_rajada: voo,
    desvio_max_posicao_m: r2(m.desvio), desvio_lateral_max_m: r2(m.lateral),
    desvio_max_devido_a_rajada_m: r2(desvioInc),
    desvio_max_linha_base_sem_rajada_m: r2(base.desvio),
    rolagem_max_graus: r2(m.phi * GRAUS), arfagem_max_graus: r2(m.theta * GRAUS), guinada_max_graus: r2(m.psi * GRAUS),
    perda_altitude_max_m: r2(Math.max(0, m.perda)),
    potencia_pico_kW: r2(m.Pmax_W / 1000),
    potencia_pico_linha_base_kW: r2(base.Pmax_W / 1000),
    motor_saturou: m.t_sat_s > 0, tempo_motor_saturado_s: r2(m.t_sat_s), tempo_bateria_limitando_s: r2(m.t_lim_s),
    toque_no_chao: m.toque || m.toque_antes, toque_antes_da_rajada: m.toque_antes, dano: m.dano, v_impacto_max_m_s: r2(m.v_impacto_max_m_s),
    tempo_volta_0_5m_s: tempoVolta(s, dAbs) === null ? null : r2(tempoVolta(s, dAbs)),
    tempo_volta_0_5m_rel_linha_base_s: tempoVolta(s, dInc) === null ? null : r2(tempoVolta(s, dInc)),
  };
  const aprovado = voo && !m.dano && !m.toque && m.desvio < CRIT.desvio_m && m.phi * GRAUS < CRIT.rolagem_graus;
  return { medido, aprovado, m };
}

const NOME_CEN = { pairar10: 'pairar a 10 m', pairar50: 'pairar a 50 m', transicao: 'meio da transição (V_ar > 25 m/s)' };

/** Executa todos (ou um subconjunto) dos casos para uma versão. op = { cenarios, w20s, rajadas, graficos } */
export function executarVersao(projeto, op = {}) {
  const cens = op.cenarios ?? CENARIOS, w20s = op.w20s ?? W20S, rajs = op.rajadas ?? RAJADAS;
  const testes = [], diag = [], series = {};
  for (const cen of cens) {
    for (const W20 of w20s) {
      const base = rodarCaso(projeto, cen, W20, null);
      diag.push({ nome: `${projeto.versao} ${cen} W20=${W20} base`, nan: base.nan, omegaMax: base.omegaMax, phiMax: base.phiMaxGlobal, dano: base.dano });
      series[`${cen}|${W20}|base`] = base.serie;
      for (const raj of rajs) {
        const r = medirCaso(projeto, cen, W20, raj, base);
        diag.push({ nome: `${projeto.versao} ${cen} W20=${W20} ${raj.nome}`, nan: r.m.nan, omegaMax: r.m.omegaMax, phiMax: r.m.phiMaxGlobal, dano: r.m.dano });
        series[`${cen}|${W20}|${raj.id}`] = r.m.serie;
        const obs = [];
        if (!r.medido.voando_no_inicio_da_rajada)
          obs.push(`O carro já tinha descido até o chão antes da rajada (pairar sem margem de potência: bateria a ${projeto.bateria.C_max}C dá ~${Math.round((r.m.serie.P.slice(5, 30).reduce((a, b) => Math.max(a, b), 0)))} kW, abaixo do necessário); a rajada não pode ser rejeitada — o resultado mostra a falta de margem, não a resposta de controle.`);
        if (r.medido.motor_saturou) obs.push(`Rotor saturado ${r.medido.tempo_motor_saturado_s} s na janela.`);
        if (r.medido.tempo_volta_0_5m_s === null) obs.push('Não voltou a ±0,5 m do ponto de referência até o fim da observação (com turbulência, pode ser efeito da própria turbulência; ver tempo relativo à linha de base).');
        if (cen === 'transicao') obs.push(`Início do cenário: ${r.m.inicio}. Desvio medido em relação à trajetória ideal (linha z = z0 na altitude alvo); ao longo da trajetória não conta.`);
        testes.push({
          id: `7.${cen}.${raj.id}.W${W20}`,
          nome: `Rajada lateral ${AMPLITUDE_M_S} m/s ${raj.nome} — ${NOME_CEN[cen]} — Dryden W20 = ${W20} m/s`,
          pedido: 'Teste 7: rajadas laterais de 10 m/s (1-cos 1/3/6 s e degrau) em pairar a 10 m, a 50 m e no meio da transição, com turbulência Dryden de fundo.',
          condicoes: {
            cenario: cen, rajada: { forma: raj.forma, duracao_s: Number.isFinite(raj.duracao_s) ? raj.duracao_s : 'permanente', amplitude_m_s: [0, 0, AMPLITUDE_M_S], direcao: '+Z do mundo (lateral)' },
            vento_medio_m_s: [0, 0, 0], W20_m_s: W20, semente: SEMENTE, altitude_alvo_m: r2(r.m.alt0),
            inicio_simulacao: r.m.inicio, carga: 'padrão (2 ocupantes)', versao_projeto: projeto.versao,
          },
          medido: r.medido,
          esperado: { desvio_max_posicao_m: `< ${CRIT.desvio_m}`, rolagem_max_graus: `< ${CRIT.rolagem_graus}`, dano: false, toque_no_chao: false },
          aprovado: r.aprovado,
          criterio: `voando no início da rajada, desvio máximo de posição (absoluto, inclui turbulência) < ${CRIT.desvio_m} m, |rolagem| < ${CRIT.rolagem_graus}°, sem toque no chão nem dano`,
          graficos: [],
          observacoes: obs.join(' '),
          semente: SEMENTE,
        });
      }
    }
  }
  // gráficos
  const graficos = {};
  if (op.graficos !== false) {
    for (const cen of cens) {
      const W0 = w20s[0];
      const ss = (campo, k) => rajs.map((raj) => ({ nome: raj.nome, x: series[`${cen}|${W0}|${raj.id}`].t, y: series[`${cen}|${W0}|${raj.id}`][campo].map((v, i) => (k ? k(v, i, series[`${cen}|${W0}|${raj.id}`]) : v)) }));
      const z0 = (v, i, s) => v - s.z[Math.max(0, s.t.findIndex((x) => x >= 0))];
      const tit = `${NOME_CEN[cen]} — rajada lateral 10 m/s, W20 = ${W0} (${projeto.versao})`;
      const g = [];
      g.push(salvarGrafico(`a14_${cen}_lateral`, { titulo: `Posição lateral — ${tit}`, x: { rotulo: 't desde o início da rajada [s]' }, y: { rotulo: 'Δz [m]' },
        series: ss('z', z0), referencias: [{ y: CRIT.desvio_m, rotulo: `critério ${CRIT.desvio_m} m` }] }, projeto));
      g.push(salvarGrafico(`a14_${cen}_rolagem`, { titulo: `Rolagem — ${tit}`, x: { rotulo: 't desde o início da rajada [s]' }, y: { rotulo: 'φ [graus]' },
        series: ss('phi'), referencias: [{ y: CRIT.rolagem_graus, rotulo: '20°' }, { y: -CRIT.rolagem_graus, rotulo: '−20°' }] }, projeto));
      g.push(salvarGrafico(`a14_${cen}_potencia`, { titulo: `Potência elétrica — ${tit}`, x: { rotulo: 't desde o início da rajada [s]' }, y: { rotulo: 'P [kW]', min: 0 },
        series: ss('P') }, projeto));
      if (rajs.some((r) => r.id === 'c3') && w20s.length > 1) {
        const st = w20s.map((W) => ({ nome: `W20 = ${W}`, x: series[`${cen}|${W}|c3`].t, y: series[`${cen}|${W}|c3`].z.map((v, i, a) => v - a[Math.max(0, series[`${cen}|${W}|c3`].t.findIndex((x) => x >= 0))]) }));
        const bW = w20s[w20s.length - 1];
        st.push({ nome: `sem rajada, W20 = ${bW}`, x: series[`${cen}|${bW}|base`].t, y: series[`${cen}|${bW}|base`].z.map((v, i, a) => v - a[Math.max(0, series[`${cen}|${bW}|base`].t.findIndex((x) => x >= 0))]) });
        g.push(salvarGrafico(`a14_${cen}_lateral_turbulencia`, { titulo: `Posição lateral, rajada 1-cos 3 s + Dryden — ${NOME_CEN[cen]} (${projeto.versao})`,
          x: { rotulo: 't desde o início da rajada [s]' }, y: { rotulo: 'Δz [m]' }, series: st }, projeto));
      }
      graficos[cen] = g;
    }
    for (const t of testes) t.graficos = graficos[t.condicoes.cenario] || [];
  }
  const json = {
    agente: 14, semente: SEMENTE, versao_projeto: projeto.versao, data: new Date().toISOString(),
    observacoes_gerais: [
      'Ventos deste teste: só a rajada discreta (+Z do mundo, 10 m/s) e a turbulência de Dryden de fundo (W20); vento médio nulo.',
      'Rajada em pairar começa em t = 8 s; na transição, no primeiro instante com V_ar > 25 m/s. Observação: duração da rajada + 25 s (degrau: 30 s).',
      'desvio_max_posicao_m é absoluto em relação ao ponto de espera (pairar) ou à trajetória ideal (transição) e inclui a turbulência; desvio_max_devido_a_rajada_m compara com a execução sem rajada de mesma semente.',
      projeto.versao === 'original' ? 'ORIGINAL: estadoInicial { pairando: h } porque o original não decola (pairar pede mais do que os ~382 kW que a bateria dá a 8C). Mesmo começando no ar, ele não sustenta o pairar: desce até o chão (a 50 m cai e danifica) antes da rajada — não há margem de potência para rejeitar rajadas. Na transição, começa já em voo a 24 m/s (asa sustenta parte do peso), onde a potência cabe.' : null,
      'Transição/cruzeiro com rumo_rad: 0 explícito: sem ele o piloto (piloto.js, fase cruzeiro: rumo = F.psi0 = proa no início da fase) adota a proa CARANGUEJADA como rumo quando a fase muda com vento lateral, e o carro passa a voar uma linha ~11° desviada (deriva de ~10 m/s, >100 m em 30 s, rolagem de 27° na troca de fase) — achado reportado ao agente 7/principal.',
      projeto.versao === 'diag_bateria_folgada' ? 'DIAGNÓSTICO: cópia do original com bateria.C_max = 12, só para separar o limite de bateria de outros problemas.' : null,
    ].filter(Boolean),
    testes,
  };
  return { json, diag };
}

export function executarTudo() {
  const saida = [];
  for (const p of versoes()) {
    const t0 = Date.now();
    const { json, diag } = executarVersao(p);
    const caminho = salvarResultados('a14_rajadas', json, p);
    saida.push({ versao: p.versao, caminho, json, diag, s: (Date.now() - t0) / 1000 });
  }
  return saida;
}

function resumo(json) {
  const linhas = [];
  for (const t of json.testes) {
    const m = t.medido;
    linhas.push(`${t.id.padEnd(26)} ${t.aprovado ? 'OK ' : 'REP'} desvio ${String(m.desvio_max_posicao_m).padStart(6)} m (rajada ${String(m.desvio_max_devido_a_rajada_m).padStart(5)}) φ ${String(m.rolagem_max_graus).padStart(5)}° θ ${String(m.arfagem_max_graus).padStart(5)}° ψ ${String(m.guinada_max_graus).padStart(5)}° perda ${String(m.perda_altitude_max_m).padStart(5)} m P ${String(m.potencia_pico_kW).padStart(6)} kW sat ${m.tempo_motor_saturado_s}s toque ${m.toque_no_chao} dano ${m.dano} volta ${m.tempo_volta_0_5m_s}/${m.tempo_volta_0_5m_rel_linha_base_s}`);
  }
  return linhas.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const r of executarTudo()) {
    console.log(`\n=== ${r.versao} (${r.s.toFixed(0)} s) → ${r.caminho}`);
    console.log(resumo(r.json));
    const bug = r.diag.filter((d) => d.nan);
    if (bug.length) console.log('NaN em:', bug.map((d) => d.nome));
  }
}
