// Agente 15 — Teste 8: falha de um motor (rotor 1 = dianteiro esquerdo, índice 0; rotor 3 = traseiro esquerdo, índice 2)
// em: pairar a 10 m e a 30 m; subida vertical (falha ao passar por 50 m subindo a 4 m/s); cruzeiro a 55,6 m/s e 300 m.
// Mede: velocidade de toque, atitude máxima, dano, v_impacto_max, distância/tempo até parar, energia, eventos do piloto.
// Teoria do momento: maior empuxo com 3 rotores mantendo equilíbrio de momento (rolagem e arfagem) e o que
// tornaria a falha em pairar sobrevivível (potência por motor ou arranjo: 6, 8 rotores, X8 coaxial).
//
// Uso:  node testes/a15_falhas.mjs                       (3 versões × 3 ventos × 4 cenários × 2 motores)
//       PROJETO=original|diag_bateria_folgada|corrigido|caminho.json node testes/a15_falhas.mjs
// O .test.js chama executarA15({ ... subconjunto ... }) e só faz asserts de bug/instabilidade.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  carregarProjeto, criarSimulacao, salvarResultados, salvarGrafico, VENTOS, RAIZ,
} from '../src/sim/cenarios.js';
import { Simulacao } from '../src/sim/veiculo.js';

export const SEMENTE = 20261215;
/** Limite de velocidade vertical de toque do trem de pouso adotado [m/s]: 3,0 m/s (≈ 10 ft/s, teto do
 *  "limit descent velocity" de FAR/CS-23.473(d); igual ao limiar de dano do casco do simulador). */
export const LIMITE_TREM_M_S = 3.0;
const GRAUS = 180 / Math.PI;
const clone = (o) => JSON.parse(JSON.stringify(o));
const r2 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const r3 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1000) / 1000);

// ------------------------------------------------------------------------------------------ versões
export function versoes(sel = process.env.PROJETO) {
  const orig = carregarProjeto('projeto.json');
  const diag = clone(orig); diag.bateria.C_max = 12; diag.versao = 'diag_bateria_folgada';
  diag.descricao = 'DIAGNÓSTICO: original com bateria.C_max = 12 (separa limite de bateria de outros problemas)';
  const lista = [{ nome: 'original', projeto: orig }, { nome: 'diag_bateria_folgada', projeto: diag }];
  if (existsSync(join(RAIZ, 'projeto_corrigido.json'))) {
    const c = carregarProjeto('projeto_corrigido.json'); c.versao ||= 'corrigido';
    lista.push({ nome: c.versao, projeto: c });
  }
  if (!sel) return lista;
  const v = lista.find((x) => x.nome === sel);
  if (v) return [v];
  const p = carregarProjeto(sel); p.versao ||= 'custom';
  return [{ nome: p.versao, projeto: p }];
}

// ------------------------------------------------------------------------------------------ cenários
/** Cada cenário: estado inicial, fases do piloto, gatilho da falha e tempo máximo após a falha. */
export const CENARIOS = [
  { id: 'pairar10', nome: 'pairar a 10 m', estadoInicial: { pairando: 10 },
    fases: [{ tipo: 'pairar', duracao_s: 120 }, { tipo: 'pousar', vz_m_s: 1 }],
    gatilho: (t) => t.t_s >= 3, t_pos_max_s: 90 },
  { id: 'pairar30', nome: 'pairar a 30 m', estadoInicial: { pairando: 30 },
    fases: [{ tipo: 'pairar', duracao_s: 120 }, { tipo: 'pousar', vz_m_s: 1 }],
    gatilho: (t) => t.t_s >= 3, t_pos_max_s: 120 },
  // subida: começa a 30 m (rodas) já subindo a 4 m/s; falha ao passar por 50 m (ou no apogeu, se não chegar: original)
  { id: 'subida50', nome: 'subida vertical a 4 m/s, falha ao passar por 50 m', estadoInicial: 'subida',
    fases: [{ tipo: 'subir', altitude_m: 120, vz_m_s: 4 }, { tipo: 'pairar', duracao_s: 120 }, { tipo: 'pousar', vz_m_s: 1 }],
    gatilho: (t) => t.h_rodas_m >= 50 || (t.t_s > 1 && t.vz_m_s < 0), t_pos_max_s: 150 },
  { id: 'cruzeiro300', nome: 'cruzeiro a 55,6 m/s e 300 m', estadoInicial: { pairando: 300, V_m_s: 55.6, asa: 1, delta_rad: 1.5 },
    fases: [{ tipo: 'cruzeiro', V_m_s: 55.6, distancia_m: 1e6 }],
    gatilho: (t) => t.t_s >= 5, t_pos_max_s: 400 },
];
export const MOTORES = [0, 2]; // índice do rotor que falha: 0 = rotor 1 dianteiro esquerdo, 2 = rotor 3 traseiro esquerdo

