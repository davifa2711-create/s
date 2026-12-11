// Agente 20 — testes 11 (cargas e posição do CG) e 12 (altitude e dia quente).
//
// Teste 11: para cada caso de carga (leve = 1 ocupante; peso máximo; CG deslocado ±0,15 m e ±0,30 m nos itens dos
//   grupos 'ocupantes' e 'margem') roda a missão completa com o PilotoAutomatico:
//   desdobrar → decolar (CG a 10 m) → pairar 30 s → subir a 60 m → transição → cruzeiro 3 km → volta a pairar → pousar.
//   Mede: pairar (potência total e por motor, empuxo dianteiro − traseiro, motor mais carregado, saturação), transição,
//   cruzeiro (profundor de equilíbrio, α, margem de estol, oscilações de arfagem), pouso. Também imprime o CG (cg_O_m) e
//   a margem estática estimada com Aerodinamica (dCm/dα com o CG do caso, profundor de equilíbrio no cruzeiro).
//   Se a decolagem é abortada pelo piloto (projeto original: bateria insuficiente), roda variantes "partindo do ar"
//   (pairar 30 s a 10 m com a bateria real; cruzeiro de 3 km iniciado a 60 m) para ainda medir o que é medível.
//   "Necessidade": pairar com bateria ilimitada (C_max = 1000, diagnóstico) para medir a potência pedida por motor
//   mesmo quando a bateria real não a entrega.
// Teste 12: pairar com o CG a 10 m do chão em altitude_base_m = 0, 1000, 2000 m, dia padrão (ISA) e quente (ISA+20 °C):
//   potência, margem até 110 kW de eixo por motor, margem até o limite da bateria, se consegue pairar. Varredura de
//   altitude (bateria ilimitada, vento calmo) para a curva potência × altitude e a altitude-densidade máxima de pairar
//   (limite dos motores e limite da bateria).
//
// Uso: node testes/a20_cargas_altitude.mjs          (três versões: original, diag_bateria_folgada, corrigido)
//      PROJETO=original|diag_bateria_folgada|corrigido|caminho.json node testes/a20_cargas_altitude.mjs
//      A20_TESTES=11 ou 12 (só um teste); A20_VENTOS=0,1,2 (índices de VENTOS)
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RAIZ, carregarProjeto, criarSimulacao, salvarResultados, salvarGrafico, VENTOS,
} from '../src/sim/cenarios.js';
import { calcularMassaInercia } from '../src/fisica/inercia.js';
import { Aerodinamica } from '../src/aero/aerodinamica.js';
import { isa } from '../src/atmosfera/isa.js';
import { Bateria } from '../src/bateria/bateria.js';

const GRAU = 180 / Math.PI;
const clone = (o) => JSON.parse(JSON.stringify(o));
const r1 = (x) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : x);
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : x);
const r3 = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : x);
const kW = (w) => r1(w / 1000);
const media = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN);
const desvio = (a) => { const m = media(a); return Math.sqrt(media(a.map((v) => (v - m) ** 2))); };
const pp = (a) => (a.length ? Math.max(...a) - Math.min(...a) : NaN);

// ------------------------------------------------------------------------------------------ critérios
export const CRITERIOS = {
  perda_alt_pairar_max_m: 1.0,         // pairar: CG não pode cair mais de 1 m abaixo do alvo
  fracao_saturado_max: 0.02,           // pairar: cada motor saturado (110 kW eixo ou teto da bateria) < 2 % do tempo
  fracao_bateria_limitada_max: 0.02,   // pairar: bateria no limite < 2 % do tempo
  profundor_frac_max: 0.8,             // cruzeiro: |profundor de equilíbrio| ≤ 80 % da deflexão máxima
  margem_estol_min: 0.2,               // cruzeiro: CL/CLmax ≤ 0,8
  margem_estatica_min: 0.05,           // margem estática ≥ 5 % da corda
  theta_pp_max_graus: 2.0,             // cruzeiro: oscilação de arfagem pico-a-pico no último terço ≤ 2°
  crescimento_osc_max: 1.5,            // cruzeiro: pp(último terço)/pp(primeiro terço) ≤ 1,5 (não diverge)
  v_toque_max_m_s: 1.5,                // pouso: velocidade vertical de toque
  margem_motor_min: 0.10,              // teste 12: P_eixo do motor mais carregado ≤ 90 % de 110 kW
  margem_bateria_min: 0.0,             // teste 12: P pedida ≤ P disponível da bateria
};

// ------------------------------------------------------------------------------------------ versões do projeto
export function versoes(sel = process.env.PROJETO) {
  const orig = () => carregarProjeto(join(RAIZ, 'projeto.json'));
  const diag = () => { const p = orig(); p.bateria.C_max = 12; p.versao = 'diag_bateria_folgada'; return p; };
  const corr = () => (existsSync(join(RAIZ, 'projeto_corrigido.json')) ? carregarProjeto(join(RAIZ, 'projeto_corrigido.json')) : null);
  if (sel === 'original') return [{ nome: 'original', projeto: orig() }];
  if (sel === 'diag_bateria_folgada' || sel === 'diag') return [{ nome: 'diag_bateria_folgada', projeto: diag() }];
  if (sel === 'corrigido') { const p = corr(); return p ? [{ nome: 'corrigido', projeto: p }] : []; }
  if (sel) { const p = carregarProjeto(sel); return [{ nome: p.versao || 'original', projeto: p }]; }
  const lista = [{ nome: 'original', projeto: orig() }, { nome: 'diag_bateria_folgada', projeto: diag() }];
  const c = corr();
  if (c) lista.push({ nome: 'corrigido', projeto: c });
  return lista;
}

/** Projeto de "necessidade": bateria praticamente ilimitada (só para medir a potência pedida). */
function projetoIlimitado(projeto) {
  const p = clone(projeto);
  p.bateria.C_max = 1000;
  p.bateria.R_pack_25C_ohm = projeto.bateria.R_pack_25C_ohm / 50;
  return p;
}

// ------------------------------------------------------------------------------------------ casos de carga
export const CASOS_CARGA = [
  { id: 'leve', nome: 'leve (1 ocupante, sem bagagem)', carga: { remover: ['ocupante_dir', 'margem_bagagem'] } },
  { id: 'max', nome: 'peso máximo, CG nominal', carga: {} },
  { id: 'cg_frente_015', nome: 'peso máximo, ocupantes/bagagem +0,15 m (CG à frente)', carga: { deslocamentoCG_m: 0.15 } },
  { id: 'cg_tras_015', nome: 'peso máximo, ocupantes/bagagem −0,15 m (CG atrás)', carga: { deslocamentoCG_m: -0.15 } },
  { id: 'cg_frente_030', nome: 'peso máximo, ocupantes/bagagem +0,30 m (extremo à frente)', carga: { deslocamentoCG_m: 0.30 } },
  { id: 'cg_tras_030', nome: 'peso máximo, ocupantes/bagagem −0,30 m (extremo atrás)', carga: { deslocamentoCG_m: -0.30 } },
];

