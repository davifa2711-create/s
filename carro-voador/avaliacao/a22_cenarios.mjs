// Agente 22 — cenários de estresse da simulação integrada com comandos fixos (sem controle).
// Uso: node avaliacao/a22_cenarios.mjs [filtro]
import { Simulacao, COMANDO_NEUTRO } from '../src/sim/veiculo.js';
import { Terreno } from '../src/fisica/terreno.js';
import { qFromEuler } from '../src/util/vetor.js';
import { carregarProjeto, rodarComChecagem, resumo } from './a22_util.mjs';

const projeto = carregarProjeto();
const W = projeto.massa.mtow_kg * projeto.constantes.g;
const filtro = process.argv[2] || '';

function cmdVoo({ T = W / 4, delta = 0, asa = 0, flap = 0, modo = 'voo', ...resto } = {}) {
  const c = COMANDO_NEUTRO();
  c.abertura_braco_cmd = 1; c.abertura_asa_cmd = asa; c.flap_rad = flap; c.modo_rodas = modo;
  c.rotores.forEach((r) => { r.T_cmd_N = T; r.delta_cmd_rad = delta; });
  return Object.assign(c, resto);
}

const casos = {
  repouso_chao_20s() {
    const s = new Simulacao(projeto, {});
    const r = rodarComChecagem(s, 20);
    return { ...r, extra: { deriva_xz_m: Math.hypot(s.estado.pos[0], s.estado.pos[2]), vel: s.estado.vel } };
  },
  queda_200m_bracos_dobrados() {
    const s = new Simulacao(projeto, { estadoInicial: { pos: [0, 200, 0] } });
    let vmax = 0, penMax = 0, Fmax = 0;
    const r = rodarComChecagem(s, 12, { aoPasso: (sim) => {
      vmax = Math.max(vmax, -sim.estado.vel[1]);
      const rc = sim._ultimoRes?.resCasco; if (rc) { penMax = Math.max(penMax, rc.pior_penetracao_m); Fmax = Math.max(Fmax, Math.hypot(...rc.F)); }
    } });
    return { ...r, extra: { v_impacto_max: s.v_impacto_max_m_s, vmax_queda: vmax, pen_casco_max_m: penMax, F_casco_max_N: Fmax, y_final: s.estado.pos[1] } };
  },
  cabeca_para_baixo_queda_2m() {
    const s = new Simulacao(projeto, { estadoInicial: { pos: [0, 3, 0], q: qFromEuler(Math.PI, 0, 0) } });
    let penMax = 0;
    const r = rodarComChecagem(s, 10, { aoPasso: (sim) => { const rc = sim._ultimoRes?.resCasco; if (rc) penMax = Math.max(penMax, rc.pior_penetracao_m); } });
    return { ...r, extra: { pen_casco_max_m: penMax, y_final: s.estado.pos[1] } };
  },
  de_lado_no_chao() {
    const s = new Simulacao(projeto, { estadoInicial: { pos: [0, 1.2, 0], q: qFromEuler(Math.PI / 2, 0, 0) } });
    let FzRodas = 0;
    const r = rodarComChecagem(s, 8, { aoPasso: (sim) => { const rr = sim._ultimoRes?.resRodas; if (rr) FzRodas = Math.max(FzRodas, ...rr.forcas_normais_N); } });
    return { ...r, extra: { Fz_roda_max_N: FzRodas, y_final: s.estado.pos[1] } };
  },
  pairar_malha_aberta_W4() {
    const s = new Simulacao(projeto, { estadoInicial: { pairando: 20 } });
    s.comandos = cmdVoo();
    return rodarComChecagem(s, 5);
  },
  vento_30ms_no_chao() {
    const s = new Simulacao(projeto, { vento: { medio_m_s: [0, 0, 30], W20_m_s: 30 } });
    return rodarComChecagem(s, 20);
  },
  vento_30ms_no_ar_asa_aberta() {
    const s = new Simulacao(projeto, { vento: { medio_m_s: [0, 0, 30], W20_m_s: 30 }, estadoInicial: { pairando: 100, asa: 1 } });
    s.comandos = cmdVoo({ asa: 1 });
    return rodarComChecagem(s, 10);
  },
  rampa_20pct_freio() {
    const terreno = new Terreno({ rampas: [{ x0: -50, x1: 50, inclinacao: 0.2 }] });
    const s = new Simulacao(projeto, { terreno });
    s.comandos = { ...COMANDO_NEUTRO(), freio: 1 };
    const r = rodarComChecagem(s, 15);
    return { ...r, extra: { deslize_x_m: s.estado.pos[0], dano: s.dano } };
  },
  rampa_20pct_sem_freio() {
    const terreno = new Terreno({ rampas: [{ x0: -50, x1: 50, inclinacao: 0.2 }] });
    const s = new Simulacao(projeto, { terreno });
    const r = rodarComChecagem(s, 10);
    return { ...r, extra: { x_m: s.estado.pos[0], vx: s.estado.vel[0], P_rodas: s.tele.P_rodas_eletrica_W } };
  },
  rampa_acelerando_para_tras_com_regen() {
    // acelerador leve mas o carro rola para trás na rampa: motor gira ao contrário
    const terreno = new Terreno({ rampas: [{ x0: -50, x1: 50, inclinacao: 0.3 }] });
    const s = new Simulacao(projeto, { terreno });
    s.comandos = { ...COMANDO_NEUTRO(), acelerador: 0.05 };
    let Pmin = 0, PmecMin = 0;
    const r = rodarComChecagem(s, 8, { aoPasso: (sim) => { const rr = sim._ultimoRes?.resRodas; if (rr) { Pmin = Math.min(Pmin, rr.P_eletrica_W); PmecMin = Math.min(PmecMin, rr.P_mec_motores_W); } } });
    return { ...r, extra: { vx: s.estado.vel[0], P_el_min_W: Pmin, P_mec_min_W: PmecMin, razao: PmecMin ? Pmin / PmecMin : null } };
  },
  rotor_falho_saturado() {
    const s = new Simulacao(projeto, { estadoInicial: { pairando: 50 } });
    s.comandos = cmdVoo({ T: 1e7 });
    s._tFalha = [1, Infinity, Infinity, Infinity];
    let Pmax = 0;
    const r = rodarComChecagem(s, 4, { aoPasso: (sim, i) => { if (i === 240) sim.falharMotor(0); Pmax = Math.max(Pmax, sim.tele.P_total_eletrica_W); } });
    return { ...r, extra: { P_total_max_kW: Pmax / 1000, sat: s.tele.rotores.map((x) => x.saturado), limitada: s.tele.bateria.limitada } };
  },
  rho_4000m_empuxo_max() {
    const s = new Simulacao(projeto, { altitude_base_m: 4000, estadoInicial: { pairando: 20 } });
    s.comandos = cmdVoo({ T: 1e5 });
    const r = rodarComChecagem(s, 3);
    return { ...r, extra: { rho: s.tele.rho, T: s.tele.rotores.map((x) => +x.T_N.toFixed(0)), vz: s.tele.vz_m_s } };
  },
  bateria_esgotada_no_ar() {
    const s = new Simulacao(projeto, { soc_inicial: 0.0005, estadoInicial: { pairando: 50 } });
    s.comandos = cmdVoo();
    let socMin = 1, tEsg = null;
    const r = rodarComChecagem(s, 8, { aoPasso: (sim) => { socMin = Math.min(socMin, sim.bateria.soc); if (tEsg == null && sim.tele.bateria.esgotada) tEsg = sim.t; } });
    return { ...r, extra: { socMin, t_esgotada: tEsg, P_bat: s.tele.bateria.P_W, P_rot: s.tele.P_rotores_eletrica_W, T: s.tele.rotores.map((x) => +x.T_N.toFixed(0)) } };
  },
  bateria_limitada_balanco_energia() {
    // soc baixo e empuxo alto: compara energia pedida pelos consumidores com a fornecida
    const s = new Simulacao(projeto, { soc_inicial: 0.02, estadoInicial: { pairando: 50 } });
    s.comandos = cmdVoo({ T: 1e5 });
    let Ed = 0, Ef = 0, nLim = 0;
    const r = rodarComChecagem(s, 3, { aoPasso: (sim) => { if (sim._ultimoRes) { Ed += sim._ultimoRes.P_total * sim.dt; Ef += sim._ultimoRes.resBat.P_fornecida_W * sim.dt; if (sim._ultimoRes.resBat.limitada) nLim++; } } });
    return { ...r, extra: { E_demandada_kJ: Ed / 1e3, E_fornecida_kJ: Ef / 1e3, passos_limitados: nLim } };
  },
  voando_para_tras_asa_aberta() {
    const s = new Simulacao(projeto, { estadoInicial: { pos: [0, 200, 0], vel: [-40, 0, 0] } });
    s.abertura_asa = 1; s.rotores.forEach((r) => (r.abertura_braco = 1));
    s.comandos = cmdVoo({ asa: 1 });
    return rodarComChecagem(s, 3);
  },
  alfa_90_queda_plana_asa() {
    const s = new Simulacao(projeto, { estadoInicial: { pos: [0, 300, 0], vel: [0, -40, 0] } });
    s.abertura_asa = 1; s.comandos = { ...COMANDO_NEUTRO(), abertura_asa_cmd: 1 };
    return rodarComChecagem(s, 3);
  },
  cruzeiro_rapido_60ms_delta_max() {
    const s = new Simulacao(projeto, { estadoInicial: { pairando: 300, V_m_s: 60, asa: 1, delta_rad: 1.658 } });
    s.comandos = cmdVoo({ T: 2000, delta: 1.658, asa: 1 });
    return rodarComChecagem(s, 5);
  },
  inclinacao_comando_absurdo() {
    const s = new Simulacao(projeto, { estadoInicial: { pairando: 50 } });
    s.comandos = cmdVoo({ delta: 100 });
    const r = rodarComChecagem(s, 2);
    return { ...r, extra: { delta: s.rotores.map((x) => x.delta_rad) } };
  },
  dobrar_bracos_em_voo() {
    const s = new Simulacao(projeto, { estadoInicial: { pairando: 100 } });
    s.comandos = cmdVoo(); s.comandos.abertura_braco_cmd = 0;
    return rodarComChecagem(s, 3);
  },
  rodas_no_ar_acelerador_cheio_e_pouso() {
    const s = new Simulacao(projeto, { estadoInicial: { pairando: 3 } });
    s.comandos = cmdVoo({ modo: 'estrada', acelerador: 1 });
    let OmMax = 0, FxMax = 0;
    const r = rodarComChecagem(s, 40, { aoPasso: (sim, i) => {
      if (i === 30 * 240) sim.comandos = { ...COMANDO_NEUTRO(), abertura_braco_cmd: 1, modo_rodas: 'estrada', acelerador: 1 }; // corta rotores → cai nas rodas
      const rr = sim._ultimoRes?.resRodas; if (rr) { for (const w of rr.rodas) { OmMax = Math.max(OmMax, Math.abs(w.Omega_rad_s)); FxMax = Math.max(FxMax, Math.abs(w.Fx_N)); } }
    } });
    return { ...r, extra: { Omega_roda_max_rad_s: OmMax, v_periferica_m_s: OmMax * 0.33, Fx_max_N: FxMax, vx_final: s.estado.vel[0], dano: s.dano } };
  },
  estrada_aceleracao_maxima_60s() {
    const s = new Simulacao(projeto, {});
    s.comandos = { ...COMANDO_NEUTRO(), acelerador: 1 };
    const r = rodarComChecagem(s, 60);
    return { ...r, extra: { V_kmh: s.estado.vel[0] * 3.6, P_rodas_kW: s.tele.P_rodas_eletrica_W / 1000 } };
  },
  estrada_frenagem_total_100kmh() {
    const s = new Simulacao(projeto, { estadoInicial: { pos: [0, 1.0 + 0.005 + 0, 0], vel: [27.8, 0, 0] } });
    s.estado.pos[1] = s.mi.cg_O_m[1] + 1.005;
    s.comandos = { ...COMANDO_NEUTRO(), freio: 1 };
    const r = rodarComChecagem(s, 8);
    return { ...r, extra: { x_parada_m: s.estado.pos[0], vx: s.estado.vel[0] } };
  },
  curva_esterco_max_30ms() {
    const s = new Simulacao(projeto, { estadoInicial: { pos: [0, 0, 0], vel: [30, 0, 0] } });
    s.estado.pos[1] = s.mi.cg_O_m[1] + 1.005;
    s.comandos = { ...COMANDO_NEUTRO(), acelerador: 0.3, direcao_rad: 0.6 };
    const r = rodarComChecagem(s, 10);
    return { ...r, extra: { phi_graus: s.tele.euler.phi * 180 / Math.PI, dano: s.dano } };
  },
  giro_rapido_livre() {
    const s = new Simulacao(projeto, { estadoInicial: { pos: [0, 1000, 0], omega: [30, 20, 10] } });
    const r = rodarComChecagem(s, 2);
    return { ...r, extra: { omega: s.estado.omega } };
  },
};

const saida = {};
for (const [nome, f] of Object.entries(casos)) {
  if (filtro && !nome.includes(filtro)) continue;
  const t0 = performance.now();
  let res;
  try { res = f(); } catch (e) { res = { erro: String(e.stack || e).split('\n').slice(0, 4).join(' | ') }; }
  const ms = performance.now() - t0;
  saida[nome] = { cpu_ms: Math.round(ms), violacoes: res.violacoes, final: res.tele ? resumo(res.tele) : undefined, extra: res.extra, erro: res.erro };
  console.log(`\n=== ${nome} (${Math.round(ms)} ms)`);
  console.log(JSON.stringify(saida[nome], null, 0));
}
