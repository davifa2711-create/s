// Testes do modo estrada (agente 6). Usam integrador e terreno mínimos de _teste_util.js (não dependem de src/fisica/).
// Carro: 1200 kg, Ixx 450, Iyy 1900, Izz 1700 kg·m², dt = 1/240 s, g = 9,81 m/s²,
// arrasto aerodinâmico do teste ½·ρ·(0,30·2,1 m²)·v² aplicado fora de Rodas.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Rodas } from './rodas.js';
import { massaInerciaTeste, cgAproximado, integrar, TerrenoTeste, arrastoCorpo } from './_teste_util.js';
import { add, norm, qToEuler } from '../util/vetor.js';

const projeto = JSON.parse(fs.readFileSync(new URL('../../projeto.json', import.meta.url)));
const cg = cgAproximado(projeto);
const mi = massaInerciaTeste();
const dt = projeto.simulacao.dt_s;
const g = projeto.constantes.g;
const KMH = 1 / 3.6;

/** Cria uma simulação mínima: carro parado (CG na altura estática de projeto) sobre o terreno. */
function criarSim({ terreno = new TerrenoTeste(), pos, vel = [0, 0, 0], q = [1, 0, 0, 0], omega = [0, 0, 0], modo = 'estrada' } = {}) {
  const rodas = new Rodas(projeto, cg);
  const s = {
    rodas, terreno, t: 0, modo, energia_J: 0, ultimo: null,
    estado: { pos: pos ?? [0, 1.0 + cg[1], 0], vel, q, omega },
    passo(cmd = {}) {
      const r = rodas.passo(dt, { estado: s.estado, terreno, modo: s.modo, P_max_disponivel_W: Infinity, ...cmd });
      const Fa = arrastoCorpo(s.estado);                       // [N] corpo
      s.estado = integrar(s.estado, add(r.F, Fa), r.M, mi, g, dt);
      s.t += dt;
      s.energia_J += r.P_eletrica_W * dt;                       // [J]
      s.ultimo = r;
      return r;
    },
    get V() { return norm(s.estado.vel); },
  };
  // rodas com Ω coerente com a velocidade inicial
  const V0 = norm(vel);
  for (const w of rodas.rodas) w.Omega = V0 / rodas.r;
  return s;
}

/** Controle PI simples de velocidade com o acelerador (e freio se passar muito). */
function controladorVelocidade(Valvo) {
  let I = 0;
  return (s) => {
    const err = Valvo - s.V; // [m/s]
    I = Math.min(Math.max(I + err * dt, -5), 5);
    const u = 0.6 * err + 0.4 * I;
    return { acelerador: Math.min(1, Math.max(0, u)), freio: u < -0.5 ? Math.min(1, -u - 0.5) : 0 };
  };
}

test('assentamento estático sem oscilação persistente e CG na posição de projeto', () => {
  const s = criarSim({ pos: [0, 1.0 + cg[1] + 0.03, 0] }); // solto 3 cm acima
  const ys = [];
  for (let i = 0; i < 240 * 4; i++) { s.passo(); if (s.t > 3) ys.push(s.estado.pos[1]); }
  const amp = Math.max(...ys) - Math.min(...ys);
  const erro = s.estado.pos[1] - (1.0 + cg[1]);
  const ang = qToEuler(s.estado.q);
  console.log(`  assentamento: erro de altura do CG ${(erro * 1000).toFixed(2)} mm, oscilação no último 1 s ${(amp * 1e6).toFixed(2)} µm, ` +
    `arfagem ${(ang.theta * 180 / Math.PI).toFixed(3)}°, compressões ${s.rodas.rodas.map((w) => w.x_s.toFixed(4)).join(' ')} m`);
  assert.ok(Math.abs(erro) < 0.01, 'CG perto da altura de projeto (chão a y = −1,0 de O)');
  assert.ok(amp < 1e-4, 'sem oscilação persistente');
  assert.ok(Math.abs(s.estado.vel[0]) < 1e-3 && Math.abs(s.estado.vel[1]) < 1e-3);
  assert.ok(s.ultimo.tocando);
  const Fz = s.ultimo.forcas_normais_N.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(Fz - 1200 * g) < 5, 'soma das normais = peso');
});

