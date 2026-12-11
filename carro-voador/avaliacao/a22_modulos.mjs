// Agente 22 — chamadas diretas aos módulos em casos de borda (Rotor, Aerodinamica, Bateria, Rodas, Vento, isa, integrar).
// Uso: node avaliacao/a22_modulos.mjs
import { Rotor, resolverInducao } from '../src/rotores/rotor.js';
import { Aerodinamica } from '../src/aero/aerodinamica.js';
import { Bateria } from '../src/bateria/bateria.js';
import { Vento } from '../src/atmosfera/vento.js';
import { isa } from '../src/atmosfera/isa.js';
import { integrar, criarEstado, energiaMecanica } from '../src/fisica/corpo_rigido.js';
import { calcularMassaInercia } from '../src/fisica/inercia.js';
import { naoFinitos, carregarProjeto } from './a22_util.mjs';

const p = carregarProjeto();
const mi = calcularMassaInercia(p);
const cg = mi.cg_O_m;
const dt = p.simulacao.dt_s;
const out = (titulo, obj) => console.log(`\n## ${titulo}\n` + (typeof obj === 'string' ? obj : JSON.stringify(obj)));
const fin = (o) => { const n = naoFinitos(o); return n.length ? n.slice(0, 4).join(', ') : 'ok'; };

// ---------------- Rotor ----------------
{
  const casos = [
    ['rho=0', { rho: 0 }], ['rho=1e-6', { rho: 1e-6 }], ['rho=NaN', { rho: NaN }],
    ['u=300 m/s axial', { u_ar_corpo: [0, 300, 0] }], ['u=-300 m/s (descida)', { u_ar_corpo: [0, -300, 0] }],
    ['u=200 m/s lateral', { u_ar_corpo: [200, 0, 0] }], ['T_cmd=Infinity', { T_cmd_N: Infinity }],
    ['T_cmd=NaN', { T_cmd_N: NaN }], ['h_solo=0', { h_solo_m: 0 }], ['h_solo=-5', { h_solo_m: -5 }],
    ['P_disp=0', { P_max_disponivel_W: 0 }], ['P_disp=NaN', { P_max_disponivel_W: NaN }], ['delta=NaN', { delta_cmd_rad: NaN }],
  ];
  const res = {};
  for (const [nome, e] of casos) {
    const r = new Rotor(p, 0, cg);
    let x;
    for (let i = 0; i < 240; i++) x = r.passo(dt, { T_cmd_N: 3000, delta_cmd_rad: 0, abertura_braco_cmd: 1, u_ar_corpo: [0, 0, 0], rho: 1.225, h_solo_m: 50, P_max_disponivel_W: Infinity, ...e });
    res[nome] = { T_N: +x.T_N.toFixed(1), P_el_W: +x.P_eletrica_W.toFixed(0), Q_Nm: +x.Q_Nm.toFixed(1), Omega: +x.Omega_rad_s.toFixed(1), finitos: fin(x), estado_finito: fin({ T: r.T_N, d: r.delta_rad }) };
  }
  out('Rotor: entradas extremas (240 passos, T_cmd = 3000 N salvo indicação)', res);

  // P_el com P_disp = 0: o rotor consome mais que o teto?
  const r0 = new Rotor(p, 0, cg);
  let x0;
  for (let i = 0; i < 480; i++) x0 = r0.passo(dt, { T_cmd_N: 3000, abertura_braco_cmd: 1, rho: 1.225, u_ar_corpo: [0, 0, 0], P_max_disponivel_W: i < 240 ? Infinity : 0 });
  out('Rotor: teto elétrico = 0 W após 1 s', { T_N: x0.T_N, P_eletrica_W: x0.P_eletrica_W, P_limite_eixo_W: x0.P_limite_eixo_W, saturado: x0.saturado });

  // Continuidade de v_i em V_z (descida), V_x = 0 e 3 m/s
  for (const Vx of [0, 3]) {
    let saltoMax = 0, zMax = 0, prev = null;
    for (let Vz = -40; Vz <= 10; Vz += 0.01) {
      const v = resolverInducao(2943, 1.225, Math.PI, Vz, Vx);
      if (prev !== null && Math.abs(v - prev) > saltoMax) { saltoMax = Math.abs(v - prev); zMax = Vz; }
      prev = v;
    }
    out(`Rotor: maior salto de v_i em passo de 0,01 m/s em V_z (V_x=${Vx})`, { salto_m_s: saltoMax, em_Vz: +zMax.toFixed(2) });
  }

  // Monotonicidade de P(T) (usada pela bisseção de saturação) em várias condições de voo
  const r = new Rotor(p, 0, cg);
  const naoMono = [];
  for (const Vz of [-30, -15, -8, -4, 0, 10, 55]) for (const Vx of [0, 5, 20, 55]) {
    let ant = -1;
    for (let T = 0; T <= 8000; T += 20) {
      const P = r.desempenho(T, Vz, Vx, 1.225, Infinity, 1).P;
      if (P < ant - 1e-6) { naoMono.push({ Vz, Vx, T, P: Math.round(P), P_ant: Math.round(ant) }); break; }
      ant = P;
    }
  }
  out('Rotor: P_eixo(T) não monotônico (quebra a bisseção _empuxoPorPotencia)', naoMono.slice(0, 10));

  // Torque Q = P/Ω no arranque (braço termina de abrir com T_cmd alto)
  const ra = new Rotor(p, 0, cg, { abertura_inicial: 1 });
  ra.fatorMotor = 0;
  let Qmax = 0;
  for (let i = 0; i < 120; i++) { const x = ra.passo(dt, { T_cmd_N: 3000, abertura_braco_cmd: 1, rho: 1.225, u_ar_corpo: [0, 0, 0] }); Qmax = Math.max(Qmax, x.Q_Nm); }
  const Qpair = (() => { const rr = new Rotor(p, 0, cg); let x; for (let i = 0; i < 480; i++) x = rr.passo(dt, { T_cmd_N: 2943, abertura_braco_cmd: 1, rho: 1.225, u_ar_corpo: [0, 0, 0] }); return x.Q_Nm; })();
  out('Rotor: torque de reação no arranque vs pairar', { Q_max_arranque_Nm: +Qmax.toFixed(1), Q_pairar_Nm: +Qpair.toFixed(1) });

  // Falha em cruzeiro: P_el do rotor falho
  const rf = new Rotor(p, 0, cg, { delta_inicial_rad: 1.5 });
  for (let i = 0; i < 240; i++) rf.passo(dt, { T_cmd_N: 300, delta_cmd_rad: 1.5, abertura_braco_cmd: 1, rho: 1.225, u_ar_corpo: [55, 0, 0] });
  rf.falhar();
  const serieP = [];
  for (let i = 0; i < 240; i++) { const x = rf.passo(dt, { T_cmd_N: 300, delta_cmd_rad: 1.5, abertura_braco_cmd: 1, rho: 1.225, u_ar_corpo: [55, 0, 0] }); if (i % 24 === 0) serieP.push([+(i * dt).toFixed(2), Math.round(x.P_eletrica_W), +x.T_N.toFixed(1), +x.Q_Nm.toFixed(1)]); }
  out('Rotor falho em cruzeiro (55 m/s): [t, P_el W, T N, Q N·m] a cada 0,1 s', serieP);
}

