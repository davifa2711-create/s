// Agente 21 — compara os números de referência da seção 2 (src/referencia/calculos.js) com os MÓDULOS do simulador
// chamados nas mesmas condições. Uso: node avaliacao/a21_referencia.mjs
import { readFileSync } from 'node:fs';
import { calcularReferencia } from '../src/referencia/calculos.js';
import { calcularMassaInercia } from '../src/fisica/inercia.js';
import { Rotor, eficienciaMotor, potenciaPairarIdeal } from '../src/rotores/rotor.js';
import { Aerodinamica, arrastoParasitaDetalhado } from '../src/aero/aerodinamica.js';
import { Bateria } from '../src/bateria/bateria.js';
import { Simulacao, COMANDO_NEUTRO } from '../src/sim/veiculo.js';
import { qRotInv } from '../src/util/vetor.js';

const p = JSON.parse(readFileSync(new URL('../projeto.json', import.meta.url), 'utf8'));
const ref = calcularReferencia(p);
const g = p.constantes.g, rho = p.constantes.rho0, W = p.massa.mtow_kg * g;
const mi = calcularMassaInercia(p);
const cg = mi.cg_O_m;
const linhas = [];
const L = (nome, r, s, expl = '') => linhas.push({ nome, ref: r, sim: s, dif: r ? (s - r) / r : NaN, expl });

// ---------------- Massa ----------------
L('massa total [kg]', p.massa.mtow_kg, mi.massa_kg, 'soma dos itens de massa (inclui 54 kg de margem)');

// ---------------- Rotor em pairar ----------------
const rot = new Rotor(p, 0, cg);
const Th = W / 4;
const dh = rot.desempenho(Th, 0, 0, rho);
const Pideal1 = potenciaPairarIdeal(Th, rho, rot.A);
const eta_h = eficienciaMotor(dh.P / p.rotores.Pmax_eixo_W, p.rotores.eta_motor_inversor_pico, p.rotores.eta_motor_inversor_carga_parcial);
L('v_i pairar [m/s]', ref.v_induzida_m_s, dh.v_i, 'Glauert com V=0 = √(T/2ρA)');
L('P ideal pairar total [kW]', ref.P_ideal_pairar_W / 1e3, 4 * Pideal1 / 1e3);
L('FM em pairar', p.rotores.figura_merito, Pideal1 / dh.P, 'calibração de Cd0 de perfil');
L('P eixo pairar total [kW]', ref.P_eixo_pairar_W / 1e3, 4 * dh.P / 1e3);
L('η motor em pairar', p.rotores.eta_motor_inversor_pico, eta_h, `carga ${(dh.P / p.rotores.Pmax_eixo_W).toFixed(2)} ≥ 0,60 → η pico`);
L('P elétrica pairar total [kW]', ref.P_eletrica_pairar_W / 1e3, 4 * dh.P / eta_h / 1e3);
// T/W: empuxo máximo com 110 kW de eixo
const Tmax = rot._empuxoPorPotencia(p.rotores.Pmax_eixo_W, 3 * Th, 0, 0, rho, Infinity, 1);
L('T/W (110 kW de eixo)', ref.T_sobre_W, 4 * Tmax / W, 'Ω ∝ √T ⇒ P_perfil ∝ T^1,5: FM constante, igual à referência');
// Rotor via passo() (inclui atraso e Ω), regime permanente
const rotp = new Rotor(p, 0, cg);
let rp;
for (let i = 0; i < 480; i++) rp = rotp.passo(p.simulacao.dt_s, { T_cmd_N: Th, delta_cmd_rad: 0, abertura_braco_cmd: 1, u_ar_corpo: [0, 0, 0], rho, h_solo_m: Infinity });
L('P elétrica 1 rotor via passo() [kW]', ref.P_por_motor_W / 1e3, rp.P_eletrica_W / 1e3, `Ω=${rp.Omega_rad_s.toFixed(1)} rad/s (ΩR=${(rp.Omega_rad_s * rot.R).toFixed(0)} m/s), Q=${rp.Q_Nm.toFixed(0)} N·m`);
// Efeito solo a h = R (z/R = 1): T_IGE/T_OGE a potência constante
const kS = rot.fatorSolo(Th, 0, rho, rot.R);
const TIGE = rot._empuxoPorPotencia(dh.P, 3 * Th, 0, 0, rho, rot.R, 1);
L('T_IGE/T_OGE a z=R (C-B: 1/(1−1/16))', 1 / (1 - 1 / 16), TIGE / Th, `k=${kS.toFixed(4)}`);

