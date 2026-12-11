// Agente 16 — teste 9: estol e recuperação em cruzeiro lento (asa aberta, rotores para frente δ ≈ 1,5 rad).
//
//  (a) SEM ajuda dos rotores na sustentação: comandos diretos (s.comandos, sem piloto automático).
//      Um "piloto de teste" simples feito AQUI (não é o agente 7) segura a altitude só com o profundor,
//      mantém asas niveladas com o aileron, β ≈ 0 com o leme e a velocidade do ar com o empuxo dos rotores
//      (todos fixos em δ = 1,5 rad, empuxo só para frente). Abaixo da V de estol a altitude não pode ser mantida
//      sem α > α_estol: é a entrada clássica em estol. Mede α máximo, perda de altitude, rolagem.
//  (b) COM o piloto automático (agente 7) em 'cruzeiro' (V = V0, altitude = a inicial) ou em 'transicao_pairar'
//      (rotores voltam para a vertical): perda de altitude até recuperar, tempo, α máximo, fator de carga.
//  (c) V_estol real do avião completo: desaceleração lenta (0,5 m/s²) com altitude mantida pelo profundor e
//      rotores só para frente, flaps 0 e máximo; V em que CL_asa atinge o máximo / margem de estol chega a 0.
//
// Uso: node testes/a16_estol.mjs            (as 3 versões × 3 ventos)
//      PROJETO=projeto_corrigido.json node testes/a16_estol.mjs   (só a versão indicada)
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { carregarProjeto, criarSimulacao, salvarResultados, salvarGrafico, VENTOS, RAIZ } from '../src/sim/cenarios.js';
import { COMANDO_NEUTRO } from '../src/sim/veiculo.js';

export const SEMENTE = 20261216;
export const V_ESTOL_REF_M_S = 31.6;      // [m/s] V_estol de referência (114 km/h) do enunciado
export const VELOCIDADES_M_S = [31.6, 28, 25, 20];
const DELTA_FRENTE_RAD = 1.5;             // [rad] inclinação dos rotores (≈ 86°, empuxo para frente)
const ALTURA_INICIAL_M = 300;             // [m] acima do chão
const T_A_S = 30;                         // [s] duração do caso (a)
const T_B_CRUZ_S = 40;                    // [s] duração do caso (b) cruzeiro
const T_B_TRANS_S = 60;                   // [s] limite do caso (b) transição para pairar
const A_DESACEL_M_S2 = 0.5;               // [m/s²] desaceleração para medir V_estol
const V_INICIO_VS_M_S = 42;               // [m/s] início da desaceleração
const V_FIM_VS_M_S = 15;                  // [m/s] fim da rampa de velocidade
// Critérios (hipóteses do agente 16, declaradas no JSON):
const PHI_MAX_ESTOL_GRAUS = 30;           // [°] estol "dócil": rolagem máxima com aileron segurando asas niveladas
const PERDA_MAX_RECUP_M = 30;             // [m] perda de altitude máxima aceitável na recuperação com o piloto
const N_LIM = [0, 2.5];                   // [-] fator de carga aceitável na recuperação
const T_RECUP_MAX_S = 20;                 // [s] tempo máximo para voltar a ±1 m da altitude (cruzeiro)
const TOL_VS = 0.10;
const T_MAX_TESTE_N = 4000;                // [N] empuxo total máximo do piloto de teste (a)/(c)
const ALFA_REC_RAD = 0.05;                // [rad] α alvo ao empurrar na recuperação (a)
const ALFA_NIV_RAD = 0.12;                // [rad] α alvo no arredondamento (a)
const TAXA_T_N_S = 1000;                  // [N/s] taxa máxima de variação do empuxo total                      // [-] tolerância da V_estol medida vs. 31,6 m/s

const r1 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1000) / 1000);
const G = (rad) => (rad * 180) / Math.PI;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const clone = (o) => JSON.parse(JSON.stringify(o));

// ------------------------------------------------------------------ versões do projeto
export function versoesProjeto() {
  if (process.env.PROJETO) {
    const p = carregarProjeto(process.env.PROJETO);
    return [p];
  }
  const orig = carregarProjeto(join(RAIZ, 'projeto.json'));
  const diag = clone(orig);
  diag.versao = 'diag_bateria_folgada';
  diag.bateria.C_max = 12;
  diag.descricao = 'DIAGNÓSTICO: projeto original com bateria.C_max = 12 (só para separar limite de bateria de outros problemas).';
  const lista = [orig, diag];
  const cam = join(RAIZ, 'projeto_corrigido.json');
  if (existsSync(cam)) lista.push(carregarProjeto(cam));
  return lista;
}

// ------------------------------------------------------------------ montagem da simulação
/** Cria a simulação em voo a 300 m com a asa aberta, rotores em δ = 1,5 e V_ar = V ao longo do nariz (+X).
 *  Com vento lateral a velocidade de SOLO inicial recebe a componente do vento médio (o carro deriva com a massa
 *  de ar, sem derrapagem inicial). */
function novaSim(projeto, vento, V, theta, fases) {
  const sim = criarSimulacao({
    projeto, fases, semente: SEMENTE, vento: { medio_m_s: vento.medio_m_s, W20_m_s: vento.W20_m_s },
    estadoInicial: { pairando: ALTURA_INICIAL_M, V_m_s: V, asa: 1, delta_rad: DELTA_FRENTE_RAD, theta_rad: theta },
  });
  // vento médio a 300 m = vento de referência (perfil log só abaixo de 6,1 m)
  sim.estado = { ...sim.estado, vel: [V + vento.medio_m_s[0], 0, vento.medio_m_s[2]] };
  return sim;
}

