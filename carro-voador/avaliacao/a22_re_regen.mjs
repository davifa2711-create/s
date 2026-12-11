// Agente 22 — carro andando para trás (v = −10 m/s) com acelerador para frente: o motor de roda freia
// girando ao contrário (P_mec < 0). Verifica o sinal/eficiência da potência elétrica (rodas.js, P_el = P_mec/η).
import { Simulacao, COMANDO_NEUTRO } from '../src/sim/veiculo.js';
import { carregarProjeto } from './a22_util.mjs';
const p = carregarProjeto();
const s = new Simulacao(p, {});
s.estado.vel[0] = -10;
s.comandos = { ...COMANDO_NEUTRO(), acelerador: 0.5 };
let Emec = 0, Eel = 0;
for (let i = 0; i < 240 * 3; i++) {
  s.passo();
  const rr = s._ultimoRes.resRodas;
  Emec += rr.P_mec_motores_W * s.dt; Eel += rr.P_eletrica_W * s.dt;
  if (i % 120 === 0) console.log(`t=${s.t.toFixed(2)} vx=${s.estado.vel[0].toFixed(2)} Ω_tras=${rr.rodas[2].Omega_rad_s.toFixed(1)} P_mec=${(rr.P_mec_motores_W / 1000).toFixed(2)} kW P_el=${(rr.P_eletrica_W / 1000).toFixed(2)} kW`);
}
console.log(`energia mecânica dos motores ${(Emec / 1000).toFixed(1)} kJ, elétrica ${(Eel / 1000).toFixed(1)} kJ, razão el/mec = ${(Eel / Emec).toFixed(3)} (η=${p.estrada.motores_roda.eta}; esperado η se regenerando, nunca 1/η)`);
