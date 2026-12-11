// Agente 11 — testes de decolagem e pouso (testes 1, 2 e 5 da lista).
//   1. Pairar a 10 m por 60 s: potência elétrica real (só os 60 s de pairar) × 365 kW esperados, erro de posição,
//      corrente em C e temperatura da bateria.
//   2. Subida vertical até 100 m e pouso suave: tempos, potência de pico, velocidade de toque (≤ 1,5 m/s), energia.
//   5. Transição cruzeiro → pairar e pouso vertical a partir de 150 m / 55,6 m/s.
// Cada teste roda com os 3 ventos de VENTOS e com as versões de projeto: original, diag_bateria_folgada (C_max = 12,
// DIAGNÓSTICO) e corrigido (projeto_corrigido.json, se existir). Na versão original o piloto aborta a decolagem
// (pairar pede mais que o teto de 8C da bateria); por isso também se roda uma "tentativa forçada" (piloto sem a
// verificação de potência) só para mostrar o que a física faz.
//
// Uso: node testes/a11_decolagem_pouso.mjs            (todas as versões)
//      PROJETO=projeto_corrigido.json node testes/a11_decolagem_pouso.mjs   (só a versão desse arquivo)
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RAIZ, VENTOS, carregarProjeto, salvarResultados, salvarGrafico } from '../src/sim/cenarios.js';
import { Simulacao } from '../src/sim/veiculo.js';
import { PilotoAutomatico } from '../src/controle/piloto.js';

export const SEMENTE = 20261211;
const clone = (o) => JSON.parse(JSON.stringify(o));
const r = (x, n = 3) => (Number.isFinite(x) ? Math.round(x * 10 ** n) / 10 ** n : x);
const kW = (w) => r(w / 1000, 1);
const GRAU = 180 / Math.PI;

// ------------------------------------------------------------------ versões de projeto

/** Lista de { versao, projeto, rotulo } a rodar (respeita PROJETO=...). */
export function versoesProjeto(apenas) {
  if (process.env.PROJETO) {
    const p = carregarProjeto();
    return [{ versao: p.versao || 'original', projeto: p, rotulo: `PROJETO=${process.env.PROJETO}` }];
  }
  const orig = carregarProjeto(join(RAIZ, 'projeto.json'));
  const diag = clone(orig);
  diag.bateria.C_max = 12;
  diag.versao = 'diag_bateria_folgada';
  const lista = [
    { versao: 'original', projeto: orig, rotulo: 'projeto.json como está' },
    { versao: 'diag_bateria_folgada', projeto: diag, rotulo: 'DIAGNÓSTICO: original com bateria.C_max = 12 (só para separar o limite da bateria)' },
  ];
  if (existsSync(join(RAIZ, 'projeto_corrigido.json'))) {
    lista.push({ versao: 'corrigido', projeto: carregarProjeto(join(RAIZ, 'projeto_corrigido.json')), rotulo: 'projeto_corrigido.json (agente 23)' });
  }
  return apenas ? lista.filter((v) => apenas.includes(v.versao)) : lista;
}

// ------------------------------------------------------------------ execução genérica

/**
 * Roda uma simulação com piloto automático. forcar = true desliga a verificação de potência do piloto
 * (margem_potencia_pairar enorme) — diagnóstico, para ver a física quando o piloto abortaria.
 * Faz auditoria de bug (NaN/explosão) a cada passo e chama medir(tele, sim) a cada passo.
 */
