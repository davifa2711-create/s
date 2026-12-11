// Gráfico de linhas em SVG estático (para o RELATORIO.md e para resultados/).
// Um eixo Y só; várias séries com cores categóricas em ordem fixa; legenda + rótulo direto no fim de cada linha
// (até 4 séries); grade discreta; linhas horizontais de referência opcionais (ex.: "esperado 365 kW").
// Uso:
//   graficoSVG({ titulo, x: { rotulo }, y: { rotulo, min?, max? },
//                series: [{ nome, x: [...], y: [...] }], referencias: [{ y, rotulo }] }) -> string SVG

const CORES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const TXT = '#191919', TXT2 = '#666666', GRADE = '#e6e6e6', EIXO = '#9c9c9c';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function passoBonito(faixa, n = 5) {
  const bruto = faixa / n;
  const p10 = 10 ** Math.floor(Math.log10(bruto));
  const f = bruto / p10;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p10;
}
function fmt(v) {
  const a = Math.abs(v);
  if (a === 0) return '0';
  if (a >= 1e4 || a < 1e-2) return v.toExponential(1);
  return Number(v.toPrecision(4)).toLocaleString('pt-BR');
}

export function graficoSVG({ titulo = '', x = {}, y = {}, series = [], referencias = [], largura = 760, altura = 360 }) {
  const m = { e: 64, d: 150, t: 40, b: 48 };
  const W = largura - m.e - m.d, H = altura - m.t - m.b;
  let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
  for (const s of series) for (let i = 0; i < s.x.length; i++) {
    const xv = s.x[i], yv = s.y[i];
    if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue;
    xmin = Math.min(xmin, xv); xmax = Math.max(xmax, xv); ymin = Math.min(ymin, yv); ymax = Math.max(ymax, yv);
  }
  for (const r of referencias) { ymin = Math.min(ymin, r.y); ymax = Math.max(ymax, r.y); }
  if (!Number.isFinite(xmin)) { xmin = 0; xmax = 1; ymin = 0; ymax = 1; }
  if (y.min !== undefined) ymin = y.min;
  if (y.max !== undefined) ymax = y.max;
  if (ymax - ymin < 1e-9) { ymax += 1; ymin -= 1; }
  if (xmax - xmin < 1e-9) xmax = xmin + 1;
  const py = passoBonito(ymax - ymin);
  ymin = Math.floor(ymin / py) * py; ymax = Math.ceil(ymax / py) * py;
  const px = passoBonito(xmax - xmin, 6);
  const sx = (v) => m.e + ((v - xmin) / (xmax - xmin)) * W;
  const sy = (v) => m.t + H - ((v - ymin) / (ymax - ymin)) * H;

  const o = [];
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${largura}" height="${altura}" viewBox="0 0 ${largura} ${altura}" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="12">`);
  o.push(`<rect width="100%" height="100%" fill="#ffffff"/>`);
  o.push(`<text x="${m.e}" y="22" fill="${TXT}" font-size="14" font-weight="600">${esc(titulo)}</text>`);
  for (let v = ymin; v <= ymax + py * 1e-6; v += py) {
    o.push(`<line x1="${m.e}" x2="${m.e + W}" y1="${sy(v)}" y2="${sy(v)}" stroke="${GRADE}" stroke-width="1"/>`);
    o.push(`<text x="${m.e - 6}" y="${sy(v) + 4}" text-anchor="end" fill="${TXT2}">${fmt(v)}</text>`);
  }
  for (let v = Math.ceil(xmin / px) * px; v <= xmax + px * 1e-6; v += px) {
    o.push(`<line x1="${sx(v)}" x2="${sx(v)}" y1="${m.t + H}" y2="${m.t + H + 4}" stroke="${EIXO}"/>`);
    o.push(`<text x="${sx(v)}" y="${m.t + H + 18}" text-anchor="middle" fill="${TXT2}">${fmt(v)}</text>`);
  }
  o.push(`<line x1="${m.e}" x2="${m.e + W}" y1="${m.t + H}" y2="${m.t + H}" stroke="${EIXO}"/>`);
  o.push(`<text x="${m.e + W / 2}" y="${altura - 8}" text-anchor="middle" fill="${TXT2}">${esc(x.rotulo || '')}</text>`);
  o.push(`<text transform="translate(16 ${m.t + H / 2}) rotate(-90)" text-anchor="middle" fill="${TXT2}">${esc(y.rotulo || '')}</text>`);
  for (const r of referencias) {
    o.push(`<line x1="${m.e}" x2="${m.e + W}" y1="${sy(r.y)}" y2="${sy(r.y)}" stroke="${TXT2}" stroke-width="1.5" stroke-dasharray="6 4"/>`);
    o.push(`<text x="${m.e + W - 4}" y="${sy(r.y) - 5}" text-anchor="end" fill="${TXT}">${esc(r.rotulo || '')}</text>`);
  }
  const fins = [];
  series.forEach((s, k) => {
    const cor = CORES[k % CORES.length];
    let d = '';
    let ultimo = null;
    for (let i = 0; i < s.x.length; i++) {
      if (!Number.isFinite(s.x[i]) || !Number.isFinite(s.y[i])) { continue; }
      const yv = Math.min(Math.max(s.y[i], ymin), ymax);
      d += `${d ? 'L' : 'M'}${sx(s.x[i]).toFixed(1)} ${sy(yv).toFixed(1)}`;
      ultimo = [sx(s.x[i]), sy(yv)];
    }
    o.push(`<path d="${d}" fill="none" stroke="${cor}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
    if (ultimo) fins.push({ y: ultimo[1], nome: s.nome, cor });
  });
  // Legenda à direita (sempre que houver ≥ 2 séries), com marcador da cor + texto em tinta de texto.
  if (series.length >= 2) {
    fins.sort((a, b) => a.y - b.y);
    let yl = m.t + 4;
    for (const f of fins) {
      const yy = Math.max(yl, Math.min(f.y, m.t + H));
      o.push(`<line x1="${m.e + W + 8}" x2="${m.e + W + 22}" y1="${yy}" y2="${yy}" stroke="${f.cor}" stroke-width="3" stroke-linecap="round"/>`);
      o.push(`<text x="${m.e + W + 26}" y="${yy + 4}" fill="${TXT}">${esc(f.nome)}</text>`);
      yl = yy + 16;
    }
  }
  o.push('</svg>');
  return o.join('\n');
}