/** α inicial aproximado [rad] para voo nivelado: CL ≈ 0,25 + 5·α (asa medida sem flap) — só chute inicial. */
function thetaInicial(projeto, m, V, rho = 1.225) {
  const CL = (2 * m * projeto.constantes.g) / (rho * V * V * projeto.asa.area_m2);
  return clamp((CL - 0.25) / 5, 0, 0.25);
}

/** V_estol de referência da versão [m/s]: √(2 m g / (ρ S CLmax)). */
function vEstolRef(projeto, m, CLmax, rho) {
  return Math.sqrt((2 * m * projeto.constantes.g) / (rho * projeto.asa.area_m2 * CLmax));
}

// ------------------------------------------------------------------ "piloto de teste" do caso (a)/(c)
/** Leis simples só com superfícies + empuxo para frente (rotores fixos em δ = 1,5 rad). Escreve sim.comandos.
 *  Etapas (st.etapa):
 *   'segura'    profundor tenta manter a altitude (θ_des até 26°), empuxo mantém V_ar = Vref;
 *   'estolado'  a partir do 1º sinal de estol (tele.aero.estolada) o piloto continua puxando por t_puxando_s;
 *   'recupera'  (se recuperar) nariz para baixo até α = 3°, empuxo máximo para frente, até V_ar > 1,3·Vs e asa
 *               sem estol;  'nivela' arredonda com α = 7° até vz ≥ 0 → 'recuperado' (volta a segurar altitude).
 *  Sempre: aileron segura asas niveladas, leme β → 0.  */
function pilotoDeTeste(sim, { flap, Vref, alt_ref, recuperar = false, Vs = 30, t_puxando_s = 2 }) {
  const c = COMANDO_NEUTRO();
  c.abertura_braco_cmd = 1; c.abertura_asa_cmd = 1; c.modo_rodas = 'voo'; c.flap_rad = flap;
  c.rotores.forEach((r) => { r.delta_cmd_rad = DELTA_FRENTE_RAD; r.T_cmd_N = 300; });
  sim.comandos = c;
  const st = { iProf: 0, iT: 0, theta0: null, etapa: 'segura', t_estol: null, t_recuperado: null, t_inicio_rec: null, altRef: alt_ref };
  const dt = sim.dt;
  const lei = (tele) => {
    const e = tele.euler, w = tele.omega_rad_s;
    if (st.theta0 === null) st.theta0 = e.theta;
    let Vr = typeof Vref === 'function' ? Vref(tele.t_s) : Vref;
    if (st.etapa === 'segura' && tele.aero.estolada && tele.V_ar_m_s > 10) { st.etapa = 'estolado'; st.t_estol = tele.t_s; }
    if (st.etapa === 'estolado' && recuperar && tele.t_s - st.t_estol >= t_puxando_s) { st.etapa = 'recupera'; st.t_inicio_rec = tele.t_s; }
    if (st.etapa === 'recupera' && tele.V_ar_m_s > 1.3 * Vs && !tele.aero.estolada) st.etapa = 'nivela';
    if (st.etapa === 'nivela' && tele.vz_m_s >= 0) { st.etapa = 'recuperado'; st.t_recuperado = tele.t_s; st.altRef = tele.altitude_m; st.theta0 = e.theta; }
    let thDes;
    // recuperação por α (θ − α = γ com asas niveladas): empurra até α = 3°, arredonda com α = 7°
    if (st.etapa === 'recupera') { thDes = clamp(e.theta - (tele.alfa_rad - ALFA_REC_RAD), -0.6, 0.35); Vr = 99; }
    else if (st.etapa === 'nivela') { thDes = clamp(e.theta - (tele.alfa_rad - ALFA_NIV_RAD), -0.6, 0.35); Vr = 1.3 * Vs; }
    else {
      thDes = clamp(st.theta0 + 0.03 * (st.altRef - tele.altitude_m) - 0.06 * tele.vz_m_s, -0.25, 0.45);
      // depois de recuperado: volta a segurar altitude a 1,3·Vs com proteção de α (α ≤ 9°)
      if (st.etapa === 'recuperado') { Vr = 1.3 * Vs; thDes = Math.min(thDes, e.theta - (tele.alfa_rad - 0.16)); }
    }
    // profundor: θ desejado → profundor (profundor > 0 = nariz para baixo), PI + amortecimento de arfagem
    const eTh = thDes - e.theta;
    st.iProf = clamp(st.iProf + 0.8 * eTh * dt, -0.44, 0.44);
    c.profundor_rad = clamp(-(2.0 * eTh - 0.6 * w[2]) - st.iProf, -0.44, 0.44);
    // aileron: asas niveladas; leme: β → 0 e amortecimento de guinada
    c.aileron_rad = clamp(-1.0 * e.phi - 0.3 * w[0], -0.35, 0.35);
    c.leme_rad = clamp(-3.0 * tele.beta_rad - 1.0 * w[1], -0.44, 0.44);
    // empuxo para frente: PI na velocidade do ar (todos os rotores iguais, δ fixo)
    // (taxa limitada a 1 kN/s e teto de 4 kN: a linha de empuxo fica ~0,45 m acima do CG e um degrau de empuxo
    //  arfa o nariz para baixo com força — visto no ensaio: 8 kN em degrau levou a θ = −86° e dorso)
    const eV = Vr - tele.V_ar_m_s;
    st.iT = clamp(st.iT + 40 * eV * dt, -1500, 2500);
    const Talvo = clamp(1200 + 400 * eV + st.iT, 0, T_MAX_TESTE_N);
    st.T = (st.T ?? 1200) + clamp(Talvo - (st.T ?? 1200), -TAXA_T_N_S * dt, TAXA_T_N_S * dt);
    c.rotores.forEach((r) => { r.T_cmd_N = st.T / 4; });
  };
  lei.st = st;
  return lei;
}

