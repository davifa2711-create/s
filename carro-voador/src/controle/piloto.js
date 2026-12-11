// Piloto automático (agente 7): executa a lista de fases do CONTRATO §4.7 gerando referências para o
// ControladorVoo, com critérios de conclusão, eventos e métricas por fase.
//
// Convenções: altitude_m das fases na escala de tele.altitude_m (CG). rumo_rad na convenção de ψ
// (0 = +X do mundo, > 0 para a esquerda). Distâncias em m, velocidades em m/s, tempos em s.

import { sub, dot, qToEuler } from '../util/vetor.js';
import { ControladorVoo, mesclar } from './controlador.js';

export const CONFIG_PILOTO = {
  tol_altitude_m: 0.6,           // [m] chegada à altitude (decolar/subir)
  tol_vz_m_s: 0.5,               // [m/s]
  t_estavel_s: 1.0,              // [s] tempo dentro da tolerância para concluir
  folga_desdobrar_s: 0.5,        // [s] além de tempo_desdobrar_s quando a tele não informa abertura
  V_fim_transicao_frac: 0.95,    // [-] V_ar/V_alvo para concluir transição → cruzeiro
  delta_fim_transicao_rad: 1.2,  // [rad] inclinação média mínima dos rotores para concluir a transição
  t_max_transicao_s: 120,        // [s] limite de segurança (conclui mesmo assim, com evento)
  V_fim_desacel_m_s: 1.0,        // [m/s] velocidade de solo para concluir transição → pairar
  V_troca_pairar_frac: 0.7,      // [-] V_ar/V_estol abaixo da qual a lei de pairar termina a frenagem
  delta_troca_pairar_rad: 0.45,  // [rad] inclinação média máxima dos rotores para a troca
  V_alfa_metrica_m_s: 15,        // [m/s] α só entra na métrica acima desta V_ar (abaixo o ângulo não tem sentido)
  asa_aberta_min: 0.98,          // [-] abertura mínima da asa para começar a acelerar
  a_nivelar_m_s2: 0.8,             // [m/s²] desaceleração da rampa de altitude ao chegar ao alvo (decolar/subir)
  fechar_asa_apos_transicao: true,  // recolhe a asa ao terminar transicao_pairar (asa aberta em descida vertical
                                 // recebe o ar por baixo: momento de arfagem grande e superfícies sem efeito)
  t_pos_toque_s: 1.0,            // [s] após o corte do empuxo para concluir o pouso
  frenagem_estrada_m_s2: 2.5,    // [m/s²] desaceleração planejada no fim do trecho de estrada
  vz_decolar_padrao_m_s: 2.0,
  vz_pousar_padrao_m_s: 1.5,
};

const FASES_SEM_PERDA = new Set(['pousar', 'desdobrar', 'dobrar', 'estrada']);
const FASES_FRENTE = new Set(['transicao_cruzeiro', 'cruzeiro', 'transicao_pairar']);

export class PilotoAutomatico {
  /**
   * @param projeto projeto.json
   * @param massaInercia { massa_kg, cg_O_m, I_cg, I_inv }
   * @param fases lista de fases (CONTRATO §4.7)
   * @param opcoes { piloto: sobrescritas de CONFIG_PILOTO, controle: sobrescritas de CONFIG_CONTROLE }
   */
  constructor(projeto, massaInercia, fases, opcoes = {}) {
    this.projeto = projeto;
    this.mi = massaInercia;
    this.fases = fases.slice();
    this.cfg = mesclar(CONFIG_PILOTO, opcoes.piloto);
    this.controlador = new ControladorVoo(projeto, massaInercia, opcoes.controle);
    this.indice = -1;
    this.faseAtual = 'inicio';
    this.concluido = false;
    this.eventos = [];
    this.metricas = [];
    this.t = 0;
    this.bracoCmd = null; this.asaCmd = null;
    this.ref = null;
    this._falhasAvisadas = [false, false, false, false];
  }

  _evento(texto) { this.eventos.push({ t_s: +this.t.toFixed(3), texto }); }

