// Testes de unidade do rotor (agente 2). Rodar: node --test src/rotores/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Rotor, potenciaPairarIdeal, resolverInducao, eficienciaMotor } from './rotor.js';

const projeto = JSON.parse(fs.readFileSync(new URL('../../projeto.json', import.meta.url)));
const dt = projeto.simulacao.dt_s; // [s]
const rho0 = projeto.constantes.rho0; // [kg/m³]
const W = projeto.massa.mtow_kg * projeto.constantes.g; // [N]
const Th = W / 4; // [N]

/** Roda o rotor n passos com a mesma entrada; devolve a última saída. */
function rodar(r, n, entrada) {
  let s;
  for (let i = 0; i < n; i++) s = r.passo(dt, entrada);
  return s;
}
const pairar = (T = Th, extra = {}) => ({ T_cmd_N: T, delta_cmd_rad: 0, abertura_braco_cmd: 1, u_ar_corpo: [0, 0, 0], rho: rho0, h_solo_m: Infinity, P_max_disponivel_W: Infinity, ...extra });

test('figura de mérito 0,70 em pairar com W/4 e P elétrica ≈ 91 kW', (t) => {
  const r = new Rotor(projeto, 0, [0, 0, 0]);
  const s = rodar(r, 480, pairar());
  const FM = potenciaPairarIdeal(Th, rho0, r.A) / s.P_eixo_W;
  t.diagnostic(`FM = ${FM.toFixed(4)}, P_eixo = ${(s.P_eixo_W / 1e3).toFixed(2)} kW, P_el = ${(s.P_eletrica_W / 1e3).toFixed(2)} kW, Ω = ${s.Omega_rad_s.toFixed(1)} rad/s, κ = ${r.kappa}, Cd0 = ${r.Cd0.toFixed(4)}, C_T = ${r.C_T.toFixed(5)}`);
  assert.ok(Math.abs(FM - 0.7) < 0.01);
  assert.ok(Math.abs(s.P_eixo_W - 82e3) < 1.5e3);
  assert.ok(Math.abs(s.P_eletrica_W - 91e3) < 2e3);
  assert.ok(Math.abs(s.Omega_rad_s * r.R - 190) < 2);
  assert.ok(Math.abs(potenciaPairarIdeal(Th, rho0, r.A) - 57.6e3) < 0.5e3);
});

test('T/W máximo com 4 motores a 110 kW de eixo ≈ 1,2', (t) => {
  const r = new Rotor(projeto, 0, [0, 0, 0]);
  const s = rodar(r, 480, pairar(1e5));
  const TW = (4 * s.T_N) / W;
  t.diagnostic(`T_max por rotor = ${s.T_N.toFixed(1)} N, T/W = ${TW.toFixed(4)}, P_eixo = ${s.P_eixo_W.toFixed(0)} W`);
  assert.ok(s.saturado);
  assert.ok(Math.abs(s.P_eixo_W - 110e3) < 50);
  assert.ok(TW > 1.15 && TW < 1.25);
});

test('efeito solo: mais empuxo à mesma potência perto do chão (Cheeseman–Bennett)', (t) => {
  const r = new Rotor(projeto, 0, [0, 0, 0]);
  const R = r.R;
  const P_oge = r.desempenho(Th, 0, 0, rho0).P;
  for (const z of [0.5 * R, 1 * R, 2 * R]) {
    const P_ige = r.desempenho(Th, 0, 0, rho0, z).P;
    assert.ok(P_ige < P_oge);
    // empuxo no solo com a mesma potência do pairar fora do solo
    const T_ige = r._empuxoPorPotencia(P_oge, 3 * Th, 0, 0, rho0, z, 1);
    const esperado = 1 / (1 - (R / (4 * z)) ** 2);
    t.diagnostic(`z/R = ${z / R}: T_IGE/T_OGE = ${(T_ige / Th).toFixed(4)} (CB ${esperado.toFixed(4)})`);
    assert.ok(Math.abs(T_ige / Th - esperado) < 0.01);
  }
  // abaixo de 0,5R satura em 0,5R; longe do chão não muda
  assert.equal(r.desempenho(Th, 0, 0, rho0, 0.1).P, r.desempenho(Th, 0, 0, rho0, 0.5 * R).P);
  assert.ok(Math.abs(r.desempenho(Th, 0, 0, rho0, 50).P - P_oge) / P_oge < 1e-3);
});

