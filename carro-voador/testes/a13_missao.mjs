// Agente 13 — Teste 6: missão completa.
// desdobrar → decolar (15 m) → subir a 300 m → transição → cruzeiro 30 km a 55,6 m/s → transição de volta →
// pouso vertical no destino → dobrar. Mede energia total (× 30,3 kWh previstos), reserva, energia por fase
// (× pairar 18,3 kWh em 3 min e cruzeiro 12,0 kWh), tempos, distância, temperatura, C máximo, limite de corrente
// e o tipo de pouso final. Se a versão não decola do chão, roda também a missão começando no ar
// (estadoInicial { pairando: 15 }, braços abertos).
//
// Uso: node testes/a13_missao.mjs            (3 versões × 3 ventos)
//      PROJETO=projeto_corrigido.json node testes/a13_missao.mjs   (só essa versão)
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  carregarProjeto, criarSimulacao, salvarResultados, salvarGrafico, VENTOS, RAIZ,
} from '../src/sim/cenarios.js';

export const SEMENTE = 20261211;
const ALT_CRUZ_M = 300;      // [m]
const ALT_DECOLAR_M = 15;    // [m]
const VZ_DECOLAR = 2;        // [m/s]
const VZ_SUBIR = 4;          // [m/s]
const VZ_POUSAR = 2.5;       // [m/s] (limitada pelo controlador a √(v²+2·a·h) perto do chão)
const DELTA_PAIRAR_RAD = 0.5; // [rad] inclinação média dos rotores abaixo da qual o voo conta como "pairar"
const T_MAX_S = 2000;        // [s]

const clone = (o) => JSON.parse(JSON.stringify(o));
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : x);
const r3 = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : x);

/**
 * Fases da missão. noAr: começa pairando a 15 m (sem desdobrar/decolar).
 * descidaAsa: VARIANTE (não é a missão pedida ao pé da letra): os últimos DIST_DESCIDA_M do cruzeiro são voados
 * com altitude alvo ALT_DESCIDA_M (descida sustentada pela asa) antes da transição de volta, para não descer
 * 300 m pairando. A distância total de cruzeiro continua 30 km.
 */
export const ALT_DESCIDA_M = 30;     // [m]
export const DIST_DESCIDA_M = 4000;  // [m]
export function fasesMissao(projeto, noAr = false, descidaAsa = false) {
  const mr = projeto.missao_referencia;
  const V = mr.V_cruzeiro_m_s, dist = mr.distancia_cruzeiro_m;
  const f = [];
  if (!noAr) f.push({ tipo: 'desdobrar' }, { tipo: 'decolar', altitude_m: ALT_DECOLAR_M, vz_m_s: VZ_DECOLAR });
  f.push(
    { tipo: 'subir', altitude_m: ALT_CRUZ_M, vz_m_s: VZ_SUBIR },
    { tipo: 'transicao_cruzeiro', V_m_s: V, altitude_m: ALT_CRUZ_M },
    ...(descidaAsa
      ? [{ tipo: 'cruzeiro', V_m_s: V, altitude_m: ALT_CRUZ_M, distancia_m: dist - DIST_DESCIDA_M, rumo_rad: 0 },
        { tipo: 'cruzeiro', V_m_s: V, altitude_m: ALT_DESCIDA_M, distancia_m: DIST_DESCIDA_M, rumo_rad: 0 }]
      : [{ tipo: 'cruzeiro', V_m_s: V, altitude_m: ALT_CRUZ_M, distancia_m: dist, rumo_rad: 0 }]),
    { tipo: 'transicao_pairar' },
    { tipo: 'pousar', vz_m_s: VZ_POUSAR },
    { tipo: 'dobrar' },
  );
  return f;
}