function rodar({ projeto, fases, vento, estadoInicial, t_max, forcar = false, medir }) {
  const op = { semente: SEMENTE, vento, estadoInicial };
  const sim0 = new Simulacao(projeto, { ...op, piloto: null });
  const opPil = forcar ? { piloto: { margem_potencia_pairar: 1e9, margem_energia_pairar: 1e9 } } : {};
  const piloto = new PilotoAutomatico(projeto, sim0.mi, fases, opPil);
  const sim = new Simulacao(projeto, { ...op, piloto });
  const bug = [];
  let vmax = 0, wmax = 0;
  sim.rodar(t_max, (tele) => {
    const vals = [...tele.pos_m, ...tele.vel_m_s, ...tele.omega_rad_s, tele.P_total_eletrica_W, tele.bateria.soc, tele.bateria.T_C];
    if (vals.some((v) => !Number.isFinite(v))) { if (bug.length < 5) bug.push(`NaN/Inf em t = ${tele.t_s.toFixed(3)} s`); return false; }
    vmax = Math.max(vmax, Math.hypot(...tele.vel_m_s));
    wmax = Math.max(wmax, Math.hypot(...tele.omega_rad_s));
    if (vmax > 200 && bug.length < 5) bug.push(`velocidade explodiu (${vmax.toFixed(0)} m/s) em t = ${tele.t_s.toFixed(2)} s`);
    if (wmax > 20 && bug.length < 5) bug.push(`rotação explodiu (${wmax.toFixed(1)} rad/s) em t = ${tele.t_s.toFixed(2)} s`);
    if (medir) medir(tele, sim);
    return bug.length === 0;
  });
  return { sim, bug, auditoria: { vmax_m_s: vmax, omega_max_rad_s: wmax, t_final_s: sim.t } };
}

/** Acumulador de médias e máximos por passo. */
function acum() {
  return {
    n: 0, s: {}, max: {}, min: {},
    add(k, v) { this.s[k] = (this.s[k] ?? 0) + v; this.max[k] = Math.max(this.max[k] ?? -Infinity, v); this.min[k] = Math.min(this.min[k] ?? Infinity, v); },
    med(k) { return this.n ? this.s[k] / this.n : null; },
  };
}

const eventosTxt = (sim) => sim.piloto.eventos.map((e) => `${e.t_s.toFixed(1)} s: ${e.texto}`);
const energiaFases = (sim) => Object.fromEntries(Object.entries(sim.bateria.energiaPorFase)
  .map(([k, f]) => [k, { energia_kWh: r(f.energia_J / 3.6e6), tempo_s: r(f.tempo_s, 1), P_media_kW: kW(f.P_media_W), P_pico_kW: kW(f.P_pico_W) }]));
const condicoes = (v, extra = {}) => ({ vento: v.nome, vento_medio_m_s: v.medio_m_s, W20_m_s: v.W20_m_s, semente: SEMENTE, altitude_base_m: 0, ...extra });

// ------------------------------------------------------------------ teste 1: pairar 10 m × 60 s