// ---------------- Aerodinâmica ----------------
{
  const aero = new Aerodinamica(p, cg);
  const V = 40;
  let saltoMax = 0, aSalto = 0, prev = null, naoFin = [];
  for (let ag = -180; ag <= 180; ag += 0.25) {
    const a = (ag * Math.PI) / 180;
    const w = [-V * Math.cos(a), V * Math.sin(a), 0];
    const r = aero.calcular({ w_ar: () => w, rho: 1.225, u_ar_cg: w.map((x) => -x), h_solo_m: Infinity, abertura_asa: 1 });
    if (naoFinitos(r.F).length || naoFinitos(r.M).length) naoFin.push(ag);
    const Fz = Math.hypot(...r.F);
    if (prev !== null && Math.abs(Fz - prev) > saltoMax) { saltoMax = Math.abs(Fz - prev); aSalto = ag; }
    prev = Fz;
  }
  out('Aero: varredura α = −180..180° (passo 0,25°), V = 40 m/s', { maior_salto_modF_N: Math.round(saltoMax), em_alfa_graus: aSalto, alfas_nao_finitos: naoFin.slice(0, 5) });

  const casos = {};
  for (const ab of [1e-4, 2e-3, 0.01, 0.1, 1]) {
    const w = [-30, 30 * Math.tan(0.15), 0];
    const r = aero.calcular({ w_ar: () => w, rho: 1.225, u_ar_cg: w.map((x) => -x), abertura_asa: ab });
    casos[ab] = { CL: +r.CL_asa.toFixed(4), L_N: Math.round(r.L_N), downwash_rad: +r.downwash_rad.toFixed(3), alfa_ind: +r.alfa_induzido_rad.toFixed(3), fin: fin(r) };
  }
  out('Aero: abertura da asa pequena (α≈8,5°, 30 m/s)', casos);
  const r0 = aero.calcular({ w_ar: () => [0, 0, 0], rho: 1.225, abertura_asa: 1 });
  out('Aero: w = 0 em todo ponto', { F: r0.F, M: r0.M, fin: fin(r0) });
  const rr = aero.calcular({ w_ar: () => [-40, 0, 0], rho: 0, abertura_asa: 1 });
  out('Aero: rho = 0', { F: rr.F, fin: fin(rr) });
  const rh = aero.calcular({ w_ar: () => [-40, 5, 0], rho: 1.225, abertura_asa: 1, h_solo_m: -1 });
  out('Aero: h_solo negativo', { CL: rh.CL_asa, fin: fin(rh) });
  const rn = aero.calcular({ w_ar: () => [-40, 5, 0], rho: 1.225, abertura_asa: 1, flap_rad: NaN, aileron_rad: NaN });
  out('Aero: flap/aileron NaN', { fin: fin(rn) });
}

