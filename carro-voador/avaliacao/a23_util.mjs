// Agente 23 — medidas do projeto com os módulos REAIS do simulador (não altera o simulador).
// Cada função recebe um objeto projeto (projeto.json ou projeto_corrigido.json).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { calcularMassaInercia } from '../src/fisica/inercia.js';
import { Rotor, eficienciaMotor } from '../src/rotores/rotor.js';
import { Aerodinamica, arrastoParasitaDetalhado } from '../src/aero/aerodinamica.js';
import { Bateria } from '../src/bateria/bateria.js';
import { Simulacao, COMANDO_NEUTRO } from '../src/sim/veiculo.js';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
export const ler = (rel) => JSON.parse(readFileSync(rel.startsWith('/') ? rel : join(RAIZ, rel), 'utf8'));

/** Empuxos por rotor que equilibram o momento de arfagem e rolagem em torno do CG para um total Ttot [N]. */
function repartir(p, cg, Ttot) {
  const P = p.rotores.posicoes_m;
  const xf = (P[0][0] + P[1][0]) / 2 - cg[0], xr = (P[2][0] + P[3][0]) / 2 - cg[0]; // m rel. CG
  const fF = -xr / (xf - xr); // fração nos dianteiros (Σ T·x = 0)
  return [fF / 2, fF / 2, (1 - fF) / 2, (1 - fF) / 2].map((f) => f * Ttot);
}

/**
 * Pairar na simulação INTEGRADA (Simulacao, estadoInicial pairando a h m, comandos fixos, braços abertos, modo voo).
 * Bisseção no empuxo total para aceleração vertical média nula entre 1,5 e 3,5 s (velocidade zerada em t = 1 s).
 * Retorna P elétrica dos rotores, força aerodinâmica vertical (esteira no corpo), ΣT, saturação.
 */
export function medirPairar(p0, { h = 20, soc = 0.9, carga, semLimiteBateria = false } = {}) {
  // semLimiteBateria: cópia com C_max = 30 para medir a potência NECESSÁRIA quando a bateria real não a fornece
  const p = semLimiteBateria ? { ...p0, bateria: { ...p0.bateria, C_max: 30 } } : p0;
  const W = calcularMassaInercia(p, carga || {}).massa_kg * p.constantes.g;
  const rodar = (Ttot) => {
    const s = new Simulacao(p, { estadoInicial: { pairando: h }, soc_inicial: soc, carga });
    const c = COMANDO_NEUTRO();
    c.abertura_braco_cmd = 1; c.modo_rodas = 'voo';
    repartir(p, s.mi.cg_O_m, Ttot).forEach((T, i) => { c.rotores[i].T_cmd_N = T; });
    s.comandos = c;
    s.rodar(1.0);
    s.estado = { ...s.estado, vel: [0, 0, 0], omega: [0, 0, 0] };
    const acc = { P: 0, Pt: 0, Fa: 0, Fc: 0, T: 0, n: 0, sat: 0, C: 0, theta: 0 };
    let vz0 = null, t0 = 0;
    s.rodar(3.5, (t, sim) => {
      if (t.t_s < 1.5) return;
      if (vz0 === null) { vz0 = t.vz_m_s; t0 = t.t_s; }
      const R = sim._ultimoRes;
      acc.P += t.P_rotores_eletrica_W; acc.Pt += t.P_total_eletrica_W; acc.Fa += R.resAero.F[1];
      acc.Fc += R.resAero.componentes?.corpo?.F?.[1] ?? NaN;
      acc.T += t.rotores.reduce((a, r) => a + r.T_N, 0); acc.C += t.bateria.C_taxa;
      if (t.rotores.some((r) => r.saturado)) acc.sat++;
      acc.n++;
    });
    const n = acc.n;
    return {
      a_y: (s.tele.vz_m_s - vz0) / (s.tele.t_s - t0),
      P_rot_el_W: acc.P / n, P_total_W: acc.Pt / n, F_aero_y_N: acc.Fa / n, F_corpo_y_N: acc.Fc / n,
      somaT_N: acc.T / n, C_taxa: acc.C / n, passos_saturados: acc.sat, passos: n,
      P_rot_max_el_W: Math.max(...s.tele.rotores.map((r) => r.P_eletrica_W)),
      P_eixo_max_rotor_W: Math.max(...s.tele.rotores.map((r) => r.P_eixo_W)),
    };
  };
  let lo = 0.9 * W, hi = 1.3 * W, r;
  for (let i = 0; i < 18; i++) {
    const m = (lo + hi) / 2; r = rodar(m);
    if (r.a_y > 0) hi = m; else lo = m;
  }
  r = rodar((lo + hi) / 2);
  return { W_N: W, T_cmd_total_N: (lo + hi) / 2, download_fracao: -r.F_aero_y_N / W, ...r };
}

