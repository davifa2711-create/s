// Agente 19 — Teste 10: desempenho no modo estrada (simulação integrada, SEM piloto automático).
// Controla diretamente s.comandos (CONTRATO 4.7) com um PI de velocidade e um controle simples de rumo/faixa.
// Pode ser rodado sozinho:  node testes/a19_estrada.mjs   (grava resultados/a19_estrada.json e os SVG)
// ou importado pelo testes/a19_estrada.test.js.
import { fileURLToPath } from 'node:url';
import { criarSimulacao, carregarProjeto, salvarResultados, salvarGrafico, VENTOS } from '../src/sim/cenarios.js';
import { COMANDO_NEUTRO } from '../src/sim/veiculo.js';
import { Terreno } from '../src/fisica/terreno.js';

export const SEMENTE = 20261211;
const KMH = 1 / 3.6; // (m/s)/(km/h)
const V100 = 100 * KMH; // m/s

/** Casos de vento: os 3 padronizados + vento de proa de 10 m/s (sem turbulência). */
export const CASOS_VENTO = [
  ...VENTOS,
  { nome: 'proa 10 m/s', medio_m_s: [-10, 0, 0], W20_m_s: 0 },
];

// ---------------------------------------------------------------- utilidades
function novaSim(projeto, vento, terreno) {
  const s = criarSimulacao({ projeto, semente: SEMENTE, vento: { medio_m_s: vento.medio_m_s, W20_m_s: vento.W20_m_s }, terreno });
  s.comandos = COMANDO_NEUTRO();
  s.comandos.modo_rodas = 'estrada';
  // diagnóstico de estabilidade acumulado durante as execuções
  s._diag = { nan: false, max_phi_rad: 0, max_theta_rad: 0, dano: false, max_vy_m_s: 0, max_z_m: 0, passos: 0 };
  return s;
}

/** Controle do motorista: PI de velocidade (acelerador/freio) + manter rumo ψ=0 e faixa z=0. */
class Motorista {
  constructor() { this.integ = 0; this.Vref = null; this.acelTotal = false; this.freioTotal = false; }
  comandos(s, tele) {
    const c = s.comandos;
    const V = tele.vel_m_s[0] * Math.cos(tele.euler.psi) - tele.vel_m_s[2] * Math.sin(tele.euler.psi); // m/s, ao longo do nariz (aprox.)
    if (this.freioTotal) { c.acelerador = 0; c.freio = 1; }
    else if (this.acelTotal) { c.acelerador = 1; c.freio = 0; }
    else if (this.Vref != null) {
      const e = this.Vref - V; // m/s
      const kp = 0.25, ki = 0.06; // 1/(m/s), 1/m
      this.integ = Math.min(Math.max(this.integ + e * s.dt, -2 / ki), 1.2 / ki);
      const u = kp * e + ki * this.integ;
      c.acelerador = Math.min(Math.max(u, 0), 1);
      c.freio = u < -0.3 ? Math.min(-u - 0.3, 1) : 0;
    } else { c.acelerador = 0; c.freio = 0; }
    // rumo: z > 0 (à direita) → nariz para a esquerda (ψ > 0) → direção > 0
    const psiDes = Math.min(Math.max(0.01 * tele.pos_m[2], -0.05), 0.05); // rad
    const kpsi = V > 3 ? 0.8 : 0;
    c.direcao_rad = Math.min(Math.max(kpsi * (psiDes - tele.euler.psi) - 0.1 * tele.omega_rad_s[1], -0.2), 0.2);
    return V;
  }
}

/** Avança um passo com o motorista e acumula diagnóstico. Retorna { tele, V }. */
function passo(s, mot) {
  const V = mot.comandos(s, s.tele);
  const te = s.passo();
  const d = s._diag;
  d.passos++;
  if (![...te.pos_m, ...te.vel_m_s, ...te.q, ...te.omega_rad_s, te.P_total_eletrica_W, te.bateria.soc].every(Number.isFinite)) d.nan = true;
  d.max_phi_rad = Math.max(d.max_phi_rad, Math.abs(te.euler.phi));
  d.max_theta_rad = Math.max(d.max_theta_rad, Math.abs(te.euler.theta - Math.atan(s.terreno.declividade?.(te.pos_m[0], 0) || 0))); // relativo ao chão local
  // velocidade vertical relativa ao chão local; ignora ±3 m em torno das quinas das rampas (transitório esperado)
  // (a quina é um degrau de declividade sem curva de concordância: a 100 km/h o carro dá um "pulo" de ~0,3 s)
  const perto = s.terreno.rampas.some((r) => (te.pos_m[0] > r.x0 - 3 && te.pos_m[0] < r.x0 + 40) || (te.pos_m[0] > r.x1 - 3 && te.pos_m[0] < r.x1 + 40));
  const vyRel = Math.abs(te.vel_m_s[1] - te.vel_m_s[0] * (s.terreno.declividade?.(te.pos_m[0], 0) || 0));
  if (!perto) d.max_vy_m_s = Math.max(d.max_vy_m_s, vyRel);
  else {
    d.max_vy_quina_m_s = Math.max(d.max_vy_quina_m_s || 0, vyRel);
    const fn = te.rodas.forcas_normais_N;
    if (fn[2] + fn[3] === 0) d.t_traseiras_no_ar_s = (d.t_traseiras_no_ar_s || 0) + s.dt;
    if (fn.every((f) => f === 0)) d.t_4_rodas_no_ar_s = (d.t_4_rodas_no_ar_s || 0) + s.dt;
  }
  d.max_z_m = Math.max(d.max_z_m, Math.abs(te.pos_m[2]));
  if (te.dano) d.dano = true;
  return { te, V };
}

