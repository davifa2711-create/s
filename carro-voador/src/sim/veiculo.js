// Montagem do veículo (dono: agente principal).
// Junta física, rotores, aerodinâmica, atmosfera, bateria, rodas e controle; soma forças e momentos no corpo
// em torno do CG; integra em passo fixo de 1/240 s; produz a telemetria `tele` do CONTRATO (seção 4.8).
import {
  add, sub, scale, cross, dot, norm, clamp, qRot, qRotInv, qToEuler, qFromEuler,
} from '../util/vetor.js';
import { calcularMassaInercia } from '../fisica/inercia.js';
import { criarEstado, integrar, energiaMecanica } from '../fisica/corpo_rigido.js';
import { Terreno } from '../fisica/terreno.js';
import { ContatoCasco } from '../fisica/contato.js';
import { Rotor } from '../rotores/rotor.js';
import { Aerodinamica } from '../aero/aerodinamica.js';
import { isa } from '../atmosfera/isa.js';
import { Vento } from '../atmosfera/vento.js';
import { Bateria } from '../bateria/bateria.js';
import { Rodas } from '../estrada/rodas.js';

const DECIMACAO_REGISTRO = 24; // 240 Hz / 24 = 10 Hz no registro

export const COMANDO_NEUTRO = () => ({
  rotores: [0, 1, 2, 3].map(() => ({ T_cmd_N: 0, delta_cmd_rad: 0 })),
  abertura_braco_cmd: 0, abertura_asa_cmd: 0,
  flap_rad: 0, aileron_rad: 0, profundor_rad: 0, leme_rad: 0,
  acelerador: 0, freio: 0, direcao_rad: 0, modo_rodas: 'estrada',
});

export class Simulacao {
  /**
   * @param projeto objeto de projeto.json
   * @param op { semente, vento: {medio_m_s, W20_m_s}, altitude_base_m, terreno, carga (opções de calcularMassaInercia),
   *             estadoInicial: {pos, vel, q, omega} | 'chao' | {pairando: altura_m, V_m_s?, asa?: 0|1, delta_rad?},
   *             piloto (objeto com passo(dt, tele) -> comandos e faseAtual), controle (idem, sem fases),
   *             soc_inicial, T_bateria_C, T_ambiente_C }
   */
  constructor(projeto, op = {}) {
    this.projeto = projeto;
    this.dt = projeto.simulacao.dt_s; // s
    this.g = projeto.constantes.g; // m/s²
    this.semente = op.semente ?? projeto.simulacao.semente_padrao;
    this.altitude_base_m = op.altitude_base_m ?? projeto.atmosfera.altitude_base_m;
    this.T_ambiente_C = op.T_ambiente_C ?? (isa(this.altitude_base_m).T_K - 273.15);
    this.mi = calcularMassaInercia(projeto, op.carga || {});
    // constantes do ar do projeto (g do projeto = 9,81; R, γ, T0, p0, gradiente)
    this._constIsa = { T0_K: projeto.constantes.T0_K, p0_Pa: projeto.constantes.p0_Pa, R_ar: projeto.constantes.R_ar, gama: projeto.constantes.gama, lapse_K_m: projeto.constantes.lapse_K_m };
    const cg = this.mi.cg_O_m;
    this.terreno = op.terreno || new Terreno();
    const v = op.vento || {};
    this.vento = new Vento({
      medio_m_s: v.medio_m_s ?? projeto.atmosfera.vento_medio_m_s,
      W20_m_s: v.W20_m_s ?? projeto.atmosfera.turbulencia_W20_m_s,
      semente: this.semente,
    });
    const ei = op.estadoInicial ?? 'chao';
    const noAr = ei && ei.pairando !== undefined;
    const bracosAbertos = op.bracosAbertos ?? noAr;
    this.rotores = [0, 1, 2, 3].map((i) => new Rotor(projeto, i, cg, {
      abertura_inicial: bracosAbertos ? 1 : 0, delta_inicial_rad: noAr ? (ei.delta_rad ?? 0) : 0,
    }));
    this.aero = new Aerodinamica(projeto, cg);
    this.rodas = new Rodas(projeto, cg, { massa_kg: this.mi.massa_kg });
    // Dois cascos: o de voo (com pontas dos braços e da asa) e o de estrada (só a carroceria, 10 primeiros pontos).
    this.casco = new ContatoCasco(projeto, cg, this.mi);
    const pEstrada = { ...projeto, geometria: { ...projeto.geometria, casco_pontos_m: projeto.geometria.casco_pontos_m.slice(0, 10) } };
    this.cascoEstrada = new ContatoCasco(pEstrada, cg, this.mi);
    this.bateria = new Bateria(projeto, {
      soc_inicial: op.soc_inicial ?? projeto.bateria.soc_inicial,
      T_inicial_C: op.T_bateria_C ?? projeto.bateria.T_inicial_C,
      T_ambiente_C: this.T_ambiente_C,
    });
    this.piloto = op.piloto || null;
    this.controle = op.controle || null;
    this.comandos = COMANDO_NEUTRO();
    this.entradasManuais = null;

    // Atuadores da asa e das superfícies (estado da montagem)
    this.abertura_asa = 0; // 0..1
    this.sup = { flap_rad: 0, aileron_rad: 0, profundor_rad: 0, leme_rad: 0 };
    this.t = 0; // s
    this.n = 0; // passos
    this.P_disp_W = Infinity; // potência elétrica disponível informada pela bateria no passo anterior
    this.dano = false;
    this.v_impacto_max_m_s = 0;
    this.eventos = [];
    this.registro = { t: [] };

    this.estado = this._estadoInicial(op.estadoInicial ?? 'chao');
    this._ultimoRes = null;
    this.tele = this._montarTele(null, { F: [0, 0, 0] });
  }