// ------------------------------------------------------------------------------------------ margem estática
/**
 * Equilíbrio de cruzeiro só com a aerodinâmica (fluxo uniforme, sem esteira, fora do efeito solo): α tal que L = W e
 * profundor tal que Mz = 0 em torno do CG do caso. Margem estática = −dCm/dCL (diferença central em α ± 0,01 rad).
 * Cm = Mz/(q·S·c), CL = L/(q·S). Ponto neutro (em O) = x_CG − ME·c (ME > 0 com o CG à frente do ponto neutro).
 */
export function margemEstatica(projeto, mi, V, rho = projeto.constantes.rho0) {
  const W = mi.massa_kg * projeto.constantes.g; // N
  const aero = new Aerodinamica(projeto, mi.cg_O_m);
  const calc = (a, prof) => {
    const w = [-V * Math.cos(a), V * Math.sin(a), 0]; // ar sobre o carro, corpo [m/s]
    return aero.calcular({ w_ar: () => w, u_ar_cg: [V * Math.cos(a), -V * Math.sin(a), 0], rho, h_solo_m: Infinity, abertura_asa: 1, profundor_rad: prof });
  };
  const alfaPara = (prof) => { let lo = -0.2, hi = 0.3; for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (calc(m, prof).L_N > W) hi = m; else lo = m; } return (lo + hi) / 2; };
  let prof = 0, a = 0;
  for (let k = 0; k < 20; k++) {
    a = alfaPara(prof);
    const m0 = calc(a, prof).M[2], m1 = calc(a, prof + 1e-3).M[2];
    prof -= m0 / ((m1 - m0) / 1e-3);
  }
  const q = 0.5 * rho * V * V, S = projeto.asa.area_m2, c = projeto.asa.corda_media_m; // Pa, m², m
  const da = 0.01, rp = calc(a + da, prof), rm = calc(a - da, prof), r0 = calc(a, prof);
  const dCm_da = (rp.M[2] - rm.M[2]) / (q * S * c) / (2 * da); // 1/rad
  const dCL_da = (rp.L_N - rm.L_N) / (q * S) / (2 * da); // 1/rad
  const ME = -dCm_da / dCL_da;
  return {
    V_m_s: r2(V), alfa_equilibrio_graus: r2(a * GRAU), profundor_equilibrio_graus: r2(prof * GRAU),
    dCm_dalfa_por_rad: r3(dCm_da), dCL_dalfa_por_rad: r3(dCL_da), margem_estatica: r3(ME),
    ponto_neutro_x_O_m: r3(mi.cg_O_m[0] - ME * c), CL_asa: r3(r0.CL_asa), margem_estol: r3(r0.margem_estol),
    nota: 'só aerodinâmica (asa+empenagem+corpo); a força normal dos rotores inclinados no cruzeiro não está incluída',
  };
}

// ------------------------------------------------------------------------------------------ coleta por fase
/** Acumulador de telemetria por fase, chamado a cada passo. Também audita bugs (NaN, explosão). */
function criarColetor() {
  const fases = {};
  const bugs = [];
  let nPasso = 0;
  const aoPasso = (t) => {
    nPasso++;
    const finitos = [...t.pos_m, ...t.vel_m_s, ...t.omega_rad_s, t.P_total_eletrica_W, ...t.q];
    if (!finitos.every(Number.isFinite)) { if (bugs.length < 5) bugs.push(`valor não finito em t=${t.t_s.toFixed(2)} s`); return false; }
    const wmax = Math.max(...t.omega_rad_s.map(Math.abs));
    if (wmax > 20 && bugs.length < 5) bugs.push(`|ω| = ${wmax.toFixed(1)} rad/s em t=${t.t_s.toFixed(2)} s (explosão)`);
    const v = Math.hypot(...t.vel_m_s);
    if (v > 200 && bugs.length < 5) bugs.push(`|v| = ${v.toFixed(0)} m/s em t=${t.t_s.toFixed(2)} s (explosão)`);
    const f = (fases[t.fase] ||= {
      n: 0, t0: t.t_s, t1: t.t_s, P: [], Pel: [[], [], [], []], Peixo_max: [0, 0, 0, 0], Peixo: [[], [], [], []], T: [[], [], [], []],
      sat: [0, 0, 0, 0], lim: 0, alt: [], theta: [], q_rad_s: [], alfa: [], margem: [], prof: [], V: [], h_agl: [], phi: [],
      Pdisp: [], sub10: 0,
    });
    f.n++; f.t1 = t.t_s;
    for (let i = 0; i < 4; i++) {
      const r = t.rotores[i];
      f.Peixo_max[i] = Math.max(f.Peixo_max[i], r.P_eixo_W);
      if (r.saturado) f.sat[i]++;
    }
    if (t.bateria.limitada) f.lim++;
    // séries decimadas a 10 Hz (24 passos)
    if (nPasso % 24 === 0) {
      f.P.push(t.P_total_eletrica_W);
      for (let i = 0; i < 4; i++) { f.Pel[i].push(t.rotores[i].P_eletrica_W); f.Peixo[i].push(t.rotores[i].P_eixo_W); f.T[i].push(t.rotores[i].T_N); }
      f.alt.push(t.altitude_m); f.theta.push(t.euler.theta); f.phi.push(t.euler.phi); f.q_rad_s.push(t.omega_rad_s[2]);
      f.alfa.push(t.alfa_rad); f.margem.push(t.aero.margem_estol); f.prof.push(t.superficies?.profundor_rad ?? 0);
      f.V.push(t.V_ar_m_s); f.h_agl.push(t.h_agl_m); f.Pdisp.push(t.bateria.P_disponivel_max_W ?? NaN);
    }
  };
  return { fases, bugs, aoPasso };
}