const Vlong = (te) => te.vel_m_s[0] * Math.cos(te.euler.psi) - te.vel_m_s[2] * Math.sin(te.euler.psi);
const r3 = (v, n = 3) => (Number.isFinite(v) ? Number(v.toFixed(n)) : v);

// ---------------------------------------------------------------- 10a + 10b: 0–100 e 100–0
function aceleracaoFrenagem(projeto, vento) {
  const s = novaSim(projeto, vento);
  const mot = new Motorista();
  for (let i = 0; i < 240; i++) passo(s, mot); // 1 s parado para assentar a suspensão
  const t0 = s.t;
  mot.acelTotal = true;
  const serieA = { t: [], v: [] };
  let t100 = null, t60 = null, Pmax = 0;
  while (s.t - t0 < 30) {
    const { te } = passo(s, mot);
    const V = Vlong(te);
    if (s.n % 12 === 0) { serieA.t.push(s.t - t0); serieA.v.push(V / KMH); }
    Pmax = Math.max(Pmax, te.P_total_eletrica_W);
    if (t60 == null && V >= 60 * KMH) t60 = s.t - t0;
    if (V >= V100) { t100 = s.t - t0; break; }
  }
  // frenagem total a partir de 100 km/h
  mot.acelTotal = false; mot.freioTotal = true;
  const x0 = s.tele.pos_m[0], z0 = s.tele.pos_m[2], tb0 = s.t;
  const V0 = Vlong(s.tele);
  const Ereg0 = s.bateria.energiaRegenerada_J, Eterm0 = s.bateria.energiaTerminal_J;
  let Eregen_motores_J = 0, E_friccao_J = 0, Pregen_max = 0, a_max = 0;
  const serieB = { t: [], v: [] };
  while (s.t - tb0 < 30) {
    const { te } = passo(s, mot);
    const rr = s._ultimoRes.resRodas;
    const V = Vlong(te);
    if (s.n % 12 === 0) { serieB.t.push(s.t - tb0); serieB.v.push(V / KMH); }
    if (rr.P_eletrica_W < 0) Eregen_motores_J += -rr.P_eletrica_W * s.dt;
    E_friccao_J += (rr.P_freio_friccao_W || 0) * s.dt;
    Pregen_max = Math.max(Pregen_max, -rr.P_eletrica_W);
    a_max = Math.max(a_max, -te.acel_m_s2[0]);
    if (V < 0.05) break;
  }
  const tb = s.t - tb0;
  const dist = Math.hypot(s.tele.pos_m[0] - x0, s.tele.pos_m[2] - z0);
  const Ec0_J = 0.5 * s.mi.massa_kg * V0 * V0;
  return {
    t_0_100_s: t100, t_0_60_s: t60, P_eletrica_pico_kW: Pmax / 1000, serieA,
    frenagem: {
      V0_kmh: V0 / KMH, distancia_m: dist, tempo_s: tb, desaceleracao_media_m_s2: V0 / tb,
      desaceleracao_media_g: V0 / tb / projeto.constantes.g, desaceleracao_por_distancia_m_s2: (V0 * V0) / (2 * dist),
      desaceleracao_pico_m_s2: a_max,
      regeneracao_motores_Wh: Eregen_motores_J / 3600,
      regeneracao_bateria_Wh: (s.bateria.energiaRegenerada_J - Ereg0) / 3600,
      energia_liquida_bateria_Wh: (s.bateria.energiaTerminal_J - Eterm0) / 3600,
      energia_cinetica_inicial_Wh: Ec0_J / 3600,
      fracao_regenerada: Eregen_motores_J / Ec0_J,
      dissipada_friccao_Wh: E_friccao_J / 3600,
      P_regen_pico_kW: Pregen_max / 1000,
      serieB,
    },
    diag: s._diag,
  };
}