test('atraso de 1ª ordem: 63% do degrau em τ = 50 ms', () => {
  const r = new Rotor(projeto, 0, [0, 0, 0]);
  rodar(r, 480, pairar(1000));
  const n = Math.round(projeto.rotores.tau_motor_s / dt); // 12 passos
  const s = rodar(r, n, pairar(2000));
  const frac = (s.T_N - 1000) / 1000;
  assert.ok(Math.abs(frac - 0.632) < 0.01, `fração ${frac}`);
});

test('saturação pela bateria: P_eletrica ≤ P_max_disponivel e empuxo vem da potência', () => {
  const r = new Rotor(projeto, 0, [0, 0, 0]);
  const s = rodar(r, 480, pairar(Th, { P_max_disponivel_W: 60e3 }));
  assert.ok(s.saturado);
  assert.ok(s.P_eletrica_W <= 60e3 * (1 + 1e-6));
  assert.ok(s.P_eletrica_W > 59e3);
  assert.ok(s.T_N < Th && s.T_N > 0.6 * Th);
  // sem limite: não saturado
  const r2 = new Rotor(projeto, 0, [0, 0, 0]);
  assert.equal(rodar(r2, 480, pairar(Th)).saturado, false);
});

test('falha: T e P caem a zero com o atraso; rotor marcado falho', () => {
  const r = new Rotor(projeto, 0, [0, 0, 0]);
  rodar(r, 480, pairar());
  r.falhar();
  const s1 = rodar(r, Math.round(0.05 / dt), pairar());
  assert.ok(s1.falho);
  assert.ok(s1.T_N > 0.25 * Th && s1.T_N < 0.5 * Th); // ≈ 37% após τ
  const s2 = rodar(r, 240, pairar());
  assert.ok(s2.T_N < 1e-3 * Th && s2.P_eixo_W < 100 && s2.P_eletrica_W < 200);
});

test('torque de reação: rotor 1 horário δ=0 dá My > 0; rotor 2 dá My < 0', () => {
  const r1 = new Rotor(projeto, 0, [0, 0, 0]);
  const s1 = rodar(r1, 480, pairar());
  // momento de reação puro (sem r×F): r1 está em z = −1,3, x = 1,7 → r×F tem só componentes x e z
  assert.ok(s1.M[1] > 0);
  assert.ok(Math.abs(s1.M[1] - s1.Q_Nm) < 1e-6);
  assert.ok(Math.abs(s1.Q_Nm - s1.P_eixo_W / s1.Omega_rad_s) < 1e-6);
  const r2 = new Rotor(projeto, 1, [0, 0, 0]);
  assert.ok(rodar(r2, 480, pairar()).M[1] < 0);
});

test('eficiência propulsiva no cruzeiro axial (V = 55,6 m/s, T = 260 N) entre 0,80 e 0,88', (t) => {
  const r = new Rotor(projeto, 0, [0, 0, 0], { delta_inicial_rad: Math.PI / 2 });
  const V = 55.6;
  const s = rodar(r, 480, { T_cmd_N: 260, delta_cmd_rad: Math.PI / 2, abertura_braco_cmd: 1, u_ar_corpo: [V, 0, 0], rho: rho0 });
  const eta = (s.T_N * V) / s.P_eixo_W;
  t.diagnostic(`η_prop = ${eta.toFixed(4)}, P_eixo = ${s.P_eixo_W.toFixed(0)} W, P_el = ${s.P_eletrica_W.toFixed(0)} W, ΩR = ${(s.Omega_rad_s * r.R).toFixed(1)} m/s, η_motor = ${s.eta_motor.toFixed(3)}`);
  assert.ok(Math.abs(s.T_N - 260) < 0.5);
  assert.ok(eta > 0.84 && eta < 0.86);
  assert.ok(s.F[0] > 259); // empuxo para frente
});

