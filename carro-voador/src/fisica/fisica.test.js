// Testes de unidade da física do corpo rígido (agente 1). Rodar: node --test src/fisica/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { calcularMassaInercia } from './inercia.js';
import { criarEstado, integrar, energiaMecanica } from './corpo_rigido.js';
import { Terreno } from './terreno.js';
import { ContatoCasco } from './contato.js';
import { m3MulV, qRot, norm, sub, qFromEuler, dot } from '../util/vetor.js';

const projeto = JSON.parse(fs.readFileSync(new URL('../../projeto.json', import.meta.url), 'utf8'));
const g = projeto.constantes.g; // m/s²
const dt = projeto.simulacao.dt_s; // s
const mi = calcularMassaInercia(projeto);
const fmt = (v) => v.map((x) => x.toFixed(4)).join(', ');

test('massa total e CG', (t) => {
  assert.ok(Math.abs(mi.massa_kg - 1200) < 1e-9, `massa = ${mi.massa_kg}`);
  t.diagnostic(`massa = ${mi.massa_kg} kg; CG rel. O = [${fmt(mi.cg_O_m)}] m`);
  // CG coerente: dentro da caixa envolvente, abaixo do meio (bateria/chassi baixos), simétrico em z.
  assert.ok(Math.abs(mi.cg_O_m[0]) < 0.3);
  assert.ok(mi.cg_O_m[1] < 0 && mi.cg_O_m[1] > -0.5);
  assert.ok(Math.abs(mi.cg_O_m[2]) < 1e-12);
  // Soma direta Σ m·p / m conferida de forma independente.
  let mx = 0, my = 0;
  for (const it of projeto.massa.itens) { mx += it.massa_kg * it.pos_m[0]; my += it.massa_kg * it.pos_m[1]; }
  assert.ok(Math.abs(mx / 1200 - mi.cg_O_m[0]) < 1e-12);
  assert.ok(Math.abs(my / 1200 - mi.cg_O_m[1]) < 1e-12); // pontos4 tem o mesmo centróide que pos_m
});

test('tensor de inércia simétrico e positivo definido', (t) => {
  const I = mi.I_cg;
  t.diagnostic(`I_cg diag = [${I[0][0].toFixed(1)}, ${I[1][1].toFixed(1)}, ${I[2][2].toFixed(1)}] kg·m²; ` +
    `Ixy=${I[0][1].toFixed(2)} Ixz=${I[0][2].toFixed(2)} Iyz=${I[1][2].toFixed(2)}`);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) assert.equal(I[i][j], I[j][i]);
  // Sylvester: menores principais positivos.
  const d1 = I[0][0], d2 = I[0][0] * I[1][1] - I[0][1] * I[1][0];
  const d3 = I[0][0] * (I[1][1] * I[2][2] - I[1][2] * I[2][1]) - I[0][1] * (I[1][0] * I[2][2] - I[1][2] * I[2][0])
    + I[0][2] * (I[1][0] * I[2][1] - I[1][1] * I[2][0]);
  assert.ok(d1 > 0 && d2 > 0 && d3 > 0);
  // Desigualdade triangular dos momentos principais (diagonal domina aqui).
  assert.ok(I[0][0] + I[1][1] > I[2][2] && I[1][1] + I[2][2] > I[0][0] && I[0][0] + I[2][2] > I[1][1]);
  // I·I⁻¹ = E
  for (let j = 0; j < 3; j++) {
    const e = m3MulV(I, [mi.I_inv[0][j], mi.I_inv[1][j], mi.I_inv[2][j]]);
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(e[i] - (i === j ? 1 : 0)) < 1e-12);
  }
});