function estadoInicial(projeto, cen) {
  if (cen.estadoInicial !== 'subida') return { estadoInicial: cen.estadoInicial };
  const s0 = new Simulacao(projeto, { estadoInicial: { pairando: 30 } });
  const pos = s0.estado.pos.slice();
  return { estadoInicial: { pos, vel: [0, 4, 0] }, bracosAbertos: true };
}

// ------------------------------------------------------------------------------------------ uma execução
export function rodarCaso(projeto, cen, motor, vento, semente = SEMENTE) {
  const sim = criarSimulacao({ projeto, fases: clone(cen.fases), vento, semente, ...estadoInicial(projeto, cen) });
  const bug = [];
  const checar = (t) => {
    const v = [...t.pos_m, ...t.vel_m_s, ...t.omega_rad_s, ...t.q];
    if (v.some((x) => !Number.isFinite(x))) bug.push(`NaN/Inf em t=${t.t_s.toFixed(2)}`);
    if (Math.hypot(...t.omega_rad_s) > 60) bug.push(`|ω| = ${Math.hypot(...t.omega_rad_s).toFixed(1)} rad/s em t=${t.t_s.toFixed(2)}`);
    if (t.h_rodas_m < -1.5) bug.push(`atravessou o chão (h_rodas = ${t.h_rodas_m.toFixed(2)} m) em t=${t.t_s.toFixed(2)}`);
  };
  // ---- antes da falha
  const pre = { t: [], h: [], vz: [], phi: [], theta: [] };
  let n = 0;
  const reg = (arr, t, tf) => { arr.t.push(t.t_s - tf); arr.h.push(t.h_rodas_m); arr.vz.push(t.vz_m_s); arr.phi.push(t.euler.phi * GRAUS); arr.theta.push(t.euler.theta * GRAUS); };
  sim.rodar(30, (t) => { checar(t); if (n++ % 24 === 0) reg(pre, t, 0); return !cen.gatilho(t) && bug.length === 0; });
  const t0 = sim.tele;
  const tf = t0.t_s;
  const naFalha = {
    t_s: r3(tf), h_rodas_m: r2(t0.h_rodas_m), vz_m_s: r2(t0.vz_m_s), V_ar_m_s: r2(t0.V_ar_m_s),
    P_total_kW: r2(t0.P_total_eletrica_W / 1000), bateria_limitada: !!t0.bateria.limitada, fase: sim.piloto.faseAtual,
  };
  const E0 = t0.bateria.energia_usada_kWh, pos0 = t0.pos_m.slice();
  const nEvPiloto = sim.piloto.eventos.length;
  sim.falharMotor(motor);
  // ---- depois da falha
  const pos = { t: pre.t.map((x) => x - tf), h: pre.h, vz: pre.vz, phi: pre.phi, theta: pre.theta };
  let phiMax = 0, thetaMax = 0, vzMin = 0, Tsoma = 0, nT = 0, PbatMax = 0;
  let tToque = null, vToque = null, VsoloToque = null, tParada = null, vzAnt = t0.vz_m_s, perdaAltMax = 0;
  const h0 = t0.h_rodas_m;
  n = 0;
  const fimMax = tf + cen.t_pos_max_s;
  let parou = false;
  while (!parou && sim.t < fimMax && bug.length === 0) {
    const t = sim.passo();
    checar(t);
    if (n++ % 24 === 0) reg(pos, t, tf);
    phiMax = Math.max(phiMax, Math.abs(t.euler.phi));
    thetaMax = Math.max(thetaMax, Math.abs(t.euler.theta));
    vzMin = Math.min(vzMin, t.vz_m_s);
    PbatMax = Math.max(PbatMax, t.P_total_eletrica_W);
    perdaAltMax = Math.max(perdaAltMax, h0 - t.h_rodas_m);
    const noChao = !!(t.rodas.tocando || t.rodas.no_chao) || sim.dano;
    if (tToque == null && !noChao && t.t_s - tf > 0.3 && t.t_s - tf < 1.3) { // empuxo dos 3 rotores logo após a falha
      Tsoma += t.rotores.reduce((s, r) => s + (r.falho ? 0 : r.T_N), 0); nT++;
    }
    if (tToque == null && noChao) { tToque = t.t_s; vToque = Math.max(0, -vzAnt); VsoloToque = t.V_solo_m_s; }
    vzAnt = t.vz_m_s;
    if (tToque != null && tParada == null && t.V_solo_m_s < 0.3 && Math.abs(t.vz_m_s) < 0.3) tParada = t.t_s;
    if (tParada != null && t.t_s - tParada > 1.0) parou = true;
    if (sim.piloto.concluido && tParada != null) parou = true;
  }
  const tfim = sim.tele;
  const ePorFase = {};
  for (const [k, v] of Object.entries(sim.bateria.energiaPorFase)) ePorFase[k] = { energia_kWh: r3(v.energia_J / 3.6e6), tempo_s: r2(v.tempo_s), P_pico_kW: r2(v.P_pico_W / 1000) };
  const vImp = sim.v_impacto_max_m_s;
  const capotou = Math.abs(tfim.euler.phi) > Math.PI / 4 || Math.abs(tfim.euler.theta) > Math.PI / 4;
  const sobreviveu = tToque != null && tParada != null && vImp <= LIMITE_TREM_M_S && (vToque ?? 99) <= LIMITE_TREM_M_S && !sim.dano && !capotou;
  return {
    sim, bug, serie: pos,
    medido: {
      na_falha: naFalha,
      empuxo_3_rotores_media_N: nT ? Math.round(Tsoma / nT) : null,
      peso_N: Math.round(sim.mi.massa_kg * projeto.constantes.g),
      tocou: tToque != null,
      t_ate_toque_s: tToque != null ? r2(tToque - tf) : null,
      v_toque_vertical_m_s: r2(vToque),
      V_solo_no_toque_m_s: r2(VsoloToque),
      v_impacto_max_m_s: r2(vImp),
      v_toque_piloto_m_s: r2(sim.piloto.metricas.map((m) => m.v_toque_m_s).filter((x) => x != null).pop() ?? null),
      dano_casco: sim.dano,
      capotou,
      rolagem_max_graus: r2(phiMax * GRAUS),
      arfagem_max_graus: r2(thetaMax * GRAUS),
      rolagem_final_graus: r2(tfim.euler.phi * GRAUS),
      vz_min_m_s: r2(vzMin),
      perda_altura_max_m: r2(perdaAltMax),
      parou: tParada != null,
      t_ate_parar_s: tParada != null ? r2(tParada - tf) : null,
      distancia_ate_parar_m: r2(Math.hypot(tfim.pos_m[0] - pos0[0], tfim.pos_m[2] - pos0[2])),
      energia_pos_falha_kWh: r3(tfim.bateria.energia_usada_kWh - E0),
      P_bateria_max_pos_falha_kW: r2(PbatMax / 1000),
      soc_final: r3(tfim.bateria.soc),
      energia_por_fase: ePorFase,
      eventos_piloto: sim.piloto.eventos.slice(Math.max(0, nEvPiloto - 1)).map((e) => `${e.t_s.toFixed(2)} s: ${e.texto}`),
      eventos_sim: sim.eventos.map((e) => `${e.t_s.toFixed(2)} s: ${e.texto}`),
    },
    sobreviveu,
  };
}

