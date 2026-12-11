// Câmeras do carro voador (agente 9).
// Modos: 'externa' (perseguição com mola + órbita por mouse), 'cabine' (olho do ocupante esquerdo)
// e 'orbita_livre' (visão alta, de cima, para acompanhar a missão).
//
// Convenções (CONTRATO seção 3): mundo X/Y(cima)/Z igual ao Three.js; corpo x frente, y cima, z direita;
// q = [w,x,y,z] gira corpo → mundo; tele.pos_m é o CG no mundo; posições do projeto são relativas a O.

import { qRot, sub, add } from '../util/vetor.js';

const MODOS = ['externa', 'cabine', 'orbita_livre'];

// Constantes de câmera (não são parâmetros do veículo, por isso ficam no código)
const Y_MIN_M = 0.5; // altura mínima da câmera acima do chão [m]
const OMEGA_MOLA_RAD_S = 4.0; // frequência natural da mola criticamente amortecida [rad/s] (assenta em ~1,7 s)
const DIST_PADRAO_M = 12; // distância padrão da câmera externa ao CG [m]
const ELEV_PADRAO_RAD = (15 * Math.PI) / 180; // elevação padrão da câmera externa [rad]
const DIST_MIN_M = 3;
const DIST_MAX_M = 200;
const ALTURA_OLHO_M = 0.45; // olho acima do centro do ocupante [m]
const FOV_CABINE_GRAUS = 75;
const FOV_EXTERNA_GRAUS = 60;
const V_RUMO_BAIXO_M_S = 5; // abaixo disso usa o rumo do carro [m/s]
const V_RUMO_ALTO_M_S = 15; // acima disso usa o rumo da velocidade [m/s]
const RAD_POR_PIXEL = 0.005; // sensibilidade do mouse [rad/px]
// Posição do olho caso o projeto não seja passado (cópia de ocupante_esq + 0,45 m; só para testes isolados)
const OLHO_O_RESERVA_M = [0.35, -0.25 + ALTURA_OLHO_M, -0.38];

/**
 * Solução exata de uma mola criticamente amortecida (por componente), estável para qualquer dt.
 * x'' = ω²(alvo − x) − 2ω x'   (x [m], v [m/s], ω [rad/s], dt [s])
 */
function passoMola(x, v, alvo, omega, dt) {
  for (let i = 0; i < 3; i++) {
    const e = x[i] - alvo[i];
    const tmp = (v[i] + omega * e) * dt;
    const k = Math.exp(-omega * dt);
    x[i] = alvo[i] + (e + tmp) * k;
    v[i] = (v[i] - omega * tmp) * k;
  }
}

const limitar = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

/**
 * Cria as câmeras.
 * @param THREE  módulo three
 * @param renderer  objeto com domElement (listeners de mouse ficam nele)
 * @param opcoes { projeto?, modoInicial?, largura?, altura?, alturaTerreno?(x,z) → y [m] }
 */