export function teste1(projeto, vento, { forcar = false } = {}) {
  const alvo = 10; // [m] altitude do CG (escala de tele.altitude_m)
  const fases = [{ tipo: 'desdobrar' }, { tipo: 'decolar', altitude_m: alvo, vz_m_s: 2 }, { tipo: 'pairar', duracao_s: 60 }, { tipo: 'pousar', vz_m_s: 1 }];
  const a = acum();
  let erroH2 = 0, erroV2 = 0, Tbat0 = null, Tbat1 = null, nLim = 0, nSat = 0, altMax = -Infinity, nDec = 0, sDec = 0, nDecLim = 0;
  const C_max = projeto.bateria.C_max;
  const { sim, bug, auditoria } = rodar({
    projeto, fases, vento, t_max: 200, forcar,
    medir: (t, s) => {
      altMax = Math.max(altMax, t.altitude_m);
      if (t.fase === 'decolar') { nDec++; sDec += t.P_total_eletrica_W; if (t.bateria.limitada) nDecLim++; }
      if (t.fase !== 'pairar') return;
      const pos0 = s.piloto.f.pos0;
      const eH = Math.hypot(t.pos_m[0] - pos0[0], t.pos_m[2] - pos0[2]);
      const eV = t.altitude_m - alvo;
      a.n++;
      a.add('P_rot', t.P_rotores_eletrica_W); a.add('P_tot', t.P_total_eletrica_W); a.add('P_bat', t.bateria.P_W);
      a.add('C', t.bateria.C_taxa); a.add('T', t.bateria.T_C); a.add('eH', eH); a.add('eV_abs', Math.abs(eV));
      a.add('P_motor_max', Math.max(...t.rotores.map((x) => x.P_eletrica_W)));
      erroH2 += eH * eH; erroV2 += eV * eV;
      if (Tbat0 === null) Tbat0 = t.bateria.T_C;
      Tbat1 = t.bateria.T_C;
      if (t.bateria.limitada) nLim++;
      if (t.rotores.some((x) => x.saturado)) nSat++;
    },
  });
  const ref = projeto.referencia?.P_eletrica_pairar_W ?? 365000;
  const pairou = a.n > 0 && sim.piloto.metricas.some((m) => m.tipo === 'pairar' && m.tempo_s >= 59.9);
  const P_rot = a.med('P_rot'), P_tot = a.med('P_tot');
  const desvio = P_rot !== null ? (P_rot - ref) / ref : null;
  const eHmax = a.max.eH ?? null, eVmax = a.max.eV_abs ?? null;
  const tolH = vento.W20_m_s > 0 ? 5 : 2; // [m]
  const medido = {
    pairou_60s: pairou, fase_final: sim.piloto.faseAtual, altitude_max_m: r(altMax, 2),
    tempo_decolar_s: r(nDec / 240, 1), P_total_media_decolar_kW: nDec ? kW(sDec / nDec) : null, tempo_limitada_decolar_s: r(nDecLim / 240, 1),
    P_rotores_media_kW: P_rot !== null ? kW(P_rot) : null,
    P_total_carro_media_kW: P_tot !== null ? kW(P_tot) : null,
    P_bateria_fornecida_media_kW: a.n ? kW(a.med('P_bat')) : null,
    P_total_pico_kW: a.n ? kW(a.max.P_tot) : null,
    P_por_motor_max_kW: a.n ? kW(a.max.P_motor_max) : null,
    desvio_P_rotores_vs_ref_pct: desvio !== null ? r(100 * desvio, 1) : null,
    potencia_conforme_ref_10pct: desvio !== null ? Math.abs(desvio) <= 0.10 : null,
    erro_horizontal_max_m: r(eHmax, 2), erro_horizontal_rms_m: a.n ? r(Math.sqrt(erroH2 / a.n), 2) : null,
    erro_altitude_max_m: r(eVmax, 2), erro_altitude_rms_m: a.n ? r(Math.sqrt(erroV2 / a.n), 2) : null,
    C_media: a.n ? r(a.med('C'), 2) : null, C_max_obs: a.n ? r(a.max.C, 2) : null,
    T_bateria_inicio_C: r(Tbat0, 2), T_bateria_fim_C: r(Tbat1, 2), T_bateria_max_C: a.n ? r(a.max.T, 2) : null,
    tempo_bateria_limitada_s: r(nLim / 240, 2), tempo_rotor_saturado_s: r(nSat / 240, 2),
    energia_pairar_kWh: r(sim.bateria.energiaPorFase.pairar?.energia_J / 3.6e6),
    v_toque_m_s: r(sim.piloto.metricas.find((m) => m.tipo === 'pousar')?.v_toque_m_s ?? null),
    dano: sim.dano, energia_fases: energiaFases(sim), eventos: eventosTxt(sim),
  };
  const esperado = {
    P_eletrica_pairar_kW: kW(ref), fonte: 'projeto.referencia.P_eletrica_pairar_W (teoria do momento, FM 0,70, η 0,90; sem auxiliares nem carga da esteira)',
    erro_horizontal_max_m: `≤ ${tolH}`, erro_altitude_max_m: '≤ 1,0', C_max: `≤ ${C_max}`, T_bateria_max_C: `≤ ${projeto.bateria.T_max_C}`,
  };
  const aprovado = pairou && !sim.dano && eHmax <= tolH && eVmax <= 1.0 && a.max.C <= C_max + 1e-6 && a.max.T <= projeto.bateria.T_max_C && nLim === 0;
  return { sim, bug, auditoria, medido, esperado, aprovado, tolH };
}

// ------------------------------------------------------------------ teste 2: subida a 100 m e pouso