// ------------------------------------------------------------------------------------------ teoria do momento
/**
 * Maior Σ T_i com Σ T_i·x_i = 0 e Σ T_i·z_i = 0 (momentos de arfagem e rolagem em torno do CG), 0 ≤ T_i ≤ U_i.
 * Programa linear com 2 igualdades: a solução ótima é um vértice com no máximo 2 variáveis fora dos limites
 * → enumeração (N ≤ 8: 28 pares × 2^6 combinações).  pos: [[x, z], ...] (m), U: [N].  -> { soma, T }
 */
export function maxEmpuxoEquilibrado(pos, U) {
  const N = pos.length;
  const escala = U.reduce((s, u, i) => s + u * Math.hypot(...pos[i]), 0) + 1e-9;
  const tol = 1e-7 * escala;
  let melhor = { soma: 0, T: new Array(N).fill(0) };
  const avaliar = (T) => {
    let Mx = 0, Mz = 0;
    for (let i = 0; i < N; i++) { Mx += T[i] * pos[i][0]; Mz += T[i] * pos[i][1]; }
    if (Math.abs(Mx) > tol || Math.abs(Mz) > tol) return;
    if (T.some((t, i) => t < -1e-9 || t > U[i] + 1e-9)) return;
    const s = T.reduce((x, y) => x + y, 0);
    if (s > melhor.soma) melhor = { soma: s, T: T.slice() };
  };
  // conjuntos de variáveis livres de tamanho 0, 1 e 2 (cobre vértices degenerados, ex.: quadrirrotor simétrico)
  const livres = [[]];
  for (let j = 0; j < N; j++) { livres.push([j]); for (let k = j + 1; k < N; k++) livres.push([j, k]); }
  for (const F of livres) {
    const outros = [...Array(N).keys()].filter((i) => !F.includes(i));
    for (let mask = 0; mask < 1 << outros.length; mask++) {
      const T = new Array(N).fill(0);
      outros.forEach((i, b) => { T[i] = (mask >> b) & 1 ? U[i] : 0; });
      let Mx = 0, Mz = 0;
      for (const i of outros) { Mx += T[i] * pos[i][0]; Mz += T[i] * pos[i][1]; }
      if (F.length === 1) {
        const [j] = F, [a, c] = pos[j];
        T[j] = Math.abs(a) > Math.abs(c) ? -Mx / a : -Mz / c; // a outra equação é checada em avaliar()
      } else if (F.length === 2) {
        // [xj xk; zj zk]·[Tj Tk] = −[Mx Mz]
        const [j, k] = F, a = pos[j][0], b = pos[k][0], c = pos[j][1], d = pos[k][1];
        const det = a * d - b * c;
        if (Math.abs(det) < 1e-9) continue;
        T[j] = (-Mx * d + b * Mz) / det; T[k] = (-a * Mz + c * Mx) / det;
      }
      avaliar(T);
    }
  }
  return melhor;
}

