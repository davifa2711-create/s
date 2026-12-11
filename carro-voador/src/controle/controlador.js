// Controle de voo em cascata do carro voador (agente 7).
//
//   posição → velocidade → (atitude + força desejada) → taxa angular → momentos desejados
//   → ALOCAÇÃO (4 rotores: empuxo e inclinação; superfícies: aileron, leme, profundor) + agenda de flap.
//
// Coordenadas (CONTRATO.md §3): mundo X frente, Y cima, Z direita; corpo x nariz, y teto, z direita.
// Vetores de momento/ω no corpo na ordem [x rolagem, y guinada, z arfagem].
// Rumo (rumo_rad) segue a convenção de ψ: direção horizontal do nariz = (cos ψ, 0, −sin ψ);
// ψ > 0 nariz para a esquerda. Direita do rumo = (sin ψ, 0, cos ψ).
// Altitudes em referências (altitude_m) usam a mesma escala de tele.altitude_m (CG, altitude_base somada).
//
// Leis:
//  - 'pairar' / 'subida' / 'pouso': multirrotor clássico. Força desejada no mundo → eixo y do corpo desejado
//    (inclinação do corpo limitada) + empuxo coletivo; rotores em δ ≈ 0; guinada por reação diferencial e
//    inclinação diferencial (esquerdos vs direitos).
//  - 'transicao' / 'cruzeiro': vetorização. A arfagem do corpo segue um α desejado (asa); os rotores apontam
//    para onde falta força no plano x–y do corpo (atan2(Fx, Fy)), limitados por uma agenda de inclinação
//    em função de V_ar/V_estol e da margem de estol; um integrador de "partilha" passa a sustentação dos
//    rotores para a asa variando α. Rolagem para curvas/deriva lateral, leme para coordenação.
//  - 'solo': rotores parados. 'estrada': acelerador/freio/direção para o modo carro.
//
// Tudo que é ganho/agenda está em CONFIG_CONTROLE (pode ser sobrescrito por `opcoes` no construtor).

import {
  sub, add, scale, dot, cross, norm, normalize, clamp, lerp,
  qRotInv, qRot, qMul, qConj, qFromEuler, qToEuler,
} from '../util/vetor.js';

// ============================================================================================
// CONFIGURAÇÃO (afinar aqui)
// ============================================================================================
export const CONFIG_CONTROLE = {
  // --- malha de posição em pairar (saída: velocidade desejada) ---
  posicao: {
    Kp_h_1_s: 0.9,            // [1/s] erro horizontal (m) → velocidade (m/s)
    Kp_z_1_s: 1.1,            // [1/s] erro vertical → vz
    v_h_max_m_s: 6.0,         // [m/s] limite de velocidade horizontal comandada em pairar
    a_frenagem_m_s2: 1.2,     // [m/s²] desaceleração planejada ao chegar no ponto
    vz_subida_max_m_s: 2.5,   // [m/s] padrão quando ref.vz_m_s não vem
    vz_descida_max_m_s: 2.0,  // [m/s]
  },
  // --- malha de velocidade em pairar (saída: aceleração desejada no mundo) ---
  velocidade: {
    Kv_h_1_s: 1.8,            // [1/s]
    Kv_z_1_s: 2.8,            // [1/s]
    Ki_h_1_s2: 0.35,          // [1/s²] integrador horizontal (m/s² por m/s·s)
    Ki_z_1_s2: 0.8,           // [1/s²]
    i_max_m_s2: [2.0, 4.0, 2.0], // [m/s²] limites dos integradores (mundo X, Y, Z)
    a_h_max_m_s2: 3.5,        // [m/s²] aceleração horizontal máxima em pairar
    a_z_min_m_s2: -4.0,       // [m/s²]
    a_z_max_m_s2: 3.0,        // [m/s²]
    fracao_empuxo_util: 1.0,  // [-] fração da soma dos T_max usada para força (a prioridade dos momentos fica na alocação)
    reserva_horizontal_rad: 0.10, // [rad] a força vertical nunca usa tudo: sobra ≥ sin(·)·T_disp para a horizontal
  },
  // --- atitude (erro de quatérnio → taxa desejada), eixos do corpo [x, y, z] ---
  atitude: {
    inclinacao_max_rad: 0.35,          // [rad] inclinação máxima do corpo em pairar (≈ 20°)
    inclinacao_max_asa_rad: 0.17, // [rad] idem com a asa aberta e V_ar > 8 m/s
    alfa_lim_pairar_rad: 0.15,    // [rad] α máximo admitido pela lei de pairar com asa aberta (cabrar para frear)
    V_lim_alfa_pairar_m_s: 8,     // [m/s] componente frontal do vento relativo a partir da qual o limite age
    Kp_1_s: [4.5, 1.6, 4.5],           // [1/s] pairar
    Kp_frente_1_s: [3.0, 1.5, 3.0],    // [1/s] voo à frente (mistura por σ)
    omega_max_rad_s: [0.9, 0.4, 0.8],  // [rad/s]
  },
  // --- taxa angular (saída: momento desejado) ---
  taxa: {
    Kp_1_s: [10, 3.5, 10],          // [1/s] (aceleração angular desejada = Kp·erro de ω)
    Ki_1_s2: [2.5, 0.8, 2.5],       // [1/s²]
    alfa_max_rad_s2: [2.0, 1.2, 2.0], // [rad/s²] limite da aceleração angular pedida (evita pedir momento impossível)
    i_max_Nm: [2500, 2000, 3500],   // [N·m]
    frac_integrar_alfa: 0.5,        // [-] só integra se |Kp·erro de ω| < fração·alfa_max (anti-windup em transitório)
    limiar_residuo_Nm: 150,         // [N·m] resíduo da alocação acima do qual o integrador do eixo congela
    // [N·m/(rad·Pa)] dM_guinada/dβ por pressão dinâmica (medido na planta real: +14 000 N·m/rad a 55,6 m/s,
    // q ≈ 1855 Pa → o veículo é direcionalmente INSTÁVEL; a pré-alimentação cancela a maior parte)
    ff_guinada_beta_Nm_rad_Pa: 6.5,
  },
  // --- voo à frente (transição e cruzeiro) ---
  frente: {
    a_acel_m_s2: 1.5,           // [m/s²] rampa de V_ref ao acelerar
    a_desacel_m_s2: 1.2,        // [m/s²] rampa de V_ref ao desacelerar
    Kv_ao_longo_1_s: 0.6,       // [1/s] velocidade ao longo do rumo
    Kv_lateral_1_s: 0.8,        // [1/s]
    Ki_ao_longo_1_s2: 0.10,     // [1/s²]
    Ki_lateral_1_s2: 0.05,      // [1/s²]
    a_ao_longo_lim_m_s2: [-2.5, 2.5], // [m/s²]
    K_xt_1_s: 0.06,             // [1/s] desvio lateral da linha → velocidade lateral
    v_xt_max_m_s: 6.0,          // [m/s]
    V_mistura_ar_m_s: [5, 15],  // [m/s] abaixo: guia por velocidade de solo; acima: por velocidade do ar
    piso_axial_V_m_s: 15,      // [m/s] acima desta V frontal vale o piso de inclinação (ar entrando por cima)
    V_axial_min_m_s: -2.0,    // [m/s] velocidade axial mínima no disco em voo à frente (negativa = ar por baixo,
                              // permite frear inclinando para trás; limitada pelo empuxo mínimo abaixo)
    folga_inducao_m_s: 1.5,   // [m/s] empuxo mínimo tal que v_induzida > −V_axial + folga (potência > 0: a planta
                              // reparte a potência da bateria pela potência do passo anterior, e um rotor com
                              // potência ≤ 0 (moinho) nunca mais recebe potência → empuxo some)
    tau_rumo_ar_s: 2.5,       // [s] filtro da direção do vento relativo usada como rumo do nariz
    V_coordenado_m_s: [12, 22], // [m/s] acima: nariz segue o vento relativo (coordenado); abaixo: rumo fixo
    Kp_alt_1_s: 0.45,           // [1/s] erro de altitude → vz
    vz_max_m_s: 3.0,            // [m/s]
    Kv_z_1_s: 1.5,              // [1/s]
    Ki_z_1_s2: 0.35,            // [1/s²]
    a_z_lim_m_s2: [-3, 3],      // [m/s²]
    rolagem_max_rad: 0.45,      // [rad] ≈ 26°
    theta_baixa_V_rad: 0.0,     // [rad] arfagem do corpo em velocidade baixa (rotores fazem a força)
    V_mistura_alfa_m_s: [6, 16],// [m/s] mistura arfagem fixa → controle de α
    dalfa_max_rad: 0.15,        // [rad] maior correção θ_des − θ por erro de α
    tau_alfa_s: 0.15,           // [s] filtro do α medido
    // α base em função de V/V_estol (sem correções)
    alfa_base: { V_sobre_Vs: [0, 0.8, 1.2, 1.8], alfa_rad: [0.10, 0.12, 0.08, 0.04] },
    alfa_min_rad: -0.06,
    alfa_max_rad: 0.20,         // [rad] limite de α comandado (≈ 11,5°)
    margem_estol_min: 0.20,     // [-] abaixo disso reduz α máximo e inclinação máxima dos rotores
    K_alfa_margem_rad: 0.4,     // [rad por unidade de margem]
    // Fração da força vertical a cargo dos rotores (o resto, a asa), em função de V/V_estol.
    partilha_rotores: { V_sobre_Vs: [0.6, 1.3], fracao: [1.0, 0.0] },
    K_p_partilha_rad: 0.10,     // [rad por fração do peso]
    K_i_partilha_rad_s: 0.15,   // [rad/s por fração do peso]
    dalfa_int_lim_rad: [-0.18, 0.15],
    asa_efetiva_V_sobre_Vs: [0.4, 0.8], // [-] peso da asa no laço de partilha (0 → 1)
    // Agenda de inclinação dos rotores: limites (rad) do δ coletivo em função de V/V_estol.
    inclinacao: {
      V_sobre_Vs: [0.0, 0.3, 0.6, 0.9, 1.1, 1.3, 1.5],
      delta_min_rad: [-0.175, -0.175, -0.10, 0.0, 0.5, 1.15, 1.35],
      delta_max_rad: [0.30, 0.60, 1.00, 1.35, 1.55, 1.658, 1.658],
    },
    taxa_delta0_rad_s: 0.45,    // [rad/s] (rotor físico: 0,6 rad/s)
    K_delta_margem_rad: 1.5,    // [rad por unidade de margem abaixo do mínimo] reduz δ máximo
    tau_forca_s: 0.25,          // [s] filtro da direção da força pedida aos rotores
    // Flaps: cheios até 1,1·Vs; recolhidos a partir de 1,4·Vs.
    flap: { flap_max_rad: 0.35, V_sobre_Vs_cheio: 1.1, V_sobre_Vs_zero: 1.4 },
    flap_em_pairar: true,
  },
  // --- pouso ---
  pouso: {
    K_h_1_s: 0.6,         // [1/s] vz = −K·h_rodas bem perto do chão
    a_arredondamento_m_s2: 0.3, // [m/s²] desaceleração do perfil √(v_toque² + 2·a·h) (folga de empuxo é pequena:
                          // na planta real ~0,5 m/s² com 110 kW por rotor e a esteira empurrando o corpo para baixo)
    a_inicio_m_s2: 1.0,   // [m/s²] rampa da velocidade de descida no início do pouso
    v_toque_m_s: 0.35,    // [m/s] velocidade de descida mínima (toque)
    tempo_corte_s: 1.5,   // [s] rampa (cosseno) de corte do empuxo depois das 4 rodas apoiadas
    limiar_apoio_frac: 0.08, // [-] roda "carregada" se força normal > fração·m·g/4
    t_max_espera_apoio_s: 2.5, // [s] corta mesmo sem as 4 rodas carregadas depois deste tempo do 1º toque
  },
  // --- estrada ---
  estrada: {
    Kp_vel: 0.25, Ki_vel: 0.05, K_freio: 0.4,   // [1/(m/s)], [1/m], [1/(m/s)]
    K_rumo: 1.2, K_xt: 0.05,                    // [rad/rad], [rad/m]
    a_lat_max_m_s2: 30,                         // [m/s²] aceleração lateral máxima pedida à direção (o corpo é
                                                // direcionalmente instável em alta V: precisa de autoridade)
  },
  // --- alocação ---
  alocacao: {
    escala_M_Nm: 1000,        // [N·m] escala de normalização dos momentos
    piso_T_max_planta_frac: 0.8, // [-] tele.rotores[i].T_max_N só reduz o teto do modelo até esta fração dele
    // pesos do erro de wrench [Fx, Fy, Mx, My, Mz] (corpo)
    pesos_pairar: [1, 10, 30, 3, 30],
    pesos_frente: [8, 6, 30, 10, 30],
    pesos_falha: [3, 30, 30, 1, 30], // com rotor falho: prioriza Fy, rolagem e arfagem; guinada ≪ Fy (senão corta empuxo p/ reduzir torque de reação)
    custo_a: 0.01,            // custo do empuxo axial (normalizado por T_nom) — reparte por igual
    custo_b_pairar: 0.30,     // custo do desvio de inclinação (força perpendicular ao eixo nominal)
    custo_b_frente: 0.40,
    custo_superficie: 0.005,   // custo de deflexão (normalizado pela deflexão máxima)
    desvio_delta_max_rad: 0.30, // [rad] maior desvio de inclinação individual em relação ao δ coletivo
    horizonte_taxa_s: 0.25,   // [s] o desvio pedido fica a no máximo taxa_inclinacao·horizonte da inclinação medida
    T_min_frac: 0.02,         // [-] empuxo mínimo de um rotor em voo (fração de T_max)
    eta_axial: 0.88,          // [-] eficiência propulsiva para estimar T_max com escoamento axial
    iter_max: 40,
    baixa_prioridade: [3],    // índices do wrench alocados no 2º estágio (3 = guinada My)
    baixa_prioridade_falha: [0, 3], // com rotor falho: Fx e guinada no 2º estágio (corpo inclina para corrigir Fx)
    peso_estagio1_baixa: 0.15, // [-] multiplicador do peso dos de baixa prioridade no 1º estágio
    peso_estagio2_alta: 30,   // [-] multiplicador do peso dos componentes presos no 2º estágio
    peso_estagio2_baixa: 1.0, // [-] multiplicador do peso dos de baixa prioridade no 2º estágio
    fixar_estagio2: [2, 4],   // componentes presos ao resultado do 1º estágio (Mx, Mz); Fy pode ceder um pouco
    piso_a_estagio2: 0,       // [-] empuxo axial no 2º estágio ≥ fração do obtido no 1º (0 = desligado; 0,9 piorou a falha)
    eficacia_aileron: 1.0, eficacia_leme: 1.0, eficacia_profundor: 1.0, // multiplicadores (afinar)
    fator_tau_superficie: 0.8, // [-] realismo do τ de placa fina
    ff_aero: 1.0,             // [-] fração das forças aerodinâmicas medidas usada como pré-alimentação
    ff_aero_V_m_s: [4, 12],   // [m/s] a pré-alimentação aerodinâmica entra gradualmente nesta faixa de V_ar
  },
};

