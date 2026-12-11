// Testes de unidade do controle (agente 7) sobre a planta simplificada _planta_teste.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ControladorVoo, Alocador, CONFIG_CONTROLE, empuxoMaximoEstimado, resolverQPCaixa } from './controlador.js';
import { PilotoAutomatico } from './piloto.js';
import { ControleManual } from './manual.js';
import { PlantaTeste, massaInerciaSimples, simular } from './_planta_teste.js';

const projeto = JSON.parse(fs.readFileSync(new URL('../../projeto.json', import.meta.url)));
const mi = massaInerciaSimples(projeto);
const g = projeto.constantes.g;
const GRAU = Math.PI / 180;

test('T_max estimado pela teoria do momento (110 kW, FM 0,70, ρ0)', () => {
  const A = Math.PI; // [m²] rotor de 2 m
  const T = empuxoMaximoEstimado(110000, 0.7, 1.225, A);
  // (P·FM·√(2ρA))^(2/3) ≈ 3,57 kN
  assert.ok(Math.abs(T - Math.pow(110000 * 0.7 * Math.sqrt(2 * 1.225 * A), 2 / 3)) < 1);
  assert.ok(T > 3500 && T < 3650, `T_max = ${T}`);
  // com escoamento axial de cruzeiro o T_max cai
  const Tc = empuxoMaximoEstimado(110000, 0.7, 1.225, A, 55);
  assert.ok(Tc < 2000 && Tc > 1200, `T_max(55 m/s) = ${Tc}`);
  // ar rarefeito: menos empuxo
  assert.ok(empuxoMaximoEstimado(110000, 0.7, 1.0, A) < T);
});

test('QP com caixa respeita limites e acha o ótimo irrestrito quando viável', () => {
  const H = [[2, 0], [0, 2]], f = [2, 8]; // ótimo irrestrito (1, 4)
  const x = resolverQPCaixa(H, f, [0, 0], [5, 3]);
  assert.ok(Math.abs(x[0] - 1) < 1e-9 && Math.abs(x[1] - 3) < 1e-9);
});

test('alocação: pairar → empuxos iguais; guinada → reação diferencial e inclinação diferencial esq/dir', () => {
  const al = new Alocador(projeto, mi.cg_O_m, CONFIG_CONTROLE.alocacao);
  const W = mi.massa_kg * g;
  const Tmax = [0, 1, 2, 3].map(() => al.Tmax(1.225));
  const base = { delta0: [0, 0, 0, 0], Tmax, Tmin: Tmax.map((t) => 0.02 * t), falho: [false, false, false, false],
    pesos: CONFIG_CONTROLE.alocacao.pesos_pairar, custo_b: 0.3, q_Pa: 0, superficies_ativas: false };
  // momento de arfagem zero exige empuxos que compensem o CG fora do centro
  const r1 = al.alocar({ ...base, v: [0, W, 0, 0, 0] });
  const soma = r1.T.reduce((s, x) => s + x, 0);
  assert.ok(Math.abs(soma - W) < 0.01 * W, `soma ${soma}`);
  assert.ok(Math.abs(r1.obtido[4]) < 5 && Math.abs(r1.obtido[2]) < 5);
  // guinada positiva (nariz para a esquerda)
  const r2 = al.alocar({ ...base, v: [0, W, 0, 800, 0] });
  assert.ok(Math.abs(r2.obtido[3] - 800) < 80, `My obtido ${r2.obtido[3]}`);
  // rotores esquerdos (1, 3: z < 0) inclinam para TRÁS (δ < 0) e direitos para frente: My = rz·Fx > 0
  assert.ok(r2.delta[0] < 0 && r2.delta[2] < 0 && r2.delta[1] > 0 && r2.delta[3] > 0, `δ ${r2.delta}`);
  // reação: rotores anti-horários (2, 3; sentido −1) dão guinada −; para My > 0 os horários (1, 4) sobem
  assert.ok(r2.T[0] + r2.T[3] > r2.T[1] + r2.T[2]);
  // falha do rotor 1: resto mantém arfagem/rolagem nulas e usa inclinação para guinada
  const r3 = al.alocar({ ...base, falho: [true, false, false, false], pesos: CONFIG_CONTROLE.alocacao.pesos_falha, v: [0, W, 0, 0, 0] });
  assert.equal(r3.T[0], 0);
  assert.ok(Math.abs(r3.obtido[2]) < 100 && Math.abs(r3.obtido[4]) < 100, `M ${r3.obtido}`);
  assert.ok(Math.abs(r3.obtido[3]) < 200, `My ${r3.obtido[3]}`);
  assert.ok(r3.T.every((t, i) => t <= Tmax[i] + 1e-6));
});

