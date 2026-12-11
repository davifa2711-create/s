// Agente 23 — avalia um projeto com a simulação real. Uso:
//   node avaliacao/a23_avaliar.mjs [projeto.json|projeto_corrigido.json] [--rapido] [--json saida.json]
import { writeFileSync } from 'node:fs';
import { calcularMassaInercia } from '../src/fisica/inercia.js';
import {
  ler, medirPairar, empuxoMaximo, aeroCruzeiro, margemEstaticaAlfa, potenciaCruzeiro, missaoBateria, potenciaBateria, estrada,
} from './a23_util.mjs';

const args = process.argv.slice(2);
const arq = args.find((a) => a.endsWith('.json') && args[args.indexOf(a) - 1] !== '--json') || 'projeto.json';
const p = ler(arq);
const rapido = args.includes('--rapido');
const mi = calcularMassaInercia(p);
const V = p.missao_referencia.V_cruzeiro_m_s;
const out = { projeto: arq, versao: p.versao, massa_kg: mi.massa_kg, cg_O_m: mi.cg_O_m };

const h = medirPairar(p, { soc: 0.9, semLimiteBateria: true });
out.pairar = h;
const hb = medirPairar(p, { soc: 0.9 });
out.pairar_bateria_real = hb;
const Pb = potenciaBateria(p);
out.P_bateria_max_W = Pb;
out.empuxo = empuxoMaximo(p, { download_fracao: h.download_fracao, P_bat_W: Pb[0.2] });
const ac = aeroCruzeiro(p, V);
out.cruzeiro = { ...ac, ...potenciaCruzeiro(p, ac) };
out.margem_estatica_alfa3_V50 = margemEstaticaAlfa(p, 50, 3 * Math.PI / 180);
// varredura de velocidade: energia elétrica por km (rotores + auxiliares)
out.varredura = [];
for (const Vv of [40, 42.5, 45, 47.5, 50, 52.5, 55.6, 60]) {
  const a = aeroCruzeiro(p, Vv), pc = potenciaCruzeiro(p, a);
  out.varredura.push({ V_m_s: Vv, D_N: +a.D_N.toFixed(0), P_el_kW: +(pc.P_el_W / 1e3).toFixed(1), Wh_km: +((pc.P_el_W + p.bateria.P_auxiliares_W) / Vv / 3.6).toFixed(0), margem: +a.margem_estatica.toFixed(3), CL: +a.CL_asa.toFixed(3) });
}
out.missao = missaoBateria(p, h.P_rot_el_W, out.cruzeiro.P_el_W);
if (!rapido) out.estrada = estrada(p);

const f = (x, d = 1) => (typeof x === 'number' ? x.toFixed(d) : String(x));
console.log(`== ${arq} (${p.versao}) massa ${f(mi.massa_kg)} kg, CG x ${f(mi.cg_O_m[0], 3)} y ${f(mi.cg_O_m[1], 3)}`);
console.log(`pairar (sim, sem limite de bateria): a_y ${f(h.a_y, 3)}, P_rot ${f(h.P_rot_el_W / 1e3)} kW, P_total ${f(h.P_total_W / 1e3)} kW, ΣT ${f(h.somaT_N, 0)} N (W ${f(h.W_N, 0)}), F_aero_y ${f(h.F_aero_y_N, 0)} N (corpo ${f(h.F_corpo_y_N, 0)}) = ${f(100 * h.download_fracao)} % W, C ${f(h.C_taxa, 2)}, saturados ${h.passos_saturados}/${h.passos}, P_eixo máx/rotor ${f(h.P_eixo_max_rotor_W / 1e3)} kW`);
console.log(`pairar com a bateria real (SoC 0,9): a_y ${f(hb.a_y, 2)} m/s², P_rot ${f(hb.P_rot_el_W / 1e3)} kW, saturados ${hb.passos_saturados}/${hb.passos}`);
console.log(`bateria P_max [kW]: ${Object.entries(Pb).map(([s, v]) => `${s}: ${f(v / 1e3)}`).join(', ')}`);
console.log(`T/W ${f(out.empuxo.T_sobre_W, 3)}, efetivo c/ download ${f(out.empuxo.T_sobre_W_efetivo, 3)}, limitado pela bateria em SoC 0,2 ${f(out.empuxo.T_sobre_W_bateria, 3)}; carga do motor em pairar ${f(out.empuxo.carga_motor_pairar, 2)}`);
const c = out.cruzeiro;
console.log(`cruzeiro ${f(V, 1)} m/s: D ${f(c.D_N, 0)} N, L/D ${f(c.L_sobre_D, 2)}, CD0eq ${f(c.CD0_equivalente, 4)} (CdA ${f(c.CdA_parasita_m2, 3)} m²), α ${f(c.alfa_graus, 2)}°, prof ${f(c.profundor_graus, 2)}°, P_el ${f(c.P_el_W / 1e3)} kW (η_h ${f(c.eta_helice, 3)}, η_m ${f(c.eta_motor, 3)})`);
console.log(`margem estática: cruzeiro ${f(100 * c.margem_estatica)} % c, α=3°/50 m/s ${f(100 * out.margem_estatica_alfa3_V50)} % c; My(β=0,05) ${f(c.My_beta005_Nm, 0)} N·m (corpo ${f(c.My_corpo_beta005_Nm, 0)}, deriva ${f(c.My_deriva_beta005_Nm, 0)})`);
console.table(out.varredura);
const m = out.missao;
console.log(`missão (bateria real): ${f(m.energia_missao_kWh, 2)} kWh de ${f(m.energia_util_total_kWh, 2)} úteis; reserva ${f(100 * m.reserva_fracao)} % da missão; SoC final ${f(m.soc_final, 3)}; T ${f(m.T_final_C)} °C; não entregue ${f(m.energia_nao_entregue_kWh, 3)} kWh (falta máx ${f(m.falta_max_kW)} kW); P_disp mín no pairar ${f(m.P_disp_min_no_pairar_kW)} kW`);
if (out.estrada) console.log(`estrada: 0–100 ${f(out.estrada.t_0_100_s, 2)} s, consumo ${f(out.estrada.consumo_rodas_Wh_km, 0)} Wh/km (só rodas)`);
const j = args.indexOf('--json');
if (j >= 0) writeFileSync(args[j + 1], JSON.stringify(out, null, 2));