/** Versões do projeto (LEIA_AGENTES_TESTE.md). */
export function versoes() {
  if (process.env.PROJETO) {
    const p = carregarProjeto();
    p.versao ??= /corrigido/.test(process.env.PROJETO) ? 'corrigido' : 'original';
    return [p];
  }
  const orig = carregarProjeto('projeto.json'); orig.versao = 'original';
  const diag = clone(orig); diag.bateria.C_max = 12; diag.versao = 'diag_bateria_folgada';
  const lista = [orig, diag];
  if (existsSync(join(RAIZ, 'projeto_corrigido.json'))) {
    const c = carregarProjeto('projeto_corrigido.json'); c.versao = c.versao || 'corrigido'; lista.push(c);
  }
  return lista;
}

/** Roda uma missão e devolve as medidas + a simulação (para gráficos). */
export function rodarMissao(projeto, vento, { noAr = false, descidaAsa = false, semente = SEMENTE } = {}) {
  const fases = fasesMissao(projeto, noAr, descidaAsa);
  const op = { projeto, fases, vento, semente };
  if (noAr) { op.estadoInicial = { pairando: ALT_DECOLAR_M }; op.bracosAbertos = true; }
  const sim = criarSimulacao(op);
  const b = projeto.bateria;
  const Ah = b.capacidade_instalada_kWh * 1000 / (b.celulas_serie * b.celula_V_nominal);
  const util0_kWh = sim.bateria.energiaRestanteUtil_J / 3.6e6;
  const soc0 = sim.bateria.soc;
  const dt = sim.dt;
  const m = {
    T_max_C: -Infinity, C_max: 0, P_max_kW: 0, alt_max_m: -Infinity, V_ar_max_m_s: 0,
    limite: { bateu: false, primeiro_t_s: null, fase_primeiro: null, tempo_total_s: 0, por_fase_s: {} },
    esgotada_t_s: null, t_pairar_efetivo_s: 0, E_pairar_efetivo_kWh: 0, caminho_m: 0,
    voltou_ao_chao_t_s: null, parada: null, bug: [],
  };
  let tChaoSubindo = 0, jaVoou = !noAr ? false : true;
  let ult = null;
  sim.rodar(T_MAX_S, (t) => {
    const fase = t.fase;
    for (const [k, v] of [['pos', t.pos_m[0] + t.pos_m[1] + t.pos_m[2]], ['V', t.V_ar_m_s], ['P', t.P_total_eletrica_W],
      ['soc', t.bateria.soc], ['T', t.bateria.T_C]]) {
      if (!Number.isFinite(v)) { m.bug.push(`${k} não finito em t=${t.t_s.toFixed(2)} (${fase})`); return false; }
    }
    if (Math.abs(t.pos_m[1]) > 5000 || Math.hypot(...t.vel_m_s) > 200) { m.bug.push(`divergência em t=${t.t_s.toFixed(2)}`); return false; }
    m.T_max_C = Math.max(m.T_max_C, t.bateria.T_C);
    m.C_max = Math.max(m.C_max, t.bateria.C_taxa);
    m.P_max_kW = Math.max(m.P_max_kW, t.P_total_eletrica_W / 1000);
    m.alt_max_m = Math.max(m.alt_max_m, t.altitude_m);
    m.V_ar_max_m_s = Math.max(m.V_ar_max_m_s, t.V_ar_m_s);
    if (t.bateria.limitada) {
      const L = m.limite;
      if (!L.bateu) { L.bateu = true; L.primeiro_t_s = r2(t.t_s); L.fase_primeiro = fase; }
      L.tempo_total_s += dt; L.por_fase_s[fase] = (L.por_fase_s[fase] || 0) + dt;
    }
    if (t.bateria.esgotada && m.esgotada_t_s === null) m.esgotada_t_s = r2(t.t_s);
    const noChao = t.rodas?.no_chao || t.rodas?.tocando;
    const dMed = t.rotores.reduce((s, r) => s + r.delta_rad, 0) / 4;
    const T_rot = t.rotores.reduce((s, r) => s + r.T_N, 0);
    if (!noChao && dMed < DELTA_PAIRAR_RAD && T_rot > 0.3 * t.massa_kg * 9.81) {
      m.t_pairar_efetivo_s += dt; m.E_pairar_efetivo_kWh += t.P_total_eletrica_W * dt / 3.6e6;
    }
    if (ult) m.caminho_m += Math.hypot(t.pos_m[0] - ult[0], t.pos_m[2] - ult[2]);
    ult = t.pos_m.slice();
    // queda de volta ao chão durante decolar/subir (sem potência para pairar): o piloto não aborta e fica
    // drenando a bateria no solo; registra e encerra a execução depois de 20 s parado no chão
    if (!noChao && (t.h_rodas_m ?? 0) > 2) jaVoou = true;
    if (jaVoou && noChao && (fase === 'subir' || fase === 'decolar')) {
      if (m.voltou_ao_chao_t_s === null) m.voltou_ao_chao_t_s = r2(t.t_s);
      tChaoSubindo += dt;
      if (tChaoSubindo > 20) { m.parada = `encerrada: no chão há 20 s ainda na fase ${fase} (caiu de volta)`; return false; }
    } else tChaoSubindo = 0;
  });
  const t = sim.tele, pil = sim.piloto;
  const evs = pil.eventos.map((e) => `${r2(e.t_s)} s ${e.texto}`);
  const tipos = pil.metricas.map((x) => x.tipo);
  const abortado = pil.faseAtual === 'abortado';
  let pouso;
  if (abortado) pouso = 'nao_decolou';
  else if (tipos.includes('pouso_emergencia')) pouso = (t.rodas?.no_chao ? 'corrido' : 'corrido_incompleto');
  else if (tipos.includes('pousar') && pil.metricas.find((x) => x.tipo === 'pousar')?.v_toque_m_s != null) pouso = 'vertical';
  else pouso = 'nao_pousou';
  const mPouso = pil.metricas.find((x) => x.tipo === 'pousar' || x.tipo === 'pouso_emergencia');
  const fasesE = Object.fromEntries(Object.entries(sim.bateria.energiaPorFase).map(([k, v]) => [k, {
    energia_kWh: r3(v.energia_J / 3.6e6), tempo_s: r2(v.tempo_s), P_media_kW: r2(v.P_media_W / 1000), P_pico_kW: r2(v.P_pico_W / 1000),
  }]));
  const soma = (ks) => ks.reduce((s, k) => s + (fasesE[k]?.energia_kWh || 0), 0);
  const tsoma = (ks) => ks.reduce((s, k) => s + (fasesE[k]?.tempo_s || 0), 0);
  const FASES_PAIRAR = ['decolar', 'subir', 'pairar', 'transicao_pairar', 'pousar'];
  const E_total = t.bateria.energia_usada_kWh;
  const resta = t.bateria.energia_restante_util_kWh;
  const medido = {
    concluida: pil.concluido && !abortado, fase_final: pil.faseAtual, abortado,
    sequencia_fases: tipos,
    tempo_total_s: r2(t.t_s),
    energia_total_kWh: r3(E_total),
    energia_util_inicial_kWh: r3(util0_kWh),
    reserva_kWh: r3(resta), reserva_pct_util: r2(100 * resta / util0_kWh),
    soc_inicial: r3(soc0), soc_final: r3(t.bateria.soc),
    energia_por_fase: fasesE,
    energia_fases_pairar_kWh: r3(soma(FASES_PAIRAR)), tempo_fases_pairar_s: r2(tsoma(FASES_PAIRAR)),
    energia_transicoes_kWh: r3(soma(['transicao_cruzeiro'])),
    energia_cruzeiro_kWh: r3(soma(['cruzeiro'])),
    energia_pouso_emergencia_kWh: r3(soma(['pouso_emergencia'])),
    tempo_pairar_efetivo_s: r2(m.t_pairar_efetivo_s), energia_pairar_efetivo_kWh: r3(m.E_pairar_efetivo_kWh),
    distancia_horizontal_final_m: r2(Math.hypot(t.pos_m[0], t.pos_m[2])), caminho_horizontal_m: r2(m.caminho_m),
    altitude_max_m: r2(m.alt_max_m), V_ar_max_m_s: r2(m.V_ar_max_m_s), P_max_kW: r2(m.P_max_kW),
    T_bateria_max_C: r2(m.T_max_C), C_max: r2(m.C_max), C_max_permitido: projeto.bateria.C_max, Ah_nominal: r2(Ah),
    limite_bateria: {
      bateu: m.limite.bateu, primeiro_t_s: m.limite.primeiro_t_s, fase_primeiro: m.limite.fase_primeiro,
      tempo_total_s: r2(m.limite.tempo_total_s),
      por_fase_s: Object.fromEntries(Object.entries(m.limite.por_fase_s).map(([k, v]) => [k, r2(v)])),
    },
    bateria_esgotada_t_s: m.esgotada_t_s,
    voltou_ao_chao_t_s: m.voltou_ao_chao_t_s, execucao_encerrada: m.parada,
    pouso_final: pouso, v_toque_m_s: r2(mPouso?.v_toque_m_s ?? null), v_impacto_max_m_s: r2(sim.v_impacto_max_m_s),
    dano: !!sim.dano,
    eventos: evs,
  };
  return { sim, medido, bug: m.bug };
}

