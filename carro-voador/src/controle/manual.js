// Controle manual ASSISTIDO (agente 7, CONTRATO §4.7): o teclado vira referências de velocidade/rumo/altitude
// para o ControladorVoo; a transição pairar ↔ cruzeiro é automática quando pedida.
//
// entradas = { arfagem, rolagem, guinada, coletivo (−1..1), acelerador (0..1), freio (0..1), direcao (−1..1),
//              alternarModo: 'voo'|'estrada'|null, pedirTransicao: 'cruzeiro'|'pairar'|null }
// Sinais: arfagem > 0 = nariz para cima (em pairar: recua; no cruzeiro: sobe);
//         rolagem > 0 = asa direita para baixo (em pairar: anda para a direita; no cruzeiro: curva à direita);
//         guinada > 0 = nariz para a esquerda; coletivo > 0 = sobe (em pairar) / acelera (no cruzeiro);
//         direcao > 0 = esterça para a esquerda.

import { add, scale, clamp, sub, norm, qToEuler } from '../util/vetor.js';
import { ControladorVoo, mesclar } from './controlador.js';

export const CONFIG_MANUAL = {
  v_h_max_m_s: 8,          // [m/s] velocidade horizontal máxima em pairar (manche no batente)
  vz_max_m_s: 3,           // [m/s] subida/descida com o coletivo
  taxa_guinada_rad_s: 0.4, // [rad/s]
  coleira_m: 3,            // [m] distância máxima entre a referência integrada e a posição real
  zona_morta: 0.05,        // [-]
  // cruzeiro
  taxa_rumo_rad_s: 0.15,   // [rad/s] com rolagem no batente
  taxa_altitude_m_s: 3,    // [m/s] com arfagem no batente
  taxa_V_m_s2: 2,          // [m/s²] com coletivo no batente
  V_max_m_s: 70,
  V_min_fator_estol: 1.3,  // [-] V mínima no cruzeiro = 1,3·V_estol
  // pouso assistido
  h_pouso_auto_m: 1.5,     // [m] abaixo disso, coletivo para baixo vira modo pouso
  coletivo_decolar: 0.2,   // [-] coletivo mínimo para sair do chão
  // transições
  asa_aberta_min: 0.98, V_fim_desacel_m_s: 1.0, fim_transicao_frac: 0.95,
};

export class ControleManual {
  /**
   * @param projeto projeto.json
   * @param massaInercia { massa_kg, cg_O_m, I_cg, I_inv }
   * @param opcoes { manual: sobrescritas de CONFIG_MANUAL, controle: sobrescritas de CONFIG_CONTROLE }
   */
  constructor(projeto, massaInercia, opcoes = {}) {
    this.projeto = projeto;
    this.mi = massaInercia;
    this.cfg = mesclar(CONFIG_MANUAL, opcoes.manual);
    this.controlador = new ControladorVoo(projeto, massaInercia, opcoes.controle);
    this.modo = null;          // 'estrada' | 'voo'
    this.estado = 'solo';      // solo | pairar | pouso | abrindo_asa | transicao_cruzeiro | cruzeiro | transicao_pairar
    this.posRef = null; this.rumo = null; this.altRef = null; this.Vref = null;
    this.bracoCmd = null; this.asaCmd = null;
    this._pedidoAnt = null; this._modoAnt = null;
  }

  _zm(x) { const z = this.cfg.zona_morta; return Math.abs(x || 0) < z ? 0 : clamp(x, -1, 1); }