export function teste2(projeto, vento, { forcar = false } = {}) {
  const alvo = 100;
  const fases = [{ tipo: 'desdobrar' }, { tipo: 'decolar', altitude_m: alvo, vz_m_s: 3 }, { tipo: 'pairar', duracao_s: 5 }, { tipo: 'pousar', vz_m_s: 1.5 }];
  let altMax = -Infinity, Ppico = 0, PpicoBat = 0, Cmax = 0, Tmax = -Infinity, vzSubMax = 0, vzDesMax = 0, nLim = 0, tChegada = null, t0Sub = null, thetaChao = 0;
  const { sim, bug, auditoria } = rodar({
    projeto, fases, vento, t_max: 300, forcar,
    medir: (t) => {
      altMax = Math.max(altMax, t.altitude_m);
      Ppico = Math.max(Ppico, t.P_total_eletrica_W); PpicoBat = Math.max(PpicoBat, t.bateria.P_W);
      Cmax = Math.max(Cmax, t.bateria.C_taxa); Tmax = Math.max(Tmax, t.bateria.T_C);
      if (t.fase === 'decolar') { if (t0Sub === null) t0Sub = t.t_s; vzSubMax = Math.max(vzSubMax, t.vz_m_s); if (tChegada === null && t.altitude_m >= alvo - 1) tChegada = t.t_s; }
      if (t.fase === 'pousar') vzDesMax = Math.max(vzDesMax, -t.vz_m_s);
      if (t.fase === 'pousar' && t.h_rodas_m < 3) thetaChao = Math.max(thetaChao, Math.abs(t.euler.theta), Math.abs(t.euler.phi));
      if (t.bateria.limitada) nLim++;
    },
  });
  const m = (tipo) => sim.piloto.metricas.find((x) => x.tipo === tipo);
  const vToque = m('pousar')?.v_toque_m_s ?? null;
  const pousou = sim.piloto.faseAtual === 'concluido' && vToque !== null;
  const atingiu = altMax >= alvo - 1;
  const medido = {
    atingiu_100m: atingiu, altitude_max_m: r(altMax, 2), sobressinal_m: r(altMax - alvo, 2),
    tempo_subida_ate_99m_s: tChegada !== null ? r(tChegada - t0Sub, 1) : null,
    tempo_fase_decolar_s: r(m('decolar')?.tempo_s ?? null, 1), tempo_fase_pousar_s: r(m('pousar')?.tempo_s ?? null, 1),
    tempo_total_s: r(sim.t, 1), vz_subida_max_m_s: r(vzSubMax, 2), vz_descida_max_m_s: r(vzDesMax, 2),
    P_pico_demanda_kW: kW(Ppico), P_pico_bateria_kW: kW(PpicoBat), C_max_obs: r(Cmax, 2), T_bateria_max_C: r(Tmax, 2),
    tempo_bateria_limitada_s: r(nLim / 240, 2),
    v_toque_m_s: r(vToque), v_impacto_max_sim_m_s: r(sim.v_impacto_max_m_s), dano: sim.dano, pousou,
    atitude_max_abaixo_3m_graus: r(thetaChao * GRAU, 1),
    energia_subida_kWh: r(m('decolar')?.energia_kWh ?? null), energia_descida_kWh: r(m('pousar')?.energia_kWh ?? null),
    energia_total_kWh: r(sim.bateria.energiaUsada_J / 3.6e6), fase_final: sim.piloto.faseAtual,
    energia_fases: energiaFases(sim), eventos: eventosTxt(sim),
  };
  const esperado = { altitude_m: '≥ 99 (alvo 100 m do CG)', v_toque_m_s: '≤ 1,5', dano: false, C_max: `≤ ${projeto.bateria.C_max}` };
  const aprovado = atingiu && pousou && vToque <= 1.5 && sim.v_impacto_max_m_s <= 1.5 && !sim.dano;
  return { sim, bug, auditoria, medido, esperado, aprovado };
}

// ------------------------------------------------------------------ teste 5: transição de volta e pouso vertical