function resumoPairar(f, projeto, alvo_m) {
  if (!f || f.P.length < 5) return null;
  const Pmax = projeto.rotores.Pmax_eixo_W;
  const Pm = f.Pel.map(media), Pe = f.Peixo.map(media), Tm = f.T.map(media);
  const iMax = Pe.indexOf(Math.max(...Pe));
  const Tf = Tm[0] + Tm[1], Tr = Tm[2] + Tm[3];
  return {
    duracao_s: r1(f.t1 - f.t0),
    P_total_media_kW: kW(media(f.P)), P_total_max_kW: kW(Math.max(...f.P)),
    P_eletrica_motor_media_kW: Pm.map(kW), P_eixo_motor_media_kW: Pe.map(kW), P_eixo_motor_max_kW: f.Peixo_max.map(kW),
    empuxo_motor_medio_N: Tm.map(Math.round),
    empuxo_dianteiro_N: Math.round(Tf), empuxo_traseiro_N: Math.round(Tr), diferenca_diant_menos_tras_N: Math.round(Tf - Tr),
    fracao_empuxo_dianteiro: r3(Tf / (Tf + Tr)),
    motor_mais_carregado: iMax + 1, P_eixo_mais_carregado_kW: kW(Pe[iMax]),
    margem_motor_mais_carregado_frac: r3(1 - f.Peixo_max[iMax] / Pmax),
    fracao_tempo_saturado: f.sat.map((s) => r3(s / f.n)), saturou: f.sat.some((s) => s / f.n > CRITERIOS.fracao_saturado_max),
    fracao_tempo_bateria_limitada: r3(f.lim / f.n),
    P_disponivel_bateria_min_kW: kW(Math.min(...f.Pdisp.filter(Number.isFinite))),
    altitude_media_m: r2(media(f.alt)), perda_altitude_max_m: r2(Math.max(0, alvo_m - Math.min(...f.alt))),
    phi_max_graus: r2(Math.max(...f.phi.map(Math.abs)) * GRAU), theta_medio_graus: r2(media(f.theta) * GRAU),
  };
}

function resumoTransicao(f) {
  if (!f || f.P.length < 3) return null;
  const alfaV = f.alfa.filter((_, i) => f.V[i] > 15);
  const margV = f.margem.filter((_, i) => f.V[i] > 15);
  return {
    duracao_s: r1(f.t1 - f.t0), alfa_max_graus: alfaV.length ? r2(Math.max(...alfaV) * GRAU) : null,
    margem_estol_min: margV.length ? r3(Math.min(...margV)) : null,
    theta_min_graus: r2(Math.min(...f.theta) * GRAU), theta_max_graus: r2(Math.max(...f.theta) * GRAU),
    altitude_min_m: r1(Math.min(...f.alt)), altitude_max_m: r1(Math.max(...f.alt)),
    P_total_max_kW: kW(Math.max(...f.P)), P_eixo_motor_max_kW: f.Peixo_max.map(kW), fracao_tempo_saturado: f.sat.map((s) => r3(s / f.n)),
    fracao_tempo_bateria_limitada: r3(f.lim / f.n),
  };
}

/** Oscilação de arfagem no cruzeiro: pico-a-pico em terços, desvio-padrão, q RMS e período (cruzamentos da média). */
function resumoCruzeiro(f, projeto) {
  if (!f || f.P.length < 30) return null;
  // descarta os 5 s iniciais (entrada no cruzeiro)
  const k0 = Math.min(50, Math.floor(f.theta.length / 4));
  const th = f.theta.slice(k0), n = th.length, terco = Math.floor(n / 3);
  const m = media(th);
  let cruz = 0;
  for (let i = 1; i < n; i++) if ((th[i - 1] - m) * (th[i] - m) < 0) cruz++;
  const dur = n / 10; // s (10 Hz)
  const ppIni = pp(th.slice(0, terco)) * GRAU, ppFim = pp(th.slice(-terco)) * GRAU;
  const prof = f.prof.slice(k0), dmax = projeto.empenagem.horizontal.deflexao_max_rad;
  return {
    duracao_s: r1(f.t1 - f.t0), V_media_m_s: r1(media(f.V)),
    profundor_equilibrio_graus: r2(media(prof) * GRAU), profundor_frac_max: r3(Math.abs(media(prof)) / dmax),
    profundor_desvio_graus: r2(desvio(prof) * GRAU),
    alfa_medio_graus: r2(media(f.alfa.slice(k0)) * GRAU), alfa_max_graus: r2(Math.max(...f.alfa.slice(k0)) * GRAU),
    margem_estol_media: r3(media(f.margem.slice(k0))), margem_estol_min: r3(Math.min(...f.margem.slice(k0))),
    theta_medio_graus: r2(m * GRAU), theta_desvio_graus: r3(desvio(th) * GRAU),
    theta_pp_primeiro_terco_graus: r3(ppIni), theta_pp_ultimo_terco_graus: r3(ppFim),
    crescimento_oscilacao: r2(ppFim / Math.max(ppIni, 1e-3)),
    q_rms_graus_s: r3(Math.sqrt(media(f.q_rad_s.slice(k0).map((x) => x * x))) * GRAU),
    periodo_aparente_s: cruz > 2 ? r1((2 * dur) / cruz) : null,
    altitude_pp_m: r2(pp(f.alt.slice(k0))),
    P_total_media_kW: kW(media(f.P)), P_eixo_motor_max_kW: f.Peixo_max.map(kW),
    fracao_tempo_saturado: f.sat.map((s) => r3(s / f.n)),
  };
}

// ------------------------------------------------------------------------------------------ execuções
const fasesMissao11 = (V, altPairar, altCruzeiro) => [
  { tipo: 'desdobrar' }, { tipo: 'decolar', altitude_m: altPairar, vz_m_s: 2 }, { tipo: 'pairar', duracao_s: 30 },
  { tipo: 'subir', altitude_m: altCruzeiro, vz_m_s: 3 },
  { tipo: 'transicao_cruzeiro', V_m_s: V, altitude_m: altCruzeiro },
  { tipo: 'cruzeiro', V_m_s: V, altitude_m: altCruzeiro, distancia_m: 3000, rumo_rad: 0 },
  { tipo: 'transicao_pairar' }, { tipo: 'pousar', vz_m_s: 1 },
];

function resumoPouso(sim) {
  const ms = sim.piloto.metricas;
  const mp = [...ms].reverse().find((m) => m.tipo === 'pousar' || m.tipo === 'pouso_emergencia');
  return {
    tipo: mp?.tipo ?? null, v_toque_m_s: mp?.v_toque_m_s != null ? r2(mp.v_toque_m_s) : null,
    v_impacto_max_m_s: r2(sim.v_impacto_max_m_s), dano: sim.dano, missao_concluida: sim.piloto.faseAtual === 'concluido',
    fase_final: sim.piloto.faseAtual, h_agl_final_m: r2(sim.tele.h_agl_m),
  };
}

