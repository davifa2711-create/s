// Testes de unidade da bateria (agente 5). Rodar: node --test src/bateria/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Bateria } from './bateria.js';

const projeto = JSON.parse(fs.readFileSync(new URL('../../projeto.json', import.meta.url)));
const dt = projeto.simulacao.dt_s; // 1/240 s
const b0 = projeto.bateria;

/** Roda a P constante [W] por t_s [s] (ou até `parar(r)`), devolvendo amostras. */
function rodar(bat, P_W, t_s, parar = () => false) {
  const n = Math.round(t_s / dt);
  let r = null;
  const amostras = [];
  for (let i = 1; i <= n; i++) {
    r = bat.passo(dt, P_W);
    if (i % 240 === 0) amostras.push({ t: i * dt, ...r });
    if (parar(r)) return { r, t: i * dt, amostras };
  }
  return { r, t: n * dt, amostras };
}

test('capacidade, tensão nominal e energia total da curva OCV', (t) => {
  const b = new Bateria(projeto);
  const Ah_esp = b0.capacidade_instalada_kWh * 1000 / (b0.celulas_serie * b0.celula_V_nominal);
  assert.ok(Math.abs(b.capacidade_Ah - Ah_esp) < 1e-9);
  assert.ok(Math.abs(b.capacidade_Ah - 64.93) < 0.01);
  assert.ok(Math.abs(b.V_nominal_V - 700.8) < 1e-9);
  const Etot_kWh = b.energiaEntre_J(1, 0) / 3.6e6;
  assert.ok(Math.abs(Etot_kWh - 45.5) < 1e-6, `E 0–100% = ${Etot_kWh}`);
  // Extremos da curva preservados: 3,0 V e 4,2 V por célula
  assert.ok(Math.abs(b.ocv(0) - 3.0 * 192) < 1e-9 && Math.abs(b.ocv(1) - 4.2 * 192) < 1e-9);
  // Monotônica
  for (let s = 0; s < 1; s += 0.01) assert.ok(b.ocv(s + 0.01) > b.ocv(s));
  t.diagnostic(`Ah = ${b.capacidade_Ah.toFixed(3)}, V_nom = ${b.V_nominal_V} V, 8C = ${b.I_max_desc_A.toFixed(1)} A, ` +
    `E(0–100%) = ${Etot_kWh.toFixed(3)} kWh, deslocamento OCV = ${(b.deslocamentoOCV_V * 1000).toFixed(1)} mV/célula`);
  for (const s of [1, 0.9, 0.7, 0.5, 0.3, 0.15, 0.1, 0.05, 0]) {
    const L = new Bateria(projeto, { soc_inicial: s }).limites();
    t.diagnostic(`SoC ${s}: OCV ${L.E.toFixed(1)} V, R ${(L.R * 1000).toFixed(1)} mΩ, P_max ${(L.P_desc / 1e3).toFixed(1)} kW (${L.motivo}), P_regen_max ${(L.P_reg / 1e3).toFixed(1)} kW`);
  }
});

test('energia útil entre SoC 0,9 e 0,1 a baixa potência ≈ 36,4 kWh', (t) => {
  const b = new Bateria(projeto, { soc_inicial: 0.9 });
  const E_ocv_kWh = b.energiaEntre_J(0.9, 0.1) / 3.6e6;
  // Descarga real a 2 kW (≈0,04C) até SoC 0,1, medida no terminal
  const { r } = rodar(b, 2000, 1e6, (r) => r.soc <= 0.1);
  const E_term_kWh = b.energiaUsada_J / 3.6e6;
  t.diagnostic(`E útil (OCV, P→0) = ${E_ocv_kWh.toFixed(3)} kWh; a 2 kW no terminal = ${E_term_kWh.toFixed(3)} kWh; ` +
    `perdas = ${(b.perdas_J / 3.6e6 * 1000).toFixed(1)} Wh; SoC final ${r.soc.toFixed(4)}`);
  assert.ok(Math.abs(E_ocv_kWh - 36.4) < 0.1);
  assert.ok(Math.abs(E_term_kWh - 36.4) < 0.15);
  assert.ok(Math.abs(b.energiaRestanteUtil_J) < 2000); // ~0 ao chegar ao soc_minimo
});