  _estadoInicial(e) {
    const cg = this.mi.cg_O_m;
    if (e === 'chao' || e == null) {
      // Carro em repouso: O está 1,0 m acima do chão (chão a y = −1,0 em O).
      const h0 = this.terreno.altura(0, 0);
      return criarEstado({ pos: [0, h0 + 1.0 + cg[1] + 0.005, 0] });
    }
    if (e.pairando !== undefined) {
      // Começa já no ar, braços abertos (e asa se pedida), com velocidade horizontal V em +X.
      const V = e.V_m_s ?? 0;
      if (e.asa) this.abertura_asa = 1;
      const h0 = this.terreno.altura(0, 0);
      return criarEstado({ pos: [0, h0 + 1.0 + cg[1] + e.pairando, 0], vel: [V, 0, 0], q: qFromEuler(0, e.theta_rad ?? 0, 0) });
    }
    return criarEstado(e);
  }

  /** Injeta falha no rotor i (0..3). */
  falharMotor(i) {
    this.rotores[i].falhar();
    this.eventos.push({ t_s: this.t, texto: `falha do motor ${i + 1}` });
  }

  /** Velocidade do CUBO/PONTO relativa ao ar, no corpo (m/s): u = R^T(v − vento) + ω × r. */
  _uArCorpo(r) {
    return add(this._uCG, cross(this.estado.omega, r));
  }

