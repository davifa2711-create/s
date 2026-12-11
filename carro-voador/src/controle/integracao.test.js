// Testes de integração do controle sobre a PLANTA REAL (src/sim/veiculo.js via cenarios.js).
// Bateria folgada (C_max = 12): com C_max = 8 do projeto original o veículo não consegue pairar
// (precisa de ~440 kW elétricos, a bateria entrega ~382 kW). Tempo total de CPU alvo < 30 s.
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarSimulacao, carregarProjeto } from '../sim/cenarios.js';

const GRAU = Math.PI / 180;
const V_CRUZ = 55.556; // [m/s] 200 km/h

function projetoFolgado() {
  const p = carregarProjeto();
  p.bateria.C_max = 12; // [1/h] teto de corrente relaxado
  return p;
}

test('real: decola, paira a 10 m (erro < 0,5 m) e pousa suave (< 1,5 m/s)', () => {
  const sim = criarSimulacao({
    projeto: projetoFolgado(),
    fases: [
      { tipo: 'desdobrar' },
      { tipo: 'decolar', altitude_m: 10, vz_m_s: 2 },
      { tipo: 'pairar', duracao_s: 20 },
      { tipo: 'pousar', vz_m_s: 1.5 },
    ],
  });
  let errMax = 0;
  sim.rodar(120, (t) => {
    if (sim.piloto.faseAtual === 'pairar' && t.t_s - sim.piloto.metricas.at(-1).t_inicio_s > 5) {
      const p0 = sim.piloto.f.pos0;
      errMax = Math.max(errMax, Math.hypot(t.pos_m[0] - p0[0], t.altitude_m - 10, t.pos_m[2] - p0[2]));
    }
    return !sim.piloto.concluido && !t.dano;
  });
  assert.ok(!sim.dano, 'sem dano');
  assert.ok(sim.piloto.concluido, `concluiu (fase ${sim.piloto.faseAtual})`);
  assert.ok(errMax < 0.5, `erro de posição em pairar ${errMax.toFixed(2)} m`);
  const vt = sim.piloto.metricas.find((m) => m.tipo === 'pousar').v_toque_m_s;
  assert.ok(vt < 1.5, `v toque ${vt}`);
});

test('real: transição → cruzeiro 55,6 m/s → volta a pairar e pousa, com vento lateral 10 m/s + rajadas', () => {
  const sim = criarSimulacao({
    projeto: projetoFolgado(),
    vento: { medio_m_s: [0, 0, 10], W20_m_s: 15.4 },
    semente: 2,
    estadoInicial: { pairando: 99 },
    fases: [
      { tipo: 'transicao_cruzeiro', V_m_s: V_CRUZ, altitude_m: 100 },
      { tipo: 'cruzeiro', V_m_s: V_CRUZ, altitude_m: 100, distancia_m: 600, rumo_rad: 0 },
      { tipo: 'transicao_pairar' },
      { tipo: 'pairar', duracao_s: 3 },
      { tipo: 'pousar', vz_m_s: 3 },
    ],
  });
  sim.rodar(400, (t) => !sim.piloto.concluido && !t.dano);
  assert.ok(!sim.dano, 'sem dano');
  assert.ok(sim.piloto.concluido, `concluiu (fase ${sim.piloto.faseAtual})`);
  const m = Object.fromEntries(sim.piloto.metricas.map((x) => [x.tipo, x]));
  assert.ok(m.transicao_cruzeiro.perda_altitude_max_m < 10, `perda na transição ${m.transicao_cruzeiro.perda_altitude_max_m}`);
  assert.ok(m.transicao_pairar.perda_altitude_max_m < 10, `perda na volta ${m.transicao_pairar.perda_altitude_max_m}`);
  assert.ok(m.cruzeiro.alfa_max_rad < 12 * GRAU, `α máx cruzeiro ${(m.cruzeiro.alfa_max_rad / GRAU).toFixed(1)}°`);
  assert.ok(m.pousar.v_toque_m_s < 1.5, `v toque ${m.pousar.v_toque_m_s}`);
});

test('real: falha de 1 rotor em cruzeiro → pouso corrido com a asa, sem dano', () => {
  const sim = criarSimulacao({
    projeto: projetoFolgado(),
    estadoInicial: { pairando: 100, asa: 1, V_m_s: V_CRUZ, delta_rad: 1.6, theta_rad: 0.03 },
    fases: [
      { tipo: 'cruzeiro', V_m_s: V_CRUZ, altitude_m: 100, distancia_m: 5000, rumo_rad: 0 },
      { tipo: 'transicao_pairar' },
      { tipo: 'pousar', vz_m_s: 2 },
    ],
  });
  let falhou = false;
  sim.rodar(200, (t) => {
    if (!falhou && t.t_s > 10) { falhou = true; sim.falharMotor(0); }
    return !sim.piloto.concluido && !t.dano;
  });
  assert.ok(!sim.dano, `sem dano (v impacto ${sim.v_impacto_max_m_s})`);
  assert.ok(sim.piloto.concluido, `concluiu (fase ${sim.piloto.faseAtual})`);
  assert.ok(sim.piloto.eventos.some((e) => e.texto.startsWith('Plano de falha: pouso de emergência')));
  const me = sim.piloto.metricas.find((m) => m.tipo === 'pouso_emergencia');
  assert.ok(me.v_toque_m_s < 1.5, `v vertical no toque ${me.v_toque_m_s}`);
});
