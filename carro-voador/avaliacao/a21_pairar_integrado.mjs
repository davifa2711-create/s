// Agente 21 — potência de pairar na simulação INTEGRADA com o piloto automático (inclui download da esteira no corpo
// e o limite da bateria). Compara com a referência 365 kW. Uso: node avaliacao/a21_pairar_integrado.mjs
import { readFileSync } from 'node:fs';
import { criarSimulacao } from '../src/sim/cenarios.js';
const p = JSON.parse(readFileSync(new URL('../projeto.json', import.meta.url), 'utf8'));
for (const soc of [0.9, 0.5]) {
  const s = criarSimulacao({ projeto: p, estadoInicial: { pairando: 30 }, soc_inicial: soc, fases: [{ tipo: 'pairar', duracao_s: 20 }] });
  const acc = { P: 0, Prot: 0, Fa: 0, T: 0, n: 0, sat: 0, C: 0 };
  s.rodar(20, (t, sim) => {
    if (t.t_s < 8) return;
    const R = sim._ultimoRes;
    acc.P += t.P_total_eletrica_W; acc.Prot += t.P_rotores_eletrica_W; acc.Fa += R.resAero.F[1];
    acc.T += t.rotores.reduce((a, r) => a + r.T_N, 0); acc.C += t.bateria.C_taxa;
    if (t.rotores.some((r) => r.saturado)) acc.sat++;
    acc.n++;
  });
  const n = acc.n;
  console.log(`SoC ${soc}: P_total=${(acc.P / n / 1e3).toFixed(1)} kW, P_rotores=${(acc.Prot / n / 1e3).toFixed(1)} kW (ref 365,4), ` +
    `ΣT=${(acc.T / n).toFixed(0)} N (W=${(p.massa.mtow_kg * 9.81).toFixed(0)}), F_aero_y=${(acc.Fa / n).toFixed(0)} N, C=${(acc.C / n).toFixed(2)}, ` +
    `passos saturados ${acc.sat}/${n}, h=${s.tele.h_agl_m.toFixed(1)} m, vz=${s.tele.vz_m_s.toFixed(2)}`);
}
