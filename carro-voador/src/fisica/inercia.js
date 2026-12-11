// Massa, centro de gravidade e tensor de inércia do carro voador (agente 1).
//
// Cada item de massa de projeto.massa.itens é modelado como:
//   - caixa sólida homogênea (padrão), dimensões dim_m = [a, b, c] (m) ao longo de x, y, z do corpo;
//   - "casca": caixa oca de paredes finas (densidade superficial uniforme nas 6 faces);
//   - "pontos4": massa dividida igualmente em 4 massas pontuais nas posições das rodas
//     (projeto.estrada.rodas_posicoes_m).
// O tensor em torno do CG é obtido pelo teorema dos eixos paralelos (Steiner):
//   I_cg = Σ [ I_proprio + m (|r|² E − r rᵀ) ]   [kg·m²], r = pos_item − cg_O  [m]
// Convenção do tensor: diagonal = momentos de inércia, fora da diagonal = −produtos de inércia
// (I_xy = −Σ m x y), de modo que L = I·ω.

import { add, sub, scale, m3Zero, m3Add, m3Inv } from '../util/vetor.js';

/** Tensor 3x3 diagonal a partir dos segundos momentos S = [∫x² dm, ∫y² dm, ∫z² dm] (kg·m²). */
function tensorDeSegundosMomentos(S) {
  // Ixx = ∫(y²+z²) dm, Iyy = ∫(x²+z²) dm, Izz = ∫(x²+y²) dm   [kg·m²]
  return [
    [S[1] + S[2], 0, 0],
    [0, S[0] + S[2], 0],
    [0, 0, S[0] + S[1]],
  ];
}

/** Caixa sólida homogênea de massa m (kg) e lados [a,b,c] (m): ∫x² dm = m a²/12, etc. */
export function inerciaCaixaSolida(m, dim) {
  const [a, b, c] = dim;
  return tensorDeSegundosMomentos([(m * a * a) / 12, (m * b * b) / 12, (m * c * c) / 12]);
}

/**
 * Caixa oca de paredes finas (6 faces, densidade superficial σ uniforme), massa m (kg), lados [a,b,c] (m).
 * σ = m / (2(bc + ac + ab))  [kg/m²]. Faces perpendiculares a x (área b·c) ficam em x = ±a/2, etc.
 * Segundo momento em x:  ∫x² dm = 2 m_x a²/4 + 2 m_y a²/12 + 2 m_z a²/12, com m_x = σbc, m_y = σac, m_z = σab.
 */
export function inerciaCaixaCasca(m, dim) {
  const [a, b, c] = dim;
  const area = 2 * (b * c + a * c + a * b); // m²
  if (area <= 0) return m3Zero();
  const sigma = m / area; // kg/m²
  const mx = sigma * b * c, my = sigma * a * c, mz = sigma * a * b; // kg (por face)
  const Sx = 2 * mx * (a * a) / 4 + 2 * my * (a * a) / 12 + 2 * mz * (a * a) / 12;
  const Sy = 2 * my * (b * b) / 4 + 2 * mx * (b * b) / 12 + 2 * mz * (b * b) / 12;
  const Sz = 2 * mz * (c * c) / 4 + 2 * mx * (c * c) / 12 + 2 * my * (c * c) / 12;
  return tensorDeSegundosMomentos([Sx, Sy, Sz]);
}

/** Termo de Steiner de uma massa m (kg) deslocada de r (m): m (|r|² E − r rᵀ)  [kg·m²]. */
export function steiner(m, r) {
  const r2 = r[0] * r[0] + r[1] * r[1] + r[2] * r[2];
  const T = m3Zero();
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) T[i][j] = m * ((i === j ? r2 : 0) - r[i] * r[j]);
  }
  return T;
}

const simetrizar = (M) => M.map((l, i) => l.map((x, j) => 0.5 * (x + M[j][i])));

/**
 * Calcula massa, CG e tensor de inércia em torno do CG.
 * @param projeto objeto de projeto.json
 * @param opcoes {
 *   itensExtras: [{nome, massa_kg, pos_m, dim_m?, grupo?}]  massas extras (podem ser negativas); sem dim_m = ponto
 *   remover: ['nome', ...]                                   itens retirados
 *   deslocamentoCG_m: [dx,dy,dz] (m) ou número dx            desloca os itens dos grupos 'ocupantes' e 'margem'
 *   bracosDobrados: bool                                     motores em posicoes_dobrado_m; braços no ponto médio
 * }
 * @returns { massa_kg, cg_O_m, I_cg, I_inv, itens: [{nome, grupo, massa_kg, pos_O_m, pos_m (rel. CG), dim_m, tipo, pontos_m?}] }
 */
