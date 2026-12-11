// Agente 20 — testes 11 (cargas/CG) e 12 (altitude). Subconjunto rápido do testes/a20_cargas_altitude.mjs:
// versão original, vento calmo, casos 'leve' e 'cg_tras_030' do teste 11 (missão completa, com as variantes partindo
// do ar quando a decolagem é abortada) e pairar a 0 e 2000 m (ISA+20) do teste 12, sem gravar resultados.
// Os asserts só falham por bug/instabilidade da simulação (NaN, explosão, métricas incoerentes). Reprovação de
// projeto vai em t.diagnostic (e no JSON gerado por `node testes/a20_cargas_altitude.mjs`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VENTOS } from '../src/sim/cenarios.js';
import { calcularMassaInercia } from '../src/fisica/inercia.js';
import { versoes, CASOS_CARGA, executarTeste11, executarTeste12, margemEstatica } from './a20_cargas_altitude.mjs';

const [{ projeto }] = versoes('original');
const silencioso = () => {};

test('a20: CG dos casos de carga é coerente com as opções de inercia.js', () => {
  const cg = Object.fromEntries(CASOS_CARGA.map((c) => [c.id, calcularMassaInercia(projeto, c.carga)]));
  // ocupantes + margem = 234 kg; deslocamento d move o CG de 234·d/m_total
  const m = cg.max.massa_kg;
  for (const [id, d] of [['cg_frente_015', 0.15], ['cg_tras_015', -0.15], ['cg_frente_030', 0.3], ['cg_tras_030', -0.3]]) {
    assert.ok(Math.abs(cg[id].cg_O_m[0] - cg.max.cg_O_m[0] - (234 * d) / m) < 1e-9, id);
    assert.equal(cg[id].massa_kg, m);
  }
  assert.ok(Math.abs(cg.leve.massa_kg - (m - 144)) < 1e-9);
});

test('a20: margem estática responde ao CG (CG à frente → mais estável)', () => {
  const V = projeto.missao_referencia.V_cruzeiro_m_s;
  const me = (id) => margemEstatica(projeto, calcularMassaInercia(projeto, CASOS_CARGA.find((c) => c.id === id).carga), V);
  const f = me('cg_frente_030'), t = me('cg_tras_030');
  for (const x of [f, t]) for (const k of ['margem_estatica', 'alfa_equilibrio_graus', 'profundor_equilibrio_graus']) assert.ok(Number.isFinite(x[k]), k);
  assert.ok(f.margem_estatica > t.margem_estatica, `${f.margem_estatica} ≤ ${t.margem_estatica}`);
  // ponto neutro é propriedade da geometria: quase o mesmo nos dois casos (diferença < 5 cm)
  assert.ok(Math.abs(f.ponto_neutro_x_O_m - t.ponto_neutro_x_O_m) < 0.05);
});

test('a20: teste 11 (original, calmo, leve e CG extremo atrás) sem bug de simulação', (t) => {
  const casos = CASOS_CARGA.filter((c) => ['leve', 'cg_tras_030'].includes(c.id));
  const r = executarTeste11(projeto, { ventos: [VENTOS[0]], casos, graficos: false, log: silencioso });
  assert.deepEqual(r.bugs, []);
  assert.ok(!JSON.stringify(r.testes).includes('NaN'));
  for (const tt of r.testes) {
    for (const k of ['nome', 'pedido', 'condicoes', 'medido', 'esperado', 'aprovado', 'criterio', 'graficos', 'semente']) assert.ok(k in tt, `${tt.id} sem ${k}`);
    t.diagnostic(`${tt.id} ${tt.aprovado ? 'APROVADO' : 'REPROVADO'} — ${tt.observacoes ?? ''}`.slice(0, 300));
    const m = tt.medido;
    const pa = m.pairar ?? m.variante_pairar_do_ar?.pairar;
    if (pa) {
      // potência total ≈ soma dos motores + auxiliares (coerência da telemetria)
      const soma = pa.P_eletrica_motor_media_kW.reduce((a, b) => a + b, 0) + projeto.bateria.P_auxiliares_W / 1000;
      assert.ok(Math.abs(soma - pa.P_total_media_kW) < 0.03 * pa.P_total_media_kW, `${tt.id}: ${soma} vs ${pa.P_total_media_kW}`);
      assert.ok(pa.P_eixo_motor_max_kW.every((p) => p <= projeto.rotores.Pmax_eixo_W / 1000 + 0.05), 'P de eixo acima de 110 kW');
    }
    const cr = m.cruzeiro ?? m.variante_cruzeiro_do_ar?.cruzeiro;
    if (cr) assert.ok(cr.theta_pp_ultimo_terco_graus < 30, `${tt.id}: arfagem divergente ${cr.theta_pp_ultimo_terco_graus}°`);
  }
});

test('a20: teste 12 (original, calmo, 0 e 2000 m) sem bug e potência pedida cresce com a altitude', (t) => {
  const r = executarTeste12(projeto, { ventos: [VENTOS[0]], altitudes: [0, 2000], dias: [['padrão', 0]], graficos: false, varredura: false, log: silencioso });
  assert.deepEqual(r.bugs, []);
  const [a0, a2] = r.testes;
  for (const tt of r.testes) t.diagnostic(`${tt.id} ${tt.aprovado ? 'APROVADO' : 'REPROVADO'} — P pedida ${tt.medido.necessidade_bateria_ilimitada_calmo.P_total_kW} kW, ρ ${tt.condicoes.rho}`);
  assert.ok(a2.condicoes.rho < a0.condicoes.rho);
  assert.ok(a2.medido.necessidade_bateria_ilimitada_calmo.P_total_kW > a0.medido.necessidade_bateria_ilimitada_calmo.P_total_kW);
});
