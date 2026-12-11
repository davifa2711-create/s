// Aplicação no navegador: liga a simulação (física a 240 Hz) ao visual, às câmeras, ao painel e ao teclado.
import * as THREE from 'three';
import projeto from '../projeto.json';
import { Simulacao } from './sim/veiculo.js';
import { PilotoAutomatico } from './controle/piloto.js';
import { ControleManual } from './controle/manual.js';
import { criarCena } from './visual/cena.js';
import { criarCameras } from './cameras/cameras.js';
import { criarPainel } from './painel/painel.js';
import { Terreno } from './fisica/terreno.js';

const RAMPAS = [{ x0: 2000, x1: 2100, inclinacao: 0.10 }]; // subida de 10% na estrada (teste visual do modo estrada)
const terreno = new Terreno({ rampas: RAMPAS });

// Missões automáticas (teclas 1–9)
const MISSOES = {
  1: { nome: 'Pairar a 10 m por 60 s', fases: [{ tipo: 'desdobrar' }, { tipo: 'decolar', altitude_m: 10, vz_m_s: 2 }, { tipo: 'pairar', duracao_s: 60 }, { tipo: 'pousar', vz_m_s: 1 }] },
  2: { nome: 'Subida a 100 m e pouso', fases: [{ tipo: 'desdobrar' }, { tipo: 'decolar', altitude_m: 10, vz_m_s: 2 }, { tipo: 'subir', altitude_m: 100, vz_m_s: 4 }, { tipo: 'pairar', duracao_s: 5 }, { tipo: 'pousar', vz_m_s: 2 }] },
  3: { nome: 'Transição para cruzeiro 200 km/h', fases: [{ tipo: 'desdobrar' }, { tipo: 'decolar', altitude_m: 15, vz_m_s: 2 }, { tipo: 'subir', altitude_m: 150, vz_m_s: 4 }, { tipo: 'transicao_cruzeiro', V_m_s: 55.6, altitude_m: 150 }, { tipo: 'cruzeiro', V_m_s: 55.6, altitude_m: 150, distancia_m: 3000, rumo_rad: 0 }, { tipo: 'transicao_pairar' }, { tipo: 'pousar', vz_m_s: 1.5 }] },
  4: { nome: 'Missão completa 30 km', fases: [{ tipo: 'desdobrar' }, { tipo: 'decolar', altitude_m: 15, vz_m_s: 2 }, { tipo: 'subir', altitude_m: 300, vz_m_s: 5 }, { tipo: 'transicao_cruzeiro', V_m_s: 55.6, altitude_m: 300 }, { tipo: 'cruzeiro', V_m_s: 55.6, altitude_m: 300, distancia_m: 30000, rumo_rad: 0 }, { tipo: 'transicao_pairar' }, { tipo: 'pousar', vz_m_s: 2 }] },
  5: { nome: 'Estrada a 100 km/h', fases: [{ tipo: 'estrada', V_m_s: 27.8, distancia_m: 3000 }] },
};

const raiz = document.getElementById('app');
const cg_O_m = new Simulacao(projeto, { terreno }).mi.cg_O_m;
const cena = criarCena(THREE, raiz, { rampas: RAMPAS, projeto, cg_O_m, terreno });
const cams = criarCameras(THREE, cena.renderer, { projeto, alturaTerreno: (x, z) => terreno.altura(x, z) });
const painel = criarPainel(document.getElementById('painel'), projeto, { teclaH: false });
const ajuda = document.getElementById('ajuda');

let sim, manual;
let escalaTempo = 1;
let pausado = false;

function novaSim(missao) {
  const base = new Simulacao(projeto, { terreno });
  if (missao) {
    const piloto = new PilotoAutomatico(projeto, base.mi, missao.fases);
    sim = new Simulacao(projeto, { terreno, piloto });
    painel.registrarEvento?.(`missão: ${missao.nome}`);
  } else {
    manual = new ControleManual(projeto, base.mi);
    sim = new Simulacao(projeto, { terreno, controle: manual });
    painel.registrarEvento?.('modo manual');
  }
  sim.entradasManuais = entradas;
  eventosVistos = 0;
}