// ---------------- Aerodinâmica ----------------
const aero = new Aerodinamica(p, cg);
const V = p.missao_referencia.V_cruzeiro_m_s;
const uni = (alfa, Vv = V) => { const w = [-Vv * Math.cos(alfa), Vv * Math.sin(alfa), 0]; return () => w; };
const calc = (alfa, extra = {}) => aero.calcular({ w_ar: uni(alfa, extra.V ?? V), rho, h_solo_m: Infinity, abertura_asa: 1, ...extra });
const resolverAlfa = (alvoL, extra = {}) => {
  let lo = -0.1, hi = 0.25;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (calc(m, extra).L_N > alvoL) hi = m; else lo = m; }
  return (lo + hi) / 2;
};
// (a) só a asa (componentes asa) — compara com polar de referência
const aeroAsa = new Aerodinamica(p, cg, { empenagem: false, corpo: false });
const calcAsa = (alfa) => aeroAsa.calcular({ w_ar: uni(alfa), rho, h_solo_m: Infinity, abertura_asa: 1 });
let lo = -0.1, hi = 0.25;
for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (calcAsa(m).L_N > W) hi = m; else lo = m; }
const ra = calcAsa((lo + hi) / 2);
const q = 0.5 * rho * V * V, S = p.asa.area_m2;
L('CL cruzeiro (asa isolada, L=W)', ref.CL_cruzeiro, ra.CL_asa);
const CDasa = ra.D_N / (q * S);
const CDiAsa = CDasa - p.asa.perfil.cd0_perfil;
L('CDi cruzeiro (asa isolada) ≈ CD − cd0_perfil', ref.CDi_cruzeiro, CDiAsa, 'linha sustentadora simplificada; e=0,8 imposto via k');
L('CD asa isolada (CD0 só perfil 0,009)', ref.CD_cruzeiro, CDasa, 'referência usa CD0=0,030 para o avião todo');
// (b) avião completo, profundor ajustado para Mz=0 e L=W
let prof = 0;
let alfaT = 0, rT;
for (let k = 0; k < 30; k++) {
  alfaT = resolverAlfa(W, { profundor_rad: prof });
  rT = calc(alfaT, { profundor_rad: prof });
  const d = 1e-3; const r2 = calc(alfaT, { profundor_rad: prof + d });
  const dM = (r2.M[2] - rT.M[2]) / d;
  prof -= rT.M[2] / dM;
}
rT = calc(alfaT, { profundor_rad: prof });
const det = arrastoParasitaDetalhado(p);
L('CD0 equivalente do avião', p.asa.CD0_referencia, det.CD0_equivalente, `CdA: asa ${det.componentes_m2.asa_perfil_m2.toFixed(3)}, corpo ${det.componentes_m2.corpo_frontal_m2.toFixed(3)}, extras ${det.componentes_m2.extras_voo_m2}, empenagem ${(det.componentes_m2.empenagem_horizontal_m2 + det.componentes_m2.empenagem_vertical_m2).toFixed(3)} m²`);
L('CL asa (avião equilibrado)', ref.CL_cruzeiro, rT.CL_asa, `α=${(alfaT * 57.3).toFixed(2)}°, profundor=${(prof * 57.3).toFixed(2)}°, Mz=${rT.M[2].toFixed(1)}`);
L('Arrasto cruzeiro avião [N]', ref.arrasto_cruzeiro_N, rT.D_N, 'corpo Cd·A=0,63 m² sozinho já dá CD 0,0525 > 0,030');
L('L/D avião equilibrado', ref.L_sobre_D, rT.L_N / rT.D_N);
L('P mec cruzeiro [kW] = D·V', ref.P_mec_cruzeiro_W / 1e3, rT.D_N * V / 1e3);
// V_estol com flaps: CLmax 3D da asa calibrado
const cm = aero.CLmax3D(p.asa.flap.deflexao_max_rad);
L('CLmax flaps 3D (calibração)', p.asa.CLmax_flaps, cm.CLmax);
L('V_estol [m/s] (asa, CLmax flaps)', ref.V_estol_m_s, Math.sqrt(2 * W / (rho * S * cm.CLmax)));
// V_estol do avião completo (L total máx com flap máx, profundor 0)
let VsMax = 0, Lmax = 0, aMax = 0;
for (let a = 0; a < 0.5; a += 0.005) { const r = calc(a, { V: 30, flap_rad: p.asa.flap.deflexao_max_rad }); if (r.L_N > Lmax) { Lmax = r.L_N; aMax = a; } }
const CLmaxAviao = Lmax / (0.5 * rho * 900 * S);
L('V_estol [m/s] (avião todo, profundor 0)', ref.V_estol_m_s, Math.sqrt(2 * W / (rho * S * CLmaxAviao)), `CL_total,max=${CLmaxAviao.toFixed(3)} a α=${(aMax * 57.3).toFixed(1)}° (inclui empenagem e corpo)`);

