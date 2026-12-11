// Agente 15 — Teste 8 (falha de motor). Subconjunto rápido: versão original, vento calmo, falha do rotor 1 em
// pairar a 10 m e na subida; teoria do momento. O conjunto completo (3 versões × 3 ventos × 4 cenários × 2 motores)
// é gerado por `node testes/a15_falhas.mjs`.
// Asserts só falham por bug/instabilidade da simulação; "não sobreviveu" é resultado de projeto (vai no JSON).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { executarA15, versoes, CENARIOS, teoria, maxEmpuxoEquilibrado, LIMITE_TREM_M_S } from './a15_falhas.mjs';
import { VENTOS } from '../src/sim/cenarios.js';

test('a15: LP de equilíbrio de momento — quadrirrotor simétrico com 1 rotor parado sobra 2·Tmax', () => {
  const P = [[1.7, -1.3], [1.7, 1.3], [-1.7, -1.3], [-1.7, 1.3]];
  for (let f = 0; f < 4; f++) {
    const r = maxEmpuxoEquilibrado(P, P.map((_, i) => (i === f ? 0 : 1)));
    assert.ok(Math.abs(r.soma - 2) < 1e-6, `falha ${f + 1}: Σ = ${r.soma}`);
    assert.ok(r.T[3 - f] < 1e-6, 'o rotor diagonalmente oposto vai a zero');
  }
  // sem falha: 4·Tmax
  assert.ok(Math.abs(maxEmpuxoEquilibrado(P, [1, 1, 1, 1]).soma - 4) < 1e-6);
});

test('a15: teoria do momento coerente com o modelo de rotor do simulador', (t) => {
  const v = versoes('original')[0];
  const teo = teoria(v.projeto);
  // Tmax do modelo de rotor (110 kW de eixo, FM = 0,70) igual ao da teoria do momento a ±3 %
  assert.ok(Math.abs(teo.Tmax_por_rotor_modelo_sim_N / teo.Tmax_por_rotor_teoria_momento_N - 1) < 0.03);
  assert.ok(teo.empuxo_max_3_rotores_N > 0 && Number.isFinite(teo.razao_empuxo_max_peso));
  t.diagnostic(`Σ 3 rotores = ${teo.empuxo_max_3_rotores_N} N = ${teo.razao_empuxo_max_peso}·W; pairar com falha viável: ${teo.pairar_com_falha_viavel}`);
});

test('a15: falha de motor (original, vento calmo, rotor 1) — sem NaN/explosão, toque registrado', (t) => {
  const cenarios = CENARIOS.filter((c) => c.id === 'pairar10' || c.id === 'subida50');
  const [s] = executarA15({ versoes: versoes('original'), ventos: [VENTOS[0]], cenarios, motores: [0], graficos: false, salvar: false });
  assert.ok(s.auditorias.length === 2);
  for (const a of s.auditorias) {
    assert.deepEqual(a.bug, [], `${a.cen}: ${a.bug.join('; ')}`);
    const m = a.medido;
    assert.ok(m.tocou, `${a.cen}: não chegou ao chão no tempo limite`);
    assert.ok(m.parou, `${a.cen}: não parou no chão`);
    for (const k of ['v_toque_vertical_m_s', 'v_impacto_max_m_s', 'rolagem_max_graus', 'arfagem_max_graus', 'energia_pos_falha_kWh']) {
      assert.ok(Number.isFinite(m[k]), `${a.cen}: ${k} = ${m[k]}`);
    }
    // limite físico: o toque não pode ser mais rápido que queda livre da altura na falha (+ vz inicial), com folga
    const h = Math.max(0, m.na_falha.h_rodas_m), vz0 = m.na_falha.vz_m_s;
    const vLivre = Math.sqrt(vz0 * vz0 + 2 * 9.81 * h); // [m/s] queda livre a partir de (h, vz0)
    assert.ok(m.v_toque_vertical_m_s <= vLivre + 1.0, `${a.cen}: toque ${m.v_toque_vertical_m_s} > queda livre ${vLivre.toFixed(2)}`);
    assert.ok(m.eventos_piloto.some((e) => /Falha do rotor 1/.test(e)), 'piloto não detectou a falha');
    t.diagnostic(`${a.cen}: toque ${m.v_toque_vertical_m_s} m/s (limite ${LIMITE_TREM_M_S}), v_imp ${m.v_impacto_max_m_s}, dano ${m.dano_casco}`);
  }
  const ids = s.json.testes.map((x) => x.id);
  assert.ok(ids.includes('8.T'));
  assert.ok(!JSON.stringify(s.json).includes('NaN'));
  for (const tt of s.json.testes) for (const k of ['nome', 'pedido', 'condicoes', 'medido', 'esperado', 'aprovado', 'criterio', 'graficos']) assert.ok(k in tt, `${tt.id} sem ${k}`);
});
