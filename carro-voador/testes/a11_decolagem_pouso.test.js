// Agente 11 — decolagem e pouso (testes 1, 2 e 5). Ver testes/a11_decolagem_pouso.mjs (gera os resultados completos:
// 3 ventos × 3 versões de projeto). Aqui roda um subconjunto rápido (vento calmo; original + diagnóstico C_max = 12)
// sem gravar arquivos. Os asserts só falham por BUG da simulação (NaN, explosão, controle divergente);
// reprovações de projeto vão para o JSON (aprovado: false) e aparecem em t.diagnostic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VENTOS } from '../src/sim/cenarios.js';
import { executarA11 } from './a11_decolagem_pouso.mjs';

const saidas = process.env.PROJETO
  ? executarA11({ ventos: [VENTOS[0]], salvar: false, graficos: false, forcadoOriginal: false })
  : executarA11({ versoes: ['original', 'diag_bateria_folgada'], ventos: [VENTOS[0]], salvar: false, graficos: false, forcadoOriginal: false });

test('a11: sem NaN, explosão ou divergência em nenhuma execução', () => {
  for (const s of saidas) {
    for (const a of s.auditorias) {
      assert.deepEqual(a.bug, [], `${a.nome}: ${a.bug.join('; ')}`);
      assert.ok(a.vmax_m_s < 100, `${a.nome}: velocidade ${a.vmax_m_s} m/s`);
      assert.ok(a.omega_max_rad_s < 10, `${a.nome}: rotação ${a.omega_max_rad_s} rad/s`);
      const r = a.sim.registro;
      assert.ok(r.altitude.every(Number.isFinite) && r.P_total_kW.every(Number.isFinite), `${a.nome}: registro com NaN`);
      assert.ok(Math.min(...r.altitude) > -2, `${a.nome}: atravessou o chão`);
    }
  }
});

test('a11: JSON no formato do contrato (seção 5)', (t) => {
  for (const s of saidas) {
    assert.equal(s.json.agente, 11);
    assert.ok(!JSON.stringify(s.json).includes('NaN'));
    for (const tt of s.json.testes) {
      for (const k of ['id', 'nome', 'pedido', 'condicoes', 'medido', 'esperado', 'aprovado', 'criterio', 'graficos', 'observacoes']) assert.ok(k in tt, `${tt.id} sem ${k}`);
      assert.equal(typeof tt.aprovado, 'boolean');
      t.diagnostic(`${s.versao} ${tt.id} ${tt.aprovado ? 'APROVADO' : 'REPROVADO'} — ${tt.nome}`);
    }
  }
});

test('a11: com bateria folgada (diagnóstico) o veículo paira, sobe a 100 m e pousa sem bater', { skip: !!process.env.PROJETO }, () => {
  const d = saidas.find((s) => s.versao === 'diag_bateria_folgada');
  const t1 = d.json.testes.find((x) => x.id === '1.1').medido;
  assert.ok(t1.pairou_60s, 'não completou o pairar');
  assert.ok(t1.erro_altitude_max_m < 3 && t1.erro_horizontal_max_m < 3, 'controle de posição divergiu em pairar');
  const P = t1.P_rotores_media_kW;
  assert.ok(P > 250 && P < 600, `potência de pairar fora do plausível físico: ${P} kW`);
  const t2 = d.json.testes.find((x) => x.id === '2.1').medido;
  assert.ok(t2.atingiu_100m && t2.pousou && !t2.dano, 'subida/pouso a 100 m falhou');
  const t5 = d.json.testes.find((x) => x.id === '5.1').medido;
  assert.ok(t5.fase_final === 'concluido' && !t5.dano, 'transição de volta/pouso não concluiu');
});
