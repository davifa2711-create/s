// Piloto automático (agente 7): executa a lista de fases do CONTRATO §4.7 gerando referências para o
// ControladorVoo, com critérios de conclusão, eventos e métricas por fase.
//
// Convenções: altitude_m das fases na escala de tele.altitude_m (CG). rumo_rad na convenção de ψ
// (0 = +X do mundo, > 0 para a esquerda). Distâncias em m, velocidades em m/s, tempos em s.

import { sub, dot, qToEuler, clamp } from '../util/vetor.js';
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
  V_troca_pairar_frac: 0.7,
  V_fechar_asa_frac: 0.45,       // [-] V_ar/V_estol abaixo da qual a asa recolhe na frenagem final
  t_fechar_asa_frenando_s: 20,  // [s] sem rotor fraco, recolhe a asa se a frenagem final passar disto
  t_max_frenando_s: 20,          // [s] frenagem final (lei de pairar) mais longa que isto: segue (pouso no lugar)
      // [-] V_ar/V_estol abaixo da qual a lei de pairar termina a frenagem
  delta_troca_pairar_rad: 0.45,  // [rad] inclinação média máxima dos rotores para a troca
  V_alfa_metrica_m_s: 15,        // [m/s] α só entra na métrica acima desta V_ar (abaixo o ângulo não tem sentido)
  asa_aberta_min: 0.98,          // [-] abertura mínima da asa para começar a acelerar
  a_nivelar_m_s2: 0.8,           // [m/s²] desaceleração da rampa de altitude ao chegar ao alvo (decolar/subir)
  fechar_asa_apos_transicao: true,  // recolhe a asa ao terminar transicao_pairar (asa aberta em descida vertical
                                 // recebe o ar por baixo: momento de arfagem grande e superfícies sem efeito)
  V_solo_rumo_m_s: 5,            // [m/s] velocidade no solo mínima para usar a trajetória como rumo padrão
  t_pos_toque_s: 1.0,            // [s] após o corte do empuxo para concluir o pouso
  // pouso de emergência corrido (falha de rotor em voo à frente)
  emerg_V_min_frac: 0.9,         // [-] V_ar/V_estol mínima para optar pelo pouso corrido
  emerg_V_frac: 1.3,             // [-] V_ar/V_estol na descida
  emerg_V_toque_frac: 1.15,      // [-] V_ar/V_estol no arredondamento/toque
  emerg_vz_m_s: 2.5,             // [m/s] razão de descida
  emerg_h_arred_m: 8,            // [m] altura das rodas para iniciar o arredondamento
  emerg_K_arred_1_s: 0.3,        // [1/s] vz = −K·h no arredondamento
  emerg_vz_toque_m_s: 0.4,       // [m/s] razão de descida no toque
  emerg_freio_max: 0.1,          // [-] freio máximo na rolagem em alta velocidade (frear forte com vento cruzado e
                                 // corpo direcionalmente instável faz o veículo rodar: cavalo-de-pau)
  emerg_V_freio_total_m_s: 15,   // [m/s] abaixo desta velocidade de solo o freio é liberado por completo
  // estimativa da potência de pairar: valor inicial pela geometria (fração dos discos sobre a carroceria →
  // esteira empurrando o corpo para baixo) e correção por medida em voo (pairar parado, longe do chão)
  k_esteira_corpo: 0.38,         // [-] força da esteira no corpo / (fração de disco sobre o corpo · empuxo)
                                 // (calibrado no projeto original: ~10 % do peso com 28 % de sobreposição)
  tau_medida_pairar_s: 5,        // [s] constante da média móvel da razão P_medida/P_modelo
  t_min_medida_pairar_s: 3,      // [s] tempo mínimo medido para confiar na correção
  h_min_medida_pairar_m: 3,      // [m] altura mínima das rodas (sem efeito solo) para medir
  margem_potencia_pairar: 0.97,  // [-] pairar só é tentado se P_estimada < margem·P_disponível da bateria
  margem_energia_pairar: 0.9,    // [-] idem para a energia restante (descida pairando + frenagem)
  vz_pousar_energia_m_s: 2.5,    // [m/s] razão de descida média suposta na estimativa de energia
  t_pairar_extra_s: 25,          // [s] frenagem final + espera + arredondamento (pairando) na estimativa
  emerg_t_limitada_s: 1.0,       // [s] tempo no teto de potência da bateria (volta a pairar) para abortar
  emerg_perda_limitada_m: 3.0,   // [m] perda de altitude mínima para abortar
  frenagem_estrada_m_s2: 2.5,    // [m/s²] desaceleração planejada no fim do trecho de estrada
  vz_decolar_padrao_m_s: 2.0,
  // descida com a asa antes da volta a pairar (descer centenas de metros pairando gasta energia demais)
  h_transicao_pairar_agl_m: 30,  // [m] altura (rodas) padrão da transição de volta quando a fase não dá altitude_m
  desc_asa_min_m: 40,            // [m] só desce com a asa se estiver mais alto que o alvo por mais que isto
  vz_desc_asa_m_s: 3.0,          // [m/s] razão de descida planejada no cruzeiro descendente (~3° a 55 m/s)
  folga_desc_asa_m: 500,         // [m] a descida termina esta distância antes do fim do cruzeiro
  // aborto de decolagem/subida sem potência e reserva de bateria
  t_max_solo_decolar_s: 10,      // [s] decolar: ainda no chão depois disto → aborta (corta os rotores)
  h_saiu_chao_m: 1.0,            // [m] altura das rodas que conta como "saiu do chão"
  soc_margem_pouso: 0.01,        // [-] no ar com SoC < soc_minimo + margem: pousa já (não descarrega à toa)
  vz_pousar_padrao_m_s: 1.5,
};