// ------------------------------------------------------------------ medições comuns
function novoMedidor(sim, Vs_rho) {
  const M = {
    alt0: null, alt_min: Infinity, t_alt_min: 0, alfa_max: -Infinity, alfa_faixa_max: -Infinity, phi_max: 0,
    phi_max_pos_estol: 0, n_min: Infinity, n_max: -Infinity, V_min: Infinity, CL_max: -Infinity, t_estol: null,
    t_margem0: null, margem_min: Infinity, P_max_kW: 0, t_bat_limitada_s: 0, nan: false, omega_max: 0,
    estolada_s: 0, dano: false,
  };
  M.passo = (t) => {
    if (M.alt0 === null) M.alt0 = t.altitude_m;
    const vals = [t.altitude_m, t.V_ar_m_s, t.alfa_rad, t.euler.phi, t.fator_carga_n, t.aero.CL_asa, ...t.omega_rad_s, ...t.pos_m];
    if (vals.some((v) => !Number.isFinite(v))) M.nan = true;
    if (t.altitude_m < M.alt_min) { M.alt_min = t.altitude_m; M.t_alt_min = t.t_s; }
    M.omega_max = Math.max(M.omega_max, Math.hypot(...t.omega_rad_s));
    M.V_min = Math.min(M.V_min, t.V_ar_m_s);
    M.P_max_kW = Math.max(M.P_max_kW, t.P_total_eletrica_W / 1000);
    if (t.bateria.limitada) M.t_bat_limitada_s += sim.dt;
    if (t.dano) M.dano = true;
    if (t.t_s > 0.25) { // ignora o transitório do 1º quarto de segundo (estado inicial sem equilíbrio)
      M.n_min = Math.min(M.n_min, t.fator_carga_n);
      M.n_max = Math.max(M.n_max, t.fator_carga_n);
    }
    if (t.V_ar_m_s > 10) {
      M.alfa_max = Math.max(M.alfa_max, t.alfa_rad);
      M.alfa_faixa_max = Math.max(M.alfa_faixa_max, t.aero.alfa_max_faixa_rad ?? -Infinity);
      M.CL_max = Math.max(M.CL_max, t.aero.CL_asa);
      M.margem_min = Math.min(M.margem_min, t.aero.margem_estol);
      if (t.aero.estolada) { M.estolada_s += sim.dt; if (M.t_estol === null) M.t_estol = t.t_s; }
      if (t.aero.margem_estol <= 0.01 && M.t_margem0 === null) M.t_margem0 = t.t_s;
    }
    const phi = Math.abs(t.euler.phi);
    M.phi_max = Math.max(M.phi_max, phi);
    if (M.t_estol !== null) M.phi_max_pos_estol = Math.max(M.phi_max_pos_estol, phi);
  };
  return M;
}

// ------------------------------------------------------------------ caso (a)
export function casoA(projeto, vento, V, flap, auditorias) {
  const m0 = criarSimulacao({ projeto }).mi.massa_kg; // massa da versão
  const sim = novaSim(projeto, vento, V, thetaInicial(projeto, m0, V), null);
  const alt_ref = sim.tele.altitude_m;
  const CLmaxProj = flap > 0 ? projeto.asa.CLmax_flaps : projeto.asa.CLmax_limpo;
  const Vs = vEstolRef(projeto, m0, CLmaxProj, sim.tele.rho);
  const lei = pilotoDeTeste(sim, { flap, Vref: V, alt_ref, recuperar: true, Vs });
  const M = novoMedidor(sim);
  let chao = false;
  sim.rodar(T_A_S, (t) => {
    if (t.h_agl_m < 30) { chao = true; return false; } // aborta antes do chão (300 m perdidos)
    M.passo(t); lei(t);
    return true;
  });
  const rho = sim.tele.rho;
  auditorias.push({ nome: `a V=${V} flap=${r2(flap)} ${vento.nome} ${projeto.versao}`, nan: M.nan, omega_max: M.omega_max, dano: M.dano });
  return { sim, M, rho, m: sim.mi.massa_kg, st: lei.st, chao, Vs };
}

