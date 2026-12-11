// Painel (HUD) e gráficos em tempo real — agente 10.
// Só navegador. HTML/CSS + canvas 2D, sem bibliotecas.
//
// Uso (main.js):
//   import { criarPainel } from './painel/painel.js';
//   const painel = criarPainel(document.body, projeto);
//   ... a cada quadro: painel.atualizar(sim.tele);
//   painel.registrarEvento('Falha do motor 1');
//
// CSS: fica em painel.css e é importado aqui (`import './painel.css'`); o Vite injeta o <style>.
// Tecla H: por padrão o próprio painel escuta a tecla H e alterna a visibilidade
// (opcoes.teclaH = false desliga isso, para o main.js chamar alternarVisivel() ele mesmo).
//
// Telemetria lida (CONTRATO 4.8) — qualquer campo ausente aparece como "—":
//   t_s, altitude_m, h_agl_m, V_ar_m_s, V_solo_m_s, vz_m_s, alfa_rad, beta_rad, euler{phi,theta,psi},
//   fator_carga_n, vento_m_s, rotores[i]{P_eixo_W, P_eletrica_W, delta_rad, saturado, falho, abertura_braco},
//   P_total_eletrica_W, bateria{soc, V_V, I_A, C_taxa, T_C, limitada, energia_usada_kWh, energia_restante_util_kWh},
//   aero{CL_asa, margem_estol, estolada}, abertura_asa, flap_rad, modo, fase.

import './painel.css';

const GRAU = 180 / Math.PI;           // rad → °
const JANELA_S = 30;                  // janela dos gráficos (s)
const PERIODO_AMOSTRA_S = 0.1;        // gráficos amostrados a 10 Hz de tempo de simulação
const PERIODO_DESENHO_MS = 1000 / 15; // atualização visual limitada a ~15 Hz

// Paleta discreta para fundo escuro
const COR = {
  azul: '#6cb6ff', verde: '#7ee787', ambar: '#f0b45a', violeta: '#d2a8ff',
  vermelho: '#ff7b72', cinza: '#c9d1d9', ciano: '#56d4dd',
};
const COR_MOTOR = [COR.azul, COR.verde, COR.violeta, COR.ciano]; // âmbar fica para "saturado"

// Instâncias vivas (para a função exportada alternarVisivel())
const instancias = new Set();

/** Alterna a visibilidade de todos os painéis criados (tecla H). */
export function alternarVisivel() {
  for (const p of instancias) p.alternarVisivel();
}

// ---------------------------------------------------------------- utilidades

const finito = (v) => typeof v === 'number' && Number.isFinite(v);

/** Formata número com `dec` casas (vírgula decimal) ou "—" se ausente. */
function fmt(v, dec = 0) {
  if (!finito(v)) return '—';
  const s = v.toFixed(dec);
  return (s === '-0' || /^-0[.,]0*$/.test(s) ? s.slice(1) : s).replace('.', ',');
}

/** Acesso seguro a campo aninhado: pegar(tele, 'bateria', 'soc'). */
function pegar(obj, ...chaves) {
  let o = obj;
  for (const k of chaves) {
    if (o == null) return undefined;
    o = o[k];
  }
  return o;
}