/** T/W com Pmax de eixo (fora do solo), e T/W efetivo descontando o download proporcional ao empuxo. */
export function empuxoMaximo(p, { download_fracao = 0, P_bat_W = Infinity } = {}) {
  const mi = calcularMassaInercia(p);
  const W = mi.massa_kg * p.constantes.g, rho = p.constantes.rho0;
  const rot = new Rotor(p, 0, mi.cg_O_m);
  const Tmax = rot._empuxoPorPotencia(p.rotores.Pmax_eixo_W, 3 * W / 4, 0, 0, rho, Infinity, 1);
  const out = { T_sobre_W: (4 * Tmax) / W, T_sobre_W_efetivo: (4 * Tmax * (1 - download_fracao)) / W };
  if (Number.isFinite(P_bat_W)) {
    // potência elétrica da bateria (menos 1,5 kW de auxiliares) repartida em 4 rotores
    const Pel1 = (P_bat_W - p.bateria.P_auxiliares_W) / 4;
    const Pe = Math.min(rot._eixoPorEletrica(Pel1), p.rotores.Pmax_eixo_W);
    const Tb = rot._empuxoPorPotencia(Pe, 3 * W / 4, 0, 0, rho, Infinity, 1);
    out.T_sobre_W_bateria = (4 * Tb * (1 - download_fracao)) / W;
  }
  const dh = rot.desempenho(W / 4, 0, 0, rho);
  out.P_eixo_pairar_rotor_isolado_W = dh.P;
  out.carga_motor_pairar = dh.P / p.rotores.Pmax_eixo_W;
  return out;
}

/** Avião equilibrado (L = W, Mz = 0 com profundor) em fluxo uniforme. Margem estática por dCm/dCL. */
export function aeroCruzeiro(p, V, { rho = p.constantes.rho0, massa_kg } = {}) {
  const mi = calcularMassaInercia(p);
  const W = (massa_kg ?? mi.massa_kg) * p.constantes.g;
  const aero = new Aerodinamica(p, mi.cg_O_m);
  const uni = (a, b = 0) => { const w = [-V * Math.cos(a) * Math.cos(b), V * Math.sin(a) * Math.cos(b), -V * Math.sin(b)]; return () => w; };
  const calc = (a, ex = {}) => { const wf = uni(a, ex.beta ?? 0); return aero.calcular({ w_ar: wf, u_ar_cg: wf().map((x) => -x), rho, h_solo_m: Infinity, abertura_asa: 1, ...ex }); };
  const alfaPara = (L, ex) => { let lo = -0.15, hi = 0.3; for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (calc(m, ex).L_N > L) hi = m; else lo = m; } return (lo + hi) / 2; };
  let prof = 0, a = 0;
  for (let k = 0; k < 25; k++) {
    a = alfaPara(W, { profundor_rad: prof });
    const r0 = calc(a, { profundor_rad: prof }), r1 = calc(a, { profundor_rad: prof + 1e-3 });
    prof -= r0.M[2] / ((r1.M[2] - r0.M[2]) / 1e-3);
  }
  const r = calc(a, { profundor_rad: prof });
  const q = 0.5 * rho * V * V, S = p.asa.area_m2, c = p.asa.corda_media_m;
  const da = 0.01, rp = calc(a + da, { profundor_rad: prof }), rm = calc(a - da, { profundor_rad: prof });
  const dCm = (rp.M[2] - rm.M[2]) / (q * S * c), dCL = (rp.L_N - rm.L_N) / (q * S);
  // guinada: My em β = +0,05 rad (estável se My < 0: nariz para a direita, para dentro do vento relativo)
  const rb = calc(a, { profundor_rad: prof, beta: 0.05 });
  const det = arrastoParasitaDetalhado(p);
  return {
    V_m_s: V, alfa_graus: (a * 180) / Math.PI, profundor_graus: (prof * 180) / Math.PI, D_N: r.D_N, L_sobre_D: r.L_N / r.D_N,
    CL_asa: r.CL_asa, CD_total: r.D_N / (q * S), margem_estatica: -dCm / dCL, My_beta005_Nm: rb.M[1],
    My_corpo_beta005_Nm: rb.componentes.corpo.M[1], My_deriva_beta005_Nm: rb.componentes.empenagem_vertical.M[1],
    CD0_equivalente: det.CD0_equivalente, CdA_parasita_m2: det.total_m2, componentes_m2: det.componentes_m2,
    _alfa: a,
  };
}

