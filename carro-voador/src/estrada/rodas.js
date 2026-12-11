// Modo estrada (agente 6): rodas, suspensão, pneus (Pacejka simplificado), freios e motores de roda.
//
// Interface (CONTRATO.md §4.6):
//   const rodas = new Rodas(projeto, cg_O_m)
//   rodas.passo(dt, { estado, terreno, acelerador, freio, direcao_rad, P_max_disponivel_W, modo })
//   -> { F, M (corpo, em torno do CG), P_eletrica_W, forcas_normais_N[4], escorregamento[4], angulo_deriva[4],
//        rodas: [{ Omega_rad_s, angulo_rad, compressao_m, no_chao, esterco_rad, ... }], tocando, v_impacto_m_s, ... }
//
// Modelo (resumo):
//  * Cada roda tem um cubo que desliza ao longo do eixo y do CORPO. A suspensão (mola k_s [N/m] + amortecedor
//    c_s [N·s/m], curso limitado com batente rígido e amortecido) está em SÉRIE com a rigidez radial do pneu
//    k_t [N/m]. A massa não suspensa é desprezada: a compressão da suspensão x_s [m] é um estado de 1ª ordem
//    obtido do equilíbrio de forças  c_s·dx_s/dt + k_s·x_s + F_batente = k_t·(d − x_s),  d [m] = compressão total
//    (interferência da roda "livre" com o terreno ao longo de −y do corpo). Resolvido implicitamente (estável).
//  * Comprimento livre: escolhido para que, parado no chão plano com a massa de projeto (mtow), o chão fique em
//    y = −1,0 m de O (corpo), como em projeto.geometria.origem. Por isso o cubo estático fica δ_pneu ≈ 1,5 cm abaixo
//    de rodas_posicoes_m[y] (que tomamos como a posição nominal do cubo com pneu sem carga).
//  * Pneu: escorregamentos transitórios (comprimento de relaxação σ [m]) longitudinal κ_t e lateral β_t (= tan α):
//        σ·dκ_t/dt + |v_x|·κ_t = Ω·r − v_x          σ·dβ_t/dt + |v_x|·β_t = v_y
//    Em v → 0 estes estados viram deflexões elásticas (u = σ·κ_t [m]), o que dá atrito estático e parada sem
//    jitter. Amortecimento de baixa velocidade (Pacejka, "Tire and Vehicle Dynamics" §7.2) somado ao escorregamento
//    efetivo e desligado suavemente acima de V_baixa.
//    Força combinada (elipse/círculo de atrito, μx = μy):  s = √(κ² + β²),  F = D·sin(C·atan(B s − E(B s − atan B s))),
//    D = μ·Fz,  Fx = F·κ/s,  Fy = −F·β/s.
//  * Roda: I·dΩ/dt = T_motor − T_freio − Fx·r − T_rolagem. Freio, regeneração e resistência de rolagem agem como
//    um torque de ATRITO (oposto a Ω, nunca inverte Ω: “stiction” implícito), e Ω e κ_t são resolvidos juntos de
//    forma implícita (linearização de Fx), o que evita a oscilação torcional rígida roda–pneu a 240 Hz.
//  * ABS simples (opcional): torque de freio limitado ao que o pneu transmite com |κ| = κ_abs (≈ 0,12).
//  * Motores de roda traseiros: torque ≤ torque_max_Nm, potência mecânica ≤ Pmax_W e ≤ η·P_max_disponivel_W/2.
//    P_eletrica = P_mec/η em tração; regeneração: P_eletrica = −η·P_mec_regenerada, onde a parcela regenerada é
//    fracao_regeneracao do torque de freio pedido nas rodas traseiras (o resto é freio por fricção).

import { add, sub, scale, dot, cross, norm, normalize, clamp, qRot, qRotInv } from '../util/vetor.js';