test('0–100 km/h e frenagem 100–0', () => {
  const s = criarSim();
  for (let i = 0; i < 120; i++) s.passo();
  s.t = 0;
  while (s.V < 100 * KMH && s.t < 20) s.passo({ acelerador: 1 });
  const t100 = s.t;
  console.log(`  0–100 km/h: ${t100.toFixed(2)} s, energia ${(s.energia_J / 3600).toFixed(1)} Wh`);
  assert.ok(t100 > 6 && t100 < 9.5, `0–100 em ${t100} s`);

  // frenagem total a partir de 100 km/h (ABS ligado)
  const x0 = s.estado.pos[0];
  const t0 = s.t;
  let kMed = 0, n = 0;
  s.energia_J = 0;
  while (s.estado.vel[0] > 0.01 && s.t - t0 < 15) {
    const r = s.passo({ freio: 1 });
    if (s.V > 10) { kMed += r.escorregamento.reduce((a, b) => a + b, 0) / 4; n++; }
  }
  const dist = s.estado.pos[0] - x0, tf = s.t - t0;
  const desacel = (100 * KMH) ** 2 / (2 * dist); // [m/s²] média equivalente
  console.log(`  100–0 km/h: ${dist.toFixed(1)} m em ${tf.toFixed(2)} s, desaceleração média ${desacel.toFixed(2)} m/s² ` +
    `(${(desacel / g).toFixed(2)} g), κ médio ${(kMed / n).toFixed(3)}, energia regenerada ${(-s.energia_J / 3600).toFixed(1)} Wh`);
  assert.ok(dist > 36 && dist < 46, `distância ${dist}`);
  assert.ok(s.energia_J < 0, 'houve regeneração');
  // fica parado sem jitter
  for (let i = 0; i < 480; i++) s.passo({ freio: 1 });
  assert.ok(s.V < 1e-3);
  assert.ok(s.rodas.rodas.every((w) => w.Omega === 0));
});

test('potência e consumo a 100 km/h constante (referência 143 Wh/km)', () => {
  const s = criarSim({ vel: [100 * KMH, 0, 0] });
  const ctl = controladorVelocidade(100 * KMH);
  for (let i = 0; i < 240 * 30; i++) s.passo(ctl(s));
  s.energia_J = 0;
  const x0 = s.estado.pos[0];
  let Pm = 0, n = 0;
  for (let i = 0; i < 240 * 30; i++) { const r = s.passo(ctl(s)); Pm += r.P_eletrica_W; n++; }
  const km = (s.estado.pos[0] - x0) / 1000;
  const Whkm = s.energia_J / 3600 / km;
  console.log(`  100 km/h: V ${(s.V * 3.6).toFixed(2)} km/h, P_elétrica ${(Pm / n / 1000).toFixed(2)} kW, ${Whkm.toFixed(1)} Wh/km`);
  assert.ok(Math.abs(s.V - 100 * KMH) < 0.2);
  assert.ok(Whkm > 130 && Whkm < 160, `consumo ${Whkm}`);
});

test('subida de rampa de 10% a 50 km/h e parada nela com freio', () => {
  const terreno = new TerrenoTeste({ rampas: [{ x0: 60, x1: 5000, inclinacao: 0.10 }] });
  const s = criarSim({ terreno });
  const ctl = controladorVelocidade(50 * KMH);
  let Pm = 0, n = 0;
  while (s.estado.pos[0] < 400) { const r = s.passo(ctl(s)); if (s.estado.pos[0] > 250) { Pm += r.P_eletrica_W; n++; } }
  console.log(`  rampa 10%: V ${(s.V * 3.6).toFixed(1)} km/h, P_elétrica média ${(Pm / n / 1000).toFixed(1)} kW`);
  assert.ok(Math.abs(s.V - 50 * KMH) < 0.5);
  for (let i = 0; i < 240 * 8; i++) s.passo({ freio: 1 });
  const x1 = s.estado.pos[0];
  let vmax = 0;
  for (let i = 0; i < 240 * 20; i++) { s.passo({ freio: 1 }); vmax = Math.max(vmax, s.V); }
  const deriva = Math.abs(s.estado.pos[0] - x1);
  console.log(`  parado na rampa por 20 s: deriva ${(deriva * 1000).toFixed(4)} mm, |v| máx ${vmax.toExponential(2)} m/s`);
  assert.ok(deriva < 1e-3 && vmax < 1e-3, 'fica parado na rampa');
  // sem freio, desce a rampa
  for (let i = 0; i < 240 * 3; i++) s.passo({});
  assert.ok(s.estado.vel[0] < -0.5, 'sem freio o carro desce');
});

test('curva em regime permanente sem instabilidade', () => {
  const s = criarSim({ vel: [60 * KMH, 0, 0] });
  const ctl = controladorVelocidade(60 * KMH);
  const wy = [];
  let r;
  for (let i = 0; i < 240 * 30; i++) {
    r = s.passo({ ...ctl(s), direcao_rad: s.t > 2 ? 0.05 : 0 });
    if (s.t > 25) wy.push(s.estado.omega[1]);
  }
  const wmin = Math.min(...wy), wmax = Math.max(...wy);
  const ay = s.V * wmax; // [m/s²]
  const ang = qToEuler(s.estado.q);
  console.log(`  curva: V ${(s.V * 3.6).toFixed(1)} km/h, guinada ${wmax.toFixed(4)} rad/s, R ${(s.V / wmax).toFixed(1)} m, ` +
    `a_y ${(ay / g).toFixed(3)} g, rolagem ${(ang.phi * 180 / Math.PI).toFixed(2)}°, derivas ${r.angulo_deriva.map((a) => (a * 180 / Math.PI).toFixed(2)).join(' ')}°`);
  assert.ok(wmax > 0, 'direção > 0 → curva à esquerda (guinada +)');
  assert.ok(wmax - wmin < 1e-3, 'regime permanente');
  assert.ok(ang.phi > 0, 'carro rola para fora da curva (direita)');
  assert.ok(Math.abs(s.V - 60 * KMH) < 0.5);
});