  passo(dt, tele, entradas = {}) {
    const c = this.cfg;
    const e = qToEuler(tele.q);
    const noChao = !!(tele.rodas?.no_chao || tele.rodas?.tocando);
    if (this.modo === null) this.modo = tele.modo === 'estrada' ? 'estrada' : 'voo';
    if (this.bracoCmd === null) this.bracoCmd = (tele.rotores?.[0]?.abertura_braco ?? 1) > 0.5 ? 1 : 0;
    if (this.asaCmd === null) this.asaCmd = (tele.abertura_asa ?? 0) > 0.5 ? 1 : 0;
    if (this.rumo === null) this.rumo = e.psi;
    if (this.estado === 'solo' && !noChao) { this.estado = 'pairar'; this.posRef = tele.pos_m.slice(); }

    // troca voo/estrada (só no chão e parado em solo)
    if (entradas.alternarModo && entradas.alternarModo !== this._modoAnt && noChao && this.estado === 'solo') {
      this.modo = entradas.alternarModo;
    }
    this._modoAnt = entradas.alternarModo ?? null;

    if (this.modo === 'estrada') {
      this.bracoCmd = 0; this.asaCmd = 0;
      const dirMax = this.projeto.estrada.esterco_max_rad;
      return {
        rotores: [0, 1, 2, 3].map(() => ({ T_cmd_N: 0, delta_cmd_rad: 0 })),
        abertura_braco_cmd: 0, abertura_asa_cmd: 0,
        flap_rad: 0, aileron_rad: 0, profundor_rad: 0, leme_rad: 0,
        acelerador: clamp(entradas.acelerador || 0, 0, 1), freio: clamp(entradas.freio || 0, 0, 1),
        direcao_rad: this._zm(entradas.direcao) * dirMax, modo_rodas: 'estrada',
      };
    }
    this.bracoCmd = 1;

    const arf = this._zm(entradas.arfagem), rol = this._zm(entradas.rolagem);
    const gui = this._zm(entradas.guinada), col = this._zm(entradas.coletivo);
    const pedido = entradas.pedirTransicao ?? null;
    const novoPedido = pedido && pedido !== this._pedidoAnt ? pedido : null;
    this._pedidoAnt = pedido;
    const Vs = this.controlador.Vestol(tele.rho ?? 1.225, tele.massa_kg ?? this.mi.massa_kg);
    const Vcru = this.projeto.missao_referencia.V_cruzeiro_m_s;
    const alt = tele.altitude_m ?? tele.pos_m[1];
    const base = alt - tele.pos_m[1];
    let ref;

    if (novoPedido === 'cruzeiro' && (this.estado === 'pairar')) {
      this.estado = 'abrindo_asa'; this.altRef = alt; this.asaCmd = 1;
    }
    if (novoPedido === 'pairar' && (this.estado === 'cruzeiro' || this.estado === 'transicao_cruzeiro')) {
      this.estado = 'transicao_pairar';
    }

    switch (this.estado) {
      case 'solo': {
        if (col > c.coletivo_decolar) { this.estado = 'pairar'; this.posRef = tele.pos_m.slice(); }
        else { ref = { modo: 'solo' }; break; }
      } // fallthrough para pairar
      case 'pairar':
      case 'abrindo_asa': {
        // pouso assistido: coletivo para baixo perto do chão
        const hr = tele.h_rodas_m ?? 99;
        if (this.estado === 'pairar' && col < -0.5 && hr < c.h_pouso_auto_m) { this.estado = 'pouso'; this.posRef = tele.pos_m.slice(); }
        if (this.estado === 'abrindo_asa' && (tele.abertura_asa ?? 0) >= c.asa_aberta_min) {
          this.estado = 'transicao_cruzeiro'; this.Vref = Vcru; this.origem = tele.pos_m.slice();
        }
        if (!this.posRef) this.posRef = tele.pos_m.slice();
        // velocidade no referencial do rumo: frente = −arfagem, direita = +rolagem
        const d = [Math.cos(this.rumo), 0, -Math.sin(this.rumo)];
        const r = [Math.sin(this.rumo), 0, Math.cos(this.rumo)];
        const vh = add(scale(d, -arf * c.v_h_max_m_s), scale(r, rol * c.v_h_max_m_s));
        const v = [vh[0], col * c.vz_max_m_s, vh[2]];
        this.posRef = add(this.posRef, scale(v, dt));
        // coleira: referência não se afasta demais da posição real
        const dif = sub(this.posRef, tele.pos_m);
        const n = norm(dif);
        if (n > c.coleira_m) this.posRef = add(tele.pos_m, scale(dif, c.coleira_m / n));
        this.rumo += gui * c.taxa_guinada_rad_s * dt;
        ref = { modo: 'pairar', pos_m: this.posRef.slice(), vel_m_s: v, rumo_rad: this.rumo, vz_m_s: c.vz_max_m_s };
        break;
      }
      case 'pouso': {
        if (col > c.coletivo_decolar) { this.estado = 'pairar'; this.posRef = tele.pos_m.slice(); ref = { modo: 'pairar', pos_m: this.posRef.slice(), rumo_rad: this.rumo }; break; }
        ref = { modo: 'pouso', pos_m: this.posRef.slice(), vz_m_s: 1.0, rumo_rad: this.rumo };
        if (noChao && (tele.rotores || []).every((x) => (x.T_N ?? 0) < 50)) this.estado = 'solo';
        break;
      }
      case 'transicao_cruzeiro':
      case 'cruzeiro': {
        this.asaCmd = 1;
        this.Vref = clamp(this.Vref + col * c.taxa_V_m_s2 * dt, c.V_min_fator_estol * Vs, c.V_max_m_s);
        this.altRef += arf * c.taxa_altitude_m_s * dt;
        this.rumo += (-rol * c.taxa_rumo_rad_s + gui * 0.3 * c.taxa_rumo_rad_s) * dt;
        const delta = (tele.rotores || []).reduce((s, x) => s + (x.delta_rad ?? 0), 0) / 4;
        if (this.estado === 'transicao_cruzeiro' && (tele.V_ar_m_s ?? 0) >= c.fim_transicao_frac * this.Vref && delta > 1.2) this.estado = 'cruzeiro';
        ref = { modo: this.estado === 'cruzeiro' ? 'cruzeiro' : 'transicao', V_m_s: this.Vref, altitude_m: this.altRef, rumo_rad: this.rumo };
        break;
      }
      case 'transicao_pairar': {
        this.altRef += arf * c.taxa_altitude_m_s * dt;
        ref = { modo: 'transicao', V_m_s: 0, altitude_m: this.altRef, rumo_rad: this.rumo };
        if ((tele.V_solo_m_s ?? 99) < c.V_fim_desacel_m_s && (tele.V_ar_m_s ?? 0) < 0.5 * Vs) {
          // referência = ponto de parada previsto (sem frenagem brusca)
          const v = tele.vel_m_s, aF = this.controlador.cfg.posicao.a_frenagem_m_s2;
          const vh = Math.hypot(v[0], v[2]);
          this.estado = 'pairar';
          this.posRef = [tele.pos_m[0] + v[0] * vh / (2 * aF), tele.pos_m[1], tele.pos_m[2] + v[2] * vh / (2 * aF)];
        }
        break;
      }
      default:
        ref = { modo: 'pairar' };
    }
    if (ref.altitude_m === undefined && ref.pos_m) ref.altitude_m = ref.pos_m[1] + base;
    ref.abertura_braco_cmd = this.bracoCmd;
    ref.abertura_asa_cmd = this.asaCmd;
    this.ref = ref;
    return this.controlador.passo(dt, tele, ref);
  }
}