test('pairar estável a 10 m por 30 s (erro < 0,3 m)', () => {
  const c = new ControladorVoo(projeto, mi);
  const pl = new PlantaTeste(projeto, mi, { pos: [0, 10, 0] });
  let emax = 0, phiMax = 0;
  simular(pl, (dt, t) => c.passo(dt, t, { modo: 'pairar', pos_m: [0, 10, 0], rumo_rad: 0 }), 30, (t) => {
    emax = Math.max(emax, Math.hypot(t.pos_m[0], t.pos_m[1] - 10, t.pos_m[2]));
    phiMax = Math.max(phiMax, Math.abs(t.euler.phi), Math.abs(t.euler.theta));
  });
  assert.ok(emax < 0.3, `erro máximo ${emax.toFixed(3)} m`);
  assert.ok(phiMax < 2 * GRAU);
});

test('pairar com vento de 8 m/s e rajada: erro limitado', () => {
  const c = new ControladorVoo(projeto, mi);
  const pl = new PlantaTeste(projeto, mi, { pos: [0, 10, 0], vento: [0, 0, 8] });
  let emax = 0;
  simular(pl, (dt, t) => {
    pl.vento = t.t_s > 20 && t.t_s < 22 ? [3, 0, 12] : [0, 0, 8];
    return c.passo(dt, t, { modo: 'pairar', pos_m: [0, 10, 0], rumo_rad: 0 });
  }, 40, (t) => { if (t.t_s > 15) emax = Math.max(emax, Math.hypot(t.pos_m[0], t.pos_m[1] - 10, t.pos_m[2])); });
  assert.ok(emax < 1.5, `erro máximo com vento ${emax.toFixed(2)} m`);
});

test('degrau de posição (10, +5, 5) m e rumo 0,5 rad: chega sem grande sobressinal', () => {
  const c = new ControladorVoo(projeto, mi);
  const pl = new PlantaTeste(projeto, mi, { pos: [0, 10, 0] });
  const alvo = [10, 15, 5];
  let sobre = 0, yMin = 10, incl = 0;
  const t = simular(pl, (dt, te) => c.passo(dt, te, { modo: 'pairar', pos_m: alvo, rumo_rad: 0.5 }), 20, (te) => {
    sobre = Math.max(sobre, te.pos_m[0] - alvo[0], te.pos_m[2] - alvo[2], te.pos_m[1] - alvo[1]);
    yMin = Math.min(yMin, te.pos_m[1]);
    incl = Math.max(incl, Math.abs(te.euler.phi), Math.abs(te.euler.theta));
  });
  const e = Math.hypot(t.pos_m[0] - alvo[0], t.pos_m[1] - alvo[1], t.pos_m[2] - alvo[2]);
  assert.ok(e < 0.3, `erro final ${e.toFixed(2)} m`);
  assert.ok(sobre < 1.5, `sobressinal ${sobre.toFixed(2)} m`);
  assert.ok(yMin > 9.0, `perda de altura no degrau: mínimo ${yMin.toFixed(2)} m`);
  assert.ok(incl < 25 * GRAU);
  assert.ok(Math.abs(t.euler.psi - 0.5) < 0.02, `ψ ${t.euler.psi}`);
});