/** Empuxo de pairar [N] com potência de eixo P [W] num disco A [m²] pela teoria do momento com FM. */
const T_de_P = (P, A, rho, FM) => Math.pow(P * FM * Math.sqrt(2 * rho * A), 2 / 3);
const P_de_T = (T, A, rho, FM) => Math.pow(T, 1.5) / (Math.sqrt(2 * rho * A) * FM);

export function teoria(projeto) {
  const pr = projeto.rotores, rho = projeto.constantes.rho0, g = projeto.constantes.g, FM = pr.figura_merito;
  const sim = new Simulacao(projeto, { estadoInicial: { pairando: 10 } });
  const m = sim.mi.massa_kg, W = m * g;
  const kEsteira = 1.12; // empuxo de pairar / peso usado pelo piloto (download da esteira sobre o corpo)
  const R = pr.diametro_m / 2, A = Math.PI * R * R, Atot = pr.numero * A;
  // Tmax por rotor no modelo do simulador (110 kW de eixo, ou teto do rotor) e na teoria do momento pura
  const rot = sim.rotores[0];
  let lo = 0, hi = rot.T_teto_N;
  for (let i = 0; i < 80; i++) { const mm = 0.5 * (lo + hi); if (rot.desempenho(mm, 0, 0, rho).P > pr.Pmax_eixo_W) hi = mm; else lo = mm; }
  const TmaxSim = lo, TmaxMom = T_de_P(pr.Pmax_eixo_W, A, rho, FM);
  // posições reais dos rotores relativas ao CG (x frente, z direita)
  const posReal = sim.rotores.map((r) => [r.posicao[0], r.posicao[2]]);
  // O LP estrito com o CG real dá Σ = 0 para falha de um rotor dianteiro: o CG fica alguns cm fora do triângulo
  // dos 3 rotores restantes (precisaria de empuxo negativo). Esse resíduo pequeno é compensado pela inclinação
  // dos eixos (componente horizontal do empuxo aplicada 0,45 m acima do CG: δ ≈ 1–3°), então a análise principal
  // usa as posições relativas ao centroide dos rotores; o resultado estrito com o CG real fica registrado à parte.
  const cx = posReal.reduce((s, p) => s + p[0], 0) / 4, cz = posReal.reduce((s, p) => s + p[1], 0) / 4;
  const posCentro = posReal.map((p) => [p[0] - cx, p[1] - cz]);
  const quadEstrito = [0, 1, 2, 3].map((f) => Math.round(maxEmpuxoEquilibrado(posReal, [0, 1, 2, 3].map((i) => (i === f ? 0 : TmaxSim))).soma));
  const quad = [0, 1, 2, 3].map((f) => {
    const U = [0, 1, 2, 3].map((i) => (i === f ? 0 : TmaxSim));
    const r = maxEmpuxoEquilibrado(posCentro, U);
    return { rotor_falho: f + 1, soma_N: Math.round(r.soma), T_N: r.T.map((x) => Math.round(x)) };
  });
  const piorQuad = quad.reduce((a, b) => (b.soma_N < a.soma_N ? b : a));
  // potência por motor que tornaria a falha em pairar sobrevivível no quadrirrotor atual (com o pior rotor falho):
  // Σ = fração·N·Tmax → Tmax_nec = k·W / (Σ/Tmax)
  const fracQuad = piorQuad.soma_N / TmaxSim; // em "rotores equivalentes"
  const necQuad = (k) => { const T = k * W / fracQuad; return { Tmax_por_rotor_N: Math.round(T), P_eixo_por_motor_kW: r2(P_de_T(T, A, rho, FM) / 1000) }; };

  // arranjos hipotéticos com a MESMA área de disco total e o mesmo raio dos braços (CG no centro)
  const raio = posReal.reduce((s, p) => s + Math.hypot(p[0], p[1]), 0) / posReal.length;
  const circulo = (N, fase) => [...Array(N).keys()].map((i) => [raio * Math.cos(fase + 2 * Math.PI * i / N), raio * Math.sin(fase + 2 * Math.PI * i / N)]);
  const arranjos = [];
  const planar = (nome, P) => {
    const N = P.length, Ai = Atot / N;
    let pior = Infinity;
    for (let f = 0; f < N; f++) {
      const U = P.map((_, i) => (i === f ? 0 : 1));
      pior = Math.min(pior, maxEmpuxoEquilibrado(P, U).soma); // em unidades de Tmax
    }
    arranjos.push(mk(nome, N, Ai, pior, (Tmax) => Tmax * pior));
  };
  const mk = (nome, N, Ai, frac, _) => {
    const res = {};
    for (const k of [1.0, kEsteira]) {
      const Tnec = k * W / frac; // por rotor
      res[`k${k}`] = { Tmax_por_rotor_N: Math.round(Tnec), P_eixo_por_motor_kW: r2(P_de_T(Tnec, Ai, rho, FM) / 1000) };
    }
    const Phover = P_de_T(kEsteira * W / N, Ai, rho, FM);
    const Tcomatual = T_de_P(pr.Pmax_eixo_W * pr.numero / N, Ai, rho, FM); // mesma potência instalada total
    return {
      arranjo: nome, motores: N, area_disco_por_rotor_m2: r3(Ai),
      fracao_empuxo_pior_falha: r3(frac / N), // Σ T possível / (N·Tmax)
      rotores_equivalentes_pior_falha: r3(frac),
      P_pairar_por_motor_sem_falha_kW: r2(Phover / 1000),
      necessario_para_pairar_com_falha_k1_00: res['k1'], necessario_para_pairar_com_falha_k1_12: res[`k${kEsteira}`],
      empuxo_max_pos_falha_com_mesma_potencia_instalada_N: Math.round(Tcomatual * frac),
      razao_empuxo_peso_pos_falha_mesma_potencia: r3((Tcomatual * frac) / W),
    };
  };
  planar('quadrirrotor X (atual, CG centrado)', circulo(4, Math.PI / 4));
  planar('hexarrotor plano', circulo(6, Math.PI / 6));
  planar('octorrotor plano', circulo(8, Math.PI / 8));
  // X8 coaxial: 4 braços com 2 rotores coaxiais cada (disco A_braço = Atot/4). Par com os 2 rotores a P cada:
  // T_par = (2P·FM·√(2ρA))^(2/3) = 2^(2/3)·T1 ; braço com 1 rotor parado: T1. Unidades de T1(P).
  {
    const Pp = circulo(4, Math.PI / 4), Ab = Atot / 4, a = Math.pow(2, 2 / 3);
    let pior = Infinity;
    for (let f = 0; f < 4; f++) pior = Math.min(pior, maxEmpuxoEquilibrado(Pp, Pp.map((_, i) => (i === f ? 1 : a))).soma);
    const r = mk('X8 coaxial (4 braços × 2 rotores, sem perda de interferência)', 8, Ab, pior);
    // corrige campos que dependem do par coaxial: sem falha cada braço carrega kW/4 com 2 motores
    r.P_pairar_por_motor_sem_falha_kW = r2(P_de_T(kEsteira * W / 4, Ab, rho, FM) / 2 / 1000);
    r.fracao_empuxo_pior_falha = r3(pior / (4 * a));
    r.empuxo_max_pos_falha_com_mesma_potencia_instalada_N = Math.round(T_de_P(pr.Pmax_eixo_W * pr.numero / 8, Ab, rho, FM) * pior);
    r.razao_empuxo_peso_pos_falha_mesma_potencia = r3(r.empuxo_max_pos_falha_com_mesma_potencia_instalada_N / W);
    r.nota = 'P por motor; empuxo em unidades de 1 rotor isolado no disco do braço; interferência coaxial (~+10–20 % de potência) não incluída';
    arranjos.push(r);
  }
  // potência disponível da bateria (após 1 passo)
  sim.passo();
  return {
    massa_kg: r2(m), peso_N: Math.round(W), fator_empuxo_pairar_k: kEsteira,
    rotor: { diametro_m: pr.diametro_m, area_m2: r3(A), Pmax_eixo_kW: pr.Pmax_eixo_W / 1000, FM },
    Tmax_por_rotor_modelo_sim_N: Math.round(TmaxSim), Tmax_por_rotor_teoria_momento_N: Math.round(TmaxMom),
    P_bateria_disponivel_kW: r2(sim.P_disp_W / 1000),
    posicoes_rotores_rel_CG_xz_m: posReal.map((p) => p.map(r3)),
    deslocamento_CG_do_centroide_dos_rotores_m: [r3(-cx), r3(-cz)],
    soma_estrita_com_CG_real_por_rotor_falho_N: quadEstrito,
    nota_CG: 'Σ estrito com o CG real (sem usar inclinação dos eixos para o resíduo de momento); a análise usa o centroide dos rotores',
    quadrirrotor_real_por_rotor_falho: quad,
    pior_caso: piorQuad,
    empuxo_max_3_rotores_N: piorQuad.soma_N,
    razao_empuxo_max_peso: r3(piorQuad.soma_N / W),
    razao_empuxo_max_peso_com_download: r3(piorQuad.soma_N / (kEsteira * W)),
    pairar_com_falha_viavel: piorQuad.soma_N >= kEsteira * W,
    potencia_por_motor_para_pairar_com_falha: { k1_00: necQuad(1), k1_12: necQuad(kEsteira) },
    arranjos,
    nota: 'Equilíbrio de rolagem e arfagem obriga o rotor diagonalmente oposto ao falho a ~0 (T4 = T1 = 0, T2 = T3): sobram 2·Tmax. Guinada (rotores 2 e 3 giram no mesmo sentido) é compensada por inclinação diferencial do eixo, não entra no balanço de empuxo.',
  };
}