export function teste5(projeto, vento, { forcar = false } = {}) {
  const altCruz = 150;
  const estadoInicial = { pairando: 150, V_m_s: 55.6, asa: 1, delta_rad: 1.5 };
  const fases = [{ tipo: 'cruzeiro', V_m_s: 55.6, altitude_m: altCruz, distancia_m: 1000, rumo_rad: 0 },
    { tipo: 'transicao_pairar', altitude_m: altCruz }, { tipo: 'pousar', vz_m_s: 1.5 }];
  let altMaxTr = -Infinity, altMinTr = Infinity, alfaMax = -Infinity, thetaMax = -Infinity, thetaMin = Infinity, nEstol = 0,
    nLim = 0, Ppico = 0, Cmax = 0, Tmax = -Infinity, tTrocaPairar = null, thetaChao = 0;
  const { sim, bug, auditoria } = rodar({
    projeto, fases, vento, estadoInicial, t_max: 400, forcar,
    medir: (t) => {
      Ppico = Math.max(Ppico, t.P_total_eletrica_W); Cmax = Math.max(Cmax, t.bateria.C_taxa); Tmax = Math.max(Tmax, t.bateria.T_C);
      if ((t.fase === 'pousar' || t.fase === 'pouso_emergencia') && t.h_rodas_m < 3) thetaChao = Math.max(thetaChao, Math.abs(t.euler.theta), Math.abs(t.euler.phi));
      if (t.fase === 'transicao_pairar') { altMaxTr = Math.max(altMaxTr, t.altitude_m); altMinTr = Math.min(altMinTr, t.altitude_m); }
      if (t.fase === 'transicao_pairar' || t.fase === 'pouso_emergencia') {
        thetaMax = Math.max(thetaMax, t.euler.theta); thetaMin = Math.min(thetaMin, t.euler.theta);
        if (t.V_ar_m_s > 15 && t.abertura_asa > 0.5) {
          alfaMax = Math.max(alfaMax, t.alfa_rad);
          if (t.aero.estolada) nEstol++;
        }
        if (t.bateria.limitada) nLim++;
      }
    },
  });
  const mt = sim.piloto.metricas;
  const tr = mt.find((x) => x.tipo === 'transicao_pairar');
  const emerg = mt.find((x) => x.tipo === 'pouso_emergencia');
  const pv = mt.find((x) => x.tipo === 'pousar');
  const ev = sim.piloto.eventos.find((e) => e.texto.startsWith('Transição: lei de pairar'));
  if (ev) tTrocaPairar = ev.t_s - tr.t_inicio_s;
  const vertical = !!pv && !emerg && pv.v_toque_m_s !== null;
  const vToque = (emerg ?? pv)?.v_toque_m_s ?? null;
  const medido = {
    pouso: emerg ? 'corrido (pouso_emergencia com a asa)' : (vertical ? 'vertical' : 'não pousou'),
    tempo_desaceleracao_s: tr ? r(tr.tempo_s, 1) : null, distancia_desaceleracao_m: tr ? r(tr.distancia_m, 0) : null,
    tempo_ate_lei_pairar_s: r(tTrocaPairar, 1),
    perda_altitude_max_m: Number.isFinite(altMinTr) ? r(altCruz - altMinTr, 2) : null,
    ganho_altitude_max_m: Number.isFinite(altMaxTr) ? r(altMaxTr - altCruz, 2) : null,
    perda_altitude_metrica_piloto_m: tr ? r(tr.perda_altitude_max_m, 2) : null,
    alfa_max_graus: Number.isFinite(alfaMax) ? r(alfaMax * GRAU, 1) : null,
    tempo_estolado_s: r(nEstol / 240, 2),
    theta_max_graus: Number.isFinite(thetaMax) ? r(thetaMax * GRAU, 1) : null, theta_min_graus: Number.isFinite(thetaMin) ? r(thetaMin * GRAU, 1) : null,
    tempo_bateria_limitada_na_transicao_s: r(nLim / 240, 2),
    tempo_pouso_vertical_s: pv ? r(pv.tempo_s, 1) : null, tempo_pouso_corrido_s: emerg ? r(emerg.tempo_s, 1) : null,
    distancia_pouso_corrido_m: emerg ? r(emerg.distancia_m, 0) : null,
    v_toque_m_s: r(vToque), v_impacto_max_sim_m_s: r(sim.v_impacto_max_m_s), dano: sim.dano,
    atitude_max_abaixo_3m_graus: r(thetaChao * GRAU, 1),
    P_pico_demanda_kW: kW(Ppico), C_max_obs: r(Cmax, 2), T_bateria_max_C: r(Tmax, 2),
    energia_total_kWh: r(sim.bateria.energiaUsada_J / 3.6e6), tempo_total_s: r(sim.t, 1), fase_final: sim.piloto.faseAtual,
    energia_fases: energiaFases(sim), eventos: eventosTxt(sim),
  };
  const esperado = { pouso: 'vertical', perda_altitude_max_m: '≤ 10', estol: 'nenhum (tempo estolado = 0 com V_ar > 15 m/s)', v_toque_m_s: '≤ 1,5', dano: false };
  const aprovado = vertical && !sim.dano && vToque <= 1.5 && sim.v_impacto_max_m_s <= 1.5 && Number.isFinite(altMinTr) && (altCruz - altMinTr) <= 10 && nEstol === 0;
  return { sim, bug, auditoria, medido, esperado, aprovado };
}