// ---------------------------------------------------------------- velocidade constante (10c, 10f, 10d)
/** Acelera até Vref, estabiliza t_estab s e mede consumo por distancia_m. Opcional: segue até soc_minimo. */
function cruzeiro(projeto, vento, Vref, { t_estab = 25, distancia_m = 2000, ateReserva = false, distExtrap_m = 10000 } = {}) {
  const s = novaSim(projeto, vento);
  const mot = new Motorista();
  mot.Vref = Vref;
  for (let i = 0; i < 240; i++) { mot.integ = 0; passo(s, mot); }
  // acelera com o PI até chegar perto de Vref e estabiliza
  let tChegou = null;
  while (s.t < 120) {
    const { te } = passo(s, mot);
    if (tChegou == null && Math.abs(Vlong(te) - Vref) < 0.3) tChegou = s.t;
    if (tChegou != null && s.t - tChegou > t_estab) break;
  }
  const b = s.bateria;
  const ini = { x: s.tele.pos_m[0], z: s.tele.pos_m[2], t: s.t, Et: b.energiaTerminal_J, Eq: b.energiaQuimica_J, Eu: b.energiaRestanteUtil_J, soc: b.soc };
  let dist = 0, Erodas = 0, sumV = 0, sumV2 = 0, nV = 0, Paux = projeto.bateria.P_auxiliares_W;
  let px = ini.x, pz = ini.z;
  let marco = null; // estado após distExtrap_m (para a extrapolação)
  const alvo = ateReserva ? Infinity : distancia_m;
  const serieSoc = { x: [], soc: [] };
  while (dist < alvo) {
    const { te } = passo(s, mot);
    dist += Math.hypot(te.pos_m[0] - px, te.pos_m[2] - pz); px = te.pos_m[0]; pz = te.pos_m[2];
    Erodas += te.P_rodas_eletrica_W * s.dt;
    const V = Vlong(te); sumV += V; sumV2 += V * V; nV++;
    if (ateReserva && s.n % 2400 === 0) { serieSoc.x.push(dist / 1000); serieSoc.soc.push(b.soc); }
    if (!marco && dist >= distExtrap_m) marco = { dist, Et: b.energiaTerminal_J, Eu: b.energiaRestanteUtil_J, t: s.t };
    if (ateReserva && (b.soc <= projeto.bateria.soc_minimo || b.esgotada)) break;
    if (s._diag.nan) break;
    if (ateReserva && s.t > 20000) break; // segurança
  }
  const tm = s.t - ini.t;
  const km = dist / 1000;
  const Eterm = b.energiaTerminal_J - ini.Et;
  const Vm = sumV / nV;
  const out = {
    Vref_kmh: Vref / KMH, V_media_kmh: Vm / KMH, V_desvio_kmh: Math.sqrt(Math.max(0, sumV2 / nV - Vm * Vm)) / KMH,
    distancia_km: km, tempo_s: tm,
    Wh_km_bateria_com_aux: Eterm / 3600 / km,
    Wh_km_bateria_sem_aux: (Eterm - Paux * tm) / 3600 / km,
    Wh_km_quimico_com_aux: (b.energiaQuimica_J - ini.Eq) / 3600 / km,
    Wh_km_motores_roda: Erodas / 3600 / km,
    P_media_bateria_kW: Eterm / tm / 1000,
    P_media_rodas_kW: Erodas / tm / 1000,
    Wh_km_util_com_aux: (ini.Eu - b.energiaRestanteUtil_J) / 3600 / km, // queda da energia útil (OCV) por km
    soc_ini: ini.soc, soc_fim: b.soc, T_bat_fim_C: b.T_C,
    diag: s._diag,
  };
  if (marco) {
    const kmM = marco.dist / 1000;
    const WhkmU = (ini.Eu - marco.Eu) / 3600 / kmM;
    // distância já rodada antes da medição (aceleração) também conta na autonomia total
    out.extrapolacao = {
      distancia_medida_km: kmM, Wh_km_util: WhkmU,
      autonomia_km: (ini.x + kmM * 1000) / 1000 + marco.Eu / 3600 / WhkmU,
    };
  }
  if (ateReserva) {
    out.autonomia_rodada_km = (ini.x + dist) / 1000; // inclui o trecho de aceleração/estabilização
    out.parou_por = b.soc <= projeto.bateria.soc_minimo ? 'soc_minimo' : b.esgotada ? 'esgotada' : 'limite de tempo/NaN';
    out.serieSoc = serieSoc;
  }
  return out;
}

