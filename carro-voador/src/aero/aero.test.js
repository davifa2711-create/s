// Testes de unidade da aerodinâmica (agente 3). Rodar: node --test src/aero/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Aerodinamica, polarReferencia, arrastoParasitaDetalhado } from './aerodinamica.js';

const projeto = JSON.parse(fs.readFileSync(new URL('../../projeto.json', import.meta.url)));
const V = projeto.missao_referencia.V_cruzeiro_m_s; // 55,6 m/s
const rho = projeto.constantes.rho0;
const q = 0.5 * rho * V * V; // [Pa]
const S = projeto.asa.area_m2;
const g = projeto.constantes.g;
const W = projeto.massa.mtow_kg * g; // [N]
const graus = Math.PI / 180;

// CG aproximado (média ponderada dos itens) com x forçado em +0,02 m de O, como pedido
const cgY = projeto.massa.itens.reduce((s, it) => s + it.massa_kg * it.pos_m[1], 0) /
  projeto.massa.itens.reduce((s, it) => s + it.massa_kg, 0);
const CG = [0.02, cgY, 0];

/** Escoamento uniforme: carro com α (e β) em relação ao ar. w = −u. */
const uniforme = (alfa, beta = 0, Vv = V) => {
  const u = [Vv * Math.cos(alfa) * Math.cos(beta), -Vv * Math.sin(alfa) * Math.cos(beta), Vv * Math.sin(beta)];
  const w = [-u[0], -u[1], -u[2]];
  return () => w;
};
const ent = (alfa, extra = {}) => ({ w_ar: uniforme(alfa, extra.beta ?? 0), rho, abertura_asa: 1, flap_rad: 0,
  aileron_rad: 0, profundor_rad: 0, leme_rad: 0, ...extra });

const soAsa = new Aerodinamica(projeto, CG, { corpo: false, empenagem: false });
const completo = new Aerodinamica(projeto, CG);
const A = projeto.asa;
const k = 1 / (Math.PI * A.oswald_e * A.alongamento);
const a3d = A.perfil.inclinacao_2d_por_rad / (1 + A.perfil.inclinacao_2d_por_rad * k);
const CLw = (r) => r.L_N / (q * S);
const CDw = (r) => r.D_N / (q * S);

test('asa isolada: CL linear com inclinação 3D esperada', (t) => {
  const pts = [];
  for (let d = -3; d <= 6; d += 1) pts.push([d * graus, CLw(soAsa.calcular(ent(d * graus)))]);
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p[0], 0) / n, my = pts.reduce((s, p) => s + p[1], 0) / n;
  const incl = pts.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
  t.diagnostic(`inclinação 3D medida = ${incl.toFixed(4)} /rad, esperada ${a3d.toFixed(4)} /rad`);
  assert.ok(Math.abs(incl / a3d - 1) < 0.01);
  // α0 da asa no eixo do corpo = α0_perfil − incidência
  for (const [al, cl] of pts) assert.ok(Math.abs(cl - a3d * (al + A.incidencia_rad - A.perfil.alfa0_limpo_rad)) < 0.01);
  const alfaCruz = 0.52 / a3d + A.perfil.alfa0_limpo_rad - A.incidencia_rad;
  const r = soAsa.calcular(ent(alfaCruz));
  t.diagnostic(`α do corpo para CL_asa = 0,52: ${(alfaCruz / graus).toFixed(2)}° (CL medido ${CLw(r).toFixed(4)})`);
});

test('polar da asa isolada = cd0_perfil + CL²/(π e AR) (erro < 5%)', (t) => {
  let pior = 0;
  for (let d = -4; d <= 9; d += 1) {
    const r = soAsa.calcular(ent(d * graus));
    const CL = CLw(r), CD = CDw(r);
    const esp = A.perfil.cd0_perfil + CL * CL * k;
    pior = Math.max(pior, Math.abs(CD / esp - 1));
  }
  t.diagnostic(`maior erro relativo da polar = ${(pior * 100).toFixed(2)} %`);
  assert.ok(pior < 0.05);
});

test('CLmax 3D: limpo ≈ 1,35 e com flaps máximos ≈ 1,6 (varredura externa)', (t) => {
  const varre = (flap) => {
    let m = -Infinity, am = 0;
    for (let d = 0; d <= 30; d += 0.1) {
      const c = CLw(soAsa.calcular(ent(d * graus, { flap_rad: flap })));
      if (c > m) { m = c; am = d; }
    }
    return [m, am];
  };
  const [cl0, a0] = varre(0), [clf, af] = varre(A.flap.deflexao_max_rad);
  t.diagnostic(`CLmax limpo = ${cl0.toFixed(3)} em α = ${a0.toFixed(1)}°; com flaps = ${clf.toFixed(3)} em α = ${af.toFixed(1)}°`);
  t.diagnostic(`calibração: clmax local = ${soAsa.clmaxLocal.toFixed(3)}, efetividade de flap k = ${soAsa.kFlap.toFixed(3)}`);
  assert.ok(Math.abs(cl0 - A.CLmax_limpo) < 0.02);
  assert.ok(Math.abs(clf - A.CLmax_flaps) < 0.02);
  // estol sinalizado após o pico
  assert.equal(soAsa.calcular(ent(a0 * graus - 3 * graus)).estolada, false);
  assert.equal(soAsa.calcular(ent(a0 * graus + 6 * graus)).estolada, true);
});