test('piloto: desdobrar, decolar, subir a 100 m, pairar, pousar suave (v toque < 1 m/s)', () => {
  const h0 = PlantaTeste.alturaRepouso(projeto, mi);
  const pl = new PlantaTeste(projeto, mi, { pos: [0, h0, 0], abertura_braco: 0 });
  const fases = [
    { tipo: 'desdobrar' },
    { tipo: 'decolar', altitude_m: 10, vz_m_s: 2 },
    { tipo: 'subir', altitude_m: 100, vz_m_s: 4 },
    { tipo: 'pairar', duracao_s: 5 },
    { tipo: 'pousar', vz_m_s: 3 },
    { tipo: 'dobrar' },
  ];
  const p = new PilotoAutomatico(projeto, mi, fases);
  let altMax = 0;
  simular(pl, (dt, t) => p.passo(dt, t), 200, (t) => { altMax = Math.max(altMax, t.pos_m[1]); return !p.concluido; });
  assert.ok(p.concluido, `não concluiu; fase ${p.faseAtual}; eventos ${JSON.stringify(p.eventos.slice(-3))}`);
  assert.ok(altMax > 99 && altMax < 101.5, `altitude máxima ${altMax}`);
  const mp = p.metricas.find((m) => m.tipo === 'pousar');
  assert.ok(mp.v_toque_m_s !== null && mp.v_toque_m_s < 1.0, `v toque ${mp.v_toque_m_s}`);
  assert.ok(p.eventos.some((e) => e.texto.startsWith('Toque')));
  assert.ok(pl.rot.every((r) => r.abertura < 0.01), 'braços dobrados no fim');
});

test('transição para 55 m/s, cruzeiro 3 km, volta a pairar (planta simples)', () => {
  const pl = new PlantaTeste(projeto, mi, { pos: [0, 100, 0] });
  const fases = [
    { tipo: 'transicao_cruzeiro', V_m_s: 55, altitude_m: 100 },
    { tipo: 'cruzeiro', V_m_s: 55, altitude_m: 100, distancia_m: 3000, rumo_rad: 0 },
    { tipo: 'transicao_pairar', altitude_m: 100 }, // altitude dada: sem a descida com a asa (padrão: 30 m AGL)
    { tipo: 'pairar', duracao_s: 5 },
  ];
  const p = new PilotoAutomatico(projeto, mi, fases);
  let altMin = 1e9, altMax = -1e9, alfaMax = 0, Vcru = [], deltaCru = [], incl = 0;
  simular(pl, (dt, t) => p.passo(dt, t), 300, (t) => {
    altMin = Math.min(altMin, t.pos_m[1]); altMax = Math.max(altMax, t.pos_m[1]);
    if (t.V_ar_m_s > 10) alfaMax = Math.max(alfaMax, t.alfa_rad);
    incl = Math.max(incl, Math.abs(t.euler.phi));
    if (p.faseAtual === 'cruzeiro' && t.t_s - p.metricas[1].t_inicio_s > 10) {
      Vcru.push(t.V_ar_m_s); deltaCru.push(t.rotores.reduce((s, r) => s + r.delta_rad, 0) / 4);
    }
    return !p.concluido;
  });
  assert.ok(p.concluido, `fase ${p.faseAtual}`);
  assert.ok(altMin > 95 && altMax < 105, `altitude entre ${altMin.toFixed(1)} e ${altMax.toFixed(1)} m`);
  assert.ok(alfaMax < 14 * GRAU, `α máx ${(alfaMax / GRAU).toFixed(1)}°`);
  const Vm = Vcru.reduce((s, x) => s + x, 0) / Vcru.length;
  assert.ok(Math.abs(Vm - 55) < 1.5, `V média de cruzeiro ${Vm.toFixed(2)}`);
  assert.ok(Math.min(...deltaCru) > 1.2, `inclinação mínima dos rotores no cruzeiro ${Math.min(...deltaCru)}`);
  assert.ok(incl < 5 * GRAU);
  const mc = p.metricas.find((m) => m.tipo === 'cruzeiro');
  assert.ok(Math.abs(mc.distancia_m - 3000) < 60, `distância ${mc.distancia_m}`);
});