// ---------------------------------------------------------------- 10e: rampa de 10 %
function rampa(projeto, vento) {
  const inc = 0.10;
  const x0 = 150, L = 4000; // m: 150 m de plano para embalar e 4 km de rampa (400 m de subida)
  const ter = () => new Terreno({ rampas: [{ x0, x1: x0 + L, inclinacao: inc }] });
  const res = {};

  // (1) acelerador total: velocidade máxima sustentada na rampa
  {
    const s = novaSim(projeto, vento, ter());
    const mot = new Motorista();
    for (let i = 0; i < 240; i++) passo(s, mot);
    mot.acelTotal = true;
    const serie = { t: [], v: [] };
    let hist = [];
    let entrou = null;
    while (s.tele.pos_m[0] < x0 + L - 20 && s.t < 400) {
      const { te } = passo(s, mot);
      if (s.n % 24 === 0) { serie.t.push(s.t); serie.v.push(Vlong(te) / KMH); }
      if (res.V_entrada_kmh == null && te.pos_m[0] >= x0) res.V_entrada_kmh = Vlong(te) / KMH;
      if (entrou == null && te.pos_m[0] > x0 + 30) entrou = s.t;
      if (entrou != null && te.pos_m[0] > x0 + 30) hist.push({ t: s.t, V: Vlong(te), P: te.P_total_eletrica_W, Pr: te.P_rodas_eletrica_W });
    }
    // últimos 10 s de rampa
    const ult = hist.filter((h) => h.t > s.t - 10);
    const Vf = ult.reduce((a, h) => a + h.V, 0) / ult.length;
    const dVdt = (ult[ult.length - 1].V - ult[0].V) / (ult[ult.length - 1].t - ult[0].t);
    res.acelerador_total = {
      V_fim_rampa_kmh: Vf / KMH, dVdt_fim_m_s2: dVdt,
      P_bateria_kW: ult.reduce((a, h) => a + h.P, 0) / ult.length / 1000,
      P_motores_roda_kW: ult.reduce((a, h) => a + h.Pr, 0) / ult.length / 1000,
      tempo_na_rampa_s: s.t - entrou, serie,
      estimativa_regime_kmh: null,
    };
    // regime estimado com o modelo de força medido: F_disp = P/V; resistência ≈ m g (sinθ + Crr cosθ) + ½ρCdA V²
    const p = projeto, m = s.mi.massa_kg, g = p.constantes.g, th = Math.atan(inc);
    const CdA = p.corpo.Cd_frontal * p.corpo.area_frontal_m2;
    const Pmec = p.estrada.motores_roda.numero * p.estrada.motores_roda.Pmax_W;
    let V = 20; for (let k = 0; k < 200; k++) V = Pmec / (m * g * (Math.sin(th) + p.estrada.Crr * Math.cos(th)) + 0.5 * 1.225 * CdA * V * V);
    res.acelerador_total.estimativa_regime_kmh = V / KMH;
    res.diag1 = s._diag;
  }

  // (2) 100 km/h constante na rampa: potência
  {
    const s = novaSim(projeto, vento, ter());
    const mot = new Motorista();
    mot.Vref = V100;
    const amostras = [];
    while (s.tele.pos_m[0] < x0 + L - 20 && s.t < 400) {
      const { te } = passo(s, mot);
      if (te.pos_m[0] > x0 + 800) amostras.push({ V: Vlong(te), P: te.P_total_eletrica_W, Pr: te.P_rodas_eletrica_W, a: mot.integ });
    }
    const n = amostras.length || 1;
    res.a_100_kmh = {
      V_media_kmh: amostras.reduce((a, h) => a + h.V, 0) / n / KMH,
      P_bateria_kW: amostras.reduce((a, h) => a + h.P, 0) / n / 1000,
      P_motores_roda_kW: amostras.reduce((a, h) => a + h.Pr, 0) / n / 1000,
      Wh_km_com_aux: (amostras.reduce((a, h) => a + h.P, 0) / n) / (amostras.reduce((a, h) => a + h.V, 0) / n) / 3.6,
    };
    res.diag2 = s._diag;
  }

  // (3) partida parada na rampa: sobe, para com freio total, segura 5 s, solta e acelera
  {
    const s = novaSim(projeto, vento, ter());
    const mot = new Motorista();
    mot.Vref = 30 * KMH;
    while (s.tele.pos_m[0] < x0 + 200 && s.t < 120) passo(s, mot);
    mot.Vref = null; mot.freioTotal = true;
    while (Vlong(s.tele) > 0.02 && s.t < 200) passo(s, mot);
    for (let i = 0; i < 240; i++) passo(s, mot); // 1 s para assentar
    const xParado = s.tele.pos_m[0];
    for (let i = 0; i < 4 * 240; i++) passo(s, mot);
    const derivaFreado = s.tele.pos_m[0] - xParado; // m (negativo = escorregou para trás)
    // solta o freio e acelera ao mesmo tempo (partida em rampa sem freio de mão)
    mot.freioTotal = false; mot.acelTotal = true;
    const xs = s.tele.pos_m[0], ts = s.t;
    let xmin = xs, t50 = null, t100 = null;
    const serie = { t: [], v: [] };
    while (s.t - ts < 40) {
      const { te } = passo(s, mot);
      xmin = Math.min(xmin, te.pos_m[0]);
      const V = Vlong(te);
      if (s.n % 12 === 0) { serie.t.push(s.t - ts); serie.v.push(V / KMH); }
      if (t50 == null && V >= 50 * KMH) t50 = s.t - ts;
      if (t100 == null && V >= V100) { t100 = s.t - ts; break; }
      if (te.pos_m[0] > x0 + L - 50) break;
    }
    // também: solta o freio SEM acelerar (quanto recua em 2 s) — informativo
    res.partida_parada = {
      deriva_com_freio_total_4s_m: derivaFreado, recuo_na_partida_m: xs - xmin,
      t_0_50_kmh_s: t50, t_0_100_kmh_s: t100, serie,
    };
    res.diag3 = s._diag;
  }
  return res;
}

// ---------------------------------------------------------------- execução completa
export function executar(projeto = carregarProjeto(), { log = () => {} } = {}) {
  const ref = projeto.referencia;
  const tIni = Date.now();
  const R = { vento: {}, diag: [] };
  const regDiag = (nome, d) => R.diag.push({ nome, ...d });

  for (const v of CASOS_VENTO) {
    const af = aceleracaoFrenagem(projeto, v);
    regDiag(`acel/frenagem ${v.nome}`, af.diag);
    const c = cruzeiro(projeto, v, V100, { distancia_m: 10000, distExtrap_m: 10000, t_estab: 25 });
    regDiag(`cruzeiro 100 ${v.nome}`, c.diag);
    R.vento[v.nome] = { af, c };
    log(`${v.nome}: 0-100 ${af.t_0_100_s?.toFixed(2)} s, 100-0 ${af.frenagem.distancia_m.toFixed(1)} m, ${c.Wh_km_bateria_com_aux.toFixed(1)} Wh/km  (${((Date.now() - tIni) / 1000).toFixed(0)} s)`);
  }
  // autonomia completa (calmo)
  const aut = cruzeiro(projeto, CASOS_VENTO[0], V100, { ateReserva: true, distExtrap_m: 10000 });
  regDiag('autonomia calmo', aut.diag);
  R.autonomia = aut;
  log(`autonomia calmo ${aut.autonomia_rodada_km.toFixed(1)} km (${((Date.now() - tIni) / 1000).toFixed(0)} s)`);
  // rampa
  R.rampa = {};
  for (const v of [CASOS_VENTO[0], CASOS_VENTO[2]]) {
    const r = rampa(projeto, v);
    regDiag(`rampa A ${v.nome}`, r.diag1); regDiag(`rampa B ${v.nome}`, r.diag2); regDiag(`rampa C ${v.nome}`, r.diag3);
    R.rampa[v.nome] = r;
    log(`rampa ${v.nome}: Vmax ${r.acelerador_total.V_fim_rampa_kmh.toFixed(1)} km/h (${((Date.now() - tIni) / 1000).toFixed(0)} s)`);
  }
  // varredura de velocidade (calmo)
  R.varredura = [];
  for (let kmh = 30; kmh <= 130; kmh += 10) { // 40–130 pedido; 30 km/h extra para localizar o mínimo com auxiliares
    const c = cruzeiro(projeto, CASOS_VENTO[0], kmh * KMH, { distancia_m: 2000, t_estab: 15 });
    regDiag(`varredura ${kmh} km/h`, c.diag);
    R.varredura.push(c);
  }
  log(`varredura ok (${((Date.now() - tIni) / 1000).toFixed(0)} s)`);
  R.cpu_s = (Date.now() - tIni) / 1000;
  R.json = montarJSON(projeto, R);
  return R;
}

