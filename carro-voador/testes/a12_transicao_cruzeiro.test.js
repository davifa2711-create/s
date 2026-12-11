// Agente 12 — Testes 3 (transição pairar → cruzeiro a 200 km/h) e 4 (cruzeiro a 200 km/h): subconjunto rápido.
// O conjunto completo (3 versões × 3 ventos + varredura de velocidade) é gerado por
//   node testes/a12_transicao_cruzeiro.mjs
// Este arquivo NÃO grava resultados. Os asserts só falham por bug/instabilidade da simulação (NaN, divergência,
// violação de balanço de energia); reprovação de projeto vai para t.diagnostic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VENTOS } from '../src/sim/cenarios.js';
import { versoes, rodarTransicao, rodarCruzeiro, V_CRUZEIRO_M_S } from './a12_transicao_cruzeiro.mjs';

const lista = versoes(process.env.PROJETO);
const original = lista[0];
const diag = versoes('diag_bateria_folgada')[0];
const calmo = VENTOS[0];

function sanidade(d) {
  assert.equal(d.nan, false, `NaN/Infinity em ${d.nome}`);
  assert.ok(d.max_phi_graus < 45, `rolagem divergente (${d.max_phi_graus}°) em ${d.nome}`);
  assert.ok(d.max_theta_graus < 45, `arfagem divergente (${d.max_theta_graus}°) em ${d.nome}`);
  assert.ok(d.max_omega_rad_s < 3, `rotação divergente (${d.max_omega_rad_s} rad/s) em ${d.nome}`);
}

test('3 — transição com a bateria folgada (diagnóstico), vento calmo: estável e com medidas finitas', { timeout: 60000 }, (t) => {
  const x = rodarTransicao(diag.projeto, calmo, 'completo');
  sanidade(x.diag);
  const md = x.medido;
  assert.ok(md.transicao_iniciada, 'não chegou à transição');
  for (const k of ['tempo_transicao_s', 'distancia_m', 'perda_altitude_max_m', 'P_pico_kW']) assert.ok(Number.isFinite(md[k]), `${k} não finito`);
  assert.ok(md.P_pico_kW < 4 * 110 / 0.8 + 5, `potência de pico acima do limite físico dos 4 motores (${md.P_pico_kW} kW)`);
  // distância coerente com a cinemática: no máximo V_final × tempo
  assert.ok(md.distancia_m <= V_CRUZEIRO_M_S * 1.1 * md.tempo_transicao_s, 'distância incoerente com a velocidade');
  t.diagnostic(`concluída=${md.transicao_concluida} t=${md.tempo_transicao_s} s d=${md.distancia_m} m perda=${md.perda_altitude_max_m} m `
    + `α=${md.alfa_max_corpo_graus}°/${md.alfa_max_faixa_asa_graus}° P_pico=${md.P_pico_kW} kW margem=${md.margem_estol_min}`);
});

test('3b — original começando pairando a 150 m, vento calmo: sem NaN nem divergência (pode cair por falta de potência)', { timeout: 60000 }, (t) => {
  const x = rodarTransicao(original.projeto, calmo, 'pairando');
  sanidade(x.diag);
  const md = x.medido;
  assert.ok(md.P_pico_kW < 4 * 110 / 0.8 + 5, 'potência acima do limite físico');
  t.diagnostic(`concluída=${md.transicao_concluida} caiu=${md.caiu_no_solo} perda=${md.perda_altitude_max_m} m `
    + `bateria limitada ${md.tempo_bateria_limitada_s} s; queda=${JSON.stringify(md.queda)}`);
});

test('4 — cruzeiro a 200 km/h (original, vento calmo, 5 km): estável e balanço de energia coerente', { timeout: 60000 }, (t) => {
  const x = rodarCruzeiro(original.projeto, calmo, V_CRUZEIRO_M_S, 5000);
  sanidade(x.diag);
  const md = x.medido, R = md.regime;
  assert.ok(md.concluido, 'cruzeiro não concluído');
  assert.ok(Math.abs(R.V_ar_media_m_s - V_CRUZEIRO_M_S) < 2, `velocidade não mantida (${R.V_ar_media_m_s})`);
  assert.ok(Math.abs(R.desvio_altitude_min_max_m[0]) < 20 && Math.abs(R.desvio_altitude_min_max_m[1]) < 20, 'altitude não mantida');
  // balanço: potência útil T·V ≤ P_eixo ≤ P_elétrica; em voo nivelado estável T_h ≈ D (±10 %)
  assert.ok(R.eficiencia_propulsiva_TV_Peixo > 0 && R.eficiencia_propulsiva_TV_Peixo < 1, `η propulsiva fora de (0,1): ${R.eficiencia_propulsiva_TV_Peixo}`);
  assert.ok(R.P_eixo_rotores_media_kW < R.P_eletrica_media_amostras_kW, 'P_eixo > P_elétrica');
  assert.ok(Math.abs(R.empuxo_horizontal_rotores_N - R.D_N) / R.D_N < 0.1, `T_h (${R.empuxo_horizontal_rotores_N}) ≠ D (${R.D_N}) em voo nivelado`);
  assert.ok(Math.abs(R.L_N + R.empuxo_vertical_rotores_N - R.peso_N) / R.peso_N < 0.05, 'L + T_v ≠ peso em voo nivelado');
  const ok = Math.abs(md.P_eletrica_media_kW - 80) <= 12;
  t.diagnostic(`${ok ? 'APROVADO' : 'REPROVADO'}: P = ${md.P_eletrica_media_kW} kW (esperado 80 ± 12), ${md.consumo_Wh_km} Wh/km, `
    + `L/D aero ${R.L_sobre_D_aero}, L/D efetivo ${R.L_sobre_D_efetivo_mg_Th}, α ${R.alfa_medio_graus}°, CL ${R.CL_medio}, D por componente ${JSON.stringify(R.arrasto_por_componente_N)}`);
});
