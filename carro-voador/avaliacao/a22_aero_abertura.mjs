// Agente 22 — asa abrindo/fechando: downwash na cauda ε = 2·CL/(π·AR_ef)·φ com AR_ef = AR·abertura
// fica enorme para abertura pequena, e há um salto em abertura = 1e-3 (asa ignorada abaixo disso).
import { Aerodinamica } from '../src/aero/aerodinamica.js';
import { calcularMassaInercia } from '../src/fisica/inercia.js';
import { carregarProjeto } from './a22_util.mjs';
const p = carregarProjeto();
const aero = new Aerodinamica(p, calcularMassaInercia(p).cg_O_m);
const V = 40, a = 5 * Math.PI / 180;
const w = [-V * Math.cos(a), V * Math.sin(a), 0];
console.log('abertura | L_N | Mz_N·m (arfagem) | downwash_rad | Mz_empenagem_H_N·m');
for (const ab of [0, 0.0009, 0.0011, 0.003, 0.01, 0.03, 0.1, 0.3, 0.6, 1]) {
  const r = aero.calcular({ w_ar: () => w, rho: 1.225, u_ar_cg: w.map((x) => -x), abertura_asa: ab, h_solo_m: Infinity });
  console.log(`${String(ab).padEnd(7)} | ${r.L_N.toFixed(0).padStart(6)} | ${r.M[2].toFixed(0).padStart(7)} | ${r.downwash_rad.toFixed(3)} | ${r.componentes.empenagem_horizontal.M[2].toFixed(0)}`);
}
