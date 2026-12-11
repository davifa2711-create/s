// Cena 3D (agente 8): céu, névoa, sol com sombras que seguem o carro, chão, estrada ao longo de +X,
// rampas, cidade em InstancedMesh, árvores, helipontos (origem e x = 30 km) e o carro.
// Chão em Y = 0 (mundo: X rumo inicial, Y cima, Z direita — igual ao Three.js).
//
// criarCena(THREE, container, opcoes) -> { renderer, scene, atualizar(tele, estadoVisual, dt), luzSol, carro, redimensionar }
//   opcoes = {
//     projeto,                 // projeto.json (necessário para criar o carro)
//     cg_O_m,                  // [3] CG relativo a O (m); se faltar, o carro calcula pelos itens de massa
//     rampas: [{ x0, x1, inclinacao }],  // mesmas rampas do Terreno da física (subida ao longo de +X)
//     terreno,                 // opcional: objeto com altura(x, z) (fisica/terreno.js) — tem prioridade
//     semente,                 // semente do RNG da cidade/árvores (padrão projeto.simulacao.semente_padrao)
//     x_heliponto_destino_m,   // padrão projeto.missao_referencia.distancia_cruzeiro_m (30 km)
//     sombras: true,
//   }
// A câmera é do agente 9: esta cena não chama renderer.render(); main.js faz render(scene, camera).

import { criarCarro } from './carro.js';
import { criarRNG } from '../util/aleatorio.js';

