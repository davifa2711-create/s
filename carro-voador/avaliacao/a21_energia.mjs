// Agente 21 — auditoria de conservação de energia na simulação integrada (src/sim/veiculo.js).
// Para cada passo: ΔE_mec (cinética + rotacional + potencial) contra o trabalho das forças externas sem gravidade,
//   W = F_mundo·(v0+v1)/2·dt + M·(ω0+ω1)/2·dt,
// com F, M reconstruídos de s._ultimoRes (rotores + aero + rodas + casco) — o mesmo que a montagem somou.
// Também: trabalho por componente (rotores devem ter F·v_cubo ≤ P_eixo; aero/rodas/casco ≤ 0 sem vento e sem motor)
// e balanço elétrico (química = terminal + perdas; terminal = Σ P_demanda·dt quando não limitada).
// Uso: node avaliacao/a21_energia.mjs
import { readFileSync } from 'node:fs';
import { Simulacao, COMANDO_NEUTRO } from '../src/sim/veiculo.js';
import { energiaMecanica } from '../src/fisica/corpo_rigido.js';
import { add, scale, dot, cross, qRot, sub } from '../src/util/vetor.js';

const p = JSON.parse(readFileSync(new URL('../projeto.json', import.meta.url), 'utf8'));
const W = p.massa.mtow_kg * p.constantes.g;

function auditar(nome, s, comandos, t_s, { aoPasso } = {}) {
  const dt = s.dt;
  const ac = { W: 0, Wrot: 0, Waero: 0, Wrodas: 0, Wcasco: 0, Peixo: 0, rotExcesso: 0, resid: 0, residMax: 0,
    passosEcresce: 0, dEmaxPos: 0, Pdem: 0, Pforn: 0, Prot_el: 0, limitados: 0, gravBias: 0 };
  const E0 = energiaMecanica(s.estado, s.mi, s.g).total_J;
  const bat0 = { q: s.bateria.energiaQuimica_J, t: s.bateria.energiaTerminal_J, l: s.bateria.perdas_J };
  const n = Math.round(t_s / dt);
  for (let i = 0; i < n; i++) {
    s.comandos = typeof comandos === 'function' ? comandos(s, i) : comandos;
    const e0 = s.estado;
    const Ea = energiaMecanica(e0, s.mi, s.g).total_J;
    s.passo();
    const e1 = s.estado;
    const Eb = energiaMecanica(e1, s.mi, s.g).total_J;
    const R = s._ultimoRes;
    const vm = scale(add(e0.vel, e1.vel), 0.5), wm = scale(add(e0.omega, e1.omega), 0.5);
    const pot = (F, M) => dot(qRot(e0.q, F), vm) + dot(M, wm); // F no corpo → mundo com q0 (como integrar)
    const comps = { rot: [0, 0, 0], rotM: [0, 0, 0] };
    let Prot = 0;
    for (const r of R.resRot) {
      Prot += pot(r.F, r.M);
      // potência no próprio rotor: F·u_cubo (vel. do cubo rel. ao ar) ≤ P_eixo ;  torque de reação · ω também
      ac.Peixo += r.P_eixo_W * dt;
    }
    const Paero = pot(R.resAero.F, R.resAero.M);
    const Prodas = pot(R.resRodas.F, R.resRodas.M);
    const Pcasco = pot(R.resCasco.F, R.resCasco.M);
    const Ptot = Prot + Paero + Prodas + Pcasco;
    ac.W += Ptot * dt; ac.Wrot += Prot * dt; ac.Waero += Paero * dt; ac.Wrodas += Prodas * dt; ac.Wcasco += Pcasco * dt;
    // viés analítico do Euler semi-implícito na energia potencial: m·g·(v1y − vm_y)·dt = m·g·a_y·dt²/2
    ac.gravBias += s.mi.massa_kg * s.g * (e1.vel[1] - vm[1]) * dt;
    const res = (Eb - Ea) - Ptot * dt;
    ac.resid += res; ac.residMax = Math.max(ac.residMax, Math.abs(res));
    if (Eb - Ea > 1e-9) { ac.passosEcresce++; ac.dEmaxPos = Math.max(ac.dEmaxPos, Eb - Ea); }
    ac.Pdem += R.P_total * dt; ac.Pforn += R.resBat.P_fornecida_W * dt; ac.Prot_el += R.P_rot * dt;
    if (R.resBat.limitada) ac.limitados++;
    if (aoPasso) aoPasso(s, R);
  }
  const E1 = energiaMecanica(s.estado, s.mi, s.g).total_J;
  const b = s.bateria;
  const dq = b.energiaQuimica_J - bat0.q, dtm = b.energiaTerminal_J - bat0.t, dl = b.perdas_J - bat0.l;
  const out = {
    caso: nome, t_s,
    dE_mec_kJ: (E1 - E0) / 1e3, W_externo_kJ: ac.W / 1e3,
    residuo_kJ: (E1 - E0 - ac.W) / 1e3, vies_gravidade_previsto_kJ: ac.gravBias / 1e3,
    residuo_max_passo_J: ac.residMax,
    W_rotores_kJ: ac.Wrot / 1e3, E_eixo_rotores_kJ: ac.Peixo / 1e3, W_aero_kJ: ac.Waero / 1e3,
    W_rodas_kJ: ac.Wrodas / 1e3, W_casco_kJ: ac.Wcasco / 1e3,
    passos_com_E_crescendo: ac.passosEcresce, maior_dE_pos_J: ac.dEmaxPos,
    bat_quimica_kJ: dq / 1e3, bat_terminal_kJ: dtm / 1e3, bat_perdas_kJ: dl / 1e3,
    bat_quimica_menos_terminal_menos_perdas_J: dq - dtm - dl,
    soma_Pdemanda_dt_kJ: ac.Pdem / 1e3, soma_Pfornecida_dt_kJ: ac.Pforn / 1e3,
    demanda_menos_terminal_kJ: (ac.Pdem - dtm) / 1e3, passos_limitados: ac.limitados,
    pos_final: s.estado.pos.map((x) => +x.toFixed(2)), vel_final: s.estado.vel.map((x) => +x.toFixed(2)),
  };
  return out;
}