/** Esperado e critério. */
function avaliar(projeto, med) {
  const ref = projeto.referencia_calculada ?? {};
  const E_ref = 30.3, E_p = 18.3, E_c = 12.0;
  const reservaMin = projeto.missao_referencia.reserva_fracao * E_ref; // [kWh]
  const esperado = {
    energia_total_kWh: E_ref, energia_pairar_kWh: E_p, tempo_pairar_s: projeto.missao_referencia.tempo_pairar_total_s,
    energia_cruzeiro_kWh: E_c, reserva_min_kWh: r2(reservaMin), pouso_final: 'vertical', dano: false,
    soc_final_min: projeto.bateria.soc_minimo, energia_util_kWh: ref.energia_util_kWh ?? 36.4,
  };
  const aprovado = med.concluida && med.pouso_final === 'vertical' && !med.dano
    && med.reserva_kWh >= reservaMin && med.soc_final >= projeto.bateria.soc_minimo;
  med.desvio_energia_total_pct = r2(100 * (med.energia_total_kWh / E_ref - 1));
  med.desvio_pairar_pct = r2(100 * (med.energia_fases_pairar_kWh / E_p - 1));
  med.desvio_cruzeiro_pct = r2(100 * (med.energia_cruzeiro_kWh / E_c - 1));
  return { esperado, aprovado };
}