const teclas = new Set();
const entradas = { arfagem: 0, rolagem: 0, guinada: 0, coletivo: 0, acelerador: 0, freio: 0, direcao: 0, alternarModo: 'estrada', pedirTransicao: null };
let eventosVistos = 0;

addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  teclas.add(k);
  if (k === 'c') cams.alternar();
  else if (k === 'p') pausado = !pausado;
  else if (k === 'h') painel.alternarVisivel?.();
  else if (k === 'g') { entradas.alternarModo = entradas.alternarModo === 'voo' ? 'estrada' : 'voo'; painel.registrarEvento?.(`modo ${entradas.alternarModo}`); }
  else if (k === 't') { entradas.pedirTransicao = sim.tele.V_ar_m_s > 30 ? 'pairar' : 'cruzeiro'; painel.registrarEvento?.(`transição para ${entradas.pedirTransicao}`); }
  else if (k === 'x') sim.falharMotor(0);
  else if (k === 'v') { sim.vento.adicionarRajada({ inicio_s: sim.vento.t, duracao_s: 3, amplitude_m_s: [0, 0, 10] }); painel.registrarEvento?.('rajada lateral 10 m/s'); }
  else if (k === '0') novaSim(null);
  else if (k === '+' || k === '=') escalaTempo = Math.min(16, escalaTempo * 2);
  else if (k === '-') escalaTempo = Math.max(0.25, escalaTempo / 2);
  else if (MISSOES[k]) novaSim(MISSOES[k]);
  else if (k === 'f1' || k === '?') ajuda.classList.toggle('oculto');
});
addEventListener('keyup', (e) => teclas.delete(e.key.toLowerCase()));
addEventListener('resize', () => {
  cena.renderer.setSize(innerWidth, innerHeight);
  cams.aoRedimensionar(innerWidth, innerHeight);
});

function lerTeclado() {
  const eixo = (pos, negat) => (teclas.has(pos) ? 1 : 0) - (teclas.has(negat) ? 1 : 0);
  entradas.arfagem = eixo('s', 'w'); // S puxa o nariz para cima
  entradas.rolagem = eixo('d', 'a');
  entradas.guinada = eixo('q', 'e');
  entradas.coletivo = eixo('r', 'f');
  entradas.acelerador = teclas.has('arrowup') ? 1 : 0;
  entradas.freio = teclas.has('arrowdown') ? 1 : 0;
  entradas.direcao = eixo('arrowleft', 'arrowright');
}

novaSim(null);
window.__simulacao = () => sim; // acesso para depuração e testes automáticos do navegador
let tAnterior = performance.now();
let acumulado = 0;
function quadro(agora) {
  const dtReal = Math.min(0.1, (agora - tAnterior) / 1000);
  tAnterior = agora;
  lerTeclado();
  if (!pausado) {
    acumulado += dtReal * escalaTempo;
    let passos = 0;
    while (acumulado >= sim.dt && passos < 240 * 4) {
      sim.passo();
      entradas.pedirTransicao = null;
      acumulado -= sim.dt;
      passos++;
    }
    if (passos >= 240 * 4) acumulado = 0; // computador lento: não acumula atraso
  }
  const tele = { ...sim.tele, escala_tempo: escalaTempo };
  const evs = [...sim.eventos, ...(sim.piloto?.eventos || [])];
  for (; eventosVistos < evs.length; eventosVistos++) painel.registrarEvento?.(evs[eventosVistos].texto, evs[eventosVistos].t_s);
  cena.atualizar(tele, sim.estadoVisual(), dtReal);
  cams.atualizar(tele, dtReal);
  painel.atualizar(tele);
  cena.renderer.render(cena.scene, cams.camera);
  requestAnimationFrame(quadro);
}
requestAnimationFrame(quadro);
