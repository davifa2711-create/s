// Agente 16 — teste 9 (estol e limites de voo), subconjunto rápido: versão original, vento calmo,
// V0 = 31,6 e 20 m/s. A execução completa (3 versões × 3 ventos) é `node testes/a16_estol.mjs`.
// Asserts só falham por bug/instabilidade numérica da simulação (NaN, explosão de ω, JSON fora do contrato);
// reprovações de projeto ficam no JSON (aprovado: false) e em t.diagnostic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carregarProjeto, VENTOS } from '../src/sim/cenarios.js';
import { casoA, casoB, casoVs } from './a16_estol.mjs';

const projeto = carregarProjeto(process.env.PROJETO);
const calmo = VENTOS[0];
const flapMax = projeto.asa.flap.deflexao_max_rad;

const sane = (aud) => {
  for (const a of aud) {
    assert.equal(a.nan, false, `${a.nome}: NaN na telemetria`);
    assert.ok(a.omega_max < 20, `${a.nome}: |ω| = ${a.omega_max} rad/s (explosão numérica)`);
  }
};

test('a16 (c): V_estol medida com flaps máximos é finita e fisicamente plausível', (t) => {
  const aud = [];
  const r = casoVs(projeto, calmo, flapMax, aud);
  sane(aud);
  assert.ok(Number.isFinite(r.V_CLmax) && r.V_CLmax > 15 && r.V_CLmax < 45, `V_estol = ${r.V_CLmax}`);
  assert.ok(r.CLmax > 0.5 && r.CLmax < 2.5, `CLmax = ${r.CLmax}`);
  t.diagnostic(`V_estol medida (flap máx., calmo) = ${r.V_CLmax.toFixed(2)} m/s (ref. 31,6); CLmax = ${r.CLmax.toFixed(3)}`);
});

test('a16 (a): estol sem ajuda dos rotores — sem NaN/explosão', (t) => {
  for (const V of [31.6, 20]) {
    const aud = [];
    const r = casoA(projeto, calmo, V, flapMax, aud);
    sane(aud);
    assert.ok(r.M.n_max < 10, `n_max = ${r.M.n_max}`);
    t.diagnostic(`V0 = ${V}: estolou = ${r.M.t_estol !== null}, α_max = ${(r.M.alfa_max * 57.3).toFixed(1)}°, ` +
      `perda = ${(r.M.alt0 - r.M.alt_min).toFixed(1)} m, etapa final = ${r.st.etapa}`);
  }
});

test('a16 (b): recuperação com o piloto em cruzeiro — sem NaN/explosão', (t) => {
  const aud = [];
  const r = casoB(projeto, calmo, 25, 'cruzeiro', aud);
  sane(aud);
  assert.ok(Number.isFinite(r.perda));
  t.diagnostic(`V0 = 25, cruzeiro: perda = ${r.perda.toFixed(1)} m, α_max = ${(r.M.alfa_max * 57.3).toFixed(1)}°, n = ${r.M.n_min.toFixed(2)}..${r.M.n_max.toFixed(2)}`);
});
