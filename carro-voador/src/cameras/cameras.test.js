// Testes das câmeras (agente 9) — node:test, sem navegador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { criarCameras } from './cameras.js';
import { qRot, qRotInv, qFromEuler, sub, dot } from '../util/vetor.js';

const projeto = JSON.parse(readFileSync(new URL('../../projeto.json', import.meta.url), 'utf8'));

/** Renderer falso: domElement registra os ouvintes para podermos disparar eventos. */
function rendererFalso() {
  const ouvintes = new Map();
  return {
    domElement: {
      clientWidth: 1600, clientHeight: 900,
      addEventListener(t, fn) { if (!ouvintes.has(t)) ouvintes.set(t, new Set()); ouvintes.get(t).add(fn); },
      removeEventListener(t, fn) { ouvintes.get(t)?.delete(fn); },
      disparar(t, e = {}) { for (const fn of ouvintes.get(t) ?? []) fn(e); },
      total() { let n = 0; for (const s of ouvintes.values()) n += s.size; return n; },
    },
  };
}

const cgO = [0.05, -0.2, 0.0];
function tele({ pos = [0, 50, 0], q = [1, 0, 0, 0], vel = [0, 0, 0] } = {}) {
  return { pos_m: pos, q, vel_m_s: vel, cg_O_m: cgO };
}
const v = (c) => [c.position.x, c.position.y, c.position.z];
const direcao = (c) => { const d = new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion); return [d.x, d.y, d.z]; };

test('cabine: dentro da caixa do carro e olhando para +x do corpo mesmo rolado/arfado', () => {
  const cams = criarCameras(THREE, rendererFalso(), { projeto, modoInicial: 'cabine' });
  assert.equal(cams.modo, 'cabine');
  const g = projeto.geometria;
  const meia = [g.comprimento_m / 2, g.altura_m / 2, g.largura_m / 2];
  for (const [phi, theta, psi] of [[0, 0, 0], [0.6, 0, 0], [0, 0.4, 0], [-0.8, -0.3, 2.0], [1.2, 0.7, -1.0]]) {
    const q = qFromEuler(phi, theta, psi);
    const pos = [100, 300, -40];
    cams.atualizar(tele({ pos, q, vel: [40, 0, 0] }), 1 / 60);
    // posição da câmera no corpo, relativa a O
    const rO = qRotInv(q, sub(v(cams.camera), pos)).map((x, i) => x + cgO[i]);
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(rO[i]) < meia[i], `fora da caixa no eixo ${i}: ${rO}`);
    assert.ok(rO[2] < 0, 'assento esquerdo (z < 0)');
    const frente = qRot(q, [1, 0, 0]);
    assert.ok(dot(direcao(cams.camera), frente) > 0.9999, 'olha para +x do corpo');
    // "cima" da câmera alinhado com +y do corpo
    const cima = new THREE.Vector3(0, 1, 0).applyQuaternion(cams.camera.quaternion);
    assert.ok(dot([cima.x, cima.y, cima.z], qRot(q, [0, 1, 0])) > 0.9999);
  }
  assert.equal(cams.camera.fov, 75);
});

test('externa: converge para trás do carro em ~2 s sem oscilar', () => {
  const cams = criarCameras(THREE, rendererFalso(), { projeto });
  assert.equal(cams.modo, 'externa');
  const dt = 1 / 60;
  // começa com o carro rumo +X (parado: usa o nariz)
  cams.atualizar(tele(), dt);
  let p = v(cams.camera);
  assert.ok(p[0] < -5, 'atrás do carro em +X');
  // carro guina 90° para a esquerda (nariz para −Z) e voa rápido nessa direção
  const q = qFromEuler(0, 0, Math.PI / 2);
  const frente = qRot(q, [1, 0, 0]);
  assert.ok(frente[2] < -0.99);
  let erroAnt = Infinity;
  let t = 0;
  let pos = [0, 50, 0];
  const vel = frente.map((x) => x * 40);
  for (; t < 2.0 - 1e-9; t += dt) {
    pos = pos.map((x, i) => x + vel[i] * dt);
    cams.atualizar(tele({ pos, q, vel }), dt);
    const rel = sub(v(cams.camera), pos);
    const atras = -dot(rel, frente) / Math.hypot(rel[0], rel[2]); // 1 = exatamente atrás
    const erro = 1 - atras;
    assert.ok(erro <= erroAnt + 1e-9, `oscilou em t=${t.toFixed(2)}`);
    erroAnt = erro;
  }
  const rel = sub(v(cams.camera), pos);
  const dist = Math.hypot(...rel);
  assert.ok(erroAnt < 0.01, `ainda não está atrás após 2 s (erro ${erroAnt})`);
  assert.ok(Math.abs(dist - 12) < 0.5, `distância ${dist}`);
  assert.ok(rel[1] > 0, 'acima do carro');
  // olha para o carro
  const d = direcao(cams.camera);
  assert.ok(dot(d, rel.map((x) => -x / dist)) > 0.99);
});

test('alternar cicla os modos e definirModo funciona', () => {
  const cams = criarCameras(THREE, rendererFalso(), { projeto });
  const vistos = [cams.modo];
  for (let i = 0; i < 3; i++) vistos.push(cams.alternar());
  assert.deepEqual(vistos, ['externa', 'cabine', 'orbita_livre', 'externa']);
  assert.equal(cams.definirModo('cabine'), 'cabine');
  assert.equal(cams.modo, 'cabine');
  assert.equal(cams.definirModo('inexistente'), 'cabine');
});

test('câmera nunca abaixo de 0,5 m em todos os modos', () => {
  const r = rendererFalso();
  const cams = criarCameras(THREE, r, { projeto });
  // elevação negativa máxima e carro rente ao chão, nariz para baixo
  for (let i = 0; i < 50; i++) r.domElement.disparar('mousedown', { button: 0, clientX: 0, clientY: 0 }),
    r.domElement.disparar('mousemove', { clientX: 0, clientY: -1000 }), r.domElement.disparar('mouseup', {});
  for (const modo of ['externa', 'cabine', 'orbita_livre']) {
    cams.definirModo(modo);
    for (let k = 0; k < 300; k++) {
      const q = qFromEuler(0.3 * Math.sin(k / 20), -1.2, k / 50);
      cams.atualizar(tele({ pos: [k, 0.3, 0], q, vel: [0, -5, 0] }), 1 / 60);
      assert.ok(cams.camera.position.y >= 0.5 - 1e-9, `${modo}: y = ${cams.camera.position.y}`);
    }
  }
});

test('near/far, aspecto, roda do mouse, duplo clique e destruir', () => {
  const r = rendererFalso();
  const cams = criarCameras(THREE, r, { projeto });
  assert.equal(cams.camera.near, 0.1);
  assert.equal(cams.camera.far, 60000);
  cams.aoRedimensionar(800, 400);
  assert.equal(cams.camera.aspect, 2);
  for (let i = 0; i < 100; i++) r.domElement.disparar('wheel', { deltaY: 1000 });
  assert.equal(cams._orbita.externa.dist, 200);
  for (let i = 0; i < 100; i++) r.domElement.disparar('wheel', { deltaY: -1000 });
  assert.equal(cams._orbita.externa.dist, 3);
  r.domElement.disparar('dblclick', {});
  assert.equal(cams._orbita.externa.dist, 12);
  assert.ok(r.domElement.total() > 0);
  cams.destruir();
  assert.equal(r.domElement.total(), 0);
});