test('opções: remover, itensExtras, deslocamentoCG, braços dobrados', (t) => {
  const sem = calcularMassaInercia(projeto, { remover: ['ocupante_dir'] });
  assert.ok(Math.abs(sem.massa_kg - 1110) < 1e-9);
  assert.ok(sem.cg_O_m[2] < 0); // ocupante esquerdo sobra → CG vai para a esquerda (−z)
  const extra = calcularMassaInercia(projeto, { itensExtras: [{ nome: 'x', massa_kg: 100, pos_m: [1, 0, 0] }] });
  assert.ok(Math.abs(extra.massa_kg - 1300) < 1e-9);
  const desl = calcularMassaInercia(projeto, { deslocamentoCG_m: [0.2, 0, 0] });
  // Δcg = Σm_desl·dx / m = (180 + 54)·0,2 / 1200
  assert.ok(Math.abs(desl.cg_O_m[0] - mi.cg_O_m[0] - (234 * 0.2) / 1200) < 1e-12);
  const dob = calcularMassaInercia(projeto, { bracosDobrados: true });
  assert.ok(Math.abs(dob.massa_kg - 1200) < 1e-9);
  assert.ok(dob.I_cg[1][1] < mi.I_cg[1][1] && dob.I_cg[0][0] < mi.I_cg[0][0]);
  t.diagnostic(`dobrado: CG = [${fmt(dob.cg_O_m)}], diag I = [${dob.I_cg.map((l, i) => l[i].toFixed(1)).join(', ')}]`);
  // Itens trazem posição relativa ao CG
  const bat = mi.itens.find((i) => i.nome === 'bateria');
  assert.ok(norm(sub(bat.pos_m, sub(bat.pos_O_m, mi.cg_O_m))) < 1e-12);
});

/** Rotação livre: sem forças nem momentos, n passos. */
function rotacaoLivre(omega0, T) {
  let e = criarEstado({ omega: omega0, q: qFromEuler(0.1, 0.2, 0.3) });
  const E0 = energiaMecanica(e, mi, 0).rotacional_J;
  const L0 = qRot(e.q, m3MulV(mi.I_cg, e.omega)); // momento angular no mundo [kg·m²/s]
  let maxErrE = 0, maxErrL = 0;
  const serie = [];
  const n = Math.round(T / dt);
  for (let i = 0; i < n; i++) {
    const F = [0, 0, 0]; // sem forças (e g = 0)
    e = integrar(e, F, [0, 0, 0], mi, 0, dt);
    const E = energiaMecanica(e, mi, 0).rotacional_J;
    const L = qRot(e.q, m3MulV(mi.I_cg, e.omega));
    maxErrE = Math.max(maxErrE, Math.abs(E - E0) / E0);
    maxErrL = Math.max(maxErrL, norm(sub(L, L0)) / norm(L0));
    serie.push(e.omega);
  }
  return { e, maxErrE, maxErrL, serie };
}

test('rotação livre: conserva energia e momento angular (10 s a 240 Hz)', (t) => {
  const { maxErrE, maxErrL, e } = rotacaoLivre([0.8, 1.5, -1.1], 10);
  t.diagnostic(`erro máx. energia rot. = ${(maxErrE * 100).toExponential(2)} %; erro máx. |ΔL|/|L| = ${(maxErrL * 100).toExponential(2)} %`);
  assert.ok(maxErrE < 0.005);
  assert.ok(maxErrL < 0.005);
  assert.ok(Math.abs(Math.hypot(...e.q) - 1) < 1e-12);
});

test('efeito Dzhanibekov (eixo intermediário) sem explosão numérica', (t) => {
  // Eixo intermediário: o de inércia mediana na diagonal (aqui z: Ixx < Izz < Iyy).
  const d = [mi.I_cg[0][0], mi.I_cg[1][1], mi.I_cg[2][2]];
  const ordem = [0, 1, 2].sort((a, b) => d[a] - d[b]);
  const k = ordem[1];
  const w0 = [0.01, 0.01, 0.01];
  w0[k] = 4; // rad/s
  const { maxErrE, maxErrL, serie } = rotacaoLivre(w0, 30);
  let trocas = 0;
  for (let i = 1; i < serie.length; i++) if (Math.sign(serie[i][k]) !== Math.sign(serie[i - 1][k])) trocas++;
  t.diagnostic(`eixo ${'xyz'[k]}: ${trocas} inversões em 30 s; erro E = ${(maxErrE * 100).toExponential(2)} %, erro L = ${(maxErrL * 100).toExponential(2)} %`);
  assert.ok(trocas >= 2, 'deveria haver inversões do giro');
  assert.ok(serie.every((w) => w.every(Number.isFinite)));
  assert.ok(maxErrE < 0.005 && maxErrL < 0.005);
});