export function criarCena(THREE, container, opcoes = {}) {
  const projeto = opcoes.projeto || null;
  const rng = criarRNG(opcoes.semente ?? projeto?.simulacao?.semente_padrao ?? 12345);
  const aleat = (a, b) => a + (b - a) * rng.uniforme();
  const xDestino = opcoes.x_heliponto_destino_m ?? projeto?.missao_referencia?.distancia_cruzeiro_m ?? 30000; // m
  const rampas = opcoes.rampas || [];

  // altura do terreno (m): usa o Terreno da física se vier; senão, rampas que sobem e mantêm o patamar
  const altura = opcoes.terreno && typeof opcoes.terreno.altura === 'function'
    ? (x, z) => opcoes.terreno.altura(x, z)
    : (x) => rampas.reduce((h, r) => h + r.inclinacao * Math.min(Math.max(x - r.x0, 0), r.x1 - r.x0), 0);

  // ---------------- renderizador ----------------
  const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const largura = () => container.clientWidth || window.innerWidth;
  const alturaTela = () => container.clientHeight || window.innerHeight;
  renderer.setSize(largura(), alturaTela());
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = opcoes.sombras !== false;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);
  const redimensionar = () => renderer.setSize(largura(), alturaTela());
  window.addEventListener('resize', redimensionar);

  const scene = new THREE.Scene();
  const corHorizonte = new THREE.Color(0xc9dcec);
  scene.fog = new THREE.Fog(corHorizonte, 1500, 32000); // m: névoa linear (esconde o fim do chão)
  scene.background = corHorizonte.clone();

  // ---------------- sol e luzes ----------------
  const dirSol = new THREE.Vector3(-0.45, 0.75, 0.48).normalize(); // direção PARA o sol
  const luzSol = new THREE.DirectionalLight(0xfff1dc, 3.0);
  luzSol.castShadow = true;
  luzSol.shadow.mapSize.set(2048, 2048);
  const ladoSombra = 22; // m: meia largura da câmera de sombra (segue o carro)
  Object.assign(luzSol.shadow.camera, { left: -ladoSombra, right: ladoSombra, top: ladoSombra, bottom: -ladoSombra, near: 1, far: 400 });
  luzSol.shadow.bias = -0.0004;
  luzSol.shadow.normalBias = 0.03;
  scene.add(luzSol, luzSol.target);
  const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x5b6b3a, 1.1);
  scene.add(hemi);

  // ---------------- céu (gradiente feito à mão; ignora a translação da câmera) ----------------
  const ceu = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 16),
    new THREE.ShaderMaterial({
      uniforms: {
        corZenite: { value: new THREE.Color(0x2f6fb5) },
        corHorizonte: { value: corHorizonte },
        corChao: { value: new THREE.Color(0xb6c4c9) },
        dirSol: { value: dirSol },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          // só a rotação da câmera: o céu fica "no infinito"
          vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 corZenite, corHorizonte, corChao, dirSol;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 c = h > 0.0 ? mix(corHorizonte, corZenite, pow(clamp(h, 0.0, 1.0), 0.55))
                           : mix(corHorizonte, corChao, clamp(-h * 6.0, 0.0, 1.0));
          float s = max(dot(d, normalize(dirSol)), 0.0);
          c += vec3(1.0, 0.92, 0.75) * (pow(s, 900.0) * 3.0 + pow(s, 12.0) * 0.18);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
    }),
  );
  ceu.frustumCulled = false;
  ceu.renderOrder = -1000;
  scene.add(ceu);
  scene.background = null;

  // ---------------- texturas procedurais (canvas) ----------------
  const texCanvas = (w, h, desenhar, repetir = true) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    desenhar(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    if (repetir) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  };
  const ruido = (g, w, h, n, cores, tamMax) => {
    for (let i = 0; i < n; i++) {
      g.fillStyle = cores[Math.floor(rng.uniforme() * cores.length)];
      const s = 1 + rng.uniforme() * tamMax;
      g.fillRect(rng.uniforme() * w, rng.uniforme() * h, s, s);
    }
  };
  const texGrama = texCanvas(512, 512, (g, w, h) => {
    g.fillStyle = '#5f7f3a'; g.fillRect(0, 0, w, h);
    // manchas grandes (variação de cor) e grão fino
    for (let i = 0; i < 60; i++) {
      const x = rng.uniforme() * w, y = rng.uniforme() * h, r = 20 + rng.uniforme() * 70;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      const cor = rng.uniforme() < 0.5 ? '110,140,70' : '80,105,48';
      gr.addColorStop(0, `rgba(${cor},0.45)`); gr.addColorStop(1, `rgba(${cor},0)`);
      g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    ruido(g, w, h, 9000, ['#557535', '#6b8c44', '#4c6a2e', '#74934c'], 2);
  });
  texGrama.repeat.set(1, 1);
  const texAsfalto = texCanvas(256, 512, (g, w, h) => {
    // u ao longo da estrada (x), v transversal; 1 repetição = 16 m de estrada × largura
    g.fillStyle = '#3c3f43'; g.fillRect(0, 0, w, h);
    ruido(g, w, h, 6000, ['#34373b', '#46494d', '#2f3135'], 2);
    g.fillStyle = '#e8e8e8';
    g.fillRect(0, h * 0.04, w, h * 0.025); // borda
    g.fillRect(0, h * 0.935, w, h * 0.025); // borda
    g.fillStyle = '#f2c230';
    g.fillRect(0, h * 0.49, w * 0.55, h * 0.022); // faixa central tracejada
  });
  const texConcreto = texCanvas(256, 256, (g, w, h) => {
    g.fillStyle = '#9a9890'; g.fillRect(0, 0, w, h);
    ruido(g, w, h, 4000, ['#8f8d86', '#a6a49c', '#87857e'], 2);
    g.strokeStyle = 'rgba(60,60,60,0.35)'; g.lineWidth = 2; g.strokeRect(0, 0, w, h);
  });
  const texFachada = texCanvas(128, 256, (g, w, h) => {
    g.fillStyle = '#d9d6cf'; g.fillRect(0, 0, w, h);
    for (let y = 8; y < h; y += 16) for (let x = 6; x < w; x += 16) {
      g.fillStyle = rng.uniforme() < 0.25 ? '#8aa3b8' : '#4d5d6c';
      g.fillRect(x, y, 9, 10);
    }
  });

  // ---------------- chão ----------------
  const tamChao = 90000; // m (cobre de −30 km a +60 km)
  const chao = new THREE.Mesh(
    new THREE.PlaneGeometry(tamChao, tamChao),
    new THREE.MeshStandardMaterial({ map: texGrama, roughness: 0.95, metalness: 0 }),
  );
  chao.rotation.x = -Math.PI / 2;
  chao.position.set(xDestino / 2, 0, 0);
  texGrama.repeat.set(tamChao / 30, tamChao / 30); // 1 ladrilho de textura = 30 m
  chao.receiveShadow = true;
  scene.add(chao);

  // ---------------- estrada (faixa ao longo de +X seguindo o terreno) ----------------
  const larguraEstrada = 9; // m (2 faixas)
  const xIni = -4000, xFim = xDestino + 6000; // m
  const quebras = new Set([xIni, xFim]);
  for (const r of rampas) { quebras.add(r.x0); quebras.add(r.x1); }
  if (opcoes.terreno) for (let x = xIni; x <= xFim; x += 50) quebras.add(x); // amostra um terreno genérico
  const xs = [...quebras].filter((x) => x >= xIni && x <= xFim).sort((a, b) => a - b);
  // amostra mais fina dentro das rampas (para a curva da transição)
  const xsFinos = [];
  xs.forEach((x, i) => {
    xsFinos.push(x);
    const prox = xs[i + 1];
    if (prox !== undefined && rampas.some((r) => x >= r.x0 && prox <= r.x1)) for (let k = 1; k < 8; k++) xsFinos.push(x + ((prox - x) * k) / 8);
  });
  const yEstrada = 0.03; // m acima do terreno (evita brigar com o chão)
  {
    const pos = [], uv = [], idx = [];
    xsFinos.forEach((x, i) => {
      const h = altura(x, 0) + yEstrada;
      pos.push(x, h, -larguraEstrada / 2, x, h, larguraEstrada / 2);
      uv.push(x / 16, 1, x / 16, 0);
      if (i > 0) { const a = 2 * (i - 1); idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const estrada = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: texAsfalto, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    estrada.receiveShadow = true;
    scene.add(estrada);
    // acostamento de cascalho
    const g2 = g.clone();
    const p2 = g2.attributes.position;
    for (let i = 0; i < p2.count; i++) p2.setY(i, p2.getY(i) - 0.012), p2.setZ(i, p2.getZ(i) * 1.45);
    const acost = new THREE.Mesh(g2, new THREE.MeshStandardMaterial({ color: 0x8b8473, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    acost.receiveShadow = true;
    scene.add(acost);
  }

  // aterro sob a estrada onde o terreno da estrada está acima de y = 0 (rampas e patamares)
  {
    const pos = [], idx = [];
    const meia = larguraEstrada * 0.75; // m
    let n = 0;
    for (const lado of [-1, 1]) {
      xsFinos.forEach((x, i) => {
        const h = Math.max(0, altura(x, 0));
        pos.push(x, h, lado * meia, x, 0, lado * (meia + h * 1.2));
        if (i > 0) { const a = n + 2 * (i - 1); idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      });
      n += 2 * xsFinos.length;
    }
    if (pos.some((v, i) => i % 3 === 1 && v > 0.01)) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const aterro = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x7d7465, roughness: 1, side: THREE.DoubleSide }));
      aterro.receiveShadow = true;
      scene.add(aterro);
    }
    // placas de aviso no início de cada rampa
    for (const r of rampas) {
      const placa = new THREE.Group();
      const poste = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2), new THREE.MeshStandardMaterial({ color: 0x888888 }));
      poste.position.y = 1.1;
      const texPlaca = texCanvas(128, 128, (g) => {
        g.fillStyle = '#f2c230'; g.beginPath(); g.moveTo(64, 4); g.lineTo(124, 64); g.lineTo(64, 124); g.lineTo(4, 64); g.closePath(); g.fill();
        g.fillStyle = '#111'; g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.fillText(`${Math.round(r.inclinacao * 100)}%`, 64, 76);
      }, false);
      const quadro = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshStandardMaterial({ map: texPlaca, transparent: true, side: THREE.DoubleSide }));
      quadro.position.y = 2.2;
      quadro.rotation.y = -Math.PI / 2; // de frente para quem vem de −X
      placa.add(poste, quadro);
      placa.position.set(r.x0 - 60, altura(r.x0 - 60, 0), -larguraEstrada * 0.9);
      placa.traverse((o) => { o.castShadow = true; });
      scene.add(placa);
    }
  }

  // ---------------- helipontos ----------------
  const criarHeliponto = (x) => {
    const g = new THREE.Group();
    const h0 = altura(x, 0);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(15, 15.5, 0.2, 64), new THREE.MeshStandardMaterial({ map: texConcreto, roughness: 0.9 }));
    texConcreto.repeat.set(4, 4);
    base.position.y = 0.1 - 0.06;
    base.receiveShadow = true;
    const anel = new THREE.Mesh(new THREE.RingGeometry(11.2, 12.2, 64), new THREE.MeshStandardMaterial({ color: 0xf2c230, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    anel.rotation.x = -Math.PI / 2;
    anel.position.y = 0.06;
    anel.receiveShadow = true;
    const matH = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const barra = (w, d, px, pz) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), matH);
      m.rotation.x = -Math.PI / 2;
      m.position.set(px, 0.065, pz);
      m.receiveShadow = true;
      g.add(m);
    };
    // letra H legível para quem chega por +X (hastes ao longo de X)
    barra(8, 1.3, 0, -2.6);
    barra(8, 1.3, 0, 2.6);
    barra(1.3, 3.9, 0, 0);
    // luzes de borda
    const matLuz = new THREE.MeshStandardMaterial({ color: 0x55ff77, emissive: 0x22ff55, emissiveIntensity: 2 });
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), matLuz);
      l.position.set(14.2 * Math.cos(a), 0.2, 14.2 * Math.sin(a));
      g.add(l);
    }
    // biruta
    const mastro = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 5), new THREE.MeshStandardMaterial({ color: 0xdddddd }));
    mastro.position.set(18, 2.5, -14);
    const biruta = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.8, 12, 1, true), new THREE.MeshStandardMaterial({ color: 0xff6a00, side: THREE.DoubleSide }));
    biruta.rotation.z = Math.PI / 2;
    biruta.position.set(18.9, 4.8, -14);
    mastro.castShadow = biruta.castShadow = true;
    g.add(base, anel, mastro, biruta);
    g.position.set(x, h0 + 0.02, 0);
    scene.add(g);
    return g;
  };
  const helipontos = [criarHeliponto(0), criarHeliponto(xDestino)];

  // ---------------- cidade (prédios em InstancedMesh) ----------------
  const geoPredio = new THREE.BoxGeometry(1, 1, 1);
  geoPredio.translate(0, 0.5, 0);
  const matPredio = new THREE.MeshStandardMaterial({ map: texFachada, roughness: 0.8, metalness: 0.05 });
  const prediosLista = [];
  const bairro = (xc, raioX, raioZ, n, hMax) => {
    for (let i = 0; i < n; i++) {
      const lado = rng.uniforme() < 0.5 ? -1 : 1;
      // quarteirões alinhados em grade de 40 m, a partir de 35 m da estrada
      const x = xc + Math.round(aleat(-raioX, raioX) / 40) * 40 + aleat(-4, 4);
      const z = lado * (35 + Math.round(aleat(0, raioZ) / 40) * 40 + aleat(-4, 4));
      if (Math.hypot(x - xc, z) < 45) continue; // deixa o heliponto livre
      const dist = Math.hypot(x - xc, z) / Math.max(raioX, raioZ);
      const h = Math.max(6, hMax * Math.pow(rng.uniforme(), 2.2) * (1.15 - dist)); // m: mais altos no centro
      prediosLista.push({ x, z, w: aleat(12, 26), d: aleat(12, 26), h, y0: altura(x, z), tom: aleat(0.55, 1.0) });
    }
  };
  bairro(400, 1100, 600, 520, 70);
  bairro(xDestino + 300, 800, 450, 300, 55);
  // vilarejos esparsos ao longo do trajeto
  for (let x = 4000; x < xDestino - 2000; x += 5200) bairro(x, 250, 150, 25, 14);
  const predios = new THREE.InstancedMesh(geoPredio, matPredio, prediosLista.length);
  {
    const m = new THREE.Matrix4(), cor = new THREE.Color();
    prediosLista.forEach((p, i) => {
      m.makeScale(p.w, p.h, p.d).setPosition(p.x, p.y0, p.z);
      predios.setMatrixAt(i, m);
      cor.setHSL(0.08 + 0.05 * rng.uniforme(), 0.12, 0.45 + 0.35 * p.tom);
      predios.setColorAt(i, cor);
    });
    predios.castShadow = true;
    predios.receiveShadow = true;
    scene.add(predios);
  }

  // ---------------- árvores ----------------
  const nArv = 2600;
  const geoCopa = new THREE.IcosahedronGeometry(1, 1);
  geoCopa.translate(0, 2.4, 0);
  const geoTronco = new THREE.CylinderGeometry(0.15, 0.22, 2.2, 6);
  geoTronco.translate(0, 1.1, 0);
  const copas = new THREE.InstancedMesh(geoCopa, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), nArv);
  const troncos = new THREE.InstancedMesh(geoTronco, new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 1 }), nArv);
  {
    const m = new THREE.Matrix4(), cor = new THREE.Color();
    let i = 0;
    while (i < nArv) {
      // metade perto da origem, metade ao longo da estrada até o destino
      const perto = i < nArv * 0.45;
      const x = perto ? aleat(-1500, 2500) : aleat(-2000, xDestino + 2000);
      const z = (rng.uniforme() < 0.5 ? -1 : 1) * (perto ? aleat(14, 900) : aleat(14, 400));
      if (Math.abs(z) < 12 || Math.hypot(x, z) < 30 || Math.hypot(x - xDestino, z) < 30) continue;
      if (prediosLista.length && Math.abs(z) > 30 && Math.abs(z) < 640 && x > -800 && x < 1600 && rng.uniforme() < 0.7) continue; // menos árvores no meio da cidade
      const s = aleat(0.8, 1.8);
      const y0 = altura(x, z);
      m.makeScale(s * aleat(1.4, 2.0), s * aleat(1.1, 1.6), s * aleat(1.4, 2.0)).setPosition(x, y0, z);
      copas.setMatrixAt(i, m);
      cor.setHSL(0.24 + 0.08 * rng.uniforme(), 0.45, 0.22 + 0.1 * rng.uniforme());
      copas.setColorAt(i, cor);
      m.makeScale(s, s, s).setPosition(x, y0, z);
      troncos.setMatrixAt(i, m);
      i++;
    }
    copas.castShadow = troncos.castShadow = true;
    copas.receiveShadow = true;
    scene.add(copas, troncos);
  }

  // ---------------- montanhas distantes (só silhueta na névoa) ----------------
  {
    const geo = new THREE.ConeGeometry(1, 1, 7, 1);
    geo.translate(0, 0.5, 0);
    const mont = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x6f7f72, roughness: 1, flatShading: true }), 40);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 40; i++) {
      const lado = i % 2 ? 1 : -1;
      const x = aleat(-15000, xDestino + 15000), z = lado * aleat(9000, 20000);
      const r = aleat(1500, 4000), h = aleat(400, 1300);
      m.makeScale(r, h, r * aleat(0.7, 1.3)).setPosition(x, 0, z);
      mont.setMatrixAt(i, m);
    }
    scene.add(mont);
  }

  // ---------------- carro ----------------
  const carro = projeto ? criarCarro(THREE, projeto, opcoes.cg_O_m) : null;
  if (carro) scene.add(carro.grupo);

  // ---------------- atualização por quadro ----------------
  const alvo = new THREE.Vector3();
  function atualizar(tele, estadoVisual, dt) {
    const ev = estadoVisual || {};
    if (carro) {
      // pose vem do estadoVisual; se faltar, da telemetria
      const evPose = ev.pos_m ? ev : { ...ev, pos_m: tele?.pos_m, q: ev.q || tele?.q };
      carro.atualizar(evPose, dt);
    }
    const p = ev.pos_m || tele?.pos_m;
    if (p) alvo.set(p[0], p[1], p[2]);
    // sombra: câmera ortográfica do sol centrada no carro, com passo de texel fixo (evita tremido)
    const texel = (2 * ladoSombra) / luzSol.shadow.mapSize.x;
    alvo.x = Math.round(alvo.x / texel) * texel;
    alvo.z = Math.round(alvo.z / texel) * texel;
    luzSol.target.position.copy(alvo);
    luzSol.position.copy(alvo).addScaledVector(dirSol, 150);
    luzSol.target.updateMatrixWorld();
  }

  return { renderer, scene, atualizar, luzSol, carro, redimensionar, alturaTerreno: altura, helipontos };
}
