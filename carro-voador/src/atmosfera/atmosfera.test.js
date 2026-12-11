// Testes de unidade do módulo de atmosfera (agente 4). Rodar: node --test src/atmosfera/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isa, ISA_PADRAO } from './isa.js';
import { Vento, estatisticasDryden, parametrosDryden, fatorPerfilLog, FT_M } from './vento.js';

const projeto = JSON.parse(readFileSync(new URL('../../projeto.json', import.meta.url), 'utf8'));
const KT = 0.514444; // 1 nó em m/s
const DT = projeto.simulacao.dt_s; // 1/240 s
const SEMENTE = projeto.simulacao.semente_padrao;
const errRel = (a, b) => Math.abs(a - b) / Math.abs(b);

test('ISA: tabela padrão a 0, 1000, 2000 e 11000 m (erro < 0,2%)', () => {
  const tabela = [
    { h: 0, rho: 1.225, T: 288.15, p: 101325 },
    { h: 1000, rho: 1.1117, T: 281.65, p: 89876 },
    { h: 2000, rho: 1.0066, T: 275.15, p: 79501 },
    { h: 11000, rho: 0.36392, T: 216.65, p: 22632 },
  ];
  for (const cte of [ISA_PADRAO, projeto.constantes]) {
    for (const l of tabela) {
      const r = isa(l.h, 0, cte);
      assert.ok(errRel(r.rho, l.rho) < 0.002, `ρ(${l.h}) = ${r.rho}`);
      assert.ok(errRel(r.T_K, l.T) < 0.002, `T(${l.h}) = ${r.T_K}`);
      assert.ok(errRel(r.p_Pa, l.p) < 0.002, `p(${l.h}) = ${r.p_Pa}`);
    }
  }
  const r0 = isa(0);
  assert.ok(errRel(r0.a_m_s, 340.294) < 0.001);
  assert.ok(errRel(r0.mu_Pa_s, 1.7894e-5) < 0.002);
  // Estratosfera inferior: isotérmica até 20 km (geopotencial): p = 5474,9 Pa, ρ = 0,088035 kg/m³
  assert.ok(errRel(isa(20000).rho, 0.088035) < 0.002 && errRel(isa(20000).p_Pa, 5474.9) < 0.002);
  assert.equal(isa(15000).T_K, isa(11000).T_K);
  // ISA+15: mesma pressão, densidade menor
  const q = isa(1000, 15);
  assert.ok(Math.abs(q.p_Pa - isa(1000).p_Pa) < 1e-9);
  assert.ok(errRel(q.rho, isa(1000).rho * 281.65 / 296.65) < 1e-9);
});

test('Dryden: parâmetros de baixa altitude (fórmulas em ft)', () => {
  const W20 = 15 * KT;
  const h = 100; // m
  const hft = h / FT_M;
  const k = 0.177 + 0.000823 * hft;
  const p = parametrosDryden(h, W20);
  assert.ok(errRel(p.sigma_m_s[2], 0.1 * W20) < 1e-12);
  assert.ok(errRel(p.sigma_m_s[0], 0.1 * W20 / k ** 0.4) < 1e-12);
  assert.ok(errRel(p.L_m[2], h) < 1e-12);
  assert.ok(errRel(p.L_m[0], (hft / k ** 1.2) * FT_M) < 1e-12);
  // Média/alta altitude: L = 1750 ft, σ constante; continuidade em 1000 ft
  const alta = parametrosDryden(3000 * FT_M, W20);
  assert.ok(alta.L_m.every((L) => errRel(L, 1750 * FT_M) < 1e-12));
  const b = parametrosDryden(1000 * FT_M, W20);
  const b2 = parametrosDryden(1000.001 * FT_M, W20);
  for (let i = 0; i < 3; i++) assert.ok(errRel(b.L_m[i], b2.L_m[i]) < 1e-5);
});

test('Dryden: W20 = 15 kt → σ medido em 600 s dentro de ±15% e escala de tempo coerente com L/V', () => {
  const W20 = 15 * KT;
  const e = estatisticasDryden({ W20_m_s: W20, h_m: 30, V_m_s: 40, duracao_s: 600, dt: DT, semente: SEMENTE });
  for (let i = 0; i < 3; i++) {
    const r = e.sigma_medido_m_s[i] / e.sigma_teorico_m_s[i];
    assert.ok(Math.abs(r - 1) < 0.15, `σ[${i}] medido/teórico = ${r}`);
    // Uma única série de 600 s (~160 τ_u) estima τ com desvio de ~±15–20%; aqui só a ordem de grandeza.
    const rt = e.tau_medido_s[i] / e.tau_teorico_s[i];
    assert.ok(rt > 0.5 && rt < 1.5, `τ[${i}] medido/teórico = ${rt}`);
  }
  // Média de 6 sementes × 600 s (estimador sem viés): σ dentro de ±7%, τ (cruzamento da autocorrelação
  // com e^-1 para u e 0,5·e^-1 para v, w) dentro de ±15% de L/V
  const nS = 6;
  const sr = [0, 0, 0];
  const tr = [0, 0, 0];
  for (let s = 1; s <= nS; s++) {
    const q = estatisticasDryden({ W20_m_s: W20, h_m: 30, V_m_s: 40, duracao_s: 600, dt: DT, semente: s });
    for (let i = 0; i < 3; i++) {
      sr[i] += q.sigma_medido_m_s[i] / q.sigma_teorico_m_s[i] / nS;
      tr[i] += q.tau_medido_s[i] / q.tau_teorico_s[i] / nS;
    }
  }
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(sr[i] - 1) < 0.07, `média σ[${i}] = ${sr[i]}`);
    assert.ok(Math.abs(tr[i] - 1) < 0.15, `média τ[${i}] = ${tr[i]}`);
  }
});

