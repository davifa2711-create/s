// Reproduz os cálculos de referência da seção 2 do enunciado a partir de projeto.json.
// Cada valor é comparado com o número declarado em projeto.referencia.
// Uso: node src/referencia/calculos.js [caminho/projeto.json]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function calcularReferencia(p) {
  const g = p.constantes.g; // m/s²
  const rho = p.constantes.rho0; // kg/m³
  const m = p.massa.mtow_kg; // kg
  const W = m * g; // N
  const R = p.rotores.diametro_m / 2; // m
  const A1 = Math.PI * R * R; // m², área de um disco
  const A = p.rotores.numero * A1; // m², área total
  const r = {};
  r.peso_N = W;
  r.area_rotor_m2 = A1;
  r.area_total_m2 = A;
  r.carga_disco_N_m2 = W / A; // N/m²
  r.v_induzida_m_s = Math.sqrt(W / (2 * rho * A)); // m/s
  r.P_ideal_pairar_W = W ** 1.5 / Math.sqrt(2 * rho * A); // W
  r.P_eixo_pairar_W = r.P_ideal_pairar_W / p.rotores.figura_merito; // W
  r.P_eletrica_pairar_W = r.P_eixo_pairar_W / p.rotores.eta_motor_inversor_pico; // W
  r.P_por_motor_W = r.P_eletrica_pairar_W / p.rotores.numero;
  // Empuxo máximo: T ∝ P^(2/3) a FM constante (teoria do momento)
  const Tmax1 = (p.rotores.Pmax_eixo_W * p.rotores.figura_merito * Math.sqrt(2 * rho * A1)) ** (2 / 3); // N
  r.T_sobre_W = (p.rotores.numero * Tmax1) / W;

  const S = p.asa.area_m2, AR = p.asa.alongamento, e = p.asa.oswald_e;
  r.V_estol_m_s = Math.sqrt((2 * W) / (rho * S * p.asa.CLmax_flaps));
  const V = p.missao_referencia.V_cruzeiro_m_s;
  r.V_sobre_Vestol = V / r.V_estol_m_s;
  r.CL_cruzeiro = (2 * W) / (rho * S * V * V);
  r.CDi_cruzeiro = r.CL_cruzeiro ** 2 / (Math.PI * e * AR);
  r.CD_cruzeiro = p.asa.CD0_referencia + r.CDi_cruzeiro;
  r.L_sobre_D = r.CL_cruzeiro / r.CD_cruzeiro;
  r.arrasto_cruzeiro_N = 0.5 * rho * V * V * S * r.CD_cruzeiro;
  r.P_mec_cruzeiro_W = r.arrasto_cruzeiro_N * V;
  const etaCru = p.rotores.eta_helice_cruzeiro_ref * p.rotores.eta_motor_inversor_carga_parcial;
  r.P_eletrica_cruzeiro_W = r.P_mec_cruzeiro_W / etaCru;
  r.razao_cruzeiro_pairar = r.P_eletrica_cruzeiro_W / r.P_eletrica_pairar_W;

  const tHover = p.missao_referencia.tempo_pairar_total_s; // s
  const dist = p.missao_referencia.distancia_cruzeiro_m; // m
  r.energia_pairar_kWh = (r.P_eletrica_pairar_W * tHover) / 3.6e6;
  r.tempo_cruzeiro_s = dist / V;
  r.energia_cruzeiro_kWh = (r.P_eletrica_cruzeiro_W * r.tempo_cruzeiro_s) / 3.6e6;
  r.energia_missao_kWh = r.energia_pairar_kWh + r.energia_cruzeiro_kWh;
  r.energia_util_kWh = r.energia_missao_kWh * (1 + p.missao_referencia.reserva_fracao);
  r.capacidade_instalada_kWh = r.energia_util_kWh / p.bateria.fracao_util;
  r.massa_bateria_kg = (r.capacidade_instalada_kWh * 1000) / p.bateria.densidade_Wh_kg;
  r.taxa_C_pairar = r.P_eletrica_pairar_W / 1000 / p.bateria.capacidade_instalada_kWh;

  const Vr = 100 / 3.6; // m/s
  r.arrasto_estrada_100_N = 0.5 * rho * Vr * Vr * p.corpo.Cd_frontal * p.corpo.area_frontal_m2;
  r.rolagem_N = p.estrada.Crr * W;
  r.P_rodas_100_W = (r.arrasto_estrada_100_N + r.rolagem_N) * Vr;
  r.consumo_estrada_Wh_km = (r.P_rodas_100_W / p.estrada.motores_roda.eta) / Vr / 3.6; // W / (m/s) = J/m → /3,6 = Wh/km
  r.autonomia_estrada_km = (p.bateria.capacidade_instalada_kWh * p.bateria.fracao_util * 1000) / r.consumo_estrada_Wh_km;
  const Pr = p.estrada.motores_roda.numero * p.estrada.motores_roda.Pmax_W;
  r.t_0_100_ideal_s = (m * Vr * Vr) / 2 / Pr;

  const orc = p.massa.orcamento_kg;
  r.massa_soma_kg = Object.values(orc).reduce((a, b) => a + b, 0);
  r.margem_massa_kg = m - r.massa_soma_kg;
  r.massa_motores_voo_kg = (p.rotores.numero * p.rotores.Pmax_eixo_W) / 5000; // 5 kW/kg
  return r;
}