test('energia não aparece do nada: rodando livre sem motor o carro desacelera', () => {
  const s = criarSim({ vel: [30, 0, 0] });
  let Vprev = s.V, sobe = 0;
  for (let i = 0; i < 240 * 30; i++) {
    const r = s.passo({});
    assert.equal(r.P_eletrica_W, 0);
    if (s.V > Vprev + 1e-9) sobe++;
    Vprev = s.V;
  }
  // energia cinética perdida ≥ trabalho de rolagem (sem arrasto seria Crr·m·g·d)
  console.log(`  livre: 30 → ${s.V.toFixed(2)} m/s em 30 s, passos com aumento de V: ${sobe}`);
  assert.ok(s.V < 25);
  assert.ok(sobe < 10);
});

test('modo voo: trem de pouso, sem tração, devolve velocidade de impacto', () => {
  const s = criarSim({ pos: [0, 1.0 + cg[1] + 0.3, 0], vel: [0, -2, 0], modo: 'voo' });
  let vimp = 0, tocouEm = null;
  for (let i = 0; i < 240 * 3; i++) {
    const r = s.passo({ acelerador: 1 });
    vimp = Math.max(vimp, r.v_impacto_m_s);
    if (r.tocando && tocouEm === null) tocouEm = s.t;
    assert.equal(r.P_eletrica_W, 0, 'sem tração em voo');
  }
  console.log(`  pouso: v_impacto ${vimp.toFixed(2)} m/s (latch ${s.rodas.v_toque_max_m_s.toFixed(2)}), tocou em ${tocouEm?.toFixed(3)} s`);
  assert.ok(vimp > 2 && vimp < 3.5);
  assert.ok(s.V < 0.01 && Math.abs(s.estado.vel[0]) < 1e-3);
});

// ---------------- Testes de regressão dos achados do agente 22 ----------------

test('regressão: roda girando para trás contra o acelerador não cria energia (η, nunca 1/η)', () => {
  const s = criarSim({ vel: [-10, 0, 0] });
  let Wmec = 0, Wel = 0;
  for (let i = 0; i < 240 * 3; i++) {
    const r = s.passo({ acelerador: 0.5 });
    Wmec += r.P_mec_motores_W * dt; // [J] trabalho mecânico real T·Ω
    Wel += r.P_eletrica_W * dt;     // [J]
  }
  const eta = projeto.estrada.motores_roda.eta;
  console.log(`  ré contra o acelerador: W_mec ${(Wmec / 1000).toFixed(1)} kJ, W_el ${(Wel / 1000).toFixed(1)} kJ, razão ${(Wel / Wmec).toFixed(3)}`);
  assert.ok(Wmec < 0, 'motor sendo freado (Ω < 0 com torque > 0)');
  assert.ok(Wel >= Wmec * eta - 1e-6 && Wel <= 0, 'devolve no máximo η·|W_mec|');
  // em tração normal: W_el ≥ W_mec/η
  const s2 = criarSim();
  let Wm2 = 0, We2 = 0;
  for (let i = 0; i < 240 * 3; i++) { const r = s2.passo({ acelerador: 1 }); Wm2 += r.P_mec_motores_W * dt; We2 += r.P_eletrica_W * dt; }
  assert.ok(We2 >= Wm2 / eta - 1e-6);
});