// ---- Constantes de modelo (não estão no projeto.json) ----
const K_BATENTE_FATOR = 15;      // rigidez do batente = 15·k_s [N/m] (borracha de fim de curso, rígido)
const C_BATENTE_FATOR = 3;       // amortecimento adicional no batente = 3·c_s [N·s/m]
const V_BAIXA_M_S = 3.0;         // velocidade abaixo da qual o amortecimento de baixa velocidade do pneu atua [m/s]
const TAU_AMORT_PNEU_S = 0.05;   // constante de tempo do amortecimento de baixa velocidade (c/k do pneu) [s]
const KAPPA_ABS = 0.12;          // escorregamento-alvo do ABS [-]
const V_REGEN_MIN_M_S = 2.0;     // abaixo disto a regeneração some (rampa linear) e o freio de fricção assume [m/s]
const OMEGA_MIN_POT = 1.0;       // Ω mínimo para limitar torque por potência T ≤ P/Ω [rad/s]
const V_MAX_MOTOR_M_S = 50.0;    // velocidade periférica máxima do motor de roda (180 km/h) [m/s] (hipótese)
const FAIXA_CORTE_ROT = 0.1;     // o torque cai linearmente a zero nos últimos 10 % de Ω_max [-]
const T_MANCAL_AR_NM = 2.0;      // atrito de mancal/freio residual com a roda no ar [N·m] (hipótese)
const KAPPA_ESTADO_MAX = 1.0;    // limite dos estados de escorregamento transitório |κ_t|, |β_t| [-]
const COS_MIN = 0.3;             // menor cosseno entre normal do terreno e y do corpo para o contato [-]

/** Função de Pacejka normalizada (D = 1): sin(C·atan(B·s − E·(B·s − atan(B·s)))). s ≥ 0. */
function pacejka(s, B, C, E) {
  const Bs = B * s;
  return Math.sin(C * Math.atan(Bs - E * (Bs - Math.atan(Bs))));
}

export class Rodas {
  /**
   * @param {object} projeto  objeto de projeto.json
   * @param {number[]} cg_O_m posição do CG relativa a O no corpo [m]
   */
  /**
   * @param {object} [opcoes]
   * @param {number} [opcoes.massa_kg] massa real do veículo [kg] para o comprimento livre da suspensão
   *                                    (padrão: projeto.massa.mtow_kg)
   */
  constructor(projeto, cg_O_m, opcoes = {}) {
    const e = projeto.estrada;
    const g = projeto.constantes.g;                   // [m/s²]
    this.cg_O_m = cg_O_m.slice();
    this.r = projeto.geometria.diametro_roda_m / 2;   // raio da roda [m]
    this.k_s = e.suspensao.k_N_m;                     // [N/m]
    this.c_s = e.suspensao.c_N_s_m;                   // [N·s/m]
    this.curso = e.suspensao.curso_m;                 // [m]
    this.k_t = e.pneu_pacejka.rigidez_radial_N_m;     // [N/m]
    this.k_b = K_BATENTE_FATOR * this.k_s;            // [N/m]
    this.c_b = C_BATENTE_FATOR * this.c_s;            // [N·s/m]
    this.B = e.pneu_pacejka.B;
    this.C = e.pneu_pacejka.C;
    this.mu = e.pneu_pacejka.D_mu;
    this.E = e.pneu_pacejka.E;
    this.sigma = e.pneu_pacejka.comprimento_relaxacao_m; // [m]
    this.Crr = e.Crr;
    this.I = e.inercia_roda_kg_m2;                    // [kg·m²]
    this.estercoMax = e.esterco_max_rad;              // [rad]
    const mr = e.motores_roda;
    this.T_motor_max = mr.torque_max_Nm;              // [N·m] por motor
    this.P_motor_max = mr.Pmax_W;                     // [W] mecânico por motor
    this.eta = mr.eta;
    this.Omega_max = V_MAX_MOTOR_M_S / this.r;        // rotação máxima do motor de roda [rad/s]
    this.fracRegen = mr.fracao_regeneracao;
    this.abs = true;                                  // ABS simples ligado por padrão (pode ser desligado)

    // Carga estática por roda [N] com a massa real (ou o mtow) e o CG dado: estática de viga em x e em z.
    const m = opcoes.massa_kg ?? projeto.massa.mtow_kg; // [kg]
    const W = m * g;                                  // [N]
    const P = e.rodas_posicoes_m;
    const xF = (P[0][0] + P[1][0]) / 2, xT = (P[2][0] + P[3][0]) / 2;
    const fF = clamp((cg_O_m[0] - xT) / (xF - xT), 0.05, 0.95); // fração do peso no eixo dianteiro
    const zE = (P[0][2] + P[2][2]) / 2, zD = (P[1][2] + P[3][2]) / 2;
    const fD = clamp((cg_O_m[2] - zE) / (zD - zE), 0.05, 0.95); // fração do peso no lado direito
    const y_chao_O = -1.0; // chão em y = −1,0 m de O na posição estática (projeto.geometria.origem)

    this.rodas = P.map((p, i) => {
      const dianteira = i < 2;
      const direita = i % 2 === 1;
      const Fz0 = W * (dianteira ? fF : 1 - fF) * (direita ? fD : 1 - fD); // [N]
      const xs0 = Fz0 / this.k_s;      // compressão estática da suspensão [m]
      const dt0 = Fz0 / this.k_t;      // deflexão estática do pneu [m]
      // Cubo com suspensão totalmente estendida (comprimento livre), em O: y_livre = y_chão + r − (x_s0 + δ_t0)
      const y_livre = y_chao_O + this.r - (xs0 + dt0);
      return {
        dianteira, traseira: !dianteira,
        cubo_livre_cg: [p[0] - cg_O_m[0], y_livre - cg_O_m[1], p[2] - cg_O_m[2]], // [m] corpo rel. CG
        Fz_estatica_N: Fz0,
        T_freio_max: dianteira ? e.freio.torque_max_dianteiro_Nm : e.freio.torque_max_traseiro_Nm,
        motor: !dianteira, // motores de roda nas traseiras
        // estados
        x_s: xs0, Omega: 0, angulo: 0, kappa: 0, beta: 0, no_chao: false, v_toque: 0,
      };
    });
    this.v_toque_max_m_s = 0; // maior velocidade de compressão registrada num toque (latch)
    this.energiaEletrica_J = 0;
  }

