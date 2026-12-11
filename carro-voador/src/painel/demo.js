// Demo do painel com telemetria sintética (agente 10).
// Abra /src/painel/demo.html. Parâmetro ?ate=40 pré-alimenta 40 s de histórico e congela em t=40 s
// se &parar=1 (útil para capturas). Ciclo de 60 s com: decolagem, falha do motor 2 (t=20 s),
// saturação dos demais, bateria acima de 8C (25–35 s), estol (40–45 s), asa recolhida até 15 s.
import { criarPainel } from './painel.js';
import projeto from '../../projeto.json';

const painel = criarPainel(document.body, projeto);
const params = new URLSearchParams(location.search);
const ate = Number(params.get('ate') || 0);
const parar = params.get('parar') === '1';

const suave = (a, b, t) => Math.min(1, Math.max(0, (t - a) / (b - a)));
let energia_kWh = 0;

function tele(t) {
  const c = t % 60;
  const falho2 = c >= 20;
  const abertura_asa = suave(15, 23, c);
  const altitude = 2 + 120 * suave(0, 30, c) - (c > 40 && c < 46 ? 15 * Math.sin((c - 40) / 6 * Math.PI) : 0);
  const V = 2 + 48 * suave(12, 38, c) - (c > 40 ? 22 * suave(40, 43, c) - 22 * suave(45, 50, c) : 0);
  const sobrecarga = c >= 25 && c < 35;
  const Pm = [0, 1, 2, 3].map((i) => {
    if (i === 1 && falho2) return 0;
    const base = 68 + 6 * Math.sin(t * 0.7 + i);
    return Math.min(110, base + (falho2 ? 40 : 0));
  });
  const P_eixo_total = Pm.reduce((a, b) => a + b, 0);
  const P_el = P_eixo_total / 0.9 + 1.5 + (sobrecarga ? 60 : 0);
  const V_V = 760 - 0.12 * P_el;
  const I = P_el * 1000 / V_V;
  const Ah = 45.5e3 / (192 * 3.65);
  const alfa = c > 40 && c < 46 ? (6 + 14 * Math.sin((c - 40) / 6 * Math.PI)) : 4 + 2 * Math.sin(t * 0.4);
  const margem = Math.max(0, 1 - alfa / 16);
  const fases = ['desdobrar', 'decolar', 'transicao_cruzeiro', 'cruzeiro', 'pousar'];
  const t_ = {
    t_s: t, dt_s: 1 / 240,
    euler: { phi: 0.25 * Math.sin(t * 0.5), theta: alfa * Math.PI / 180 - 0.03, psi: -0.3 - 0.01 * t },
    fator_carga_n: 1 + 0.15 * Math.sin(t * 1.3) + (c > 42 && c < 44 ? 1.3 : 0),
    altitude_m: altitude, h_agl_m: altitude - 1,
    V_ar_m_s: V, V_solo_m_s: V - 3, vz_m_s: 4 * Math.cos(c / 30 * Math.PI) * (c < 30 ? 1 : 0.2),
    alfa_rad: alfa * Math.PI / 180, beta_rad: 0.03 * Math.sin(t),
    rotores: Pm.map((p, i) => ({
      P_eixo_W: p * 1000, P_eletrica_W: p * 1000 / 0.88,
      delta_rad: (Math.PI / 2) * suave(15, 35, c) + (i % 2 ? 0.02 : -0.02),
      saturado: !(i === 1 && falho2) && p >= 110, falho: i === 1 && falho2,
      abertura_braco: suave(0, 6, c),
    })),
    P_total_eletrica_W: P_el * 1000,
    bateria: {
      soc: 0.9 - energia_kWh / 45.5, V_V, I_A: I, C_taxa: I / Ah,
      T_C: 25 + 35 * suave(0, 55, c), P_W: P_el * 1000, limitada: sobrecarga,
      energia_usada_kWh: energia_kWh, energia_restante_util_kWh: 36.4 - energia_kWh,
    },
    aero: { CL_asa: abertura_asa > 0.05 ? 0.1 * alfa : 0, margem_estol: margem, estolada: margem <= 0.02 },
    abertura_asa, flap_rad: 0.3 * (1 - suave(30, 38, c)),
    modo: 'voo', fase: fases[Math.min(4, Math.floor(c / 12))],
  };
  // telemetria parcial: sem vento nos primeiros 10 s do ciclo (deve aparecer "—")
  if (c >= 10) t_.vento_m_s = [5 + Math.sin(t), 0.3, 1.2];
  energia_kWh += P_el / 3600 / 60; // passo de 1/60 s
  return t_;
}

const eventosDemo = [[6, 'Braços abertos'], [12, 'Decolagem'], [20, 'FALHA do motor 2'], [25, 'Bateria acima de 8C'],
  [35, 'Bateria normal'], [41, 'ESTOL da asa'], [46, 'Estol recuperado'], [52, 'Início do pouso']];
let ultimoEv = -1;
function verEventos(t) {
  for (const [te, txt] of eventosDemo) {
    if (te > ultimoEv && te <= t) painel.registrarEvento(txt);
  }
  ultimoEv = t;
}

let t = 0;
// histórico pré-alimentado (a 60 Hz) até `ate`
while (t < ate) { painel.atualizar(tele(t)); verEventos(t); t += 1 / 60; }
let ultimo = tele(t);
painel.atualizar(ultimo);
verEventos(t);

function quadro() {
  if (!parar) { t += 1 / 60; ultimo = tele(t); verEventos(t); }
  painel.atualizar(ultimo);
  requestAnimationFrame(quadro);
}
requestAnimationFrame(quadro);
window.__pronto = true;
