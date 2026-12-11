// Bateria de tração do carro voador (agente 5) — CONTRATO §4.5.
//
// Modelo de circuito equivalente de ordem zero (OCV + resistência interna) para um pacote NMC
// de `celulas_serie` células em série (uma única "célula equivalente" de capacidade Ah do pacote):
//
//   V_terminal [V] = V_ocv(SoC) [V] − I [A] · R(T, SoC) [Ω]        (I > 0 descarga, I < 0 recarga)
//   dSoC/dt [1/s]  = −I [A] / (Q_Ah [A·h] · 3600 [s/h])              (contagem de Coulomb)
//   m·cp·dT/dt [W] = I²·R [W] − hA [W/K] · (T − T_amb) [K]           (térmico de 1 nó)
//
// Balanço de energia por passo (exato por construção, o que permite auditar a conservação):
//   P_quimica [W] = V_ocv·I = V_terminal·I + I²·R = P_terminal + perdas
//
// Não há par RC de polarização (opcional no pedido): toda a queda de tensão é ôhmica e instantânea;
// isso é conservador para a potência de pico (sem a "folga" transitória dos primeiros ~20 s) e
// não altera a energia, porque toda a perda já está em I²R.
//
// Parâmetros vêm de projeto.bateria. Constantes de MODELO (não do projeto) estão abaixo, comentadas.

// ---------------------------------------------------------------- constantes de modelo

/** Curva OCV de célula NMC/grafite típica (SoC [0..1] → V por célula), forma "de catálogo".
 *  Os extremos (0% e 100%) são preservados; os pontos interiores são deslocados uniformemente
 *  no construtor para que ∫₀¹ OCV dSoC = celula_V_nominal (ver normalizarOCV). */
const OCV_CELULA_BASE = [
  [0.00, 3.00], [0.02, 3.20], [0.05, 3.33], [0.10, 3.45], [0.15, 3.51], [0.20, 3.55],
  [0.30, 3.60], [0.40, 3.625], [0.50, 3.65], [0.60, 3.74], [0.70, 3.85], [0.80, 3.95],
  [0.90, 4.05], [0.95, 4.11], [1.00, 4.20],
];

/** Arrhenius da resistência: R(T) = R25·exp(B·(1/T − 1/T25)), com B [K] escolhido para R(0 °C) = 2·R25.
 *  B = ln 2 / (1/273,15 − 1/298,15) ≈ 2258 K (equivale a Ea ≈ 18,8 kJ/mol). */
const T25_K = 298.15;
const FATOR_R_0C = 2.0;
const B_ARRHENIUS_K = Math.log(FATOR_R_0C) / (1 / 273.15 - 1 / T25_K);

/** Aumento de R perto do fim da descarga: fator = 1 + K·((SoC_joelho − SoC)/SoC_joelho)² abaixo do joelho.
 *  Com K = 2: R(0 %) = 3·R(meio). Típico de NMC (difusão no cátodo quase litiado). */
const SOC_JOELHO_R = 0.15;
const K_R_FIM = 2.0;
/** Leve aumento de R perto de carga cheia (+10 % em 100 %), relevante só para a regeneração. */
const SOC_JOELHO_R_ALTO = 0.9;
const K_R_ALTO = 0.10;

/** Limite de corrente de RECARGA (regeneração) em C, se projeto.bateria.C_max_regen não existir. */
const C_MAX_REGEN_PADRAO = 2.0;
/** Derating térmico linear da corrente: 100 % até 55 °C, 0 % a 65 °C (T_max_C = 60 °C no meio). */
const T_DERATE_INICIO_C = 55;
const T_DERATE_FIM_C = 65;
/** Temperatura ambiente padrão (ISA ao nível do mar), se nem a opção nem o projeto trouxerem uma. */
const T_AMBIENTE_PADRAO_C = 15;

const K0 = 273.15; // °C → K

// ---------------------------------------------------------------- utilidades

/** Interpolação linear numa tabela [[x, y], ...] ordenada em x (satura nos extremos). */
function interp(tab, x) {
  if (x <= tab[0][0]) return tab[0][1];
  const n = tab.length;
  if (x >= tab[n - 1][0]) return tab[n - 1][1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tab[m][0] <= x) lo = m; else hi = m; }
  const [x0, y0] = tab[lo], [x1, y1] = tab[hi];
  return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
}

/** ∫₀¹ y dx de uma tabela linear por partes (trapézios exatos). */
function integralTabela(tab) {
  let s = 0;
  for (let i = 1; i < tab.length; i++) s += 0.5 * (tab[i][1] + tab[i - 1][1]) * (tab[i][0] - tab[i - 1][0]);
  return s;
}

