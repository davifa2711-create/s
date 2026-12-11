// Agente 18 — testes da bateria: descarga, calor, limite 8C, fim de carga.
// A bateria é exercitada diretamente com perfis de potência (o controle de voo ainda está sendo afinado).
// As potências de pairar e de cruzeiro "realistas" vêm do modelo de rotor (src/rotores/rotor.js).
// Uso direto: node testes/a18_bateria.mjs   (o .test.js chama executarA18() e faz os asserts de bug)
import { fileURLToPath } from 'node:url';
import { carregarProjeto, salvarResultados, salvarGrafico } from '../src/sim/cenarios.js';
import { Rotor, eficienciaMotor } from '../src/rotores/rotor.js';
import { Bateria } from '../src/bateria/bateria.js';

/** Arrasto de cruzeiro medido pelo agente de aerodinâmica com CD0 = 0,074 a 55,6 m/s [N]. */
const ARRASTO_CRUZEIRO_MEDIDO_N = 1900;
/** Carga da esteira dos rotores sobre a carroceria (download) medida pela aerodinâmica: +10 % do peso [-]. */
const FRACAO_DOWNLOAD = 0.10;

const clone = (o) => JSON.parse(JSON.stringify(o));
const kW = (w) => Math.round(w / 10) / 100;          // W → kW com 2 casas
const r3 = (x) => Math.round(x * 1000) / 1000;

// ------------------------------------------------------------------ potências pelo modelo de rotor

/** Potência ELÉTRICA total de pairar [W] para massa m [kg] e fator de empuxo (1 + download), nível do mar. */
export function potenciaPairarRotor(projeto, m_kg, fatorEmpuxo = 1) {
  const pr = projeto.rotores, n = pr.numero, g = projeto.constantes.g, rho = projeto.constantes.rho0;
  const rot = new Rotor(projeto, 0, [0, 0, 0]);
  const T = fatorEmpuxo * m_kg * g / n;                                   // N por rotor
  const d = rot.desempenho(T, 0, 0, rho);                                 // P eixo [W]
  const eta = eficienciaMotor(d.P / pr.Pmax_eixo_W, pr.eta_motor_inversor_pico, pr.eta_motor_inversor_carga_parcial);
  return { P_eletrica_W: n * d.P / eta, P_eixo_por_rotor_W: d.P, T_por_rotor_N: T, eta_motor: eta,
    FM: (T ** 1.5 / Math.sqrt(2 * rho * rot.A)) / d.P, saturado: d.P > pr.Pmax_eixo_W };
}

/** Potência elétrica de cruzeiro [W] com arrasto D [N] a V [m/s], rotores axiais (δ = 90°). */
export function potenciaCruzeiroRotor(projeto, D_N, V) {
  const pr = projeto.rotores, n = pr.numero, rho = projeto.constantes.rho0;
  const rot = new Rotor(projeto, 0, [0, 0, 0]);
  const T = D_N / n;                                                      // N por rotor
  const d = rot.desempenho(T, V, 0, rho);
  const eta_m = eficienciaMotor(d.P / pr.Pmax_eixo_W, pr.eta_motor_inversor_pico, pr.eta_motor_inversor_carga_parcial);
  return { P_eletrica_W: n * d.P / eta_m, P_eixo_por_rotor_W: d.P, eta_propulsiva: T * V / d.P, eta_motor: eta_m,
    eta_total: D_N * V / (n * d.P / eta_m) };
}

/** Maior empuxo total [N] em pairar com potência elétrica total P_el [W] (bisseção no modelo de rotor). */
export function empuxoComPotencia(projeto, P_el_W) {
  const pr = projeto.rotores, n = pr.numero, rho = projeto.constantes.rho0;
  const rot = new Rotor(projeto, 0, [0, 0, 0]);
  const Pel1 = (T) => { const P = rot.desempenho(T, 0, 0, rho).P; return P > pr.Pmax_eixo_W ? Infinity : P / eficienciaMotor(P / pr.Pmax_eixo_W, pr.eta_motor_inversor_pico, pr.eta_motor_inversor_carga_parcial); };
  let lo = 0, hi = 10000;
  for (let i = 0; i < 60; i++) { const m = 0.5 * (lo + hi); if (Pel1(m) * n > P_el_W) hi = m; else lo = m; }
  return n * lo;
}

// ------------------------------------------------------------------ bateria escalada

/** Cópia do projeto com bateria de E_kWh e C_max: massa a densidade_Wh_kg, R ∝ 1/E (mais células em paralelo), hA ∝ E. */
export function projetoBateria(projeto, E_kWh, C_max = projeto.bateria.C_max) {
  const p = clone(projeto), b = p.bateria, f = E_kWh / projeto.bateria.capacidade_instalada_kWh;
  b.capacidade_instalada_kWh = E_kWh;
  b.C_max = C_max;
  b.massa_kg = E_kWh * 1000 / b.densidade_Wh_kg;
  b.R_pack_25C_ohm = projeto.bateria.R_pack_25C_ohm / f;
  b.hA_resfriamento_W_K = projeto.bateria.hA_resfriamento_W_K * f;
  return p;
}

