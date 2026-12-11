// Gera resultados/RESUMO_RESULTADOS.md a partir de TODOS os JSONs de resultados (sem cópia manual de números).
// Uso: node avaliacao/resumo_resultados.mjs
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const RAIZ = new URL('..', import.meta.url).pathname;
const RES = join(RAIZ, 'resultados');
const VERSOES = [['original', RES], ['diag_bateria_folgada', join(RES, 'diag_bateria_folgada')], ['corrigido', join(RES, 'corrigido')]];

const fmt = (v) => {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : (Math.abs(v) >= 100 ? v.toFixed(1) : v.toPrecision(3));
  if (typeof v === 'boolean') return v ? 'sim' : 'não';
  if (Array.isArray(v)) return v.length > 6 ? `[${v.length} itens]` : `[${v.map(fmt).join(', ')}]`;
  if (typeof v === 'object') return '{…}';
  return String(v).replace(/\|/g, '/').slice(0, 80);
};

function medidoCompacto(m, max = 10) {
  if (!m || typeof m !== 'object') return fmt(m);
  const pares = Object.entries(m).filter(([, v]) => v !== null && v !== undefined && typeof v !== 'object').slice(0, max);
  return pares.map(([k, v]) => `${k}=${fmt(v)}`).join('; ');
}

const linhas = ['# Resumo automático de todos os resultados', '',
  'Gerado por `node avaliacao/resumo_resultados.mjs` a partir dos arquivos `resultados/**/a*.json` (execuções reais, sementes registradas).', ''];
for (const [versao, pasta] of VERSOES) {
  if (!existsSync(pasta)) continue;
  const arqs = readdirSync(pasta).filter((f) => /^a\d\d_.*\.json$/.test(f)).sort();
  linhas.push(`## Versão: ${versao}`, '');
  for (const a of arqs) {
    const r = JSON.parse(readFileSync(join(pasta, a), 'utf8'));
    const testes = r.testes || [];
    const ok = testes.filter((t) => t.aprovado === true).length;
    linhas.push(`### ${a} — agente ${r.agente ?? '?'} — semente ${r.semente ?? '?'} — ${ok}/${testes.length} aprovados`, '');
    linhas.push('| id | nome | aprovado | medido (principais) |', '|---|---|---|---|');
    for (const t of testes) linhas.push(`| ${t.id} | ${fmt(t.nome)} | ${t.aprovado === true ? '✅' : t.aprovado === false ? '❌' : '—'} | ${medidoCompacto(t.medido)} |`);
    linhas.push('');
  }
}
writeFileSync(join(RES, 'RESUMO_RESULTADOS.md'), linhas.join('\n'));
console.log('ok', linhas.length, 'linhas');
