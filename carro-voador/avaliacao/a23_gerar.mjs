// Agente 23 — gera projeto_corrigido.json a partir de projeto.json, com as mudanças propostas e o laço de massa
// (cada kg a mais aumenta a potência de pairar ∝ m^1,5, a potência dos motores e a energia → mais bateria).
// Os requisitos são medidos com os módulos reais (pairar na Simulacao integrada, aero equilibrada, rotor, Bateria).
// Uso: node avaliacao/a23_gerar.mjs [--dens 250] [--saida caminho.json] [--V 50] [--sem-volume]
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { calcularMassaInercia } from '../src/fisica/inercia.js';
import { Rotor } from '../src/rotores/rotor.js';
import { arrastoParasitaDetalhado } from '../src/aero/aerodinamica.js';
import { calcularReferencia } from '../src/referencia/calculos.js';
import { RAIZ, ler, medirPairar, aeroCruzeiro, potenciaCruzeiro, missaoBateria, potenciaBateria, empuxoMaximo, falhaParcial } from './a23_util.mjs';

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };

// ---------------- Escolhas de projeto (cada uma justificada em avaliacao/a23_propostas.md) ----------------
export const ESCOLHAS = {
  densidade_Wh_kg: Number(arg('--dens', 200)),   // pacote (200 = enunciado; 250 = alternativa de células melhores)
  V_cruzeiro_m_s: Number(arg('--V', 50)),        // 180 km/h: mínimo de energia/km com folga ≥ 1,3·V_estol limpo
  diametro_m: Number(arg('--D', 2.4)),           // rotores 2,0 → 2,4 m (pás dobráveis, ver propostas)
  z_cubo_m: Number(arg('--z', 1.8)),             // semilargura dos cubos 1,3 → 1,8 m (fora da esteira sobre o corpo)
  y_cubo_m: 0.45,                                // mantido: acima do capô/porta-malas, abaixo da empenagem e da asa
  meia_distancia_x_m: 1.7,                       // distância de cada par de rotores ao CG (mantida)
  Cd_frontal: Number(arg('--Cd', 0.25)),         // 0,30 → 0,25 (fundo liso, carenagem das rodas, traseira longa)
  CdA_extra_voo_m2: Number(arg('--extra', 0.06)),// 0,12 → 0,06 (braços com carenagem de perfil, rodas carenadas)
  volume_m3: args.includes('--sem-volume') ? 13.0 : 7.7, // 13 → 7,7 = 0,8·A_frontal·L (13 > 2,1·4,6 = 9,66: impossível)
  S_h_m2: Number(arg('--Sh', 2.2)), b_h_m: Number(arg('--bh', 2.4)), // empenagem horizontal mantida (2,2 m², 2,4 m)
  S_v_m2: Number(arg('--Sv', 1.6)), h_v_m: 1.2, y_v_m: 1.55, // deriva 1,0 → 1,6 m², 1,2 m de altura (0,95–2,15), dobrável para a estrada
  x_bateria_m: Number(arg('--xbat', 0)),         // bateria mantida em x = 0
  x_bagagem_m: Number(arg('--xbag', -0.5)),      // bagagem/margem: porta-malas traseiro (x = −1,4) → atrás dos bancos (x = −0,5)
  TW_min: 1.25,                                  // T/W mínimo com 4 motores no máximo, descontado o download
  reserva_min: 0.20,                             // reserva de energia (fração da missão), como o enunciado
  TW_bateria_min: 1.10,                          // T/W limitado pela bateria no SoC do fim da missão
  motores_por_rotor: Number(arg('--motores', 2)), // 2 motores (e 2 inversores) por rotor: falha de um motor = meio teto
  margem_falha_min: 1.05,                        // empuxo disponível/peso com um motor parado (T1 = T4, T2 = T3)
  kg_inversor_extra: 2,                          // massa de cada inversor adicional [kg]
  torque_roda_Nm: Number(arg('--torque', 1250)), // 1100 → 1250 N·m por motor de roda (mantém 0–100 ≈ 8 s com +massa)
  margem_fracao: 0.03,                           // margem de massa de projeto (3 % do MTOW, como bagagem/lastro)
};
const E = ESCOLHAS;