/** Tempo de simulação em m:ss,s */
function fmtTempo(t) {
  if (!finito(t)) return '—';
  const m = Math.floor(t / 60);
  const s = t - 60 * m;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1).replace('.', ',')}`;
}

function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto != null) e.textContent = texto;
  return e;
}

/** Passo "bonito" (1, 2, 2,5, 5 × 10^n) para ~n divisões. */
function passoBonito(faixa, n) {
  const bruto = faixa / n;
  const pot = Math.pow(10, Math.floor(Math.log10(bruto)));
  const r = bruto / pot;
  const m = r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10;
  return m * pot;
}

// ---------------------------------------------------------------- gráfico

/**
 * Gráfico de linhas com janela rolante de 30 s.
 * series: [{ nome, cor, valor(tele) -> número em unidade de tela, largura? }]
 * opcoes: { titulo, unidade, faixaMin (span mínimo), incluirZero, limites: [min,max] rígidos opcionais }
 */
class Grafico {
  constructor(pai, largura, altura, series, opcoes) {
    this.series = series;
    this.op = opcoes;
    this.L = largura;
    this.A = altura;
    this.canvas = el('canvas', 'pnl-grafico');
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(largura * dpr);
    this.canvas.height = Math.round(altura * dpr);
    this.canvas.style.width = largura + 'px';
    this.canvas.style.height = altura + 'px';
    this.ctx = this.canvas.getContext('2d');
    this.ctx.scale(dpr, dpr);
    pai.appendChild(this.canvas);
    this.t = [];
    this.dados = series.map(() => []);
    this.escala = null;      // [lo, hi] atual (estável)
    this.contaEncolher = 0;  // quadros seguidos em que os dados cabem numa escala bem menor
  }

  limpar() {
    this.t.length = 0;
    for (const d of this.dados) d.length = 0;
    this.escala = null;
  }

  amostrar(t, tele) {
    this.t.push(t);
    this.series.forEach((s, i) => {
      let v;
      try { v = s.valor(tele); } catch { v = undefined; }
      this.dados[i].push(finito(v) ? v : NaN);
    });
    // descarta o que saiu da janela (com folga de 1 s)
    let corte = 0;
    while (corte < this.t.length && this.t[corte] < t - JANELA_S - 1) corte++;
    if (corte > 0) {
      this.t.splice(0, corte);
      for (const d of this.dados) d.splice(0, corte);
    }
  }

  /** Escala automática estável: expande na hora, só encolhe com histerese (dados < 40% da faixa por ~3 s). */
  atualizarEscala(tAgora) {
    const op = this.op;
    if (op.limites) { this.escala = op.limites.slice(); return; }
    let mn = Infinity, mx = -Infinity;
    for (let k = 0; k < this.t.length; k++) {
      if (this.t[k] < tAgora - JANELA_S) continue;
      for (const d of this.dados) {
        const v = d[k];
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
    }
    if (!finito(mn) || !finito(mx)) return;
    if (op.incluirZero) { mn = Math.min(mn, 0); mx = Math.max(mx, 0); }
    // faixa alvo com folga de 10% e span mínimo
    let span = Math.max(mx - mn, op.faixaMin || 1);
    const meio = (mx + mn) / 2;
    let lo = Math.min(mn, meio - span / 2), hi = Math.max(mx, meio + span / 2);
    const folga = 0.1 * (hi - lo);
    if (!(op.incluirZero && lo === 0)) lo -= folga;
    if (!(op.incluirZero && hi === 0)) hi += folga;
    const p = passoBonito(hi - lo, 4);
    const alvo = [Math.floor(lo / p) * p, Math.ceil(hi / p) * p];
    if (mn >= 0) alvo[0] = Math.max(alvo[0], 0); // grandezas positivas não descem abaixo de zero

    if (!this.escala) { this.escala = alvo; return; }
    const [elo, ehi] = this.escala;
    if (mn < elo || mx > ehi) {
      // expande imediatamente (une a escala atual com a alvo)
      this.escala = [Math.min(elo, alvo[0]), Math.max(ehi, alvo[1])];
      this.contaEncolher = 0;
    } else if ((alvo[1] - alvo[0]) < 0.4 * (ehi - elo)) {
      // encolhe só depois de ~3 s de dados ocupando pouco da faixa
      if (++this.contaEncolher > 45) { this.escala = alvo; this.contaEncolher = 0; }
    } else {
      this.contaEncolher = 0;
    }
  }

  desenhar(tAgora) {
    const { ctx, L, A, op } = this;
    this.atualizarEscala(tAgora);
    ctx.clearRect(0, 0, L, A);
    const esq = 34, dir = 6, topo = 20, base = 14;
    const w = L - esq - dir, h = A - topo - base;

    // legenda (título + séries) e valor atual da 1ª série
    ctx.font = '10px ui-monospace, Menlo, Consolas, monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#8b96a3';
    let x = 2;
    const titulo = `${op.titulo} (${op.unidade})`;
    ctx.fillText(titulo, x, 7);
    x += ctx.measureText(titulo).width + 8;
    if (this.series.length > 1) {
      for (const s of this.series) {
        ctx.fillStyle = s.cor;
        ctx.fillRect(x, 6, 7, 2);
        ctx.fillStyle = '#aab4bf';
        ctx.fillText(s.nome, x + 9, 7);
        x += 9 + ctx.measureText(s.nome).width + 6;
      }
    } else {
      const ult = this.dados[0][this.dados[0].length - 1];
      ctx.textAlign = 'right';
      ctx.fillStyle = this.series[0].cor;
      ctx.fillText(fmt(ult, op.decimais ?? 0), L - 2, 7);
    }

    // área do gráfico
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    ctx.fillRect(esq, topo, w, h);
    if (!this.escala) return;
    const [lo, hi] = this.escala;
    const yDe = (v) => topo + h - ((v - lo) / (hi - lo)) * h;
    const xDe = (t) => esq + w - ((tAgora - t) / JANELA_S) * w;

    // grade horizontal e rótulos do eixo y
    const passo = passoBonito(hi - lo, 4);
    // casas decimais suficientes para o passo (2,5 → 1 casa; 0,25 → 2 casas)
    const decY = Math.abs(passo - Math.round(passo)) < 1e-9 ? 0 : Math.abs(passo * 10 - Math.round(passo * 10)) < 1e-9 ? 1 : 2;
    ctx.textAlign = 'right';
    ctx.lineWidth = 1;
    for (let v = Math.ceil(lo / passo) * passo; v <= hi + 1e-9; v += passo) {
      const y = Math.round(yDe(v)) + 0.5;
      ctx.strokeStyle = Math.abs(v) < 1e-9 ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.08)';
      ctx.beginPath(); ctx.moveTo(esq, y); ctx.lineTo(esq + w, y); ctx.stroke();
      ctx.fillStyle = '#8b96a3';
      ctx.fillText(fmt(v, decY), esq - 3, y);
    }
    // linhas de referência (ex.: 110 kW, 8C)
    for (const r of op.referencias || []) {
      if (r.v < lo || r.v > hi) continue;
      const y = Math.round(yDe(r.v)) + 0.5;
      ctx.strokeStyle = r.cor; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(esq, y); ctx.lineTo(esq + w, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = r.cor; ctx.textAlign = 'left';
      ctx.fillText(r.rotulo, esq + 3, y - 5);
      ctx.textAlign = 'right';
    }
    // eixo x: −30 … 0 s
    ctx.textAlign = 'center';
    ctx.fillStyle = '#8b96a3';
    for (let s = 0; s <= JANELA_S; s += 10) {
      const xx = Math.round(esq + w - (s / JANELA_S) * w) + 0.5;
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.beginPath(); ctx.moveTo(xx, topo); ctx.lineTo(xx, topo + h); ctx.stroke();
      ctx.textAlign = s === 0 ? 'right' : s === JANELA_S ? 'left' : 'center';
      ctx.fillText(s === 0 ? '0 s' : `−${s} s`, xx, A - 6);
    }

    // séries (recortadas na área)
    ctx.save();
    ctx.beginPath(); ctx.rect(esq, topo, w, h); ctx.clip();
    ctx.lineJoin = 'round';
    this.series.forEach((s, i) => {
      const d = this.dados[i];
      ctx.strokeStyle = s.cor;
      ctx.lineWidth = s.largura || 1.4;
      ctx.beginPath();
      let caneta = false;
      for (let k = 0; k < this.t.length; k++) {
        const v = d[k];
        if (!finito(v)) { caneta = false; continue; }
        const px = xDe(this.t[k]), py = yDe(v);
        if (caneta) ctx.lineTo(px, py); else { ctx.moveTo(px, py); caneta = true; }
      }
      ctx.stroke();
    });
    ctx.restore();
  }
}

// ---------------------------------------------------------------- horizonte artificial

function desenharHorizonte(ctx, D, phi, theta) {
  const r = D / 2;
  ctx.clearRect(0, 0, D, D);
  ctx.save();
  ctx.beginPath(); ctx.arc(r, r, r - 1, 0, 2 * Math.PI); ctx.clip();
  const ok = finito(phi) && finito(theta);
  if (!ok) {
    ctx.fillStyle = '#2a3038'; ctx.fillRect(0, 0, D, D);
    ctx.fillStyle = '#8b96a3'; ctx.font = '12px monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('—', r, r);
    ctx.restore();
    return;
  }
  const pxPorGrau = D / 60; // 60° de arfagem visíveis no diâmetro
  ctx.translate(r, r);
  // φ > 0 = asa direita para baixo → o horizonte gira no sentido anti-horário na tela
  ctx.rotate(-phi);
  // θ > 0 = nariz para cima → horizonte desce (y da tela cresce para baixo)
  ctx.translate(0, theta * GRAU * pxPorGrau);
  ctx.fillStyle = '#2f5f8f'; ctx.fillRect(-D, -2 * D, 2 * D, 2 * D);   // céu
  ctx.fillStyle = '#6b4a2b'; ctx.fillRect(-D, 0, 2 * D, 2 * D);        // chão
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(-D, 0); ctx.lineTo(D, 0); ctx.stroke();
  // escada de arfagem a cada 10°
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = '8px monospace'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  for (let g = -30; g <= 30; g += 10) {
    if (g === 0) continue;
    const y = -g * pxPorGrau;
    const m = 9;
    ctx.beginPath(); ctx.moveTo(-m, y); ctx.lineTo(m, y); ctx.stroke();
    ctx.fillText(String(Math.abs(g)), m + 2, y);
  }
  ctx.restore();
  // símbolo fixo do avião e marcas de rolagem
  ctx.save();
  ctx.translate(r, r);
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-r * 0.55, 0); ctx.lineTo(-r * 0.18, 0); ctx.lineTo(-r * 0.1, r * 0.1);
  ctx.moveTo(r * 0.55, 0); ctx.lineTo(r * 0.18, 0); ctx.lineTo(r * 0.1, r * 0.1);
  ctx.stroke();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath(); ctx.arc(0, 0, 1.8, 0, 2 * Math.PI); ctx.fill();
  // ponteiro de rolagem no topo
  ctx.rotate(-phi);
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.moveTo(0, -r + 2); ctx.lineTo(-4, -r + 9); ctx.lineTo(4, -r + 9); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(r, r, r - 1, 0, 2 * Math.PI); ctx.stroke();
}

// ---------------------------------------------------------------- painel

/**
 * Cria o painel sobre `container` (o container deve ser posicionado; se for `static`, vira `relative`).
 * @param {HTMLElement} container
 * @param {object} [projeto]  projeto.json (limites: rotores.Pmax_eixo_W, bateria.C_max, bateria.T_max_C)
 * @param {{teclaH?: boolean}} [opcoes]
 * @returns {{ atualizar(tele), registrarEvento(texto), alternarVisivel(), destruir() }}
 */
export function criarPainel(container, projeto = {}, opcoes = {}) {
  const Pmax_kW = (pegar(projeto, 'rotores', 'Pmax_eixo_W') ?? 110000) / 1000;
  const C_max = pegar(projeto, 'bateria', 'C_max') ?? 8;
  const T_alerta_C = 55; // °C — alerta de temperatura da bateria (T_max do projeto = 60 °C)
  const ESCALA_MOTOR_kW = Math.ceil(Pmax_kW * 1.2 / 10) * 10; // fundo de escala das barras

  if (container !== document.body && getComputedStyle(container).position === 'static') {
    container.style.position = 'relative';
  }

  const raiz = el('div', 'pnl-raiz');
  const esq = el('div', 'pnl-coluna pnl-esq');
  const dir = el('div', 'pnl-coluna pnl-dir');
  raiz.append(esq, dir, el('div', 'pnl-dica', 'H mostra o painel'));
  if (container === document.body) raiz.style.position = 'fixed';
  container.appendChild(raiz);

  const campos = {}; // nome → elemento de valor

  function bloco(pai, titulo, extra) {
    const b = el('div', 'pnl-bloco');
    const t = el('div', 'pnl-titulo');
    t.append(el('span', null, titulo));
    if (extra) t.append(extra);
    b.append(t);
    pai.append(b);
    return b;
  }
  /** Grade de pares: itens = [[chave, rótulo, unidade], ...] */
  function grade(pai, itens, umaColuna = false) {
    const g = el('div', 'pnl-grade' + (umaColuna ? ' pnl-uma' : ''));
    for (const [chave, rot, un] of itens) {
      g.append(el('span', 'pnl-rot', rot));
      const v = el('span', 'pnl-val');
      const n = el('span', null, '—');
      v.append(n);
      if (un) v.append(el('small', null, un));
      campos[chave] = n;
      g.append(v);
    }
    pai.append(g);
    return g;
  }

  // ---- cabeçalho: modo, fase, tempo, vento
  const bCab = bloco(esq, 'Estado');
  const cab = el('div', 'pnl-cab');
  const etModo = el('span', 'pnl-etiqueta', '—');
  const etFase = el('span', null, '—');
  cab.append(etModo, etFase);
  bCab.append(cab);
  grade(bCab, [['t', 'tempo', ''], ['vento', 'vento', 'm/s']]);

  // ---- voo
  const bVoo = bloco(esq, 'Voo');
  const linhaVoo = el('div', 'pnl-linha-voo');
  const D_HOR = 78;
  const cvHor = el('canvas', 'pnl-horizonte');
  const dpr = window.devicePixelRatio || 1;
  cvHor.width = D_HOR * dpr; cvHor.height = D_HOR * dpr;
  cvHor.style.width = cvHor.style.height = D_HOR + 'px';
  const ctxHor = cvHor.getContext('2d');
  ctxHor.scale(dpr, dpr);
  const gAtit = el('div');
  gAtit.style.flex = '1';
  grade(gAtit, [['phi', 'rolagem', '°'], ['theta', 'arfagem', '°'], ['rumo', 'rumo', '°'],
    ['n', 'fator n', 'g'], ['vz', 'V vert', 'm/s']], true);
  linhaVoo.append(cvHor, gAtit);
  bVoo.append(linhaVoo);
  const gVoo = grade(bVoo, [
    ['alt', 'altitude', 'm'], ['agl', 'ac. chão', 'm'],
    ['Var', 'V ar', 'km/h'], ['Vsolo', 'V solo', 'km/h'],
    ['alfa', 'α', '°'], ['beta', 'β', '°'],
  ]);
  gVoo.style.marginTop = '4px';

  // ---- motores
  const bMot = bloco(esq, 'Motores', el('span', null, `limite ${fmt(Pmax_kW)} kW`));
  const motores = [];
  const cabMot = el('div', 'pnl-motor pnl-cab-motor');
  cabMot.append(el('span'), el('span', null, 'potência de eixo'), el('span', 'pnl-kw', 'kW'), el('span', 'pnl-kw', 'incl.'), el('span'));
  bMot.append(cabMot);
  for (let i = 0; i < 4; i++) {
    const linha = el('div', 'pnl-motor');
    const barra = el('div', 'pnl-barra');
    const ench = el('div', 'pnl-barra-enchida');
    ench.style.setProperty('--pnl-cor-motor', COR_MOTOR[i]);
    const lim = el('div', 'pnl-barra-limite');
    lim.style.left = (100 * Pmax_kW / ESCALA_MOTOR_kW) + '%';
    barra.append(ench, lim);
    const kw = el('span', 'pnl-kw', '—');
    const delta = el('span', 'pnl-kw', '—');
    const estado = el('span', 'pnl-estado', '');
    linha.append(el('span', 'pnl-num', String(i + 1)), barra, kw, delta, estado);
    bMot.append(linha);
    motores.push({ linha, ench, kw, delta, estado });
  }
  const rodMot = el('div', 'pnl-rodape-motores');
  const txtPtot = el('span', null, '');
  rodMot.append(el('span', null, 'potência elétrica total'), txtPtot);
  bMot.append(rodMot);

  // ---- bateria
  const bBat = bloco(esq, 'Bateria');
  grade(bBat, [
    ['soc', 'SoC', '%'], ['Tbat', 'temp', '°C'],
    ['Eus', 'usada', 'kWh'], ['Eres', 'resta', 'kWh'],
    ['V', 'tensão', 'V'], ['I', 'corrente', 'A'],
    ['C', 'taxa', 'C'], ['lim', 'limitada', ''],
  ]);

  // ---- asa / aerodinâmica
  const bAsa = bloco(esq, 'Asa');
  const estol = el('div', 'pnl-estol');
  const estolEnch = el('div', 'pnl-estol-enchida');
  const estolTxt = el('div', 'pnl-estol-texto', '—');
  estol.append(estolEnch, estolTxt);
  bAsa.append(el('div', 'pnl-rot', 'margem até o estol'), estol);
  grade(bAsa, [
    ['CL', 'CL asa', ''], ['flap', 'flap', '°'],
    ['abAsa', 'asa', '%'], ['abBraco', 'braços', '%'],
  ]);

  // ---- gráficos (coluna direita)
  // altura dos gráficos ajustada à janela para que 5 gráficos + eventos caibam sem rolagem
  const LG = 300;
  const AG = Math.max(72, Math.min(120, Math.floor((window.innerHeight - 172) / 5) - 10));
  const kmh = 3.6;
  const graficos = [];
  const mkG = (titulo, series, op) => {
    const b = el('div', 'pnl-bloco');
    b.style.padding = '4px 6px';
    dir.append(b);
    const g = new Grafico(b, LG, AG, series, { titulo, ...op });
    graficos.push(g);
    return g;
  };
  mkG('altitude', [{ nome: 'alt', cor: COR.azul, valor: (t) => t.altitude_m }],
    { unidade: 'm', faixaMin: 10, decimais: 1 });
  mkG('V ar', [{ nome: 'V', cor: COR.verde, valor: (t) => t.V_ar_m_s * kmh }],
    { unidade: 'km/h', faixaMin: 20, incluirZero: true });
  mkG('potência', [
    { nome: 'total', cor: COR.cinza, valor: (t) => t.P_total_eletrica_W / 1000, largura: 1.8 },
    ...[0, 1, 2, 3].map((i) => ({
      nome: 'M' + (i + 1), cor: COR_MOTOR[i], largura: 1.1,
      valor: (t) => {
        const r = pegar(t, 'rotores', i);
        return (r?.P_eixo_W ?? r?.P_eletrica_W) / 1000;
      },
    })),
  ], { unidade: 'kW', faixaMin: 50, incluirZero: true,
    referencias: [{ v: Pmax_kW, cor: 'rgba(255,255,255,0.45)', rotulo: `${fmt(Pmax_kW)} kW` }] });
  mkG('bateria', [
    { nome: 'SoC %', cor: COR.ciano, valor: (t) => pegar(t, 'bateria', 'soc') * 100 },
    { nome: 'T °C', cor: COR.vermelho, valor: (t) => pegar(t, 'bateria', 'T_C') },
  ], { unidade: '%, °C', faixaMin: 20, incluirZero: true,
    referencias: [{ v: T_alerta_C, cor: 'rgba(255,123,114,0.5)', rotulo: `${T_alerta_C} °C` }] });
  mkG('α', [{ nome: 'α', cor: COR.ambar, valor: (t) => t.alfa_rad * GRAU }],
    { unidade: '°', faixaMin: 10, decimais: 1 });

  // ---- eventos
  const bEv = bloco(dir, 'Eventos');
  const listaEv = el('ul', 'pnl-eventos');
  bEv.append(listaEv);
  const eventos = [];
  function desenharEventos() {
    listaEv.textContent = '';
    if (eventos.length === 0) {
      listaEv.append(el('li', 'pnl-vazio', 'nenhum evento'));
      return;
    }
    for (const e of eventos) {
      const li = el('li');
      li.append(el('span', null, fmtTempo(e.t)), el('span', null, e.texto));
      li.title = e.texto;
      listaEv.append(li);
    }
  }
  desenharEventos();

  // ---------------------------------------------------------------- estado e atualização
  let ultimaTele = null;
  let tUltimaAmostra = -Infinity;
  let ultimoDesenho = -Infinity;
  let pendente = false;
  let visivel = true;
  let destruido = false;

  function definir(chave, v, dec = 0, classe = '') {
    const e = campos[chave];
    if (!e) return;
    e.textContent = typeof v === 'string' ? v : fmt(v, dec);
    e.className = classe;
    // esconde a unidade quando o valor está ausente
    const un = e.nextSibling;
    if (un) un.style.visibility = e.textContent === '—' ? 'hidden' : '';
  }

  function desenhar() {
    const tele = ultimaTele || {};
    pendente = false;

    // estado
    const modo = tele.modo;
    etModo.textContent = modo === 'voo' ? 'VOO' : modo === 'estrada' ? 'ESTRADA' : '—';
    etModo.className = 'pnl-etiqueta' + (modo === 'voo' ? ' pnl-voo' : modo === 'estrada' ? ' pnl-estrada' : '');
    etFase.textContent = tele.fase != null && tele.fase !== '' ? `fase: ${tele.fase}` : 'fase: —';
    definir('t', fmtTempo(tele.t_s));
    const vw = tele.vento_m_s;
    definir('vento', Array.isArray(vw) ? Math.hypot(vw[0] || 0, vw[1] || 0, vw[2] || 0) : undefined, 1);

    // voo
    const eu = tele.euler || {};
    desenharHorizonte(ctxHor, D_HOR, eu.phi, eu.theta);
    definir('phi', eu.phi * GRAU, 1);
    definir('theta', eu.theta * GRAU, 1);
    // rumo de bússola: ψ > 0 é nariz para a esquerda, então rumo = −ψ em 0..360°
    definir('rumo', finito(eu.psi) ? ((-eu.psi * GRAU) % 360 + 360) % 360 : undefined, 0);
    const n = tele.fator_carga_n;
    definir('n', n, 2, finito(n) && (n > 2 || n < 0) ? 'pnl-aviso' : '');
    definir('vz', tele.vz_m_s, 1);
    definir('alt', tele.altitude_m, 1);
    definir('agl', tele.h_agl_m, 1);
    definir('Var', tele.V_ar_m_s * kmh, 0);
    definir('Vsolo', tele.V_solo_m_s * kmh, 0);
    const estolada = pegar(tele, 'aero', 'estolada') === true;
    definir('alfa', tele.alfa_rad * GRAU, 1, estolada ? 'pnl-alerta' : '');
    definir('beta', tele.beta_rad * GRAU, 1);

    // motores
    const rot = Array.isArray(tele.rotores) ? tele.rotores : [];
    let somaBraco = 0, nBraco = 0;
    for (let i = 0; i < 4; i++) {
      const r = rot[i] || {};
      const m = motores[i];
      const P = (r.P_eixo_W ?? r.P_eletrica_W) / 1000;
      m.kw.textContent = fmt(P, 0);
      m.ench.style.width = finito(P) ? Math.min(100, Math.max(0, 100 * P / ESCALA_MOTOR_kW)) + '%' : '0%';
      const cl = r.falho ? ' pnl-falho' : r.saturado ? ' pnl-saturado' : '';
      m.linha.className = 'pnl-motor' + cl;
      m.estado.textContent = r.falho ? 'FALHO' : r.saturado ? 'SAT' : '';
      m.delta.textContent = fmt(r.delta_rad * GRAU, 0) + '°';
      if (finito(r.abertura_braco)) { somaBraco += r.abertura_braco; nBraco++; }
    }
    txtPtot.innerHTML = '';
    txtPtot.append(el('b', null, fmt(tele.P_total_eletrica_W / 1000, 0)), ' kW');

    // bateria
    const b = tele.bateria || {};
    const soc = b.soc * 100;
    definir('soc', soc, 1, finito(soc) && soc < 15 ? 'pnl-alerta' : finito(soc) && soc < 25 ? 'pnl-aviso' : '');
    definir('Tbat', b.T_C, 1, finito(b.T_C) && b.T_C > T_alerta_C ? 'pnl-alerta pnl-piscar' : '');
    definir('Eus', b.energia_usada_kWh, 2);
    definir('Eres', b.energia_restante_util_kWh, 2);
    definir('V', b.V_V, 0);
    definir('I', b.I_A, 0);
    definir('C', b.C_taxa, 2, finito(b.C_taxa) && b.C_taxa > C_max ? 'pnl-alerta pnl-piscar'
      : finito(b.C_taxa) && b.C_taxa > 0.85 * C_max ? 'pnl-aviso' : '');
    definir('lim', b.limitada == null ? '—' : b.limitada ? 'SIM' : 'não', 0, b.limitada ? 'pnl-alerta' : '');

    // asa
    const abAsa = tele.abertura_asa;
    const margem = pegar(tele, 'aero', 'margem_estol');
    if (finito(abAsa) && abAsa < 0.05) {
      estolEnch.style.width = '0%';
      estolTxt.textContent = 'asa recolhida';
    } else if (finito(margem)) {
      const f = Math.min(1, Math.max(0, margem));
      // verde (margem ≥ 50%) → âmbar → vermelho (0%)
      const matiz = 120 * Math.min(1, f / 0.5);
      estolEnch.style.width = (100 * f) + '%';
      estolEnch.style.background = `hsl(${matiz.toFixed(0)}, 65%, 45%)`;
      estolTxt.textContent = estolada ? 'ESTOL' : `${fmt(margem * 100, 0)} %`;
    } else {
      estolEnch.style.width = '0%';
      estolTxt.textContent = estolada ? 'ESTOL' : '—';
    }
    estolTxt.className = 'pnl-estol-texto' + (estolada ? ' pnl-piscar' : '');
    estol.style.background = estolada ? 'rgba(255,107,97,0.45)' : '';
    definir('CL', pegar(tele, 'aero', 'CL_asa'), 2);
    definir('flap', tele.flap_rad * GRAU, 0);
    definir('abAsa', abAsa * 100, 0);
    definir('abBraco', nBraco ? 100 * somaBraco / nBraco : undefined, 0);

    // gráficos
    const tAgora = finito(tele.t_s) ? tele.t_s : 0;
    for (const g of graficos) g.desenhar(tAgora);
  }

  function atualizar(tele) {
    if (destruido || !tele) return;
    const t = tele.t_s;
    // amostragem dos gráficos por tempo de simulação (independe da taxa de chamada)
    if (finito(t)) {
      if (t < tUltimaAmostra - 1e-9) {           // simulação reiniciada: limpa histórico
        for (const g of graficos) g.limpar();
        tUltimaAmostra = -Infinity;
      }
      if (t - tUltimaAmostra >= PERIODO_AMOSTRA_S - 1e-9) {
        for (const g of graficos) g.amostrar(t, tele);
        tUltimaAmostra = t;
      }
    }
    ultimaTele = tele;
    if (!visivel) return;
    // desenho limitado a ~15 Hz
    const agora = performance.now();
    if (agora - ultimoDesenho >= PERIODO_DESENHO_MS) {
      ultimoDesenho = agora;
      desenhar();
    } else {
      pendente = true;
    }
  }

  function registrarEvento(texto) {
    if (destruido) return;
    eventos.unshift({ t: ultimaTele?.t_s, texto: String(texto) });
    if (eventos.length > 6) eventos.length = 6;
    desenharEventos();
  }

  function alternar() {
    visivel = !visivel;
    raiz.classList.toggle('pnl-oculto', !visivel);
    if (visivel && (pendente || ultimaTele)) desenhar();
    return visivel;
  }

  const aoTeclar = (ev) => {
    if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const alvo = ev.target;
    if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA')) return;
    if (ev.key === 'h' || ev.key === 'H') alternar();
  };
  if (opcoes.teclaH !== false) window.addEventListener('keydown', aoTeclar);

  const api = {
    atualizar,
    registrarEvento,
    alternarVisivel: alternar,
    destruir() {
      destruido = true;
      window.removeEventListener('keydown', aoTeclar);
      raiz.remove();
      instancias.delete(api);
    },
  };
  instancias.add(api);
  desenhar(); // estado inicial com "—"
  return api;
}