export function criarCameras(THREE, renderer, opcoes = {}) {
  const dom = renderer && renderer.domElement;
  const largura0 = opcoes.largura ?? dom?.clientWidth ?? 16;
  const altura0 = opcoes.altura ?? dom?.clientHeight ?? 9;
  const camera = new THREE.PerspectiveCamera(FOV_EXTERNA_GRAUS, largura0 / Math.max(1, altura0) || 16 / 9, 0.1, 60000);
  camera.position.set(-DIST_PADRAO_M, 3, 0);
  const alturaTerreno = typeof opcoes.alturaTerreno === 'function' ? opcoes.alturaTerreno : () => 0;

  // Olho do ocupante esquerdo, relativo a O (corpo) [m]
  let olhoO = OLHO_O_RESERVA_M;
  const itens = opcoes.projeto?.massa?.itens;
  if (Array.isArray(itens)) {
    const oc = itens.find((it) => it.nome === 'ocupante_esq');
    if (oc) olhoO = [oc.pos_m[0], oc.pos_m[1] + ALTURA_OLHO_M, oc.pos_m[2]];
  }

  let modo = MODOS.includes(opcoes.modoInicial) ? opcoes.modoInicial : 'externa';

  // Estado da órbita (externa e órbita livre têm o seu)
  const orbita = {
    externa: { az: 0, el: ELEV_PADRAO_RAD, dist: DIST_PADRAO_M, padrao: { az: 0, el: ELEV_PADRAO_RAD, dist: DIST_PADRAO_M }, min: DIST_MIN_M, max: DIST_MAX_M },
    orbita_livre: { az: 0, el: (75 * Math.PI) / 180, dist: 600, padrao: { az: 0, el: (75 * Math.PI) / 180, dist: 600 }, min: 20, max: 30000 },
  };
  // Olhar livre na cabine (guinada/arfagem relativas ao corpo) [rad]
  const olhar = { yaw: 0, pitch: 0 };

  // Estado das molas: deslocamentos relativos ao CG (mundo) [m] e suas velocidades [m/s]
  const mola = { pos: [0, 0, 0], vPos: [0, 0, 0], alvo: [0, 0, 0], vAlvo: [0, 0, 0], iniciada: false };
  const rumo = [1, 0, 0]; // último rumo horizontal válido (mundo)

  // Auxiliares Three.js reutilizados
  const qCorpo = new THREE.Quaternion();
  const qCamCorpo = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2); // câmera(-z) → corpo(+x)
  const qOlhar = new THREE.Quaternion();
  const eulerOlhar = new THREE.Euler(0, 0, 0, 'YXZ');
  const vAlvo = new THREE.Vector3();

  /** Rumo horizontal: velocidade em voo rápido, nariz do carro em baixa velocidade (mistura linear). */
  function calcularRumo(tele) {
    const nariz = qRot(tele.q, [1, 0, 0]);
    let hx = nariz[0], hz = nariz[2];
    let n = Math.hypot(hx, hz);
    if (n < 1e-3) { // nariz vertical: usa o "cima" do corpo invertido como referência
      const cima = qRot(tele.q, [0, 1, 0]);
      hx = -cima[0]; hz = -cima[2]; n = Math.hypot(hx, hz);
    }
    if (n > 1e-6) { hx /= n; hz /= n; } else { hx = rumo[0]; hz = rumo[2]; }
    const v = tele.vel_m_s || [0, 0, 0];
    const vh = Math.hypot(v[0], v[2]);
    const w = limitar((vh - V_RUMO_BAIXO_M_S) / (V_RUMO_ALTO_M_S - V_RUMO_BAIXO_M_S), 0, 1);
    if (w > 0 && vh > 1e-6) {
      hx = (1 - w) * hx + (w * v[0]) / vh;
      hz = (1 - w) * hz + (w * v[2]) / vh;
    }
    n = Math.hypot(hx, hz);
    if (n > 1e-6) { rumo[0] = hx / n; rumo[1] = 0; rumo[2] = hz / n; }
    return rumo;
  }

  /** Deslocamento desejado da câmera em relação ao CG para um modo de órbita [m]. */
  function deslocamentoDesejado(o, h) {
    // gira o "para trás" (−h) pelo azimute em torno de +Y
    const bx = -h[0], bz = -h[2];
    const c = Math.cos(o.az), s = Math.sin(o.az);
    const rx = c * bx + s * bz, rz = -s * bx + c * bz;
    const ce = Math.cos(o.el), se = Math.sin(o.el);
    return [o.dist * ce * rx, o.dist * se, o.dist * ce * rz];
  }

  function garantirAltura(p) {
    const yMin = alturaTerreno(p[0], p[2]) + Y_MIN_M;
    if (p[1] < yMin) p[1] = yMin;
    return p;
  }

  function atualizarOrbita(tele, dt, o) {
    const h = calcularRumo(tele);
    const desl = deslocamentoDesejado(o, h);
    const alvoDesl = [0, modo === 'externa' ? 0.8 : 0, 0]; // olha um pouco acima do CG
    if (!mola.iniciada) {
      mola.pos = desl.slice(); mola.vPos = [0, 0, 0];
      mola.alvo = alvoDesl.slice(); mola.vAlvo = [0, 0, 0];
      mola.iniciada = true;
    } else if (dt > 0) {
      passoMola(mola.pos, mola.vPos, desl, OMEGA_MOLA_RAD_S, dt);
      passoMola(mola.alvo, mola.vAlvo, alvoDesl, OMEGA_MOLA_RAD_S, dt);
    }
    const p = garantirAltura(add(tele.pos_m, mola.pos));
    const a = add(tele.pos_m, mola.alvo);
    camera.position.set(p[0], p[1], p[2]);
    camera.up.set(0, 1, 0);
    vAlvo.set(a[0], a[1], a[2]);
    camera.lookAt(vAlvo);
  }

  function atualizarCabine(tele) {
    const cg = tele.cg_O_m || [0, 0, 0];
    const r = sub(olhoO, cg); // olho relativo ao CG, corpo [m]
    const p = garantirAltura(add(tele.pos_m, qRot(tele.q, r)));
    camera.position.set(p[0], p[1], p[2]);
    const q = tele.q;
    qCorpo.set(q[1], q[2], q[3], q[0]).normalize();
    eulerOlhar.set(olhar.pitch, olhar.yaw, 0, 'YXZ');
    qOlhar.setFromEuler(eulerOlhar);
    camera.quaternion.copy(qCorpo).multiply(qCamCorpo).multiply(qOlhar);
  }

  function ajustarFov() {
    const fov = modo === 'cabine' ? FOV_CABINE_GRAUS : FOV_EXTERNA_GRAUS;
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }

  /** Avança a câmera ativa. tele: telemetria (seção 4.8); dt [s] de quadro. */
  function atualizar(tele, dt = 1 / 60) {
    if (!tele || !tele.pos_m || !tele.q) return;
    ajustarFov();
    if (modo === 'cabine') atualizarCabine(tele);
    else atualizarOrbita(tele, Math.max(0, dt), orbita[modo]);
  }

  function definirModo(nome) {
    if (!MODOS.includes(nome) || nome === modo) return modo;
    modo = nome;
    mola.iniciada = false; // reposiciona sem transitório ao trocar de modo
    ajustarFov();
    return modo;
  }

  function alternar() {
    return definirModo(MODOS[(MODOS.indexOf(modo) + 1) % MODOS.length]);
  }

  function aoRedimensionar(largura, altura) {
    if (!(largura > 0 && altura > 0)) return;
    camera.aspect = largura / altura;
    camera.updateProjectionMatrix();
  }

  // ---------------- Mouse ----------------
  let arrastando = false, ultX = 0, ultY = 0;
  const aoApertar = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    arrastando = true; ultX = e.clientX; ultY = e.clientY;
  };
  const aoMover = (e) => {
    if (!arrastando) return;
    const dx = e.clientX - ultX, dy = e.clientY - ultY;
    ultX = e.clientX; ultY = e.clientY;
    if (modo === 'cabine') {
      // leve olhar: limitado a ±70° de guinada e ±40° de arfagem
      olhar.yaw = limitar(olhar.yaw - dx * RAD_POR_PIXEL, -1.22, 1.22);
      olhar.pitch = limitar(olhar.pitch - dy * RAD_POR_PIXEL, -0.7, 0.7);
    } else {
      const o = orbita[modo];
      o.az -= dx * RAD_POR_PIXEL;
      o.el = limitar(o.el + dy * RAD_POR_PIXEL, -0.2, 1.48);
    }
  };
  const aoSoltar = () => { arrastando = false; };
  const aoRolar = (e) => {
    if (modo === 'cabine') return;
    if (e.cancelable && e.preventDefault) e.preventDefault();
    const o = orbita[modo];
    o.dist = limitar(o.dist * Math.exp((e.deltaY || 0) * 0.001), o.min, o.max);
  };
  const aoDuploClique = () => {
    if (modo === 'cabine') { olhar.yaw = 0; olhar.pitch = 0; return; }
    const o = orbita[modo];
    Object.assign(o, o.padrao);
  };
  const ouvintes = [
    ['mousedown', aoApertar], ['mousemove', aoMover], ['mouseup', aoSoltar], ['mouseleave', aoSoltar],
    ['wheel', aoRolar, { passive: false }], ['dblclick', aoDuploClique],
  ];
  if (dom && typeof dom.addEventListener === 'function') {
    for (const [tipo, fn, opc] of ouvintes) dom.addEventListener(tipo, fn, opc);
  }
  function destruir() {
    if (dom && typeof dom.removeEventListener === 'function') {
      for (const [tipo, fn, opc] of ouvintes) dom.removeEventListener(tipo, fn, opc);
    }
  }

  return {
    camera,
    atualizar,
    alternar,
    definirModo,
    aoRedimensionar,
    destruir,
    get modo() { return modo; },
    modos: MODOS.slice(),
    // Para testes: estado da órbita externa
    _orbita: orbita,
  };
}