// ---------------- Bateria ----------------
{
  const casos = {
    'P=NaN': [0.5, NaN], 'P=Infinity': [0.5, Infinity], 'P=-Infinity': [0.5, -Infinity], 'soc=0, P=1e5': [0, 1e5],
    'soc=1, regen 1e5': [1, -1e5], 'soc=-0.1': [-0.1, 1e4], 'soc=1e-7 (1 passo), P=4e5': [1e-7, 4e5],
  };
  const res = {};
  for (const [k, [soc, P]] of Object.entries(casos)) {
    const b = new Bateria(p, { soc_inicial: soc });
    const r = b.passo(dt, P);
    res[k] = { P_forn: r.P_fornecida_W, soc: r.soc, I: r.I_A, limitada: r.limitada, esgotada: r.esgotada, fin: fin(r) };
  }
  out('Bateria: passos extremos', res);
  // Temperatura de equilíbrio em potência contínua máxima
  const b = new Bateria(p, { soc_inicial: 1 });
  let Tmax = 0, t = 0;
  while (b.soc > 0.02 && t < 3600) { b.passo(dt, 4e5); t += dt; Tmax = Math.max(Tmax, b.T_C); }
  out('Bateria: descarga a 400 kW até 2 %', { t_s: +t.toFixed(1), T_max_C: +Tmax.toFixed(2), soc: +b.soc.toFixed(4) });
  const bf = new Bateria(p, { soc_inicial: 0.5, T_inicial_C: -270, T_ambiente_C: -270 });
  out('Bateria: T = −270 °C', { r: fin(bf.passo(dt, 1e5)), R: bf.resistencia() });
}

// ---------------- isa / Vento ----------------
{
  out('isa extremos', { 'h=-2000': isa(-2000), 'h=4000': isa(4000), 'h=50000': isa(50000), 'dT=-300': isa(0, -300), 'h=1e6': isa(1e6) });
  const v = new Vento({ medio_m_s: [30, 0, 0], W20_m_s: 30, semente: 3 });
  let maxV = 0, nf = 0;
  for (let i = 0; i < 240 * 600; i++) {
    const w = v.passo(dt, i % 2 ? 0 : 5000, i % 3 ? 0 : 1e4);
    if (naoFinitos(w).length) nf++;
    maxV = Math.max(maxV, Math.hypot(...w));
  }
  out('Vento: 600 s alternando h 0/5000 m e V 0/1e4 m/s', { max_m_s: +maxV.toFixed(1), nao_finitos: nf });
}

// ---------------- integrar ----------------
{
  const res = {};
  for (const w of [5, 50, 200, 1000]) {
    let e = criarEstado({ omega: [w, w * 0.3, -w * 0.2] });
    const E0 = energiaMecanica(e, mi, 0).rotacional_J;
    const L0 = Math.hypot(...[0, 1, 2].map((i) => mi.I_cg[i][0] * e.omega[0] + mi.I_cg[i][1] * e.omega[1] + mi.I_cg[i][2] * e.omega[2]));
    for (let i = 0; i < 240 * 10; i++) e = integrar(e, [0, 0, 0], [0, 0, 0], mi, 0, dt);
    const E1 = energiaMecanica(e, mi, 0).rotacional_J;
    const L1 = Math.hypot(...[0, 1, 2].map((i) => mi.I_cg[i][0] * e.omega[0] + mi.I_cg[i][1] * e.omega[1] + mi.I_cg[i][2] * e.omega[2]));
    res[`|ω|≈${w}`] = { erro_rel_E: +((E1 - E0) / E0).toExponential(2), erro_rel_L_corpo_norma: +((L1 - L0) / L0).toExponential(2), fin: fin(e) };
  }
  out('integrar: rotação livre 10 s (energia e |L|)', res);
}