// ============================================================================================
// Utilidades
// ============================================================================================

/** Interpolação linear em tabela (saturada nas pontas). */
export function interp(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  const n = xs.length;
  if (x >= xs[n - 1]) return ys[n - 1];
  let i = 1;
  while (x > xs[i]) i++;
  const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
  return ys[i - 1] + (ys[i] - ys[i - 1]) * t;
}

const envolver = (a) => Math.atan2(Math.sin(a), Math.cos(a)); // [rad] para (−π, π]

/** Cópia profunda simples com sobrescrita (objetos aninhados, arrays substituídos). */
export function mesclar(base, extra) {
  const out = Array.isArray(base) ? base.slice() : { ...base };
  if (!extra) return out;
  for (const k of Object.keys(extra)) {
    const v = extra[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object') out[k] = mesclar(base[k], v);
    else out[k] = v;
  }
  return out;
}

/**
 * Empuxo máximo estimado de um rotor (teoria do momento) para uma potência de eixo P.
 * Pairar: P·FM = T·v_i, v_i = √(T/(2ρA)) → T_max = (P·FM·√(2ρA))^(2/3).
 * Com escoamento axial V_a [m/s]: P = T·V_a/η_axial + T·v_i/FM, v_i = −V_a/2 + √(V_a²/4 + T/(2ρA)), resolvido por bisseção.
 * @param P_W potência de eixo [W]; FM [-]; rho [kg/m³]; A_m2 área do disco [m²]; V_axial_m_s [m/s]
 * @returns T_max [N]
 */
export function empuxoMaximoEstimado(P_W, FM, rho, A_m2, V_axial_m_s = 0, eta_axial = 0.88) {
  const T0 = Math.pow(P_W * FM * Math.sqrt(2 * rho * A_m2), 2 / 3); // [N] pairar
  const Va = Math.max(0, V_axial_m_s);
  if (Va < 0.5) return T0;
  const pot = (T) => {
    const vi = -Va / 2 + Math.sqrt((Va * Va) / 4 + T / (2 * rho * A_m2)); // [m/s]
    return (T * Va) / eta_axial + (T * vi) / FM; // [W]
  };
  let lo = 0, hi = T0;
  for (let k = 0; k < 40; k++) {
    const m = 0.5 * (lo + hi);
    if (pot(m) > P_W) hi = m; else lo = m;
  }
  return lo;
}

/** Quatérnio (corpo→mundo) a partir de matriz de rotação cujas COLUNAS são os eixos do corpo no mundo. */
function quatDeMatriz(R) {
  const tr = R[0][0] + R[1][1] + R[2][2];
  let w, x, y, z;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    w = 0.25 * s; x = (R[2][1] - R[1][2]) / s; y = (R[0][2] - R[2][0]) / s; z = (R[1][0] - R[0][1]) / s;
  } else if (R[0][0] > R[1][1] && R[0][0] > R[2][2]) {
    const s = Math.sqrt(1 + R[0][0] - R[1][1] - R[2][2]) * 2;
    w = (R[2][1] - R[1][2]) / s; x = 0.25 * s; y = (R[0][1] + R[1][0]) / s; z = (R[0][2] + R[2][0]) / s;
  } else if (R[1][1] > R[2][2]) {
    const s = Math.sqrt(1 + R[1][1] - R[0][0] - R[2][2]) * 2;
    w = (R[0][2] - R[2][0]) / s; x = (R[0][1] + R[1][0]) / s; y = 0.25 * s; z = (R[1][2] + R[2][1]) / s;
  } else {
    const s = Math.sqrt(1 + R[2][2] - R[0][0] - R[1][1]) * 2;
    w = (R[1][0] - R[0][1]) / s; x = (R[0][2] + R[2][0]) / s; y = (R[1][2] + R[2][1]) / s; z = 0.25 * s;
  }
  const n = Math.hypot(w, x, y, z);
  return [w / n, x / n, y / n, z / n];
}

/** Resolve A·x = b (n×n) por eliminação de Gauss com pivotamento parcial. Não altera A nem b. */
function resolverLinear(A, b) {
  const n = b.length;
  const M = A.map((l, i) => [...l, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-14) continue;
    if (p !== c) { const t = M[p]; M[p] = M[c]; M[c] = t; }
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = Math.abs(M[r][r]) < 1e-14 ? 0 : s / M[r][r];
  }
  return x;
}

/**
 * Mínimos quadrados com caixa: min ½xᵀHx − fᵀx, lo ≤ x ≤ hi (H simétrica definida positiva).
 * Método de conjunto ativo PRIMAL (ponto sempre viável): resolve o subproblema nas variáveis livres,
 * anda até a primeira restrição que bloqueia (e a fixa), e libera a variável fixada cujo multiplicador
 * tem o sinal errado. Converge em número finito de passos para o ótimo.
 */