test('continuidade de T e P varrendo V_z de −30 a +60 m/s e μ de 0 a 0,4', () => {
  const r = new Rotor(projeto, 0, [0, 0, 0]);
  const Vt = r.Vponta_pairar;
  for (const T of [Th, 0.5 * Th]) {
    for (let im = 0; im <= 40; im++) {
      const Vx = (im / 100) * Vt; // μ ≈ 0..0,4 (em relação à ponta de pairar)
      let ant = null;
      for (let Vz = -30; Vz <= 60 + 1e-9; Vz += 0.05) {
        const d = r.desempenho(T, Vz, Vx, rho0);
        for (const v of [d.P, d.v_i, d.H, d.Omega]) assert.ok(Number.isFinite(v), `NaN em Vz=${Vz} Vx=${Vx}`);
        if (ant) {
          assert.ok(Math.abs(d.P - ant.P) < 1500, `salto de P em Vz=${Vz.toFixed(2)} Vx=${Vx}: ${ant.P}→${d.P}`);
          assert.ok(Math.abs(d.v_i - ant.v_i) < 0.6, `salto de v_i em Vz=${Vz.toFixed(2)} Vx=${Vx}`);
        }
        ant = d;
      }
    }
  }
  // varredura também pela dinâmica (com saturação): T e P sem saltos
  let antT = null, antP = null;
  for (let Vz = -30; Vz <= 60; Vz += 1) {
    const rr = new Rotor(projeto, 0, [0, 0, 0]);
    const s = rodar(rr, 120, pairar(Th, { u_ar_corpo: [0, Vz, 0] }));
    assert.ok(Number.isFinite(s.T_N) && Number.isFinite(s.P_eixo_W));
    if (antT !== null) {
      assert.ok(Math.abs(s.T_N - antT) < 100, `salto de T em Vz=${Vz}`);
      assert.ok(Math.abs(s.P_eixo_W - antP) < 6000, `salto de P em Vz=${Vz}`);
    }
    antT = s.T_N; antP = s.P_eixo_W;
  }
});

test('resolverInducao: limites clássicos', () => {
  const A = Math.PI;
  const vh = Math.sqrt(Th / (2 * rho0 * A));
  assert.ok(Math.abs(resolverInducao(Th, rho0, A, 0, 0) - vh) < 1e-9);
  // subida axial: v = −V/2 + √(V²/4 + v_h²)
  const V = 10;
  assert.ok(Math.abs(resolverInducao(Th, rho0, A, V, 0) - (-V / 2 + Math.sqrt(V * V / 4 + vh * vh))) < 1e-6);
  // translação rápida: v ≈ v_h²/V_x
  assert.ok(Math.abs(resolverInducao(Th, rho0, A, 0, 60) - (vh * vh) / 60) / ((vh * vh) / 60) < 0.02);
  // moinho: V_z = −3 v_h
  const x = -3;
  assert.ok(Math.abs(resolverInducao(Th, rho0, A, x * vh, 0) / vh - (-x / 2 - Math.sqrt(x * x / 4 - 1))) < 1e-9);
  assert.equal(resolverInducao(0, rho0, A, 5, 5), 0);
});

test('eficiência do motor: 0,90 em carga alta, 0,85 em 15%, cai abaixo', () => {
  assert.equal(eficienciaMotor(0.8), 0.9);
  assert.ok(Math.abs(eficienciaMotor(0.15) - 0.85) < 1e-12);
  assert.ok(eficienciaMotor(0.05) < 0.85);
  for (let x = 0; x < 1; x += 0.001) assert.ok(Math.abs(eficienciaMotor(x + 0.001) - eficienciaMotor(x)) < 0.01);
});