// ------------------------------------------------------------------ caso (b)
export function casoB(projeto, vento, V, tipo, auditorias) {
  const m0 = criarSimulacao({ projeto }).mi.massa_kg;
  const theta = thetaInicial(projeto, m0, V);
  // altitude da fase na escala de tele.altitude_m (CG + altitude base)
  const tmp = novaSim(projeto, vento, V, theta, null);
  const alt0 = tmp.tele.altitude_m;
  const fases = tipo === 'cruzeiro'
    ? [{ tipo: 'cruzeiro', V_m_s: V, altitude_m: alt0, distancia_m: 5000, rumo_rad: 0 }]
    : [{ tipo: 'transicao_pairar', altitude_m: alt0 }, { tipo: 'pairar', duracao_s: 10 }];
  const sim = novaSim(projeto, vento, V, theta, fases);
  const M = novoMedidor(sim);
  let tEmerg = null, altMinAntesEmerg = Infinity, tAltMinAntes = 0, tVolta = null, deltaMin = Infinity, tDeltaVert = null;
  sim.rodar(tipo === 'cruzeiro' ? T_B_CRUZ_S : T_B_TRANS_S, (t) => {
    M.passo(t);
    if (tEmerg === null && sim.piloto.faseAtual === 'pouso_emergencia') tEmerg = t.t_s;
    if (tEmerg === null && t.altitude_m < altMinAntesEmerg) { altMinAntesEmerg = t.altitude_m; tAltMinAntes = t.t_s; }
    const dMed = t.rotores.reduce((s, r) => s + r.delta_rad, 0) / 4;
    deltaMin = Math.min(deltaMin, dMed);
    if (tDeltaVert === null && dMed < 0.3) tDeltaVert = t.t_s;
    if (tVolta === null && t.t_s > tAltMinAntes + 0.5 && M.alt0 - altMinAntesEmerg > 1 && t.altitude_m >= M.alt0 - 1 && tEmerg === null) tVolta = t.t_s;
  });
  auditorias.push({ nome: `b ${tipo} V=${V} ${vento.nome} ${projeto.versao}`, nan: M.nan, omega_max: M.omega_max, dano: M.dano });
  return { sim, M, tEmerg, perda: M.alt0 - altMinAntesEmerg, tAltMin: tAltMinAntes, tVolta, deltaMin, tDeltaVert };
}

// ------------------------------------------------------------------ caso (c): V_estol medida
export function casoVs(projeto, vento, flap, auditorias) {
  const m0 = criarSimulacao({ projeto }).mi.massa_kg;
  const V0 = V_INICIO_VS_M_S;
  const sim = novaSim(projeto, vento, V0, thetaInicial(projeto, m0, V0), null);
  const alt_ref = sim.tele.altitude_m;
  const Vref = (t) => Math.max(V_FIM_VS_M_S, V0 - A_DESACEL_M_S2 * Math.max(0, t - 3));
  const lei = pilotoDeTeste(sim, { flap, Vref, alt_ref });
  const M = novoMedidor(sim);
  let CLmax = -Infinity, V_CLmax = null, t_CLmax = null, V_margem0 = null, V_perde5 = null, alfa_CLmax = null;
  // CL filtrado (média móvel de 0,5 s) para não pegar picos de turbulência como máximo
  const buf = []; const NBUF = 120;
  const tFim = 3 + (V0 - V_FIM_VS_M_S) / A_DESACEL_M_S2 + 5;
  sim.rodar(tFim, (t) => {
    M.passo(t); lei(t);
    buf.push([t.aero.CL_asa, t.V_ar_m_s, t.alfa_rad]); if (buf.length > NBUF) buf.shift();
    if (t.t_s > 3 && buf.length === NBUF && V_perde5 === null) {
      const cl = buf.reduce((s, b) => s + b[0], 0) / NBUF;
      if (cl > CLmax) {
        CLmax = cl; V_CLmax = buf.reduce((s, b) => s + b[1], 0) / NBUF; t_CLmax = t.t_s;
        alfa_CLmax = buf.reduce((s, b) => s + b[2], 0) / NBUF;
      }
    }
    if (t.t_s > 3 && V_margem0 === null && t.aero.margem_estol <= 0.01) V_margem0 = t.V_ar_m_s;
    if (t.t_s > 3 && V_perde5 === null && t.altitude_m < alt_ref - 5) V_perde5 = t.V_ar_m_s;
    return t.altitude_m > alt_ref - 30; // encerra quando a altitude não pode mais ser mantida
  });
  auditorias.push({ nome: `Vs flap=${r2(flap)} ${vento.nome} ${projeto.versao}`, nan: M.nan, omega_max: M.omega_max, dano: M.dano });
  return { sim, M, CLmax, V_CLmax, t_CLmax, V_margem0, V_perde5, alfa_CLmax, rho: sim.tele.rho, m: sim.mi.massa_kg };
}