export function resolverQPCaixa(H, f, lo, hi, iterMax = 40) {
  const n = f.length;
  const x = new Array(n);
  const est = new Array(n).fill(0); // 0 livre, −1 no inferior, +1 no superior, 2 fixo (lo = hi)
  for (let j = 0; j < n; j++) {
    x[j] = clamp(0, lo[j], hi[j]);
    if (hi[j] - lo[j] < 1e-12) { est[j] = 2; x[j] = lo[j]; }
  }
  let escalaH = 0;
  for (let j = 0; j < n; j++) escalaH = Math.max(escalaH, Math.abs(H[j][j]));
  const tolG = 1e-10 * Math.max(escalaH, 1e-12);
  for (let it = 0; it < iterMax; it++) {
    const L = [];
    for (let j = 0; j < n; j++) if (est[j] === 0) L.push(j);
    // subproblema irrestrito nas livres (fixas nos valores atuais)
    let alvo = null;
    if (L.length) {
      const A = L.map((i) => L.map((j) => H[i][j]));
      const b = L.map((i) => {
        let s = f[i];
        for (let j = 0; j < n; j++) if (est[j] !== 0) s -= H[i][j] * x[j];
        return s;
      });
      alvo = resolverLinear(A, b);
    }
    // passo até a primeira restrição bloqueante
    let passoMax = 1, bloq = -1, ladoBloq = 0;
    if (alvo) {
      L.forEach((j, k) => {
        const p = alvo[k] - x[j];
        if (p > 0 && x[j] + p > hi[j]) { const t = (hi[j] - x[j]) / p; if (t < passoMax) { passoMax = t; bloq = j; ladoBloq = 1; } }
        if (p < 0 && x[j] + p < lo[j]) { const t = (lo[j] - x[j]) / p; if (t < passoMax) { passoMax = t; bloq = j; ladoBloq = -1; } }
      });
      L.forEach((j, k) => { x[j] = clamp(x[j] + passoMax * (alvo[k] - x[j]), lo[j], hi[j]); });
    }
    if (bloq >= 0) { est[bloq] = ladoBloq; x[bloq] = ladoBloq > 0 ? hi[bloq] : lo[bloq]; continue; }
    // multiplicadores das fixadas: g = Hx − f; no inferior precisa g ≥ 0, no superior g ≤ 0
    let lib = -1, gmax = tolG;
    for (let j = 0; j < n; j++) {
      if (est[j] !== -1 && est[j] !== 1) continue;
      let g = -f[j];
      for (let k = 0; k < n; k++) g += H[j][k] * x[k];
      const quer = est[j] === -1 ? -g : g; // > 0: reduzir o custo exige entrar no intervalo
      if (quer > gmax) { gmax = quer; lib = j; }
    }
    if (lib < 0) break;
    est[lib] = 0;
  }
  return x;
}

// ============================================================================================
// ALOCADOR: wrench do corpo [Fx, Fy, Mx, My, Mz] → 4 rotores (a: empuxo ao longo do eixo nominal,
// b: força perpendicular = desvio de inclinação) + 3 superfícies (aileron, leme, profundor).
// ============================================================================================
export class Alocador {
  /**
   * @param projeto objeto do projeto.json
   * @param cg_O_m [m] CG em relação a O
   * @param cfg CONFIG_CONTROLE.alocacao
   */
  constructor(projeto, cg_O_m, cfg) {
    this.cfg = cfg;
    const pr = projeto.rotores;
    this.r = pr.posicoes_m.map((p) => sub(p, cg_O_m));   // [m] posição dos cubos rel. CG (corpo)
    this.sentido = pr.sentido.slice();
    this.R_rotor = pr.diametro_m / 2;                     // [m]
    this.A = Math.PI * this.R_rotor ** 2;                 // [m²]
    this.FM = pr.figura_merito;
    this.P_max_W = pr.Pmax_eixo_W;                        // [W]
    this.delta_min = pr.inclinacao_min_rad;
    this.delta_max = pr.inclinacao_max_rad;
    this.taxa_delta = pr.taxa_inclinacao_rad_s ?? 0;     // [rad/s] taxa máxima do atuador de inclinação
    // Coeficiente de torque de reação Q ≈ cq·T [m], secante no pairar ao nível do mar:
    // T_h = m g/4 [N], v_i = √(T_h/(2ρ0 A)) [m/s], P = T v_i / FM [W], Ω = V_ponta/R [rad/s], Q = P/Ω.
    const g = projeto.constantes.g, rho0 = projeto.constantes.rho0;
    const Th = (projeto.massa.mtow_kg * g) / 4;
    const vi = Math.sqrt(Th / (2 * rho0 * this.A));
    const Omega = pr.velocidade_ponta_pairar_m_s / this.R_rotor;
    this.cq_m = vi / (this.FM * Omega);
    this.T_nom_N = Th;
    // Eficácia das superfícies [N·m/(rad·Pa)] = momento por rad por pressão dinâmica.
    const tauPlaca = (cf) => { // τ de placa fina: 1 − (θf − sin θf)/π, cos θf = 2cf − 1
      const th = Math.acos(2 * cf - 1);
      return (1 - (th - Math.sin(th)) / Math.PI) * cfg.fator_tau_superficie;
    };
    const aLin = (AR) => (2 * Math.PI * AR) / (AR + 2); // [1/rad] inclinação 3D aproximada
    const as = projeto.asa, eh = projeto.empenagem.horizontal, ev = projeto.empenagem.vertical;
    const ARh = eh.envergadura_m ** 2 / eh.area_m2;
    const l_h = cg_O_m[0] - eh.x_quarto_corda_m;          // [m] braço da cauda horizontal
    this.k_prof = eh.area_m2 * aLin(ARh) * tauPlaca(eh.fracao_corda_profundor) * l_h * cfg.eficacia_profundor;
    const ARv = (2 * ev.altura_m ** 2) / ev.area_m2;      // efeito de placa terminal da fuselagem
    const l_v = cg_O_m[0] - ev.x_quarto_corda_m;
    this.k_leme = ev.area_m2 * aLin(ARv) * tauPlaca(ev.fracao_corda_leme) * l_v * cfg.eficacia_leme;
    const eta = 1 - as.aileron.fracao_envergadura_externa;
    // Mx = q·c·a·τ·(b/2)²·(1 − η²)·δa  [N·m]
    this.k_ail = as.corda_media_m * aLin(as.alongamento) * tauPlaca(as.aileron.fracao_corda)
      * (as.envergadura_m / 2) ** 2 * (1 - eta * eta) * cfg.eficacia_aileron;
    this.lim_sup = [as.aileron.deflexao_max_rad, ev.deflexao_max_rad, eh.deflexao_max_rad];
    this.aAnt = [Th, Th, Th, Th];
  }

  /** Empuxo máximo estimado [N] por rotor dados ρ e velocidade axial. */
  Tmax(rho, V_axial = 0) {
    return empuxoMaximoEstimado(this.P_max_W, this.FM, rho, this.A, V_axial, this.cfg.eta_axial);
  }

  /** Colunas do wrench [Fx,Fy,Mx,My,Mz] para força f=(fx,fy,0) no rotor i (inclui torque de reação). */
  _coluna(i, fx, fy) {
    const [rx, ry, rz] = this.r[i];
    const s = this.sentido[i] * this.cq_m;
    // r × (fx, fy, 0) = (−rz·fy, rz·fx, rx·fy − ry·fx); reação = s·cq·(fx, fy, 0)
    return [fx, fy, -rz * fy + s * fx, rz * fx + s * fy, rx * fy - ry * fx];
  }