const orig = ler('projeto.json');
const clone = (o) => JSON.parse(JSON.stringify(o));

/** Monta o projeto para (MTOW estimado, energia instalada, Pmax de eixo). */
function montar(m_est, E_kWh, Pmax_W) {
  const p = clone(orig);
  p.versao = 'corrigido';
  p.descricao = 'Carro voador elétrico de dois lugares — projeto CORRIGIDO pelo agente 23 (avaliacao/a23_propostas.md). ' +
    'Mesmo esquema de projeto.json; mudanças: rotores maiores e mais afastados, motores e bateria redimensionados no laço de massa, ' +
    'arrasto de voo menor, empenagem maior, CG à frente, volume do corpo coerente com a área frontal, cruzeiro a 180 km/h.';
  const g = p.constantes.g;
  const r0 = orig.rotores;
  const D = E.diametro_m, R = D / 2;
  // ---- massas ----
  const ks = 1 + 0.5 * (m_est / orig.massa.mtow_kg - 1);           // estrutura: +0,5 % por 1 % de MTOW
  const m_fus = 230 * ks, m_asa = 90 * ks;
  const dS = (E.S_h_m2 - 2.2) + (E.S_v_m2 - 1.0);                   // m² de empenagem acrescentados
  const m_emp = 12 * dS;                                            // 12 kg/m² (compósito)
  const m_motor = Pmax_W / 5000 + (E.motores_por_rotor - 1) * E.kg_inversor_extra; // 5 kW/kg do total + inversores extras
  // braço + rotor: pás ∝ D² (6 kg a 2,0 m) + 1,5 kg de articulação das pás; braço ∝ empuxo máximo (9 kg a 3,57 kN)
  const Tmax_ratio = Math.pow(Pmax_W / r0.Pmax_eixo_W, 2 / 3) * Math.pow(D / r0.diametro_m, 2 / 3);
  const m_pas = 6 * (D / 2) ** 2 + 1.5, m_braco = 9 * Tmax_ratio;
  const m_bat = (E_kWh * 1000) / E.densidade_Wh_kg;
  const m_rodas = 80 + 2 * 2 * (E.torque_roda_Nm / 1100 - 1) * 10 + 6; // motores de roda (+ torque) + 6 kg de carenagens
  const m_margem = Math.round(E.margem_fracao * m_est);
  // CG aproximado para centrar os rotores: calculado depois e os rotores são postos em x_cg ± 1,7
  const it = clone(orig.massa.itens);
  const by = (n) => it.find((x) => x.nome === n);
  const espessura = 0.14 * (E_kWh / 45.5) * (200 / E.densidade_Wh_kg); // volume do pacote ∝ energia/densidade
  Object.assign(by('bateria'), { massa_kg: +m_bat.toFixed(1), pos_m: [E.x_bateria_m, +(-0.69 + espessura / 2).toFixed(3), 0], dim_m: [2.4, +espessura.toFixed(3), 1.5] });
  Object.assign(by('fuselagem'), { massa_kg: +m_fus.toFixed(1) });
  Object.assign(by('asa'), { massa_kg: +m_asa.toFixed(1) });
  Object.assign(by('rodas_motores_roda'), { massa_kg: +m_rodas.toFixed(1) });
  const mg = by('margem_bagagem');
  Object.assign(mg, { massa_kg: m_margem, pos_m: [E.x_bagagem_m, E.x_bagagem_m > 0 ? -0.2 : -0.3, 0], dim_m: [0.6, 0.4, 1.0],
    hipotese: `${m_margem} kg (3 % do MTOW) de margem de projeto tratados como bagagem ${E.x_bagagem_m > 0 ? 'dianteiro' : E.x_bagagem_m > -1 ? 'atrás dos bancos (x = ' + E.x_bagagem_m + ' m)' : 'traseiro'} (antes: 54 kg no traseiro)` });
  it.push({ nome: 'empenagem_acrescimo', grupo: 'estrutura', massa_kg: +m_emp.toFixed(1), pos_m: [-2.1, 1.1, 0], dim_m: [0.8, 0.6, 2.6],
    hipotese: 'massa da empenagem acrescentada (12 kg/m²); a original está dentro da fuselagem' });
  const montarRotores = (xc) => {
    const xs = [xc + E.meia_distancia_x_m, xc + E.meia_distancia_x_m, xc - E.meia_distancia_x_m, xc - E.meia_distancia_x_m];
    const zs = [-1, 1, -1, 1].map((s) => s * E.z_cubo_m);
    for (let i = 0; i < 4; i++) {
      Object.assign(by(`motor_voo_${i + 1}`), { massa_kg: +m_motor.toFixed(2), pos_m: [+xs[i].toFixed(3), E.y_cubo_m, zs[i]] });
      // centróide braço (meio do braço, pivô na quina da carroceria) + pás (no cubo)
      const piv = [Math.sign(xs[i]) * 2.15, Math.sign(zs[i]) * 0.85];
      const mx = (m_braco * (piv[0] + xs[i]) / 2 + m_pas * xs[i]) / (m_braco + m_pas);
      const mz = (m_braco * (piv[1] + zs[i]) / 2 + m_pas * zs[i]) / (m_braco + m_pas);
      Object.assign(by(`braco_rotor_${i + 1}`), { massa_kg: +(m_braco + m_pas).toFixed(2), pos_m: [+mx.toFixed(3), E.y_cubo_m, +mz.toFixed(3)], dim_m: [0.5, 0.1, 1.0] });
    }
    return { xs, zs };
  };
  p.massa.itens = it;
  let geo = montarRotores(0);
  let cg = calcularMassaInercia(p).cg_O_m;
  geo = montarRotores(cg[0]);
  cg = calcularMassaInercia(p).cg_O_m;
  geo = montarRotores(cg[0]);
  const mtow = it.reduce((s, x) => s + x.massa_kg, 0);
  p.massa.mtow_kg = +mtow.toFixed(1);
  const soma = (grp) => it.filter((x) => grp.includes(x.grupo)).reduce((s, x) => s + x.massa_kg, 0);
  p.massa.orcamento_kg = {
    bateria: +soma(['bateria']).toFixed(1),
    motores_voo: +soma(['motores_voo']).toFixed(1),
    rotores_carenagens_bracos: +soma(['rotores_bracos']).toFixed(1),
    estrutura_fuselagem_asa: +soma(['estrutura']).toFixed(1),
    chassi_rodas_freios_motores_roda: +soma(['chassi']).toFixed(1),
    interior_vidros_sistemas: +soma(['interior']).toFixed(1),
    ocupantes_bagagem: +soma(['ocupantes']).toFixed(1),
  };
  // ---- rotores ----
  const pr = p.rotores;
  pr.diametro_m = D;
  pr.area_total_m2 = +(4 * Math.PI * R * R).toFixed(3);
  pr.posicoes_m = geo.xs.map((x, i) => [+x.toFixed(3), E.y_cubo_m, geo.zs[i]]);
  // dobrados: cubos em |x| = 1,3 (pás de 1,2 m apontando para o centro → |x| ≥ 0,1; folga de 0,2 m entre dianteiro e traseiro)
  pr.posicoes_dobrado_m = geo.xs.map((x, i) => [Math.sign(x) * 1.3, 0.55, Math.sign(geo.zs[i]) * 0.55]);
  pr.Pmax_eixo_W = Pmax_W;
  pr.motores_por_rotor = E.motores_por_rotor;
  pr.motores_por_rotor_legenda = 'Pmax_eixo_W é a potência TOTAL do rotor; com 2 motores, falhar() derruba um e o teto do rotor cai para Pmax_eixo_W/2. massa_motor_kg inclui os 2 motores e o inversor extra (2 kg).';
  pr.massa_motor_kg = +m_motor.toFixed(2);
  pr.hipotese_dobra = 'Braço com pivô vertical na quina da carroceria (x ≈ ±2,15; z ≈ ±0,85; ~1,0 m até o cubo). As 3 pás têm ' +
    'articulação na raiz e se alinham ao braço (dobradas apontam para o centro do teto), ' +
    `de modo que rotores de ${D} m cabem na caixa de 4,6 × 1,9 × 2,0 m (cubos dobrados em |x| = 1,3, pás até |x| = 0,1).`;
  // ---- aero ----
  p.corpo.Cd_frontal = E.Cd_frontal;
  p.corpo.CdA_extra_voo_m2 = E.CdA_extra_voo_m2;
  p.corpo.CdA_extra_voo_legenda = 'braços com carenagem de perfil, cubos com ogiva e rodas com carenagem em modo voo (hipótese corrigida)';
  p.corpo.volume_m3 = E.volume_m3;
  p.corpo.volume_legenda = 'volume = 0,8 · área frontal · comprimento (coeficiente prismático 0,8); o original 13 m³ excedia A_frontal·L = 9,66 m³';
  const H = p.empenagem.horizontal, Vt = p.empenagem.vertical;
  Object.assign(H, { area_m2: E.S_h_m2, envergadura_m: E.b_h_m });
  Object.assign(Vt, { area_m2: E.S_v_m2, altura_m: E.h_v_m, y_m: E.y_v_m });
  p.empenagem.hipotese = orig.empenagem.hipotese + ` Corrigida: horizontal ${E.S_h_m2} m² (envergadura ${E.b_h_m} m) e deriva ${E.S_v_m2} m² (altura ${E.h_v_m} m, de y = 0,95 a 2,15), ` +
    'dobrável para a estrada (articulada na base, deita sobre a horizontal), para estabilidade em guinada.';
  const det = arrastoParasitaDetalhado(p);
  p.asa.CD0_referencia = +det.CD0_equivalente.toFixed(4);
  // ---- bateria ----
  const b = p.bateria;
  b.capacidade_instalada_kWh = +E_kWh.toFixed(1);
  b.massa_kg = +m_bat.toFixed(1);
  b.densidade_Wh_kg = E.densidade_Wh_kg;
  b.R_pack_25C_ohm = +(orig.bateria.R_pack_25C_ohm * orig.bateria.capacidade_instalada_kWh / E_kWh).toFixed(4); // mais células em paralelo
  b.hA_resfriamento_W_K = Math.round(orig.bateria.hA_resfriamento_W_K * E_kWh / orig.bateria.capacidade_instalada_kWh);
  // ---- estrada ----
  p.estrada.motores_roda.torque_max_Nm = E.torque_roda_Nm;
  // ---- missão / geometria ----
  p.missao_referencia.V_cruzeiro_m_s = E.V_cruzeiro_m_s;
  const xs = geo.xs, zs = geo.zs;
  p.geometria.casco_pontos_m = orig.geometria.casco_pontos_m.slice(0, 10).concat(
    [[+(xs[0] + R).toFixed(3), E.y_cubo_m, zs[0]], [+(xs[1] + R).toFixed(3), E.y_cubo_m, zs[1]], [+(xs[2] - R).toFixed(3), E.y_cubo_m, zs[2]], [+(xs[3] - R).toFixed(3), E.y_cubo_m, zs[3]]],
    orig.geometria.casco_pontos_m.slice(14));
  // referência: preenchida no fim (calculos.js) — precisa de arrasto_cruzeiro_N já coerente para a calibração do rotor
  atualizarReferencia(p);
  return p;
}