  /** Um passo: devolve os comandos (CONTRATO §4.7). */
  passo(dt, tele) {
    this.t = tele.t_s ?? this.t + dt;
    if (this.bracoCmd === null) this.bracoCmd = (tele.rotores?.[0]?.abertura_braco ?? 1) > 0.5 ? 1 : 0;
    if (this.asaCmd === null) this.asaCmd = (tele.abertura_asa ?? 0) > 0.5 ? 1 : 0;
    if (this.indice < 0) this._proximaFase(tele);
    this._vigiar(tele);

    let ref;
    // permite concluir várias fases instantâneas no mesmo passo
    for (let k = 0; k < 4; k++) {
      if (this.concluido) { ref = this._refFinal(tele); break; }
      ref = this._referencia(dt, tele);
      if (!this.f.terminou) break;
      this._fecharMetricas(tele);
      this._proximaFase(tele);
    }
    this._medir(dt, tele);
    ref.abertura_braco_cmd = this.bracoCmd;
    ref.abertura_asa_cmd = this.asaCmd;
    this.ref = ref;
    return this.controlador.passo(dt, tele, ref);
  }

  // ------------------------------------------------------------------------------------------
  _proximaFase(tele) {
    this.indice++;
    if (this.indice >= this.fases.length) {
      this.concluido = true;
      this.faseAtual = 'concluido';
      this._evento('Missão concluída');
      return;
    }
    const fase = this.fases[this.indice];
    const e = qToEuler(tele.q);
    this.faseAtual = fase.tipo;
    // ponto de referência da fase = ponto de parada previsto (entra em pairar sem frenagem brusca)
    const v = tele.vel_m_s, aF = this.controlador.cfg.posicao.a_frenagem_m_s2;
    const vh = Math.hypot(v[0], v[2]);
    const pos0 = ['pairar', 'esperar', 'pousar'].includes(fase.tipo) && vh > 0.3
      ? [tele.pos_m[0] + v[0] * vh / (2 * aF), tele.pos_m[1], tele.pos_m[2] + v[2] * vh / (2 * aF)]
      : tele.pos_m.slice();
    this.f = {
      fase, t0: this.t, pos0, alt0: tele.altitude_m ?? tele.pos_m[1], psi0: e.psi,
      terminou: false, tEstavel: 0, sub: 'inicio', base: (tele.altitude_m ?? tele.pos_m[1]) - tele.pos_m[1],
    };
    this.metricas.push({
      indice: this.indice, tipo: fase.tipo, t_inicio_s: this.t, tempo_s: 0, distancia_m: 0,
      perda_altitude_max_m: FASES_SEM_PERDA.has(fase.tipo) ? null : 0, alfa_max_rad: 0, v_toque_m_s: null,
      energia_inicio_kWh: tele.bateria?.energia_usada_kWh ?? null, energia_kWh: null,
      _ult: tele.pos_m.slice(),
    });
    this._evento(`Início da fase ${this.indice + 1}/${this.fases.length}: ${fase.tipo}`);
  }

  _fecharMetricas(tele) {
    const m = this.metricas[this.metricas.length - 1];
    if (!m) return;
    m.tempo_s = this.t - m.t_inicio_s;
    if (m.energia_inicio_kWh !== null && tele.bateria) m.energia_kWh = tele.bateria.energia_usada_kWh - m.energia_inicio_kWh;
    delete m._ult;
    this._evento(`Fim da fase ${m.tipo} (${m.tempo_s.toFixed(1)} s)`);
  }

  _medir(dt, tele) {
    const m = this.metricas[this.metricas.length - 1];
    if (!m || !m._ult) return;
    m.tempo_s = this.t - m.t_inicio_s;
    m.distancia_m += Math.hypot(tele.pos_m[0] - m._ult[0], tele.pos_m[2] - m._ult[2]);
    m._ult = tele.pos_m.slice();
    const alt = tele.altitude_m ?? tele.pos_m[1];
    // perda de altitude: em relação à altitude de entrada (não se aplica a fases que descem de propósito)
    if (!FASES_SEM_PERDA.has(m.tipo)) m.perda_altitude_max_m = Math.max(m.perda_altitude_max_m, this.f.alt0 - alt);
    // α máximo: só em voo à frente com asa aberta (em pairar com vento o α não tem sentido)
    if (FASES_FRENTE.has(m.tipo) && (tele.V_ar_m_s ?? 0) > 8 && (tele.abertura_asa ?? 0) > 0.5) {
      if ((tele.V_ar_m_s ?? 0) > CONFIG_PILOTO.V_alfa_metrica_m_s) m.alfa_max_rad = Math.max(m.alfa_max_rad, tele.alfa_rad ?? 0);
    }
  }