// ------------------------------------------------------------------ gráficos

const serieDe = (sim, campo, nome, fator = 1) => ({ nome, x: sim.registro.t, y: (sim.registro[campo] || []).map((v) => v * fator) });

function graficos(id, runs, projeto, prefixo) {
  const calmo = runs[0].sim, out = [];
  const g = (nome, spec) => out.push(salvarGrafico(`${prefixo}${nome}`, spec, projeto));
  if (id === '1') {
    const ref = (projeto.referencia?.P_eletrica_pairar_W ?? 365000) / 1000;
    g('t1_altitude', { titulo: 'Teste 1 — pairar a 10 m: altitude do CG (3 ventos)', x: { rotulo: 't [s]' }, y: { rotulo: 'altitude [m]' },
      series: runs.map((x) => serieDe(x.sim, 'altitude', x.vento.nome.split(' +')[0])), referencias: [{ y: 10, rotulo: 'alvo 10 m' }] });
    g('t1_potencia_motor', { titulo: 'Teste 1 — potência elétrica por motor (vento calmo)', x: { rotulo: 't [s]' }, y: { rotulo: 'P elétrica [kW]' },
      series: [1, 2, 3, 4].map((i) => serieDe(calmo, `P${i}_kW`, `motor ${i}`)), referencias: [{ y: ref / 4, rotulo: `ref. ${(ref / 4).toFixed(0)} kW/motor` }] });
    g('t1_potencia_total', { titulo: 'Teste 1 — potência elétrica total (3 ventos)', x: { rotulo: 't [s]' }, y: { rotulo: 'P total [kW]' },
      series: runs.map((x) => serieDe(x.sim, 'P_total_kW', x.vento.nome.split(' +')[0])), referencias: [{ y: ref, rotulo: `esperado ${ref.toFixed(0)} kW` }] });
  } else if (id === '2') {
    g('t2_altitude', { titulo: 'Teste 2 — subida a 100 m e pouso: altitude (3 ventos)', x: { rotulo: 't [s]' }, y: { rotulo: 'altitude [m]' },
      series: runs.map((x) => serieDe(x.sim, 'altitude', x.vento.nome.split(' +')[0])), referencias: [{ y: 100, rotulo: 'alvo 100 m' }] });
    g('t2_vz', { titulo: 'Teste 2 — velocidade vertical (3 ventos)', x: { rotulo: 't [s]' }, y: { rotulo: 'vz [m/s]' },
      series: runs.map((x) => serieDe(x.sim, 'vz', x.vento.nome.split(' +')[0])), referencias: [{ y: -1.5, rotulo: 'toque máx. −1,5 m/s' }] });
  } else if (id === '5') {
    g('t5_velocidade', { titulo: 'Teste 5 — volta a pairar: velocidade do ar (3 ventos)', x: { rotulo: 't [s]' }, y: { rotulo: 'V_ar [m/s]' },
      series: runs.map((x) => serieDe(x.sim, 'V_ar', x.vento.nome.split(' +')[0])) });
    g('t5_altitude', { titulo: 'Teste 5 — altitude (3 ventos)', x: { rotulo: 't [s]' }, y: { rotulo: 'altitude [m]' },
      series: runs.map((x) => serieDe(x.sim, 'altitude', x.vento.nome.split(' +')[0])), referencias: [{ y: 150, rotulo: '150 m' }] });
    g('t5_inclinacao_rotores', { titulo: 'Teste 5 — inclinação do rotor 1 (0° = vertical, 90° = à frente)', x: { rotulo: 't [s]' }, y: { rotulo: 'δ [graus]' },
      series: runs.map((x) => serieDe(x.sim, 'delta_graus', x.vento.nome.split(' +')[0])) });
  }
  return out;
}