/** Margem estática a α fixo (V, α) com profundor 0 (o mesmo ponto do agente 21: α = 3°, 50 m/s). */
export function margemEstaticaAlfa(p, V, alfa) {
  const mi = calcularMassaInercia(p), aero = new Aerodinamica(p, mi.cg_O_m), rho = p.constantes.rho0;
  const calc = (a) => { const w = [-V * Math.cos(a), V * Math.sin(a), 0]; return aero.calcular({ w_ar: () => w, u_ar_cg: [V * Math.cos(a), -V * Math.sin(a), 0], rho, h_solo_m: Infinity, abertura_asa: 1 }); };
  const q = 0.5 * rho * V * V, S = p.asa.area_m2, c = p.asa.corda_media_m, d = 0.01;
  const rp = calc(alfa + d), rm = calc(alfa - d);
  return -((rp.M[2] - rm.M[2]) / (q * S * c)) / ((rp.L_N - rm.L_N) / (q * S));
}

/** P elétrica de cruzeiro: 4 rotores com δ = 90°, empuxo total = D, fluxo axial V·cos α. */
export function potenciaCruzeiro(p, ac) {
  const mi = calcularMassaInercia(p), rho = p.constantes.rho0;
  const rot = new Rotor(p, 0, mi.cg_O_m);
  const T = ac.D_N / 4, V = ac.V_m_s, a = ac._alfa;
  const r = rot.desempenho(T, V * Math.cos(a), V * Math.sin(a), rho);
  const eta = eficienciaMotor(r.P / p.rotores.Pmax_eixo_W, p.rotores.eta_motor_inversor_pico, p.rotores.eta_motor_inversor_carga_parcial);
  return { P_el_W: (4 * r.P) / eta, P_eixo_W: 4 * r.P, eta_helice: (T * V * Math.cos(a)) / r.P, eta_motor: eta };
}

/**
 * Missão de referência com a Bateria real: pairar t/2 (decolagem), cruzeiro (distância a V), pairar t/2 (pouso),
 * com auxiliares. Mede energia, SoC final, reserva e se o limite de 8C cortou a potência.
 */
export function missaoBateria(p, P_pairar_W, P_cruzeiro_W, { V = p.missao_referencia.V_cruzeiro_m_s, soc0 = p.bateria.soc_inicial } = {}) {
  const b = new Bateria(p, { soc_inicial: soc0, T_inicial_C: p.bateria.T_inicial_C });
  const dt = 0.25, aux = p.bateria.P_auxiliares_W;
  const th = p.missao_referencia.tempo_pairar_total_s / 2, tc = p.missao_referencia.distancia_cruzeiro_m / V;
  let falta = 0, faltaMax = 0, Pdisp_min_pairar = Infinity;
  const fase = (P, t, nome) => {
    b.fase = nome;
    for (let k = 0; k < Math.round(t / dt); k++) {
      const lim = b.limites(dt);
      if (P > 1000 * 100) Pdisp_min_pairar = Math.min(Pdisp_min_pairar, lim.P_desc);
      const r = b.passo(dt, P + aux);
      const f = P + aux - r.P_fornecida_W; if (f > 1) { falta += f * dt; faltaMax = Math.max(faltaMax, f); }
    }
  };
  fase(P_pairar_W, th, 'decolagem'); fase(P_cruzeiro_W, tc, 'cruzeiro'); fase(P_pairar_W, th, 'pouso');
  const E = b.energiaUsada_J / 3.6e6, Er = b.energiaRestanteUtil_J / 3.6e6;
  return {
    energia_missao_kWh: E, energia_restante_util_kWh: Er, reserva_fracao: Er / E, soc_final: b.soc, T_final_C: b.T_C,
    energia_nao_entregue_kWh: falta / 3.6e6, falta_max_kW: faltaMax / 1e3, P_disp_min_no_pairar_kW: Pdisp_min_pairar / 1e3,
    energia_util_total_kWh: b.energiaEntre_J(soc0, p.bateria.soc_minimo) / 3.6e6,
  };
}