  /**
   * @param e.v [5] wrench desejado no corpo [N, N, N·m, N·m, N·m]
   * @param e.delta0 [4] inclinação coletiva/nominal de cada rotor [rad]
   * @param e.Tmax [4], e.Tmin [4] [N]; e.falho [4] bool
   * @param e.pesos [5]; e.custo_b; e.q_Pa pressão dinâmica [Pa]; e.superficies_ativas bool
   * @returns { a[4], b[4], T[4], delta[4], sup: {aileron, leme, profundor} [rad], obtido[5], residuo[5] }
   */
  alocar(e) {
    const c = this.cfg;
    const n = 11;
    const B = [0, 1, 2, 3, 4].map(() => new Array(n).fill(0));
    const lo = new Array(n).fill(0), hi = new Array(n).fill(0);
    const custo = new Array(n).fill(0);
    // faixa de desvio de inclinação [rad] relativa a δ0: limites mecânicos, desvio máximo e o que o atuador
    // consegue alcançar em ~horizonte_taxa_s a partir da inclinação medida (o braço gira a só ~0,6 rad/s:
    // pedir mais vira atraso grande e instabilidade de arfagem quando a inclinação é usada para momento)
    const limD = [0, 1, 2, 3].map((i) => {
      const d0 = e.delta0[i];
      let dlo = Math.max(this.delta_min - d0, -c.desvio_delta_max_rad);
      let dhi = Math.min(this.delta_max - d0, c.desvio_delta_max_rad);
      if (e.deltaPiso !== undefined && Number.isFinite(e.deltaPiso)) dlo = Math.max(dlo, Math.min(e.deltaPiso - d0, 0));
      if (e.deltaMed && this.taxa_delta > 0) {
        const alc = this.taxa_delta * c.horizonte_taxa_s;
        dlo = Math.max(dlo, e.deltaMed[i] - d0 - alc);
        dhi = Math.min(dhi, e.deltaMed[i] - d0 + alc);
      }
      dlo = Math.min(dlo, 0); dhi = Math.max(dhi, 0); // sempre contém o eixo nominal
      return [dlo, dhi];
    });
    for (let i = 0; i < 4; i++) {
      const d0 = e.delta0[i];
      const ea = [Math.sin(d0), Math.cos(d0)]; // eixo nominal (x, y)
      const nb = [Math.cos(d0), -Math.sin(d0)]; // direção de δ crescente
      const ca = this._coluna(i, ea[0], ea[1]);
      const cb = this._coluna(i, nb[0], nb[1]);
      for (let k = 0; k < 5; k++) { B[k][2 * i] = ca[k]; B[k][2 * i + 1] = cb[k]; }
      if (e.falho[i]) continue; // lo = hi = 0
      lo[2 * i] = e.Tmin[i];
      hi[2 * i] = Math.max(e.Tmax[i], e.Tmin[i]);
      const aRef = Math.max(this.aAnt[i], e.Tmin[i], 0.05 * this.T_nom_N);
      const [dlo, dhi] = limD[i];
      lo[2 * i + 1] = aRef * Math.tan(dlo);
      hi[2 * i + 1] = aRef * Math.tan(dhi);
      custo[2 * i] = c.custo_a / this.T_nom_N;
      custo[2 * i + 1] = e.custo_b / this.T_nom_N;
    }
    // superfícies: aileron → Mx, leme → My, profundor → −Mz (profundor > 0 abaixa o nariz)
    const q = e.superficies_ativas ? Math.max(0, e.q_Pa) : 0;
    B[2][8] = this.k_ail * q;
    B[3][9] = this.k_leme * q;
    B[4][10] = -this.k_prof * q;
    for (let j = 0; j < 3; j++) {
      const lim = e.superficies_ativas ? this.lim_sup[j] : 0;
      lo[8 + j] = -lim; hi[8 + j] = lim;
      custo[8 + j] = c.custo_superficie / this.lim_sup[j];
    }
    // pesos do wrench normalizados
    const esc = [1, 1, c.escala_M_Nm, c.escala_M_Nm, c.escala_M_Nm].map((s, k) => (k < 2 ? this.T_nom_N * 4 : s));
    const W = e.pesos.map((p, k) => (p / esc[k]) ** 2);
    // H = BᵀWB + diag(custo²), f = BᵀWv
    const montar = (v, Wk) => {
      const H = Array.from({ length: n }, () => new Array(n).fill(0));
      const f = new Array(n).fill(0);
      for (let k = 0; k < 5; k++) {
        const Bk = B[k], wk = Wk[k];
        for (let i = 0; i < n; i++) {
          if (Bk[i] === 0) continue;
          f[i] += Bk[i] * wk * v[k];
          for (let j = 0; j < n; j++) H[i][j] += Bk[i] * wk * Bk[j];
        }
      }
      for (let i = 0; i < n; i++) H[i][i] += custo[i] ** 2 + 1e-18;
      return [H, f];
    };
    // |b| ≤ a·tan(Δ) é bilinear: resolve, reajusta os limites de b com o a obtido e repete (≤ 3 passes)
    const resolver = (H, f, passes = 3) => {
      let u = resolverQPCaixa(H, f, lo, hi, c.iter_max);
      for (let passe = 0; passe < passes; passe++) {
        let mudou = false;
        for (let i = 0; i < 4; i++) {
          if (e.falho[i]) continue;
          const a = Math.max(u[2 * i], e.Tmin[i]);
          const tlo = Math.tan(limD[i][0]);
          const thi = Math.tan(limD[i][1]);
          const nlo = a * tlo, nhi = a * thi;
          if (u[2 * i + 1] < nlo - 1 || u[2 * i + 1] > nhi + 1) mudou = true;
          lo[2 * i + 1] = nlo; hi[2 * i + 1] = nhi;
          // empuxo total √(a² + b²) ≤ T_max
          const bb = clamp(u[2 * i + 1], nlo, nhi);
          const aMax = Math.sqrt(Math.max(e.Tmin[i] ** 2, e.Tmax[i] ** 2 - bb * bb));
          if (u[2 * i] > aMax + 1) mudou = true;
          hi[2 * i] = Math.max(aMax, e.Tmin[i]);
        }
        if (!mudou) break;
        u = resolverQPCaixa(H, f, lo, hi, c.iter_max);
      }
      return u;
    };
    const wrench = (u) => [0, 1, 2, 3, 4].map((k) => B[k].reduce((s, x, j) => s + x * u[j], 0));
    // Prioridade em DOIS estágios (mínimos quadrados ponderados não dão prioridade estrita):
    //  1) componentes de baixa prioridade (padrão: guinada My) quase ignorados;
    //  2) rolagem/arfagem ficam presas ao que o estágio 1 conseguiu (peso alto), Fy volta ao peso normal
    //     (pode ceder um pouco) e a guinada usa o que sobra.
    const baixa = e.baixaPrioridade ?? c.baixa_prioridade;
    let u;
    if (baixa && baixa.length) {
      const W1 = W.map((w, k) => (baixa.includes(k) ? w * c.peso_estagio1_baixa ** 2 : w));
      u = resolver(...montar(e.v, W1));
      const ob1 = wrench(u);
      const v2 = e.v.map((x, k) => (baixa.includes(k) ? x : ob1[k]));
      const W2 = W.map((w, k) => (c.fixar_estagio2.includes(k) ? w * c.peso_estagio2_alta ** 2
        : baixa.includes(k) ? w * c.peso_estagio2_baixa ** 2 : w));
      // 2º estágio com os MESMOS limites do 1º (a solução do 1º é viável para os alvos presos); re-apertar os
      // limites bilineares aqui provoca colapso em cascata do empuxo.
      // e sem deixar o empuxo axial cair muito (reduzir empuxo também reduz o torque de reação: atalho ruim)
      for (let i = 0; i < 4; i++) {
        if (!e.falho[i]) lo[2 * i] = Math.min(hi[2 * i], Math.max(lo[2 * i], c.piso_a_estagio2 * u[2 * i]));
      }
      u = resolver(...montar(v2, W2), 0);
    } else {
      u = resolver(...montar(e.v, W));
    }
    const obtido = [0, 0, 0, 0, 0];
    for (let k = 0; k < 5; k++) for (let j = 0; j < n; j++) obtido[k] += B[k][j] * u[j];
    const a = [], b = [], T = [], delta = [];
    for (let i = 0; i < 4; i++) {
      a.push(u[2 * i]); b.push(u[2 * i + 1]);
      T.push(Math.min(Math.hypot(u[2 * i], u[2 * i + 1]), Math.max(e.Tmax[i], e.Tmin[i])));
      // desvio de inclinação limitado (b/a pode crescer quando a é pequeno)
      const desvio = clamp(Math.atan2(u[2 * i + 1], Math.max(u[2 * i], 1e-6)), limD[i][0], limD[i][1]);
      delta.push(clamp(e.delta0[i] + desvio, this.delta_min, this.delta_max));
      if (!e.falho[i]) this.aAnt[i] = u[2 * i];
    }
    return {
      a, b, T, delta,
      sup: { aileron: u[8], leme: u[9], profundor: u[10] },
      obtido, residuo: e.v.map((x, k) => x - obtido[k]),
    };
  }
}

// ============================================================================================
// CONTROLADOR DE VOO
// ============================================================================================
export class ControladorVoo {
  /**
   * @param projeto objeto do projeto.json
   * @param massaInercia { massa_kg, cg_O_m, I_cg, I_inv }
   * @param opcoes sobrescritas de CONFIG_CONTROLE (mesma estrutura)
   */
  constructor(projeto, massaInercia, opcoes = {}) {
    this.projeto = projeto;
    this.mi = massaInercia;
    this.cfg = mesclar(CONFIG_CONTROLE, opcoes);
    this.g = projeto.constantes.g;                      // [m/s²]
    this.alocador = new Alocador(projeto, massaInercia.cg_O_m, this.cfg.alocacao);
    // rotor diagonalmente oposto a cada um (o mais distante no plano x–z)
    const P = projeto.rotores.posicoes_m;
    this.diagonal = P.map((p, i) => {
      let jm = i, dm = -1;
      P.forEach((q, j) => { const d = Math.hypot(p[0] - q[0], p[2] - q[2]); if (d > dm) { dm = d; jm = j; } });
      return jm;
    });
    this.I = massaInercia.I_cg;                         // [kg·m²]
    this.Idiag = [this.I[0][0], this.I[1][1], this.I[2][2]];
    this.reiniciar();
  }

  /** Zera integradores e memórias. */
  reiniciar() {
    this.iAcc = [0, 0, 0];      // [m/s²] integradores da malha de velocidade (mundo)
    this.iTaxa = [0, 0, 0];     // [N·m] integradores da malha de taxa (corpo)
    this.dAlfaInt = 0;          // [rad] integrador de partilha de sustentação
    this.delta0 = null;         // [rad] inclinação coletiva dos rotores
    this.Fb_filt = null;        // [N] força filtrada pedida aos rotores (corpo x, y)
    this.alfaFilt = 0;          // [rad]
    this.psiArFilt = null;      // [rad] direção filtrada do vento relativo (rumo do ar)
    this.Vref = null;           // [m/s]
    this.posMem = null;         // [m] posição de espera
    this.rumoMem = null;        // [rad]
    this.modoAnt = null;
    this.tocou = false; this.t_toque = 0; this.t_inicioPouso = 0; this.t_apoio = null;
    this.corteConcluido = false; // [-] corte de empuxo do pouso terminado (lido pelo piloto)
    this.residuoAnt = [0, 0, 0, 0, 0];
    this.TmaxAdapt = [null, null, null, null];
    this.bracoCmd = null; this.asaCmd = null;
    this.iEstrada = 0;
    this.t = 0;
    this.diag = {};
  }

  /** V de estol com flaps [m/s]: √(2 m g/(ρ S CLmax_flaps)). */
  Vestol(rho, massa) {
    const a = this.projeto.asa;
    return Math.sqrt((2 * massa * this.g) / (rho * a.area_m2 * a.CLmax_flaps));
  }

  /** Flap agendado [rad] em função de V/Vs. */
  _flap(vr) {
    const f = this.cfg.frente.flap;
    const lim = Math.min(f.flap_max_rad, this.projeto.asa.flap.deflexao_max_rad);
    return lim * clamp((f.V_sobre_Vs_zero - vr) / (f.V_sobre_Vs_zero - f.V_sobre_Vs_cheio), 0, 1);
  }

  /** Força aerodinâmica medida (L, D da telemetria) reconstruída no MUNDO [N]. */
  _forcaAeroMundo(tele) {
    const ae = tele.aero;
    const u = tele.u_ar_corpo;
    if (!ae || !u) return [0, 0, 0];
    const V = norm(u);
    // só confiável em voo à frente: em baixa velocidade ou com escoamento vindo de baixo/de trás (descida
    // vertical, esteira dos rotores) a direção de L/D gira com qualquer deriva e a pré-alimentação vira
    // realimentação positiva de atitude → atenua com V e com a fração frontal do escoamento
    const c = this.cfg.alocacao;
    const fV = clamp((V - c.ff_aero_V_m_s[0]) / (c.ff_aero_V_m_s[1] - c.ff_aero_V_m_s[0]), 0, 1);
    const fFrente = clamp((u[0] / Math.max(V, 1e-9) - 0.7) / 0.2, 0, 1); // cos α: 0,7 → 0; 0,9 → 1
    const f = fV * fFrente;
    if (f <= 0) return [0, 0, 0];
    const w = scale(u, -1 / V); // direção do ar sobre o corpo (corpo)
    const dirL = normalize(cross([w[0], w[1], 0], [0, 0, 1])); // ⟂ ao escoamento no plano x–y, para cima
    const Fb = add(scale(dirL, ae.L_N || 0), scale(w, ae.D_N || 0));
    return scale(qRot(tele.q, Fb), c.ff_aero * f);
  }