test('descarga a 365 kW constante: corrente em C, limite de 8C e esgotamento', (t) => {
  const b = new Bateria(projeto);
  let r1 = null, lim = null, meio = null, tres = null;
  const { r, t: tfim } = rodar(b, 365000, 3000, (r) => {
    r1 ??= { ...r };
    if (r.limitada && !lim) lim = { ...r, t: b.t_s };
    if (r.soc <= 0.5 && !meio) meio = { ...r, t: b.t_s };
    if (Math.abs(b.t_s - 180) < dt / 2) tres = { ...r };
    return r.esgotada;
  });
  t.diagnostic(`início: I = ${r1.I_A.toFixed(1)} A = ${r1.C_taxa.toFixed(2)}C, V = ${r1.V_terminal_V.toFixed(1)} V, perdas ${(r1.perdas_W / 1e3).toFixed(1)} kW`);
  t.diagnostic(`limita (8C) em t = ${lim.t.toFixed(1)} s, SoC ${lim.soc.toFixed(3)}, I = ${lim.I_A.toFixed(1)} A, P = ${(lim.P_fornecida_W / 1e3).toFixed(1)} kW, T = ${lim.T_C.toFixed(1)} °C`);
  t.diagnostic(`SoC 0,5 em t = ${meio.t.toFixed(1)} s: I = ${meio.C_taxa.toFixed(2)}C, P = ${(meio.P_fornecida_W / 1e3).toFixed(1)} kW (fator ${meio.fator.toFixed(3)})`);
  t.diagnostic(`t = 180 s: SoC ${tres.soc.toFixed(3)}, T ${tres.T_C.toFixed(1)} °C (ΔT ${(tres.T_C - 25).toFixed(1)} K), P ${(tres.P_fornecida_W / 1e3).toFixed(1)} kW`);
  t.diagnostic(`esgotada em t = ${tfim.toFixed(1)} s, SoC ${r.soc.toFixed(4)}, motivo ${r.motivo_limite}, T ${r.T_C.toFixed(1)} °C`);
  assert.ok(r1.C_taxa > 7 && r1.C_taxa < 8 && !r1.limitada);
  assert.ok(lim && lim.soc > 0.6 && lim.soc < 0.8, 'deve bater 8C antes de SoC 0,6');
  assert.ok(Math.abs(lim.C_taxa - 8) < 1e-6);
  assert.ok(meio.limitada && meio.C_taxa <= 8 + 1e-9);
  assert.ok(r.esgotada && r.soc <= 1e-9);
});

test('tempo máximo de pairar contínuo a 365 kW sem limitação', (t) => {
  for (const [soc, T] of [[0.9, 25], [1.0, 25], [0.9, 0]]) {
    const b = new Bateria(projeto, { soc_inicial: soc, T_inicial_C: T, T_ambiente_C: T });
    const { t: tl, r } = rodar(b, 365000, 3000, (r) => r.limitada);
    t.diagnostic(`SoC ${soc}, ${T} °C: 365 kW por ${tl.toFixed(1)} s até ${r.motivo_limite} (SoC ${r.soc.toFixed(3)})`);
    assert.ok(tl > 0);
    if (soc === 0.9 && T === 25) assert.ok(tl > 60 && tl < 120);
  }
});

test('80 kW constante (cruzeiro) por 9 min: aquecimento', (t) => {
  for (const T_amb of [15, 25, 35]) {
    const b = new Bateria(projeto, { T_inicial_C: 25, T_ambiente_C: T_amb });
    const { r } = rodar(b, 80000, 540);
    t.diagnostic(`amb ${T_amb} °C: T 25 → ${r.T_C.toFixed(2)} °C, I = ${r.I_A.toFixed(1)} A (${r.C_taxa.toFixed(2)}C), perdas ${(r.perdas_W).toFixed(0)} W, SoC ${r.soc.toFixed(3)}`);
    assert.ok(!r.limitada && Math.abs(r.P_fornecida_W - 80000) < 1e-6);
    assert.ok(r.T_C < 40);
  }
  // Isolada (hA = 0): ΔT = ∫I²R dt / (m·cp)
  const p2 = structuredClone(projeto); p2.bateria.hA_resfriamento_W_K = 0;
  const b = new Bateria(p2);
  rodar(b, 80000, 540);
  assert.ok(Math.abs((b.T_C - 25) - b.perdas_J / (b0.massa_kg * b0.cp_J_kgK)) < 1e-9);
});