/** Desloca os pontos interiores da curva para que a média de OCV em SoC seja V_nominal [V].
 *  Como a energia nominal é E = Q_Ah·V_nominal, isso garante ∫ V_ocv dQ (0→100 %) = capacidade_instalada.
 *  O deslocamento d [V] resolve: ∫(tab) + d·(1 − meia largura dos dois segmentos extremos) = V_nominal. */
function normalizarOCV(base, V_nominal) {
  const n = base.length;
  const erro = V_nominal - integralTabela(base);           // V
  const peso = 1 - 0.5 * (base[1][0] - base[0][0]) - 0.5 * (base[n - 1][0] - base[n - 2][0]);
  const d = erro / peso;                                   // V
  return { tabela: base.map(([s, v], i) => [s, (i === 0 || i === n - 1) ? v : v + d]), deslocamento_V: d };
}

// ---------------------------------------------------------------- classe

export class Bateria {
  /**
   * @param {object} projeto  objeto de projeto.json
   * @param {{soc_inicial?:number, T_inicial_C?:number, T_ambiente_C?:number}} opcoes
   */
  constructor(projeto, { soc_inicial, T_inicial_C, T_ambiente_C } = {}) {
    const b = projeto.bateria;
    this.p = b;
    this.serie = b.celulas_serie;                                        // —
    // Capacidade [A·h] = E [Wh] / V_nominal_pacote [V]
    this.capacidade_Ah = b.capacidade_instalada_kWh * 1000 / (b.celulas_serie * b.celula_V_nominal);
    this.Q_C = this.capacidade_Ah * 3600;                                // carga total [C = A·s]
    this.V_nominal_V = b.celulas_serie * b.celula_V_nominal;             // V
    this.V_corte_V = b.celulas_serie * b.celula_V_corte;                 // V (pacote)
    this.V_max_V = b.celulas_serie * b.celula_V_max;                     // V (pacote)
    this.I_max_desc_A = b.C_max * this.capacidade_Ah;                    // A (C_max·Ah)
    this.C_max_regen = b.C_max_regen ?? C_MAX_REGEN_PADRAO;              // C
    this.I_max_regen_A = this.C_max_regen * this.capacidade_Ah;          // A
    this.R25_ohm = b.R_pack_25C_ohm;                                     // Ω (pacote, 25 °C, SoC médio)
    this.mcp_J_K = b.massa_kg * b.cp_J_kgK;                              // capacidade térmica [J/K]
    this.hA_W_K = b.hA_resfriamento_W_K;                                 // W/K
    this.T_max_C = b.T_max_C;                                            // °C (aviso)
    this.soc_minimo = b.soc_minimo;                                      // reserva de projeto

    const norm = normalizarOCV(OCV_CELULA_BASE, b.celula_V_nominal);
    this.tabelaOCV = norm.tabela;                                        // V por célula
    this.deslocamentoOCV_V = norm.deslocamento_V;
    // Energia química acumulada E(SoC) = Q·∫₀^SoC V_ocv dSoC [J] — tabela para energiaRestanteUtil_J
    this._Ecum = [0];
    for (let i = 1; i < this.tabelaOCV.length; i++) {
      const [s0, v0] = this.tabelaOCV[i - 1], [s1, v1] = this.tabelaOCV[i];
      this._Ecum.push(this._Ecum[i - 1] + 0.5 * (v0 + v1) * (s1 - s0) * this.serie * this.Q_C);
    }

    // Estado
    this.soc = soc_inicial ?? b.soc_inicial;                             // —
    this.T_K = (T_inicial_C ?? b.T_inicial_C) + K0;                      // K
    this.T_amb_K = (T_ambiente_C ?? b.T_ambiente_C ?? T_AMBIENTE_PADRAO_C) + K0; // K
    this.fase = 'geral';
    this.t_s = 0;

    // Acumuladores [J], [C]
    this.energiaTerminal_J = 0;     // ∫ V·I dt líquido (descarga − regeneração) na saída do pacote
    this.energiaQuimica_J = 0;      // ∫ V_ocv·I dt líquido
    this.perdas_J = 0;              // ∫ I²R dt
    this.energiaRegenerada_J = 0;   // ∫ |V·I| dt na recarga (positivo)
    this.carga_C = 0;               // ∫ I dt líquido
    this.calorDissipado_J = 0;      // ∫ hA(T−T_amb) dt
    this._fases = {};
    this.ultimo = null;
  }

  // ------------------------------------------------------------ propriedades do modelo

  /** OCV do pacote [V] em função do SoC. */
  ocv(soc = this.soc) { return this.serie * interp(this.tabelaOCV, soc); }