// ------------------------------------------------------------------------------------------ execução completa
export function executarA15(op = {}) {
  const lista = op.versoes || versoes();
  const ventos = op.ventos || VENTOS;
  const cenarios = op.cenarios || CENARIOS;
  const motores = op.motores || MOTORES;
  const graficos = op.graficos ?? true;
  const saida = [];
  for (const { nome: versao, projeto } of lista) {
    const teo = teoria(projeto);
    const testes = [];
    const auditorias = [];
    testes.push({
      id: '8.T', nome: 'Teoria do momento: empuxo máximo com 3 rotores em equilíbrio de momento',
      pedido: 'Empuxo máximo possível com 3 rotores mantendo equilíbrio de rolagem e arfagem, comparado ao peso; potência por motor ou arranjo que tornaria a falha em pairar sobrevivível.',
      condicoes: { rho_kg_m3: projeto.constantes.rho0, nivel_do_mar: true },
      medido: teo,
      esperado: { empuxo_max_3_rotores_N_min: Math.round(teo.fator_empuxo_pairar_k * teo.peso_N) },
      aprovado: teo.pairar_com_falha_viavel,
      criterio: 'Σ T (3 rotores, momentos de rolagem/arfagem nulos) ≥ 1,12·peso (pairar com download da esteira)',
      graficos: [], observacoes: teo.nota, semente: SEMENTE,
    });
    for (const cen of cenarios) {
      const series = { h: [], vz: [], phi: [] };
      for (const motor of motores) {
        ventos.forEach((vento, iv) => {
          const r = rodarCaso(projeto, cen, motor, vento, op.semente ?? SEMENTE);
          auditorias.push({ versao, cen: cen.id, motor, vento: vento.nome, bug: r.bug, medido: r.medido, sim: op.manterSim ? r.sim : undefined });
          const rot = `rotor ${motor + 1}, ${['calmo', 'V5', 'V10'][iv] ?? vento.nome}`;
          series.h.push({ nome: rot, x: r.serie.t, y: r.serie.h });
          series.vz.push({ nome: rot, x: r.serie.t, y: r.serie.vz });
          series.phi.push({ nome: rot, x: r.serie.t, y: r.serie.phi });
          const M = r.medido;
          testes.push({
            id: `8.${cen.id}.r${motor + 1}.v${iv}`,
            nome: `Falha do rotor ${motor + 1} (${motor === 0 ? 'dianteiro esquerdo' : 'traseiro esquerdo'}) — ${cen.nome}`,
            pedido: 'Falha de 1 motor: o carro consegue pousar? Toque ≤ limite do trem sem dano = sobreviveu.',
            condicoes: { vento: vento.nome, vento_medio_m_s: vento.medio_m_s, W20_m_s: vento.W20_m_s, estado_inicial: cen.estadoInicial === 'subida' ? 'rodas a 30 m subindo a 4 m/s' : cen.estadoInicial,
              fases: cen.fases, motor_falho_indice: motor, semente: op.semente ?? SEMENTE },
            medido: M,
            esperado: { v_toque_vertical_m_s_max: LIMITE_TREM_M_S, v_impacto_max_m_s_max: LIMITE_TREM_M_S, dano_casco: false, capotou: false,
              limite_trem_pouso_adotado_m_s: LIMITE_TREM_M_S },
            aprovado: r.sobreviveu,
            criterio: `sobreviveu = tocou e parou, v_toque vertical ≤ ${LIMITE_TREM_M_S} m/s, v_impacto_max ≤ ${LIMITE_TREM_M_S} m/s, sem dano do casco, sem capotar (|φ|,|θ| final < 45°)`,
            graficos: [],
            observacoes: r.bug.length ? `BUG: ${r.bug.join('; ')}` : '',
            semente: op.semente ?? SEMENTE,
          });
        });
      }
      if (graficos) {
        const sufixo = `a15_t8_${cen.id}`;
        const g = [
          salvarGrafico(`${sufixo}_altitude`, { titulo: `Falha de motor — ${cen.nome} (${versao}): altura das rodas`, x: { rotulo: 't após a falha (s)' }, y: { rotulo: 'h rodas (m)' }, series: series.h, referencias: [{ y: 0, rotulo: 'chão' }] }, projeto),
          salvarGrafico(`${sufixo}_vz`, { titulo: `Falha de motor — ${cen.nome} (${versao}): velocidade vertical`, x: { rotulo: 't após a falha (s)' }, y: { rotulo: 'vz (m/s)' }, series: series.vz, referencias: [{ y: -LIMITE_TREM_M_S, rotulo: 'limite trem −3 m/s' }] }, projeto),
          salvarGrafico(`${sufixo}_rolagem`, { titulo: `Falha de motor — ${cen.nome} (${versao}): rolagem`, x: { rotulo: 't após a falha (s)' }, y: { rotulo: 'φ (graus)' }, series: series.phi }, projeto),
        ];
        for (const t of testes) if (t.id.startsWith(`8.${cen.id}.`)) t.graficos = g;
      }
    }
    const json = { agente: 15, semente: op.semente ?? SEMENTE, versao_projeto: versao, data: new Date().toISOString(),
      limite_trem_pouso_m_s: LIMITE_TREM_M_S,
      observacoes: 'Teste 8 (falha de motor). Original não paira (bateria 8C ≈ 382 kW < ~435 kW): começa no ar e já desce antes da falha (ver medido.na_falha). ' +
        (versao === 'diag_bateria_folgada' ? 'VERSÃO DE DIAGNÓSTICO: C_max = 12, só para separar o limite da bateria.' : ''),
      testes };
    const caminho = op.salvar === false ? null : salvarResultados('a15_falhas', json, projeto);
    saida.push({ versao, json, caminho, auditorias });
  }
  return saida;
}