  passo() {
    const dt = this.dt;
    const p = this.projeto;
    const est = this.estado;

    // 1) Comandos (controle usa a telemetria do passo anterior)
    let cmd;
    if (this.piloto) cmd = this.piloto.passo(dt, this.tele);
    else if (this.controle) cmd = this.controle.passo(dt, this.tele, this.entradasManuais);
    else cmd = this.comandos;
    this.comandos = cmd;

    // 2) Atmosfera e vento
    const altitude = this.altitude_base_m + est.pos[1]; // m acima do nível do mar
    const atm = isa(altitude, this.T_ambiente_C + 273.15 - isa(this.altitude_base_m, 0, this._constIsa).T_K, this._constIsa);
    const rho = atm.rho; // kg/m³
    const hTerr = this.terreno.altura(est.pos[0], est.pos[2]);
    const h_agl = est.pos[1] - hTerr; // m
    const vArMundoAnt = sub(est.vel, this._ventoAnt || [0, 0, 0]);
    const vento = this.vento.passo(dt, Math.max(h_agl, 0.5), norm(vArMundoAnt));
    this._ventoAnt = vento;
    this._uCG = qRotInv(est.q, sub(est.vel, vento)); // m/s, velocidade do CG relativa ao ar no corpo

    // 3) Atuador da asa (abre/fecha a taxa constante) e superfícies (1ª ordem, τ = 0,05 s, limitadas)
    const taxaAsa = 1 / p.asa.tempo_abrir_s; // 1/s
    const alvoAsa = cmd.abertura_asa_cmd ? 1 : 0;
    this.abertura_asa += clamp(alvoAsa - this.abertura_asa, -taxaAsa * dt, taxaAsa * dt);
    const lim = {
      flap_rad: [0, p.asa.flap.deflexao_max_rad], aileron_rad: [-p.asa.aileron.deflexao_max_rad, p.asa.aileron.deflexao_max_rad],
      profundor_rad: [-p.empenagem.horizontal.deflexao_max_rad, p.empenagem.horizontal.deflexao_max_rad],
      leme_rad: [-p.empenagem.vertical.deflexao_max_rad, p.empenagem.vertical.deflexao_max_rad],
    };
    const k = dt / 0.05;
    for (const s of Object.keys(this.sup)) {
      const alvo = clamp(Number.isFinite(cmd[s]) ? cmd[s] : 0, lim[s][0], lim[s][1]);
      this.sup[s] += (alvo - this.sup[s]) * Math.min(k, 1);
    }

    // 4) Rotores. Teto de potência elétrica da bateria repartido proporcionalmente à demanda anterior.
    const resRot = [];
    const P_aux = p.bateria.P_auxiliares_W; // W
    const P_rodas_ant = this._P_rodas_W || 0;
    // Peso de cada rotor na repartição do teto: P ∝ T^1,5 (teoria do momento), pelo empuxo COMANDADO,
    // para que um rotor com pouca potência no passo anterior não fique preso sem autoridade.
    const Tcmd = cmd.rotores.map((r, i) => (this.rotores[i].falho ? 0 : Math.max(0, Number.isFinite(r.T_cmd_N) ? r.T_cmd_N : 0)));
    // Empuxo útil para a repartição: o comandado limitado ao máximo que o rotor consegue (passo anterior),
    // para que um rotor pedindo além do possível não tire potência dos outros.
    // T_max de cada rotor no TETO DO MOTOR (não na fatia da bateria, senão um rotor em ~0 trava em 0):
    // teoria do momento em pairar, T_max = (P_eixo·FM·√(2ρA))^(2/3)  [N], com P_eixo = Pmax·fração de motores bons.
    const rhoAnt = this.tele?.rho ?? 1.225; // kg/m³
    const A1 = Math.PI * (p.rotores.diametro_m / 2) ** 2; // m²
    const Tmax_motor = this.rotores.map((r) => {
      const fr = r.fracao_potencia ?? (r.falho ? 0 : 1);
      return (p.rotores.Pmax_eixo_W * fr * p.rotores.figura_merito * Math.sqrt(2 * rhoAnt * A1)) ** (2 / 3);
    });
    const P_rot_ant = Tcmd.map((T, i) => Math.min(T, Tmax_motor[i]) ** 1.5);
    const somaAnt = P_rot_ant.reduce((a, b) => a + b, 0);
    const P_disp_rot = Math.max(0, this.P_disp_W - P_aux - Math.max(0, P_rodas_ant)); // W
    let F = [0, 0, 0], M = [0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const rot = this.rotores[i];
      const r = rot.posicao; // m, corpo rel. CG
      const hubMundo = add(est.pos, qRot(est.q, r));
      const frac = somaAnt > 1 ? P_rot_ant[i] / somaAnt : 0.25;
      const res = rot.passo(dt, {
        T_cmd_N: Tcmd[i],
        delta_cmd_rad: Number.isFinite(cmd.rotores[i].delta_cmd_rad) ? cmd.rotores[i].delta_cmd_rad : 0,
        abertura_braco_cmd: cmd.abertura_braco_cmd ? 1 : 0,
        u_ar_corpo: this._uArCorpo(r),
        rho,
        h_solo_m: Math.max(0.05, hubMundo[1] - this.terreno.altura(hubMundo[0], hubMundo[2])),
        P_max_disponivel_W: Number.isFinite(P_disp_rot) ? P_disp_rot * frac : Infinity,
      });
      resRot.push(res);
      F = add(F, res.F); M = add(M, res.M);
    }
    this._P_rot_ant = resRot.map((r) => Math.max(0, r.P_eletrica_W));

    // 5) Aerodinâmica com a esteira dos rotores sobre a asa/empenagem
    const self = this;
    const w_ar = (ponto) => {
      let w = scale(self._uArCorpo(ponto), -1); // ar sobre o ponto = −(velocidade do ponto relativa ao ar)
      for (const rot of self.rotores) w = add(w, rot.velocidadeEsteira(ponto));
      return w;
    };
    const asaPontoMundo = add(est.pos, qRot(est.q, sub([0, p.asa.y_m, 0], this.mi.cg_O_m)));
    const resAero = this.aero.calcular({
      w_ar, rho, u_ar_cg: this._uCG,
      h_solo_m: Math.max(0.05, asaPontoMundo[1] - this.terreno.altura(asaPontoMundo[0], asaPontoMundo[2])),
      abertura_asa: this.abertura_asa,
      ...this.sup,
    });
    F = add(F, resAero.F); M = add(M, resAero.M);

    // 6) Rodas / trem de pouso
    const resRodas = this.rodas.passo(dt, {
      estado: est, terreno: this.terreno,
      acelerador: clamp(Number.isFinite(cmd.acelerador) ? cmd.acelerador : 0, 0, 1),
      freio: clamp(Number.isFinite(cmd.freio) ? cmd.freio : 0, 0, 1),
      direcao_rad: Number.isFinite(cmd.direcao_rad) ? cmd.direcao_rad : 0,
      P_max_disponivel_W: Math.max(0, this.P_disp_W - P_aux), modo: cmd.modo_rodas || 'estrada',
    });
    F = add(F, resRodas.F); M = add(M, resRodas.M);
    this._P_rodas_W = resRodas.P_eletrica_W;

    // 7) Contato do casco
    const abertos = this.abertura_asa > 0.5 || this.rotores.some((r) => (r.abertura_braco ?? 0) > 0.5);
    const resCasco = (abertos ? this.casco : this.cascoEstrada).calcular(est, this.terreno);
    F = add(F, resCasco.F); M = add(M, resCasco.M);
    if (resCasco.dano && !this.dano) { this.dano = true; this.eventos.push({ t_s: this.t, texto: 'casco bateu no chão (dano)' }); }

    // 8) Bateria
    if (this.piloto?.faseAtual) this.bateria.fase = this.piloto.faseAtual;
    const P_rot = resRot.reduce((a, r) => a + r.P_eletrica_W, 0); // W
    const P_total = P_rot + resRodas.P_eletrica_W + P_aux; // W
    const resBat = this.bateria.passo(dt, P_total);
    // A bateria também está "limitando" quando os rotores bateram no teto repartido dela (atuação via rotor)
    this._limitadoPeloTeto = Number.isFinite(P_disp_rot) && resRot.some((r) => r.saturado) && P_rot >= 0.98 * P_disp_rot;
    this.P_disp_W = resBat.P_disponivel_max_W;

    // 9) Integração do corpo rígido (gravidade somada dentro de integrar)
    const novo = integrar(est, F, M, this.mi, this.g, dt);
    this.estado = novo;
    this.t += dt;
    this.n += 1;

    const v_imp = Math.max(resRodas.v_impacto_m_s || 0, resCasco.v_impacto_m_s || 0);
    if (v_imp > this.v_impacto_max_m_s) this.v_impacto_max_m_s = v_imp;

    this._ultimoRes = { resRot, resAero, resRodas, resCasco, resBat, atm, vento, P_rot, P_total };
    this.tele = this._montarTele(this._ultimoRes, { F });
    if (this.n % DECIMACAO_REGISTRO === 0) this._registrar();
    return this.tele;
  }

