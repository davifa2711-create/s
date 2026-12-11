// Modelo 3D do carro voador (agente 8) — desenho ORIGINAL feito só com formas simples
// (perfis extrudados, caixas arredondadas, cilindros, esferas). Nenhuma peça copia veículo real.
//
// Convenções (CONTRATO.md §3 e §4.10):
//   - Eixos do corpo = eixos do Three.js: x frente (nariz), y cima, z direita. Unidade: m.
//   - Posições de projeto.json são relativas a O (centro da caixa do carro em modo estrada).
//   - O grupo retornado tem origem no CG: cada peça fica em (pos_O − cg_O_m).
//   - Pose: grupo.position = pos_m (CG, mundo); grupo.quaternion = q = [w,x,y,z] (corpo → mundo).
//
// estadoVisual = {
//   pos_m: [3], q: [4],
//   rotores: [{ delta_rad, abertura_braco (0..1), Omega_rad_s, falho }] × 4,
//   abertura_asa (0..1), flap_rad, aileron_rad, profundor_rad, leme_rad,
//   rodas: [{ angulo_rad, esterco_rad, compressao_m }] × 4,
//   dt_s (opcional: passo de tempo de tela para acumular o giro dos rotores)
// }
// compressao_m = compressão da mola da suspensão (m, > 0 = roda sobe em relação à carroceria).
// A roda é desenhada na posição de projeto quando compressao_m = compressão estática
// (m·g / (4·k), calculada de projeto.json); pode-se informar outra referência em rodas[i].compressao_ref_m.

// ---------------------------------------------------------------------------------------------
// Utilidades de geometria
// ---------------------------------------------------------------------------------------------

/** CG em relação a O (m) pela média ponderada dos itens de massa — usado se cg_O_m não vier. */
function cgDosItens(projeto) {
  let m = 0;
  const s = [0, 0, 0];
  for (const it of projeto.massa.itens) {
    m += it.massa_kg; // kg
    for (let k = 0; k < 3; k++) s[k] += it.massa_kg * it.pos_m[k]; // kg·m
  }
  return s.map((v) => v / m); // m
}

const suave = (a, b, x) => {
  // smoothstep: 0 em x ≤ a, 1 em x ≥ b
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Retângulo de cantos arredondados (para extrusão). */
function formaRetArredondado(THREE, w, h, r) {
  const s = new THREE.Shape();
  const x0 = -w / 2, y0 = -h / 2;
  s.moveTo(x0 + r, y0);
  s.lineTo(x0 + w - r, y0);
  s.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + r);
  s.lineTo(x0 + w, y0 + h - r);
  s.quadraticCurveTo(x0 + w, y0 + h, x0 + w - r, y0 + h);
  s.lineTo(x0 + r, y0 + h);
  s.quadraticCurveTo(x0, y0 + h, x0, y0 + h - r);
  s.lineTo(x0, y0 + r);
  s.quadraticCurveTo(x0, y0, x0 + r, y0);
  return s;
}

/** Caixa arredondada w (x) × h (y) × d (z), centrada na origem. */
function caixaArredondada(THREE, w, h, d, r = 0.04) {
  r = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3);
  const g = new THREE.ExtrudeGeometry(formaRetArredondado(THREE, w - 2 * r, h - 2 * r, r * 0.5), {
    depth: d - 2 * r,
    bevelEnabled: true,
    bevelThickness: r,
    bevelSize: r,
    bevelSegments: 3,
    curveSegments: 4,
  });
  g.translate(0, 0, -(d - 2 * r) / 2);
  g.computeVertexNormals();
  return g;
}

/** Extrusão de um perfil lateral (x, y) com largura total `largura` em z, centrada em z = 0. */
function extrudarPerfil(THREE, pontos, largura, bisel) {
  const s = new THREE.Shape(pontos.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, {
    depth: largura - 2 * bisel,
    bevelEnabled: true,
    bevelThickness: bisel,
    bevelSize: bisel * 0.7,
    bevelSegments: 4,
    curveSegments: 16,
  });
  g.translate(0, 0, -(largura - 2 * bisel) / 2);
  g.computeVertexNormals();
  return g;
}

/**
 * Perfil aerodinâmico (tipo NACA 4 dígitos, espessura relativa `tc`, arqueamento `m`) com corda c,
 * bordo de ataque em x = +c/2 e de fuga em x = −c/2 (o eixo x do corpo aponta para a frente).
 * Retorna a função de superfície para s ∈ [0,1] (fração da corda a partir do bordo de ataque).
 */