test('cruzeiro: curva para rumo 0,6 rad seguindo a linha, coordenada', () => {
  const pl = new PlantaTeste(projeto, mi, { pos: [0, 200, 0], vel: [55, 0, 0], abertura_asa: 1, empuxoInicial: 300 });
  pl.rot.forEach((r) => { r.delta = 1.6; });
  pl.q = [Math.cos(0.035), 0, 0, Math.sin(0.035)]; // θ ≈ 4°
  const c = new ControladorVoo(projeto, mi);
  const linha = { origem_m: [0, 200, 0], rumo_rad: 0.6 };
  let betaMax = 0, altErr = 0;
  const t = simular(pl, (dt, te) => c.passo(dt, te, { modo: 'cruzeiro', V_m_s: 55, altitude_m: 200, rumo_rad: 0.6, linha }), 90, (te) => {
    if (te.t_s > 5) betaMax = Math.max(betaMax, Math.abs(te.beta_rad));
    altErr = Math.max(altErr, Math.abs(te.pos_m[1] - 200));
  });
  assert.ok(Math.abs(t.euler.psi - 0.6) < 0.05, `ψ final ${t.euler.psi}`);
  assert.ok(Math.abs(c.diag.xt) < 10, `desvio lateral ${c.diag.xt}`);
  assert.ok(betaMax < 5 * GRAU, `β máx ${(betaMax / GRAU).toFixed(1)}°`);
  assert.ok(altErr < 10, `erro de altitude ${altErr.toFixed(1)}`);
});

test('falha de 1 rotor em pairar: atitude continua controlada', () => {
  const c = new ControladorVoo(projeto, mi);
  const pl = new PlantaTeste(projeto, mi, { pos: [0, 150, 0] });
  let incl = 0, wmax = 0;
  simular(pl, (dt, t) => {
    if (t.t_s > 2 && !pl.rot[0].falho) pl.falhar(0);
    return c.passo(dt, t, { modo: 'pairar', pos_m: [0, 150, 0], rumo_rad: 0 });
  }, 7, (t) => {
    if (t.t_s > 2) {
      incl = Math.max(incl, Math.abs(t.euler.phi), Math.abs(t.euler.theta));
      wmax = Math.max(wmax, Math.abs(t.omega_rad_s[0]), Math.abs(t.omega_rad_s[2]));
    }
  });
  assert.ok(incl < 12 * GRAU, `inclinação máxima após falha ${(incl / GRAU).toFixed(1)}°`);
  assert.ok(wmax < 0.8, `taxa máxima de rolagem/arfagem ${wmax.toFixed(2)} rad/s`);
  assert.equal(c.diag.alocacao.T[0], 0);
});

test('manual: decola, anda para frente, pede transição para cruzeiro e volta a pairar', () => {
  const h0 = PlantaTeste.alturaRepouso(projeto, mi);
  const pl = new PlantaTeste(projeto, mi, { pos: [0, h0, 0] });
  const man = new ControleManual(projeto, mi);
  let ent = {};
  let fezCruzeiro = false;
  simular(pl, (dt, t) => {
    const ts = t.t_s;
    ent = { coletivo: ts < 15 ? 1 : 0, arfagem: ts > 15 && ts < 20 ? -1 : 0, pedirTransicao: null };
    if (ts > 22 && ts < 23) ent.pedirTransicao = 'cruzeiro';
    if (ts > 90 && ts < 91) ent.pedirTransicao = 'pairar';
    if (man.estado === 'cruzeiro') fezCruzeiro = true;
    return man.passo(dt, t, ent);
  }, 150);
  assert.ok(fezCruzeiro, `estado ${man.estado}`);
  assert.equal(man.estado, 'pairar');
  assert.ok(pl.pos[1] > 30, `altura ${pl.pos[1]}`);
  assert.ok(Math.hypot(pl.vel[0], pl.vel[2]) < 2);
});

test('estrada: piloto anda 200 m a 15 m/s e para', () => {
  const h0 = PlantaTeste.alturaRepouso(projeto, mi);
  const p = new PilotoAutomatico(projeto, mi, [{ tipo: 'estrada', V_m_s: 15, distancia_m: 200 }]);
  // planta sem tração: só verifica os comandos produzidos (acelerador no início, freio no fim)
  const tele = new PlantaTeste(projeto, mi, { pos: [0, h0, 0] }).tele;
  const c1 = p.passo(1 / 240, tele);
  assert.equal(c1.modo_rodas, 'estrada');
  assert.ok(c1.acelerador > 0 && c1.freio === 0);
  assert.ok(c1.rotores.every((r) => r.T_cmd_N === 0));
  const t2 = { ...tele, pos_m: [200.2, tele.pos_m[1], 0], vel_m_s: [5, 0, 0], t_s: 20 };
  const c2 = p.passo(1 / 240, t2);
  assert.ok(c2.freio > 0 && c2.acelerador === 0);
});