  _montarTele(res, { F }) {
    const p = this.projeto, est = this.estado;
    const cg = this.mi.cg_O_m;
    const euler = qToEuler(est.q);
    const vento = res?.vento || [0, 0, 0];
    const u = qRotInv(est.q, sub(est.vel, vento));
    const Var = norm(u);
    const alfa = Math.atan2(-u[1], u[0]);
    const beta = Var > 1e-3 ? Math.asin(clamp(u[2] / Var, -1, 1)) : 0;
    const hTerr = this.terreno.altura(est.pos[0], est.pos[2]);
    // menor folga das rodas: ponto mais baixo do pneu na posição de projeto
    let h_rodas = Infinity;
    for (const pr of p.estrada.rodas_posicoes_m) {
      const r = sub(pr, cg);
      const w = add(est.pos, qRot(est.q, r));
      h_rodas = Math.min(h_rodas, w[1] - p.geometria.diametro_roda_m / 2 - this.terreno.altura(w[0], w[2]));
    }
    const acel = est.acel_mundo || [0, 0, 0];
    const yCorpo = qRot(est.q, [0, 1, 0]);
    // fator de carga: aceleração específica (F/m, sem gravidade) projetada no eixo y do corpo
    const n = dot(est.acel_especifica_mundo || add(acel, [0, this.g, 0]), yCorpo) / this.g;
    const rb = res?.resBat;
    const Ah = (p.bateria.capacidade_instalada_kWh * 1000) / (p.bateria.celulas_serie * p.bateria.celula_V_nominal);
    const ra = res?.resAero;
    const rr = res?.resRodas;
    return {
      t_s: this.t, dt_s: this.dt,
      pos_m: est.pos.slice(), vel_m_s: est.vel.slice(), q: est.q.slice(), omega_rad_s: est.omega.slice(), euler,
      acel_m_s2: acel, fator_carga_n: n,
      altitude_m: this.altitude_base_m + est.pos[1], h_agl_m: est.pos[1] - hTerr, h_rodas_m: h_rodas,
      V_ar_m_s: Var, V_solo_m_s: Math.hypot(est.vel[0], est.vel[2]), vz_m_s: est.vel[1], u_ar_corpo: u,
      alfa_rad: Var > 0.5 ? alfa : 0, beta_rad: beta,
      rho: res?.atm?.rho ?? isa(this.altitude_base_m + est.pos[1]).rho, T_ar_K: res?.atm?.T_K ?? 288.15, vento_m_s: vento,
      massa_kg: this.mi.massa_kg, cg_O_m: cg,
      rotores: this.rotores.map((rot, i) => {
        const r = res?.resRot?.[i];
        return {
          T_N: r?.T_N ?? 0, P_eixo_W: r?.P_eixo_W ?? 0, P_eletrica_W: r?.P_eletrica_W ?? 0,
          delta_rad: rot.delta_rad ?? 0, Omega_rad_s: r?.Omega_rad_s ?? 0, v_induzida_m_s: r?.v_induzida_m_s ?? 0,
          saturado: !!r?.saturado, falho: !!rot.falho, abertura_braco: rot.abertura_braco ?? 0,
          fracao_potencia: rot.fracao_potencia ?? (rot.falho ? 0 : 1), T_max_N: r?.T_max_N,
        };
      }),
      aero: {
        L_N: ra?.L_N ?? 0, D_N: ra?.D_N ?? 0, CL_asa: ra?.CL_asa ?? 0, alfa_max_faixa_rad: ra?.alfa_max_faixa_rad ?? 0,
        margem_estol: ra?.margem_estol ?? 1, estolada: !!ra?.estolada,
      },
      abertura_asa: this.abertura_asa, flap_rad: this.sup.flap_rad,
      superficies: { ...this.sup },
      rodas: {
        no_chao: !!rr?.tocando, tocando: !!rr?.tocando, forcas_normais_N: rr?.forcas_normais_N ?? [0, 0, 0, 0],
        v_impacto_m_s: rr?.v_impacto_m_s ?? 0, detalhe: rr?.rodas,
      },
      bateria: {
        soc: this.bateria.soc ?? rb?.soc, V_V: rb?.V_terminal_V ?? 0, I_A: rb?.I_A ?? 0, C_taxa: (rb?.I_A ?? 0) / Ah,
        T_C: rb?.T_C ?? this.bateria.T_C, P_W: rb?.P_fornecida_W ?? 0, limitada: !!rb?.limitada || !!this._limitadoPeloTeto,
        energia_usada_kWh: (this.bateria.energiaUsada_J ?? 0) / 3.6e6,
        energia_restante_util_kWh: (this.bateria.energiaRestanteUtil_J ?? 0) / 3.6e6,
        esgotada: !!rb?.esgotada, P_disponivel_max_W: rb?.P_disponivel_max_W,
      },
      P_total_eletrica_W: res?.P_total ?? 0, P_rotores_eletrica_W: res?.P_rot ?? 0, P_rodas_eletrica_W: rr?.P_eletrica_W ?? 0,
      fase: this.piloto?.faseAtual ?? (this.controle ? 'manual' : '—'),
      modo: this.comandos?.modo_rodas === 'voo' ? 'voo' : (this.rotores.some((r) => (r.abertura_braco ?? 0) > 0) ? 'voo' : 'estrada'),
      dano: this.dano, v_impacto_max_m_s: this.v_impacto_max_m_s,
      energia_mecanica_J: energiaMecanica(est, this.mi, this.g).total_J,
      F_corpo_N: F,
    };
  }