/** Pairar com bateria ilimitada (vento calmo) partindo do ar: potência pedida. */
export function necessidadePairar(projeto, { carga = {}, altitude_base_m = 0, T_ambiente_C, duracao_s = 16, semente } = {}) {
  const p = projetoIlimitado(projeto);
  const mi = calcularMassaInercia(p, carga);
  const alvo = altitude_base_m + 10; // CG 10 m acima do chão (chão em y = 0)
  const sim = criarSimulacao({
    projeto: p, carga, semente, altitude_base_m, T_ambiente_C, vento: VENTOS[0],
    estadoInicial: { pairando: 9 - mi.cg_O_m[1] }, fases: [{ tipo: 'pairar', duracao_s, altitude_m: alvo }],
  });
  const col = criarColetor();
  sim.rodar(duracao_s + 1, col.aoPasso);
  const f = col.fases.pairar;
  // só os últimos 8 s (regime)
  const k = Math.max(0, f.P.length - 80);
  const cortar = (a) => a.slice(k);
  const g = { ...f, P: cortar(f.P), Pel: f.Pel.map(cortar), Peixo: f.Peixo.map(cortar), T: f.T.map(cortar), alt: cortar(f.alt), theta: cortar(f.theta), phi: cortar(f.phi), Pdisp: cortar(f.Pdisp) };
  g.Peixo_max = g.Peixo.map((a) => Math.max(...a));
  const r = resumoPairar(g, projeto, alvo);
  return { ...r, rho: r3(sim.tele.rho), T_ar_C: r1(sim.tele.T_ar_K - 273.15), massa_kg: r1(mi.massa_kg), bugs: col.bugs };
}

/** P disponível da bateria REAL no início (SoC inicial, T inicial). */
function potenciaBateria(projeto, T_ambiente_C) {
  const b = new Bateria(projeto, { soc_inicial: projeto.bateria.soc_inicial, T_inicial_C: projeto.bateria.T_inicial_C, T_ambiente_C });
  return b.limites().P_desc; // W
}

export function rodarCaso11(projeto, caso, vento, semente) {
  const V = projeto.missao_referencia.V_cruzeiro_m_s;
  const mi = calcularMassaInercia(projeto, caso.carga);
  const altP = 10, altC = 60;
  const col = criarColetor();
  const sim = criarSimulacao({ projeto, carga: caso.carga, semente, vento, fases: fasesMissao11(V, altP, altC) });
  // para se uma fase (exceto o cruzeiro) passar de 200 s: piloto preso (ex.: subida sem potência, carro de volta ao chão)
  let travado = null, faseT = null, t0F = 0;
  sim.rodar(700, (t) => {
    if (col.aoPasso(t) === false) return false;
    if (t.fase !== faseT) { faseT = t.fase; t0F = t.t_s; }
    if (t.fase !== 'cruzeiro' && t.t_s - t0F > 200) { travado = `${t.fase} por > 200 s (h_agl ${t.h_agl_m.toFixed(1)} m)`; return false; }
    return true;
  });
  const abortou = sim.piloto.faseAtual === 'abortado';
  const out = {
    massa_kg: r1(mi.massa_kg), cg_O_m: mi.cg_O_m.map(r3),
    eventos: sim.piloto.eventos.filter((e) => !/^(Início|Fim) da fase/.test(e.texto)).map((e) => `${e.t_s.toFixed(1)} s: ${e.texto}`),
    decolou: !abortou, pairar: resumoPairar(col.fases.pairar, projeto, altP),
    transicao_cruzeiro: resumoTransicao(col.fases.transicao_cruzeiro), cruzeiro: resumoCruzeiro(col.fases.cruzeiro, projeto),
    transicao_pairar: resumoTransicao(col.fases.transicao_pairar), pouso: abortou ? null : resumoPouso(sim),
    energia_total_kWh: r3(sim.tele.bateria.energia_usada_kWh), piloto_travado: travado,
  };
  const bugs = [...col.bugs];
  let simRegistro = sim;
  if (!col.fases.pairar) {
    // Variante A: pairar 30 s partindo do ar (CG a 10 m) com a bateria real, depois pousar.
    const cA = criarColetor();
    const sA = criarSimulacao({ projeto, carga: caso.carga, semente, vento, estadoInicial: { pairando: 9 - mi.cg_O_m[1] },
      fases: [{ tipo: 'pairar', duracao_s: 30, altitude_m: altP }, { tipo: 'pousar', vz_m_s: 1 }] });
    sA.rodar(120, cA.aoPasso);
    out.variante_pairar_do_ar = { pairar: resumoPairar(cA.fases.pairar, projeto, altP), pouso: resumoPouso(sA) };
    bugs.push(...cA.bugs);
    simRegistro = sA;
  }
  if (!col.fases.cruzeiro) {
    // Variante B: cruzeiro de 3 km iniciado no ar a 60 m, asa aberta e rotores a 90°.
    const cB = criarColetor();
    const sB = criarSimulacao({ projeto, carga: caso.carga, semente, vento,
      estadoInicial: { pairando: altC - 1 - mi.cg_O_m[1], V_m_s: V, asa: 1, delta_rad: Math.PI / 2 },
      fases: fasesMissao11(V, altP, altC).slice(5) });
    sB.rodar(500, cB.aoPasso);
    out.variante_cruzeiro_do_ar = {
      eventos: sB.piloto.eventos.filter((e) => !/^(Início|Fim) da fase/.test(e.texto)).map((e) => `${e.t_s.toFixed(1)} s: ${e.texto}`),
      cruzeiro: resumoCruzeiro(cB.fases.cruzeiro, projeto), transicao_pairar: resumoTransicao(cB.fases.transicao_pairar),
      pouso: resumoPouso(sB),
    };
    bugs.push(...cB.bugs);
  }
  return { out, bugs, sim: simRegistro };
}

