// Agente 14 — Teste 7 (rajadas laterais + Dryden). Subconjunto rápido do testes/a14_rajadas.mjs (que gera os resultados).
// Os asserts só falham por bug/instabilidade da simulação (NaN, explosão, controle divergindo sem limite físico).
// Reprovação de projeto (ex.: original sem margem de potência para pairar) vai para t.diagnostic e para o JSON.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carregarProjeto } from '../src/sim/cenarios.js';
import { executarVersao, RAJADAS, SEMENTE } from './a14_rajadas.mjs';

const orig = carregarProjeto('projeto.json');
orig.versao = 'original';
const diag = JSON.parse(JSON.stringify(orig));
diag.versao = 'diag_bateria_folgada';
diag.bateria.C_max = 12;
const c3 = RAJADAS.filter((r) => r.id === 'c3');

const casos = [
  { nome: 'original, pairar 10 m, 1-cos 3 s, calmo', projeto: orig, op: { cenarios: ['pairar10'], w20s: [0], rajadas: c3, graficos: false } },
  { nome: 'diag C=12, pairar 50 m, 1-cos 3 s, calmo', projeto: diag, op: { cenarios: ['pairar50'], w20s: [0], rajadas: c3, graficos: false } },
  { nome: 'original, transição, 1-cos 3 s, calmo', projeto: orig, op: { cenarios: ['transicao'], w20s: [0], rajadas: c3, graficos: false } },
];

for (const c of casos) {
  test(`a14: ${c.nome}`, (t) => {
    const { json, diag: d } = executarVersao(c.projeto, c.op);
    for (const x of d) {
      assert.equal(x.nan, false, `NaN/Infinity em ${x.nome}`);
      assert.ok(x.omegaMax < 6, `velocidade angular explodiu (${x.omegaMax.toFixed(2)} rad/s) em ${x.nome}`);
    }
    assert.equal(json.semente, SEMENTE);
    assert.ok(!JSON.stringify(json).includes('NaN'));
    for (const r of json.testes) {
      for (const k of ['nome', 'pedido', 'condicoes', 'medido', 'esperado', 'aprovado', 'criterio', 'graficos', 'observacoes']) assert.ok(k in r, `${r.id} sem ${k}`);
      const m = r.medido;
      if (m.voando_no_inicio_da_rajada) {
        // com potência disponível o controle não pode divergir com uma rajada de 10 m/s
        assert.ok(m.rolagem_max_graus < 45, `rolagem ${m.rolagem_max_graus}° — controle divergindo (${r.id})`);
        assert.ok(m.desvio_max_devido_a_rajada_m < 20, `desvio ${m.desvio_max_devido_a_rajada_m} m — controle divergindo (${r.id})`);
      }
      t.diagnostic(`${r.id} ${r.aprovado ? 'APROVADO' : 'REPROVADO'}: desvio ${m.desvio_max_posicao_m} m, φ ${m.rolagem_max_graus}°, perda ${m.perda_altitude_max_m} m, P pico ${m.potencia_pico_kW} kW, saturado ${m.tempo_motor_saturado_s} s, toque ${m.toque_no_chao}, dano ${m.dano}`);
      if (r.observacoes) t.diagnostic(r.observacoes);
    }
  });
}