// ------------------------------------------------------------------ montagem do JSON

const DEF = {
  '1': { fn: teste1, nome: 'Pairar a 10 m por 60 s', pedido: 'Desdobrar, decolar a 10 m (CG) a 2 m/s, pairar 60 s, pousar a 1 m/s. Medir potência elétrica média só nos 60 s de pairar (rotores e total com auxiliares) × 365 kW, erro de posição, C e temperatura da bateria.',
    criterio: 'Pairar os 60 s sem dano, |erro de altitude| ≤ 1 m, erro horizontal ≤ 2 m (calmo) / 5 m (com vento), C ≤ C_max, T ≤ T_max e bateria nunca limitada. A conformidade da potência com a referência (±10 %) é informada em medido.potencia_conforme_ref_10pct, não entra no aprovado.' },
  '2': { fn: teste2, nome: 'Subida vertical a 100 m e pouso suave', pedido: 'Desdobrar, decolar até 100 m (CG) a 3 m/s, pairar 5 s, pousar a 1,5 m/s. Medir tempos, potência de pico, velocidade de toque e energia.',
    criterio: 'Atingir ≥ 99 m, pousar com velocidade de toque ≤ 1,5 m/s (piloto e maior impacto registrado pela simulação) e sem dano.' },
  '5': { fn: teste5, nome: 'Transição cruzeiro → pairar e pouso vertical', pedido: 'Começa a 150 m, 55,6 m/s, asa aberta, rotores a 1,5 rad. Cruzeiro 1000 m (rumo 0), transicao_pairar (altitude_m 150), pousar a 1,5 m/s.',
    criterio: 'Pouso vertical (sem recorrer ao pouso corrido), perda de altitude ≤ 10 m na desaceleração, sem estol com V_ar > 15 m/s, toque ≤ 1,5 m/s, sem dano.' },
};

/** Executa tudo para uma versão. opcoes: { testes: ['1','2','5'], ventos: VENTOS, forcadoOriginal: true, graficos: true } */
export function executarVersao(v, opcoes = {}) {
  const ids = opcoes.testes ?? ['1', '2', '5'];
  const ventos = opcoes.ventos ?? VENTOS;
  const testes = [], auditorias = [];
  const prefixo = 'a11_';
  const modos = [{ forcar: false, sufixo: '' }];
  if (v.versao === 'original' && opcoes.forcadoOriginal !== false) modos.push({ forcar: true, sufixo: '_forcado' });
  for (const id of ids) {
    for (const modo of modos) {
      const runs = ventos.map((vento) => ({ vento, ...DEF[id].fn(v.projeto, vento, { forcar: modo.forcar }) }));
      for (const x of runs) auditorias.push({ nome: `${v.versao} t${id}${modo.sufixo} ${x.vento.nome}`, bug: x.bug, ...x.auditoria, sim: x.sim });
      const gr = opcoes.graficos === false ? [] : graficos(id, runs, v.projeto, prefixo + (modo.forcar ? 'forcado_' : ''));
      runs.forEach((x, k) => {
        testes.push({
          id: `${id}${modo.forcar ? 'F' : ''}.${k + 1}`,
          nome: `${DEF[id].nome}${modo.forcar ? ' — TENTATIVA FORÇADA (diagnóstico: piloto sem verificação de potência)' : ''} — ${x.vento.nome}`,
          pedido: DEF[id].pedido, condicoes: condicoes(x.vento, { versao_projeto: v.versao, forcado: modo.forcar }),
          medido: x.medido, esperado: x.esperado, aprovado: !!x.aprovado, criterio: DEF[id].criterio, graficos: gr,
          observacoes: observacao(id, v, x, modo.forcar),
        });
      });
    }
  }
  return { testes, auditorias };
}