  /** Resistência interna do pacote [Ω] em função de T [K] e SoC. */
  resistencia(T_K = this.T_K, soc = this.soc) {
    const fT = Math.exp(B_ARRHENIUS_K * (1 / T_K - 1 / T25_K));                 // Arrhenius
    let fS = 1;
    if (soc < SOC_JOELHO_R) { const x = (SOC_JOELHO_R - Math.max(soc, 0)) / SOC_JOELHO_R; fS += K_R_FIM * x * x; }
    else if (soc > SOC_JOELHO_R_ALTO) { const x = (Math.min(soc, 1) - SOC_JOELHO_R_ALTO) / (1 - SOC_JOELHO_R_ALTO); fS += K_R_ALTO * x * x; }
    return this.R25_ohm * fT * fS;
  }

  /** Fator de derating térmico da corrente (1 até 55 °C, 0 a 65 °C, linear). */
  fatorDerating(T_C = this.T_K - K0) {
    return Math.min(1, Math.max(0, (T_DERATE_FIM_C - T_C) / (T_DERATE_FIM_C - T_DERATE_INICIO_C)));
  }

  /** Limites instantâneos no estado atual (sem avançar o tempo).
   *  dt [s] opcional limita a corrente para não passar de SoC 0 (ou 1) dentro do passo. */
  limites(dt = 0) {
    const E = this.ocv(), R = this.resistencia(), der = this.fatorDerating();
    // Descarga: I ≤ C_max·Ah·derating; V = E − I·R ≥ V_corte ⇒ I ≤ (E − V_corte)/R;
    //           ponto de máxima potência dP/dI = E − 2IR = 0 ⇒ I ≤ E/(2R);  SoC ≥ 0 ⇒ I ≤ soc·Q/dt
    const I_C = this.I_max_desc_A * der;
    const I_V = Math.max(0, (E - this.V_corte_V) / R);
    const I_mpp = E / (2 * R);
    const I_soc = dt > 0 ? Math.max(0, this.soc) * this.Q_C / dt : Infinity;
    const I_desc = Math.min(I_C, I_V, I_mpp, I_soc);
    const P_desc = I_desc * (E - I_desc * R);                                  // W
    let motivo = I_desc === I_C ? 'corrente' : I_desc === I_V ? 'tensao' : I_desc === I_mpp ? 'potencia_maxima' : 'soc';
    // Recarga: |I| ≤ C_regen·Ah·derating; V = E + |I|R ≤ V_max ⇒ |I| ≤ (V_max − E)/R; SoC ≤ 1
    const J_C = this.I_max_regen_A * der;
    const J_V = Math.max(0, (this.V_max_V - E) / R);
    const J_soc = dt > 0 ? Math.max(0, 1 - this.soc) * this.Q_C / dt : Infinity;
    const I_reg = Math.min(J_C, J_V, J_soc);
    const P_reg = I_reg * (E + I_reg * R);                                     // W absorvidos no terminal
    return { E, R, der, I_desc, P_desc, motivo, I_reg, P_reg, I_C, I_V, I_mpp };
  }

  // ------------------------------------------------------------ passo