test('queda livre: velocidade exata e posição do Euler semi-implícito', () => {
  let e = criarEstado({ pos: [0, 100, 0] });
  const n = 240 * 3;
  for (let i = 0; i < n; i++) e = integrar(e, [0, 0, 0], [0, 0, 0], mi, g, dt);
  const tt = n * dt;
  assert.ok(Math.abs(e.vel[1] + g * tt) < 1e-9); // v = −g t (exato)
  // Euler semi-implícito: y_n = y0 − g dt² n(n+1)/2 = y0 − g t²/2 − g t dt/2
  assert.ok(Math.abs(e.pos[1] - (100 - g * dt * dt * n * (n + 1) / 2)) < 1e-9);
  assert.ok(Math.abs(e.pos[1] - (100 - g * tt * tt / 2)) <= g * tt * dt / 2 + 1e-9);
  assert.deepEqual(e.acel_mundo, [0, -g, 0]);
  assert.ok(e.q.every((x, i) => x === [1, 0, 0, 0][i]));
  // Energia mecânica na queda: erro relativo O(dt)
  const E = energiaMecanica(e, mi, g).total_J, E0 = mi.massa_kg * g * 100;
  assert.ok(Math.abs(E - E0) / E0 < 0.01);
});

test('integrar não muta a entrada e devolve acelerações', () => {
  const e0 = criarEstado({ pos: [1, 2, 3], vel: [1, 0, 0], omega: [0.1, 0.2, 0.3] });
  const copia = JSON.stringify(e0);
  const e1 = integrar(e0, [1200, 0, 0], [0, 0, 100], mi, g, dt);
  assert.equal(JSON.stringify(e0), copia);
  assert.ok(Math.abs(e1.acel_mundo[0] - 1) < 1e-12 && Math.abs(e1.acel_mundo[1] + g) < 1e-12);
  assert.ok(Math.abs(e1.acel_especifica_mundo[1]) < 1e-12);
  assert.ok(Array.isArray(e1.alfa_corpo) && e1.alfa_corpo.every(Number.isFinite));
});

test('terreno: rampas de subida e descida, altura e normal', () => {
  const t = new Terreno({ rampas: [{ x0: 10, x1: 20, inclinacao: 0.1 }, { x0: 30, x1: 40, inclinacao: -0.05 }] });
  assert.equal(t.altura(0, 5), 0);
  assert.ok(Math.abs(t.altura(15, 0) - 0.5) < 1e-12);
  assert.ok(Math.abs(t.altura(25, -3) - 1.0) < 1e-12);
  assert.ok(Math.abs(t.altura(35, 0) - 0.75) < 1e-12);
  assert.ok(Math.abs(t.altura(100, 0) - 0.5) < 1e-12);
  assert.deepEqual(t.normal(0, 0), [0, 1, 0]);
  const n = t.normal(15, 0);
  assert.ok(Math.abs(norm(n) - 1) < 1e-12);
  assert.ok(Math.abs(n[0] + 0.1 / Math.hypot(1, 0.1)) < 1e-12 && n[0] < 0 && n[2] === 0);
  const nd = t.normal(35, 0);
  assert.ok(nd[0] > 0);
  // normal ⟂ à superfície: tangente (1, dh/dx, 0)
  assert.ok(Math.abs(dot(n, [1, 0.1, 0])) < 1e-12);
  assert.deepEqual(new Terreno().normal(3, 4), [0, 1, 0]);
});

// ---------- Contato do casco ----------
const contato = () => new ContatoCasco(projeto, mi.cg_O_m, mi);
const yFundo = 0.75 + mi.cg_O_m[1]; // altura do CG com o fundo do casco (y = −0,75 em O) no chão [m]

function simularContato(estado, terreno, T) {
  const c = contato();
  let e = estado, deixouChao = false, tocou = false, dano = false, maxVsubida = 0;
  const hist = [];
  for (let i = 0; i < Math.round(T / dt); i++) {
    const r = c.calcular(e, terreno);
    if (r.tocando) tocou = true;
    if (tocou && !r.tocando) { deixouChao = true; maxVsubida = Math.max(maxVsubida, e.vel[1]); }
    dano ||= r.dano;
    // força só repulsiva: componente normal (y) nunca negativa no mundo
    const Fw = qRot(e.q, r.F);
    assert.ok(Fw[1] >= -1e-6, 'contato puxando para baixo');
    e = integrar(e, r.F, r.M, mi, g, dt);
    hist.push({ e, r });
  }
  return { e, deixouChao, tocou, dano, maxVsubida, hist };
}