// ------------------------------------------------------------------------------------------ CLI
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const t0 = Date.now();
  for (const s of executarA15()) {
    console.log(`\n== ${s.versao} → ${s.caminho}`);
    const T = s.json.testes[0].medido;
    console.log(`teoria: W = ${T.peso_N} N, Σ3 rotores = ${T.empuxo_max_3_rotores_N} N (${T.razao_empuxo_max_peso}·W), P/motor p/ pairar c/ falha = ${T.potencia_por_motor_para_pairar_com_falha.k1_12.P_eixo_por_motor_kW} kW`);
    for (const t of s.json.testes.slice(1)) {
      const m = t.medido;
      console.log(`${t.id.padEnd(22)} ${t.aprovado ? 'SOBREVIVEU' : 'NÃO      '} h0=${m.na_falha.h_rodas_m} vz0=${m.na_falha.vz_m_s} toque=${m.v_toque_vertical_m_s} vimp=${m.v_impacto_max_m_s} dano=${m.dano_casco} φmax=${m.rolagem_max_graus} θmax=${m.arfagem_max_graus} t=${m.t_ate_parar_s} d=${m.distancia_ate_parar_m} E=${m.energia_pos_falha_kWh} ${t.observacoes}`);
    }
  }
  console.log(`\n${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