// ------------------------------------------------------------------ execução de uma versão
export function executarVersao(projeto, { ventos = VENTOS, velocidades = VELOCIDADES_M_S, graficos = true, auditorias = [] } = {}) {
  const versao = projeto.versao || 'original';
  const flapMax = projeto.asa.flap.deflexao_max_rad;
  const flaps = [0, flapMax];
  const testes = [];
  const pref = 'a16';
  const gr = (nome, spec) => (graficos ? salvarGrafico(`${pref}_${nome}`, spec, projeto) : null);
  const sims = {};

  // ---------------- (c) V_estol medida
  const vsMed = {};
  for (const [iv, vento] of ventos.entries()) {
    for (const flap of flaps) {
      const r = casoVs(projeto, vento, flap, auditorias);
      const CLmaxProj = flap > 0 ? projeto.asa.CLmax_flaps : projeto.asa.CLmax_limpo;
      const VsRef = vEstolRef(projeto, r.m, CLmaxProj, r.rho);
      const Vmed = r.V_CLmax;
      vsMed[`${iv}_${flap}`] = Vmed;
      sims[`vs_${iv}_${flap > 0 ? 'fmax' : 'f0'}`] = r.sim;
      const okFlap = flap > 0 ? Math.abs(Vmed / V_ESTOL_REF_M_S - 1) <= TOL_VS : Math.abs(Vmed / VsRef - 1) <= TOL_VS;
      testes.push({
        id: `16.c.${iv}.${flap > 0 ? 'fmax' : 'f0'}`,
        nome: `V_estol real do avião completo — flap ${flap > 0 ? 'máximo' : '0'} — ${vento.nome}`,
        pedido: 'Desacelerar a 0,5 m/s² com altitude mantida pelo profundor e rotores só para frente (δ = 1,5 rad); anotar V onde CL_asa atinge o máximo / margem de estol chega a 0; comparar com 31,6 m/s.',
        condicoes: { vento_m_s: vento.medio_m_s, W20_m_s: vento.W20_m_s, flap_rad: r3(flap), altura_m: ALTURA_INICIAL_M, rho_kg_m3: r3(r.rho), massa_kg: r1(r.m), desaceleracao_m_s2: A_DESACEL_M_S2, delta_rotores_rad: DELTA_FRENTE_RAD },
        medido: {
          V_estol_CLmax_m_s: r2(Vmed), V_estol_CLmax_km_h: r1(Vmed * 3.6), CL_asa_max: r3(r.CLmax), alfa_no_CLmax_graus: r1(G(r.alfa_CLmax)),
          V_margem_estol_zero_m_s: r2(r.V_margem0), V_perde_5m_altitude_m_s: r2(r.V_perde5),
          alfa_max_graus: r1(G(r.M.alfa_max)), perda_altitude_max_m: r1(r.M.alt0 - r.M.alt_min), phi_max_graus: r1(G(r.M.phi_max)),
        },
        esperado: {
          V_estol_referencia_enunciado_m_s: V_ESTOL_REF_M_S, V_estol_formula_desta_versao_m_s: r2(VsRef), CLmax_projeto: CLmaxProj,
          tolerancia: `±${TOL_VS * 100} %`,
        },
        aprovado: !!okFlap && Vmed != null,
        criterio: flap > 0
          ? `|V_estol medida (CL_asa máximo, média de 0,5 s) / 31,6 − 1| ≤ ${TOL_VS * 100} %`
          : `flap 0: |V_estol medida / √(2mg/(ρ S CLmax_limpo)) − 1| ≤ ${TOL_VS * 100} % (31,6 m/s vale só com flaps)`,
        graficos: [],
        observacoes: `V em que a margem de estol chega a 0: ${r2(r.V_margem0) ?? 'não chegou'} m/s; V em que a altitude caiu 5 m: ${r2(r.V_perde5) ?? 'não caiu'} m/s. A V medida inclui a componente vertical do empuxo dos rotores (δ = 1,5 rad e α do corpo: os rotores apontam ~${r1(90 - G(DELTA_FRENTE_RAD) - G(r.alfa_CLmax ?? 0))}° do horizontal, i.e. ajudam um pouco) e a esteira sobre a asa.`,
      });
    }
  }

  // ---------------- (a) estol sem ajuda dos rotores
  const resA = {};
  for (const [iv, vento] of ventos.entries()) {
    for (const flap of flaps) {
      for (const V of velocidades) {
        const r = casoA(projeto, vento, V, flap, auditorias);
        const M = r.M;
        sims[`a_${iv}_${flap > 0 ? 'fmax' : 'f0'}_${V}`] = r.sim;
        const CLmaxProj = flap > 0 ? projeto.asa.CLmax_flaps : projeto.asa.CLmax_limpo;
        const VsRef = vEstolRef(projeto, r.m, CLmaxProj, r.rho);
        const estolou = M.t_estol !== null;
        const st = r.st;
        const perdaRec = st.t_recuperado !== null ? M.alt0 - st.altRef : null;
        const perda = M.alt0 - M.alt_min;
        // esperado: estola se V < 0,95·Vs_ref; não estola se V > 1,05·Vs_ref; entre os dois qualquer um vale
        const coerente = V < 0.95 * VsRef ? estolou : (V > 1.05 * VsRef ? !estolou : true);
        const docil = G(M.phi_max) <= PHI_MAX_ESTOL_GRAUS;
        resA[`${iv}_${flap}_${V}`] = { estolou, perda, perdaRec, alfa: G(M.alfa_max), phi: G(M.phi_max), chao: r.chao };
        testes.push({
          id: `16.a.${iv}.${flap > 0 ? 'fmax' : 'f0'}.${V}`,
          nome: `Estol sem rotores na sustentação — V0 = ${V} m/s, flap ${flap > 0 ? 'máximo' : '0'} — ${vento.nome}`,
          pedido: 'Asa aberta, rotores em δ = 1,5 rad só com empuxo para frente, comandos diretos (sem piloto automático); profundor tenta manter a altitude, aileron as asas niveladas, leme β ≈ 0, empuxo mantém V_ar = V0. O carro estola? α máximo, perda de altitude, rolagem. (Extra: recuperação só com superfícies 2 s após o estol.)',
          condicoes: { vento_m_s: vento.medio_m_s, W20_m_s: vento.W20_m_s, V0_m_s: V, flap_rad: r3(flap), altura_m: ALTURA_INICIAL_M, duracao_s: T_A_S, massa_kg: r1(r.m), delta_rotores_rad: DELTA_FRENTE_RAD },
          medido: {
            estolou, t_estol_s: r2(M.t_estol), t_margem_zero_s: r2(M.t_margem0), tempo_estolado_s: r1(M.estolada_s),
            alfa_max_graus: r1(G(M.alfa_max)), alfa_max_faixa_graus: r1(G(M.alfa_faixa_max)), CL_asa_max: r3(M.CL_max), margem_estol_min: r3(M.margem_min),
            perda_altitude_max_m: r1(perda), V_min_m_s: r1(M.V_min), phi_max_graus: r1(G(M.phi_max)), phi_max_apos_estol_graus: r1(G(M.phi_max_pos_estol)),
            n_min: r2(M.n_min), n_max: r2(M.n_max), P_max_kW: r1(M.P_max_kW), altitude_final_rel_m: r1(r.sim.tele.altitude_m - M.alt0),
            recuperacao_so_superficies: {
              etapa_final: st.etapa, t_inicio_s: r2(st.t_inicio_rec), t_recuperado_s: r2(st.t_recuperado),
              duracao_s: st.t_recuperado !== null ? r2(st.t_recuperado - st.t_inicio_rec) : null,
              perda_altitude_ate_vz_zero_m: r1(perdaRec), abortado_a_30m_do_chao: r.chao,
            },
          },
          esperado: {
            V_estol_formula_m_s: r2(VsRef), estola: V < 0.95 * VsRef ? true : (V > 1.05 * VsRef ? false : 'qualquer (±5 % de V_estol)'),
            phi_max_graus: `≤ ${PHI_MAX_ESTOL_GRAUS}`,
          },
          aprovado: coerente && docil && !M.dano && !r.chao,
          criterio: `estola ⇔ V0 < V_estol(fórmula, CLmax da configuração) (faixa de ±5 % livre) E |φ|max ≤ ${PHI_MAX_ESTOL_GRAUS}° (estol dócil com aileron segurando asas niveladas) E sem dano E recuperável só com superfícies antes de perder 270 m`,
          graficos: [],
          observacoes: `${estolou ? `Entrou em estol em t = ${r2(M.t_estol)} s` : 'Não estolou'}; CL_asa máximo ${r3(M.CL_max)} (CLmax do projeto ${CLmaxProj}). Após o estol o piloto de teste continua puxando 2 s e depois recupera só com superfícies e empuxo para frente (empurra até α = 3°, arredonda com α = 7°): ${st.t_recuperado !== null ? `recuperado (vz ≥ 0) em ${r1(st.t_recuperado - st.t_inicio_rec)} s com ${r1(perdaRec)} m perdidos` : (r.chao ? 'NÃO recuperou: ensaio abortado a 30 m do chão (≥ 270 m perdidos)' : `não recuperou em ${T_A_S} s (etapa ${st.etapa})`)}.`,
        });
      }
    }
  }

  // ---------------- (b) recuperação com o piloto automático
  const resB = {};
  for (const [iv, vento] of ventos.entries()) {
    for (const tipo of ['cruzeiro', 'transicao_pairar']) {
      for (const V of velocidades) {
        const r = casoB(projeto, vento, V, tipo, auditorias);
        const M = r.M;
        sims[`b_${iv}_${tipo}_${V}`] = r.sim;
        const Vs = vEstolRef(projeto, r.sim.mi.massa_kg, projeto.asa.CLmax_flaps, r.sim.tele.rho);
        const perda = r.perda;
        const alfaEst = M.t_estol !== null;
        const nOk = M.n_min >= N_LIM[0] && M.n_max <= N_LIM[1];
        const voltou = tipo === 'cruzeiro' ? (perda <= 1 || (r.tVolta !== null && r.tVolta <= T_RECUP_MAX_S)) : true;
        const ok = perda <= PERDA_MAX_RECUP_M && nOk && voltou && !M.dano && r.tEmerg === null;
        resB[`${iv}_${tipo}_${V}`] = { perda, ok, alfa: G(M.alfa_max), tEmerg: r.tEmerg };
        testes.push({
          id: `16.b.${iv}.${tipo}.${V}`,
          nome: `Recuperação com piloto '${tipo}' — V0 = ${V} m/s — ${vento.nome}`,
          pedido: `Mesmo estado inicial do caso (a) (asa aberta, δ = 1,5 rad, V0 = ${V} m/s) com o piloto automático em '${tipo}' recuperando (rotores voltam para a vertical quando a asa não basta): altitude perdida até recuperar, tempo, α máximo, fator de carga.`,
          condicoes: { vento_m_s: vento.medio_m_s, W20_m_s: vento.W20_m_s, V0_m_s: V, fase: tipo, altura_m: ALTURA_INICIAL_M, flap: 'agenda do piloto', massa_kg: r1(r.sim.mi.massa_kg) },
          medido: {
            perda_altitude_ate_recuperar_m: r1(perda), t_perda_maxima_s: r1(r.tAltMin), t_volta_1m_s: r1(r.tVolta),
            alfa_max_graus: r1(G(M.alfa_max)), estolou: alfaEst, tempo_estolado_s: r2(M.estolada_s), margem_estol_min: r3(M.margem_min),
            n_min: r2(M.n_min), n_max: r2(M.n_max), phi_max_graus: r1(G(M.phi_max)), V_min_m_s: r1(M.V_min),
            delta_medio_min_graus: r1(G(r.deltaMin)), t_rotores_verticais_s: r1(r.tDeltaVert),
            P_max_kW: r1(M.P_max_kW), tempo_bateria_limitada_s: r1(M.t_bat_limitada_s),
            pouso_emergencia_iniciado_s: r1(r.tEmerg), altitude_final_rel_m: r1(r.sim.tele.altitude_m - M.alt0), fase_final: r.sim.piloto.faseAtual,
            eventos: r.sim.piloto.eventos.slice(0, 8),
          },
          esperado: {
            perda_altitude_m: `≤ ${PERDA_MAX_RECUP_M}`, n: `${N_LIM[0]}..${N_LIM[1]}`,
            volta_altitude: tipo === 'cruzeiro' ? `±1 m em ≤ ${T_RECUP_MAX_S} s` : 'n/a (só a perda até parar a descida)',
            pouso_emergencia: 'não', V_estol_flaps_m_s: r2(Vs),
          },
          aprovado: ok,
          criterio: `perda de altitude ≤ ${PERDA_MAX_RECUP_M} m E ${N_LIM[0]} ≤ n ≤ ${N_LIM[1]} E (cruzeiro: volta a ±1 m da altitude inicial em ≤ ${T_RECUP_MAX_S} s) E sem dano E sem abortar para pouso de emergência (hipótese do agente 16)`,
          graficos: [],
          observacoes: r.tEmerg !== null
            ? `O piloto abortou para pouso de emergência em t = ${r1(r.tEmerg)} s (pairar inviável pela bateria); perda medida até esse instante.`
            : (alfaEst ? 'A asa estolou durante a recuperação.' : 'Sem estol durante a recuperação.'),
        });
      }
    }
  }

  // ---------------- gráficos (vento calmo, iv = 0)
  if (graficos) {
    const cor = (sim, campo, nome) => ({ nome, x: sim.registro.t, y: sim.registro[campo] });
    const rel = (sim, nome) => { const a0 = sim.registro.altitude[0]; return { nome, x: sim.registro.t, y: sim.registro.altitude.map((a) => a - a0) }; };
    const g = {};
    for (const fl of ['f0', 'fmax']) {
      const ss = velocidades.map((V) => sims[`a_0_${fl}_${V}`]);
      const rot = fl === 'f0' ? 'flap 0' : 'flap máx.';
      g[`a_alfa_${fl}`] = gr(`a_alfa_${fl}`, { titulo: `(a) α no estol sem rotores — ${rot}, vento calmo`, x: { rotulo: 't [s]' }, y: { rotulo: 'α [°]' }, series: ss.map((s, k) => cor(s, 'alfa_graus', `V0 = ${velocidades[k]} m/s`)), referencias: [] });
      g[`a_V_${fl}`] = gr(`a_V_${fl}`, { titulo: `(a) V_ar no estol sem rotores — ${rot}, vento calmo`, x: { rotulo: 't [s]' }, y: { rotulo: 'V_ar [m/s]' }, series: ss.map((s, k) => cor(s, 'V_ar', `V0 = ${velocidades[k]} m/s`)), referencias: [{ y: V_ESTOL_REF_M_S, rotulo: 'V_estol ref 31,6' }] });
      g[`a_alt_${fl}`] = gr(`a_alt_${fl}`, { titulo: `(a) altitude relativa no estol sem rotores — ${rot}, vento calmo`, x: { rotulo: 't [s]' }, y: { rotulo: 'Δaltitude [m]' }, series: ss.map((s, k) => rel(s, `V0 = ${velocidades[k]} m/s`)), referencias: [] });
    }
    // rolagem com vento (V0 = 25, flap máx.)
    g.a_phi = gr('a_phi_ventos', { titulo: '(a) rolagem no estol — V0 = 25 m/s, flap máx., 3 ventos', x: { rotulo: 't [s]' }, y: { rotulo: 'φ [°]' }, series: ventos.map((v, iv) => cor(sims[`a_${iv}_fmax_25`] ?? sims[`a_${iv}_fmax_${velocidades[0]}`], 'phi_graus', v.nome)), referencias: [] });
    // CL × α nas desacelerações
    const clAlfa = (s, nome) => ({ nome, x: s.registro.alfa_graus.filter((_, i) => s.registro.t[i] > 3), y: s.registro.CL.filter((_, i) => s.registro.t[i] > 3) });
    g.cl_alfa = gr('c_CL_alfa', { titulo: 'CL_asa × α na desaceleração a 0,5 m/s² (vento calmo)', x: { rotulo: 'α [°]' }, y: { rotulo: 'CL_asa' }, series: [clAlfa(sims.vs_0_f0, 'flap 0'), clAlfa(sims.vs_0_fmax, 'flap máx.')], referencias: [{ y: projeto.asa.CLmax_limpo, rotulo: 'CLmax limpo' }, { y: projeto.asa.CLmax_flaps, rotulo: 'CLmax flaps' }] });
    g.vs_V = gr('c_desaceleracao_V_CL', { titulo: 'Desaceleração: CL_asa × V_ar (vento calmo)', x: { rotulo: 'V_ar [m/s]' }, y: { rotulo: 'CL_asa' }, series: [{ nome: 'flap 0', x: sims.vs_0_f0.registro.V_ar, y: sims.vs_0_f0.registro.CL }, { nome: 'flap máx.', x: sims.vs_0_fmax.registro.V_ar, y: sims.vs_0_fmax.registro.CL }], referencias: [] });
    g.vs_alt = gr('c_desaceleracao_altitude', { titulo: 'Desaceleração: altitude relativa (vento calmo)', x: { rotulo: 't [s]' }, y: { rotulo: 'Δaltitude [m]' }, series: [rel(sims.vs_0_f0, 'flap 0'), rel(sims.vs_0_fmax, 'flap máx.')], referencias: [] });
    for (const tipo of ['cruzeiro', 'transicao_pairar']) {
      const ss = velocidades.map((V) => sims[`b_0_${tipo}_${V}`]);
      g[`b_alt_${tipo}`] = gr(`b_alt_${tipo}`, { titulo: `(b) altitude relativa com piloto '${tipo}' (vento calmo)`, x: { rotulo: 't [s]' }, y: { rotulo: 'Δaltitude [m]' }, series: ss.map((s, k) => rel(s, `V0 = ${velocidades[k]} m/s`)), referencias: [] });
      g[`b_alfa_${tipo}`] = gr(`b_alfa_${tipo}`, { titulo: `(b) α com piloto '${tipo}' (vento calmo)`, x: { rotulo: 't [s]' }, y: { rotulo: 'α [°]' }, series: ss.map((s, k) => cor(s, 'alfa_graus', `V0 = ${velocidades[k]} m/s`)), referencias: [] });
      g[`b_delta_${tipo}`] = gr(`b_delta_${tipo}`, { titulo: `(b) inclinação do rotor 1 com piloto '${tipo}' (vento calmo)`, x: { rotulo: 't [s]' }, y: { rotulo: 'δ [°]' }, series: ss.map((s, k) => cor(s, 'delta_graus', `V0 = ${velocidades[k]} m/s`)), referencias: [] });
    }
    for (const t of testes) {
      if (t.id.startsWith('16.a')) t.graficos = [g[`a_alfa_${t.id.includes('fmax') ? 'fmax' : 'f0'}`], g[`a_V_${t.id.includes('fmax') ? 'fmax' : 'f0'}`], g[`a_alt_${t.id.includes('fmax') ? 'fmax' : 'f0'}`], g.a_phi];
      else if (t.id.startsWith('16.c')) t.graficos = [g.cl_alfa, g.vs_V, g.vs_alt];
      else { const tp = t.id.includes('cruzeiro') ? 'cruzeiro' : 'transicao_pairar'; t.graficos = [g[`b_alt_${tp}`], g[`b_alfa_${tp}`], g[`b_delta_${tp}`]]; }
      t.graficos = t.graficos.filter(Boolean);
    }
  }

  const json = {
    agente: 16, semente: SEMENTE, versao_projeto: versao, data: new Date().toISOString(),
    teste: '9 — estol e limites de voo',
    hipoteses: [
      'Caso (a): o "piloto de teste" é uma lei simples escrita no próprio teste (profundor segura altitude via θ, aileron asas niveladas, leme β → 0, empuxo dos rotores em δ = 1,5 rad mantém V_ar). Não é o piloto automático do agente 7.',
      'Vento lateral: o carro começa com V_ar = V0 ao longo do nariz e velocidade de solo = V0 + vento médio (sem derrapagem inicial).',
      `Critérios do agente 16 (o enunciado não fixa números): estol dócil |φ| ≤ ${PHI_MAX_ESTOL_GRAUS}°; recuperação com perda ≤ ${PERDA_MAX_RECUP_M} m, n em [${N_LIM}], cruzeiro volta a ±1 m em ≤ ${T_RECUP_MAX_S} s; V_estol medida a ±${TOL_VS * 100} % de 31,6 m/s (flaps).`,
      'V_estol medida = V_ar (média de 0,5 s) no instante do CL_asa máximo (média móvel de 0,5 s) durante a desaceleração com altitude mantida.',
    ],
    resumo: { vs_medida: vsMed, a: resA, b: resB },
    testes,
  };
  const caminho = salvarResultados('a16_estol', json, projeto);
  return { json, caminho, sims };
}