test('Reprodutibilidade: mesma semente → mesma série; semente diferente → série diferente', () => {
  const serie = (semente) => {
    const v = new Vento({ medio_m_s: [5, 0, 2], W20_m_s: 8, semente });
    v.adicionarRajada({ inicio_s: 0.5, duracao_s: 1, amplitude_m_s: [0, 0, 4] });
    const out = [];
    for (let k = 0; k < 500; k++) out.push(...v.passo(DT, 20, 30));
    return out;
  };
  assert.deepEqual(serie(42), serie(42));
  assert.notDeepEqual(serie(42), serie(43));
});

test('Rajada 1-cos atinge o pico na metade da duração; degrau e superposição', () => {
  const v = new Vento({ semente: 1 }); // sem vento médio e sem turbulência
  const A = [3, -1, 2];
  v.adicionarRajada({ inicio_s: 1, duracao_s: 2, amplitude_m_s: A, forma: '1-cos' });
  let pico = 0;
  let tPico = 0;
  for (let k = 0; k < 4 * 240; k++) {
    const w = v.passo(DT, 50, 20);
    const n = Math.hypot(...w);
    if (n > pico) {
      pico = n;
      tPico = v.t;
    }
  }
  assert.ok(Math.abs(tPico - 2) < 1.5 * DT, `t do pico = ${tPico}`);
  assert.ok(errRel(pico, Math.hypot(...A)) < 1e-6);
  assert.deepEqual(v.rajada(0.99), [0, 0, 0]);
  assert.deepEqual(v.rajada(3.01), [0, 0, 0]);
  // Degrau + 1-cos coexistindo
  v.adicionarRajada({ inicio_s: 1.5, duracao_s: 10, amplitude_m_s: [0, 0, 5], forma: 'degrau' });
  const r = v.rajada(2);
  assert.ok(Math.abs(r[0] - 3) < 1e-12 && Math.abs(r[2] - 7) < 1e-12);
  assert.deepEqual(v.rajada(12), [0, 0, 0]);
});

test('Sem NaN para h → 0 e V → 0 (e entradas degeneradas)', () => {
  const v = new Vento({ medio_m_s: [10, 0, 0], W20_m_s: 15 * KT, semente: 7 });
  for (const [h, V] of [[0, 0], [1e-9, 1e-9], [-1, -3], [0.2, 0], [NaN, NaN], [5000, 0]]) {
    for (let k = 0; k < 2000; k++) {
      const w = v.passo(DT, h, V);
      assert.ok(w.every(Number.isFinite), `h=${h} V=${V} → ${w}`);
    }
  }
  const i0 = isa(0, 0);
  assert.ok(Object.values(i0).every(Number.isFinite));
});

test('Vento médio com perfil logarítmico abaixo de 6,1 m e eixos da turbulência', () => {
  const v = new Vento({ medio_m_s: [8, 3, 6], semente: 1 }); // |horizontal| = 10 m/s, Y ignorado
  const ref = Math.log(6.1 / 0.05);
  assert.deepEqual(v.medio(10), [8, 0, 6]);
  assert.deepEqual(v.medio(6.1), [8, 0, 6]);
  const m2 = v.medio(2);
  assert.ok(errRel(Math.hypot(...m2), 10 * Math.log(2 / 0.05) / ref) < 1e-12);
  assert.equal(m2[1], 0);
  // abaixo de 0,5 m usa o valor de 0,5 m
  assert.deepEqual(v.medio(0.1), v.medio(0.5));
  assert.deepEqual(v.medio(0), v.medio(0.5));
  assert.ok(fatorPerfilLog(1) < fatorPerfilLog(3));
  // sem cisalhamento: constante
  const s = new Vento({ medio_m_s: [8, 0, 6], cisalhamento: false });
  assert.deepEqual(s.medio(1), [8, 0, 6]);
  // eixos: u ao longo do vento médio, v horizontal perpendicular, w = +Y
  assert.ok(errRel(v.e_u[0], 0.8) < 1e-12 && errRel(v.e_u[2], 0.6) < 1e-12);
  assert.ok(Math.abs(v.e_v[1]) < 1e-12 && Math.abs(v.e_u[0] * v.e_v[0] + v.e_u[2] * v.e_v[2]) < 1e-12);
  const semVento = new Vento({ W20_m_s: 5 });
  assert.deepEqual(semVento.e_u, [1, 0, 0]);
  // passo sem turbulência devolve exatamente o médio do perfil
  const w = v.passo(DT, 3, 20);
  assert.deepEqual(w, v.medio(3));
});