  _vigiar(tele) {
    (tele.rotores || []).forEach((r, i) => {
      if (r.falho && !this._falhasAvisadas[i]) {
        this._falhasAvisadas[i] = true;
        this._evento(`Falha do rotor ${i + 1} detectada: realocação (prioridade empuxo vertical, rolagem e arfagem)`);
      }
    });
    if (tele.aero?.estolada && (tele.V_ar_m_s ?? 0) > 10 && !this.f?.avisoEstol) {
      if (this.f) this.f.avisoEstol = true;
      this._evento(`Aviso: asa estolada (α = ${((tele.alfa_rad ?? 0) * 180 / Math.PI).toFixed(1)}°)`);
    }
  }

  _estavel(cond, dt) {
    this.f.tEstavel = cond ? this.f.tEstavel + dt : 0;
    return this.f.tEstavel >= this.cfg.t_estavel_s;
  }

  _rumoAdiante() {
    for (let k = this.indice; k < this.fases.length; k++) {
      const fs = this.fases[k];
      if (fs.rumo_rad !== undefined) return fs.rumo_rad;
      if (fs.tipo === 'transicao_pairar' || fs.tipo === 'pousar') break;
    }
    return null;
  }

  _altitudeAdiante(padrao) {
    for (let k = this.indice; k < this.fases.length; k++) {
      const fs = this.fases[k];
      if (fs.altitude_m !== undefined) return fs.altitude_m;
    }
    return padrao;
  }

  /** Depois da última fase: parado no chão, ou pairando onde estava. */
  _refFinal(tele) {
    const noChao = tele.rodas?.no_chao || tele.rodas?.tocando;
    if (noChao) return { modo: 'solo' };
    if (!this._posFinal) this._posFinal = tele.pos_m.slice();
    return { modo: 'pairar', pos_m: this._posFinal.slice() };
  }