const FASES_SEM_PERDA = new Set(['pousar', 'desdobrar', 'dobrar', 'estrada', 'pouso_emergencia']);
const FASES_FRENTE = new Set(['transicao_cruzeiro', 'cruzeiro', 'transicao_pairar', 'pouso_emergencia']);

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
    this._parciaisAvisadas = [1, 1, 1, 1]; // [-] última fração de potência avisada por rotor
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

  /**
   * Plano após falha de rotor. Com 1 rotor parado, o equilíbrio de rolagem e arfagem obriga o rotor oposto a ~0:
   * sobram só ~2·T_max de sustentação dos rotores (< peso) → pairar NÃO é viável.
   *  • em voo à frente com a asa sustentando: pouso de emergência corrido (asa + rotores restantes, ~1,3·V_estol,
   *    descida controlada, arredondamento e frenagem nas rodas);
   *  • em pairar/subida: desce no máximo empuxo disponível (pouso) — a queda é inevitável.
   */
  _planoFalha(tele) {
    const c = this.cfg;
    if (this.f.fase.tipo === 'pouso_emergencia' || this.f.fase.tipo === 'estrada') return;
    const Vs = this.controlador.Vestol(tele.rho ?? 1.225, this.mi.massa_kg);
    const asa = (tele.abertura_asa ?? 0) > 0.9;
    const frente = FASES_FRENTE.has(this.f.fase.tipo) && asa && (tele.V_ar_m_s ?? 0) > c.emerg_V_min_frac * Vs;
    const nova = frente ? { tipo: 'pouso_emergencia' } : (this.f.fase.tipo === 'pousar' ? null : { tipo: 'pousar', vz_m_s: 1.0 });
    if (!nova) return;
    this.fases = this.fases.slice(0, this.indice + 1).concat([nova]);
    this._evento(frente ? 'Plano de falha: pouso de emergência corrido com a asa (pairar inviável com 3 rotores)'
      : 'Plano de falha: descida imediata (sustentação dos rotores restantes < peso)');
    this._fecharMetricas(tele);
    this._proximaFase(tele);
  }

  /**
   * Plano após falha PARCIAL (um motor redundante parado; o rotor segue girando com teto menor): pouso de
   * precaução imediato. Pairar/subida/decolagem: pousar na vertical no lugar. Voo à frente: volta a pairar a
   * partir de onde está (descida com a asa até ~30 m, transicao_pairar) e pouso vertical.
   */
  _planoPrecaucao(tele) {
    const tipo = this.f.fase.tipo;
    const noChao = !!(tele.rodas?.no_chao || tele.rodas?.tocando);
    if (['pousar', 'pouso_emergencia', 'estrada'].includes(tipo)) return;
    if (tipo === 'transicao_pairar') {
      this.fases = this.fases.slice(0, this.indice + 1).concat([{ tipo: 'pousar' }]);
      this._evento('Pouso de precaução: conclui a volta a pairar e pousa na vertical');
      return;
    }
    if (noChao && !['decolar', 'subir'].includes(tipo)) {
      this._abortar(tele, 'Falha de motor no solo: missão encerrada (rotores cortados)');
      return;
    }
    const frente = (tipo === 'cruzeiro' || tipo === 'transicao_cruzeiro') && (tele.abertura_asa ?? 0) > 0.9;
    this.fases = this.fases.slice(0, this.indice).concat(frente ? [{ tipo: 'transicao_pairar' }, { tipo: 'pousar' }] : [{ tipo: 'pousar' }]);
    this.indice--; // a fase atual é substituída
    this._evento(frente ? 'Pouso de precaução: volta a pairar (descida com a asa) e pouso vertical'
      : 'Pouso de precaução: pouso vertical no lugar');
    this._fecharMetricas(tele);
    this._proximaFase(tele);
  }

  /** Fração da área dos discos sobre a planta da carroceria (retângulo comprimento × largura) [-]. */
  _fracaoDiscoSobreCorpo() {
    if (this._fracDisco !== undefined) return this._fracDisco;
    const pr = this.projeto.rotores, G = this.projeto.geometria || {};
    const R = pr.diametro_m / 2, hz = (G.largura_m ?? 0) / 2, hx = (G.comprimento_m ?? 0) / 2;
    // segmento circular além de uma reta a distância d do centro (d < 0: mais da metade) [fração do disco]
    const seg = (d) => {
      const u = clamp(d / R, -1, 1);
      return (Math.acos(u) - u * Math.sqrt(1 - u * u)) / Math.PI;
    };
    let soma = 0;
    for (const p of pr.posicoes_m) {
      // sobreposição ≈ produto das frações dentro de |z| ≤ hz e de |x| ≤ hx (aprox. separável)
      const fz = clamp(seg(Math.abs(p[2]) - hz) - seg(Math.abs(p[2]) + hz), 0, 1);
      const fx = clamp(seg(Math.abs(p[0]) - hx) - seg(Math.abs(p[0]) + hx), 0, 1);
      soma += fz * fx;
    }
    this._fracDisco = soma / pr.posicoes_m.length;
    return this._fracDisco;
  }

  /** Potência elétrica de pairar pelo modelo [W] (teoria do momento; empuxo = peso/(1 − k·fração)). */
  _potenciaPairarModelo(tele) {
    const pr = this.projeto.rotores, c = this.cfg;
    const rho = tele.rho ?? this.projeto.constantes.rho0;
    const A = Math.PI * (pr.diametro_m / 2) ** 2; // [m²]
    const fator = 1 / Math.max(0.5, 1 - c.k_esteira_corpo * this._fracaoDiscoSobreCorpo());
    const m = tele.massa_kg ?? this.mi.massa_kg;
    const T = fator * m * this.projeto.constantes.g / pr.numero; // [N] por rotor
    const Peixo = Math.pow(T, 1.5) / Math.sqrt(2 * rho * A) / pr.figura_merito; // [W]
    return pr.numero * Peixo / pr.eta_motor_inversor_pico; // [W] elétrica dos rotores
  }

  /** Atualiza a correção medida: razão P_rotores_medida / P_modelo em pairar parado (média móvel). */
  _medirPairar(dt, tele) {
    const c = this.cfg;
    const Pmed = tele.P_rotores_eletrica_W;
    if (!(Pmed > 0) || !(dt > 0)) return;
    const Vsolo = tele.V_solo_m_s ?? Math.hypot(tele.vel_m_s[0], tele.vel_m_s[2]);
    const vz = tele.vz_m_s ?? tele.vel_m_s[1];
    const parado = Vsolo < 0.5 && Math.abs(vz) < 0.3 && (tele.V_ar_m_s ?? 0) < 4
      && (tele.h_rodas_m ?? 0) > c.h_min_medida_pairar_m && !(tele.rodas?.no_chao || tele.rodas?.tocando)
      && !(tele.rotores || []).some((r) => r.falho || r.saturado) && !tele.bateria?.limitada
      && (tele.rotores || []).every((r) => Math.abs(r.delta_rad ?? 0) < 0.2);
    if (!parado) return;
    const r = Pmed / this._potenciaPairarModelo(tele);
    if (this._razaoPairar === undefined) { this._razaoPairar = r; this._tMedPairar = 0; }
    this._razaoPairar += (r - this._razaoPairar) * Math.min(1, dt / c.tau_medida_pairar_s);
    this._tMedPairar += dt;
  }

  /** Potência elétrica estimada para pairar [W]: modelo (geometria) corrigido pela medida em voo + auxiliares. */
  _potenciaPairarEstimada(tele) {
    const c = this.cfg;
    const corr = this._tMedPairar >= c.t_min_medida_pairar_s ? this._razaoPairar : 1;
    return this._potenciaPairarModelo(tele) * corr + (this.projeto.bateria.P_auxiliares_W ?? 0);
  }

  _medir(dt, tele) {
    const m = this.metricas[this.metricas.length - 1];
    if (!m || !m._ult) return;
    m.tempo_s = this.t - m.t_inicio_s;
    m.distancia_m += Math.hypot(tele.pos_m[0] - m._ult[0], tele.pos_m[2] - m._ult[2]);
    m._ult = tele.pos_m.slice();
    const alt = tele.altitude_m ?? tele.pos_m[1];
    // perda de altitude: em relação à altitude de entrada (não se aplica a fases que descem de propósito)
    // (fase com altitude_m abaixo da de entrada: a perda conta abaixo da altitude pedida)
    const altRefPerda = this.f.fase.altitude_m !== undefined ? Math.min(this.f.alt0, this.f.fase.altitude_m) : this.f.alt0;
    if (!FASES_SEM_PERDA.has(m.tipo)) m.perda_altitude_max_m = Math.max(m.perda_altitude_max_m, altRefPerda - alt);
    // α máximo: só em voo à frente com asa aberta (em pairar com vento o α não tem sentido)
    if (FASES_FRENTE.has(m.tipo) && (tele.V_ar_m_s ?? 0) > 8 && (tele.abertura_asa ?? 0) > 0.5) {
      if ((tele.V_ar_m_s ?? 0) > this.cfg.V_alfa_metrica_m_s) m.alfa_max_rad = Math.max(m.alfa_max_rad, tele.alfa_rad ?? 0);
    }
  }

  _vigiar(tele) {
    let novaFalha = false, novaParcial = false;
    (tele.rotores || []).forEach((r, i) => {
      if (r.falho && !this._falhasAvisadas[i]) {
        this._falhasAvisadas[i] = true;
        this._evento(`Falha do rotor ${i + 1} detectada: realocação (prioridade empuxo vertical, rolagem e arfagem)`);
        novaFalha = true;
      }
      // falha parcial (um dos motores redundantes): o rotor segue girando com teto menor; o controlador já
      // reduz o T_max desse rotor e a missão continua (pairar/pousar na vertical, sem pouso de emergência)
      const fp = r.fracao_potencia ?? 1;
      if (!r.falho && fp < 1 && (this._parciaisAvisadas[i] ?? 1) > fp) {
        this._parciaisAvisadas[i] = fp;
        this._evento(`Falha parcial do rotor ${i + 1}: potência ${(100 * fp).toFixed(0)} % (motor redundante parado)`);
        novaParcial = true;
      }
    });
    if (novaFalha && this.f && !this.concluido) this._planoFalha(tele);
    else if (novaParcial && this.f && !this.concluido) this._planoPrecaucao(tele);
    // reserva: no ar com SoC no mínimo → pousa já (forward: volta a pairar e pousa; a verificação de energia
    // da transição decide pelo pouso corrido se não der)
    const b = this.projeto.bateria, soc = tele.bateria?.soc;
    const noAr = !(tele.rodas?.no_chao || tele.rodas?.tocando);
    if (this.f && !this.concluido && noAr && !this._socPouso && soc !== undefined && soc < b.soc_minimo + this.cfg.soc_margem_pouso
      && !['pousar', 'pouso_emergencia', 'transicao_pairar'].includes(this.f.fase.tipo)) {
      this._socPouso = true;
      const frente = FASES_FRENTE.has(this.f.fase.tipo) && (tele.abertura_asa ?? 0) > 0.9;
      this.fases = this.fases.slice(0, this.indice + 1).concat(frente
        ? [{ tipo: 'transicao_pairar', altitude_m: tele.altitude_m ?? tele.pos_m[1] }, { tipo: 'pousar' }] : [{ tipo: 'pousar' }]);
      this._evento(`SoC no mínimo (${(100 * soc).toFixed(1)} %): pouso imediato`);
      this._fecharMetricas(tele);
      this._proximaFase(tele);
    }
    // potência insuficiente para pairar (teto da bateria) durante a volta a pairar com a asa aberta:
    // não dá para frear até parar → pouso corrido sustentado pela asa
    if (this.f && !this.concluido && this.f.fase.tipo === 'transicao_pairar' && (tele.abertura_asa ?? 0) > 0.9) {
      const lim = !!tele.bateria?.limitada;
      this.f.tLim = lim ? (this.f.tLim ?? 0) + (tele.t_s - (this._tAnt ?? tele.t_s)) : 0;
      const altRef = this.f.fase.altitude_m !== undefined ? Math.min(this.f.alt0, this.f.fase.altitude_m) : this.f.alt0;
      const perda = altRef - (tele.altitude_m ?? tele.pos_m[1]);
      if (this.f.tLim > this.cfg.emerg_t_limitada_s && perda > this.cfg.emerg_perda_limitada_m) {
        this.fases = this.fases.slice(0, this.indice + 1).concat([{ tipo: 'pouso_emergencia' }]);
        this._evento(`Potência insuficiente para pairar (${((tele.P_total_eletrica_W ?? 0) / 1000).toFixed(0)} kW = teto da bateria): pouso corrido com a asa`);
        this._fecharMetricas(tele);
        this._proximaFase(tele);
      }
    }
    this._medirPairar(tele.t_s - (this._tAnt ?? tele.t_s), tele);
    this._tAnt = tele.t_s;
    if (tele.aero?.estolada && (tele.V_ar_m_s ?? 0) > this.cfg.V_alfa_metrica_m_s && !this.f?.avisoEstol) {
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

  /** Altitude alvo da volta a pairar: a da fase; senão a altura padrão de transição (se bem abaixo) ou a atual. */
  _altTransicaoPairar(fase, solo, altAtual) {
    if (fase.altitude_m !== undefined) return fase.altitude_m;
    const altPadrao = solo + this.cfg.h_transicao_pairar_agl_m;
    return altAtual - altPadrao > this.cfg.desc_asa_min_m ? altPadrao : altAtual;
  }

  /** Encerra a missão: rotores cortados no chão (fase 'abortado'). */
  _abortar(tele, texto) {
    this._evento(texto);
    this._fecharMetricas(tele);
    this.concluido = true; this.faseAtual = 'abortado';
    return { modo: 'solo' };
  }

  /** Depois da última fase: parado no chão (rotores cortados), ou pairando onde estava até o SoC mínimo. */
  _refFinal(tele) {
    const noChao = tele.rodas?.no_chao || tele.rodas?.tocando;
    if (noChao) return { modo: 'solo' };
    const b = this.projeto.bateria;
    if (this._pousoFinal || (tele.bateria?.soc !== undefined && tele.bateria.soc < b.soc_minimo + this.cfg.soc_margem_pouso)) {
      if (!this._pousoFinal) { this._pousoFinal = tele.pos_m.slice(); this._evento('SoC mínimo após a missão: pouso'); }
      return { modo: 'pouso', pos_m: [this._pousoFinal[0], 0, this._pousoFinal[2]], vz_m_s: this.cfg.vz_pousar_padrao_m_s };
    }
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
        // decolagem vertical só se a bateria sustenta o pairar; senão aborta a missão (fica no chão)
        if (fase.tipo === 'decolar' && noChao && !F.checouPot) {
          F.checouPot = true;
          const Pnec = this._potenciaPairarEstimada(tele);
          const Pdisp = tele.bateria?.P_disponivel_max_W ?? Infinity;
          if (Pnec > c.margem_potencia_pairar * Pdisp) {
            return this._abortar(tele, `Decolagem vertical inviável: pairar precisa ~${(Pnec / 1000).toFixed(0)} kW, bateria dá ${(Pdisp / 1000).toFixed(0)} kW — missão abortada no solo`);
          }
        }
        // sem potência para subir: voltou ao chão depois de sair, ou não sai do chão → corta e encerra
        if (!noChao && (tele.h_rodas_m ?? Infinity) > c.h_saiu_chao_m) F.saiu = true;
        if (noChao && F.saiu) {
          return this._abortar(tele, `${fase.tipo === 'decolar' ? 'Decolagem' : 'Subida'} abortada: o veículo voltou ao chão (potência insuficiente) — rotores cortados`);
        }
        if (noChao && tf > c.t_max_solo_decolar_s) {
          return this._abortar(tele, `${fase.tipo === 'decolar' ? 'Decolagem' : 'Subida'} abortada: não saiu do chão em ${c.t_max_solo_decolar_s} s — rotores cortados`);
        }
        const vz = Math.abs(fase.vz_m_s ?? c.vz_decolar_padrao_m_s);
        const alvo = fase.altitude_m;
        this._altAlvo = alvo; // [m] as fases de espera seguintes mantêm esta altitude (não a de chegada)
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
        return { modo: 'pairar', pos_m: F.pos0.slice(), altitude_m: fase.altitude_m ?? this._altAlvo, rumo_rad: F.psi0 };
      }
      case 'esperar': {
        if (tf >= (fase.duracao_s ?? 0)) F.terminou = true;
        if (noChao && (tele.rotores?.[0]?.T_N ?? 0) < 0.3 * this.mi.massa_kg * 9.81 / 4) return { modo: 'solo' };
        return { modo: 'pairar', pos_m: F.pos0.slice(), altitude_m: fase.altitude_m ?? this._altAlvo, rumo_rad: F.psi0 };
      }
      case 'transicao_cruzeiro': {
        this.asaCmd = 1;
        const rumo = fase.rumo_rad ?? this._rumoAdiante() ?? F.psi0;
        this.rumoTrajeto = rumo; // [rad] rumo da linha de voo (padrão para o cruzeiro seguinte)
        const altAlvo = fase.altitude_m ?? (F.altTC ??= alt); // [m] fixada na entrada da fase
        this._altAlvo = altAlvo;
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
        // rumo padrão (sem rumo_rad): o da linha de voo da fase anterior; senão a direção da velocidade em
        // relação ao solo; só em último caso a proa (com vento lateral a proa está caranguejada e a linha
        // sairia desviada do trajeto)
        if (F.rumoCruz === undefined) {
          const v = tele.vel_m_s, vh = Math.hypot(v[0], v[2]);
          F.rumoCruz = fase.rumo_rad ?? this.rumoTrajeto ?? (vh > c.V_solo_rumo_m_s ? Math.atan2(-v[2], v[0]) : F.psi0);
        }
        const rumo = F.rumoCruz;
        this.rumoTrajeto = rumo;
        const d = [Math.cos(rumo), 0, -Math.sin(rumo)];
        const s = dot(sub(tele.pos_m, F.pos0), d); // [m] distância ao longo do rumo
        if (s >= (fase.distancia_m ?? 0)) F.terminou = true;
        // cruzeiro descendente no fim do trecho quando a fase seguinte é a volta a pairar e se está muito
        // acima da altura de transição: a asa desce (rotores em baixa potência) em vez de descer pairando
        const altC = fase.altitude_m ?? F.alt0;
        let altRef = altC, vzff = 0;
        const prox = this.fases[this.indice + 1];
        if (prox?.tipo === 'transicao_pairar' && fase.descer_no_fim !== false) {
          if (F.solo === undefined) F.solo = alt - (tele.h_rodas_m ?? alt); // [m] altitude (escala de tele.altitude_m) com as rodas no chão
          const altF = this._altTransicaoPairar(prox, F.solo, altC);
          const dh = altC - altF;
          if (dh > 0) {
            const dDesc = dh * fase.V_m_s / c.vz_desc_asa_m_s; // [m]
            const rest = (fase.distancia_m ?? 0) - c.folga_desc_asa_m - s;
            if (rest < dDesc) {
              if (!F.avisouDesc) { F.avisouDesc = true; this._evento(`Cruzeiro descendente: ${altC.toFixed(0)} → ${altF.toFixed(0)} m antes da volta a pairar`); }
              altRef = altF + dh * clamp(rest / dDesc, 0, 1);
              vzff = rest > 0 ? -dh / dDesc * fase.V_m_s : 0;
            }
          }
        }
        return {
          modo: 'cruzeiro', V_m_s: fase.V_m_s, altitude_m: altRef, vz_ff_m_s: vzff, rumo_rad: rumo,
          linha: { origem_m: F.pos0, rumo_rad: rumo },
        };
      }
      case 'transicao_pairar': {
        const rumo = this.controlador.rumoMem ?? F.psi0;
        const Vs = this.controlador.Vestol(tele.rho ?? 1.225, this.mi.massa_kg);
        if (F.sub === 'inicio') {
          F.solo = alt - (tele.h_rodas_m ?? alt);
          F.altAlvo = this._altTransicaoPairar(fase, F.solo, alt);
          F.sub = 'desacelerando';
          // muito acima do alvo e com a asa sustentando: desce primeiro com a asa (cruzeiro descendente)
          if (alt - F.altAlvo > c.desc_asa_min_m && (tele.abertura_asa ?? 0) > 0.9 && (tele.V_ar_m_s ?? 0) > 1.1 * Vs) {
            F.sub = 'descendo_asa'; F.altDesc = alt; F.Vdesc = Math.max(tele.V_ar_m_s, 1.3 * Vs);
            this._evento(`Descida com a asa até ${F.altAlvo.toFixed(0)} m antes de frear`);
          }
        }
        this._altAlvo = F.altAlvo;
        if (F.sub === 'descendo_asa') {
          F.altDesc = Math.max(F.altAlvo, F.altDesc - c.vz_desc_asa_m_s * dt);
          if (alt - F.altAlvo < 3) F.sub = 'desacelerando';
          else {
            const rumoD = F.rumoD ?? (F.rumoD = this.rumoTrajeto ?? rumo);
            return { modo: 'cruzeiro', V_m_s: F.Vdesc, altitude_m: F.altDesc, vz_ff_m_s: F.altDesc > F.altAlvo ? -c.vz_desc_asa_m_s : 0,
              rumo_rad: rumoD, linha: { origem_m: F.pos0, rumo_rad: rumoD } };
          }
        }
        // antes de frear: a bateria consegue sustentar o pairar? (teoria do momento, calibrada na planta real)
        if (F.sub === 'desacelerando' && (tele.abertura_asa ?? 0) > 0.9 && !F.checouPot) {
          F.checouPot = true;
          const Pnec = this._potenciaPairarEstimada(tele);
          const Pdisp = tele.bateria?.P_disponivel_max_W ?? Infinity;
          // energia para frear, descer pairando (a ~vz_pousar) e pousar [J] vs energia utilizável restante
          const b = this.projeto.bateria, soc = tele.bateria?.soc;
          const hDesc = Math.max(0, F.altAlvo - F.solo);
          const Enec = Pnec * (hDesc / c.vz_pousar_energia_m_s + c.t_pairar_extra_s);
          const Edisp = soc !== undefined ? (soc - b.soc_minimo) * b.capacidade_instalada_kWh * 3.6e6 : Infinity;
          const semPot = Pnec > c.margem_potencia_pairar * Pdisp, semEnergia = Enec > c.margem_energia_pairar * Edisp;
          if (semPot || semEnergia) {
            this.fases = this.fases.slice(0, this.indice + 1).concat([{ tipo: 'pouso_emergencia' }]);
            this._evento(semPot
              ? `Pairar inviável: precisa ~${(Pnec / 1000).toFixed(0)} kW, bateria dá ${(Pdisp / 1000).toFixed(0)} kW → pouso corrido com a asa`
              : `Energia insuficiente para pousar pairando: precisa ~${(Enec / 3.6e6).toFixed(1)} kWh, restam ${(Edisp / 3.6e6).toFixed(1)} kWh → pouso corrido com a asa`);
            F.terminou = true;
          }
        }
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
          // em baixa velocidade a asa quase não sustenta e, com vento, o arrasto dela impede segurar a posição
          // (com um rotor fraco os outros ficam no teto): recolhe já
          // (só com rotor enfraquecido ou se a frenagem não converge: com a bateria no limite a asa ainda ajuda)
          F.tIniFren ??= this.t;
          const fraco = (tele.rotores || []).some((r) => r.falho || (r.fracao_potencia ?? 1) < 1);
          if (c.fechar_asa_apos_transicao && Var < c.V_fechar_asa_frac * Vs && (fraco || this.t - F.tIniFren > c.t_fechar_asa_frenando_s)) this.asaCmd = 0;
          if (Vsolo < c.V_fim_desacel_m_s || (this.asaCmd === 0 && (tele.abertura_asa ?? 0) < 0.05 && this.t - (F.tFrenando ??= this.t) > c.t_max_frenando_s)) {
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
        // termina depois do corte gradual do empuxo (que só começa com as 4 rodas apoiadas) + espera
        const cPo = this.controlador.cfg.pouso;
        if (F.tocou && this.controlador.corteConcluido && F.tCorte === undefined) F.tCorte = this.t;
        if (F.tocou && ((F.tCorte !== undefined && this.t - F.tCorte > c.t_pos_toque_s)
          || this.t - F.tToque > cPo.t_max_espera_apoio_s + cPo.tempo_corte_s + c.t_pos_toque_s + 1)) {
          F.terminou = true;
          return { modo: 'solo' };
        }
        return { modo: 'pouso', pos_m: [F.pos0[0], 0, F.pos0[2]], vz_m_s: vz, rumo_rad: F.psi0 };
      }
      case 'pouso_emergencia': {
        // descida a ~1,3·V_estol sustentada pela asa, arredondamento perto do chão e frenagem nas rodas
        const Vs = this.controlador.Vestol(tele.rho ?? 1.225, this.mi.massa_kg);
        const h = tele.h_rodas_m ?? Math.max(0, (tele.h_agl_m ?? alt) - 1);
        const altChao = alt - h; // [m] altitude das rodas tocando
        const rumo = F.rumoE ?? (F.rumoE = this.controlador.rumoMem ?? F.psi0);
        if (F.sub === 'inicio') { F.sub = 'descida'; F.altRef = alt; }
        if (noChao && F.sub !== 'rodando') {
          F.sub = 'rodando'; F.tToque = this.t;
          // rolagem segue a trajetória de solo do toque (não o rumo do cruzeiro: virar a 35 m/s capota)
          F.rumoRolagem = Math.atan2(-tele.vel_m_s[2], tele.vel_m_s[0]); F.posToque = tele.pos_m.slice();
          const vt = tele.rodas?.v_impacto_m_s ?? -(tele.vz_m_s ?? tele.vel_m_s[1]);
          this.metricas[this.metricas.length - 1].v_toque_m_s = vt;
          this._evento(`Toque (pouso corrido): v vertical = ${vt.toFixed(2)} m/s, V solo = ${(tele.V_solo_m_s ?? 0).toFixed(1)} m/s`);
        }
        if (F.sub === 'rodando') {
          this.asaCmd = 0;
          if ((tele.V_solo_m_s ?? 0) < 0.3) F.terminou = true;
          return { modo: 'estrada', V_m_s: 0, rumo_rad: F.rumoRolagem, linha: { origem_m: F.posToque, rumo_rad: F.rumoRolagem }, frear: true,
            freio_max: (tele.V_solo_m_s ?? 0) > c.emerg_V_freio_total_m_s ? c.emerg_freio_max : 1 };
        }
        let vzff;
        if (h > c.emerg_h_arred_m) {
          vzff = -c.emerg_vz_m_s;
          F.altRef = Math.max(F.altRef - c.emerg_vz_m_s * dt, altChao + c.emerg_h_arred_m);
        } else {
          F.sub = 'arredondamento';
          vzff = -Math.max(c.emerg_vz_toque_m_s, Math.min(c.emerg_vz_m_s, c.emerg_K_arred_1_s * h));
          F.altRef = Math.min(F.altRef, alt) + vzff * dt;
        }
        const Valvo = (F.sub === 'arredondamento' ? c.emerg_V_toque_frac : c.emerg_V_frac) * Vs;
        return { modo: 'transicao', V_m_s: Valvo, altitude_m: F.altRef, vz_ff_m_s: vzff, rumo_rad: rumo,
          alinhar_solo: F.sub === 'arredondamento',
          linha: { origem_m: F.pos0, rumo_rad: rumo } };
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