test('casco pousado no chão fica parado, sem jitter', (t) => {
  const { e, hist, dano } = simularContato(criarEstado({ pos: [0, yFundo, 0] }), new Terreno(), 5);
  const ult = hist.slice(-240).map((h) => h.e.pos[1]);
  const jitter = Math.max(...ult) - Math.min(...ult);
  const r = hist.at(-1).r;
  t.diagnostic(`afundamento = ${(r.pior_penetracao_m * 1000).toFixed(2)} mm; jitter no último 1 s = ${jitter.toExponential(2)} m; |v| = ${norm(e.vel).toExponential(2)} m/s`);
  assert.ok(!dano);
  assert.ok(jitter < 1e-5);
  assert.ok(norm(e.vel) < 1e-4 && norm(e.omega) < 1e-4);
  assert.ok(r.pior_penetracao_m < 0.02 && r.n_pontos === 4);
  assert.ok(Math.abs(qRot(e.q, r.F)[1] - mi.massa_kg * g) / (mi.massa_kg * g) < 1e-3); // Σ Fn = m g
});

test('queda sobre o casco: sem ricochete, dano > 3 m/s, estável', (t) => {
  for (const [vy, q, nome] of [[-2, [1, 0, 0, 0], 'plano 2 m/s'], [-5, [1, 0, 0, 0], 'plano 5 m/s'],
    [-8, [1, 0, 0, 0], 'plano 8 m/s'], [-4, qFromEuler(0.5, 0.1, 0), 'rolagem 30° 4 m/s'],
    [-3, qFromEuler(0, 0.17, 0), 'arfagem 10° 3 m/s']]) {
    const y0 = yFundo + (q[0] === 1 ? 0.001 : 1.0);
    const s = simularContato(criarEstado({ pos: [0, y0, 0], vel: [0, vy, 0], q }), new Terreno(), 4);
    const pior = Math.max(...s.hist.map((h) => h.r.pior_penetracao_m));
    t.diagnostic(`${nome}: penetração máx. ${(pior * 1000).toFixed(1)} mm, dano=${s.dano}, deixou o chão=${s.deixouChao}`);
    assert.ok(s.tocou && !s.deixouChao, `${nome}: ricocheteou`);
    // inclinados caem de +1 m: chegam a > 3 m/s; plano a 2 m/s não danifica
    assert.equal(s.dano, nome !== 'plano 2 m/s');
    assert.ok(norm(s.e.vel) < 1e-3 && norm(s.e.omega) < 1e-3, `${nome}: não parou`);
    assert.ok(pior < 0.15);
  }
});

test('casco em rampa de 20 % (< μ) fica parado pelo atrito; deslizando no plano, freia', () => {
  const ter = new Terreno({ rampas: [{ x0: -20, x1: 20, inclinacao: 0.2 }] });
  const ang = Math.atan(0.2);
  const q = qFromEuler(0, ang, 0);
  // fundo apoiado no plano inclinado: CG à distância yFundo da superfície, ao longo da normal
  const n = ter.normal(0, 0);
  const pos = [n[0] * yFundo, ter.altura(0, 0) + n[1] * yFundo, 0];
  const s = simularContato(criarEstado({ pos, q }), ter, 5);
  const x1 = s.hist[240].e.pos[0], x2 = s.e.pos[0];
  assert.ok(Math.abs(x2 - x1) < 1e-4, `fluência ${x2 - x1} m`);
  assert.ok(norm(s.e.vel) < 1e-4);
  // deslizando a 10 m/s no plano: desaceleração ≈ μ g → para em ≈ v²/(2μg) = 10,2 m
  const d = simularContato(criarEstado({ pos: [0, yFundo, 0], vel: [10, 0, 0] }), new Terreno(), 5);
  assert.ok(Math.abs(d.e.pos[0] - 100 / (2 * 0.5 * g)) < 0.3, `parou em ${d.e.pos[0]}`);
  assert.ok(norm(d.e.vel) < 1e-3);
});

test('estabilidade do contato: ω_n·dt pequeno para todos os pontos', () => {
  const c = contato();
  for (const p of c.pontos) {
    const wdt = Math.sqrt(p.k / p.m_ef) * dt; // rad
    assert.ok(wdt < 0.5, `ω·dt = ${wdt}`);
  }
});