function atualizarReferencia(p) {
  const r = calcularReferencia(p);
  const ref = p.referencia;
  const ks = ['area_rotor_m2', 'carga_disco_N_m2', 'v_induzida_m_s', 'P_ideal_pairar_W', 'P_eixo_pairar_W', 'P_eletrica_pairar_W', 'P_por_motor_W',
    'T_sobre_W', 'V_estol_m_s', 'CL_cruzeiro', 'CDi_cruzeiro', 'CD_cruzeiro', 'L_sobre_D', 'arrasto_cruzeiro_N', 'P_mec_cruzeiro_W', 'P_eletrica_cruzeiro_W',
    'energia_pairar_kWh', 'energia_cruzeiro_kWh', 'energia_missao_kWh', 'energia_util_kWh', 'arrasto_estrada_100_N', 'rolagem_N', 'P_rodas_100_W',
    'consumo_estrada_Wh_km', 'autonomia_estrada_km', 't_0_100_ideal_s', 'massa_soma_kg', 'margem_massa_kg'];
  for (const k of ks) { const v = r[k]; ref[k] = Math.abs(v) >= 1000 ? Math.round(v) : Math.abs(v) >= 10 ? +v.toFixed(1) : +v.toFixed(4); }
  ref.t_0_100_realista_s = 8;
}