const resultados = [];
const cmdPairar = (T) => {
  const c = COMANDO_NEUTRO();
  c.abertura_braco_cmd = 1; c.modo_rodas = 'voo';
  c.rotores = [0, 1, 2, 3].map(() => ({ T_cmd_N: T, delta_cmd_rad: 0 }));
  return c;
};

// 1) Queda livre com rotores desligados (braços dobrados, asa fechada) a partir de 50 m, 3 s
{
  const s = new Simulacao(p, { estadoInicial: { pairando: 50 }, bracosAbertos: false });
  resultados.push(auditar('queda livre, braços dobrados, 3 s', s, COMANDO_NEUTRO(), 3));
}
// 2) Pairar com T_cmd = W/4 constante, braços abertos, 50 m, 5 s (sem controle: atitude livre)
{
  const s = new Simulacao(p, { estadoInicial: { pairando: 50 } });
  resultados.push(auditar('T_cmd = W/4 constante, 5 s', s, cmdPairar(W / 4), 5));
}
// 3) Subida: T_cmd = 1,1·W/4, 5 s
{
  const s = new Simulacao(p, { estadoInicial: { pairando: 50 } });
  resultados.push(auditar('T_cmd = 1,1·W/4 (subida), 5 s', s, cmdPairar(1.1 * W / 4), 5));
}
// 4) Planeio: asa aberta, V = 50 m/s, rotores 0 (braços dobrados), 300 m, 10 s
{
  const s = new Simulacao(p, { estadoInicial: { pairando: 300, V_m_s: 50, asa: 1 }, bracosAbertos: false });
  const c = COMANDO_NEUTRO(); c.abertura_asa_cmd = 1; c.modo_rodas = 'voo';
  resultados.push(auditar('planeio V0=50 m/s, asa aberta, sem motor, 10 s', s, c, 10));
}
// 5) Estrada: carro rodando livre a 100 km/h, sem motor e sem freio, 20 s
{
  const s = new Simulacao(p, { estadoInicial: 'chao', bracosAbertos: false });
  s.rodar(1.0);
  s.estado.vel = [100 / 3.6, 0, 0];
  for (const w of s.rodas.rodas) w.Omega = (100 / 3.6) / s.rodas.r;
  // energia cinética das rodas não está no corpo rígido: registrar
  const Erodas0 = s.rodas.rodas.reduce((a, w) => a + 0.5 * s.rodas.I * w.Omega ** 2, 0);
  const r = auditar('estrada, rodando livre de 100 km/h, 20 s', s, COMANDO_NEUTRO(), 20);
  const Erodas1 = s.rodas.rodas.reduce((a, w) => a + 0.5 * s.rodas.I * w.Omega ** 2, 0);
  r.dE_rodas_inercia_kJ = (Erodas1 - Erodas0) / 1e3;
  resultados.push(r);
}
// 6) Bateria no limite: SoC 0,3 com T_cmd = 1,15·W/4 (pede > 8C), 5 s
{
  const s = new Simulacao(p, { estadoInicial: { pairando: 50 }, soc_inicial: 0.3 });
  let maxExc = 0;
  const r = auditar('bateria limitada: SoC 0,3, T_cmd 1,15·W/4, 5 s', s, cmdPairar(1.15 * W / 4), 5, {
    aoPasso: (s2, R) => { maxExc = Math.max(maxExc, R.P_total - R.resBat.P_fornecida_W); },
  });
  r.maior_excesso_demanda_sobre_fornecida_W = maxExc;
  resultados.push(r);
}
// 7) Estrada com acelerador pleno a partir de 80 km/h e P disponível limitada (SoC 0,02): rodas + bateria
{
  const s = new Simulacao(p, { estadoInicial: 'chao', bracosAbertos: false, soc_inicial: 0.02 });
  s.rodar(0.5);
  s.estado.vel = [80 / 3.6, 0, 0];
  for (const w of s.rodas.rodas) w.Omega = (80 / 3.6) / s.rodas.r;
  const c = COMANDO_NEUTRO(); c.acelerador = 1;
  let maxExc = 0;
  const r = auditar('estrada, acelerador pleno, SoC 0,02, 5 s', s, c, 5, {
    aoPasso: (s2, R) => { maxExc = Math.max(maxExc, R.P_total - R.resBat.P_fornecida_W); },
  });
  r.maior_excesso_demanda_sobre_fornecida_W = maxExc;
  resultados.push(r);
}

for (const r of resultados) {
  console.log('\n== ' + r.caso);
  for (const [k, v] of Object.entries(r)) if (k !== 'caso') console.log(`  ${k.padEnd(44)} ${typeof v === 'number' ? (Math.abs(v) > 1e-3 || v === 0 ? v.toFixed(4) : v.toExponential(3)) : JSON.stringify(v)}`);
}