test('continuidade de CL e CD em α ∈ [−180°, 180°] (asa e avião completo)', (t) => {
  for (const [nome, mod] of [['asa', soAsa], ['completo', completo]]) {
    for (const flap of [0, A.flap.deflexao_max_rad]) {
      let ant = null, maxSalto = 0;
      for (let d = -180; d <= 180; d += 1) {
        const r = mod.calcular(ent(d * graus, { flap_rad: flap }));
        const CL = CLw(r), CD = CDw(r);
        assert.ok(Number.isFinite(CL) && Number.isFinite(CD), `NaN em ${d}°`);
        assert.ok(r.F.every(Number.isFinite) && r.M.every(Number.isFinite));
        if (ant) {
          maxSalto = Math.max(maxSalto, Math.abs(CL - ant[0]), Math.abs(CD - ant[1]));
        }
        ant = [CL, CD];
      }
      t.diagnostic(`${nome}, flap ${flap.toFixed(2)} rad: maior salto entre graus = ${maxSalto.toFixed(3)}`);
      assert.ok(maxSalto <= 0.15);
    }
  }
});

test('efeito solo reduz arrasto induzido e aumenta inclinação', (t) => {
  const alfa = 4 * graus;
  const livre = soAsa.calcular(ent(alfa));
  const solo = soAsa.calcular(ent(alfa, { h_solo_m: 0.5 }));
  const CDi = (r) => CDw(r) - A.perfil.cd0_perfil;
  const fatorLivre = CDi(livre) / CLw(livre) ** 2, fatorSolo = CDi(solo) / CLw(solo) ** 2;
  t.diagnostic(`h = 0,5 m: φ = ${solo.phi_solo.toFixed(3)}; CDi/CL² livre ${fatorLivre.toFixed(5)}, solo ${fatorSolo.toFixed(5)}; CL ${CLw(livre).toFixed(3)} → ${CLw(solo).toFixed(3)}`);
  assert.ok(fatorSolo < 0.8 * fatorLivre);
  assert.ok(Math.abs(fatorSolo / fatorLivre - solo.phi_solo) < 0.05);
  assert.ok(CLw(solo) > CLw(livre));
});

test('sinais de profundor, aileron e leme conforme o contrato', (t) => {
  const alfa = 2 * graus;
  const base = completo.calcular(ent(alfa));
  const p = completo.calcular(ent(alfa, { profundor_rad: 0.1 }));
  const a = completo.calcular(ent(alfa, { aileron_rad: 0.1 }));
  const l = completo.calcular(ent(alfa, { leme_rad: 0.1 }));
  const f = completo.calcular(ent(alfa, { flap_rad: 0.3 }));
  t.diagnostic(`ΔMz(prof +0,1) = ${(p.M[2] - base.M[2]).toFixed(0)} N·m; ΔMx(ail +0,1) = ${(a.M[0] - base.M[0]).toFixed(0)} N·m; ΔMy(leme +0,1) = ${(l.M[1] - base.M[1]).toFixed(0)} N·m`);
  assert.ok(p.M[2] - base.M[2] < 0);
  assert.ok(a.M[0] - base.M[0] > 0);
  assert.ok(l.M[1] - base.M[1] > 0);
  assert.ok(f.CL_asa > base.CL_asa);
  // estabilidade direcional da deriva: β > 0 (ar da direita) → My < 0 (nariz para a direita) só com empenagem
  const soEmp = new Aerodinamica(projeto, CG, { asa: false, corpo: false });
  assert.ok(soEmp.calcular(ent(0, { beta: 3 * graus })).M[1] < 0);
});

/** dMz/dα e dFy/dα numéricos em torno de α; ponto neutro x_n = x_cg + (dMz/dα)/(dFy/dα). */
function pontoNeutro(mod, alfa, extra = {}) {
  const h = 0.5 * graus;
  const r1 = mod.calcular(ent(alfa - h, extra)), r2 = mod.calcular(ent(alfa + h, extra));
  const dM = (r2.M[2] - r1.M[2]) / (2 * h), dFy = (r2.F[1] - r1.F[1]) / (2 * h);
  const xn = mod.cg[0] + dM / dFy;
  return { dM, dFy, xn, ME: (mod.cg[0] - xn) / soAsa.c };
}