  /**
   * Avança dt [s] com potência pedida no terminal P_demanda_W [W] (> 0 descarga, < 0 recarga).
   */
  passo(dt, P_demanda_W) {
    const L = this.limites(dt);
    const { E, R } = L;
    let I = 0, P = 0, limitada = false, motivo = null;

    if (P_demanda_W > 0) {
      let Pp = P_demanda_W;
      if (Pp > L.P_desc) { Pp = L.P_desc; limitada = true; motivo = L.motivo; }
      // P = I·(E − I·R) ⇒ R·I² − E·I + P = 0 ⇒ raiz menor I = (E − √(E² − 4RP)) / (2R)
      // (forma numericamente estável: I = 2P / (E + √(E² − 4RP)))
      const disc = Math.max(0, E * E - 4 * R * Pp);
      I = Pp > 0 ? 2 * Pp / (E + Math.sqrt(disc)) : 0;
      if (I > L.I_desc) I = L.I_desc;                    // proteção contra arredondamento
      P = I * (E - I * R);
    } else if (P_demanda_W < 0) {
      let Pin = -P_demanda_W;                            // W entrando no terminal
      if (Pin > L.P_reg) { Pin = L.P_reg; limitada = true; motivo = 'regeneracao'; }
      // Pin = J·(E + J·R), J = −I ≥ 0 ⇒ J = 2·Pin / (E + √(E² + 4R·Pin))
      const J = Pin > 0 ? 2 * Pin / (E + Math.sqrt(E * E + 4 * R * Pin)) : 0;
      I = -Math.min(J, L.I_reg);
      P = I * (E - I * R);                               // negativo (recebendo)
    }

    const V = E - I * R;                                 // V terminal
    const perdas = I * I * R;                            // W (Joule)
    const P_quim = E * I;                                // W (química) = P + perdas

    // Contagem de Coulomb
    this.soc -= I * dt / this.Q_C;
    if (Math.abs(this.soc) < 1e-12) this.soc = 0;

    // Térmico de 1 nó (Euler explícito; τ = m·cp/hA ≈ 21 min ≫ dt)
    const Q_resf = this.hA_W_K * (this.T_K - this.T_amb_K);                 // W
    this.T_K += (perdas - Q_resf) * dt / this.mcp_J_K;

    // Acumuladores
    this.t_s += dt;
    this.energiaTerminal_J += P * dt;
    this.energiaQuimica_J += P_quim * dt;
    this.perdas_J += perdas * dt;
    this.calorDissipado_J += Q_resf * dt;
    this.carga_C += I * dt;
    if (P < 0) this.energiaRegenerada_J += -P * dt;
    const f = this._fases[this.fase] ??= { energia_J: 0, Ah: 0, tempo_s: 0, P_media_W: 0, P_pico_W: 0 };
    f.energia_J += P * dt;
    f.Ah += I * dt / 3600;
    f.tempo_s += dt;
    f.P_media_W = f.tempo_s > 0 ? f.energia_J / f.tempo_s : 0;
    if (P > f.P_pico_W) f.P_pico_W = P;

    const T_C = this.T_K - K0;
    // Disponível para o PRÓXIMO passo (estado já atualizado), útil para o controle
    const Lp = this.limites(dt);
    const r = {
      P_fornecida_W: P,
      P_disponivel_max_W: Lp.P_desc,
      P_regeneracao_max_W: Lp.P_reg,
      I_A: I,
      C_taxa: I / this.capacidade_Ah,
      V_terminal_V: V,
      V_ocv_V: E,
      R_ohm: R,
      limitada,
      motivo_limite: motivo,                       // 'corrente' | 'tensao' | 'potencia_maxima' | 'soc' | 'regeneracao' | null
      fator: P_demanda_W !== 0 ? P / P_demanda_W : 1,
      soc: this.soc,
      T_C,
      perdas_W: perdas,
      derating: Lp.der,
      aviso_temperatura: T_C > this.T_max_C,
      abaixo_reserva: this.soc <= this.soc_minimo,
      esgotada: this.esgotada,
    };
    this.ultimo = r;
    return r;
  }

  // ------------------------------------------------------------ consultas

  /** Não consegue mais fornecer potência de descarga (SoC 0, OCV ≤ corte, ou derating térmico total). */
  get esgotada() { return this.limites().P_desc <= 1e-6 || this.soc <= 0; }
  /** Abaixo da reserva de projeto (soc_minimo) — ainda pode fornecer potência (reserva técnica). */
  get abaixoReserva() { return this.soc <= this.soc_minimo; }
  get T_C() { return this.T_K - K0; }

  get energiaPorFase() {
    const o = {};
    for (const [k, v] of Object.entries(this._fases)) o[k] = { ...v };
    return o;
  }
  /** Energia líquida entregue no terminal [J] (descarga − regeneração). */
  get energiaUsada_J() { return this.energiaTerminal_J; }
  /** Perdas internas acumuladas (I²R) [J]. */
  get perdasInternas_J() { return this.perdas_J; }

  /** Energia química (em OCV, potência → 0) entre SoC a e b [J]. */
  energiaEntre_J(soc_a, soc_b) { return this._Eq(soc_a) - this._Eq(soc_b); }
  _Eq(s) {
    const t = this.tabelaOCV;
    if (s <= 0) return 0;
    if (s >= 1) return this._Ecum[t.length - 1];
    let i = 1; while (t[i][0] < s) i++;
    const [s0, v0] = t[i - 1], v = interp(t, s);
    return this._Ecum[i - 1] + 0.5 * (v0 + v) * (s - s0) * this.serie * this.Q_C;
  }
  /** Energia restante até soc_minimo, em OCV (limite de baixa potência) [J]. */
  get energiaRestanteUtil_J() { return Math.max(0, this.energiaEntre_J(this.soc, this.soc_minimo)); }

  /** Resumo para telemetria (CONTRATO §4.8, tele.bateria). */
  telemetria() {
    const u = this.ultimo;
    return {
      soc: this.soc, V_V: u ? u.V_terminal_V : this.ocv(), I_A: u ? u.I_A : 0,
      C_taxa: u ? u.C_taxa : 0, T_C: this.T_C, P_W: u ? u.P_fornecida_W : 0, limitada: u ? u.limitada : false,
      energia_usada_kWh: this.energiaUsada_J / 3.6e6, energia_restante_util_kWh: this.energiaRestanteUtil_J / 3.6e6,
    };
  }
}