function perfilNACA(c, tc, m = 0.02, p = 0.4) {
  const yt = (s) => 5 * tc * c * (0.2969 * Math.sqrt(s) - 0.126 * s - 0.3516 * s * s + 0.2843 * s ** 3 - 0.1036 * s ** 4);
  const yc = (s) => (s < p ? (m * c / (p * p)) * (2 * p * s - s * s) : (m * c / ((1 - p) ** 2)) * (1 - 2 * p + 2 * p * s - s * s));
  const x = (s) => c / 2 - s * c;
  return { sup: (s) => [x(s), yc(s) + yt(s)], inf: (s) => [x(s), yc(s) - yt(s)], yc, x };
}

/** Pontos do perfil entre as frações s0 e s1 da corda (contorno fechado), deslocados por (dx, dy). */
function contornoPerfil(perfil, s0, s1, n = 14, dx = 0, dy = 0) {
  const pts = [];
  // superfície superior do s1 até s0 (de trás para frente), depois inferior de s0 a s1
  for (let i = 0; i <= n; i++) {
    const s = s1 - (s1 - s0) * (i / n);
    const ss = s0 === 0 ? s0 + (s1 - s0) * (1 - Math.cos((Math.PI / 2) * (1 - i / n))) : s; // adensa no bordo de ataque
    const [x, y] = perfil.sup(s0 === 0 ? ss : s);
    pts.push([x + dx, y + dy]);
  }
  for (let i = 1; i < n; i++) {
    const s = s0 + (s1 - s0) * (i / n);
    const ss = s0 === 0 ? s0 + (s1 - s0) * (1 - Math.cos((Math.PI / 2) * (i / n))) : s;
    const [x, y] = perfil.inf(s0 === 0 ? ss : s);
    pts.push([x + dx, y + dy]);
  }
  if (s1 >= 0.999) {
    // bordo de fuga com espessura mínima
    const [x, y] = perfil.inf(s1);
    pts.push([x + dx, y + dy - 0.004]);
  } else {
    const [x, y] = perfil.inf(s1);
    pts.push([x + dx, y + dy]);
  }
  return pts;
}

/** Extrusão de um contorno 2D (x, y) ao longo de z, de z0 a z1 (sem bisel). */
function extrudarZ(THREE, pts, z0, z1) {
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: z1 - z0, bevelEnabled: false, curveSegments: 8 });
  g.translate(0, 0, z0);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------------------------
// Construção do carro
// ---------------------------------------------------------------------------------------------