test('estabilidade longitudinal (dCm/dα), ponto neutro e margem estática com CG em x = +0,02 m', (t) => {
  // α em que a sustentação total ≈ peso a 55,6 m/s
  let lo = -5 * graus, hi = 10 * graus;
  for (let i = 0; i < 50; i++) {
    const m = 0.5 * (lo + hi);
    if (completo.calcular(ent(m)).L_N > W) hi = m; else lo = m;
  }
  const alfaC = 0.5 * (lo + hi);
  const rc = completo.calcular(ent(alfaC));
  t.diagnostic(`cruzeiro (L = W): α = ${(alfaC / graus).toFixed(2)}°, CL_asa = ${rc.CL_asa.toFixed(3)}, D = ${rc.D_N.toFixed(0)} N, CD_total = ${rc.CD_total.toFixed(4)}, L/D = ${(rc.L_N / rc.D_N).toFixed(2)}, Mz = ${rc.M[2].toFixed(0)} N·m`);

  const asaEmp = new Aerodinamica(projeto, CG, { corpo: false });
  const pa = pontoNeutro(asaEmp, alfaC);
  const pc = pontoNeutro(completo, alfaC);
  const cma = (p) => p.dM / (q * S * soAsa.c);
  t.diagnostic(`asa+empenagem: dCm/dα = ${cma(pa).toFixed(3)} /rad, ponto neutro x = ${pa.xn.toFixed(3)} m, margem estática = ${(pa.ME * 100).toFixed(1)} % c`);
  t.diagnostic(`asa+empenagem+corpo (Munk K·Vol = ${completo.munkKV.toFixed(2)} m³): dCm/dα = ${cma(pc).toFixed(3)} /rad, ponto neutro x = ${pc.xn.toFixed(3)} m, margem estática = ${(pc.ME * 100).toFixed(1)} % c`);
  assert.ok(pa.dM < 0, 'asa+empenagem deve ser estável');
  if (pc.dM < 0) t.diagnostic('avião completo ESTÁVEL em arfagem com CG em +0,02 m');
  else t.diagnostic('AVISO DE PROJETO: avião completo INSTÁVEL em arfagem com CG em +0,02 m (limitação do projeto, não do modelo)');
  // O momento de Munk tem de ser desestabilizante (modelo), qualquer que seja o resultado global
  assert.ok(pc.dM > pa.dM);
  assert.ok(Number.isFinite(pc.xn));
});

test('asa recolhida não gera sustentação', () => {
  const r = soAsa.calcular(ent(5 * graus, { abertura_asa: 0 }));
  assert.ok(Math.abs(r.F[0]) < 1e-9 && Math.abs(r.F[1]) < 1e-9 && r.CL_asa === 0);
  const soCorpo = new Aerodinamica(projeto, CG, { asa: false, empenagem: false });
  const c1 = soCorpo.calcular(ent(5 * graus, { abertura_asa: 0 }));
  const c2 = completo.calcular(ent(5 * graus, { abertura_asa: 0, empenagem: false }));
  assert.ok(Math.abs(c2.componentes.corpo.F[1] - c1.F[1]) < 1e-6);
  assert.equal(c2.componentes.asa, null);
  // abertura parcial: sustentação cresce com a abertura
  const L = [0.25, 0.5, 1].map((s) => soAsa.calcular(ent(5 * graus, { abertura_asa: s })).L_N);
  assert.ok(L[0] < L[1] && L[1] < L[2] && L[0] > 0);
});

test('arrasto do corpo em estrada (abertura 0) e polar de referência', (t) => {
  const soCorpo = new Aerodinamica(projeto, CG, { asa: false, empenagem: false });
  const V100 = 100 / 3.6;
  const r = soCorpo.calcular({ w_ar: () => [-V100, 0, 0], rho, abertura_asa: 0 });
  const esp = 0.5 * rho * projeto.corpo.Cd_frontal * projeto.corpo.area_frontal_m2 * V100 ** 2;
  t.diagnostic(`arrasto aerodinâmico do corpo a 100 km/h = ${r.D_N.toFixed(1)} N`);
  assert.ok(Math.abs(r.D_N - esp) < 1e-6);
  assert.ok(Math.abs(polarReferencia(projeto, 0.52) - 0.0459) < 5e-4);
});