test('regressão: toque duro (6–12 m/s) sem oscilação passo a passo de Ω e Fx', () => {
  // (sem casco neste harness: com 5 m e 20 m/s o carro capota, o que só a montagem com o casco trata)
  for (const [h, vx] of [[2, 0], [5, 0], [2, 20], [3, 10]]) {
    const s = criarSim({ pos: [0, 1.0 + cg[1] + h, 0], vel: [vx, 0, 0], modo: 'voo' });
    for (const w of s.rodas.rodas) w.Omega = 0; // rodas paradas no ar (pior caso no toque)
    let ant = null, invO = 0, invF = 0, alterna = 0, FxMax = 0, FzMax = 0, vimp = 0;
    const hist = [[], [], [], []];
    // 8 s: sem casco neste teste, a queda de 5 m quica (batente elástico) antes de assentar
    for (let i = 0; i < 240 * 8; i++) {
      const r = s.passo({});
      vimp = Math.max(vimp, r.v_impacto_m_s);
      r.rodas.forEach((w, k) => {
        if (!w.no_chao) return;
        FxMax = Math.max(FxMax, Math.abs(w.Fx_N)); FzMax = Math.max(FzMax, w.Fz_N);
        assert.ok(Math.abs(w.Fx_N) <= projeto.estrada.pneu_pacejka.D_mu * w.Fz_N * 1.0001, '|Fx| ≤ μ·Fz');
        if (ant && ant[k].no_chao) {
          if (Math.sign(w.Omega_rad_s) * Math.sign(ant[k].O) < 0 && Math.abs(w.Omega_rad_s) > 5) invO++;
          if (Math.sign(w.Fx_N) * Math.sign(ant[k].F) < 0 && Math.abs(w.Fx_N) > 2000) { invF++; hist[k].push(i); }
        }
      });
      ant = r.rodas.map((w) => ({ O: w.Omega_rad_s, F: w.Fx_N, no_chao: w.no_chao }));
    }
    // "alternância": 3 inversões seguidas em passos consecutivos na mesma roda
    for (const hk of hist) for (let j = 2; j < hk.length; j++) if (hk[j] - hk[j - 2] === 2) alterna++;
    console.log(`  queda ${h} m, vx ${vx} m/s: v_toque ${vimp.toFixed(2)} m/s, Fz_max ${(FzMax / 1000).toFixed(1)} kN, ` +
      `|Fx|max ${(FxMax / 1000).toFixed(1)} kN, inversões Ω ${invO}, inversões Fx>2 kN ${invF}, alternâncias ${alterna}`);
    assert.equal(invO, 0, 'Ω não troca de sinal');
    assert.equal(alterna, 0, 'Fx não alterna a cada passo');
    assert.ok(invF <= 12);
    console.log(`    final: vx ${s.estado.vel[0].toFixed(3)} vy ${s.estado.vel[1].toFixed(4)} m/s`);
    assert.ok(Math.abs(s.estado.vel[1]) < 0.05, 'assentou');
    if (vx === 0) assert.ok(Math.abs(s.estado.vel[0]) < 0.05, 'sem deriva horizontal');
  }
});

test('regressão: roda no ar com acelerador não dispara; rotação limitada no chão', () => {
  const s = criarSim({ pos: [0, 50, 0], modo: 'estrada' });
  let Omax = 0;
  for (let i = 0; i < 240 * 2; i++) {
    s.estado.vel = [0, 0, 0]; s.estado.pos = [0, 50, 0]; // mantém no ar
    const r = s.passo({ acelerador: 1 });
    Omax = Math.max(Omax, ...r.rodas.map((w) => Math.abs(w.Omega_rad_s)));
    assert.equal(r.P_eletrica_W, 0, 'sem carga não há torque nem consumo');
  }
  assert.ok(Omax < 1e-9, `Ω no ar ${Omax}`);
  // no chão, acelerador cheio por muito tempo: periferia ≤ 180 km/h (corte do motor)
  const s2 = criarSim();
  for (let i = 0; i < 240 * 60; i++) s2.passo({ acelerador: 1 });
  const Om = Math.max(...s2.rodas.rodas.map((w) => w.Omega));
  console.log(`  acelerador cheio 60 s: V ${(s2.V * 3.6).toFixed(1)} km/h, Ω_tras ${Om.toFixed(1)} rad/s (máx ${s2.rodas.Omega_max.toFixed(1)})`);
  assert.ok(Om <= s2.rodas.Omega_max * 1.001);
});

test('regressão: comprimento livre da suspensão usa a massa real (opcoes.massa_kg)', () => {
  const padrao = new Rodas(projeto, cg);
  const leve = new Rodas(projeto, cg, { massa_kg: 1020 });
  const r = leve.compressoesEstaticas_m[0] / padrao.compressoesEstaticas_m[0];
  assert.ok(Math.abs(r - 1020 / 1200) < 1e-9);
  // assentado com 1020 kg o CG fica na altura de projeto
  const mi2 = { ...mi, massa_kg: 1020 };
  let e = { pos: [0, 1.0 + cg[1] + 0.02, 0], vel: [0, 0, 0], q: [1, 0, 0, 0], omega: [0, 0, 0] };
  const t = new TerrenoTeste();
  for (let i = 0; i < 240 * 4; i++) { const res = leve.passo(dt, { estado: e, terreno: t }); e = integrar(e, res.F, res.M, mi2, g, dt); }
  assert.ok(Math.abs(e.pos[1] - (1.0 + cg[1])) < 0.003, `erro ${e.pos[1] - (1.0 + cg[1])}`);
});