const CRITERIO = 'Aprovado se a missão completa termina (desdobrar…dobrar) com pouso VERTICAL no destino, sem dano, SoC final ≥ soc_minimo '
  + 'e reserva útil restante ≥ 20 % de 30,3 kWh (6,06 kWh). Os desvios de energia (total, pairar, cruzeiro) contra a referência são '
  + 'informados, não reprovam sozinhos. "Pairar efetivo" = no ar com inclinação média dos rotores < 0,5 rad e empuxo > 30 % do peso. '
  + 'Energia "de pairar" por fase = decolar + subir + transicao_pairar + pousar (fases multirrotor).';

function decimar(sim, passo = 5) {
  const R = sim.registro, idx = [];
  for (let i = 0; i < R.t.length; i += passo) idx.push(i);
  return (campo, fator = 1) => idx.map((i) => (R[campo]?.[i] ?? NaN) * fator);
}

function graficos(sim, projeto, base, rotulo) {
  const d = decimar(sim), x = d('t');
  const g = [];
  g.push(salvarGrafico(`${base}_altitude_V`, {
    titulo: `Missão: altitude e velocidade do ar — ${rotulo}`, x: { rotulo: 't [s]' }, y: { rotulo: 'altitude [m] / V_ar [m/s]' },
    series: [{ nome: 'altitude [m]', x, y: d('altitude') }, { nome: 'V_ar [m/s]', x, y: d('V_ar') }],
    referencias: [{ y: ALT_CRUZ_M, rotulo: '300 m' }, { y: projeto.missao_referencia.V_cruzeiro_m_s, rotulo: `V cruzeiro ${projeto.missao_referencia.V_cruzeiro_m_s.toFixed(1)} m/s` }],
  }, projeto));
  g.push(salvarGrafico(`${base}_potencia`, {
    titulo: `Missão: potência elétrica total — ${rotulo}`, x: { rotulo: 't [s]' }, y: { rotulo: 'P [kW]' },
    series: [{ nome: 'P total', x, y: d('P_total_kW') }],
    referencias: [{ y: 366, rotulo: 'pairar ref. 366 kW' }, { y: 80, rotulo: 'cruzeiro ref. 80 kW' }],
  }, projeto));
  g.push(salvarGrafico(`${base}_soc_energia`, {
    titulo: `Missão: SoC e energia acumulada — ${rotulo}`, x: { rotulo: 't [s]' }, y: { rotulo: 'SoC [%] / energia [kWh]' },
    series: [{ nome: 'SoC [%]', x, y: d('soc', 100) }, { nome: 'energia [kWh]', x, y: d('energia_kWh') }],
    referencias: [{ y: 30.3, rotulo: 'previsto 30,3 kWh' }, { y: 100 * projeto.bateria.soc_minimo, rotulo: 'SoC mínimo' }],
  }, projeto));
  return g;
}