export function criarCarro(THREE, projeto, cg_O_m) {
  const cg = cg_O_m ? cg_O_m.slice() : cgDosItens(projeto);
  const grupo = new THREE.Group();
  grupo.name = 'carro_voador';
  // Todas as peças ficam dentro de `raiz`, deslocada de −cg: assim podemos usar coordenadas de O.
  const raiz = new THREE.Group();
  raiz.position.set(-cg[0], -cg[1], -cg[2]);
  grupo.add(raiz);

  // ---------------- materiais ----------------
  const M = {
    pintura: new THREE.MeshPhysicalMaterial({ color: 0xe9ecef, roughness: 0.32, metalness: 0.15, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
    destaque: new THREE.MeshPhysicalMaterial({ color: 0x0f8b8d, roughness: 0.35, metalness: 0.3, clearcoat: 0.6 }),
    escuro: new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.7, metalness: 0.2 }),
    grafite: new THREE.MeshStandardMaterial({ color: 0x3b4148, roughness: 0.45, metalness: 0.5 }),
    vidro: new THREE.MeshPhysicalMaterial({ color: 0x1c2e3e, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false }),
    pneu: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 }),
    aro: new THREE.MeshStandardMaterial({ color: 0xb8bec4, roughness: 0.25, metalness: 0.9 }),
    farol: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe8f4ff, emissiveIntensity: 1.6 }),
    lanterna: new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 1.4 }),
    pa: new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.4, metalness: 0.3, side: THREE.DoubleSide }),
    ponta: new THREE.MeshStandardMaterial({ color: 0xf2a900, roughness: 0.4 }),
    banco: new THREE.MeshStandardMaterial({ color: 0x3a2f28, roughness: 0.8 }),
    asa: new THREE.MeshPhysicalMaterial({ color: 0xf4f6f8, roughness: 0.35, metalness: 0.1, clearcoat: 0.5 }),
    comando: new THREE.MeshStandardMaterial({ color: 0x0f8b8d, roughness: 0.4, metalness: 0.2 }),
  };
  const materiais = Object.values(M);

  const malha = (geo, mat, pai = raiz, sombra = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = sombra;
    m.receiveShadow = true;
    pai.add(m);
    return m;
  };

  // ---------------- carroceria (perfil lateral extrudado, com caixas de roda) ----------------
  const rodasPos = projeto.estrada.rodas_posicoes_m; // m, relativo a O
  const R_roda = projeto.geometria.diametro_roda_m / 2; // m
  const xEixoD = rodasPos[0][0], xEixoT = rodasPos[2][0], yEixo = rodasPos[0][1]; // m
  const L = projeto.geometria.comprimento_m, W = projeto.geometria.largura_m; // m
  const xf = L / 2, xt = -L / 2; // m: extremos dianteiro e traseiro
  const yFundo = -0.72; // m: fundo da carroceria (folga de ~0,28 m com o chão em y = −1)
  const Rarco = R_roda + 0.09; // m: raio da caixa de roda
  const perfilCarroceria = [];
  const arco = (cx) => {
    // arco da caixa de roda percorrido da esquerda para a direita (x crescente) passando por cima
    const dy = yFundo - yEixo;
    const a0 = Math.PI - Math.asin(dy / Rarco); // ângulo do ponto traseiro
    const a1 = Math.asin(dy / Rarco); // ângulo do ponto dianteiro
    const n = 18;
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * (i / n); // decresce de ~π a ~0 passando por π/2 (topo)
      perfilCarroceria.push([cx + Rarco * Math.cos(a), yEixo + Rarco * Math.sin(a)]);
    }
  };
  // contorno anti-horário: topo de frente para trás, fundo de trás para frente
  perfilCarroceria.push(
    [xf - 0.12, yFundo], [xf - 0.02, -0.55], [xf, -0.32], [xf - 0.05, -0.12], [xf - 0.22, 0.04],
    [xf - 0.6, 0.16], [xf - 1.0, 0.24], [0.98, 0.29], // capô até a base do para-brisa
    [0.0, 0.33], [-1.2, 0.36], [xt + 0.45, 0.36], [xt + 0.12, 0.3], [xt, 0.12], [xt - 0.01, -0.25], [xt + 0.08, -0.55], [xt + 0.2, yFundo],
  );
  arco(xEixoT);
  arco(xEixoD);
  const geoCarroceria = extrudarPerfil(THREE, perfilCarroceria, W, 0.12);
  malha(geoCarroceria, M.pintura);

  // saia inferior escura (dá leitura de para-choque e soleira)
  const saia = malha(caixaArredondada(THREE, L - 0.5, 0.12, W - 0.06, 0.05), M.escuro);
  saia.position.set(0, yFundo + 0.04, 0);
  // faixa de destaque ao longo da lateral (linha de cintura)
  for (const lado of [-1, 1]) {
    const f = malha(caixaArredondada(THREE, 3.2, 0.05, 0.02, 0.01), M.destaque, raiz, false);
    f.position.set(-0.3, 0.16, lado * (W / 2 + 0.002));
  }

  // estufa de vidro (cabine 2 lugares) — perfil curto para não interferir com os braços dobrados
  const perfilEstufa = [[1.0, 0.27], [0.55, 0.52], [0.15, 0.62], [-0.45, 0.63], [-0.75, 0.5], [-1.0, 0.33], [-0.95, 0.27]];
  malha(extrudarPerfil(THREE, perfilEstufa, 1.5, 0.08), M.vidro, raiz, false);
  // teto opaco (faixa sobre o vidro) e colunas
  const teto = malha(caixaArredondada(THREE, 0.62, 0.05, 1.42, 0.02), M.destaque);
  teto.position.set(-0.15, 0.645, 0);
  for (const lado of [-1, 1]) {
    const colB = malha(new THREE.BoxGeometry(0.1, 0.36, 0.04), M.escuro);
    colB.position.set(-0.42, 0.46, lado * 0.73);
    colB.rotation.z = -0.15;
  }
  // pilone carenado que sustenta a asa acima do teto (asa alta tipo parassol)
  const yTeto = 0.64; // m
  const pilone = malha(caixaArredondada(THREE, 1.05, projeto.asa.y_m - yTeto, 0.32, 0.1), M.grafite);
  pilone.position.set(projeto.asa.x_bordo_ataque_m - projeto.asa.corda_media_m / 2, (projeto.asa.y_m + yTeto) / 2, 0);

  // interior visível pelo vidro: bancos e painel
  for (const zb of [-0.38, 0.38]) {
    const assento = malha(caixaArredondada(THREE, 0.5, 0.12, 0.45, 0.04), M.banco);
    assento.position.set(0.25, -0.2, zb);
    const encosto = malha(caixaArredondada(THREE, 0.12, 0.65, 0.45, 0.04), M.banco);
    encosto.position.set(-0.05, 0.15, zb);
    encosto.rotation.z = 0.25;
  }
  const painel = malha(caixaArredondada(THREE, 0.3, 0.12, 1.35, 0.04), M.escuro);
  painel.position.set(0.8, 0.22, 0);

  // faróis e lanternas
  for (const lado of [-1, 1]) {
    const f = malha(caixaArredondada(THREE, 0.08, 0.06, 0.42, 0.025), M.farol, raiz, false);
    f.position.set(xf - 0.08, 0.0, lado * 0.62);
    f.rotation.y = lado * 0.25;
  }
  const lant = malha(caixaArredondada(THREE, 0.05, 0.06, 1.6, 0.02), M.lanterna, raiz, false);
  lant.position.set(xt - 0.01, 0.17, 0);

  // ---------------- rodas ----------------
  const k_susp = projeto.estrada.suspensao.k_N_m; // N/m
  const compRefPadrao = (projeto.massa.mtow_kg * projeto.constantes.g) / (4 * k_susp); // m: compressão estática
  const geoPneu = new THREE.CylinderGeometry(R_roda, R_roda, 0.24, 32, 1);
  geoPneu.rotateX(Math.PI / 2); // eixo da roda ao longo de z
  const geoFlanco = new THREE.TorusGeometry(R_roda - 0.04, 0.045, 10, 32);
  const geoAro = new THREE.CylinderGeometry(R_roda * 0.68, R_roda * 0.68, 0.245, 24);
  geoAro.rotateX(Math.PI / 2);
  const geoRaio = new THREE.BoxGeometry(0.05, R_roda * 1.3, 0.04);
  const geoCubo = new THREE.CylinderGeometry(0.05, 0.05, 0.26, 12);
  geoCubo.rotateX(Math.PI / 2);
  const rodas = rodasPos.map((p, i) => {
    const base = new THREE.Group(); // segue a suspensão
    base.position.set(p[0], p[1], p[2]);
    raiz.add(base);
    const esterco = new THREE.Group();
    base.add(esterco);
    const giro = new THREE.Group();
    esterco.add(giro);
    malha(geoPneu, M.pneu, giro);
    for (const s of [-1, 1]) {
      const fl = malha(geoFlanco, M.pneu, giro);
      fl.position.z = s * 0.1;
    }
    malha(geoAro, M.grafite, giro);
    const lado = Math.sign(p[2]); // −1 esquerda, +1 direita
    for (let k = 0; k < 5; k++) {
      const r = malha(geoRaio, M.aro, giro);
      r.position.z = lado * 0.105;
      r.rotation.z = (k * 2 * Math.PI) / 5;
    }
    const cubo = malha(geoCubo, M.aro, giro);
    cubo.position.z = lado * 0.01;
    return { base, esterco, giro, y0: p[1], dianteira: i < 2 };
  });

  // ---------------- braços articulados + motores + rotores ----------------
  const R_rotor = projeto.rotores.diametro_m / 2; // m
  const nPas = projeto.rotores.numero_pas;
  const sentido = projeto.rotores.sentido;
  const geoSeg = new THREE.CylinderGeometry(0.055, 0.055, 1, 12); // segmento unitário ao longo de y
  const geoJunta = new THREE.SphereGeometry(0.085, 16, 12);
  const geoNacele = new THREE.CylinderGeometry(0.12, 0.15, 0.34, 20);
  const geoCone = new THREE.SphereGeometry(0.1, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  const geoPa = (() => {
    // pá afilada: corda 0,13 m na raiz → 0,07 m na ponta, de r = 0,08 m até R_rotor
    const r0 = 0.08, r1 = R_rotor;
    const s = new THREE.Shape();
    s.moveTo(r0, -0.065); s.lineTo(r1 - 0.03, -0.035); s.quadraticCurveTo(r1, 0, r1 - 0.03, 0.035); s.lineTo(r0, 0.065); s.lineTo(r0, -0.065);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.018, bevelEnabled: false });
    g.translate(0, 0, -0.009);
    g.rotateX(-Math.PI / 2); // plano da pá = plano xz (disco do rotor)
    return g;
  })();
  const geoPontaPa = new THREE.BoxGeometry(0.12, 0.02, 0.075);
  // disco de borrão (textura radial em canvas)
  const texDisco = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(128, 128, 8, 128, 128, 127);
    grad.addColorStop(0, 'rgba(40,45,50,0.0)');
    grad.addColorStop(0.12, 'rgba(40,45,50,0.55)');
    grad.addColorStop(0.85, 'rgba(40,45,50,0.35)');
    grad.addColorStop(0.93, 'rgba(242,169,0,0.55)');
    grad.addColorStop(0.985, 'rgba(242,169,0,0.25)');
    grad.addColorStop(1, 'rgba(242,169,0,0.0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const geoDisco = new THREE.CircleGeometry(R_rotor, 48);
  geoDisco.rotateX(-Math.PI / 2);

  const bracos = projeto.rotores.posicoes_m.map((pAberto, i) => {
    const pDobrado = projeto.rotores.posicoes_dobrado_m[i];
    const sx = Math.sign(pAberto[0]), sz = Math.sign(pAberto[2]);
    // articulação no corpo (ombro), na linha de cintura junto à cabine
    const ombro = new THREE.Vector3(sx * 0.95, 0.36, sz * 0.9);
    const Lseg = 0.56; // m: comprimento de cada segmento (2 segmentos, cotovelo no meio)
    const base = malha(caixaArredondada(THREE, 0.3, 0.1, 0.12, 0.04), M.grafite);
    base.position.copy(ombro).add(new THREE.Vector3(0, -0.02, sz * 0.02));
    const juntaOmbro = malha(geoJunta, M.grafite);
    juntaOmbro.position.copy(ombro);
    const seg1 = malha(geoSeg, M.pintura);
    const seg2 = malha(geoSeg, M.pintura);
    const cotovelo = malha(geoJunta, M.destaque);

    // nacele: posição interpolada; dentro, o grupo de inclinação (δ) e o rotor
    const nacele = new THREE.Group();
    raiz.add(nacele);
    const incl = new THREE.Group();
    nacele.add(incl);
    malha(geoNacele, M.grafite, incl);
    const anel = malha(new THREE.TorusGeometry(0.135, 0.02, 8, 24), M.destaque, incl);
    anel.rotation.x = Math.PI / 2;
    anel.position.y = -0.05;
    const matCubo = new THREE.MeshStandardMaterial({ color: 0xdfe3e6, roughness: 0.3, metalness: 0.6, emissive: 0x000000 });
    materiais.push(matCubo);
    const rotor = new THREE.Group();
    rotor.position.y = 0.2;
    incl.add(rotor);
    const cubo = malha(geoCone, matCubo, rotor);
    cubo.position.y = 0.0;
    const pas = [];
    for (let k = 0; k < nPas; k++) {
      const gp = new THREE.Group();
      gp.position.y = 0.02 + k * 0.022; // pequenas alturas diferentes: permitem empilhar dobradas
      rotor.add(gp);
      const pa = malha(geoPa, M.pa, gp);
      pa.rotation.x = 0.12 * -sentido[i]; // passo da pá (só visual)
      const pt = malha(geoPontaPa, M.ponta, gp, false);
      pt.position.x = R_rotor - 0.08;
      pas.push(gp);
    }
    const matDisco = new THREE.MeshBasicMaterial({ map: texDisco, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    materiais.push(matDisco);
    const disco = new THREE.Mesh(geoDisco, matDisco);
    disco.position.y = 0.045;
    disco.renderOrder = 2;
    rotor.add(disco);

    return {
      ombro, Lseg, sx, sz, seg1, seg2, cotovelo, nacele, incl, rotor, pas, disco, matDisco, matCubo,
      pA: new THREE.Vector3(...pAberto), pD: new THREE.Vector3(...pDobrado),
      fase: 0, // rad: ângulo acumulado do rotor
      // ângulo das pás dobradas: apontam para fora do carro ao longo de x (frente: +x, trás: −x)
      angDobrado: sx > 0 ? 0 : Math.PI,
      sentido: sentido[i],
    };
  });

  // ---------------- asa (3 painéis: central gira 90° sobre o teto; externos dobram por cima) ----------------
  const A = projeto.asa;
  const c = A.corda_media_m; // m
  const b = A.envergadura_m; // m
  const tc = 0.13; // espessura relativa do perfil (só visual)
  const perfil = perfilNACA(c, tc);
  const meioPainel = b / 6; // m: painel central tem b/3 de envergadura
  const sDobradica = 1 - A.flap.fracao_corda; // fração da corda onde ficam flap e aileron
  const zFlap = (b / 2) * A.flap.fracao_envergadura_interna; // m: fim do flap (a partir da raiz)
  const zAil0 = (b / 2) * (1 - A.aileron.fracao_envergadura_externa); // m: início do aileron
  const [xh, yh] = (() => { const s = perfil.sup(sDobradica), f = perfil.inf(sDobradica); return [s[0], (s[1] + f[1]) / 2]; })();
  const contFixo = contornoPerfil(perfil, 0, sDobradica, 16);
  const contMovel = contornoPerfil(perfil, sDobradica, 1, 6, -xh, -yh); // relativo à dobradiça

  // pivô da asa: meio da corda, na altura de projeto
  const asaPivo = new THREE.Group();
  asaPivo.position.set(A.x_bordo_ataque_m - c / 2, A.y_m, 0);
  raiz.add(asaPivo);
  const asaInc = new THREE.Group();
  asaInc.rotation.z = A.incidencia_rad; // incidência (bordo de ataque para cima)
  asaPivo.add(asaInc);

  /** Cria um trecho de asa entre z0 e z1 (no referencial do painel) com superfície móvel opcional. */
  const trechoAsa = (pai, z0, z1, movel) => {
    malha(extrudarZ(THREE, contFixo, z0, z1), M.asa, pai);
    if (!movel) {
      malha(extrudarZ(THREE, contMovel.map(([x, y]) => [x + xh, y + yh]), z0, z1), M.asa, pai);
      return null;
    }
    const dob = new THREE.Group();
    dob.position.set(xh, yh, 0);
    pai.add(dob);
    malha(extrudarZ(THREE, contMovel, z0 + 0.01, z1 - 0.01), M.comando, dob);
    return dob;
  };

  // painel central (z ∈ [−b/6, b/6]) — só flap
  const flaps = [];
  const ailerons = []; // { grupo, lado }
  flaps.push(trechoAsa(asaInc, -meioPainel, meioPainel, true));

  // painéis externos: dobradiça no extradorso em z = ±b/6. O esquerdo usa dobradiça mais alta para
  // empilhar por cima do direito quando dobrado.
  const espessura = tc * c; // m
  const paineisExt = [];
  for (const lado of [1, -1]) {
    const hDob = lado > 0 ? espessura * 0.55 : espessura * 1.12; // m acima do plano da corda
    const dob = new THREE.Group();
    dob.position.set(0, hDob, lado * meioPainel);
    asaInc.add(dob);
    const painel = new THREE.Group();
    painel.position.y = -hDob;
    dob.add(painel);
    // trechos ao longo da envergadura do painel (coordenada local: 0 .. 2·b/6, para o lado)
    const zs = [0, zFlap - meioPainel, zAil0 - meioPainel, b / 2 - meioPainel];
    const z = (v) => lado * v;
    const ord = (a, bb) => (a < bb ? [a, bb] : [bb, a]);
    flaps.push(trechoAsa(painel, ...ord(z(zs[0]), z(zs[1])), true));
    trechoAsa(painel, ...ord(z(zs[1]), z(zs[2])), false);
    ailerons.push({ grupo: trechoAsa(painel, ...ord(z(zs[2]), z(zs[3])), true), lado });
    // ponteira da asa (pequena aleta para cima)
    const ponteira = malha(caixaArredondada(THREE, c * 0.7, 0.32, 0.04, 0.015), M.destaque, painel);
    ponteira.position.set(-0.08, 0.14, z(b / 2 - meioPainel + 0.02));
    ponteira.rotation.x = lado * 0.15;
    // calço da dobradiça visível (só no esquerdo, mais alto)
    if (lado < 0) {
      const calco = malha(new THREE.BoxGeometry(c * 0.8, hDob - espessura * 0.5, 0.06), M.grafite, asaInc);
      calco.position.set(0.0, (hDob + espessura * 0.5) / 2, -meioPainel + 0.03);
    }
    paineisExt.push({ dob, lado });
  }

  // ---------------- empenagem: deriva com leme + estabilizador com profundor ----------------
  const EH = projeto.empenagem.horizontal, EV = projeto.empenagem.vertical;
  const cH = EH.area_m2 / EH.envergadura_m; // m: corda do estabilizador
  const cV = EV.area_m2 / EV.altura_m; // m: corda da deriva
  // deriva (parte fixa): sobe do deque traseiro até o topo, enflechada
  const yTopoV = EV.y_m + EV.altura_m / 2, yBaseV = EV.y_m - EV.altura_m / 2; // m
  const xLEv = EV.x_quarto_corda_m + cV / 4; // m: bordo de ataque da deriva na altura média
  const xDobLeme = xLEv - cV * (1 - EV.fracao_corda_leme); // m
  const contDeriva = [[xLEv + 0.55, 0.32], [xLEv + 0.1, yBaseV], [xLEv - 0.12, yTopoV], [xDobLeme, yTopoV], [xDobLeme, yBaseV], [xt + 0.1, 0.32]];
  const deriva = malha(extrudarZ(THREE, contDeriva, -0.045, 0.045), M.pintura);
  deriva.geometry.computeVertexNormals();
  const lemeG = new THREE.Group();
  lemeG.position.set(xDobLeme, 0, 0);
  raiz.add(lemeG);
  const cLeme = cV * EV.fracao_corda_leme;
  malha(extrudarZ(THREE, [[0, yBaseV + 0.03], [0, yTopoV], [-cLeme * 0.85, yTopoV - 0.02], [-cLeme, yBaseV + 0.03]], -0.035, 0.035), M.comando, lemeG);
  // estabilizador horizontal
  const perfilH = perfilNACA(cH, 0.1, 0);
  const sH = 1 - EH.fracao_corda_profundor;
  const [xhH, yhH] = [perfilH.sup(sH)[0], 0];
  const estab = new THREE.Group();
  estab.position.set(EH.x_quarto_corda_m - cH / 4, EH.y_m, 0); // meio da corda: x_c/4 − c/4
  estab.rotation.z = EH.incidencia_rad;
  raiz.add(estab);
  malha(extrudarZ(THREE, contornoPerfil(perfilH, 0, sH, 12), -EH.envergadura_m / 2, EH.envergadura_m / 2), M.pintura, estab);
  const profG = new THREE.Group();
  profG.position.set(xhH, yhH, 0);
  estab.add(profG);
  malha(extrudarZ(THREE, contornoPerfil(perfilH, sH, 1, 5, -xhH, -yhH), -EH.envergadura_m / 2 + 0.02, EH.envergadura_m / 2 - 0.02), M.comando, profG);

  // ---------------- atualização ----------------
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), vd = new THREE.Vector3(), vb = new THREE.Vector3();
  const Y = new THREE.Vector3(0, 1, 0);
  const posicionarSegmento = (seg, a, bb) => {
    vd.subVectors(bb, a);
    const comp = vd.length();
    seg.position.addVectors(a, bb).multiplyScalar(0.5);
    seg.quaternion.setFromUnitVectors(Y, vd.normalize());
    seg.scale.set(1, comp, 1);
  };
  const angDif = (a, bb) => Math.atan2(Math.sin(bb - a), Math.cos(bb - a)); // rad, menor diferença

  let tAnterior = null;

  function atualizar(ev = {}, dt) {
    // passo de tempo para acumular o giro dos rotores (s)
    if (dt === undefined) dt = ev.dt_s;
    if (dt === undefined) {
      const agora = performance.now() / 1000;
      dt = tAnterior === null ? 0 : Math.min(0.1, agora - tAnterior);
      tAnterior = agora;
    }

    // pose: CG no mundo e q = [w,x,y,z] corpo→mundo
    if (ev.pos_m) grupo.position.set(ev.pos_m[0], ev.pos_m[1], ev.pos_m[2]);
    if (ev.q) grupo.quaternion.set(ev.q[1], ev.q[2], ev.q[3], ev.q[0]);

    // rodas: suspensão, esterço e giro
    const evR = ev.rodas || [];
    rodas.forEach((r, i) => {
      const e = evR[i] || {};
      const ref = e.compressao_ref_m ?? compRefPadrao; // m
      const comp = e.compressao_m ?? ref; // m
      r.base.position.y = r.y0 + (comp - ref); // compressão > referência ⇒ roda sobe
      r.esterco.rotation.y = r.dianteira ? (e.esterco_rad || 0) : 0; // > 0 esterça para a esquerda
      r.giro.rotation.z = -(e.angulo_rad || 0); // rolar para frente = giro negativo em torno de z
    });

    // braços, naceles e rotores
    const evRot = ev.rotores || [];
    bracos.forEach((br, i) => {
      const e = evRot[i] || {};
      const a = Math.min(1, Math.max(0, e.abertura_braco ?? 0));
      const aPos = suave(0, 1, a);
      // posição do motor: interpola dobrado → aberto
      v1.lerpVectors(br.pD, br.pA, aPos);
      br.nacele.position.copy(v1);
      // cotovelo por cinemática inversa de 2 segmentos (dobra para cima e para fora)
      vd.subVectors(v1, br.ombro);
      const D = Math.min(vd.length(), 2 * br.Lseg - 1e-3);
      const dir = vd.clone().normalize();
      vb.set(0, 1, 0.5 * br.sz).normalize();
      vb.addScaledVector(dir, -vb.dot(dir)).normalize();
      const h = Math.sqrt(Math.max(0, br.Lseg * br.Lseg - (D / 2) * (D / 2)));
      v2.copy(br.ombro).addScaledVector(dir, D / 2).addScaledVector(vb, h);
      br.cotovelo.position.copy(v2);
      posicionarSegmento(br.seg1, br.ombro, v2);
      posicionarSegmento(br.seg2, v2, v1.clone().add(new THREE.Vector3(0, -0.08, 0)));

      // inclinação do eixo: eixo = (sin δ, cos δ, 0) ⇒ rotação de −δ em torno de z
      br.incl.rotation.z = -(e.delta_rad || 0);

      // giro: ângulo acumulado (rad); sentido +1 = horário visto de cima = rotação negativa em y
      const Om = Math.abs(e.Omega_rad_s || 0); // rad/s
      br.fase = (br.fase + Om * dt) % (2 * Math.PI); // usa |Ω|: o sentido vem de projeto.rotores.sentido
      const abrirPas = suave(0.75, 1.0, a); // pás só abrem no fim do desdobramento
      br.pas.forEach((gp, k) => {
        const angAberto = -br.sentido * br.fase + (k * 2 * Math.PI) / nPas;
        const angFech = br.angDobrado + (k - 1) * 0.06;
        gp.rotation.y = angFech + angDif(angFech, angAberto) * abrirPas;
      });
      // disco de borrão quando gira rápido (acima de ~25 rad/s)
      const borrao = suave(25, 110, Om);
      br.matDisco.opacity = 0.8 * borrao;
      br.disco.visible = borrao > 0.01;
      br.disco.rotation.y = -br.sentido * br.fase * 0.3;
      // falha: cubo vermelho
      br.matCubo.emissive.setHex(e.falho ? 0xff2200 : 0x000000);
      br.matCubo.color.setHex(e.falho ? 0xaa2200 : 0xdfe3e6);
    });

    // asa: fase 1 gira o conjunto de 90° (envergadura ao longo do carro → transversal),
    //      fase 2 desdobra os painéis externos (180°)
    const aa = Math.min(1, Math.max(0, ev.abertura_asa ?? 0));
    const u1 = suave(0, 0.45, aa), u2 = suave(0.4, 1, aa);
    asaPivo.rotation.y = (1 - u1) * (Math.PI / 2);
    for (const p of paineisExt) p.dob.rotation.x = p.lado > 0 ? -Math.PI * (1 - u2) : Math.PI * (1 - u2);
    // superfícies de comando (bordo de fuga para baixo = rotação +z)
    const flap = ev.flap_rad || 0;
    for (const f of flaps) f.rotation.z = flap;
    const ail = ev.aileron_rad || 0; // > 0: aileron direito sobe, esquerdo desce
    for (const a of ailerons) a.grupo.rotation.z = a.lado > 0 ? -ail : ail;
    profG.rotation.z = ev.profundor_rad || 0; // > 0: bordo de fuga para baixo
    lemeG.rotation.y = -(ev.leme_rad || 0); // > 0: bordo de fuga para a esquerda ⇒ nariz para a esquerda
  }

  atualizar({}, 0);

  grupo.userData.descartar = () => {
    grupo.traverse((o) => o.geometry && o.geometry.dispose());
    materiais.forEach((m) => m.dispose());
    texDisco.dispose();
  };

  return { grupo, atualizar, cg_O_m: cg };
}