test('pairar 3 min a 365 kW + cruzeiro 9 min a 80 kW: aquecimento da missão', (t) => {
  const b = new Bateria(projeto, { T_ambiente_C: 15 });
  b.fase = 'pairar'; const a = rodar(b, 365000, 180).r;
  b.fase = 'cruzeiro'; const c = rodar(b, 80000, 540).r;
  const f = b.energiaPorFase;
  t.diagnostic(`pairar 180 s: T ${a.T_C.toFixed(1)} °C, ${(f.pairar.energia_J / 3.6e6).toFixed(2)} kWh, ${f.pairar.Ah.toFixed(1)} Ah, P média ${(f.pairar.P_media_W / 1e3).toFixed(1)} kW, pico ${(f.pairar.P_pico_W / 1e3).toFixed(1)} kW`);
  t.diagnostic(`cruzeiro 540 s: T ${c.T_C.toFixed(1)} °C, ${(f.cruzeiro.energia_J / 3.6e6).toFixed(2)} kWh; SoC final ${c.soc.toFixed(3)}`);
  assert.ok(Math.abs(f.pairar.tempo_s - 180) < 1e-6 && Math.abs(f.cruzeiro.tempo_s - 540) < 1e-6);
  assert.ok(Math.abs(f.pairar.energia_J + f.cruzeiro.energia_J - b.energiaUsada_J) < 1);
});

test('conservação de energia: E_química = E_terminal + perdas, e coerente com a curva OCV', (t) => {
  const b = new Bateria(projeto);
  const soc0 = b.soc, T0 = b.T_K;
  // Perfil misto: descarga forte, cruzeiro, regeneração, repouso
  rodar(b, 365000, 120); rodar(b, 80000, 300); rodar(b, -60000, 30); rodar(b, 0, 60); rodar(b, 200000, 60);
  const erro1 = Math.abs(b.energiaQuimica_J - (b.energiaTerminal_J + b.perdas_J)) / b.energiaQuimica_J;
  // Independente: energia química pela integral da curva OCV entre SoC inicial e final
  const E_curva = b.energiaEntre_J(soc0, b.soc);
  const erro2 = Math.abs(b.energiaQuimica_J - E_curva) / E_curva;
  // Térmico: m·cp·ΔT = perdas − calor dissipado
  const erro3 = Math.abs(b.mcp_J_K * (b.T_K - T0) - (b.perdas_J - b.calorDissipado_J)) / b.perdas_J;
  // Carga: Q·ΔSoC = ∫I dt
  const erro4 = Math.abs(b.Q_C * (soc0 - b.soc) - b.carga_C) / b.carga_C;
  t.diagnostic(`E_quim ${(b.energiaQuimica_J / 3.6e6).toFixed(4)} kWh = E_term ${(b.energiaTerminal_J / 3.6e6).toFixed(4)} + perdas ${(b.perdas_J / 3.6e6).toFixed(4)}; ` +
    `erros: balanço ${erro1.toExponential(2)}, curva OCV ${erro2.toExponential(2)}, térmico ${erro3.toExponential(2)}, Coulomb ${erro4.toExponential(2)}`);
  assert.ok(erro1 < 1e-3 && erro2 < 1e-3 && erro3 < 1e-3 && erro4 < 1e-3);
});

test('regeneração: recarga, limite de 2C e de tensão máxima', (t) => {
  const b = new Bateria(projeto, { soc_inicial: 0.5 });
  const r = b.passo(dt, -50000);
  assert.ok(r.I_A < 0 && r.soc > 0.5 && !r.limitada);
  assert.ok(Math.abs(r.P_fornecida_W + 50000) < 1e-6 && r.V_terminal_V > r.V_ocv_V);
  const r2 = b.passo(dt, -500000);
  t.diagnostic(`SoC 0,5: −500 kW pedido → ${(r2.P_fornecida_W / 1e3).toFixed(1)} kW, ${r2.C_taxa.toFixed(2)}C (${r2.motivo_limite})`);
  assert.ok(r2.limitada && Math.abs(r2.C_taxa + 2) < 1e-9);
  // Perto de cheia: o limite passa a ser a tensão máxima (4,2 V·192)
  const c = new Bateria(projeto, { soc_inicial: 0.995 });
  const r3 = c.passo(dt, -100000);
  t.diagnostic(`SoC 0,995: −100 kW → ${(r3.P_fornecida_W / 1e3).toFixed(1)} kW, V = ${r3.V_terminal_V.toFixed(1)} V (máx ${c.V_max_V.toFixed(1)})`);
  assert.ok(r3.limitada && r3.V_terminal_V <= c.V_max_V + 1e-6 && r3.C_taxa > -2);
  const d = new Bateria(projeto, { soc_inicial: 1 });
  assert.ok(Math.abs(d.passo(dt, -10000).P_fornecida_W) < 1e-6);
  // Energia usada é líquida: diminui com regeneração
  const e = new Bateria(projeto); rodar(e, 100000, 10); const E1 = e.energiaUsada_J; rodar(e, -50000, 10);
  assert.ok(Math.abs(e.energiaUsada_J - (E1 - 50000 * 10)) < 1);
});