function observacao(id, v, x, forcado) {
  const m = x.medido, ob = [];
  if (v.versao === 'diag_bateria_folgada') ob.push('DIAGNÓSTICO: bateria com C_max = 12 (não é o projeto).');
  if (forcado) ob.push('Piloto com margem_potencia_pairar = 1e9: decola mesmo sem potência — só para mostrar a física.');
  if (x.bug.length) ob.push(`BUG de simulação: ${x.bug.join('; ')}`);
  const abort = (m.eventos || []).find((e) => /inviável|insuficiente/.test(e));
  if (abort) ob.push(`Piloto: ${abort}`);
  if (id === '1' && m.desvio_P_rotores_vs_ref_pct !== null) ob.push(`Potência dos rotores ${m.P_rotores_media_kW} kW = ${m.desvio_P_rotores_vs_ref_pct > 0 ? '+' : ''}${m.desvio_P_rotores_vs_ref_pct} % da referência (a referência não inclui a carga da esteira sobre a carroceria nem o controle).`);
  if (id === '5') ob.push(`Pouso ${m.pouso}; α máx ${m.alfa_max_graus}°.`);
  return ob.join(' ');
}

export function executarA11(opcoes = {}) {
  const saida = [];
  for (const v of versoesProjeto(opcoes.versoes)) {
    const { testes, auditorias } = executarVersao(v, opcoes);
    const json = {
      agente: 11, semente: SEMENTE, versao_projeto: v.versao, rotulo_versao: v.rotulo, data: new Date().toISOString(),
      ventos: (opcoes.ventos ?? VENTOS).map((x) => x.nome), testes,
    };
    const caminho = opcoes.salvar === false ? null : salvarResultados('a11_decolagem_pouso', json, v.projeto);
    saida.push({ versao: v.versao, json, caminho, auditorias });
  }
  return saida;
}

// ------------------------------------------------------------------ execução direta

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const t0 = Date.now();
  for (const s of executarA11()) {
    console.log(`\n=== ${s.versao} → ${s.caminho}`);
    for (const t of s.json.testes) {
      const m = t.medido;
      const resumo = t.id.startsWith('1') ? `P_rot ${m.P_rotores_media_kW} kW, P_tot ${m.P_total_carro_media_kW} kW, eH ${m.erro_horizontal_max_m} m, eV ${m.erro_altitude_max_m} m, C ${m.C_max_obs}, T ${m.T_bateria_max_C} °C`
        : t.id.startsWith('2') ? `alt ${m.altitude_max_m} m, t_sub ${m.tempo_subida_ate_99m_s} s, Ppico ${m.P_pico_demanda_kW} kW, vtoque ${m.v_toque_m_s}, E ${m.energia_total_kWh} kWh`
          : `${m.pouso}, t_des ${m.tempo_desaceleracao_s} s, d ${m.distancia_desaceleracao_m} m, perda ${m.perda_altitude_max_m} m, ganho ${m.ganho_altitude_max_m} m, α ${m.alfa_max_graus}°, vtoque ${m.v_toque_m_s}`;
      console.log(`${t.id.padEnd(5)} ${t.aprovado ? 'OK ' : 'REP'} ${resumo}`);
    }
    for (const a of s.auditorias) if (a.bug.length) console.log('BUG', a.nome, a.bug);
  }
  console.log(`\n${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
