// Agente 13 — Teste 6 (missão completa). Ver testes/a13_missao.mjs (gera os resultados completos: 3 versões × 3 ventos).
// Subconjunto rápido: versão original, vento calmo — missão do chão (aborta: não decola) e a mesma missão começando
// no ar a 15 m. Os asserts só falham por BUG da simulação (NaN, divergência, energia incoerente); reprovação do
// projeto fica no JSON (aprovado: false) e em t.diagnostic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carregarProjeto, VENTOS } from '../src/sim/cenarios.js';
import { executarA13 } from './a13_missao.mjs';

const orig = carregarProjeto('projeto.json'); orig.versao = 'original';
const r = executarA13({ versoes: [orig], ventos: [VENTOS[0]], graficos: false, gravar: false, variante: false });

test('a13: sem NaN nem divergência na missão', () => {
  assert.deepEqual(r.bugs, []);
  assert.ok(r.runs.length >= 1);
  assert.ok(!JSON.stringify(r.jsons).includes('NaN'));
});

test('a13: energia coerente (soma por fase = total, SoC em [0,1], reserva ≥ 0)', () => {
  for (const { medido: m } of r.runs) {
    const soma = Object.values(m.energia_por_fase).reduce((s, f) => s + f.energia_kWh, 0);
    assert.ok(Math.abs(soma - m.energia_total_kWh) < 0.02, `soma das fases ${soma} ≠ total ${m.energia_total_kWh}`);
    assert.ok(m.soc_final >= 0 && m.soc_final <= 1);
    assert.ok(m.reserva_kWh >= 0);
    assert.ok(m.T_bateria_max_C < 200, `temperatura absurda ${m.T_bateria_max_C}`);
    assert.ok(m.C_max <= m.C_max_permitido * 1.02, `C ${m.C_max} acima do limite ${m.C_max_permitido}`);
  }
});

test('a13: formato do contrato e diagnóstico', (t) => {
  for (const { json } of r.jsons) {
    assert.equal(json.agente, 13);
    for (const tt of json.testes) {
      for (const k of ['nome', 'pedido', 'condicoes', 'medido', 'esperado', 'aprovado', 'criterio', 'graficos', 'observacoes']) assert.ok(k in tt, `${tt.id} sem ${k}`);
      assert.equal(typeof tt.aprovado, 'boolean');
      t.diagnostic(`${tt.id} ${tt.aprovado ? 'APROVADO' : 'REPROVADO'} — ${tt.nome}: E ${tt.medido.energia_total_kWh} kWh, pouso ${tt.medido.pouso_final}; ${tt.observacoes}`);
    }
  }
});
