// Agente 23 — falha de UM dos dois motores do rotor 1 em pairar (nível do mar, fora do solo, comandos fixos).
// Uso: node avaliacao/a23_falha_parcial.mjs [projeto ...]   (SoC 0,9 e SoC do fim da missão, 0,25)
import { ler, medirFalhaParcialSim, potenciaBateria } from './a23_util.mjs';
const arqs = process.argv.slice(2).length ? process.argv.slice(2) : ['projeto_corrigido.json'];
const f = (x, d = 1) => x.toFixed(d);
for (const arq of arqs) {
  const p = ler(arq);
  for (const soc of [0.9, 0.25]) {
    const r = medirFalhaParcialSim(p, { soc }); const a = r.analise, mx = r.maximo, eq = r.equilibrio;
    console.log(`== ${arq} SoC ${soc}: motores/rotor ${a.motores_por_rotor}, teto rotor falho ${f(a.P_teto_rotor_falho_W / 1e3)} kW; ` +
      `análise: T_meio ${f(a.T_meio_N, 0)} N, T_cheio ${f(a.T_cheio_N, 0)} N, margem ${f(a.margem_empuxo, 3)}, P_el máx ${f(a.P_el_maximo_W / 1e3)} kW, P_el equilíbrio ${f(a.P_el_equilibrio_W / 1e3)} kW, ΔQ guinada ${f(a.desequilibrio_guinada_Nm, 0)} N·m`);
    console.log(`   sim máximo: a_y ${f(mx.a_y, 3)} m/s² → margem ${f(mx.margem_empuxo, 3)}, T [${mx.T_N.map((x) => f(x, 0))}] N, P_total ${f(mx.P_total_W / 1e3)} kW, bateria limitada ${mx.passos_bateria_limitada}/${mx.passos}; P_bat máx no SoC ${f(potenciaBateria(p, [soc])[soc] / 1e3)} kW`);
    console.log(`   sim equilíbrio: T [${eq.T_N.map((x) => f(x, 0))}] N, P_total ${f(eq.P_total_W / 1e3)} kW, saturados [${eq.passos_saturados}], θ/φ [${eq.theta_phi_graus.map((x) => f(x, 2))}]°, ω_y ${f(eq.omega_y_final, 3)} rad/s (guinada livre)`);
  }
}