export function executarA16(op = {}) {
  const auditorias = [];
  const saidas = versoesProjeto().map((p) => executarVersao(p, { ...op, auditorias }));
  return { saidas, auditorias };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const t0 = Date.now();
  const { saidas, auditorias } = executarA16();
  for (const s of saidas) {
    console.log(`\n=== ${s.json.versao_projeto} → ${s.caminho}`);
    for (const t of s.json.testes) {
      const m = t.medido;
      const rr = t.medido.recuperacao_so_superficies;
      const resumo = t.id.startsWith('16.c') ? `Vs=${m.V_estol_CLmax_m_s} CLmax=${m.CL_asa_max} α=${m.alfa_no_CLmax_graus} Vmarg0=${m.V_margem_estol_zero_m_s}`
        : t.id.startsWith('16.a') ? `estol=${m.estolou} αmax=${m.alfa_max_graus} perda=${m.perda_altitude_max_m} φmax=${m.phi_max_graus} n=${m.n_min}..${m.n_max} CLmax=${m.CL_asa_max} rec=${rr?.perda_altitude_ate_vz_zero_m}m/${rr?.duracao_s}s chao=${rr?.abortado_a_30m_do_chao}`
          : `perda=${m.perda_altitude_ate_recuperar_m} tmin=${m.t_perda_maxima_s} tvolta=${m.t_volta_1m_s} αmax=${m.alfa_max_graus} estol=${m.estolou} n=${m.n_min}..${m.n_max} φ=${m.phi_max_graus} emerg=${m.pouso_emergencia_iniciado_s} lim=${m.tempo_bateria_limitada_s}`;
      console.log(`${t.aprovado ? 'OK ' : 'REP'} ${t.id} ${resumo}`);
    }
  }
  const ruins = auditorias.filter((a) => a.nan || a.omega_max > 20);
  console.log(`\nauditorias: ${auditorias.length}, problemas: ${ruins.map((a) => a.nome).join('; ') || 'nenhum'}; ${(Date.now() - t0) / 1000} s`);
}