/** Potência máxima da bateria (limites reais: 8C, tensão) em alguns SoC. */
export function potenciaBateria(p, socs = [0.9, 0.5, 0.2, 0.1]) {
  return Object.fromEntries(socs.map((s) => [s, new Bateria(p, { soc_inicial: s, T_inicial_C: 25 }).limites(p.simulacao.dt_s).P_desc]));
}

/** Estrada: 0–100 km/h com acelerador pleno e consumo a 100 km/h (simulação integrada, mesmo método do agente 21). */
export function estrada(p) {
  const Vr = 100 / 3.6;
  const s = new Simulacao(p, { estadoInicial: 'chao', bracosAbertos: false });
  s.rodar(1.0);
  const t0 = s.t; let t100 = null;
  for (let i = 0; i < 240 * 25; i++) { const c = COMANDO_NEUTRO(); c.acelerador = 1; s.comandos = c; const t = s.passo(); if (t.vel_m_s[0] >= Vr) { t100 = s.t - t0; break; } }
  const s2 = new Simulacao(p, { estadoInicial: 'chao', bracosAbertos: false });
  s2.rodar(1.0); s2.estado = { ...s2.estado, vel: [Vr, 0, 0] };
  for (const w of s2.rodas.rodas) w.Omega = Vr / s2.rodas.r;
  let acel = 0.3, P = 0, n = 0; const N = 240 * 20;
  for (let i = 0; i < N; i++) {
    const c = COMANDO_NEUTRO(); c.acelerador = acel; s2.comandos = c; const t = s2.passo();
    const e = Vr - t.vel_m_s[0]; acel = Math.min(1, Math.max(0, acel + 0.02 * e + 0.5 * e * s2.dt));
    if (i > N / 2) { P += t.P_rodas_eletrica_W; n++; }
  }
  return { t_0_100_s: t100, consumo_rodas_Wh_km: P / n / Vr / 3.6 };
}

/**
 * Falha PARCIAL (um dos `motores_por_rotor` motores do rotor 1 parado), análise de rotor isolado (nível do mar, fora do solo):
 * teto do rotor 1 = Pmax·(N−1)/N; equilíbrio de arfagem/rolagem com T1 = T4 e T2 = T3 (rotores a ±x e ±z do CG).
 * Margem de empuxo = (2·T(P_meio) + 2·T(Pmax))·(1 − download)/W. Potência elétrica de equilíbrio: T1 = T4 = T(P_meio)
 * (no limite), T2 = T3 = W'/2 − T1, com W' = W/(1 − download).
 */
export function falhaParcial(p, { download_fracao = 0 } = {}) {
  const mi = calcularMassaInercia(p);
  const W = mi.massa_kg * p.constantes.g, rho = p.constantes.rho0, pr = p.rotores;
  const N = Math.max(1, Math.round(pr.motores_por_rotor ?? 1));
  const rot = new Rotor(p, 0, mi.cg_O_m);
  const Pm = (pr.Pmax_eixo_W * (N - 1)) / N; // [W] teto do rotor com um motor parado
  const T = (P) => rot._empuxoPorPotencia(P, 3 * W / 4, 0, 0, rho, Infinity, 1);
  const Tm = T(Pm), Tc = T(pr.Pmax_eixo_W);
  const We = W / (1 - download_fracao);
  const el = (Tn, Pteto) => { const d = rot.desempenho(Tn, 0, 0, rho); return d.P / eficienciaMotor(d.P / Pteto, pr.eta_motor_inversor_pico, pr.eta_motor_inversor_carga_parcial); };
  // equilíbrio: se T(P_meio) ≥ W'/4 os quatro iguais; senão T1 = T4 = T(P_meio)
  const T1 = Math.min(Tm, We / 4), T2 = We / 2 - T1;
  // rotor 1 com teto Pm; rotor 4 saudável no mesmo empuxo (teto Pmax)
  const P_el_eq = el(T1, Pm) + el(T1, pr.Pmax_eixo_W) + 2 * el(T2, pr.Pmax_eixo_W);
  const Q = (Tn) => rot.desempenho(Tn, 0, 0, rho).P / rot.desempenho(Tn, 0, 0, rho).Omega; // N·m
  return {
    motores_por_rotor: N, P_teto_rotor_falho_W: Pm, T_meio_N: Tm, T_cheio_N: Tc,
    margem_empuxo: (2 * Tm + 2 * Tc) * (1 - download_fracao) / W,
    T1_eq_N: T1, T2_eq_N: T2, T2_sobre_Tcheio: T2 / Tc, P_el_equilibrio_W: P_el_eq,
    P_el_maximo_W: el(Tm, Pm) + el(Tm, pr.Pmax_eixo_W) + 2 * el(Tc, pr.Pmax_eixo_W),
    desequilibrio_guinada_Nm: 2 * (Q(T2) - Q(T1)),
  };
}