test('CD0 equivalente do avião inteiro vs 0,030 do projeto', (t) => {
  const det = arrastoParasitaDetalhado(projeto);
  for (const [nome, v] of Object.entries(det.componentes_m2)) {
    t.diagnostic(`  ${nome}: ${v.toFixed(4)} m² → ΔCD0 = ${(v / S).toFixed(4)}`);
  }
  t.diagnostic(`CD0 equivalente (soma) = ${det.CD0_equivalente.toFixed(4)} (${det.total_m2.toFixed(3)} m²) vs projeto ${det.CD0_referencia_projeto} → ${det.razao_sobre_referencia.toFixed(2)}×`);
  // medido no modelo completo: CD no α de sustentação total nula menos o induzido residual
  let lo = -10 * graus, hi = 5 * graus;
  for (let i = 0; i < 50; i++) {
    const m = 0.5 * (lo + hi);
    if (completo.calcular(ent(m)).L_N > 0) hi = m; else lo = m;
  }
  const r0 = completo.calcular(ent(0.5 * (lo + hi)));
  t.diagnostic(`modelo completo com L = 0 (α = ${(0.5 * (lo + hi) / graus).toFixed(2)}°): CD_total = ${r0.CD_total.toFixed(4)}`);
  assert.ok(Math.abs(r0.CD_total - det.CD0_equivalente) < 0.01);
  assert.ok(det.CD0_equivalente > det.CD0_referencia_projeto);
});

test('continuidade de F e M com a abertura da asa de 0 a 1 (sem degrau nem pico de downwash)', (t) => {
  for (const alfa of [2 * graus, 8 * graus]) {
    let ant = null, maxDF = 0, maxDM = 0, maxEps = 0;
    for (let i = 0; i <= 2000; i++) {
      const s = i / 2000;
      const r = completo.calcular(ent(alfa, { abertura_asa: s }));
      assert.ok(r.F.every(Number.isFinite) && r.M.every(Number.isFinite));
      maxEps = Math.max(maxEps, Math.abs(r.downwash_rad));
      if (ant) {
        for (let j = 0; j < 3; j++) {
          maxDF = Math.max(maxDF, Math.abs(r.F[j] - ant.F[j]));
          maxDM = Math.max(maxDM, Math.abs(r.M[j] - ant.M[j]));
        }
      }
      ant = r;
    }
    t.diagnostic(`α = ${(alfa / graus).toFixed(0)}°: maior ΔF = ${maxDF.toFixed(1)} N, ΔM = ${maxDM.toFixed(1)} N·m por Δabertura = 0,0005; ε máx = ${maxEps.toFixed(4)} rad`);
    // asa inteira a 8° gera ~17 kN; por passo de 1/2000 a variação deve ser ≪ 100 N e ≪ 200 N·m
    assert.ok(maxDF < 100 && maxDM < 200);
    // ε não pode passar do valor de asa aberta
    const eAberta = Math.abs(completo.calcular(ent(alfa)).downwash_rad);
    assert.ok(maxEps <= eAberta + 1e-9);
  }
});

test('arrasto axial do corpo cresce com a derrapagem (vento lateral na estrada)', (t) => {
  const V100 = 100 / 3.6;
  const estrada = new Aerodinamica(projeto, CG); // modo estrada: abertura 0 (empenagem presente)
  const r0 = estrada.calcular({ w_ar: () => [-V100, 0, 0], rho, abertura_asa: 0 });
  const r1 = estrada.calcular({ w_ar: () => [-V100, 0, -10], rho, abertura_asa: 0 });
  const r2 = estrada.calcular({ w_ar: () => [-V100, 0, 10], rho, abertura_asa: 0 });
  t.diagnostic(`100 km/h: −F_x sem vento = ${(-r0.F[0]).toFixed(1)} N; com 10 m/s lateral = ${(-r1.F[0]).toFixed(1)} N; F_z = ${r1.F[2].toFixed(1)} N`);
  const c0 = -r0.componentes.corpo.F[0], c1 = -r1.componentes.corpo.F[0];
  t.diagnostic(`só carroceria: ${c0.toFixed(1)} N → ${c1.toFixed(1)} N (a deriva em β ≈ 20° dá componente de "vela" para frente)`);
  assert.ok(c1 > 1.25 * c0 && -r1.F[0] > -r0.F[0]);
  assert.ok(Math.abs(r1.F[0] - r2.F[0]) < 1e-9 && r1.F[2] < 0 && r2.F[2] > 0);
  // saturação contínua acima de 20°
  let ant = null;
  for (let b = 0; b <= 60; b += 0.5) {
    const bb = b * graus;
    const r = estrada.calcular({ w_ar: () => [-30 * Math.cos(bb), 0, 30 * Math.sin(bb)], rho, abertura_asa: 0 });
    const fx = r.componentes.corpo.F[0];
    if (ant !== null) assert.ok(Math.abs(fx - ant) < 15, `salto em β = ${b}°`);
    ant = fx;
  }
});