  /** Deflexão estática esperada da suspensão [m] por roda (para conferência). */
  get compressoesEstaticas_m() { return this.rodas.map((w) => w.Fz_estatica_N / this.k_s); }

  /**
   * Avança um passo de dt [s].
   */
  passo(dt, entrada) {
    const { estado, terreno } = entrada;
    const modo = entrada.modo ?? 'estrada';
    const acel = clamp(entrada.acelerador ?? 0, 0, 1);
    const freio = clamp(entrada.freio ?? 0, 0, 1);
    const delta = clamp(entrada.direcao_rad ?? 0, -this.estercoMax, this.estercoMax);
    const PmaxDisp = entrada.P_max_disponivel_W ?? Infinity;
    const tracao = modo === 'estrada';
    const q = estado.q;
    const yW = qRot(q, [0, 1, 0]); // eixo y do corpo no mundo

    // Limite de potência mecânica por motor [W]: min(Pmax_motor, η·P_disp/2)
    const P_lim = Math.max(0, Math.min(this.P_motor_max, (this.eta * PmaxDisp) / 2));

    const F = [0, 0, 0], M = [0, 0, 0];
    const normais = [], escs = [], derivas = [], saida = [];
    let P_el = 0, P_mec_motor = 0, P_regen_mec = 0, P_freio_W = 0;
    let tocando = false, v_imp = 0;
    const r = this.r;

    for (let i = 0; i < 4; i++) {
      const w = this.rodas[i];
      const esterco = w.dianteira ? delta : 0;

      // ---- Geometria de contato ----
      const Hl = add(estado.pos, qRot(q, w.cubo_livre_cg));  // cubo livre no mundo [m]
      const Bp = sub(Hl, scale(yW, r));                       // fundo da roda livre [m]
      const h = terreno.altura(Bp[0], Bp[2]);                 // [m]
      const n = terreno.normal(Bp[0], Bp[2]);                 // normal unitária do terreno (mundo)
      const cosN = Math.max(dot(n, yW), COS_MIN);
      const pen_n = (h - Bp[1]) * n[1];                       // penetração ao longo da normal [m]
      const d = pen_n / cosN;                                 // compressão total ao longo de y do corpo [m]
      const Pc = add(Bp, scale(yW, d));                       // ponto de contato (na superfície) [m]
      const rc = qRotInv(q, sub(Pc, estado.pos));             // ponto de contato no corpo rel. CG [m]
      const vc = add(estado.vel, qRot(q, cross(estado.omega, rc))); // velocidade do ponto de contato [m/s]
      const v_aprox = -dot(vc, n);                            // velocidade de compressão (aproximação) [m/s]

      // ---- Suspensão + pneu em série (implícito em x_s) ----
      // c·(x'−x)/dt + k_s·x' + F_b(x') = k_t·(d − x')  →  x' linear por trechos
      const cdt = this.c_s / dt; // [N/m]
      let xs;
      let Fz = 0;
      if (d > 0) {
        xs = (cdt * w.x_s + this.k_t * d) / (cdt + this.k_s + this.k_t);
        if (xs > this.curso) {
          const cbdt = this.c_b / dt;
          xs = ((cdt + cbdt) * w.x_s + this.k_t * d + this.k_b * this.curso) /
            (cdt + cbdt + this.k_s + this.k_b + this.k_t);
        }
        Fz = this.k_t * (d - xs);
        if (Fz <= 0) { Fz = 0; xs = (cdt * w.x_s) / (cdt + this.k_s); }
      } else {
        xs = (cdt * w.x_s) / (cdt + this.k_s); // roda pendurada: estende com τ = c_s/k_s
      }
      w.x_s = Math.max(0, xs);
      const noChao = Fz > 0;
      if (noChao && !w.no_chao) {
        w.v_toque = Math.max(0, v_aprox);
        this.v_toque_max_m_s = Math.max(this.v_toque_max_m_s, w.v_toque);
      }
      w.no_chao = noChao;
      if (noChao) { tocando = true; v_imp = Math.max(v_imp, v_aprox); }

      // ---- Eixos da roda no plano do terreno ----
      const eLongC = [Math.cos(esterco), 0, -Math.sin(esterco)]; // esterço > 0 → para a esquerda (−z)
      const eLW = qRot(q, eLongC);
      const l = normalize(sub(eLW, scale(n, dot(eLW, n))));      // longitudinal (mundo)
      const t = cross(n, l);                                     // lateral, positivo para a ESQUERDA
      const vx = dot(vc, l), vy = dot(vc, t);                    // [m/s]
      const avx = Math.abs(vx);

      // ---- Torques na roda ----
      let T_m = 0;   // torque de tração do motor [N·m] (≥ 0)
      let T_reg = 0; // torque de regeneração pedido (age como atrito) [N·m]
      const T_dem = freio * w.T_freio_max; // torque de freio pedido [N·m]
      let T_fric = T_dem;
      if (w.motor && tracao) {
        const Om = Math.max(Math.abs(w.Omega), OMEGA_MIN_POT);
        const T_disp = Math.min(this.T_motor_max, P_lim / Om); // [N·m]
        // Corte por rotação máxima: T cai a zero entre (1 − faixa)·Ω_max e Ω_max (Ω > 0 = para frente)
        const fRot = clamp((this.Omega_max - w.Omega) / (FAIXA_CORTE_ROT * this.Omega_max), 0, 1);
        // Sem carga (roda no ar) não há torque de tração: evita disparo da roda e escorregamento enorme no toque
        T_m = noChao ? acel * T_disp * fRot : 0;
        if (T_dem > 0 && w.Omega > 0) {
          const rampa = clamp((w.Omega * r) / V_REGEN_MIN_M_S, 0, 1);
          T_reg = Math.min(this.fracRegen * T_dem, T_disp) * rampa;
          T_fric = T_dem - T_reg;
        }
      }
      const T_rr = noChao ? this.Crr * Fz * r : 0; // resistência de rolagem [N·m]

      // ABS: limita o torque de fricção+regeneração ao que o pneu transmite com |κ| = κ_abs
      let T_atr_freio = T_fric + T_reg;
      if (this.abs && noChao && T_atr_freio > 0 && avx > 1.0) {
        const sA = Math.hypot(KAPPA_ABS, w.beta);
        const FxA = this.mu * Fz * pacejka(sA, this.B, this.C, this.E) * (KAPPA_ABS / sA);
        const T_cap = r * FxA + T_m;
        if (T_atr_freio > T_cap) {
          const f = T_cap / T_atr_freio;
          T_fric *= f; T_reg *= f; T_atr_freio = T_cap;
        }
      }
      // magnitude máxima do torque de atrito [N·m]; no ar, atrito residual de mancal
      const T_atr_max = T_atr_freio + T_rr + (noChao ? 0 : T_MANCAL_AR_NM);

      // ---- Solução implícita conjunta de Ω e κ_t (linear em Ω') ----
      const sig = this.sigma;
      const den = 1 + (dt * avx) / sig;
      const wfade = avx < V_BAIXA_M_S ? 0.5 * (1 + Math.cos((Math.PI * avx) / V_BAIXA_M_S)) : 0;
      // A rigidez/amortecimento do pneu em baixa velocidade cresce com Fz (D = μ·Fz); como a força no corpo é
      // explícita, o amortecimento é limitado ao valor da carga estática (c ≤ D_est·B·C·τ/σ) para não instabilizar
      // quando Fz salta num toque duro.
      const fCarga = Fz > w.Fz_estatica_N ? w.Fz_estatica_N / Fz : 1;
      const tauD = TAU_AMORT_PNEU_S * wfade * fCarga;
      // κ' = A0 + A1·Ω'
      const A0 = (w.kappa - (dt / sig) * vx) / den, A1 = ((dt / sig) * r) / den;
      // dκ/dt' = (Ω'r − v_x − |v_x|κ')/σ = B0 + B1·Ω'
      const B0 = (-vx - avx * A0) / sig, B1 = (r - avx * A1) / sig;
      // κ efetivo (com amortecimento) = C0 + C1·Ω'
      const C0 = A0 + tauD * B0, C1 = A1 + tauD * B1;
      // β' implícito (estado lateral) e efetivo
      const betaN = (w.beta + (dt / sig) * vy) / den;
      const betaEf = betaN + tauD * (vy - avx * betaN) / sig;

      let Omega_n, kappaN;
      let T_atr_aplic; // magnitude do torque de atrito efetivamente aplicado no passo [N·m]
      if (noChao) {
        const D = this.mu * Fz;
        const fx = (k) => { const s = Math.hypot(k, betaEf); return s < 1e-9 ? D * this.B * this.C * k : D * pacejka(s, this.B, this.C, this.E) * k / s; };
        const k0 = C0 + C1 * w.Omega; // linearização em torno de Ω atual
        const hk = 1e-4;
        // Inclinação para a linearização implícita: a maior entre tangente e secante. Além do pico a tangente é
        // ~0 (ou negativa) e a solução implícita perderia a restauração → oscilação passo a passo de Ω e Fx.
        const tang = (fx(k0 + hk) - fx(k0 - hk)) / (2 * hk);           // [N]
        const sec = Math.abs(k0) > 1e-6 ? fx(k0) / k0 : D * this.B * this.C; // [N]
        const Kx = Math.max(0, tang, sec);                              // ∂Fx/∂κ efetivo [N]
        const G0 = fx(k0) + Kx * (C0 - k0), G1 = Kx * C1; // Fx' ≈ G0 + G1·Ω'  [N]
        const numer = this.I * w.Omega + dt * (T_m - r * G0); // [N·m·s]
        const denO = this.I + dt * r * G1;                    // [kg·m²]
        // Atrito com aderência: se o torque que pararia a roda (Ω' = 0) ≤ T_atr_max → Ω' = 0 (não inverte Ω)
        const T_need = numer / dt;
        if (Math.abs(T_need) <= T_atr_max) { Omega_n = 0; T_atr_aplic = Math.abs(T_need); }
        else { Omega_n = (numer - dt * T_atr_max * Math.sign(T_need)) / denO; T_atr_aplic = T_atr_max; }
        kappaN = A0 + A1 * Omega_n;
      } else {
        // roda no ar: só torques (sem pneu); estados do pneu relaxam a zero
        const numer = this.I * w.Omega + dt * T_m;
        if (Math.abs(numer / dt) <= T_atr_max) { Omega_n = 0; T_atr_aplic = Math.abs(numer / dt); }
        else { Omega_n = (numer - dt * T_atr_max * Math.sign(numer)) / this.I; T_atr_aplic = T_atr_max; }
        kappaN = 0;
      }

      // Potências [W] com Ω médio do passo. O atrito aplicado é repartido proporcionalmente entre
      // regeneração, fricção e rolagem.
      const Om_med = 0.5 * (w.Omega + Omega_n);   // [rad/s]
      const Pm = T_m * Om_med;                    // potência mecânica real do motor T·Ω [W] (sinal real)
      const fAplic = T_atr_max > 0 ? T_atr_aplic / T_atr_max : 0;
      P_mec_motor += Pm;
      // Elétrica por roda: motor (Pm > 0) consome Pm/η; se Ω < 0 contra o torque (Pm < 0) o motor é freado e
      // devolve no máximo η·|Pm|. Regeneração do freio: −η·P_mec_regenerada.
      P_el += (Pm >= 0 ? Pm / this.eta : Pm * this.eta) - this.eta * T_reg * fAplic * Math.abs(Om_med);
      P_regen_mec += T_reg * fAplic * Math.abs(Om_med);
      P_freio_W += T_fric * fAplic * Math.abs(Om_med);

      w.Omega = Omega_n;
      w.kappa = noChao ? clamp(kappaN, -KAPPA_ESTADO_MAX, KAPPA_ESTADO_MAX) : 0;
      w.beta = noChao ? clamp(betaN, -KAPPA_ESTADO_MAX, KAPPA_ESTADO_MAX) : 0;
      w.angulo = (w.angulo + Om_med * dt) % (2 * Math.PI);

      // ---- Forças do pneu (não lineares, no estado novo) ----
      let Fx = 0, Fy = 0;
      if (noChao) {
        const kEf = w.kappa + tauD * ((Omega_n * r - vx) - avx * w.kappa) / sig;
        const s = Math.hypot(kEf, betaEf);
        const D = this.mu * Fz;
        const F0 = s < 1e-9 ? D * this.B * this.C : (D * pacejka(s, this.B, this.C, this.E)) / s; // F/s [N]
        Fx = F0 * kEf;
        Fy = -F0 * betaEf;
        const Fw = add(add(scale(n, Fz), scale(l, Fx)), scale(t, Fy)); // força no mundo [N]
        const Fb = qRotInv(q, Fw);                                     // no corpo [N]
        F[0] += Fb[0]; F[1] += Fb[1]; F[2] += Fb[2];
        const Mb = cross(rc, Fb);                                      // [N·m]
        M[0] += Mb[0]; M[1] += Mb[1]; M[2] += Mb[2];
      }

      normais.push(Fz);
      escs.push(w.kappa);
      derivas.push(Math.atan(w.beta));
      saida.push({
        Omega_rad_s: w.Omega, angulo_rad: w.angulo, compressao_m: w.x_s, no_chao: noChao, esterco_rad: esterco,
        Fx_N: Fx, Fy_N: Fy, Fz_N: Fz, T_motor_Nm: T_m, T_freio_Nm: T_fric, T_regen_Nm: T_reg,
        posicao_cubo_cg: add(w.cubo_livre_cg, [0, w.x_s, 0]),
      });
    }

    // Potência elétrica dos motores de roda [W]: tração P_mec/η, regeneração −η·P_mec_regenerada
    this.energiaEletrica_J += P_el * dt;

    return {
      F, M, P_eletrica_W: P_el,
      P_mec_motores_W: P_mec_motor, P_regen_mec_W: P_regen_mec, P_freio_friccao_W: P_freio_W,
      forcas_normais_N: normais, escorregamento: escs, angulo_deriva: derivas,
      rodas: saida, tocando, no_chao: tocando, v_impacto_m_s: v_imp, v_toque_max_m_s: this.v_toque_max_m_s,
    };
  }
}
