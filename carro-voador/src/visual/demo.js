// Demonstração visual do carro (agente 8) — sem simulação: uma linha do tempo fixa anima
// braços, rotores, inclinação, asa e superfícies para conferência.
// Parâmetros de URL:
//   ?t=12.5        congela a linha do tempo no instante t (s)
//   ?cam=lado|tras|frente|cima|perto   posição da câmera em relação ao carro (padrão: diagonal)
//   ?vel=2         acelera a linha do tempo
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import projeto from '../../projeto.json';
import { criarCena } from './cena.js';

const params = new URLSearchParams(location.search);
const tFixo = params.has('t') ? parseFloat(params.get('t')) : null;
const vel = parseFloat(params.get('vel') || '1');
const camModo = params.get('cam') || 'diagonal';

const container = document.getElementById('cena');
const info = document.getElementById('info');
const rampas = [{ x0: 300, x1: 400, inclinacao: 0.1 }];
const cena = criarCena(THREE, container, { projeto, rampas });
const { renderer, scene, carro } = cena;
const cg = carro.cg_O_m; // m, CG relativo a O
const yChaoO = -1.0; // m: chão em y = −1 no referencial O (projeto.geometria.origem)

const camera = new THREE.PerspectiveCamera(45, container.clientWidth / container.clientHeight, 0.1, 60000);
window.addEventListener('resize', () => { camera.aspect = container.clientWidth / container.clientHeight; camera.updateProjectionMatrix(); });
const offsets = {
  diagonal: [-7.5, 3.2, 7.5], lado: [0, 1.6, 10], tras: [-11, 3.5, 0.01], frente: [9, 2.5, 3.5], cima: [-0.01, 13, 0.01], perto: [3.5, 2.2, 4.8], longe: [-70, 30, 45],
};
const controles = new OrbitControls(camera, renderer.domElement);
controles.enableDamping = true;
const off = new THREE.Vector3(...(offsets[camModo] || offsets.diagonal));

// ---------------- linha do tempo ----------------
const T_CICLO = 40; // s
const sv = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lin = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));
let xCarro = 0, angRoda = 0;

function estadoEm(t, dt) {
  const fase = t % T_CICLO;
  const aBraco = sv(2, 8, fase); // braços: 2–8 s
  const Om = 190 * sv(8, 11, fase); // rad/s: partida dos rotores
  const subir = sv(11, 16, fase); // decolagem até 20 m
  const aAsa = sv(16, 24, fase); // asa: 16–24 s
  const delta = 1.35 * sv(24, 30, fase); // rad: inclinação dos rotores para frente
  const flap = 0.35 * sv(18, 24, fase) * (1 - sv(30, 34, fase));
  const osc = sv(30, 31, fase);
  const aileron = 0.3 * Math.sin(fase * 1.7) * osc;
  const profundor = 0.3 * Math.sin(fase * 1.1 + 1) * osc;
  const leme = 0.35 * Math.sin(fase * 0.9 + 2) * osc;
  // movimento: anda um pouco na estrada antes de 2 s; avança em voo depois de 24 s
  const v = fase < 2 ? 3 : 25 * sv(24, 32, fase); // m/s
  xCarro = fase < 0.05 ? 0 : xCarro + v * dt;
  const altura = 20 * subir; // m
  const compressao = 0.0919 * (1 - sv(11, 12.5, fase)); // m: rodas descem ao decolar
  angRoda += (fase < 2 ? v : 0) / (projeto.geometria.diametro_roda_m / 2) * dt;
  const esterco = fase < 2 ? 0.25 * Math.sin(fase * 2) : 0;
  const arfagem = -0.06 * sv(24, 28, fase) * (1 - sv(30, 34, fase)) + 0.02 * aAsa;
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), arfagem);
  return {
    pos_m: [xCarro, -yChaoO + cg[1] + altura, 0],
    q: [q.w, q.x, q.y, q.z],
    rotores: [0, 1, 2, 3].map((i) => ({ delta_rad: delta, abertura_braco: aBraco, Omega_rad_s: Om, falho: false })),
    abertura_asa: aAsa, flap_rad: flap, aileron_rad: aileron, profundor_rad: profundor, leme_rad: leme,
    rodas: [0, 1, 2, 3].map(() => ({ angulo_rad: angRoda, esterco_rad: esterco, compressao_m: compressao })),
    resumo: { fase, aBraco, Om, aAsa, delta, altura },
  };
}

// ---------------- laço ----------------
let t = 0, tAnt = performance.now();
const alvo = new THREE.Vector3();
let primeiro = true;
function quadro() {
  const agora = performance.now();
  let dt = Math.min(0.05, (agora - tAnt) / 1000) * vel;
  tAnt = agora;
  if (tFixo !== null) {
    // avança a linha do tempo até tFixo em passos pequenos (estado congelado lá)
    if (primeiro) { for (let s = 0; s < tFixo; s += 1 / 60) estadoEm(s, 1 / 60); t = tFixo; }
    dt = 1 / 60; // rotores continuam girando
  } else t += dt;
  const ev = estadoEm(t, tFixo !== null ? 0 : dt);
  cena.atualizar(null, ev, dt);
  // câmera segue o carro mantendo o deslocamento escolhido (com órbita pelo mouse)
  const novo = new THREE.Vector3(...ev.pos_m);
  if (primeiro) { camera.position.copy(novo).add(off); controles.target.copy(novo); primeiro = false; }
  else { const d = novo.clone().sub(alvo); camera.position.add(d); controles.target.add(d); }
  alvo.copy(novo);
  controles.update();
  renderer.render(scene, camera);
  const r = ev.resumo;
  info.textContent = `t = ${r.fase.toFixed(1)} s\nbraços ${(r.aBraco * 100).toFixed(0)}%   asa ${(r.aAsa * 100).toFixed(0)}%\nΩ ${r.Om.toFixed(0)} rad/s   δ ${(r.delta * 180 / Math.PI).toFixed(0)}°\naltura ${r.altura.toFixed(1)} m`;
  window.__pronto = true;
  requestAnimationFrame(quadro);
}
requestAnimationFrame(quadro);