// ---------------- Potência de cruzeiro com os rotores ----------------
// 4 rotores com δ = 90°, empuxo total = arrasto (com o avião equilibrado), fluxo axial = V·cos α
const Tc = rT.D_N / 4;
const rc = rot.desempenho(Tc, V * Math.cos(alfaT), V * Math.sin(alfaT), rho);
const eta_prop = Tc * V * Math.cos(alfaT) / rc.P;
const eta_mc = eficienciaMotor(rc.P / p.rotores.Pmax_eixo_W, p.rotores.eta_motor_inversor_pico, p.rotores.eta_motor_inversor_carga_parcial);
// mesma conta com o arrasto da referência (1041 N) para isolar o rotor
const rcr = rot.desempenho(ref.arrasto_cruzeiro_N / 4, V, 0, rho);
const eta_prop_r = (ref.arrasto_cruzeiro_N / 4) * V / rcr.P;
const eta_m_r = eficienciaMotor(rcr.P / p.rotores.Pmax_eixo_W, p.rotores.eta_motor_inversor_pico, p.rotores.eta_motor_inversor_carga_parcial);
L('η hélice cruzeiro (T=260 N, V=55,6)', p.rotores.eta_helice_cruzeiro_ref, eta_prop_r, `ΩR=${(rcr.Omega * rot.R).toFixed(1)} m/s (piso), P_perfil=${(rcr.Pperf / 1e3).toFixed(2)} kW, κ aplicado também a T·V`);
L('η motor cruzeiro', p.rotores.eta_motor_inversor_carga_parcial, eta_m_r, `carga ${(rcr.P / 110e3).toFixed(3)}`);
const Pel_cr_r = 4 * rcr.P / eta_m_r;
L('P elétrica cruzeiro c/ D=1041 N [kW]', ref.P_eletrica_cruzeiro_W / 1e3, Pel_cr_r / 1e3, 'rotor+motor do simulador com o arrasto da referência');
const Pel_cr = 4 * rc.P / eta_mc;
L('P elétrica cruzeiro c/ arrasto do simulador [kW]', ref.P_eletrica_cruzeiro_W / 1e3, Pel_cr / 1e3, `η_hélice=${eta_prop.toFixed(3)}, η_motor=${eta_mc.toFixed(3)}`);

// ---------------- Energia da missão ----------------
const Pel_h = 4 * dh.P / eta_h;
const Eh = Pel_h * 180 / 3.6e6, Ec = Pel_cr * (30000 / V) / 3.6e6;
L('Energia pairar 180 s [kWh]', ref.energia_pairar_kWh, Eh);
L('Energia cruzeiro 30 km [kWh]', ref.energia_cruzeiro_kWh, Ec, 'com o arrasto do simulador');
L('Energia missão [kWh] (sem auxiliares)', ref.energia_missao_kWh, Eh + Ec);
const Eaux = p.bateria.P_auxiliares_W * (180 + 30000 / V) / 3.6e6;
L('Energia missão + auxiliares 1,5 kW [kWh]', ref.energia_missao_kWh, Eh + Ec + Eaux, 'auxiliares não estão na seção 2');

// ---------------- Bateria ----------------
const bat = new Bateria(p, {});
L('Capacidade química 0–100 % [kWh]', p.bateria.capacidade_instalada_kWh, bat.energiaEntre_J(1, 0) / 3.6e6);
L('Energia útil 90→10 % [kWh] (OCV)', ref.energia_util_kWh, bat.energiaEntre_J(0.9, 0.1) / 3.6e6, 'a seção 2 usa 0,8·45,5');
L('I máx (8C) [A]', 8 * p.bateria.capacidade_instalada_kWh * 1000 / (p.bateria.celulas_serie * p.bateria.celula_V_nominal), bat.I_max_desc_A);
const Pdem = Pel_h + p.bateria.P_auxiliares_W;
for (const soc of [0.9, 0.6, 0.4, 0.2]) {
  const b = new Bateria(p, { soc_inicial: soc, T_inicial_C: 25 });
  const lim = b.limites(p.simulacao.dt_s);
  const r = b.passo(p.simulacao.dt_s, Pdem);
  L(`P máx bateria SoC ${soc} [kW] vs pairar+aux`, Pdem / 1e3, lim.P_desc / 1e3, `limite: ${lim.motivo}; I pairar=${r.I_A.toFixed(0)} A = ${(r.I_A / b.capacidade_Ah).toFixed(2)}C; V=${r.V_terminal_V.toFixed(0)} V; ${r.limitada ? 'LIMITADA' : 'ok'}`);
}
// taxa C por energia (definição da seção 2) e por corrente real
L('Taxa C pairar (P/E_nom)', ref.taxa_C_pairar, Pel_h / 1000 / p.bateria.capacidade_instalada_kWh);