/** Pmax de eixo [W] (múltiplo de 5 kW) para T/W ≥ TW_min com o download medido. */
function pmaxNecessario(p, dl) {
  const mi = calcularMassaInercia(p), W = mi.massa_kg * p.constantes.g;
  let lo = 50e3, hi = 250e3;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    const q = { ...p, rotores: { ...p.rotores, Pmax_eixo_W: m } };
    const rot = new Rotor(q, 0, mi.cg_O_m);
    const T = rot._empuxoPorPotencia(m, 3 * W / 4, 0, 0, p.constantes.rho0, Infinity, 1);
    const fa = falhaParcial(q, { download_fracao: dl });
    if (4 * T * (1 - dl) / W > E.TW_min && (E.motores_por_rotor < 2 || fa.margem_empuxo >= E.margem_falha_min)) hi = m; else lo = m;
  }
  return Math.ceil(hi / 5000) * 5000;
}

// ---------------- laço de massa ----------------
let m = 1350, Ek = 57, Pm = 125e3, p, h, cru, mis, Pb, emp;
const hist = [];
for (let k = 0; k < 10; k++) {
  p = montar(m, Ek, Pm);
  h = medirPairar(p, { soc: 0.9, semLimiteBateria: true });
  const ac = aeroCruzeiro(p, E.V_cruzeiro_m_s);
  cru = { ...ac, ...potenciaCruzeiro(p, ac) };
  // energia: bisseção na capacidade para reserva ≥ 20 %, sem corte de potência e T/W da bateria no fim ≥ 1,10
  const ok = (e) => {
    const q = montar(m, e, Pm);
    const r = missaoBateria(q, h.P_rot_el_W, cru.P_el_W);
    const Pf = potenciaBateria(q, [Math.max(r.soc_final, 0.01)])[Math.max(r.soc_final, 0.01)];
    const tw = empuxoMaximo(q, { download_fracao: h.download_fracao, P_bat_W: Pf }).T_sobre_W_bateria;
    // caso de falha parcial: a bateria (8C) no SoC do fim da missão entrega o empuxo máximo com um motor parado
    const Pfalha = E.motores_por_rotor >= 2 ? falhaParcial(q, { download_fracao: h.download_fracao }).P_el_maximo_W + q.bateria.P_auxiliares_W : 0;
    return r.reserva_fracao >= E.reserva_min && r.energia_nao_entregue_kWh < 1e-6 && tw >= E.TW_bateria_min && Pf >= Pfalha;
  };
  let lo = 30, hi = 120;
  for (let i = 0; i < 30; i++) { const e = (lo + hi) / 2; if (ok(e)) hi = e; else lo = e; }
  const EkN = Math.ceil(hi * 2) / 2; // 0,5 kWh
  const PmN = pmaxNecessario(p, Math.max(0, h.download_fracao));
  const mN = montar(m, EkN, PmN).massa.mtow_kg;
  hist.push({ it: k, m_est: +m.toFixed(1), mtow: mN, E_kWh: EkN, Pmax_kW: PmN / 1e3, P_pairar_kW: +(h.P_rot_el_W / 1e3).toFixed(1), download_pct: +(100 * h.download_fracao).toFixed(2), P_cruzeiro_kW: +(cru.P_el_W / 1e3).toFixed(1) });
  const conv = Math.abs(mN - m) < 0.5 && EkN === Ek && PmN === Pm;
  m = mN; Ek = EkN; Pm = PmN;
  if (conv) break;
}
p = montar(m, Ek, Pm);
// m_est = MTOW final (ponto fixo): a estrutura e a margem usam o próprio MTOW
for (let i = 0; i < 5; i++) p = montar(p.massa.mtow_kg, Ek, Pm);
console.table(hist);
const saida = arg('--saida', join(RAIZ, 'projeto_corrigido.json'));
writeFileSync(saida, JSON.stringify(p, null, 2) + '\n');
console.log(`gravado ${saida}: MTOW ${p.massa.mtow_kg} kg, bateria ${p.bateria.capacidade_instalada_kWh} kWh/${p.bateria.massa_kg} kg, Pmax ${p.rotores.Pmax_eixo_W / 1e3} kW, D ${p.rotores.diametro_m} m`);