  /**
   * Um passo do controle.
   * @param dt [s]
   * @param tele telemetria (CONTRATO §4.8)
   * @param ref referência: { modo, pos_m?, vel_m_s?, V_m_s?, altitude_m?, rumo_rad?, vz_m_s?, linha?: {origem_m, rumo_rad},
   *                          abertura_braco_cmd?, abertura_asa_cmd?, frear? }
   * @returns comandos (CONTRATO §4.7)
   */
  passo(dt, tele, ref = {}) {
    this.t += dt;
    const modo = ref.modo || 'pairar';
    const e = qToEuler(tele.q);
    if (this.rumoMem === null) this.rumoMem = e.psi;
    if (this.bracoCmd === null) this.bracoCmd = (tele.rotores?.[0]?.abertura_braco ?? 1) > 0.5 ? 1 : 0;
    if (this.asaCmd === null) this.asaCmd = (tele.abertura_asa ?? 0) > 0.5 ? 1 : 0;
    if (ref.abertura_braco_cmd !== undefined) this.bracoCmd = ref.abertura_braco_cmd;
    if (ref.abertura_asa_cmd !== undefined) this.asaCmd = ref.abertura_asa_cmd;

    if (modo !== this.modoAnt) this._trocaModo(this.modoAnt, modo, tele, e);
    this.modoAnt = modo;

    if (modo === 'solo') return this._comandosSolo(tele, 'voo');
    if (modo === 'estrada') return this._passoEstrada(dt, tele, ref, e);

    const ctx = this._contexto(tele, e);
    let lei;
    if (modo === 'transicao' || modo === 'cruzeiro') {
      this.bracoCmd = 1; this.asaCmd = 1;
      lei = this._leiFrente(dt, tele, ref, ctx, modo);
    } else {
      this.bracoCmd = 1;
      lei = this._leiPairar(dt, tele, ref, ctx, modo);
      if (lei.solo) return this._comandosSolo(tele, 'voo');
    }
    return this._atitudeEAlocacao(dt, tele, ctx, lei);
  }

  _trocaModo(antigo, novo, tele, e) {
    if (novo === 'solo' || novo === 'estrada') {
      this.iAcc = [0, 0, 0]; this.iTaxa = [0, 0, 0]; this.dAlfaInt = 0; this.iEstrada = 0;
    }
    if (novo === 'pouso') { this.tocou = false; this.t_inicioPouso = this.t; this.t_apoio = null; this.corteConcluido = false; }
    if (novo === 'transicao' || novo === 'cruzeiro') {
      if (antigo !== 'transicao' && antigo !== 'cruzeiro') { this.Vref = null; this.psiArFilt = null; }
    }
    if (novo === 'pairar' || novo === 'subida' || novo === 'pouso') {
      if (antigo === 'transicao' || antigo === 'cruzeiro') {
        // traz o integrador horizontal para perto de zero (lei de pairar não tem arrasto de cruzeiro)
        this.iAcc[0] *= 0.3; this.iAcc[2] *= 0.3;
      }
      // ponto de espera = ponto de parada previsto (evita frenagem brusca ao entrar com velocidade residual)
      const v = tele.vel_m_s, a = this.cfg.posicao.a_frenagem_m_s2;
      const vh = Math.hypot(v[0], v[2]);
      this.posMem = [tele.pos_m[0] + v[0] * vh / (2 * a), tele.pos_m[1], tele.pos_m[2] + v[2] * vh / (2 * a)];
      this.rumoMem = e.psi;
    }
  }

  /** Soma dos empuxos máximos estimados dos rotores não falhos [N] (último cálculo ou estimativa de pairar). */
  _TmaxSoma(ctx) {
    const T = this.diag.Tmax || [0, 1, 2, 3].map(() => this.alocador.Tmax(ctx.rho));
    // com UM rotor parado, o equilíbrio de rolagem E arfagem obriga o rotor diagonalmente oposto a ~0
    // (rotores num retângulo): só os dois vizinhos sustentam. Pedir mais que isso faz a alocação trocar
    // atitude por empuxo vertical inatingível.
    // Generalizando (rotor parado OU com potência reduzida): sem momento de rolagem e arfagem os rotores de uma
    // mesma diagonal levam ~o mesmo empuxo → cada diagonal soma 2·min(T_i, T_oposto)
    const Te = T.map((x, i) => (ctx.falho[i] ? 0 : x));
    let soma = 0;
    for (let i = 0; i < 4; i++) soma += Math.min(Te[i], Te[this.diagonal[i]]);
    return soma;
  }

  _contexto(tele, e) {
    const m = tele.massa_kg ?? this.mi.massa_kg;
    const rho = tele.rho ?? this.projeto.constantes.rho0;
    const falho = [0, 1, 2, 3].map((i) => !!tele.rotores?.[i]?.falho);
    const saturado = [0, 1, 2, 3].map((i) => !!tele.rotores?.[i]?.saturado && !falho[i]);
    const deltaMed = [0, 1, 2, 3].map((i) => tele.rotores?.[i]?.delta_rad ?? 0);
    const u = tele.u_ar_corpo || qRotInv(tele.q, sub(tele.vel_m_s, tele.vento_m_s || [0, 0, 0]));
    const V_ar = tele.V_ar_m_s ?? norm(u);
    const Vs = this.Vestol(rho, m);
    const abertAsa = tele.abertura_asa ?? 0;
    const base = (tele.altitude_m ?? tele.pos_m[1]) - tele.pos_m[1]; // [m] altitude − y
    return {
      m, rho, falho, saturado, deltaMed, u, V_ar, Vs, vr: V_ar / Vs, abertAsa, base, euler: e,
      algumFalho: falho.some((x) => x), algumSat: saturado.some((x) => x),
      noChao: !!(tele.rodas && (tele.rodas.no_chao || tele.rodas.tocando)),
      F_aero_w: this._forcaAeroMundo(tele),
    };
  }