  // ------------------------------------------------------------------------------------------
  _referencia(dt, tele) {
    const F = this.f, fase = F.fase, c = this.cfg, pr = this.projeto;
    const tf = this.t - F.t0;
    const alt = tele.altitude_m ?? tele.pos_m[1];
    const noChao = !!(tele.rodas?.no_chao || tele.rodas?.tocando);
    switch (fase.tipo) {
      case 'desdobrar': {
        this.bracoCmd = 1;
        const ab = tele.rotores?.map((r) => r.abertura_braco);
        const ok = ab && ab.every((x) => x !== undefined) ? ab.every((x) => x >= 0.999) : tf >= pr.rotores.tempo_desdobrar_s + c.folga_desdobrar_s;
        if (ok || tf > pr.rotores.tempo_desdobrar_s * 2 + 2) F.terminou = true;
        return { modo: 'solo' };
      }
      case 'dobrar': {
        this.bracoCmd = 0; this.asaCmd = 0;
        const ab = tele.rotores?.map((r) => r.abertura_braco);
        const okB = ab && ab.every((x) => x !== undefined) ? ab.every((x) => x <= 0.001) : tf >= pr.rotores.tempo_desdobrar_s + c.folga_desdobrar_s;
        const okA = (tele.abertura_asa ?? 0) <= 0.001 || tf >= pr.asa.tempo_abrir_s + c.folga_desdobrar_s;
        if ((okB && okA) || tf > Math.max(pr.rotores.tempo_desdobrar_s, pr.asa.tempo_abrir_s) * 2 + 2) F.terminou = true;
        return { modo: 'solo' };
      }
      case 'decolar':
      case 'subir': {
        const vz = Math.abs(fase.vz_m_s ?? c.vz_decolar_padrao_m_s);
        const alvo = fase.altitude_m;
        // rampa de altitude de referência a vz, com pré-alimentação de velocidade
        if (F.altRef === undefined) F.altRef = alt;
        const sinal = Math.sign(alvo - F.altRef);
        // perfil com frenagem no fim (sem degrau de velocidade ao atingir o alvo)
        const vRamp = Math.min(vz, Math.sqrt(2 * c.a_nivelar_m_s2 * Math.abs(alvo - F.altRef)) + 0.05);
        F.altRef += sinal * vRamp * dt;
        if ((sinal > 0 && F.altRef > alvo) || (sinal < 0 && F.altRef < alvo)) F.altRef = alvo;
        const vff = F.altRef === alvo ? 0 : sinal * vRamp;
        const ok = Math.abs(alt - alvo) < c.tol_altitude_m && Math.abs(tele.vz_m_s ?? tele.vel_m_s[1]) < c.tol_vz_m_s;
        if (this._estavel(ok, dt)) F.terminou = true;
        return {
          modo: 'subida', pos_m: [F.pos0[0], 0, F.pos0[2]], altitude_m: F.altRef, vel_m_s: [0, vff, 0],
          vz_m_s: vz + 0.5, rumo_rad: F.psi0,
        };
      }
      case 'pairar': {
        if (tf >= (fase.duracao_s ?? 0)) F.terminou = true;
        return { modo: 'pairar', pos_m: F.pos0.slice(), rumo_rad: F.psi0 };
      }
      case 'esperar': {
        if (tf >= (fase.duracao_s ?? 0)) F.terminou = true;
        if (noChao && (tele.rotores?.[0]?.T_N ?? 0) < 0.3 * this.mi.massa_kg * 9.81 / 4) return { modo: 'solo' };
        return { modo: 'pairar', pos_m: F.pos0.slice(), rumo_rad: F.psi0 };
      }
      case 'transicao_cruzeiro': {
        this.asaCmd = 1;
        const rumo = fase.rumo_rad ?? this._rumoAdiante() ?? F.psi0;
        const altAlvo = fase.altitude_m ?? alt;
        if (F.sub === 'inicio') {
          if ((tele.abertura_asa ?? 0) >= c.asa_aberta_min) { F.sub = 'acelerando'; F.origem = tele.pos_m.slice(); this._evento('Asa aberta: início da aceleração'); }
          else return { modo: 'pairar', pos_m: F.pos0.slice(), rumo_rad: rumo, altitude_m: altAlvo };
        }
        const deltaMed = (tele.rotores || []).reduce((s, r) => s + (r.delta_rad ?? 0), 0) / 4;
        const V = tele.V_ar_m_s ?? 0;
        const ok = V >= c.V_fim_transicao_frac * fase.V_m_s && deltaMed >= c.delta_fim_transicao_rad;
        if (this._estavel(ok, dt)) F.terminou = true;
        if (tf > c.t_max_transicao_s) { F.terminou = true; this._evento('Transição: tempo máximo atingido'); }
        return { modo: 'transicao', V_m_s: fase.V_m_s, altitude_m: altAlvo, rumo_rad: rumo, linha: { origem_m: F.origem, rumo_rad: rumo } };
      }
      case 'cruzeiro': {
        this.asaCmd = 1;
        const rumo = fase.rumo_rad ?? F.psi0;
        const d = [Math.cos(rumo), 0, -Math.sin(rumo)];
        const s = dot(sub(tele.pos_m, F.pos0), d); // [m] distância ao longo do rumo
        if (s >= (fase.distancia_m ?? 0)) F.terminou = true;
        return {
          modo: 'cruzeiro', V_m_s: fase.V_m_s, altitude_m: fase.altitude_m ?? F.alt0, rumo_rad: rumo,
          linha: { origem_m: F.pos0, rumo_rad: rumo },
        };
      }
      case 'transicao_pairar': {
        const rumo = this.controlador.rumoMem ?? F.psi0;
        if (F.sub === 'inicio') { F.sub = 'desacelerando'; F.altAlvo = fase.altitude_m ?? alt; }
        const Vs = this.controlador.Vestol(tele.rho ?? 1.225, this.mi.massa_kg);
        const Vsolo = tele.V_solo_m_s ?? Math.hypot(tele.vel_m_s[0], tele.vel_m_s[2]);
        const Var = tele.V_ar_m_s ?? 0;
        const dMed = (tele.rotores || []).reduce((a, r) => a + (r.delta_rad ?? 0), 0) / Math.max(1, (tele.rotores || []).length);
        // abaixo de ~0,7·V_estol, com os rotores já quase verticais, a lei de pairar (posição/velocidade de SOLO)
        // termina a frenagem: com vento forte não dá para zerar a velocidade do AR, só a de solo
        if (F.sub === 'desacelerando' && Var < c.V_troca_pairar_frac * Vs && dMed < c.delta_troca_pairar_rad) {
          F.sub = 'frenando'; F.psiTroca = tele.euler?.psi ?? rumo;
          this._evento(`Transição: lei de pairar assume (V_ar = ${Var.toFixed(1)} m/s)`);
        }
        if (F.sub === 'frenando') {
          if (Vsolo < c.V_fim_desacel_m_s) {
            F.terminou = true;
            if (c.fechar_asa_apos_transicao) this.asaCmd = 0;
          }
          return { modo: 'pairar', altitude_m: F.altAlvo, rumo_rad: F.psiTroca };
        }
        return { modo: 'transicao', V_m_s: 0, altitude_m: F.altAlvo, rumo_rad: rumo, linha: { origem_m: F.pos0, rumo_rad: rumo } };
      }
      case 'pousar': {
        const vz = Math.abs(fase.vz_m_s ?? c.vz_pousar_padrao_m_s);
        // asa aberta: recolhe e espera (pairando) antes de descer
        if (c.fechar_asa_apos_transicao && !F.tocou) this.asaCmd = 0;
        if (!F.tocou && (tele.abertura_asa ?? 0) > 0.05 && !noChao) {
          return { modo: 'pairar', pos_m: F.pos0.slice(), rumo_rad: F.psi0 };
        }
        if (!F.tocou && noChao) {
          F.tocou = true; F.tToque = this.t;
          const vt = tele.rodas?.v_impacto_m_s ?? -(tele.vz_m_s ?? tele.vel_m_s[1]);
          this.metricas[this.metricas.length - 1].v_toque_m_s = vt;
          this._evento(`Toque no solo: v = ${vt.toFixed(2)} m/s`);
        }
        if (F.tocou && this.t - F.tToque > this.controlador.cfg.pouso.tempo_corte_s + c.t_pos_toque_s) {
          F.terminou = true;
          return { modo: 'solo' };
        }
        return { modo: 'pouso', pos_m: [F.pos0[0], 0, F.pos0[2]], vz_m_s: vz, rumo_rad: F.psi0 };
      }
      case 'estrada': {
        this.bracoCmd = 0; this.asaCmd = 0;
        const rumo = fase.rumo_rad ?? F.psi0;
        const d = [Math.cos(rumo), 0, -Math.sin(rumo)];
        const s = dot(sub(tele.pos_m, F.pos0), d);
        const rest = (fase.distancia_m ?? 0) - s;
        // perfil de velocidade com frenagem planejada no fim do trecho
        const V = Math.min(fase.V_m_s ?? 0, Math.sqrt(2 * c.frenagem_estrada_m_s2 * Math.max(0, rest)));
        const vel = dot(tele.vel_m_s, d);
        if (rest <= 0.5 && Math.abs(vel) < 0.3) F.terminou = true;
        return { modo: 'estrada', V_m_s: V, rumo_rad: rumo, linha: { origem_m: F.pos0, rumo_rad: rumo }, frear: rest <= 0 };
      }
      default:
        this._evento(`Fase desconhecida '${fase.tipo}' ignorada`);
        F.terminou = true;
        return { modo: noChao ? 'solo' : 'pairar', pos_m: F.pos0.slice() };
    }
  }
}