function avaliar11(o, me) {
  const C = CRITERIOS;
  const pa = o.pairar ?? o.variante_pairar_do_ar?.pairar;
  const cr = o.cruzeiro ?? o.variante_cruzeiro_do_ar?.cruzeiro;
  const po = o.pouso ?? o.variante_cruzeiro_do_ar?.pouso;
  const falhas = [];
  if (!o.decolou) falhas.push('decolagem vertical abortada (bateria)');
  if (o.piloto_travado) falhas.push(`piloto preso na fase ${o.piloto_travado}`);
  if (!pa) falhas.push('sem pairar');
  else {
    if (pa.perda_altitude_max_m > C.perda_alt_pairar_max_m) falhas.push(`perdeu ${pa.perda_altitude_max_m} m pairando`);
    if (pa.saturou) falhas.push(`motor saturado pairando (${pa.fracao_tempo_saturado.join('/')})`);
    if (pa.fracao_tempo_bateria_limitada > C.fracao_bateria_limitada_max) falhas.push('bateria no limite pairando');
  }
  if (!cr) falhas.push('sem cruzeiro');
  else {
    if (cr.profundor_frac_max > C.profundor_frac_max) falhas.push(`profundor de equilíbrio ${cr.profundor_equilibrio_graus}° (> 80 % do máx.)`);
    if (cr.margem_estol_min < C.margem_estol_min) falhas.push(`margem de estol ${cr.margem_estol_min}`);
    if (cr.theta_pp_ultimo_terco_graus > C.theta_pp_max_graus) falhas.push(`oscilação de arfagem ${cr.theta_pp_ultimo_terco_graus}° pp`);
    if (cr.crescimento_oscilacao > C.crescimento_osc_max) falhas.push(`oscilação crescente ×${cr.crescimento_oscilacao}`);
  }
  if (me.margem_estatica < C.margem_estatica_min) falhas.push(`margem estática ${(me.margem_estatica * 100).toFixed(1)} % c`);
  if (!po || !po.missao_concluida) falhas.push('missão não concluída');
  else {
    if (po.dano) falhas.push('dano no pouso');
    if (po.tipo !== 'pousar') falhas.push(`pouso ${po.tipo}`);
    if ((po.v_toque_m_s ?? 0) > C.v_toque_max_m_s) falhas.push(`toque a ${po.v_toque_m_s} m/s`);
  }
  return falhas;
}