export function calcularMassaInercia(projeto, opcoes = {}) {
  const { itensExtras = [], remover = [], deslocamentoCG_m = null, bracosDobrados = false } = opcoes;
  const desl = deslocamentoCG_m == null ? [0, 0, 0]
    : typeof deslocamentoCG_m === 'number' ? [deslocamentoCG_m, 0, 0] : deslocamentoCG_m;
  const dobrado = projeto.rotores?.posicoes_dobrado_m;
  const rodas = projeto.estrada?.rodas_posicoes_m;

  // 1) Lista de itens com posição final (relativa a O) e tipo de inércia própria.
  const brutos = [...projeto.massa.itens, ...itensExtras].filter((it) => !remover.includes(it.nome));
  const itens = brutos.map((it) => {
    let pos = [...it.pos_m];
    // Deslocamento do CG por movimentação de ocupantes/bagagem (teste 11).
    if (it.grupo === 'ocupantes' || it.grupo === 'margem') pos = add(pos, desl);
    // Braços dobrados: índice do rotor = último dígito do nome (motor_voo_1, braco_rotor_1, ...).
    if (bracosDobrados && dobrado && (it.grupo === 'motores_voo' || it.grupo === 'rotores_bracos')) {
      const k = Number(String(it.nome).match(/(\d+)\s*$/)?.[1]) - 1;
      if (k >= 0 && k < dobrado.length) {
        const pd = dobrado[k];
        // Motor vai para a posição dobrada. Braço: ponto médio entre o centro do carro e a posição dobrada
        // em x e z; a altura y do braço é a da posição dobrada (fica no teto, não dentro da cabine).
        pos = it.grupo === 'motores_voo' ? [...pd] : [pd[0] / 2, pd[1], pd[2] / 2];
      }
    }
    const tipo = it.pontos4 && rodas ? 'pontos4' : it.casca ? 'casca' : it.dim_m ? 'caixa' : 'ponto';
    return { nome: it.nome, grupo: it.grupo ?? 'extra', massa_kg: it.massa_kg, pos_O_m: pos, dim_m: it.dim_m ?? null, tipo };
  });

  // 2) Massa total e CG:  m = Σ m_i  [kg];  cg = Σ m_i p_i / m  [m]
  //    Itens "pontos4" contribuem com as 4 posições das rodas (cada uma com m/4).
  let massa = 0;
  let momento = [0, 0, 0]; // kg·m
  for (const it of itens) {
    massa += it.massa_kg;
    if (it.tipo === 'pontos4') {
      it.pontos_O_m = rodas.map((p) => [...p]);
      for (const p of it.pontos_O_m) momento = add(momento, scale(p, it.massa_kg / 4));
      it.pos_O_m = scale(it.pontos_O_m.reduce((s, p) => add(s, p), [0, 0, 0]), 1 / 4);
    } else {
      momento = add(momento, scale(it.pos_O_m, it.massa_kg));
    }
  }
  if (!(massa > 0)) throw new Error('calcularMassaInercia: massa total não positiva');
  const cg = scale(momento, 1 / massa);

  // 3) Tensor em torno do CG (Steiner).
  let I = m3Zero();
  for (const it of itens) {
    it.pos_m = sub(it.pos_O_m, cg);
    if (it.tipo === 'pontos4') {
      it.pontos_m = it.pontos_O_m.map((p) => sub(p, cg));
      for (const r of it.pontos_m) I = m3Add(I, steiner(it.massa_kg / 4, r));
    } else {
      let Ip = m3Zero();
      if (it.tipo === 'caixa') Ip = inerciaCaixaSolida(it.massa_kg, it.dim_m);
      else if (it.tipo === 'casca') Ip = inerciaCaixaCasca(it.massa_kg, it.dim_m);
      I = m3Add(I, m3Add(Ip, steiner(it.massa_kg, it.pos_m)));
    }
  }
  I = simetrizar(I);
  const I_inv = simetrizar(m3Inv(I));
  return { massa_kg: massa, cg_O_m: cg, I_cg: I, I_inv, itens };
}