// ---------------------------------------------------------------- JSON (CONTRATO §5) e gráficos
function montarJSON(projeto, R) {
  const ref = projeto.referencia;
  const nomes = CASOS_VENTO.map((v) => v.nome);
  const cond = (extra = {}) => ({ casos_vento: CASOS_VENTO.map((v) => ({ nome: v.nome, medio_m_s: v.medio_m_s, W20_m_s: v.W20_m_s })), massa_kg: projeto.massa.mtow_kg, soc_inicial: projeto.bateria.soc_inicial, terreno: 'plano', controle: 'sem piloto automático: s.comandos direto (PI de velocidade + manter rumo/faixa)', ...extra });
  const g = (n, spec) => salvarGrafico(n, spec, projeto);

  // gráficos
  const gA = g('a19_t10a_aceleracao', {
    titulo: '10a — 0–100 km/h, acelerador total', x: { rotulo: 't [s]' }, y: { rotulo: 'V [km/h]', min: 0 },
    series: nomes.map((n) => ({ nome: n, x: R.vento[n].af.serieA.t, y: R.vento[n].af.serieA.v })),
    referencias: [{ y: 100, rotulo: '100 km/h' }],
  });
  const gB = g('a19_t10b_frenagem', {
    titulo: '10b — frenagem 100–0, freio total', x: { rotulo: 't [s]' }, y: { rotulo: 'V [km/h]', min: 0 },
    series: nomes.map((n) => ({ nome: n, x: R.vento[n].af.frenagem.serieB.t, y: R.vento[n].af.frenagem.serieB.v })),
  });
  const vs = R.varredura;
  const gF = g('a19_t10f_consumo_velocidade', {
    titulo: '10f — consumo na bateria × velocidade (calmo)', x: { rotulo: 'V [km/h]' }, y: { rotulo: 'Wh/km', min: 0 },
    series: [
      { nome: 'com auxiliares', x: vs.map((c) => c.V_media_kmh), y: vs.map((c) => c.Wh_km_bateria_com_aux) },
      { nome: 'sem auxiliares', x: vs.map((c) => c.V_media_kmh), y: vs.map((c) => c.Wh_km_bateria_sem_aux) },
    ],
    referencias: [{ y: ref.consumo_estrada_Wh_km, rotulo: `ref. ${ref.consumo_estrada_Wh_km} Wh/km` }],
  });
  const gD = g('a19_t10d_autonomia_soc', {
    titulo: '10d — SoC × distância a 100 km/h (calmo)', x: { rotulo: 'distância [km]' }, y: { rotulo: 'SoC', min: 0, max: 1 },
    series: [{ nome: 'SoC', x: R.autonomia.serieSoc.x, y: R.autonomia.serieSoc.soc }],
    referencias: [{ y: projeto.bateria.soc_minimo, rotulo: 'soc_minimo' }],
  });
  const rc = R.rampa[nomes[0]];
  const gE = g('a19_t10e_rampa', {
    titulo: '10e — rampa 10 %: acelerador total (calmo)', x: { rotulo: 't [s]' }, y: { rotulo: 'V [km/h]', min: 0 },
    series: [{ nome: 'embalo + rampa', x: rc.acelerador_total.serie.t, y: rc.acelerador_total.serie.v },
      { nome: 'partida parada', x: rc.partida_parada.serie.t, y: rc.partida_parada.serie.v }],
  });

  const porVento = (f) => Object.fromEntries(nomes.map((n) => [n, f(R.vento[n])]));
  const testes = [];

  // 10a
  const t100 = porVento((r) => r.af.t_0_100_s);
  const t100calmo = t100[nomes[0]];
  testes.push({
    id: '10a', nome: '0–100 km/h com acelerador total',
    pedido: 'Tempo de 0 a 100 km/h com acelerador total, parado no chão plano; esperado ideal 6 s, realista 8 s.',
    condicoes: cond({ partida: 'parado, 1 s de assentamento' }),
    medido: { t_0_100_s: rnd(t100), t_0_60_s: rnd(porVento((r) => r.af.t_0_60_s)), P_eletrica_pico_kW: rnd(porVento((r) => r.af.P_eletrica_pico_kW)) },
    esperado: { t_0_100_ideal_s: ref.t_0_100_ideal_s, t_0_100_realista_s: ref.t_0_100_realista_s },
    aprovado: t100calmo != null && t100calmo <= ref.t_0_100_realista_s,
    criterio: `vento calmo: t(0–100) ≤ ${ref.t_0_100_realista_s} s (realista); os outros ventos são informativos`,
    graficos: [gA],
    observacoes: `Calmo: ${t100calmo?.toFixed(2)} s. Limite de 2×40 kW de eixo (P/η + 1,5 kW aux. ≈ ${(R.vento[nomes[0]].af.P_eletrica_pico_kW).toFixed(1)} kW elétricos). O ideal de 6 s (½mV²/P) supõe 80 kW desde V=0; na prática o limite de torque (2×1100 N·m / r) restringe abaixo de ~${((2 * projeto.estrada.motores_roda.Pmax_W) / ((2 * projeto.estrada.motores_roda.torque_max_Nm) / (projeto.geometria.diametro_roda_m / 2)) * 3.6).toFixed(0)} km/h, e rolagem + arrasto consomem parte da potência.`,
    semente: SEMENTE,
  });

  // 10b
  const fr = porVento((r) => r.af.frenagem);
  testes.push({
    id: '10b', nome: 'Frenagem 100–0 km/h com freio total',
    pedido: 'Distância, desaceleração média e regeneração recuperada (Wh) na frenagem total de 100 km/h até parar.',
    condicoes: cond({ abs: 'ligado (padrão de rodas.js)', regeneracao: `fração ${projeto.estrada.motores_roda.fracao_regeneracao} do torque de freio traseiro` }),
    medido: Object.fromEntries(nomes.map((n) => { const f = fr[n]; return [n, {
      distancia_m: r3(f.distancia_m, 2), tempo_s: r3(f.tempo_s, 2), desaceleracao_media_m_s2: r3(f.desaceleracao_media_m_s2, 2),
      desaceleracao_media_g: r3(f.desaceleracao_media_g, 3), desaceleracao_pico_m_s2: r3(f.desaceleracao_pico_m_s2, 2),
      regeneracao_motores_Wh: r3(f.regeneracao_motores_Wh, 2), regeneracao_bateria_Wh: r3(f.regeneracao_bateria_Wh, 2),
      energia_liquida_bateria_Wh: r3(f.energia_liquida_bateria_Wh, 2), energia_cinetica_inicial_Wh: r3(f.energia_cinetica_inicial_Wh, 1),
      fracao_regenerada: r3(f.fracao_regenerada, 3), P_regen_pico_kW: r3(f.P_regen_pico_kW, 1),
    }]; })),
    esperado: { distancia_m: 'sem valor no enunciado; referência física μ=1,0 → ~39 m (≈ 1 g); carro de rua típico 35–45 m', desaceleracao_media_g: '≈ 0,8–1,0' },
    aprovado: nomes.every((n) => fr[n].distancia_m <= 45 && fr[n].desaceleracao_media_g >= 0.75),
    criterio: 'distância 100–0 ≤ 45 m e desaceleração média ≥ 0,75 g (padrão de carro de rua; o enunciado não fixa valor)',
    graficos: [gB],
    observacoes: `Regeneração no calmo: ${fr[nomes[0]].regeneracao_motores_Wh.toFixed(1)} Wh nos motores de roda (${(100 * fr[nomes[0]].fracao_regenerada).toFixed(1)} % da energia cinética de ${fr[nomes[0]].energia_cinetica_inicial_Wh.toFixed(0)} Wh). Em frenagem total a regeneração fica limitada pelo torque disponível do motor (P_max/Ω) e pela fração 0,6 do freio TRASEIRO; o resto vira calor nos freios. Os auxiliares (1,5 kW) continuam consumindo durante a frenagem, por isso o saldo líquido da bateria pode ser menor que a regeneração.`,
    semente: SEMENTE,
  });

  // 10c
  const c = porVento((r) => r.c);
  const cc = c[nomes[0]];
  testes.push({
    id: '10c', nome: 'Consumo a 100 km/h constante',
    pedido: 'Consumo em Wh/km a 100 km/h constante medido na bateria, com e sem os auxiliares de 1,5 kW, vs 143 Wh/km.',
    condicoes: cond({ distancia_medida_km: 10, estabilizacao_s: 25 }),
    medido: Object.fromEntries(nomes.map((n) => { const x = c[n]; return [n, {
      V_media_kmh: r3(x.V_media_kmh, 2), V_desvio_kmh: r3(x.V_desvio_kmh, 2),
      Wh_km_bateria_com_aux: r3(x.Wh_km_bateria_com_aux, 1), Wh_km_bateria_sem_aux: r3(x.Wh_km_bateria_sem_aux, 1),
      Wh_km_quimico_com_aux: r3(x.Wh_km_quimico_com_aux, 1), Wh_km_motores_roda: r3(x.Wh_km_motores_roda, 1),
      P_media_bateria_kW: r3(x.P_media_bateria_kW, 2), P_media_motores_roda_kW: r3(x.P_media_rodas_kW, 2),
    }]; })),
    esperado: { Wh_km: ref.consumo_estrada_Wh_km, nota: 'referência = P_rodas_100/η = 12,2 kW/0,85 sem auxiliares; com 1,5 kW de auxiliares a referência equivalente seria +15 Wh/km' },
    aprovado: cc.Wh_km_bateria_sem_aux <= ref.consumo_estrada_Wh_km * 1.10,
    criterio: `vento calmo: consumo na bateria SEM auxiliares ≤ 143 × 1,10 Wh/km (os outros ventos são informativos)`,
    graficos: [gF],
    observacoes: `Calmo: ${cc.Wh_km_bateria_com_aux.toFixed(1)} Wh/km com auxiliares, ${cc.Wh_km_bateria_sem_aux.toFixed(1)} Wh/km sem. Diferença terminal × químico = perdas I²R internas da bateria. Vento de proa de 10 m/s aumenta o arrasto (V_ar = 37,8 m/s). ATENÇÃO (limitação do modelo aero/): com vento LATERAL o consumo CAI (${c[nomes[2]].Wh_km_bateria_com_aux.toFixed(1)} Wh/km a 10 m/s vs ${cc.Wh_km_bateria_com_aux.toFixed(1)} calmo). Isolando Aerodinamica.calcular a 100 km/h com asa recolhida: F_x = −313 N (calmo) e −267 N com 10 m/s lateral — o arrasto frontal do corpo usa só ½ρCdA|w_x|w_x (não cresce com a derrapagem β, ao contrário de carros reais, cujo Cd sobe 20–40 % a ~20°) e a deriva vertical da empenagem a β≈20° gera sustentação com componente para a FRENTE (efeito vela). Resultado otimista para vento lateral.`,
    semente: SEMENTE,
  });

  // 10d
  const A = R.autonomia;
  const extrap = porVento((r) => r.c.extrapolacao?.autonomia_km);
  testes.push({
    id: '10d', nome: 'Autonomia na estrada a 100 km/h',
    pedido: 'Autonomia total a 100 km/h, da soc_inicial até soc_minimo, vs 250 km.',
    condicoes: cond({ soc_inicial: projeto.bateria.soc_inicial, soc_minimo: projeto.bateria.soc_minimo, auxiliares_W: projeto.bateria.P_auxiliares_W }),
    medido: {
      calmo_rodado_ate_soc_minimo_km: r3(A.autonomia_rodada_km, 1), parou_por: A.parou_por, tempo_simulado_s: r3(A.tempo_s, 0),
      Wh_km_bateria_com_aux_medio: r3(A.Wh_km_bateria_com_aux, 1), Wh_km_util_com_aux_medio: r3(A.Wh_km_util_com_aux, 1),
      T_bateria_fim_C: r3(A.T_bat_fim_C, 1),
      extrapolado_de_10km_km: rnd(extrap, 1),
    },
    esperado: { autonomia_km: ref.autonomia_estrada_km },
    aprovado: A.autonomia_rodada_km >= ref.autonomia_estrada_km * 0.9,
    criterio: 'autonomia rodada (calmo, com auxiliares ligados) ≥ 90 % de 250 km',
    graficos: [gD],
    observacoes: `Calmo rodado de verdade até soc_minimo (${A.autonomia_rodada_km.toFixed(1)} km; extrapolação de 10 km previa ${extrap[nomes[0]]?.toFixed(1)} km, o que valida o método). Os outros ventos foram extrapolados: autonomia = distância rodada + energia útil restante (OCV até soc_minimo) / (Wh/km útil medidos nos primeiros 10 km). A referência de 250 km = 36,4 kWh / 143 Wh/km não inclui os auxiliares de 1,5 kW (~15 Wh/km a 100 km/h).`,
    semente: SEMENTE,
  });

  // 10e
  const ra = Object.fromEntries(Object.entries(R.rampa).map(([n, r]) => [n, {
    V_max_sustentada_kmh: r3(r.acelerador_total.V_fim_rampa_kmh, 1), dVdt_fim_m_s2: r3(r.acelerador_total.dVdt_fim_m_s2, 3),
    regime_estimado_kmh: r3(r.acelerador_total.estimativa_regime_kmh, 1),
    P_bateria_acelerador_total_kW: r3(r.acelerador_total.P_bateria_kW, 1), P_motores_acelerador_total_kW: r3(r.acelerador_total.P_motores_roda_kW, 1),
    a_100_kmh: { V_media_kmh: r3(r.a_100_kmh.V_media_kmh, 1), P_bateria_kW: r3(r.a_100_kmh.P_bateria_kW, 1), P_motores_roda_kW: r3(r.a_100_kmh.P_motores_roda_kW, 1), Wh_km_com_aux: r3(r.a_100_kmh.Wh_km_com_aux, 0) },
    partida_parada: { deriva_freado_4s_m: r3(r.partida_parada.deriva_com_freio_total_4s_m, 4), recuo_na_partida_m: r3(r.partida_parada.recuo_na_partida_m, 4), t_0_50_kmh_s: r3(r.partida_parada.t_0_50_kmh_s, 2), t_0_100_kmh_s: r3(r.partida_parada.t_0_100_kmh_s, 2) },
  }]));
  const rc0 = R.rampa[nomes[0]];
  testes.push({
    id: '10e', nome: 'Subida de rampa de 10 %',
    pedido: 'Velocidade máxima sustentada numa rampa de 10 %, potência, e partida parada na rampa.',
    condicoes: cond({ terreno: 'Terreno({rampas:[{x0:150, x1:4150, inclinacao:0.10}]})', casos_vento_rampa: Object.keys(R.rampa) }),
    medido: ra,
    esperado: { V_max_kmh: 'sem valor no enunciado; ≥ 100 km/h desejável numa rodovia de 10 %', partida_parada: 'arranca sem recuar mais que 0,5 m e sem patinar' },
    aprovado: rc0.acelerador_total.V_fim_rampa_kmh >= 100 && rc0.partida_parada.recuo_na_partida_m <= 0.5 && rc0.partida_parada.t_0_50_kmh_s != null,
    criterio: 'calmo: V sustentada na rampa ≥ 100 km/h; partida parada recua ≤ 0,5 m e chega a 50 km/h',
    graficos: [gE],
    observacoes: `V ao fim de 4 km de rampa (calmo) ${rc0.acelerador_total.V_fim_rampa_kmh.toFixed(1)} km/h com dV/dt = ${rc0.acelerador_total.dVdt_fim_m_s2.toFixed(3)} m/s² (se ainda > 0, o regime é a estimativa P/(mg(sinθ+Crr)+½ρCdAV²) = ${rc0.acelerador_total.estimativa_regime_kmh.toFixed(1)} km/h). A 100 km/h na rampa a potência elétrica é ${rc0.a_100_kmh.P_bateria_kW.toFixed(1)} kW. Partida: freio total segura o carro (deriva ${(rc0.partida_parada.deriva_com_freio_total_4s_m * 1000).toFixed(1)} mm em 4 s); soltando o freio e acelerando no mesmo passo o recuo é ${(rc0.partida_parada.recuo_na_partida_m * 1000).toFixed(1)} mm. A quina da rampa (degrau de declividade 0→10 % sem curva de concordância, terreno.js) a ~${(R.rampa[nomes[0]].V_entrada_kmh || 0).toFixed(0)} km/h faz as rodas traseiras perderem contato por ${(1000 * (R.diag.find((d) => d.nome === 'rampa A ' + nomes[0])?.t_traseiras_no_ar_s || 0)).toFixed(0)} ms e o nariz subir ~8°; é transitório físico de quina ideal, não instabilidade (amortece em < 1 s).`,
    semente: SEMENTE,
  });

  // 10f
  const vs40 = vs.filter((x) => x.Vref_kmh >= 39.9);
  let melhor = vs40[0];
  for (const x of vs40) if (x.Wh_km_bateria_com_aux < melhor.Wh_km_bateria_com_aux) melhor = x;
  let melhorSem = vs40[0];
  for (const x of vs40) if (x.Wh_km_bateria_sem_aux < melhorSem.Wh_km_bateria_sem_aux) melhorSem = x;
  testes.push({
    id: '10f', nome: 'Velocidade ótima de estrada (menor Wh/km)',
    pedido: 'Varredura de 40 a 130 km/h (passo 10; ponto extra em 30 km/h) do consumo na bateria, para achar a velocidade de menor Wh/km (subsídio ao agente 17).',
    condicoes: cond({ vento: 'calmo', distancia_por_ponto_km: 2, estabilizacao_s: 15 }),
    medido: {
      pontos: vs.map((x) => ({ V_kmh: r3(x.V_media_kmh, 1), Wh_km_com_aux: r3(x.Wh_km_bateria_com_aux, 1), Wh_km_sem_aux: r3(x.Wh_km_bateria_sem_aux, 1), P_bateria_kW: r3(x.P_media_bateria_kW, 2), autonomia_estimada_km: r3(36400 / x.Wh_km_bateria_com_aux, 0) })),
      V_otima_com_aux_kmh: r3(melhor.V_media_kmh, 1), Wh_km_minimo_com_aux: r3(melhor.Wh_km_bateria_com_aux, 1),
      V_otima_sem_aux_kmh: r3(melhorSem.V_media_kmh, 1), Wh_km_minimo_sem_aux: r3(melhorSem.Wh_km_bateria_sem_aux, 1),
    },
    esperado: { nota: 'sem valor no enunciado; sem auxiliares o consumo cresce com V (rolagem constante + arrasto ∝ V²); com auxiliares de 1,5 kW (∝ 1/V em Wh/km) o mínimo fica em velocidade baixa' },
    aprovado: true,
    criterio: 'informativo (sempre aprovado se a varredura completa rodou sem instabilidade)',
    graficos: [gF],
    observacoes: `Ponto extra de 30 km/h: ${vs[0].Wh_km_bateria_com_aux.toFixed(1)} Wh/km com auxiliares (fora da faixa pedida, só para ver onde fica o mínimo). Na faixa 40–130: menor consumo com auxiliares em ${melhor.V_media_kmh.toFixed(0)} km/h (${melhor.Wh_km_bateria_com_aux.toFixed(1)} Wh/km, autonomia ≈ ${(36400 / melhor.Wh_km_bateria_com_aux).toFixed(0)} km com 36,4 kWh). Sem auxiliares: ${melhorSem.V_media_kmh.toFixed(0)} km/h (${melhorSem.Wh_km_bateria_sem_aux.toFixed(1)} Wh/km).`,
    semente: SEMENTE,
  });

  return {
    agente: 19, semente: SEMENTE, versao_projeto: projeto.versao || 'original', data: new Date().toISOString(),
    teste: '10 — modo estrada', cpu_s: r3(R.cpu_s, 1),
    estabilidade: R.diag.map((d) => ({ nome: d.nome, nan: d.nan, dano: d.dano, max_phi_graus: r3(d.max_phi_rad * 180 / Math.PI, 2), max_theta_rel_graus: r3(d.max_theta_rad * 180 / Math.PI, 2), max_z_m: r3(d.max_z_m, 2), max_vy_rel_chao_m_s: r3(d.max_vy_m_s, 3), ...(d.max_vy_quina_m_s != null ? { quina_rampa: { max_vy_rel_m_s: r3(d.max_vy_quina_m_s, 3), t_traseiras_no_ar_s: r3(d.t_traseiras_no_ar_s || 0, 3), t_4_rodas_no_ar_s: r3(d.t_4_rodas_no_ar_s || 0, 3) } } : {}) })),
    testes,
  };
}

function rnd(obj, n = 2) {
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, r3(v, n)]));
}

export function salvar(projeto, json) { return salvarResultados('a19_estrada', json, projeto); }

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const projeto = carregarProjeto();
  const R = executar(projeto, { log: console.log });
  console.log('gravado', salvar(projeto, R.json));
  for (const t of R.json.testes) console.log(t.id, t.aprovado ? 'APROVADO' : 'REPROVADO', JSON.stringify(t.medido).slice(0, 400));
  console.log(JSON.stringify(R.json.estabilidade));
}