// ------------------------------------------------------------------ simulador de perfil

/**
 * Roda um perfil [{fase, dur_s, P_W}] (P_W = potência propulsiva elétrica; somam-se os auxiliares).
 * opcoes: { soc_inicial, T_inicial_C, T_ambiente_C, parar(r, t) , dt, registrar }
 */
export function rodarPerfil(projeto, perfil, op = {}) {
  const dt = op.dt ?? projeto.simulacao.dt_s;
  const P_aux = projeto.bateria.P_auxiliares_W;
  const bat = new Bateria(projeto, { soc_inicial: op.soc_inicial, T_inicial_C: op.T_inicial_C, T_ambiente_C: op.T_ambiente_C });
  const soc0 = bat.soc, T0_K = bat.T_K;
  const reg = { t: [], soc: [], C: [], T_C: [], V: [], P_dem_kW: [], P_forn_kW: [], P_disp_kW: [], derating: [] };
  const lim = { primeiro_t_s: null, fase_primeiro: null, tempo_s: 0, falta_max_W: 0, energia_faltante_J: 0, motivos: {} };
  let V_min = Infinity, T_max = -Infinity, C_max_obs = 0, socMin = soc0, socMax = soc0, t = 0, nPasso = 0;
  let P_disp_min = Infinity, fatorMin = 1, bug = [];
  let parado = null;
  const passosReg = Math.max(1, Math.round((op.intervaloReg_s ?? 1) / dt));
  fora: for (const fase of perfil) {
    bat.fase = fase.fase;
    const n = Math.round(fase.dur_s / dt);
    for (let i = 0; i < n; i++) {
      const P_dem = fase.P_W + P_aux;
      const r = bat.passo(dt, P_dem);
      t += dt; nPasso++;
      for (const k of ['P_fornecida_W', 'I_A', 'V_terminal_V', 'soc', 'T_C', 'perdas_W']) if (!Number.isFinite(r[k])) bug.push(`${k} não finito em t=${t}`);
      if (r.P_fornecida_W > P_dem * (1 + 1e-9) + 1e-6) bug.push(`P fornecida > demanda em t=${t}`);
      if (r.limitada) {
        if (lim.primeiro_t_s === null) { lim.primeiro_t_s = t; lim.fase_primeiro = fase.fase; }
        lim.tempo_s += dt;
        const falta = P_dem - r.P_fornecida_W;
        lim.falta_max_W = Math.max(lim.falta_max_W, falta);
        lim.energia_faltante_J += falta * dt;
        lim.motivos[r.motivo_limite] = (lim.motivos[r.motivo_limite] || 0) + dt;
      }
      fatorMin = Math.min(fatorMin, r.fator);
      V_min = Math.min(V_min, r.V_terminal_V); T_max = Math.max(T_max, r.T_C);
      C_max_obs = Math.max(C_max_obs, r.C_taxa);
      socMin = Math.min(socMin, r.soc); socMax = Math.max(socMax, r.soc);
      P_disp_min = Math.min(P_disp_min, r.P_disponivel_max_W);
      if (op.registrar !== false && nPasso % passosReg === 0) {
        reg.t.push(r3(t)); reg.soc.push(r.soc); reg.C.push(r.C_taxa); reg.T_C.push(r.T_C); reg.V.push(r.V_terminal_V);
        reg.P_dem_kW.push(P_dem / 1000); reg.P_forn_kW.push(r.P_fornecida_W / 1000); reg.P_disp_kW.push(r.P_disponivel_max_W / 1000);
        reg.derating.push(r.derating);
      }
      if (op.parar) { const m = op.parar(r, t, bat); if (m) { parado = { motivo: m, t_s: t }; break fora; } }
    }
  }
  // Auditoria de conservação (bugs)
  const Eq = bat.energiaQuimica_J, Et = bat.energiaTerminal_J, Ep = bat.perdas_J;
  const balancoEletrico = Math.abs(Eq - (Et + Ep)) / Math.max(1, Math.abs(Eq));
  const EqOCV = bat.energiaEntre_J(soc0, bat.soc);
  const balancoOCV = Math.abs(Eq - EqOCV) / Math.max(1, Math.abs(Eq));
  const termico = Math.abs(bat.mcp_J_K * (bat.T_K - T0_K) - (Ep - bat.calorDissipado_J)) / Math.max(1, Ep);
  const E_missao_J = Et;
  return {
    bat, reg, lim, parado, t_s: t,
    soc_inicial: soc0, soc_final: bat.soc, soc_min: socMin, soc_max: socMax,
    V_min_V: V_min, T_max_C: T_max, T_final_C: bat.T_C, C_max_obs, P_disp_min_W: P_disp_min, fator_min: fatorMin,
    energia_terminal_kWh: Et / 3.6e6, perdas_kWh: Ep / 3.6e6,
    energia_restante_util_kWh: bat.energiaRestanteUtil_J / 3.6e6,
    reserva_fracao_da_missao: bat.energiaRestanteUtil_J / Math.max(1, E_missao_J),
    fases: Object.fromEntries(Object.entries(bat.energiaPorFase).map(([k, v]) => [k, {
      energia_kWh: r3(v.energia_J / 3.6e6), tempo_s: Math.round(v.tempo_s), P_media_kW: kW(v.P_media_W), P_pico_kW: kW(v.P_pico_W) }])),
    auditoria: { balancoEletrico, balancoOCV, termico, bug },
  };
}

