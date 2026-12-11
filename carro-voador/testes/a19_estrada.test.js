// Agente 19 — Teste 10: modo estrada (0–100, 100–0, consumo, autonomia, rampa 10 %, velocidade ótima).
// Simulação integrada SEM piloto automático: o teste comanda s.comandos diretamente (PI de velocidade).
// Rodar: cd carro-voador && node --test testes/a19_estrada.test.js   (≈ 1–2 min de CPU)
// Os asserts só falham por bug/instabilidade (NaN, explosão, capotamento, dano). Desempenho abaixo do
// esperado vai para o JSON (aprovado: false) e para t.diagnostic.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { carregarProjeto } from '../src/sim/cenarios.js';
import { executar, salvar, SEMENTE } from './a19_estrada.mjs';

const projeto = carregarProjeto();
let R;

before(() => {
  R = executar(projeto);
  salvar(projeto, R.json);
}, { timeout: 600000 });

test('10 — estabilidade numérica e física em todas as execuções', () => {
  for (const d of R.diag) {
    assert.equal(d.nan, false, `NaN/Infinity em ${d.nome}`);
    assert.equal(d.dano, false, `casco tocou o chão (dano) em ${d.nome}`);
    assert.ok(d.max_phi_rad < 0.15, `rolagem excessiva (${d.max_phi_rad} rad) em ${d.nome}`);
    assert.ok(d.max_theta_rad < 0.15, `arfagem excessiva relativa ao chão (${d.max_theta_rad} rad) em ${d.nome}`);
    assert.ok(d.max_vy_m_s < 1.0, `velocidade vertical anômala (${d.max_vy_m_s} m/s) em ${d.nome}`);
    assert.ok(d.max_z_m < 5, `carro saiu da faixa (|z| = ${d.max_z_m} m) em ${d.nome}`);
  }
});

for (const id of ['10a', '10b', '10c', '10d', '10e', '10f']) {
  test(`${id} — medidas finitas e resultado registrado`, (t) => {
    const r = R.json.testes.find((x) => x.id === id);
    assert.ok(r, `resultado ${id} ausente`);
    assert.equal(r.semente, SEMENTE);
    const nums = JSON.stringify(r.medido).match(/-?\d+(\.\d+)?(e-?\d+)?|null/g) || [];
    assert.ok(nums.length > 0, 'sem medidas');
    t.diagnostic(`${r.aprovado ? 'APROVADO' : 'REPROVADO'} — ${r.criterio}`);
    t.diagnostic(r.observacoes);
  });
}

test('10a/10b — sanidade física (não é critério de projeto)', () => {
  for (const [n, v] of Object.entries(R.vento)) {
    assert.ok(v.af.t_0_100_s != null && v.af.t_0_100_s > 3 && v.af.t_0_100_s < 20, `0–100 absurdo em ${n}: ${v.af.t_0_100_s}`);
    const f = v.af.frenagem;
    assert.ok(f.desaceleracao_media_g < 1.2, `desaceleração acima de μ·g em ${n}`);
    assert.ok(f.regeneracao_motores_Wh >= 0 && f.regeneracao_motores_Wh < f.energia_cinetica_inicial_Wh, `regeneração fora do balanço de energia em ${n}`);
  }
});

test('10c/10d — conservação: energia na bateria ≥ energia nas rodas', () => {
  for (const [n, v] of Object.entries(R.vento)) {
    assert.ok(v.c.Wh_km_bateria_com_aux > v.c.Wh_km_motores_roda, `bateria < rodas em ${n}`);
    assert.ok(Math.abs(v.c.V_media_kmh - 100) < 2, `PI não manteve 100 km/h em ${n}`);
  }
  assert.ok(R.autonomia.autonomia_rodada_km > 50 && R.autonomia.autonomia_rodada_km < 600);
});
