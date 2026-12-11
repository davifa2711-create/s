// Utilidades para os agentes de teste (só Node). Dono: agente principal.
//   carregarProjeto()              lê PROJETO=caminho (env) ou projeto.json
//   criarSimulacao(op)             Simulacao com PilotoAutomatico se op.fases existir
//   salvarResultados(nome, obj)    grava resultados/<versao>/<nome>.json (versao 'original' grava em resultados/)
//   salvarGrafico(nome, spec)      grava SVG ao lado e devolve o caminho relativo à raiz do projeto
//   VENTOS                         casos de vento padronizados para repetir os testes
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Simulacao } from './veiculo.js';
import { PilotoAutomatico } from '../controle/piloto.js';
import { graficoSVG } from '../util/grafico_svg.js';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export function carregarProjeto(caminho = process.env.PROJETO) {
  const c = caminho ? (caminho.startsWith('/') ? caminho : join(RAIZ, caminho)) : join(RAIZ, 'projeto.json');
  return JSON.parse(readFileSync(c, 'utf8'));
}

/** Casos de vento usados por todos os testes (m/s). Lateral = vento ao longo de +Z do mundo. */
export const VENTOS = [
  { nome: 'calmo', medio_m_s: [0, 0, 0], W20_m_s: 0 },
  { nome: 'lateral 5 m/s + turbulência leve', medio_m_s: [0, 0, 5], W20_m_s: 7.7 },
  { nome: 'lateral 10 m/s + turbulência moderada', medio_m_s: [0, 0, 10], W20_m_s: 15.4 },
];

/**
 * op = { projeto, fases?, semente?, vento?, altitude_base_m?, carga?, estadoInicial?, terreno?, soc_inicial? }
 */
export function criarSimulacao(op = {}) {
  const projeto = op.projeto || carregarProjeto();
  const sim0 = new Simulacao(projeto, { ...op, piloto: null });
  const piloto = op.fases ? new PilotoAutomatico(projeto, sim0.mi, op.fases) : op.piloto || null;
  if (!piloto) return sim0;
  return new Simulacao(projeto, { ...op, piloto });
}

function pastaResultados(projeto) {
  const v = projeto?.versao || 'original';
  const p = v === 'original' ? join(RAIZ, 'resultados') : join(RAIZ, 'resultados', v);
  mkdirSync(p, { recursive: true });
  return p;
}

export function salvarResultados(nome, obj, projeto) {
  const p = join(pastaResultados(projeto), `${nome}.json`);
  writeFileSync(p, JSON.stringify(obj, null, 2));
  return relative(RAIZ, p);
}

export function salvarGrafico(nome, spec, projeto) {
  const p = join(pastaResultados(projeto), `${nome}.svg`);
  writeFileSync(p, graficoSVG(spec));
  return relative(RAIZ, p);
}

/** Série do registro (10 Hz) como {x, y} para o gráfico. */
export const serie = (sim, campo, nome = campo, fator = 1) => ({
  nome, x: sim.registro.t, y: (sim.registro[campo] || []).map((v) => v * fator),
});
