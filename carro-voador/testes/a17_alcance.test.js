// Agente 17 — alcance máximo. Subconjunto rápido (versão original, vento calmo) da execução completa
// de testes/a17_alcance.mjs (que grava os resultados: `node testes/a17_alcance.mjs`).
// Asserts só para bug/instabilidade da simulação (NaN, perda de altitude sem limite físico, dano, valores absurdos).
// Desempenho de projeto (alcance < 30 km, não decolar) vai para t.diagnostic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carregarProjeto } from '../src/sim/cenarios.js';
import { cruzeiroAr, missao, estrada } from './a17_alcance.mjs';

const projeto = carregarProjeto();

test('17 — cruzeiro no ar a 40 e 55,6 m/s (calmo): estável e consumo finito', { timeout: 60000 }, (t) => {
  const pts = [40, 200 / 3.6].map((V) => cruzeiroAr(projeto, V, undefined, { dist_m: 2000, assentar_m: 800 }));
  for (const p of pts) {
    assert.equal(p.diag.nan, false, `NaN a ${p.V_m_s} m/s`);
    assert.equal(p.diag.dano, false);
    assert.ok(p.diag.max_desvio_alt_m < 10, `altitude não mantida (${p.diag.max_desvio_alt_m} m) a ${p.V_m_s} m/s`);
    assert.ok(Math.abs(p.V_ar_media_m_s - p.V_m_s) < 1.5, `velocidade não mantida (${p.V_ar_media_m_s})`);
    assert.ok(p.Wh_km_terminal > 100 && p.Wh_km_terminal < 5000, `consumo absurdo ${p.Wh_km_terminal} Wh/km`);
    // conservação grosseira: P ≥ D·V (propulsão não cria energia)
    assert.ok(p.P_media_kW * 1000 > p.arrasto_medio_N * p.V_ar_media_m_s * 0.95, 'potência elétrica menor que D·V');
    t.diagnostic(`${p.V_m_s} m/s: ${p.Wh_km_terminal} Wh/km, ${p.P_media_kW} kW, alcance de cruzeiro puro até soc_min ≈ ${p.alcance_cruzeiro_puro_previsto_km.ate_soc_minimo} km`);
  }
});

test('17 — missão VTOL do original: aborta no solo sem dano (limite de projeto, não bug)', { timeout: 30000 }, (t) => {
  const m = missao(projeto, 40, { modo: 'calibrar', D_m: 1000 });
  assert.equal(m.diag.nan, false);
  assert.equal(m.dano, false);
  t.diagnostic(m.concluida ? `missão concluída: ${m.alcance_km} km` : `não decolou: ${m.eventos_criticos.join('; ')}`);
});

test('17 — estrada a 40 km/h (2 km): consumo finito e coerente com o a19', { timeout: 60000 }, (t) => {
  const e = estrada(projeto, 40 / 3.6, undefined, { dist_m: 2000 });
  assert.equal(e.diag.nan, false);
  assert.equal(e.diag.dano, false);
  assert.ok(e.Wh_km_terminal > 30 && e.Wh_km_terminal < 300, `consumo absurdo ${e.Wh_km_terminal}`);
  t.diagnostic(`40 km/h: ${e.Wh_km_terminal} Wh/km, autonomia extrapolada até soc_min ${e.autonomia_ate_soc_minimo_km} km (ref. 250 km a 100 km/h)`);
});
