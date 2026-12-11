// Planta SIMPLIFICADA, só para testes de unidade do controle (agente 7). NÃO é o modelo oficial
// (esse é src/sim/veiculo.js com rotores/aero/bateria/rodas dos outros agentes).
//
// Corpo rígido 6 GDL; 4 rotores com atraso de 1ª ordem (τ = 50 ms), inclinação limitada em taxa,
// empuxo máximo por potência de eixo 110 kW (teoria do momento, FM e η axial próprios), torque de reação;
// gravidade; arrasto quadrático do corpo; asa simples CL = 4,6·(α + 0,05) com CLmax = 1,6 (pós-estol cai);
// empenagem simples (horizontal com profundor, vertical com leme), aileron, amortecimento de rolagem;
// contato com o chão por 4 pontos das rodas (mola-amortecedor + atrito viscoso).
// Produz um subconjunto da telemetria do CONTRATO §4.8.

import {
  add, sub, scale, dot, cross, norm, normalize, clamp,
  qRot, qRotInv, qToEuler, qIntegrate, m3Inv, m3MulV,
} from '../util/vetor.js';

/** Massa, CG e inércia aproximados a partir de projeto.massa.itens (caixas sólidas + Steiner). */
export function massaInerciaSimples(projeto) {
  const itens = projeto.massa.itens;
  let m = 0; const cg = [0, 0, 0];
  for (const it of itens) { m += it.massa_kg; for (let k = 0; k < 3; k++) cg[k] += it.massa_kg * it.pos_m[k]; }
  for (let k = 0; k < 3; k++) cg[k] /= m;
  const I = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const it of itens) {
    const [a, b, c] = it.dim_m; const mi = it.massa_kg;
    const Ic = [mi * (b * b + c * c) / 12, mi * (a * a + c * c) / 12, mi * (a * a + b * b) / 12];
    const r = sub(it.pos_m, cg);
    const r2 = dot(r, r);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      I[i][j] += (i === j ? Ic[i] : 0) + mi * ((i === j ? r2 : 0) - r[i] * r[j]);
    }
  }
  return { massa_kg: m, cg_O_m: cg, I_cg: I, I_inv: m3Inv(I) };
}

export class PlantaTeste {
  /**
   * @param projeto projeto.json
   * @param mi massaInercia
   * @param o { pos, vel, q, omega, vento, abertura_asa, abertura_braco, rho, eta_axial, FM }
   */
  constructor(projeto, mi, o = {}) {
    this.p = projeto; this.mi = mi;
    this.g = projeto.constantes.g;
    this.pos = (o.pos || [0, 10, 0]).slice();
    this.vel = (o.vel || [0, 0, 0]).slice();
    this.q = (o.q || [1, 0, 0, 0]).slice();
    this.omega = (o.omega || [0, 0, 0]).slice();
    this.vento = (o.vento || [0, 0, 0]).slice();
    this.rho = o.rho ?? 1.225;
    this.t = 0;
    this.FM = o.FM ?? 0.68;             // levemente pior que o do controle (planta "real" difere)
    this.eta_axial = o.eta_axial ?? 0.85;
    const pr = projeto.rotores;
    this.A = Math.PI * (pr.diametro_m / 2) ** 2;
    this.Omega = pr.velocidade_ponta_pairar_m_s / (pr.diametro_m / 2);
    const Th = (mi.massa_kg * this.g) / 4;
    const T0 = o.empuxoInicial ?? (o.pos && o.pos[1] > 2 ? Th : 0);
    this.rot = pr.posicoes_m.map((p, i) => ({
      r: sub(p, mi.cg_O_m), s: pr.sentido[i], T: T0, delta: 0, falho: false, saturado: false, P: 0,
      abertura: o.abertura_braco ?? 1,
    }));
    this.abertura_asa = o.abertura_asa ?? 0;
    this.flap = 0;
    const rr = projeto.geometria.diametro_roda_m / 2;
    this.rodas = projeto.estrada.rodas_posicoes_m.map((p) => sub(add(p, [0, -rr, 0]), mi.cg_O_m));
    this.contato = { tocando: false, v_impacto_m_s: 0, N: [0, 0, 0, 0] };
    this.jaTocou = this.pos[1] < 1.2;
    this.aero = { L_N: 0, D_N: 0, CL_asa: 0, alfa_max_faixa_rad: 0, margem_estol: 1, estolada: false };
    this._tele = null;
  }