test('braço: sem abertura total T = 0; posição interpola; inclinação limitada em taxa e faixa', () => {
  const r = new Rotor(projeto, 0, [0, 0, 0], { abertura_inicial: 0 });
  assert.deepEqual(r.posicao, projeto.rotores.posicoes_dobrado_m[0]);
  let s = rodar(r, Math.round(3 / dt), pairar());
  assert.equal(s.T_N, 0);
  assert.ok(Math.abs(s.abertura_braco - 0.5) < 0.01);
  s = rodar(r, Math.round(3.1 / dt), pairar());
  assert.equal(s.abertura_braco, 1);
  assert.deepEqual(s.posicao_corpo_cg, projeto.rotores.posicoes_m[0]);
  s = rodar(r, 240, pairar());
  assert.ok(s.T_N > 0.9 * Th);
  // inclinação: 1 s a 0,6 rad/s
  s = rodar(r, 240, pairar(Th, { delta_cmd_rad: 3 }));
  assert.ok(Math.abs(s.delta_rad - 0.6) < 1e-6);
  s = rodar(r, 2400, pairar(Th, { delta_cmd_rad: 3 }));
  assert.ok(Math.abs(s.delta_rad - projeto.rotores.inclinacao_max_rad) < 1e-9);
  // CG deslocado
  const r2 = new Rotor(projeto, 3, [0.1, -0.2, 0]);
  assert.deepEqual(r2.posicao.map((v) => +v.toFixed(9)), [-1.8, 0.65, 1.3]);
});

test('força H opõe-se ao movimento no plano', () => {
  const r = new Rotor(projeto, 0, [0, 0, 0]);
  const s = rodar(r, 480, pairar(Th, { u_ar_corpo: [30, 0, 0] }));
  assert.ok(s.H_N > 0 && s.F[0] < 0);
  assert.ok(Math.abs(s.F[0] + s.H_N) < 1e-9);
});

test('esteira: atinge ponto abaixo do disco, não um acima; deflexão pelo vento', () => {
  const r = new Rotor(projeto, 0, [0, 0, 0]);
  rodar(r, 480, pairar());
  const c = r.posicao;
  const abaixo = r.velocidadeEsteira([c[0], c[1] - 0.5, c[2]]);
  const longe = r.velocidadeEsteira([c[0], c[1] - 20, c[2]]);
  const acima = r.velocidadeEsteira([c[0], c[1] + 0.5, c[2]]);
  const fora = r.velocidadeEsteira([c[0] + 2, c[1] - 0.5, c[2]]);
  assert.ok(abaixo[1] < -r.v_induzida_m_s * 0.9 && abaixo[1] > -2 * r.v_induzida_m_s);
  assert.ok(longe[1] < -1.85 * r.v_induzida_m_s || longe[1] === 0);
  assert.deepEqual(acima, [0, 0, 0]);
  assert.deepEqual(fora, [0, 0, 0]);
  // contração: em 3R abaixo, raio ≈ 0,72 R → ponto a 0,85 R do eixo fica fora
  assert.deepEqual(r.velocidadeEsteira([c[0] + 0.85, c[1] - 3, c[2]]), [0, 0, 0]);
  assert.ok(r.velocidadeEsteira([c[0] + 0.5, c[1] - 3, c[2]])[1] < 0);
  // carro avançando a 20 m/s: a esteira é levada para trás (−x)
  rodar(r, 480, pairar(Th, { u_ar_corpo: [20, 0, 0] }));
  const vi = r.v_induzida_m_s;
  const dz = 2; // m abaixo
  const recuo = (dz * 20) / (2 * vi); // [m] deslocamento para trás do eixo da esteira
  assert.ok(r.velocidadeEsteira([c[0] - recuo, c[1] - dz, c[2]])[1] < 0);
  assert.deepEqual(r.velocidadeEsteira([c[0], c[1] - dz, c[2]]), [0, 0, 0]);
});

test('falha em cruzeiro: Q e P decaem juntos e suavemente (sem torque fantasma)', () => {
  const r = new Rotor(projeto, 0, [0, 0, 0], { delta_inicial_rad: Math.PI / 2 });
  const ent = { T_cmd_N: 260, delta_cmd_rad: Math.PI / 2, abertura_braco_cmd: 1, u_ar_corpo: [55, 0, 0], rho: rho0 };
  const s0 = rodar(r, 480, ent);
  r.falhar();
  let ant = s0;
  for (let i = 0; i < 480; i++) {
    const s = r.passo(dt, ent);
    // coerência: Q·Ω ≤ P (igual enquanto Ω ≥ Ω_min) e Q nunca acima do valor de cruzeiro
    assert.ok(s.Q_Nm * s.Omega_rad_s <= s.P_eixo_W * (1 + 1e-9) + 1e-9);
    assert.ok(s.Q_Nm <= ant.Q_Nm * (1 + 1e-9) + 1e-9, 'Q deve decair monotonamente');
    assert.ok(Math.abs(s.Q_Nm - ant.Q_Nm) < 0.1 * s0.Q_Nm, 'sem degrau em Q');
    ant = s;
  }
  const s50 = ant;
  assert.ok(s50.Q_Nm < 1e-3 * s0.Q_Nm && s50.P_eixo_W < 1);
  // após 4τ o torque já é < 5% do inicial
  const r2 = new Rotor(projeto, 0, [0, 0, 0], { delta_inicial_rad: Math.PI / 2 });
  const q0 = rodar(r2, 480, ent).Q_Nm;
  r2.falhar();
  assert.ok(rodar(r2, Math.round(0.2 / dt), ent).Q_Nm < 0.05 * q0);
});