// ---------------- Estrada (simulação integrada) ----------------
function estrada(Valvo, t_s) {
  const s = new Simulacao(p, { estadoInicial: 'chao', bracosAbertos: false });
  s.rodar(1.0); // assenta
  s.estado.vel = [Valvo, 0, 0];
  for (const w of s.rodas.rodas) w.Omega = Valvo / s.rodas.r;
  let acel = 0.3, acc = { D: 0, Fx: 0, P: 0, n: 0, Ptot: 0, Frr: 0 };
  const n = Math.round(t_s / s.dt);
  for (let i = 0; i < n; i++) {
    const c = COMANDO_NEUTRO(); c.modo_rodas = 'estrada'; c.acelerador = acel; s.comandos = c;
    const t = s.passo();
    const e = (Valvo - t.vel_m_s[0]);
    acel = Math.min(1, Math.max(0, acel + 0.02 * e + 0.5 * e * s.dt));
    if (i > n / 2) {
      const R = s._ultimoRes;
      acc.D += R.resAero.D_N; acc.P += R.resRodas.P_eletrica_W; acc.Ptot += R.P_total;
      acc.Fx += R.resRodas.rodas.reduce((a, w) => a + w.Fx_N, 0);
      acc.Frr += p.estrada.Crr * R.resRodas.forcas_normais_N.reduce((a, b) => a + b, 0);
      acc.n++;
    }
  }
  for (const k of Object.keys(acc)) if (k !== 'n') acc[k] /= acc.n;
  return { ...acc, V: s.tele.vel_m_s[0] };
}
const Vr = 100 / 3.6;
const est = estrada(Vr, 20);
L('Arrasto estrada 100 km/h [N]', ref.arrasto_estrada_100_N, est.D, 'aero com asa recolhida: corpo + empenagem (cd0 e downwash)');
L('Rolagem Crr·ΣFz [N]', ref.rolagem_N, est.Frr);
L('Força de tração líquida dos pneus [N]', ref.arrasto_estrada_100_N + ref.rolagem_N, est.Fx + est.Frr, 'Fx pneus + rolagem (rolagem entra como torque na roda)');
L('P mecânica rodas 100 km/h [kW]', ref.P_rodas_100_W / 1e3, est.P * p.estrada.motores_roda.eta / 1e3, `V médio=${(est.V * 3.6).toFixed(1)} km/h`);
L('P elétrica rodas [kW] (=P/0,85)', ref.P_rodas_100_W / 0.85 / 1e3, est.P / 1e3);
L('Consumo estrada [Wh/km] (só rodas)', ref.consumo_estrada_Wh_km, est.P / Vr / 3.6);
L('Consumo estrada [Wh/km] (com auxiliares)', ref.consumo_estrada_Wh_km, est.Ptot / Vr / 3.6, 'P_aux 1,5 kW somado na montagem');
// 0–100 km/h, acelerador pleno
{
  const s = new Simulacao(p, { estadoInicial: 'chao', bracosAbertos: false });
  s.rodar(1.0);
  let t0 = s.t, t100 = null, Pmax = 0;
  for (let i = 0; i < 240 * 20; i++) {
    const c = COMANDO_NEUTRO(); c.acelerador = 1; s.comandos = c;
    const t = s.passo();
    Pmax = Math.max(Pmax, t.P_rodas_eletrica_W);
    if (t.vel_m_s[0] >= Vr) { t100 = s.t - t0; break; }
  }
  L('0–100 km/h ideal [s] (P const 80 kW)', ref.t_0_100_ideal_s, t100, `realista enunciado 8 s; P elétrica rodas máx ${(Pmax / 1e3).toFixed(1)} kW`);
}

// ---------------- saída ----------------
const f = (x) => (x === null || x === undefined || Number.isNaN(x) ? '—' : Math.abs(x) >= 100 ? x.toFixed(1) : Math.abs(x) >= 1 ? x.toFixed(3) : x.toFixed(4));
console.log('| Grandeza | Referência | Simulador | Dif. | Explicação |');
console.log('|---|---:|---:|---:|---|');
for (const l of linhas) console.log(`| ${l.nome} | ${f(l.ref)} | ${f(l.sim)} | ${Number.isFinite(l.dif) ? (100 * l.dif).toFixed(1) + ' %' : '—'} | ${l.expl} |`);