  // ----------------------------------------------------------------------------------------
  // Lei de PAIRAR / SUBIDA / POUSO
  // ----------------------------------------------------------------------------------------
  _leiPairar(dt, tele, ref, ctx, modo) {
    const cP = this.cfg.posicao, cV = this.cfg.velocidade, cA = this.cfg.atitude;
    const { m } = ctx;
    const g = this.g;
    if (!this.posMem) this.posMem = tele.pos_m.slice();
    const pref = (ref.pos_m || this.posMem).slice();
    if (ref.altitude_m !== undefined) pref[1] = ref.altitude_m - ctx.base;
    // com rotor falho a guinada é sacrificada: sem manter rumo, só amortece a taxa de guinada (evita que um
    // erro de rumo grande durante o giro contamine os erros de rolagem/arfagem)
    const psiDes = ctx.algumFalho ? ctx.euler.psi : (ref.rumo_rad ?? this.rumoMem);
    const vff = ref.vel_m_s || [0, 0, 0];
    const pos = tele.pos_m, vel = tele.vel_m_s;

    // posição → velocidade
    const ep = sub(pref, pos);
    // perfil de velocidade: linear perto do alvo, √(2·a·e) longe (frenagem possível), saturado em v_h_max
    const eh = Math.hypot(ep[0], ep[2]);
    const vhMod = Math.min(cP.Kp_h_1_s * eh, Math.sqrt(2 * cP.a_frenagem_m_s2 * eh), cP.v_h_max_m_s);
    let vc = eh > 1e-9 ? [ep[0] / eh * vhMod, 0, ep[2] / eh * vhMod] : [0, 0, 0];
    vc = [vc[0] + vff[0], 0, vc[2] + vff[2]];
    const vzSub = modo === 'subida' && ref.vz_m_s ? Math.abs(ref.vz_m_s) : cP.vz_subida_max_m_s;
    const vzDes = ref.vz_m_s && modo !== 'subida' ? Math.abs(ref.vz_m_s) : cP.vz_descida_max_m_s;
    vc[1] = clamp(cP.Kp_z_1_s * ep[1] + vff[1], -vzDes, vzSub);

    // pouso: descida programada, desacelerando perto do chão
    let fatorCorte = 1;
    if (modo === 'pouso') {
      const cPo = this.cfg.pouso;
      const h = tele.h_rodas_m ?? Math.max(0, (tele.h_agl_m ?? pos[1]) - 1);
      const vzProg = Math.abs(ref.vz_m_s ?? 1.5);
      const vRampa = cPo.a_inicio_m_s2 * Math.max(0, this.t - this.t_inicioPouso);
      vc[1] = -Math.min(vzProg, vRampa + cPo.v_toque_m_s, Math.sqrt(cPo.v_toque_m_s ** 2 + 2 * cPo.a_arredondamento_m_s2 * h),
        Math.max(cPo.v_toque_m_s, cPo.K_h_1_s * h));
      if (!this.tocou && tele.rodas && (tele.rodas.tocando || tele.rodas.no_chao)) {
        this.tocou = true; this.t_toque = this.t; this.t_apoio = null;
      }
      if (this.tocou) {
        // o empuxo só começa a ser cortado com as 4 rodas carregadas (forcas_normais_N); até lá o veículo
        // continua nivelado (inclinação máx. 0) descendo devagar sobre as rodas que faltam. Sem o dado de
        // forças normais, ou se uma roda não carrega em t_max_espera_apoio_s, corta assim mesmo.
        const Fn = tele.rodas?.forcas_normais_N;
        const limiar = cPo.limiar_apoio_frac * m * g / 4; // [N] por roda
        const apoiado = !Array.isArray(Fn) || Fn.length < 4 || Fn.every((f) => f > limiar);
        if (this.t_apoio === null && (apoiado || this.t - this.t_toque > cPo.t_max_espera_apoio_s)) this.t_apoio = this.t;
        if (this.t_apoio !== null) {
          // rampa suave (cosseno): sem degrau de empuxo no início nem no fim do corte
          const x = clamp((this.t - this.t_apoio) / cPo.tempo_corte_s, 0, 1);
          fatorCorte = 0.5 * (1 + Math.cos(Math.PI * x));
          if (x >= 1) { this.corteConcluido = true; return { solo: true }; }
        }
      }
    }

    // velocidade → aceleração
    const ev = sub(vc, vel);
    const Kv = [cV.Kv_h_1_s, cV.Kv_z_1_s, cV.Kv_h_1_s];
    const Ki = [cV.Ki_h_1_s2, cV.Ki_z_1_s2, cV.Ki_h_1_s2];
    const congelar = ctx.algumSat || this.tocou || (ctx.noChao && modo !== 'subida')
      || Math.abs(this.residuoAnt[1]) > 0.05 * m * g;
    for (let k = 0; k < 3; k++) {
      const di = Ki[k] * ev[k] * dt;
      const reduz = Math.sign(di) !== Math.sign(this.iAcc[k]);
      // no chão só o integrador vertical age (decolagem); horizontais congelam
      const chaoH = ctx.noChao && k !== 1;
      if ((!congelar && !chaoH) || reduz) this.iAcc[k] = clamp(this.iAcc[k] + di, -cV.i_max_m_s2[k], cV.i_max_m_s2[k]);
    }
    if (ctx.noChao) { this.iAcc[0] *= 0.99; this.iAcc[2] *= 0.99; }
    let a = [Kv[0] * ev[0] + this.iAcc[0], Kv[1] * ev[1] + this.iAcc[1], Kv[2] * ev[2] + this.iAcc[2]];
    const ah = Math.hypot(a[0], a[2]);
    const ahMax = Math.min(cV.a_h_max_m_s2, g * Math.tan(cA.inclinacao_max_rad));
    if (ah > ahMax) {
      a[0] *= ahMax / ah; a[2] *= ahMax / ah;
      // anti-windup: desfaz a integração horizontal deste passo quando a aceleração satura
      for (const k of [0, 2]) this.iAcc[k] -= Ki[k] * ev[k] * dt * (Math.sign(ev[k]) === Math.sign(this.iAcc[k]) ? 1 : 0);
    }
    a[1] = clamp(a[1], cV.a_z_min_m_s2, cV.a_z_max_m_s2);
    if (ctx.noChao) { a[0] = 0; a[2] = 0; }

    // força desejada no mundo [N] (descontada a aerodinâmica medida)
    let Fw = sub(scale([a[0], a[1] + g, a[2]], m), ctx.F_aero_w);
    if (Fw[1] < 0.1 * m * g) Fw[1] = 0.1 * m * g;
    // prioridade à força vertical: a horizontal só usa a sobra de empuxo disponível (com reserva p/ momentos)
    const Tdisp = cV.fracao_empuxo_util * this._TmaxSoma(ctx); // [N]
    Fw[1] = Math.min(Fw[1], Tdisp * Math.cos(cV.reserva_horizontal_rad));
    const FhMax = Math.sqrt(Math.max(0, Tdisp * Tdisp - Fw[1] * Fw[1]));
    const Fh = Math.hypot(Fw[0], Fw[2]);
    if (Fh > FhMax) { Fw[0] *= FhMax / Fh; Fw[2] *= FhMax / Fh; }
    // eixo y desejado com limite de inclinação
    let by = normalize(Fw);
    // asa aberta com vento relativo: inclinação menor (evita α alto/estol da asa ao frear cabrando)
    // (mistura contínua entre 4 e 8 m/s: um salto do limite fazia o veículo cabrar de repente ao frear)
    const wTilt = ctx.abertAsa > 0.5 ? clamp((ctx.V_ar - 4) / 4, 0, 1) : 0;
    const tiltMax = this.tocou ? 0 : lerp(cA.inclinacao_max_rad, cA.inclinacao_max_asa_rad, wTilt);
    const ang = Math.acos(clamp(by[1], -1, 1));
    if (ang > tiltMax) {
      const hz = Math.hypot(by[0], by[2]);
      const s = Math.sin(tiltMax) / Math.max(hz, 1e-9);
      by = [by[0] * s, Math.cos(tiltMax), by[2] * s];
    }
    const xc = [Math.cos(psiDes), 0, -Math.sin(psiDes)];
    // asa aberta com escoamento frontal: limita a arfagem cabrada para que α não passe de alfa_lim_pairar
    // (ao trocar da lei de voo à frente para esta, frear cabrando estolava a asa com vento forte)
    if (!this.tocou && ctx.abertAsa > 0.5 && ctx.u[0] > 0.5 * cA.V_lim_alfa_pairar_m_s) {
      const alfa = tele.alfa_rad ?? Math.atan2(-ctx.u[1], ctx.u[0]);
      // abaixo de V_lim o limite relaxa continuamente (+0,5 rad em 0,5·V_lim): sem salto de referência
      const relax = 0.5 * clamp(1 - (ctx.u[0] - 0.5 * cA.V_lim_alfa_pairar_m_s) / (0.5 * cA.V_lim_alfa_pairar_m_s), 0, 1);
      const thMax = ctx.euler.theta + (cA.alfa_lim_pairar_rad + relax - alfa); // [rad]
      const bx0 = dot(by, xc);
      const thBy = Math.atan2(-bx0, by[1]); // [rad] arfagem cabrada pedida
      if (thBy > thMax) {
        const n = normalize(sub(by, scale(xc, bx0)));
        by = sub(scale(n, Math.cos(thMax)), scale(xc, Math.sin(thMax)));
      }
    }
    const bz = normalize(cross(xc, by));
    const bx = cross(by, bz);
    const qDes = quatDeMatriz([[bx[0], by[0], bz[0]], [bx[1], by[1], bz[1]], [bx[2], by[2], bz[2]]]);
    const byAtual = qRot(tele.q, [0, 1, 0]);
    const Tcol = Math.max(0, dot(Fw, byAtual)) * fatorCorte;

    // asa aberta em pairar: flap agendado (baixo em baixa velocidade)
    const flap = ctx.abertAsa > 0.05 && this.cfg.frente.flap_em_pairar ? this._flap(ctx.vr) : 0;

    this.diag = { ...this.diag, lei: 'pairar', vc, a, Fw, Tcol, fatorCorte };
    const pesos = ctx.algumFalho ? this.cfg.alocacao.pesos_falha : this.cfg.alocacao.pesos_pairar;
    // δ coletivo volta para 0 (vertical)
    return {
      qDes, omegaFF: [0, 0, 0], Fb: [0, Tcol], delta0Alvo: 0, sigma: 0, pesos,
      custo_b: this.cfg.alocacao.custo_b_pairar, flap, fatorCorte, congelarTaxa: this.tocou || ctx.noChao,
      baixaPrioridade: ctx.algumFalho ? this.cfg.alocacao.baixa_prioridade_falha : undefined,
    };
  }