/**
 * Executa e grava. op = { versoes: [projeto], ventos: [...], graficos: bool, gravar: bool }
 * Retorna { jsons: [{versao, json, caminho}], bugs: [...], runs: [...] }
 */
export function executarA13(op = {}) {
  const lista = op.versoes ?? versoes();
  const ventos = op.ventos ?? VENTOS;
  const saida = { jsons: [], bugs: [], runs: [] };
  for (const projeto of lista) {
    const v = projeto.versao || 'original';
    const testes = [];
    ventos.forEach((vento, iv) => {
      const exec = (noAr, descidaAsa = false) => {
        const { sim, medido, bug } = rodarMissao(projeto, vento, { noAr, descidaAsa });
        const { esperado, aprovado } = avaliar(projeto, medido);
        saida.bugs.push(...bug.map((b) => `${v}/${vento.nome}/${noAr ? 'ar' : 'chao'}: ${b}`));
        saida.runs.push({ versao: v, vento: vento.nome, noAr, descidaAsa, medido, bug, sim: op.manterSim ? sim : undefined });
        const id = `6.${iv + 1}${descidaAsa ? 'c' : noAr ? 'b' : 'a'}`;
        const base = `a13_t6_${['calmo', 'v5', 'v10'][iv] ?? iv}_${noAr ? 'ar' : 'chao'}${descidaAsa ? '_descida_asa' : ''}`;
        const decolou = !medido.abortado;
        const grafs = op.graficos !== false && decolou ? graficos(sim, projeto, base, `${v}, ${vento.nome}${noAr ? ', início no ar' : ''}${descidaAsa ? ', descida com asa' : ''}`) : [];
        let obs = [];
        if (v === 'diag_bateria_folgada') obs.push('DIAGNÓSTICO: cópia do original com bateria.C_max = 12 (só separa o limite de corrente de outros problemas).');
        if (!decolou) obs.push('Não decolou: o piloto aborta no solo porque a potência de pairar estimada excede a potência disponível da bateria.');
        if (noAr) obs.push('Missão começando no ar (estadoInicial { pairando: 15 }, braços abertos), porque a versão não decola do chão; sem desdobrar/decolar.');
        if (descidaAsa) obs.push(`VARIANTE descida com asa: cruzeiro de ${(30000 - DIST_DESCIDA_M) / 1000} km a 300 m + ${DIST_DESCIDA_M / 1000} km com altitude alvo ${ALT_DESCIDA_M} m antes da transição de volta (evita descer 300 m pairando); não é a missão pedida ao pé da letra.`);
        if (medido.voltou_ao_chao_t_s !== null) obs.push(`Sem potência para pairar: caiu de volta ao chão em t = ${medido.voltou_ao_chao_t_s} s (v impacto máx ${medido.v_impacto_max_m_s} m/s); ${medido.execucao_encerrada ?? ''}`);
        if (medido.pouso_final === 'corrido') obs.push('Pouso final CORRIDO (pouso_emergencia com a asa): o piloto julgou o pairar inviável ao fim do cruzeiro; a fase "dobrar" não roda.');
        if (medido.limite_bateria.bateu) obs.push(`Bateu no limite da bateria pela 1ª vez em t = ${medido.limite_bateria.primeiro_t_s} s (fase ${medido.limite_bateria.fase_primeiro}), total ${medido.limite_bateria.tempo_total_s} s.`);
        if (medido.bateria_esgotada_t_s !== null) obs.push(`Bateria esgotada (abaixo do mínimo) em t = ${medido.bateria_esgotada_t_s} s.`);
        testes.push({
          id, nome: `Missão completa${noAr ? ' (início no ar)' : ''} — ${vento.nome}`,
          pedido: 'Teste 6: desdobrar, decolar (15 m), subir a 300 m, transição, cruzeiro 30 km a 55,6 m/s, transição de volta, pouso vertical no destino, dobrar; energia × 30,3 kWh.',
          condicoes: {
            vento_m_s: vento.medio_m_s, W20_m_s: vento.W20_m_s, semente: SEMENTE, inicio: noAr ? 'no ar a 15 m' : 'no chão',
            fases: fasesMissao(projeto, noAr, descidaAsa), soc_inicial: medido.soc_inicial, C_max: projeto.bateria.C_max,
          },
          medido, esperado, aprovado, criterio: CRITERIO, graficos: grafs, observacoes: obs.join(' '),
        });
        return medido;
      };
      const m0 = exec(false);
      let m1 = m0, noAr = false;
      if (m0.abortado) { m1 = exec(true); noAr = true; }
      // variante com descida pela asa, se a missão pedida decolou mas não terminou com pouso vertical
      if (op.variante !== false && !m1.abortado && m1.voltou_ao_chao_t_s === null && m1.pouso_final !== 'vertical') exec(noAr, true);
    });
    const json = {
      agente: 13, semente: SEMENTE, versao_projeto: v, data: new Date().toISOString(),
      testes,
    };
    const caminho = op.gravar === false ? null : salvarResultados('a13_missao', json, projeto);
    saida.jsons.push({ versao: v, json, caminho });
  }
  return saida;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const t0 = Date.now();
  const r = executarA13();
  for (const { versao, json, caminho } of r.jsons) {
    console.log(`\n== ${versao} → ${caminho}`);
    console.table(json.testes.map((t) => ({
      id: t.id, vento: t.condicoes.W20_m_s, inicio: t.condicoes.inicio, aprov: t.aprovado, fim: t.medido.fase_final,
      t_s: t.medido.tempo_total_s, chao: t.medido.voltou_ao_chao_t_s, E_kWh: t.medido.energia_total_kWh, reserva: t.medido.reserva_kWh, res_pct: t.medido.reserva_pct_util,
      soc: t.medido.soc_final, E_pair: t.medido.energia_fases_pairar_kWh, E_cruz: t.medido.energia_cruzeiro_kWh,
      t_pair_ef: t.medido.tempo_pairar_efetivo_s, dist: t.medido.distancia_horizontal_final_m, Tmax: t.medido.T_bateria_max_C,
      Cmax: t.medido.C_max, lim_t: t.medido.limite_bateria.primeiro_t_s, lim_fase: t.medido.limite_bateria.fase_primeiro,
      lim_tot: t.medido.limite_bateria.tempo_total_s, pouso: t.medido.pouso_final, vtoque: t.medido.v_toque_m_s, dano: t.medido.dano,
    })));
  }
  if (r.bugs.length) console.log('BUGS:', r.bugs);
  console.log(`tempo de execução: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