const missao = (P_pairar, P_cru, projeto) => {
  const t_pairar = projeto.missao_referencia.tempo_pairar_total_s / 2;            // 90 s cada
  const t_cru = projeto.missao_referencia.distancia_cruzeiro_m / projeto.missao_referencia.V_cruzeiro_m_s; // 540 s
  return [{ fase: 'decolagem', dur_s: t_pairar, P_W: P_pairar }, { fase: 'cruzeiro', dur_s: t_cru, P_W: P_cru },
    { fase: 'pouso', dur_s: t_pairar, P_W: P_pairar }];
};

/** Missão "fecha": nenhuma limitação de potência e energia restante útil (até soc_minimo) ≥ reserva·E_missão. */
const fecha = (res, reserva) => res.lim.tempo_s === 0 && res.reserva_fracao_da_missao >= reserva && res.soc_final > res.bat.soc_minimo;

function resumoMissao(res) {
  return {
    fases: res.fases, energia_total_kWh: r3(res.energia_terminal_kWh), perdas_internas_kWh: r3(res.perdas_kWh),
    soc_final: r3(res.soc_final), energia_restante_util_kWh: r3(res.energia_restante_util_kWh),
    reserva_restante_fracao_da_missao: r3(res.reserva_fracao_da_missao),
    limite_8C: res.lim.tempo_s > 0 ? {
      bateu: true, primeiro_t_s: Math.round(res.lim.primeiro_t_s), fase: res.lim.fase_primeiro, tempo_limitado_s: Math.round(res.lim.tempo_s),
      falta_max_kW: kW(res.lim.falta_max_W), energia_nao_entregue_kWh: r3(res.lim.energia_faltante_J / 3.6e6),
      motivos_s: Object.fromEntries(Object.entries(res.lim.motivos).map(([k, v]) => [k, Math.round(v)])),
    } : { bateu: false },
    C_max_observado: r3(res.C_max_obs), T_max_C: Math.round(res.T_max_C * 10) / 10, V_min_V: Math.round(res.V_min_V * 10) / 10,
    fator_entrega_min: r3(res.fator_min),
  };
}

// ------------------------------------------------------------------ execução completa