  // ----------------------------------------------------------------------------------------
  // Lei de VOO À FRENTE (transição e cruzeiro)
  // ----------------------------------------------------------------------------------------
  _leiFrente(dt, tele, ref, ctx, modo) {
    const c = this.cfg.frente;
    const { m, V_ar, Vs, vr } = ctx;
    const g = this.g;
    const pos = tele.pos_m, vel = tele.vel_m_s;
    const vento = tele.vento_m_s || [0, 0, 0];
    const wh = [vento[0], 0, vento[2]];

    // rumo do trajeto e eixos horizontais
    const psiT = ref.rumo_rad ?? ref.linha?.rumo_rad ?? this.rumoMem;
    this.rumoMem = psiT;
    const d = [Math.cos(psiT), 0, -Math.sin(psiT)];
    const rgt = [Math.sin(psiT), 0, Math.cos(psiT)];

    // rampa da velocidade de referência (velocidade do AR ao longo do rumo)
    const vAr = sub(vel, vento);
    if (this.Vref === null) this.Vref = Math.max(0, dot([vAr[0], 0, vAr[2]], d));
    const Valvo = ref.V_m_s ?? this.Vref;
    this.Vref += clamp(Valvo - this.Vref, -c.a_desacel_m_s2 * dt, c.a_acel_m_s2 * dt);
    const Vr = Math.max(0, this.Vref);

    // desvio lateral da linha
    let vxt = 0, xt = 0;
    if (ref.linha) {
      xt = dot(sub(pos, ref.linha.origem_m), rgt);
      vxt = clamp(-c.K_xt_1_s * xt, -c.v_xt_max_m_s, c.v_xt_max_m_s);
    }
    // velocidade de solo desejada: mistura guia-por-solo (baixa V) e guia-por-ar com correção de deriva
    const mix = clamp((Vr - c.V_mistura_ar_m_s[0]) / (c.V_mistura_ar_m_s[1] - c.V_mistura_ar_m_s[0]), 0, 1);
    const vg1 = add(scale(d, Vr), scale(rgt, vxt));
    const sc = clamp((vxt - dot(wh, rgt)) / Math.max(Vr, 1), -0.5, 0.5);
    const dAr = add(scale(d, Math.sqrt(1 - sc * sc)), scale(rgt, sc));
    const vg2 = add(scale(dAr, Vr), wh);
    const vgDes = add(scale(vg1, 1 - mix), scale(vg2, mix));

    // altitude
    const yRef = ref.altitude_m !== undefined ? ref.altitude_m - ctx.base : (this.posMem ? this.posMem[1] : pos[1]);
    if (!this.posMem) this.posMem = pos.slice();
    const vzCmd = clamp(c.Kp_alt_1_s * (yRef - pos[1]) + (ref.vz_ff_m_s ?? 0), -c.vz_max_m_s, c.vz_max_m_s);

    // velocidade → aceleração (eixos rumo/lateral/vertical)
    const ev = sub(vgDes, [vel[0], 0, vel[2]]);
    const eAl = dot(ev, d), eLat = dot(ev, rgt), eZ = vzCmd - vel[1];
    const congelar = ctx.algumSat || Math.abs(this.residuoAnt[0]) > 0.05 * m * g || Math.abs(this.residuoAnt[1]) > 0.05 * m * g;
    // integradores guardados no mundo; projeta nos eixos do rumo
    let iAl = dot(this.iAcc, d), iLat = dot(this.iAcc, rgt), iZ = this.iAcc[1];
    const integra = (i, di, lim) => ((!congelar || Math.sign(di) !== Math.sign(i)) ? clamp(i + di, -lim, lim) : i);
    iAl = integra(iAl, c.Ki_ao_longo_1_s2 * eAl * dt, this.cfg.velocidade.i_max_m_s2[0]);
    iLat = integra(iLat, c.Ki_lateral_1_s2 * eLat * dt, this.cfg.velocidade.i_max_m_s2[2]);
    iZ = integra(iZ, c.Ki_z_1_s2 * eZ * dt, this.cfg.velocidade.i_max_m_s2[1]);
    this.iAcc = [d[0] * iAl + rgt[0] * iLat, iZ, d[2] * iAl + rgt[2] * iLat];
    const aAl = clamp(c.Kv_ao_longo_1_s * eAl + iAl, c.a_ao_longo_lim_m_s2[0], c.a_ao_longo_lim_m_s2[1]);
    const aLat = c.Kv_lateral_1_s * eLat + iLat;
    const aZ = clamp(c.Kv_z_1_s * eZ + iZ, c.a_z_lim_m_s2[0], c.a_z_lim_m_s2[1]);

    // rumo do nariz: em alta V segue a direção REAL do vento relativo (β → 0, curva coordenada feita pela
    // rolagem); em baixa V mantém o rumo pedido. Mistura contínua pelo ângulo.
    // (filtrada: em turbulência a direção instantânea do ar oscila e o nariz não deve persegui-la)
    const psiArInst = Math.hypot(vAr[0], vAr[2]) > 1 ? Math.atan2(-vAr[2], vAr[0]) : psiT;
    if (this.psiArFilt === null) this.psiArFilt = psiArInst;
    // previsão: em curva coordenada a direção do ar gira a ψ̇ = −g·tanφ/V (φ medido); o filtro só corrige o resto
    const psiPontoPrev = -g * Math.tan(clamp(ctx.euler.phi, -1, 1)) / Math.max(V_ar, 10);
    this.psiArFilt += psiPontoPrev * dt + envolver(psiArInst - this.psiArFilt) * Math.min(1, dt / c.tau_rumo_ar_s);
    const psiAr = this.psiArFilt;
    const wPsi = clamp((V_ar - c.V_coordenado_m_s[0]) / (c.V_coordenado_m_s[1] - c.V_coordenado_m_s[0]), 0, 1);
    let psiDes = psiT + wPsi * envolver(psiAr - psiT);
    // arredondamento para toque nas rodas: nariz alinhado com a TRAJETÓRIA de solo (tira o caranguejo; a
    // deriva lateral é segurada pela rolagem) — tocar caranguejado e frear causa cavalo-de-pau
    if (ref.alinhar_solo && Math.hypot(vel[0], vel[2]) > 5) psiDes = Math.atan2(-vel[2], vel[0]);
    // rolagem para a aceleração lateral (curva coordenada)
    const lim = c.rolagem_max_rad;
    const phiDes = clamp(Math.atan2(aLat, g), -lim, lim);
    const aLatEf = g * Math.tan(phiDes);
    const ah = add(scale(d, aAl), scale(rgt, aLatEf));
    // força desejada total no mundo, menos a aerodinâmica medida → o que falta aos rotores
    const Fneed = sub(scale([ah[0], aZ + g, ah[2]], m), ctx.F_aero_w);

    // ----- partilha de sustentação → α desejado -----
    const sV = interp(c.partilha_rotores.V_sobre_Vs, c.partilha_rotores.fracao, vr);
    const s = 1 - (1 - sV) * ctx.abertAsa; // fração dos rotores
    const frac = Fneed[1] / (m * g);
    const errP = frac - s; // > 0: rotores carregam mais que o desejado → mais α
    const wAsa = clamp((vr - c.asa_efetiva_V_sobre_Vs[0]) / (c.asa_efetiva_V_sobre_Vs[1] - c.asa_efetiva_V_sobre_Vs[0]), 0, 1) * ctx.abertAsa;
    const margem = tele.aero?.margem_estol ?? 1;
    let alfaMax = c.alfa_max_rad - c.K_alfa_margem_rad * Math.max(0, c.margem_estol_min - margem);
    if (tele.aero?.estolada && V_ar > 0.7 * Vs) alfaMax = Math.min(alfaMax, interp(c.alfa_base.V_sobre_Vs, c.alfa_base.alfa_rad, vr) - 0.03);
    const alfaBase = interp(c.alfa_base.V_sobre_Vs, c.alfa_base.alfa_rad, vr);
    const alfaSemInt = alfaBase + c.K_p_partilha_rad * errP * wAsa;
    const dInt = c.K_i_partilha_rad_s * errP * wAsa * dt;
    const alfaTent = alfaSemInt + this.dAlfaInt;
    const travado = (alfaTent >= alfaMax && dInt > 0) || (alfaTent <= c.alfa_min_rad && dInt < 0);
    if (!travado) this.dAlfaInt = clamp(this.dAlfaInt + dInt, c.dalfa_int_lim_rad[0], c.dalfa_int_lim_rad[1]);
    const alfaDes = clamp(alfaSemInt + this.dAlfaInt, c.alfa_min_rad, alfaMax);

    // ----- arfagem: θ_des = θ + (α_des − α) em V alta; θ fixo em V baixa -----
    const alfaMed = tele.alfa_rad ?? Math.atan2(-ctx.u[1], ctx.u[0]);
    this.alfaFilt += (alfaMed - this.alfaFilt) * Math.min(1, dt / c.tau_alfa_s);
    const wA = clamp((V_ar - c.V_mistura_alfa_m_s[0]) / (c.V_mistura_alfa_m_s[1] - c.V_mistura_alfa_m_s[0]), 0, 1);
    const thetaAlfa = ctx.euler.theta + clamp(alfaDes - this.alfaFilt, -c.dalfa_max_rad, c.dalfa_max_rad);
    const thetaDes = clamp(lerp(c.theta_baixa_V_rad, thetaAlfa, wA), -0.26, 0.35);
    const qDes = qFromEuler(phiDes, thetaDes, psiDes);
    // taxa de curva coordenada: ψ̇ = −g·tanφ/V (φ > 0 curva à direita, ψ diminui)
    const psiPonto = (-g * Math.tan(phiDes) / Math.max(V_ar, 10)) * wA;
    const omegaFF = qRotInv(tele.q, [0, psiPonto, 0]);

    // ----- força pedida aos rotores no corpo e inclinação coletiva -----
    const Fb3 = qRotInv(tele.q, Fneed);
    if (!this.Fb_filt) this.Fb_filt = [Fb3[0], Fb3[1]];
    const kf = Math.min(1, dt / c.tau_forca_s);
    this.Fb_filt[0] += (Fb3[0] - this.Fb_filt[0]) * kf;
    this.Fb_filt[1] += (Fb3[1] - this.Fb_filt[1]) * kf;
    const ag = c.inclinacao;
    const dMin = interp(ag.V_sobre_Vs, ag.delta_min_rad, vr * ctx.abertAsa);
    let dMax = interp(ag.V_sobre_Vs, ag.delta_max_rad, vr * ctx.abertAsa);
    dMax = Math.max(dMin, dMax - c.K_delta_margem_rad * Math.max(0, c.margem_estol_min - margem) * wAsa);
    const deltaForca = Math.atan2(this.Fb_filt[0], this.Fb_filt[1]);
    const delta0Alvo = clamp(deltaForca, dMin, dMax);

    const sigma = 1 - s;
    const ca = this.cfg.alocacao;
    const pesos = ca.pesos_pairar.map((p, k) => lerp(p, ca.pesos_frente[k], sigma));
    const flap = ctx.abertAsa > 0.05 ? this._flap(vr) : 0;
    this.diag = {
      ...this.diag, lei: 'frente', Vref: Vr, vgDes, alfaDes, alfaMax, thetaDes, phiDes, psiDes, frac, s, errP,
      dAlfaInt: this.dAlfaInt, delta0Alvo, dMin, dMax, xt, Fneed, Fb: Fb3,
    };
    return {
      qDes, omegaFF, Fb: [Fb3[0], Fb3[1]], delta0Alvo, sigma, pesos,
      custo_b: lerp(ca.custo_b_pairar, ca.custo_b_frente, sigma), flap, fatorCorte: 1, congelarTaxa: false,
    };
  }