const MAPA = [
  ['area_rotor_m2', 'area_rotor_m2'], ['carga_disco_N_m2', 'carga_disco_N_m2'], ['v_induzida_m_s', 'v_induzida_m_s'],
  ['P_ideal_pairar_W', 'P_ideal_pairar_W'], ['P_eixo_pairar_W', 'P_eixo_pairar_W'], ['P_eletrica_pairar_W', 'P_eletrica_pairar_W'],
  ['P_por_motor_W', 'P_por_motor_W'], ['T_sobre_W', 'T_sobre_W'], ['V_estol_m_s', 'V_estol_m_s'], ['CL_cruzeiro', 'CL_cruzeiro'],
  ['CDi_cruzeiro', 'CDi_cruzeiro'], ['CD_cruzeiro', 'CD_cruzeiro'], ['L_sobre_D', 'L_sobre_D'], ['arrasto_cruzeiro_N', 'arrasto_cruzeiro_N'],
  ['P_mec_cruzeiro_W', 'P_mec_cruzeiro_W'], ['P_eletrica_cruzeiro_W', 'P_eletrica_cruzeiro_W'], ['energia_pairar_kWh', 'energia_pairar_kWh'],
  ['energia_cruzeiro_kWh', 'energia_cruzeiro_kWh'], ['energia_missao_kWh', 'energia_missao_kWh'], ['energia_util_kWh', 'energia_util_kWh'],
  ['arrasto_estrada_100_N', 'arrasto_estrada_100_N'], ['rolagem_N', 'rolagem_N'], ['P_rodas_100_W', 'P_rodas_100_W'],
  ['consumo_estrada_Wh_km', 'consumo_estrada_Wh_km'], ['autonomia_estrada_km', 'autonomia_estrada_km'], ['t_0_100_ideal_s', 't_0_100_ideal_s'],
  ['massa_soma_kg', 'massa_soma_kg'], ['margem_massa_kg', 'margem_massa_kg'],
];

/** Compara o recalculado com os números do enunciado. Retorna linhas {nome, calculado, declarado, erro_rel}. */
export function conferirReferencia(p) {
  const r = calcularReferencia(p);
  return MAPA.map(([k, kr]) => {
    const dec = p.referencia[kr];
    return { nome: k, calculado: r[k], declarado: dec, erro_rel: dec ? (r[k] - dec) / dec : null };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const caminho = process.argv[2] || new URL('../../projeto.json', import.meta.url);
  const p = JSON.parse(readFileSync(caminho, 'utf8'));
  for (const l of conferirReferencia(p)) {
    console.log(`${l.nome.padEnd(26)} calc ${l.calculado.toPrecision(5).padStart(10)}  enunciado ${String(l.declarado).padStart(8)}  erro ${(100 * l.erro_rel).toFixed(2)}%`);
  }
  const r = calcularReferencia(p);
  console.log('extra: V/Vestol', r.V_sobre_Vestol.toFixed(3), ' taxa C pairar', r.taxa_C_pairar.toFixed(2), ' cruzeiro/pairar', r.razao_cruzeiro_pairar.toFixed(3));
}