  /** Altura do CG em repouso sobre as rodas [m]. */
  static alturaRepouso(projeto, mi) {
    const rr = projeto.geometria.diametro_roda_m / 2;
    return -(projeto.estrada.rodas_posicoes_m[0][1] - rr - mi.cg_O_m[1]) - 0.04;
  }

  falhar(i) { this.rot[i].falho = true; }

  _Tmax(Va) {
    const P = this.p.rotores.Pmax_eixo_W, rho = this.rho, A = this.A, FM = this.FM, eta = this.eta_axial;
    const pot = (T) => { const vi = -Va / 2 + Math.sqrt(Va * Va / 4 + T / (2 * rho * A)); return T * Va / eta + T * vi / FM; };
    let lo = 0, hi = 20000;
    for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (pot(m) > P) hi = m; else lo = m; }
    return lo;
  }

  passo(dt, cmd) {
    const p = this.p, g = this.g, m = this.mi.massa_kg;
    const F = [0, 0, 0], M = [0, 0, 0];
    const somar = (f, r) => { F[0] += f[0]; F[1] += f[1]; F[2] += f[2]; const mm = cross(r, f); M[0] += mm[0]; M[1] += mm[1]; M[2] += mm[2]; };
    const u = qRotInv(this.q, sub(this.vel, this.vento)); // [m/s] corpo, rel. ar
    // ----- rotores -----
    const pr = p.rotores;
    for (let i = 0; i < 4; i++) {
      const R = this.rot[i];
      const c = cmd.rotores[i];
      R.abertura = clamp(R.abertura + (cmd.abertura_braco_cmd ? 1 : -1) * dt / pr.tempo_desdobrar_s, 0, 1);
      const dCmd = clamp(c.delta_cmd_rad, pr.inclinacao_min_rad, pr.inclinacao_max_rad);
      R.delta += clamp(dCmd - R.delta, -pr.taxa_inclinacao_rad_s * dt, pr.taxa_inclinacao_rad_s * dt);
      const e = [Math.sin(R.delta), Math.cos(R.delta), 0];
      const uloc = add(u, cross(this.omega, R.r));
      const Va = Math.max(0, dot(uloc, e));
      const Tm = this._Tmax(Va);
      let Tc = R.falho || R.abertura < 0.99 ? 0 : Math.max(0, c.T_cmd_N);
      R.saturado = Tc > Tm;
      Tc = Math.min(Tc, Tm);
      R.T += (Tc - R.T) * dt / pr.tau_motor_s;
      const vi = -Va / 2 + Math.sqrt(Va * Va / 4 + R.T / (2 * this.rho * this.A));
      R.P = R.T * Va / this.eta_axial + R.T * vi / this.FM; // [W]
      R.vi = vi;
      const Q = R.P / this.Omega; // [N·m]
      somar(scale(e, R.T), R.r);
      for (let k = 0; k < 3; k++) M[k] += R.s * Q * e[k];
    }
    // ----- aerodinâmica -----
    this.abertura_asa = clamp(this.abertura_asa + (cmd.abertura_asa_cmd ? 1 : -1) * dt / p.asa.tempo_abrir_s, 0, 1);
    this.flap = cmd.flap_rad || 0;
    const V = norm(u);
    const qd = 0.5 * this.rho * V * V; // [Pa]
    const ab = this.abertura_asa;
    let L = 0, D = 0, CL = 0, alfa = 0;
    // arrasto do corpo por eixo (CdA [m²]): frontal, vertical, lateral
    const CdA = [p.corpo.Cd_frontal * p.corpo.area_frontal_m2 + p.corpo.CdA_extra_voo_m2,
      p.corpo.Cd_vertical * p.corpo.area_planta_m2, p.corpo.Cd_lateral * p.corpo.area_lateral_m2];
    const Fcorpo = [0, 1, 2].map((k) => -0.5 * this.rho * CdA[k] * Math.abs(u[k]) * u[k]);
    somar(Fcorpo, [0, 0, 0]);
    if (V > 1) {
      alfa = Math.atan2(-u[1], u[0]);
      const w = scale(u, -1 / V);
      const dirL = normalize(cross([w[0], w[1], 0], [0, 0, 1]));
      // asa
      const CLlin = 4.6 * (alfa + 0.05) + 0.6 * this.flap;
      CL = CLlin > 1.6 ? Math.max(0.8, 1.6 - 2 * (CLlin - 1.6)) : Math.max(CLlin, -1.2);
      CL *= ab;
      const CD = (0.03 + CL * CL / (Math.PI * 0.8 * 6.75)) * ab + (CLlin > 1.6 ? 0.3 * ab : 0);
      const S = p.asa.area_m2;
      const rAsa = sub([p.asa.x_bordo_ataque_m - 0.25 * p.asa.corda_media_m, p.asa.y_m, 0], this.mi.cg_O_m);
      const Fa = add(scale(dirL, qd * S * CL), scale(w, qd * S * CD));
      somar(Fa, rAsa);
      M[2] += qd * S * p.asa.corda_media_m * p.asa.perfil.cm0 * ab; // momento de arfagem do perfil
      // aileron e amortecimento de rolagem
      M[0] += qd * S * p.asa.envergadura_m * (0.2 * (cmd.aileron_rad || 0) * ab
        - 0.5 * this.omega[0] * p.asa.envergadura_m / (2 * Math.max(V, 5)) * ab);
      L += qd * S * CL; D += qd * S * CD;
      // empenagem horizontal (com downwash 0,35·α)
      const eh = p.empenagem.horizontal;
      const rH = sub([eh.x_quarto_corda_m, eh.y_m, 0], this.mi.cg_O_m);
      const uH = add(u, cross(this.omega, rH));
      const aH = Math.atan2(-uH[1], uH[0]) - 0.35 * alfa * ab + eh.incidencia_rad + 0.6 * (cmd.profundor_rad || 0);
      const LH = qd * eh.area_m2 * 3.5 * clamp(aH, -0.3, 0.3);
      somar([0, LH, 0], rH);
      // empenagem vertical
      const ev = p.empenagem.vertical;
      const rV = sub([ev.x_quarto_corda_m, ev.y_m, 0], this.mi.cg_O_m);
      const uV = add(u, cross(this.omega, rV));
      const bV = Math.asin(clamp(uV[2] / Math.max(norm(uV), 1e-6), -1, 1));
      const YV = qd * ev.area_m2 * 2.4 * clamp(-bV + 0.6 * (cmd.leme_rad || 0), -0.4, 0.4);
      somar([0, 0, YV], rV);
      L += LH;
      D += norm(Fcorpo);
      const CLmax = 1.6;
      this.aero = { L_N: L, D_N: D, CL_asa: CL, alfa_max_faixa_rad: alfa, margem_estol: ab > 0.05 ? 1 - CL / (CLmax * ab) : 1, estolada: CLlin > 1.6 && ab > 0.5 && V > 10 };
    } else {
      this.aero = { L_N: 0, D_N: 0, CL_asa: 0, alfa_max_faixa_rad: 0, margem_estol: 1, estolada: false };
    }
    // ----- contato das rodas com o chão (y = 0) -----
    const Fw = [0, 0, 0];
    let tocando = false;
    for (let k = 0; k < 4; k++) {
      const rW = this.rodas[k];
      const pw = add(this.pos, qRot(this.q, rW));
      const vw = add(this.vel, qRot(this.q, cross(this.omega, rW)));
      let N = 0;
      if (pw[1] < 0) {
        tocando = true;
        if (!this.jaTocou) { this.jaTocou = true; this.contato.v_impacto_m_s = -vw[1]; }
        N = Math.max(0, -60000 * pw[1] - 6000 * vw[1]);
        const ft = [-vw[0], 0, -vw[2]];
        const vt = Math.hypot(ft[0], ft[2]);
        const mu = 0.8 * N * Math.min(1, vt / 0.2) / Math.max(vt, 1e-9);
        const fW = [ft[0] * mu, N, ft[2] * mu];
        Fw[0] += fW[0]; Fw[1] += fW[1]; Fw[2] += fW[2];
        const mb = cross(qRot(this.q, rW), fW);
        const mc = qRotInv(this.q, mb);
        M[0] += mc[0]; M[1] += mc[1]; M[2] += mc[2];
      }
      this.contato.N[k] = N;
    }
    this.contato.tocando = tocando;
    if (!tocando && this.pos[1] > 1.5) this.jaTocou = false;
    // ----- integração (Euler semi-implícito) -----
    const Fm = add(add(qRot(this.q, F), Fw), [0, -m * g, 0]);
    this.acel = scale(Fm, 1 / m);
    this.vel = add(this.vel, scale(this.acel, dt));
    this.pos = add(this.pos, scale(this.vel, dt));
    const I = this.mi.I_cg;
    const Iw = m3MulV(I, this.omega);
    const alfaAng = m3MulV(this.mi.I_inv, sub(M, cross(this.omega, Iw)));
    this.omega = add(this.omega, scale(alfaAng, dt));
    this.q = qIntegrate(this.q, this.omega, dt);
    this.t += dt;
    this.cmd = cmd;
  }

  get tele() {
    const u = qRotInv(this.q, sub(this.vel, this.vento));
    const V = norm(u);
    const hr = Math.min(...this.rodas.map((r) => add(this.pos, qRot(this.q, r))[1]));
    return {
      t_s: this.t, dt_s: 1 / 240,
      pos_m: this.pos.slice(), vel_m_s: this.vel.slice(), q: this.q.slice(), omega_rad_s: this.omega.slice(),
      euler: qToEuler(this.q), acel_m_s2: this.acel || [0, 0, 0],
      altitude_m: this.pos[1], h_agl_m: this.pos[1], h_rodas_m: hr,
      V_ar_m_s: V, V_solo_m_s: Math.hypot(this.vel[0], this.vel[2]), vz_m_s: this.vel[1],
      u_ar_corpo: u, alfa_rad: V > 1 ? Math.atan2(-u[1], u[0]) : 0, beta_rad: V > 1 ? Math.asin(clamp(u[2] / V, -1, 1)) : 0,
      rho: this.rho, T_ar_K: 288.15, vento_m_s: this.vento.slice(),
      massa_kg: this.mi.massa_kg, cg_O_m: this.mi.cg_O_m,
      rotores: this.rot.map((R) => ({
        T_N: R.T, P_eixo_W: R.P, P_eletrica_W: R.P / 0.9, delta_rad: R.delta, Omega_rad_s: this.Omega,
        v_induzida_m_s: R.vi || 0, saturado: R.saturado, falho: R.falho, abertura_braco: R.abertura,
      })),
      aero: { ...this.aero },
      abertura_asa: this.abertura_asa, flap_rad: this.flap,
      rodas: { no_chao: this.contato.tocando, tocando: this.contato.tocando, forcas_normais_N: this.contato.N.slice(), v_impacto_m_s: this.contato.v_impacto_m_s },
      modo: 'voo', dano: false,
    };
  }
}

/** Roda planta + função de controle por t_s segundos; aoPasso(tele, cmd) opcional. Retorna a última tele. */
export function simular(planta, controle, t_s, aoPasso) {
  const dt = 1 / 240;
  const n = Math.round(t_s / dt);
  let tele = planta.tele;
  for (let k = 0; k < n; k++) {
    const cmd = controle(dt, tele);
    planta.passo(dt, cmd);
    tele = planta.tele;
    if (aoPasso && aoPasso(tele, cmd) === false) break;
  }
  return tele;
}