  // ----------------------------------------------------------------------------------------
  // Atitude → taxa → momentos → alocação → comandos
  // ----------------------------------------------------------------------------------------
  _atitudeEAlocacao(dt, tele, ctx, lei) {
    const cA = this.cfg.atitude, cT = this.cfg.taxa;
    const q = tele.q, w = tele.omega_rad_s;
    // erro de atitude no corpo: q_e = q⁻¹·q_des → 2·vec(q_e)
    let qe = qMul(qConj(q), lei.qDes);
    if (qe[0] < 0) qe = qe.map((x) => -x);
    const eAtt = [2 * qe[1], 2 * qe[2], 2 * qe[3]];
    const sg = lei.sigma;
    const wDes = [0, 1, 2].map((k) => {
      const Kp = lerp(cA.Kp_1_s[k], cA.Kp_frente_1_s[k], sg);
      return clamp(Kp * eAtt[k] + lei.omegaFF[k], -cA.omega_max_rad_s[k], cA.omega_max_rad_s[k]);
    });
    const ew = sub(wDes, w);
    for (let k = 0; k < 3; k++) {
      const di = cT.Ki_1_s2[k] * this.Idiag[k] * ew[k] * dt;
      const resid = Math.abs(this.residuoAnt[2 + k]) > cT.limiar_residuo_Nm;
      const reduz = Math.sign(di) !== Math.sign(this.iTaxa[k]);
      // integração condicional: com a malha de taxa saturada (erro grande, transitório) o integrador não acumula
      const satTaxa = Math.abs(cT.Kp_1_s[k] * ew[k]) > cT.frac_integrar_alfa * cT.alfa_max_rad_s2[k];
      if (lei.congelarTaxa) this.iTaxa[k] *= 0.98;
      else if (satTaxa && !reduz) { /* congela */ }
      else if ((!resid && !ctx.algumSat) || reduz) this.iTaxa[k] = clamp(this.iTaxa[k] + di, -cT.i_max_Nm[k], cT.i_max_Nm[k]);
    }
    const Iw = [0, 1, 2].map((k) => this.I[k][0] * w[0] + this.I[k][1] * w[1] + this.I[k][2] * w[2]);
    const giro = cross(w, Iw);
    const alfaAng = [0, 1, 2].map((k) => clamp(cT.Kp_1_s[k] * ew[k], -cT.alfa_max_rad_s2[k], cT.alfa_max_rad_s2[k]));
    const Ialfa = [0, 1, 2].map((k) => this.I[k][0] * alfaAng[0] + this.I[k][1] * alfaAng[1] + this.I[k][2] * alfaAng[2]);
    const Mdes = [0, 1, 2].map((k) => Ialfa[k] + this.iTaxa[k] + giro[k]);
    // pré-alimentação da instabilidade direcional (momento de Munk do corpo > estabilidade da deriva):
    // M_guinada_aero ≈ +k·q·β; compensa com −k·q·β (q só da componente frontal, β pequeno)
    {
      const ux = ctx.u[0];
      if (ux > 5) {
        const beta = Math.atan2(ctx.u[2], ux);
        const qf = 0.5 * ctx.rho * (ux * ux + ctx.u[2] * ctx.u[2]);
        Mdes[1] -= cT.ff_guinada_beta_Nm_rad_Pa * qf * clamp(beta, -0.35, 0.35);
      }
    }

    // inclinação coletiva dos rotores (limitada em taxa)
    const ca = this.cfg.alocacao;
    if (this.delta0 === null) this.delta0 = ctx.deltaMed.reduce((s, x) => s + x, 0) / 4;
    const taxaD = this.cfg.frente.taxa_delta0_rad_s * dt;
    // piso de inclinação em voo à frente: o ar deve entrar no disco por cima (V_axial ≥ V_axial_min);
    // rotor inclinado para trás com escoamento de baixo entra em anel de vórtice/moinho na planta real e
    // o empuxo some (perda de controle de arfagem na transição de volta com rajadas)
    let deltaPiso = -Infinity;
    {
      const uxy = Math.hypot(ctx.u[0], ctx.u[1]);
      const cF = this.cfg.frente;
      if (ctx.u[0] > cF.piso_axial_V_m_s && uxy > 1) {
        deltaPiso = Math.atan2(-ctx.u[1], ctx.u[0]) + Math.asin(Math.min(1, cF.V_axial_min_m_s / uxy));
        deltaPiso = Math.min(deltaPiso, this.alocador.delta_max);
      }
    }
    const dMin = Math.max(this.alocador.delta_min, deltaPiso);
    this.delta0 = clamp(this.delta0 + clamp(lei.delta0Alvo - this.delta0, -taxaD, taxaD), dMin, this.alocador.delta_max);
    const delta0 = [this.delta0, this.delta0, this.delta0, this.delta0];

    // limites de empuxo por rotor
    const Tmax = [], Tmin = [];
    for (let i = 0; i < 4; i++) {
      const di = ctx.deltaMed[i];
      const Va = ctx.u[0] * Math.sin(di) + ctx.u[1] * Math.cos(di); // [m/s] velocidade axial (entrando no disco)
      let Tm = this.alocador.Tmax(ctx.rho, Va);
      const r = tele.rotores?.[i];
      // falha parcial (motores redundantes: um de 2 motores parado → fracao_potencia 0,5): T ∝ P^(2/3)
      const fp = clamp(r?.fracao_potencia ?? 1, 0, 1);
      if (fp < 1) Tm *= Math.cbrt(fp * fp);
      // teto informado pela planta (potência do motor e da bateria na condição atual). Com piso relativo ao
      // modelo: a repartição da bateria depende do empuxo pedido, e um teto baixo usado sem piso prenderia o
      // rotor num empuxo baixo (pede pouco → recebe pouca potência → teto baixo)
      if (Number.isFinite(r?.T_max_N) && r.T_max_N > 0) Tm = Math.min(Tm, Math.max(r.T_max_N, ca.piso_T_max_planta_frac * Tm));
      // adaptação: se a planta diz saturado, usa o empuxo medido como teto (com folga), relaxando depois
      if (r && ctx.saturado[i] && r.T_N > 0) this.TmaxAdapt[i] = Math.min(Tm, 1.03 * r.T_N);
      else if (this.TmaxAdapt[i] !== null) this.TmaxAdapt[i] += (Tm - this.TmaxAdapt[i]) * Math.min(1, dt / 1.0);
      if (this.TmaxAdapt[i] !== null) Tm = Math.min(Tm, Math.max(this.TmaxAdapt[i], 0.5 * Tm));
      Tmax.push(Tm);
      // empuxo mínimo em escoamento de baixo para cima (V_axial < 0): v_i ≈ T/(2ρA·V) deve superar −V_axial
      let Tmi = ca.T_min_frac * Tm;
      if (Number.isFinite(deltaPiso)) {
        const uxy = Math.hypot(ctx.u[0], ctx.u[1]);
        const Vax = ctx.u[0] * Math.sin(this.delta0) + ctx.u[1] * Math.cos(this.delta0);
        const falta = this.cfg.frente.folga_inducao_m_s - Vax; // [m/s]
        if (falta > 0) Tmi = Math.max(Tmi, Math.min(0.5 * Tm, 2 * ctx.rho * this.alocador.A * uxy * falta));
      }
      Tmin.push(Tmi);
    }

    // [Pa] pressão dinâmica para as superfícies: só a componente FRONTAL do vento relativo conta (em descida
    // vertical o ar vem de baixo e o profundor não age como o modelo linear supõe); asa recolhida: sem superfícies
    const uFrente = Math.max(0, ctx.u[0]);
    const qPa = 0.5 * ctx.rho * uFrente * uFrente * ctx.abertAsa;
    const v = [lei.Fb[0], lei.Fb[1], Mdes[0], Mdes[1], Mdes[2]];
    const al = this.alocador.alocar({
      v, delta0, Tmax, Tmin, falho: ctx.falho, pesos: lei.pesos, custo_b: lei.custo_b,
      q_Pa: qPa, superficies_ativas: ctx.abertAsa > 0.5, baixaPrioridade: lei.baixaPrioridade, deltaMed: ctx.deltaMed, deltaPiso,
    });
    this.residuoAnt = al.residuo;

    const rotores = [0, 1, 2, 3].map((i) => ({
      T_cmd_N: ctx.falho[i] ? 0 : Math.max(0, al.T[i] * (lei.fatorCorte ?? 1)),
      delta_cmd_rad: al.delta[i],
    }));
    this.diag = {
      ...this.diag, eAtt, wDes, Mdes, iTaxa: this.iTaxa.slice(), iAcc: this.iAcc.slice(), Tmax, delta0: this.delta0,
      alocacao: al, Vs: ctx.Vs, V_ar: ctx.V_ar,
    };
    return {
      rotores,
      abertura_braco_cmd: this.bracoCmd, abertura_asa_cmd: this.asaCmd,
      flap_rad: lei.flap, aileron_rad: al.sup.aileron, profundor_rad: al.sup.profundor, leme_rad: al.sup.leme,
      acelerador: 0, freio: ctx.noChao ? 1 : 0, direcao_rad: 0,
      modo_rodas: 'voo',
    };
  }

  _comandosSolo(tele, modoRodas) {
    const d0 = 0;
    this.delta0 = d0;
    this.iAcc = [0, 0, 0]; this.iTaxa = [0, 0, 0];
    return {
      rotores: [0, 1, 2, 3].map(() => ({ T_cmd_N: 0, delta_cmd_rad: d0 })),
      abertura_braco_cmd: this.bracoCmd ?? 1, abertura_asa_cmd: this.asaCmd ?? 0,
      flap_rad: 0, aileron_rad: 0, profundor_rad: 0, leme_rad: 0,
      acelerador: 0, freio: 1, direcao_rad: 0, modo_rodas: modoRodas,
    };
  }

  /**
   * Modo carro: velocidade ao longo do rumo por acelerador/freio e direção por rumo + desvio lateral.
   * ref = { V_m_s, rumo_rad?, linha?, frear? }
   */
  _passoEstrada(dt, tele, ref, e) {
    const c = this.cfg.estrada;
    const psiT = ref.rumo_rad ?? ref.linha?.rumo_rad ?? this.rumoMem;
    const d = [Math.cos(psiT), 0, -Math.sin(psiT)];
    const rgt = [Math.sin(psiT), 0, Math.cos(psiT)];
    const V = dot(tele.vel_m_s, d);                  // [m/s] ao longo do rumo
    const Vc = ref.frear ? 0 : (ref.V_m_s ?? 0);
    const eV = Vc - V;
    this.iEstrada = clamp(this.iEstrada + c.Ki_vel * eV * dt, -0.3, 0.5);
    const u = c.Kp_vel * eV + this.iEstrada;
    let acel = clamp(u, 0, 1), freio = clamp(-c.K_freio * eV, 0, 1);
    if (Vc <= 0.01 && Math.abs(V) < 0.3) { acel = 0; freio = 1; this.iEstrada = 0; }
    if (u > 0) freio = 0;
    freio = Math.min(freio, ref.freio_max ?? 1);
    let xt = 0;
    if (ref.linha) xt = dot(sub(tele.pos_m, ref.linha.origem_m), rgt);
    // direção > 0 = curva à esquerda (ψ aumenta); desvio à direita (xt > 0) → esquerda
    // limite de esterço pela aceleração lateral (modelo bicicleta: a_lat ≈ V²·δ/L) — evita capotar em alta V
    const rp = this.projeto.estrada.rodas_posicoes_m;
    const L = rp ? Math.abs(rp[0][0] - rp[2][0]) : 2.7; // [m] entre-eixos
    const dirMax = Math.min(this.projeto.estrada.esterco_max_rad, c.a_lat_max_m_s2 * L / Math.max(V * V, 1));
    const dir = clamp(c.K_rumo * envolver(psiT - e.psi) + c.K_xt * xt, -dirMax, dirMax) * (V < 0 ? -1 : 1);
    return {
      rotores: [0, 1, 2, 3].map(() => ({ T_cmd_N: 0, delta_cmd_rad: 0 })),
      abertura_braco_cmd: 0, abertura_asa_cmd: 0,
      flap_rad: 0, aileron_rad: 0, profundor_rad: 0, leme_rad: 0,
      acelerador: acel, freio, direcao_rad: dir, modo_rodas: 'estrada',
    };
  }
}