  _registrar() {
    const t = this.tele, R = this.registro;
    const campos = {
      t: t.t_s, x: t.pos_m[0], z: t.pos_m[2], altitude: t.altitude_m, h_agl: t.h_agl_m, V_ar: t.V_ar_m_s, vz: t.vz_m_s,
      alfa_graus: (t.alfa_rad * 180) / Math.PI, theta_graus: (t.euler.theta * 180) / Math.PI,
      phi_graus: (t.euler.phi * 180) / Math.PI, psi_graus: (t.euler.psi * 180) / Math.PI,
      P_total_kW: t.P_total_eletrica_W / 1000, P_rot_kW: t.P_rotores_eletrica_W / 1000,
      P1_kW: t.rotores[0].P_eletrica_W / 1000, P2_kW: t.rotores[1].P_eletrica_W / 1000,
      P3_kW: t.rotores[2].P_eletrica_W / 1000, P4_kW: t.rotores[3].P_eletrica_W / 1000,
      delta_graus: (t.rotores[0].delta_rad * 180) / Math.PI,
      soc: t.bateria.soc, T_bat_C: t.bateria.T_C, I_A: t.bateria.I_A, C_taxa: t.bateria.C_taxa, V_bat: t.bateria.V_V,
      CL: t.aero.CL_asa, margem_estol: t.aero.margem_estol, L_N: t.aero.L_N, D_N: t.aero.D_N, n: t.fator_carga_n,
      vento_x: t.vento_m_s[0], vento_z: t.vento_m_s[2], energia_kWh: t.bateria.energia_usada_kWh,
    };
    for (const [k, v] of Object.entries(campos)) (R[k] ||= []).push(v);
  }

  /** Avança até t_fim (s) ou até o piloto concluir. Retorna a telemetria final. */
  rodar(t_fim, aoPasso) {
    const nMax = Math.round((t_fim - this.t) / this.dt);
    for (let i = 0; i < nMax; i++) {
      const tele = this.passo();
      if (aoPasso && aoPasso(tele, this) === false) break;
      if (this.piloto?.concluido) break;
    }
    return this.tele;
  }

  /** Estado para o visual (CONTRATO 4.10). */
  estadoVisual() {
    return {
      pos_m: this.estado.pos, q: this.estado.q,
      rotores: this.rotores.map((r) => ({
        delta_rad: r.delta_rad ?? 0, abertura_braco: r.abertura_braco ?? 0, Omega_rad_s: r.Omega_rad_s ?? 0,
        falho: !!r.falho, angulo_pa_rad: r.angulo_pa_rad ?? 0,
      })),
      abertura_asa: this.abertura_asa, ...this.sup,
      rodas: (this.tele.rodas.detalhe || []).map((w) => ({ angulo_rad: w.angulo_rad ?? 0, esterco_rad: w.esterco_rad ?? 0, compressao_m: w.compressao_m ?? 0 })),
    };
  }
}