export function executarTeste11(projeto, { ventos = VENTOS, casos = CASOS_CARGA, semente = projeto.simulacao.semente_padrao, graficos = true, log = console.log } = {}) {
  const testes = [], bugs = [], resumoCG = [];
  const V = projeto.missao_referencia.V_cruzeiro_m_s;
  for (const caso of casos) {
    const mi = calcularMassaInercia(projeto, caso.carga);
    const me = margemEstatica(projeto, mi, V);
    const nec = necessidadePairar(projeto, { carga: caso.carga, semente });
    bugs.push(...nec.bugs.map((b) => `${caso.id} necessidade: ${b}`));
    const xr = projeto.rotores.posicoes_m[2][0], xf = projeto.rotores.posicoes_m[0][0];
    const fracDiantGeom = (mi.cg_O_m[0] - xr) / (xf - xr);
    log(`[${projeto.versao}] caso ${caso.id}: massa ${mi.massa_kg.toFixed(1)} kg, cg_O_m = [${mi.cg_O_m.map((v) => v.toFixed(3)).join(', ')}] m, `
      + `margem estática ${(me.margem_estatica * 100).toFixed(1)} % c (dCm/dα ${me.dCm_dalfa_por_rad}/rad, ponto neutro x = ${me.ponto_neutro_x_O_m} m), `
      + `profundor de equilíbrio (aero) ${me.profundor_equilibrio_graus}°`);
    resumoCG.push({ caso: caso.id, cg_x_m: mi.cg_O_m[0], massa_kg: mi.massa_kg, nec, me });
    let graf = [];
    for (const [iv, vento] of ventos.entries()) {
      const t0 = Date.now();
      const { out, bugs: b, sim } = rodarCaso11(projeto, caso, vento, semente);
      bugs.push(...b.map((x) => `${caso.id}/${vento.nome}: ${x}`));
      const falhas = avaliar11(out, me);
      const pa = out.pairar ?? out.variante_pairar_do_ar?.pairar, cr = out.cruzeiro ?? out.variante_cruzeiro_do_ar?.cruzeiro;
      log(`   ${vento.nome}: decolou ${out.decolou}; pairar ${pa ? `${pa.P_total_media_kW} kW, motor ${pa.motor_mais_carregado} ${pa.P_eixo_mais_carregado_kW} kW eixo, ΔT diant−tras ${pa.diferenca_diant_menos_tras_N} N, saturou ${pa.saturou}, perda ${pa.perda_altitude_max_m} m` : '—'}; `
        + `cruzeiro ${cr ? `prof ${cr.profundor_equilibrio_graus}°, α ${cr.alfa_medio_graus}°, margem estol ${cr.margem_estol_min}, θ pp ${cr.theta_pp_ultimo_terco_graus}°` : '—'}; `
        + `${falhas.length ? 'REPROVADO: ' + falhas.join('; ') : 'APROVADO'} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
      if (graficos && iv === 0) {
        const reg = sim.registro;
        graf = [salvarGrafico(`a20_t11_${caso.id}_potencia_motores`, {
          titulo: `T11 ${caso.nome} — potência elétrica por motor (${projeto.versao}, vento calmo${out.decolou ? '' : ', pairar partindo do ar'})`,
          x: { rotulo: 't (s)' }, y: { rotulo: 'P elétrica (kW)' },
          series: [1, 2, 3, 4].map((k) => ({ nome: `motor ${k}${k <= 2 ? ' (diant.)' : ' (tras.)'}`, x: reg.t, y: reg[`P${k}_kW`] })),
          referencias: [{ y: projeto.rotores.Pmax_eixo_W / 1000 / projeto.rotores.eta_motor_inversor_pico, rotulo: '110 kW eixo ≈ elétrico a η 0,90' }],
        }, projeto)];
      }
      testes.push({
        id: `11.${caso.id}.${iv}`, nome: `Cargas: ${caso.nome}`,
        pedido: 'Pairar a 10 m por 30 s, transição, 3 km de cruzeiro, volta a pairar e pouso; medir potência e empuxo por motor, profundor, α, margem de estol, oscilação de arfagem, CG e margem estática.',
        condicoes: { vento: vento.nome, vento_medio_m_s: vento.medio_m_s, W20_m_s: vento.W20_m_s, carga: caso.carga, altitude_pairar_CG_m: 10, altitude_cruzeiro_CG_m: 60, V_cruzeiro_m_s: r2(V), semente },
        medido: {
          ...out, margem_estatica_aero: me,
          necessidade_pairar_bateria_ilimitada: { P_total_kW: nec.P_total_media_kW, P_eixo_motor_kW: nec.P_eixo_motor_media_kW, fracao_empuxo_dianteiro: nec.fracao_empuxo_dianteiro, saturou: nec.saturou },
          fracao_empuxo_dianteiro_geometrica: r3(fracDiantGeom),
        },
        esperado: {
          pairar: `perda ≤ ${CRITERIOS.perda_alt_pairar_max_m} m, nenhum motor saturado > ${CRITERIOS.fracao_saturado_max * 100} % do tempo, bateria sem limitar`,
          cruzeiro: `|profundor| ≤ ${CRITERIOS.profundor_frac_max * 100} % do máx., margem de estol ≥ ${CRITERIOS.margem_estol_min}, θ pp ≤ ${CRITERIOS.theta_pp_max_graus}° sem crescer`,
          margem_estatica_min: CRITERIOS.margem_estatica_min, pouso: `normal, sem dano, v_toque ≤ ${CRITERIOS.v_toque_max_m_s} m/s`,
        },
        aprovado: falhas.length === 0,
        criterio: 'Todos os itens de "esperado" atendidos na missão completa (decolando do solo).',
        graficos: graf,
        observacoes: (falhas.length ? 'Falhas: ' + falhas.join('; ') + '. ' : '')
          + (out.decolou ? '' : 'Piloto abortou a decolagem. ')
          + (out.variante_pairar_do_ar || out.variante_cruzeiro_do_ar ? `Medido em variante partindo do ar (bateria real): ${[out.variante_pairar_do_ar && 'pairar', out.variante_cruzeiro_do_ar && 'cruzeiro/pouso'].filter(Boolean).join(', ')}. ` : '')
          + 'Margem estática pela aerodinâmica (sem rotores).',
        semente,
      });
    }
  }
  // gráfico resumo: P de eixo pedida (bateria ilimitada) dos motores dianteiros e traseiros × x do CG
  const ord = [...resumoCG].sort((a, b) => a.cg_x_m - b.cg_x_m);
  const casosMax = ord.filter((r) => r.caso !== 'leve');
  const gResumo = graficos ? salvarGrafico('a20_t11_motores_x_cg', {
    titulo: `T11 — P de eixo pedida em pairar por motor × posição do CG (peso máximo, ${projeto.versao}, bateria ilimitada)`,
    x: { rotulo: 'x do CG em relação a O (cm)' }, y: { rotulo: 'P de eixo (kW)' },
    series: [1, 2, 3, 4].map((k) => ({ nome: `motor ${k}`, x: casosMax.map((r) => r.cg_x_m * 100), y: casosMax.map((r) => r.nec.P_eixo_motor_media_kW[k - 1]) })),
    referencias: [{ y: projeto.rotores.Pmax_eixo_W / 1000, rotulo: '110 kW (limite do motor)' }],
  }, projeto) : null;
  testes.push({
    id: '11.resumo_cg', nome: 'Cargas: CG, margem estática e potência por motor (bateria ilimitada)',
    pedido: 'CG (cg_O_m) e margem estática de cada caso; motor mais carregado em pairar.',
    condicoes: { vento: 'calmo', bateria: 'ilimitada (diagnóstico de necessidade)', semente },
    medido: Object.fromEntries(resumoCG.map((r) => [r.caso, {
      massa_kg: r1(r.massa_kg), cg_O_m: calcularMassaInercia(projeto, CASOS_CARGA.find((c) => c.id === r.caso).carga).cg_O_m.map(r3),
      margem_estatica: r.me.margem_estatica, ponto_neutro_x_O_m: r.me.ponto_neutro_x_O_m, profundor_equilibrio_aero_graus: r.me.profundor_equilibrio_graus,
      P_total_pairar_kW: r.nec.P_total_media_kW, P_eixo_motor_kW: r.nec.P_eixo_motor_media_kW, motor_mais_carregado: r.nec.motor_mais_carregado,
      margem_motor_mais_carregado_frac: r.nec.margem_motor_mais_carregado_frac, saturou: r.nec.saturou,
    }])),
    esperado: { margem_estatica_min: CRITERIOS.margem_estatica_min, motor_mais_carregado_P_eixo_max_kW: projeto.rotores.Pmax_eixo_W / 1000 },
    aprovado: resumoCG.every((r) => r.me.margem_estatica >= CRITERIOS.margem_estatica_min && !r.nec.saturou),
    criterio: 'Margem estática ≥ 5 % c e nenhum motor saturado em pairar (potência pedida) em todos os casos.',
    graficos: gResumo ? [gResumo] : [], observacoes: 'Potência medida com a bateria ilimitada (C_max = 1000): mostra a necessidade mesmo quando a bateria real não a entrega.',
    semente,
  });
  return { testes, bugs };
}

// ------------------------------------------------------------------------------------------ teste 12
/** Altitude ISA (dia padrão) com a densidade ρ: altitude-densidade [m]. */
export function altitudeDensidade(rho) {
  let lo = -5000, hi = 15000;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (isa(m).rho > rho) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

export function rodarCaso12(projeto, { altitude_base_m, dT_K, vento, semente }) {
  const T_amb = isa(altitude_base_m).T_K - 273.15 + dT_K;
  const mi = calcularMassaInercia(projeto);
  const alvo = altitude_base_m + 10;
  const col = criarColetor();
  const sim = criarSimulacao({ projeto, semente, vento, altitude_base_m, T_ambiente_C: T_amb,
    fases: [{ tipo: 'desdobrar' }, { tipo: 'decolar', altitude_m: alvo, vz_m_s: 2 }, { tipo: 'pairar', duracao_s: 30 }, { tipo: 'pousar', vz_m_s: 1 }] });
  sim.rodar(200, col.aoPasso);
  const abortou = sim.piloto.faseAtual === 'abortado';
  const out = {
    T_ambiente_C: r1(T_amb), rho: r3(isa(alvo, dT_K).rho), altitude_densidade_m: Math.round(altitudeDensidade(isa(alvo, dT_K).rho)),
    decolou: !abortou, atingiu_altitude: !!col.fases.pairar, eventos: sim.piloto.eventos.filter((e) => !/^(Início|Fim) da fase/.test(e.texto)).map((e) => `${e.t_s.toFixed(1)} s: ${e.texto}`),
    pairar: resumoPairar(col.fases.pairar, projeto, alvo), pouso: abortou ? null : resumoPouso(sim),
  };
  const bugs = [...col.bugs];
  if (abortou) {
    const cA = criarColetor();
    const sA = criarSimulacao({ projeto, semente, vento, altitude_base_m, T_ambiente_C: T_amb, estadoInicial: { pairando: 9 - mi.cg_O_m[1] },
      fases: [{ tipo: 'pairar', duracao_s: 30, altitude_m: alvo }, { tipo: 'pousar', vz_m_s: 1 }] });
    sA.rodar(120, cA.aoPasso);
    out.variante_pairar_do_ar = { pairar: resumoPairar(cA.fases.pairar, projeto, alvo), pouso: resumoPouso(sA) };
    bugs.push(...cA.bugs);
  }
  return { out, bugs };
}

/** Ajuste P = a·ρ^(−1/2) + b por mínimos quadrados e solução de P(ρ*) = P_lim. */
function ajusteRho(pontos, campo, P_lim) {
  const xs = pontos.map((p) => p.rho ** -0.5), ys = pontos.map((p) => p[campo]);
  const n = xs.length, mx = media(xs), my = media(ys);
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  const a = sxy / sxx, b = my - a * mx;
  const x = (P_lim - b) / a; // ρ^(−1/2)
  const rho = x > 0 ? x ** -2 : NaN;
  return { a, b, rho_limite: rho, altitude_densidade_m: Number.isFinite(rho) ? altitudeDensidade(rho) : NaN };
}

export function executarTeste12(projeto, { ventos = VENTOS, semente = projeto.simulacao.semente_padrao, graficos = true, varredura = true, log = console.log, altitudes = [0, 1000, 2000], dias = [['padrão', 0], ['quente (ISA+20 °C)', 20]] } = {}) {
  const testes = [], bugs = [];
  const Pmax = projeto.rotores.Pmax_eixo_W;
  for (const h of altitudes) {
    for (const [dia, dT] of dias) {
      const T_amb = isa(h).T_K - 273.15 + dT;
      const nec = necessidadePairar(projeto, { altitude_base_m: h, T_ambiente_C: T_amb, semente });
      bugs.push(...nec.bugs.map((b) => `12 ${h} m ${dia} necessidade: ${b}`));
      const Pbat = potenciaBateria(projeto, T_amb);
      for (const [iv, vento] of ventos.entries()) {
        const { out, bugs: b } = rodarCaso12(projeto, { altitude_base_m: h, dT_K: dT, vento, semente });
        bugs.push(...b.map((x) => `12 ${h} m ${dia} ${vento.nome}: ${x}`));
        const pa = out.pairar ?? out.variante_pairar_do_ar?.pairar;
        const margemMotor = 1 - Math.max(...nec.P_eixo_motor_max_kW) * 1000 / Pmax; // fração de 110 kW
        const margemBat = 1 - nec.P_total_max_kW * 1000 / Pbat;
        const consegue = !!pa && pa.perda_altitude_max_m <= CRITERIOS.perda_alt_pairar_max_m && !pa.saturou && pa.fracao_tempo_bateria_limitada <= CRITERIOS.fracao_bateria_limitada_max;
        const falhas = [];
        if (!out.decolou) falhas.push('decolagem abortada pelo piloto');
        else if (!out.atingiu_altitude) falhas.push('não atingiu 10 m');
        if (!consegue) falhas.push('não sustenta o pairar');
        if (margemMotor < CRITERIOS.margem_motor_min) falhas.push(`margem do motor ${(margemMotor * 100).toFixed(1)} %`);
        if (margemBat < CRITERIOS.margem_bateria_min) falhas.push(`margem da bateria ${(margemBat * 100).toFixed(1)} %`);
        log(`[${projeto.versao}] T12 ${h} m ${dia} ${vento.nome}: ρ ${out.rho}, pede ${nec.P_total_media_kW} kW (motor máx ${Math.max(...nec.P_eixo_motor_media_kW)} kW eixo), bateria ${kW(Pbat)} kW, `
          + `decolou ${out.decolou}, pairar ${pa ? `${pa.P_total_media_kW} kW, perda ${pa.perda_altitude_max_m} m` : '—'}; ${falhas.length ? 'REPROVADO: ' + falhas.join('; ') : 'APROVADO'}`);
        testes.push({
          id: `12.${h}.${dT}.${iv}`, nome: `Altitude ${h} m, dia ${dia}`,
          pedido: 'Pairar com o CG a 10 m do chão: potência, margem até 110 kW por motor e até o limite da bateria, se consegue pairar.',
          condicoes: { altitude_base_m: h, T_ambiente_C: out.T_ambiente_C, rho: out.rho, altitude_densidade_m: out.altitude_densidade_m, vento: vento.nome, vento_medio_m_s: vento.medio_m_s, W20_m_s: vento.W20_m_s, semente },
          medido: {
            ...out,
            necessidade_bateria_ilimitada_calmo: { P_total_kW: nec.P_total_media_kW, P_eixo_motor_kW: nec.P_eixo_motor_media_kW, P_eixo_motor_max_kW: nec.P_eixo_motor_max_kW, saturou: nec.saturou },
            P_disponivel_bateria_inicio_kW: kW(Pbat), margem_motor_frac: r3(margemMotor), margem_motor_kW: kW(Pmax - Math.max(...nec.P_eixo_motor_max_kW) * 1000),
            margem_bateria_frac: r3(margemBat), margem_bateria_kW: kW(Pbat - nec.P_total_max_kW * 1000), consegue_pairar: consegue,
          },
          esperado: { consegue_pairar: true, margem_motor_frac_min: CRITERIOS.margem_motor_min, margem_bateria_frac_min: CRITERIOS.margem_bateria_min },
          aprovado: falhas.length === 0,
          criterio: 'Decola e paira 30 s (perda ≤ 1 m, sem saturar, bateria sem limitar), com P_eixo do motor mais carregado ≤ 90 % de 110 kW e P pedida ≤ P disponível da bateria (margens medidas em vento calmo com bateria ilimitada).',
          graficos: [], observacoes: (falhas.length ? 'Falhas: ' + falhas.join('; ') + '. ' : '') + (out.decolou ? '' : 'Pairar medido partindo do ar (variante) com a bateria real. ') + 'Bateria começa a 25 °C em todos os casos.',
          semente,
        });
      }
    }
  }
  // varredura de altitude (calmo, bateria ilimitada) e altitude-densidade máxima
  if (varredura) {
    const alts = [-2000, -1000, 0, 500, 1000, 1500, 2000, 2500, 3000, 3500, 4000, 5000];
    const curvas = {};
    for (const [dia, dT] of dias) {
      curvas[dia] = alts.map((h) => {
        const T_amb = isa(h).T_K - 273.15 + dT;
        const n = necessidadePairar(projeto, { altitude_base_m: h, T_ambiente_C: T_amb, semente });
        bugs.push(...n.bugs.map((b) => `12 varredura ${h} m ${dia}: ${b}`));
        return { h, rho: isa(h + 10, dT).rho, P_total_W: n.P_total_media_kW * 1000, P_eixo_med_W: Math.max(...n.P_eixo_motor_media_kW) * 1000, P_eixo_max_W: Math.max(...n.P_eixo_motor_max_kW) * 1000, saturou: n.saturou, fr_sat: Math.max(...n.fracao_tempo_saturado), perda: n.perda_altitude_max_m };
      });
    }
    // pontos em que o pairar se sustenta e o motor mais carregado fica, em média, abaixo de 98 % de 110 kW
    const pts = Object.values(curvas).flat().filter((p) => p.perda < 1 && p.P_eixo_med_W < 0.98 * Pmax);
    const Pbat = potenciaBateria(projeto);
    const limMotor = ajusteRho(pts, 'P_eixo_med_W', Pmax);
    const limBat = ajusteRho(pts, 'P_total_W', Pbat);
    log(`[${projeto.versao}] T12 altitude-densidade máxima de pairar: motores (110 kW) ${Math.round(limMotor.altitude_densidade_m)} m (ρ ${r3(limMotor.rho_limite)}), `
      + `bateria (${kW(Pbat)} kW) ${Math.round(limBat.altitude_densidade_m)} m (ρ ${r3(limBat.rho_limite)})`);
    const graf = [];
    if (graficos) {
      graf.push(salvarGrafico('a20_t12_potencia_altitude', {
        titulo: `T12 — potência elétrica de pairar × altitude (${projeto.versao}, calmo, bateria ilimitada)`,
        x: { rotulo: 'altitude do chão (m)' }, y: { rotulo: 'P elétrica total (kW)' },
        series: Object.entries(curvas).map(([dia, c]) => ({ nome: `dia ${dia}`, x: c.map((p) => p.h), y: c.map((p) => p.P_total_W / 1000) })),
        referencias: [{ y: Pbat / 1000, rotulo: `bateria ${kW(Pbat)} kW` }],
      }, projeto));
      graf.push(salvarGrafico('a20_t12_motor_altitude', {
        titulo: `T12 — P de eixo do motor mais carregado em pairar × altitude (${projeto.versao})`,
        x: { rotulo: 'altitude do chão (m)' }, y: { rotulo: 'P de eixo (kW)' },
        series: Object.entries(curvas).map(([dia, c]) => ({ nome: `dia ${dia}`, x: c.map((p) => p.h), y: c.map((p) => p.P_eixo_med_W / 1000) })),
        referencias: [{ y: Pmax / 1000, rotulo: '110 kW' }],
      }, projeto));
      for (const t of testes) t.graficos = graf.slice();
    }
    const altMax = Math.min(limMotor.altitude_densidade_m, limBat.altitude_densidade_m);
    testes.push({
      id: '12.altitude_densidade_max', nome: 'Altitude-densidade máxima de pairar',
      pedido: 'Calcular a altitude-densidade máxima em que o carro consegue pairar (peso máximo).',
      condicoes: { vento: 'calmo', bateria: 'ilimitada para a curva; limite = P disponível da bateria real no início (SoC inicial, 25 °C)', semente },
      medido: {
        curvas: Object.fromEntries(Object.entries(curvas).map(([d, c]) => [d, c.map((p) => ({ h_m: p.h, rho: r3(p.rho), P_total_kW: kW(p.P_total_W), P_eixo_motor_mais_carregado_medio_kW: kW(p.P_eixo_med_W), P_eixo_max_kW: kW(p.P_eixo_max_W), fracao_tempo_saturado: p.fr_sat, perda_altitude_m: p.perda }))])),
        ajuste: 'P = a·ρ^(−1/2) + b nos pontos que sustentam o pairar com o motor mais carregado < 98 % de 110 kW (média); motores: P de eixo média do mais carregado = 110 kW (sem folga para controle)',
        limite_motores: { P_eixo_W: Pmax, rho: r3(limMotor.rho_limite), altitude_densidade_m: Math.round(limMotor.altitude_densidade_m) },
        limite_bateria: { P_W: Math.round(Pbat), rho: r3(limBat.rho_limite), altitude_densidade_m: Math.round(limBat.altitude_densidade_m) },
        altitude_densidade_max_m: Math.round(altMax),
      },
      esperado: { altitude_densidade_max_m_min: Math.round(isaHotDA(2000)) },
      aprovado: altMax >= isaHotDA(2000),
      criterio: 'Pairar possível até a altitude-densidade do caso mais exigente pedido (2000 m, ISA+20 °C).',
      graficos: graf, observacoes: 'Altitude-densidade negativa significa que nem ao nível do mar padrão o limite é atendido (valor extrapolado).',
      semente,
    });
  }
  return { testes, bugs };
}

const isaHotDA = (h) => altitudeDensidade(isa(h + 10, 20).rho);

// ------------------------------------------------------------------------------------------ principal
export function executarA20({ lista = versoes(), ventos = VENTOS, testes = (process.env.A20_TESTES || '11,12').split(','), salvar = true, log = console.log } = {}) {
  const sel = process.env.A20_VENTOS ? process.env.A20_VENTOS.split(',').map(Number).map((i) => VENTOS[i]) : ventos;
  const saidas = [];
  for (const { nome, projeto } of lista) {
    const semente = projeto.simulacao.semente_padrao;
    const json = { agente: 20, semente, versao_projeto: nome, data: new Date().toISOString(), criterios: CRITERIOS, testes: [] };
    if (nome === 'diag_bateria_folgada') json.nota = 'DIAGNÓSTICO: cópia do original com bateria.C_max = 12, só para separar o limite da bateria dos outros problemas.';
    const bugs = [];
    if (testes.includes('11')) { const r = executarTeste11(projeto, { ventos: sel, semente, graficos: salvar, log }); json.testes.push(...r.testes); bugs.push(...r.bugs); }
    if (testes.includes('12')) { const r = executarTeste12(projeto, { ventos: sel, semente, graficos: salvar, log }); json.testes.push(...r.testes); bugs.push(...r.bugs); }
    json.problemas_simulacao = bugs;
    const caminho = salvar ? salvarResultados('a20_cargas_altitude', json, projeto) : null;
    if (caminho) log(`gravado ${caminho}`);
    saidas.push({ nome, json, caminho, bugs });
  }
  return saidas;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) executarA20();
