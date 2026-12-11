// Agente 18 — testes da bateria (descarga, calor, 8C, fim de carga). Ver testes/a18_bateria.mjs.
// Os asserts só falham por BUG (NaN, energia não conservada, SoC fora de [0,1], P entregue > pedida);
// reprovações de projeto ficam em resultados/a18_bateria.json (aprovado: false) e em t.diagnostic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { executarA18 } from './a18_bateria.mjs';

const { json, caminho, auditorias } = executarA18();

test('a18: auditoria de conservação e sanidade em todas as execuções', () => {
  assert.ok(auditorias.length > 0);
  for (const a of auditorias) {
    assert.deepEqual(a.bug, [], `${a.nome}: ${a.bug.slice(0, 3).join('; ')}`);
    assert.ok(a.balancoEletrico < 1e-9, `${a.nome}: E_química ≠ E_terminal + perdas (${a.balancoEletrico})`);
    assert.ok(a.balancoOCV < 2e-3, `${a.nome}: ∫V_ocv·I dt ≠ E(SoC0) − E(SoCf) (${a.balancoOCV})`);
    assert.ok(a.termico < 1e-6, `${a.nome}: balanço térmico (${a.termico})`);
    assert.ok(a.soc_min >= 0 && a.soc_max <= 1, `${a.nome}: SoC fora de [0,1] (${a.soc_min}, ${a.soc_max})`);
  }
});

test('a18: JSON no formato do contrato (seção 5) e sem NaN', (t) => {
  assert.equal(json.agente, 18);
  assert.ok(!JSON.stringify(json).includes('NaN'));
  for (const tt of json.testes) {
    assert.match(tt.id, /^18\.\d/);
    for (const k of ['nome', 'pedido', 'condicoes', 'medido', 'esperado', 'aprovado', 'criterio', 'graficos']) assert.ok(k in tt, `${tt.id} sem ${k}`);
    assert.equal(typeof tt.aprovado, 'boolean');
    t.diagnostic(`${tt.id} ${tt.aprovado ? 'APROVADO' : 'REPROVADO'} — ${tt.nome}`);
  }
  t.diagnostic(`gravado em ${caminho}`);
});

test('a18: energia por fase soma a energia total da missão', () => {
  for (const tt of json.testes.filter((x) => x.id.startsWith('18.1'))) {
    const soma = Object.values(tt.medido.fases).reduce((s, f) => s + f.energia_kWh, 0);
    assert.ok(Math.abs(soma - tt.medido.energia_total_kWh) < 0.01, `${tt.id}: ${soma} vs ${tt.medido.energia_total_kWh}`);
  }
});