/**
 * Mesma falha na Simulacao integrada (comandos fixos): falharMotor(0) com motores_por_rotor ≥ 2. Empuxos comandados
 * T1 = T4 = T_meio e T2 = T3 = T_cheio (máximo do caso de falha): mede a aceleração vertical → margem = 1 + a_y/g;
 * depois bisseção em T2 = T3 (T1 = T4 = T_meio) para a_y = 0 → potência elétrica de equilíbrio. Guinada não controlada
 * (o desequilíbrio de torque é informado; o controle usa inclinação diferencial).
 */
export function medirFalhaParcialSim(p, { soc = 0.9, h = 20 } = {}) {
  const fa = falhaParcial(p);
  const rodar = (T1, T2) => {
    const s = new Simulacao(p, { estadoInicial: { pairando: h }, soc_inicial: soc });
    s.falharMotor(0);
    const c = COMANDO_NEUTRO(); c.abertura_braco_cmd = 1; c.modo_rodas = 'voo';
    [T1, T2, T2, T1].forEach((T, i) => { c.rotores[i].T_cmd_N = T; });
    s.comandos = c;
    s.rodar(1.0); s.estado = { ...s.estado, vel: [0, 0, 0], omega: [0, 0, 0] };
    let vz0 = null, t0 = 0; const acc = { P: 0, Pt: 0, n: 0, T: [0, 0, 0, 0], sat: [0, 0, 0, 0], lim: 0 };
    s.rodar(3.0, (t) => {
      if (t.t_s < 1.5) return;
      if (vz0 === null) { vz0 = t.vz_m_s; t0 = t.t_s; }
      acc.P += t.P_rotores_eletrica_W; acc.Pt += t.P_total_eletrica_W; acc.n++;
      t.rotores.forEach((r, i) => { acc.T[i] += r.T_N; if (r.saturado) acc.sat[i]++; });
      if (t.bateria.limitada) acc.lim++;
    });
    return { a_y: (s.tele.vz_m_s - vz0) / (s.tele.t_s - t0), P_rot_el_W: acc.P / acc.n, P_total_W: acc.Pt / acc.n,
      T_N: acc.T.map((x) => x / acc.n), passos_saturados: acc.sat, passos_bateria_limitada: acc.lim, passos: acc.n,
      omega_y_final: s.tele.omega_rad_s[1], theta_phi_graus: [s.tele.euler.theta * 57.3, s.tele.euler.phi * 57.3] };
  };
  // máximo: T2 = T3 = T_cheio (comandar acima disso dispara a repartição do teto da bateria por demanda anterior,
  // veiculo.js, achado 1 do agente 22, que corta artificialmente os rotores 1 e 4)
  const max = rodar(fa.T_meio_N, fa.T_cheio_N);
  let lo = 0, hi = fa.T_cheio_N * 1.2, eq;
  for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; eq = rodar(fa.T_meio_N, m); if (eq.a_y > 0) hi = m; else lo = m; }
  eq = rodar(fa.T_meio_N, (lo + hi) / 2);
  return { analise: fa, maximo: { ...max, margem_empuxo: 1 + max.a_y / p.constantes.g }, equilibrio: { ...eq, T2_cmd_N: (lo + hi) / 2 } };
}