test('limite de tensão de corte perto do fim, reserva técnica e esgotamento', (t) => {
  // Frio e quase vazia: R alta ⇒ tensão é o limite ativo
  const b = new Bateria(projeto, { soc_inicial: 0.02, T_inicial_C: 0, T_ambiente_C: 0 });
  const r = b.passo(dt, 365000);
  t.diagnostic(`SoC 0,02 a 0 °C: P_max ${(r.P_fornecida_W / 1e3).toFixed(1)} kW, motivo ${r.motivo_limite}, V ${r.V_terminal_V.toFixed(1)} V (corte ${b.V_corte_V.toFixed(1)} V), ${r.C_taxa.toFixed(2)}C`);
  assert.ok(r.limitada && r.motivo_limite === 'tensao');
  assert.ok(Math.abs(r.V_terminal_V - b.V_corte_V) < 1e-6);
  assert.ok(r.abaixo_reserva && !r.esgotada);
  // Descarga a 50 kW de SoC 0,12 até esgotar: passa pela reserva sem esgotar
  const c = new Bateria(projeto, { soc_inicial: 0.12 });
  let socReserva = null;
  const { r: rf, t: tf } = rodar(c, 50000, 3000, (r) => { if (r.abaixo_reserva && socReserva === null) socReserva = r.soc; return r.esgotada; });
  t.diagnostic(`50 kW de SoC 0,12: abaixo da reserva em SoC ${socReserva.toFixed(4)}; esgotada após ${tf.toFixed(0)} s (SoC ${rf.soc.toFixed(4)}, ${rf.motivo_limite})`);
  assert.ok(socReserva <= 0.1 && rf.esgotada && rf.soc < 0.02);
});

test('derating térmico de 55 °C a 65 °C e aviso acima de T_max', (t) => {
  for (const [T, f] of [[50, 1], [55, 1], [60, 0.5], [62.5, 0.25], [65, 0], [70, 0]]) {
    const b = new Bateria(projeto, { T_inicial_C: T, T_ambiente_C: T });
    const r = b.passo(dt, 365000);
    t.diagnostic(`T ${T} °C: derating ${b.fatorDerating(T).toFixed(2)}, P ${(r.P_fornecida_W / 1e3).toFixed(1)} kW, ${r.C_taxa.toFixed(2)}C, aviso ${r.aviso_temperatura}, esgotada ${r.esgotada}`);
    assert.ok(Math.abs(b.fatorDerating(T) - f) < 1e-12);
    assert.ok(r.C_taxa <= 8 * f + 1e-9);
    assert.equal(r.aviso_temperatura, r.T_C > b0.T_max_C);
  }
  // Isolada termicamente, 8C contínuo: aquece até entrar no derating e a corrente cai
  const p2 = structuredClone(projeto); p2.bateria.hA_resfriamento_W_K = 0;
  const b = new Bateria(p2, { soc_inicial: 1, T_inicial_C: 50 });
  const { r, t: tl } = rodar(b, 400000, 3000, (r) => r.derating < 0.95);
  t.diagnostic(`isolada a partir de 50 °C, 400 kW: derating < 0,95 em ${tl.toFixed(0)} s, T ${r.T_C.toFixed(1)} °C, ${r.C_taxa.toFixed(2)}C`);
  assert.ok(r.T_C > 55 && r.C_taxa < 8);
});

test('frio: R dobra a 0 °C e perdas sobem', (t) => {
  const q = new Bateria(projeto, { T_inicial_C: 25 }), f = new Bateria(projeto, { T_inicial_C: 0 });
  assert.ok(Math.abs(f.resistencia() / q.resistencia() - 2) < 1e-9);
  const rq = q.passo(dt, 200000), rf = f.passo(dt, 200000);
  t.diagnostic(`200 kW a SoC 0,9: perdas 25 °C ${(rq.perdas_W / 1e3).toFixed(2)} kW, 0 °C ${(rf.perdas_W / 1e3).toFixed(2)} kW`);
  assert.ok(rf.perdas_W > 1.9 * rq.perdas_W);
});