test('entradas não finitas são saneadas', () => {
  const r = new Rotor(projeto, 0, [0, 0, 0]);
  let s = rodar(r, 240, pairar(Infinity));
  assert.ok(Number.isFinite(s.T_N) && s.T_N > 3000 && s.saturado);
  s = rodar(r, 10, pairar(NaN, { rho: NaN, u_ar_corpo: [NaN, Infinity, 0], h_solo_m: NaN, delta_cmd_rad: NaN, P_max_disponivel_W: NaN }));
  for (const v of [...s.F, ...s.M, s.T_N, s.P_eixo_W, s.P_eletrica_W, s.Omega_rad_s, s.delta_rad]) assert.ok(Number.isFinite(v));
  s = rodar(r, 240, pairar(Th));
  assert.ok(Math.abs(s.T_N - Th) < 1);
});

test('teto elétrico respeitado em qualquer valor, inclusive abaixo da potência de perfil', () => {
  for (const Pd of [0, 300, 1000, 5000, 20e3, 60e3, 100e3]) {
    const r = new Rotor(projeto, 0, [0, 0, 0]);
    for (let i = 0; i < 240; i++) {
      const s = r.passo(dt, pairar(Th, { P_max_disponivel_W: Pd, u_ar_corpo: [10, 2, 0] }));
      assert.ok(s.P_eletrica_W <= Pd * (1 + 1e-9) + 1e-9, `P_el ${s.P_eletrica_W} > ${Pd}`);
    }
  }
});

test('motores redundantes (motores_por_rotor = 2): falha de um enrolamento corta metade; segunda para o rotor', (t) => {
  const p2 = structuredClone(projeto);
  p2.rotores.motores_por_rotor = 2;
  const r = new Rotor(p2, 0, [0, 0, 0]);
  let s = rodar(r, 480, pairar(Th));
  assert.equal(s.fracao_potencia, 1);
  assert.ok(Math.abs(s.T_N - Th) < 1 && s.T_max_N > 3500);
  const Tmax1 = s.T_max_N;
  r.falhar();
  assert.equal(r.falho, false);
  assert.equal(r.fracao_potencia, 0.5);
  s = rodar(r, 480, pairar(1e5));
  t.diagnostic(`1 motor: T_max = ${s.T_N.toFixed(0)} N (antes ${Tmax1.toFixed(0)} N), P = ${s.P_eixo_W.toFixed(0)} W, η = ${s.eta_motor}`);
  assert.ok(Math.abs(s.P_limite_eixo_W - 55e3) < 1 && Math.abs(s.P_eixo_W - 55e3) < 50);
  assert.ok(s.T_N > 0.5 * Th && s.saturado && !s.falho && s.Omega_rad_s > 100);
  assert.ok(Math.abs(s.T_max_N - s.T_N) < 5);
  assert.equal(s.eta_motor, projeto.rotores.eta_motor_inversor_pico); // carga relativa ao teto reduzido
  r.falhar();
  assert.equal(r.falho, true);
  assert.equal(r.fracao_potencia, 0);
  s = rodar(r, 240, pairar(Th));
  assert.ok(s.T_N < 1 && s.P_eixo_W < 1 && s.T_max_N === 0);
  // padrão (1 motor): uma falha já para o rotor
  const r1 = new Rotor(projeto, 0, [0, 0, 0]);
  r1.falhar();
  assert.equal(r1.falho, true);
  assert.equal(r1.fracao_potencia, 0);
});