export function executarA18(projeto = carregarProjeto()) {
  const b = projeto.bateria, ref = projeto.referencia, mr = projeto.missao_referencia;
  const m = projeto.massa.mtow_kg, V = mr.V_cruzeiro_m_s, reserva = mr.reserva_fracao;
  const auditorias = [];
  const testes = [];
  const audit = (nome, res) => { auditorias.push({ nome, ...res.auditoria, soc_min: res.soc_min, soc_max: res.soc_max }); return res; };

  // Potências
  const hov = {
    a: { nome: 'referência 365 kW', P_W: ref.P_eletrica_pairar_W },
    b: { nome: 'rotor sem download', ...potenciaPairarRotor(projeto, m, 1) },
    c: { nome: 'rotor com download 10 %', ...potenciaPairarRotor(projeto, m, 1 + FRACAO_DOWNLOAD) },
  };
  hov.b.P_W = hov.b.P_eletrica_W; hov.c.P_W = hov.c.P_eletrica_W;
  const cr = potenciaCruzeiroRotor(projeto, ARRASTO_CRUZEIRO_MEDIDO_N, V);
  const cru = { a: { nome: 'referência 80 kW', P_W: ref.P_eletrica_cruzeiro_W }, b: { nome: 'CD0 0,074 (1900 N), rotor+motor do modelo', P_W: cr.P_eletrica_W } };
  const condBase = { soc_inicial: b.soc_inicial, T_inicial_C: b.T_inicial_C, T_ambiente_C: 15, P_auxiliares_W: b.P_auxiliares_W,
    capacidade_kWh: b.capacidade_instalada_kWh, C_max: b.C_max, dt_s: projeto.simulacao.dt_s, vento_m_s: 0 };

  // ---------------- 18.1 missão de referência (6 combinações)
  const missoes = {};
  for (const h of ['a', 'b', 'c']) for (const c of ['a', 'b']) {
    const res = audit(`missao ${h}${c}`, rodarPerfil(projeto, missao(hov[h].P_W, cru[c].P_W, projeto), { T_ambiente_C: 15 }));
    missoes[h + c] = res;
    const ok = fecha(res, reserva);
    testes.push({
      id: `18.1${h}${c}`, nome: `Missão de referência — pairar ${hov[h].nome}, cruzeiro ${cru[c].nome}`,
      pedido: '90 s pairar + 9 min cruzeiro + 90 s pairar; energia por fase, SoC final, limite 8C, T máx, V mín',
      condicoes: { ...condBase, P_pairar_kW: kW(hov[h].P_W), P_cruzeiro_kW: kW(cru[c].P_W) },
      medido: resumoMissao(res),
      esperado: { limite_8C: 'não atingido', soc_final_min: b.soc_minimo, reserva_fracao_min: reserva, T_max_C: b.T_max_C, V_min_V: b.celulas_serie * b.celula_V_corte },
      aprovado: ok && res.T_max_C <= b.T_max_C,
      criterio: 'sem limitação de potência em toda a missão, SoC final > soc_minimo e energia restante útil ≥ 20 % da energia da missão, T ≤ T_max',
      graficos: [], observacoes: '',
    });
  }
  const g1 = [];
  const casosG = [['aa', 'ref (365/80 kW)'], ['ba', 'rotor / 80 kW'], ['cb', 'download / 150 kW']];
  const ser = (campo, f = 1) => casosG.map(([k, nome]) => ({ nome, x: missoes[k].reg.t, y: missoes[k].reg[campo].map((v) => v * f) }));
  g1.push(salvarGrafico('a18_t1_soc', { titulo: 'Missão de referência — SoC', x: { rotulo: 't [s]' }, y: { rotulo: 'SoC [-]', min: 0, max: 1 },
    series: ser('soc'), referencias: [{ y: b.soc_minimo, rotulo: `soc mínimo ${b.soc_minimo}` }] }, projeto));
  g1.push(salvarGrafico('a18_t1_corrente_C', { titulo: 'Missão de referência — corrente em C', x: { rotulo: 't [s]' }, y: { rotulo: 'C [1/h]', min: 0 },
    series: ser('C'), referencias: [{ y: b.C_max, rotulo: `limite ${b.C_max}C` }] }, projeto));
  g1.push(salvarGrafico('a18_t1_temperatura', { titulo: 'Missão de referência — temperatura da bateria (amb. 15 °C)', x: { rotulo: 't [s]' }, y: { rotulo: 'T [°C]' },
    series: ser('T_C'), referencias: [{ y: b.T_max_C, rotulo: `T máx ${b.T_max_C} °C` }] }, projeto));
  g1.push(salvarGrafico('a18_t1_potencia', { titulo: 'Missão realista (download + 150 kW) — potência pedida x entregue', x: { rotulo: 't [s]' }, y: { rotulo: 'P [kW]', min: 0 },
    series: [{ nome: 'pedida', x: missoes.cb.reg.t, y: missoes.cb.reg.P_dem_kW }, { nome: 'entregue', x: missoes.cb.reg.t, y: missoes.cb.reg.P_forn_kW },
      { nome: 'disponível', x: missoes.cb.reg.t, y: missoes.cb.reg.P_disp_kW }] }, projeto));
  for (const tt of testes) tt.graficos = g1;
  testes.find((t) => t.id === '18.1aa').observacoes =
    `Mesmo com os números da referência, a 8C a potência máxima cai abaixo de 365+1,5 kW quando a OCV cai (I·V com I = 8C fixo): o pouso fica limitado.`;
  testes.find((t) => t.id === '18.1cb').observacoes =
    `Cruzeiro realista: arrasto ${ARRASTO_CRUZEIRO_MEDIDO_N} N → ${kW(cr.P_eletrica_W)} kW elétricos (η propulsiva ${r3(cr.eta_propulsiva)}, η motor ${r3(cr.eta_motor)}). Pairar com download: ${kW(hov.c.P_W)} kW > ${b.C_max}C em qualquer SoC.`;

  // ---------------- 18.2 fim de carga: pouso vertical 90 s a partir de SoC baixo
  const socs = [0.30, 0.20, 0.15, 0.10, 0.05];
  const pousos = [];
  for (const h of ['a', 'b', 'c']) for (const s of socs) {
    const res = audit(`pouso ${h} ${s}`, rodarPerfil(projeto, [{ fase: 'pouso', dur_s: 90, P_W: hov[h].P_W }], { soc_inicial: s, T_ambiente_C: 15 }));
    const P_need = hov[h].P_W + b.P_auxiliares_W;
    const bat0 = new Bateria(projeto, { soc_inicial: s });
    const P0 = bat0.limites().P_desc;
    const fatorPeso = h === 'c' ? 1 + FRACAO_DOWNLOAD : 1;
    const TW = (P) => empuxoComPotencia(projeto, Math.max(0, P - b.P_auxiliares_W)) / (fatorPeso * m * projeto.constantes.g);
    pousos.push({ pairar: h, soc_inicial: s, P_necessaria_kW: kW(P_need), P_disponivel_inicio_kW: kW(P0), P_disponivel_min_kW: kW(res.P_disp_min_W),
      T_sobre_W_efetivo_inicio: r3(TW(P0)), T_sobre_W_efetivo_min: r3(TW(res.P_disp_min_W)),
      fator_entrega_min: r3(res.fator_min), tempo_limitado_s: Math.round(res.lim.tempo_s), soc_final: r3(res.soc_final),
      V_min_V: Math.round(res.V_min_V), possivel: res.lim.tempo_s === 0 });
  }
  // SoC mínimo para pouso vertical completo (bisseção, ref e b): sem nenhuma limitação nos 90 s
  const socLimite = {};
  for (const h of ['a', 'b', 'c']) {
    const ok = (s) => rodarPerfil(projeto, [{ fase: 'pouso', dur_s: 90, P_W: hov[h].P_W }], { soc_inicial: s, registrar: false }).lim.tempo_s === 0;
    if (!ok(1.0)) { socLimite[h] = null; continue; }
    let lo = 0, hi = 1;
    for (let i = 0; i < 14; i++) { const mm = 0.5 * (lo + hi); if (ok(mm)) hi = mm; else lo = mm; }
    socLimite[h] = r3(hi);
  }
  const gx = []; const gp = [];
  for (let s = 0; s <= 1.0001; s += 0.01) { gx.push(r3(s)); gp.push(new Bateria(projeto, { soc_inicial: s }).limites().P_desc / 1000); }
  const g2 = salvarGrafico('a18_t2_pouso_fim_carga', { titulo: 'Pouso vertical 90 s a partir de SoC baixo — P disponível mín. x necessária', x: { rotulo: 'SoC no início do pouso' }, y: { rotulo: 'P [kW]', min: 0 },
    series: ['a', 'b', 'c'].map((h) => ({ nome: `P disp. mín (${h})`, x: socs, y: pousos.filter((p) => p.pairar === h).map((p) => p.P_disponivel_min_kW) })),
    referencias: [{ y: (hov.b.P_W + b.P_auxiliares_W) / 1000, rotulo: 'necessária (rotor)' }, { y: (hov.c.P_W + b.P_auxiliares_W) / 1000, rotulo: 'com download' }] }, projeto);
  testes.push({
    id: '18.2', nome: 'Fim de carga — pouso vertical (pairar 90 s) a partir de SoC 0,30 … 0,05',
    pedido: 'potência disponível x necessária; a partir de que SoC o pouso vertical não é mais possível',
    condicoes: { ...condBase, soc_iniciais: socs, duracao_s: 90 },
    medido: { pousos, soc_minimo_para_pouso_completo: { referencia_365kW: socLimite.a, rotor_sem_download: socLimite.b, rotor_com_download: socLimite.c } },
    esperado: { pouso_possivel_a_partir_de_soc: b.soc_minimo },
    aprovado: pousos.filter((p) => p.soc_inicial >= b.soc_minimo && p.pairar !== 'a').every((p) => p.possivel),
    criterio: 'pouso vertical completo (sem limitação de potência) a partir de qualquer SoC ≥ soc_minimo com a potência realista',
    graficos: [g2],
    observacoes: `Com I limitado a ${b.C_max}C, P_máx = I·(OCV − I·R) cai com o SoC. T/W efetivo < 1 significa que a aeronave desce sem controle de razão de descida. ` +
      `SoC mínimo para pouso completo: ref ${socLimite.a}, rotor ${socLimite.b}, com download ${socLimite.c ?? 'impossível em qualquer SoC'}.`,
  });

  // ---------------- 18.3 calor: pairar contínuo até o limite
  const calor = {};
  const g3s = [];
  for (const Tamb of [15, 35]) {
    const marcos = { primeira_limitacao_s: null, soc_minimo_s: null, T_max_s: null, derating_inicio_s: null };
    const res = audit(`calor ${Tamb}`, rodarPerfil(projeto, [{ fase: 'pairar', dur_s: 3600, P_W: hov.b.P_W }], {
      T_ambiente_C: Tamb, T_inicial_C: Math.max(b.T_inicial_C, Tamb),
      parar: (r, t) => {
        if (r.limitada && marcos.primeira_limitacao_s === null) marcos.primeira_limitacao_s = Math.round(t);
        if (r.soc <= b.soc_minimo && marcos.soc_minimo_s === null) marcos.soc_minimo_s = Math.round(t);
        if (r.T_C >= b.T_max_C && marcos.T_max_s === null) marcos.T_max_s = Math.round(t);
        if (r.derating < 1 && marcos.derating_inicio_s === null) marcos.derating_inicio_s = Math.round(t);
        if (r.esgotada) return 'esgotada';
        if (r.soc <= 0.01) return 'soc 1 %';
        if (r.fator < 0.5) return 'entrega < 50 % da demanda';
        return null;
      },
    }));
    const fim = res.reg;
    calor[Tamb] = { T_inicial_C: Math.max(b.T_inicial_C, Tamb), ...marcos, parada: res.parado, T_max_C: Math.round(res.T_max_C * 10) / 10,
      T_no_soc_minimo_C: marcos.soc_minimo_s ? Math.round(fim.T_C[Math.min(fim.T_C.length - 1, marcos.soc_minimo_s - 1)] * 10) / 10 : null,
      derating_min: r3(Math.min(...fim.derating)), energia_kWh: r3(res.energia_terminal_kWh), perdas_kWh: r3(res.perdas_kWh),
      P_final_kW: kW(fim.P_forn_kW.at(-1) * 1000), soc_final: r3(res.soc_final) };
    g3s.push({ nome: `T bateria, amb ${Tamb} °C`, x: fim.t, y: fim.T_C });
  }
  const g3 = salvarGrafico('a18_t3_calor_pairar', { titulo: `Pairar contínuo (${kW(hov.b.P_W)} kW) — temperatura da bateria`, x: { rotulo: 't [s]' }, y: { rotulo: 'T [°C]' },
    series: g3s, referencias: [{ y: b.T_max_C, rotulo: `T máx ${b.T_max_C} °C` }, { y: 55, rotulo: 'início derating 55 °C' }] }, projeto);
  testes.push({
    id: '18.3', nome: 'Calor — pairar contínuo até o limite, ambiente 15 °C e 35 °C',
    pedido: 'temperatura com ambiente 15 °C e 35 °C; derating',
    condicoes: { ...condBase, P_pairar_kW: kW(hov.b.P_W), ambientes_C: [15, 35], T_inicial_C: 'max(25, ambiente)' },
    medido: calor,
    esperado: { T_max_C_ate_soc_minimo: b.T_max_C },
    aprovado: [15, 35].every((k) => calor[k].T_max_s === null || (calor[k].soc_minimo_s !== null && calor[k].T_max_s > calor[k].soc_minimo_s)),
    criterio: 'a bateria não passa de T_max antes de chegar ao soc_minimo em pairar contínuo',
    graficos: [g3],
    observacoes: 'Corrente limitada a 8C ⇒ potência de pairar não é sustentada após a primeira limitação; o calor gerado é I²R ≈ 15 kW contra hA·ΔT ≤ ~7 kW: a bateria aquece ~4 K/min.',
  });

  // ---------------- 18.4 P máx 8C x SoC
  const curvas = [];
  for (const T of [0, 25, 45]) {
    const y = gx.map((s) => new Bateria(projeto, { soc_inicial: s, T_inicial_C: T }).limites().P_desc / 1000);
    curvas.push({ nome: `P máx, ${T} °C`, x: gx, y });
  }
  const c25 = curvas[1];
  /** Menor SoC acima do qual P máx (25 °C) ≥ P_kW em toda a faixa até 1 (null se nunca). */
  const socAcima = (P_kW) => { if (c25.y.at(-1) < P_kW) return null; let s = 0; for (let i = gx.length - 1; i >= 0; i--) if (c25.y[i] < P_kW) { s = gx[i + 1]; break; } return s; };
  const P8C_nominal = b.C_max * b.capacidade_instalada_kWh;
  const g4 = salvarGrafico('a18_t4_Pmax_8C_soc', { titulo: `Potência máxima da bateria (${b.C_max}C, V corte) x SoC`, x: { rotulo: 'SoC' }, y: { rotulo: 'P [kW]', min: 0 },
    series: curvas, referencias: [{ y: (ref.P_eletrica_pairar_W + b.P_auxiliares_W) / 1000, rotulo: 'pairar ref + aux' },
      { y: (hov.c.P_W + b.P_auxiliares_W) / 1000, rotulo: 'pairar c/ download + aux' }] }, projeto);
  testes.push({
    id: '18.4', nome: `Taxa C — potência máxima a ${b.C_max}C ao longo do SoC`,
    pedido: 'P máx 8C x SoC comparada com a potência de pairar necessária',
    condicoes: { ...condBase, temperaturas_C: [0, 25, 45] },
    medido: {
      P_max_kW_25C: Object.fromEntries([1, 0.9, 0.7, 0.5, 0.3, 0.2, 0.1, 0.05].map((s) => [s, kW(new Bateria(projeto, { soc_inicial: s }).limites().P_desc)])),
      P_8C_nominal_kW: P8C_nominal,
      soc_minimo_com_Pmax_ge_pairar_ref_mais_aux: socAcima((ref.P_eletrica_pairar_W + b.P_auxiliares_W) / 1000),
      soc_minimo_com_Pmax_ge_pairar_rotor: socAcima((hov.b.P_W + b.P_auxiliares_W) / 1000),
      soc_minimo_com_Pmax_ge_pairar_download: socAcima((hov.c.P_W + b.P_auxiliares_W) / 1000),
      Pmax_max_kW_25C: kW(Math.max(...c25.y) * 1000), P_pairar_download_kW: kW(hov.c.P_W + b.P_auxiliares_W),
    },
    esperado: { Pmax_ge_P_pairar_em_todo_SoC_util: `[${b.soc_minimo}, ${b.soc_inicial}]` },
    aprovado: gx.every((s, i) => s < b.soc_minimo || s > b.soc_inicial || c25.y[i] >= (hov.c.P_W + b.P_auxiliares_W) / 1000),
    criterio: 'P máx (25 °C) ≥ potência de pairar realista (com download) + auxiliares em toda a janela útil de SoC',
    graficos: [g4], observacoes: 'Limite ativo é a corrente (8C) em quase toda a faixa; a tensão de corte só limita abaixo de SoC ≈ 0,02.',
  });

  // ---------------- 18.5 sensibilidade: C_max / capacidade para fechar a missão realista com 20 % de reserva
  const sens = {};
  const casoMissao = (pp, Ppairar, Pcru) => rodarPerfil(pp, missao(Ppairar, Pcru, pp), { T_ambiente_C: 15, registrar: false });
  const bisseca = (f, lo, hi, it = 16) => { if (!f(hi)) return null; for (let i = 0; i < it; i++) { const mm = 0.5 * (lo + hi); if (f(mm)) hi = mm; else lo = mm; } return hi; };
  for (const [chave, Phov, Pcru] of [['pairar_rotor_cruzeiro_150kW', hov.b.P_W, cr.P_eletrica_W], ['pairar_download_cruzeiro_150kW', hov.c.P_W, cr.P_eletrica_W],
    ['referencia_365_80', ref.P_eletrica_pairar_W, ref.P_eletrica_cruzeiro_W]]) {
    const E0 = b.capacidade_instalada_kWh;
    // (i) C_max necessário mantendo 45,5 kWh (só potência) e se a energia fecha
    const C_pot = bisseca((C) => casoMissao(projetoBateria(projeto, E0, C), Phov, Pcru).lim.tempo_s === 0, 1, 30);
    const resC = C_pot ? casoMissao(projetoBateria(projeto, E0, C_pot), Phov, Pcru) : null;
    // (ii) capacidade mínima com C = 8 (massa fixa em 1200 kg)
    const E_8C = bisseca((E) => fecha(casoMissao(projetoBateria(projeto, E, b.C_max), Phov, Pcru), reserva), 20, 300);
    // (iii) capacidade mínima só por energia (C livre = 30) e o C necessário nessa capacidade
    const E_en = bisseca((E) => fecha(casoMissao(projetoBateria(projeto, E, 30), Phov, Pcru), reserva), 20, 300);
    const C_en = E_en ? bisseca((C) => fecha(casoMissao(projetoBateria(projeto, E_en, C), Phov, Pcru), reserva), 1, 30) : null;
    sens[chave] = {
      P_pairar_kW: kW(Phov), P_cruzeiro_kW: kW(Pcru),
      com_45_5kWh: { C_max_necessario_potencia: C_pot ? r3(C_pot) : 'nenhum C ≤ 30 resolve: a energia acaba antes do fim do pouso', fecha_energia_com_esse_C: resC ? fecha(resC, reserva) : false,
        reserva_restante_fracao: resC ? r3(resC.reserva_fracao_da_missao) : null, soc_final: resC ? r3(resC.soc_final) : null },
      capacidade_min_kWh_com_8C: E_8C && Math.round(E_8C * 10) / 10, massa_kg_200Whkg_8C: E_8C && Math.round(E_8C * 5),
      capacidade_min_kWh_so_energia: E_en && Math.round(E_en * 10) / 10, C_max_necessario_nessa_capacidade: C_en && r3(C_en),
    };
  }
  // (iv) fechamento com realimentação de massa (pairar recalculado no rotor; cruzeiro mantido em 1900 N — otimista).
  //      ignorarPmax: permite P_eixo > Pmax_eixo (mostra o que seria preciso com motores maiores).
  const fechaComMassa = (E, C, fd, ignorarPmax) => {
    const mb = E * 1000 / b.densidade_Wh_kg, mm = m + mb - b.massa_kg;
    const Ph = potenciaPairarRotor(projeto, mm, fd);
    if (Ph.saturado && !ignorarPmax) return false;
    return fecha(casoMissao(projetoBateria(projeto, E, C), Ph.P_eletrica_W, cr.P_eletrica_W), reserva);
  };
  for (const [nome, fd] of [['sem_download', 1], ['com_download', 1 + FRACAO_DOWNLOAD]]) for (const ign of [false, true]) {
    if (fd === 1 && ign) continue;
    const realim = {};
    for (const C of [8, 10]) {
      // varredura (não monotônica com Pmax: acima de certa massa o rotor satura e nada fecha), depois refino
      let E = null;
      for (let Ei = 40; Ei <= 120; Ei += 2) if (fechaComMassa(Ei, C, fd, ign)) { E = bisseca((x) => fechaComMassa(x, C, fd, ign), Ei - 2, Ei, 8); break; }
      const mt = E && m + E * 5 - b.massa_kg, Ph = E && potenciaPairarRotor(projeto, mt, fd);
      realim[`C${C}`] = E ? { capacidade_kWh: Math.round(E * 10) / 10, massa_bateria_kg: Math.round(E * 1000 / b.densidade_Wh_kg),
        massa_total_kg: Math.round(mt), P_pairar_kW: kW(Ph.P_eletrica_W), P_eixo_por_rotor_kW: kW(Ph.P_eixo_por_rotor_W), rotor_saturado: Ph.saturado,
        taxa_C_pairar: r3(Ph.P_eletrica_W / 1000 / E) } : 'não fecha entre 40 e 120 kWh';
    }
    sens[`realimentacao_massa_${nome}_150kW${ign ? '_ignorando_Pmax_rotor' : ''}`] = realim;
  }
  {
    let lo = 1000, hi = 2000;
    for (let i = 0; i < 40; i++) { const mm = 0.5 * (lo + hi); if (potenciaPairarRotor(projeto, mm, 1 + FRACAO_DOWNLOAD).saturado) hi = mm; else lo = mm; }
    sens.massa_max_pairar_com_download_rotor_Pmax_kg = Math.round(lo);
    sens.capacidade_max_bateria_por_Pmax_rotor_kWh = Math.round((lo - m + b.massa_kg) * b.densidade_Wh_kg / 100) / 10;
  }
  // gráfico: reserva restante x capacidade (C = 8), caso download
  const Es = [], resv = [], lims = [];
  for (let E = 40; E <= 110; E += 5) {
    const r = casoMissao(projetoBateria(projeto, E, b.C_max), hov.c.P_W, cr.P_eletrica_W);
    Es.push(E); resv.push(r.reserva_fracao_da_missao * 100); lims.push(r.lim.tempo_s);
  }
  const g5 = salvarGrafico('a18_t5_sensibilidade_capacidade', { titulo: 'Missão realista (download + 150 kW), 8C — reserva e tempo limitado x capacidade', x: { rotulo: 'capacidade instalada [kWh]' }, y: { rotulo: 'reserva [% da missão] / tempo limitado [s]' },
    series: [{ nome: 'reserva restante [%]', x: Es, y: resv }, { nome: 'tempo limitado [s]', x: Es, y: lims }], referencias: [{ y: reserva * 100, rotulo: 'reserva 20 %' }] }, projeto);
  const sReal = sens.pairar_download_cruzeiro_150kW;
  testes.push({
    id: '18.5', nome: 'Sensibilidade — C_max e capacidade para fechar a missão realista com 20 % de reserva',
    pedido: 'com que C_max (ou capacidade em kWh) a missão de referência fecha com o pairar realista e 20 % de reserva',
    condicoes: { ...condBase, hipoteses: 'R ∝ 1/E, hA ∝ E, massa = E/200 Wh/kg; soc 0,9→ ≥0,1; massa do veículo fixa em 1200 kg salvo em realimentacao_massa' },
    medido: sens,
    esperado: { capacidade_atual_kWh: b.capacidade_instalada_kWh, C_max_atual: b.C_max },
    aprovado: !!(sReal.capacidade_min_kWh_com_8C && sReal.capacidade_min_kWh_com_8C <= b.capacidade_instalada_kWh),
    criterio: 'a bateria atual (45,5 kWh, 8C) fecha a missão realista',
    graficos: [g5], observacoes: 'Cruzeiro mantido em 1900 N ao aumentar a massa (o arrasto induzido cresceria ~(m/1200)²). Com realimentação de massa e download de 10 %, a missão só fecha com ~73 kWh (1336 kg), acima do limite de 110 kW de eixo por rotor (massa máx. em pairar com download ≈ 1325 kg): exige motores ≥ ~120 kW de eixo ou reduzir o download.',
  });

  const json = { agente: 18, semente: projeto.simulacao.semente_padrao, versao_projeto: projeto.versao || 'original', data: new Date().toISOString(),
    potencias: { pairar: Object.fromEntries(Object.entries(hov).map(([k, v]) => [k, { nome: v.nome, P_kW: kW(v.P_W), FM: v.FM && r3(v.FM), eta_motor: v.eta_motor && r3(v.eta_motor), P_eixo_por_rotor_kW: v.P_eixo_por_rotor_W && kW(v.P_eixo_por_rotor_W) }])),
      cruzeiro: { a: { P_kW: kW(cru.a.P_W) }, b: { P_kW: kW(cr.P_eletrica_W), arrasto_N: ARRASTO_CRUZEIRO_MEDIDO_N, eta_propulsiva: r3(cr.eta_propulsiva), eta_motor: r3(cr.eta_motor), eta_total: r3(cr.eta_total) } } },
    testes };
  const caminho = salvarResultados('a18_bateria', json, projeto);
  return { json, caminho, auditorias, missoes };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { json, caminho } = executarA18();
  console.log(caminho);
  console.log(JSON.stringify(json, null, 1).slice(0, 20000));
}
