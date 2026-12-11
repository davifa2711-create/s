# Agente 22 — Caçador de erros

Revisão de `src/` (física, rotores, aero, atmosfera, bateria, estrada, `sim/veiculo.js`; `controle/` só lido, está em
afinação) e testes de estresse a dt = 1/240 s. Nenhum arquivo do simulador foi alterado. Scripts em `avaliacao/a22_*.mjs`
(rodar da raiz `carro-voador/`, ex.: `node avaliacao/a22_cenarios.mjs [filtro]`). Linhas referem-se ao estado atual do código.

## O que está sólido (verificado)

- **Determinismo**: duas instâncias com a mesma semente (piloto + Dryden + vento 10 m/s), intercaladas ou em sequência,
  dão estado idêntico bit a bit após 40 s; semente diferente muda o resultado (`a22_determinismo_desempenho.mjs`).
  Não há dependência da ordem entre instâncias (o cache de calibração da asa é só leitura após criado).
- **Nenhum NaN/Infinity** nos 25 cenários físicos de `a22_cenarios.mjs` (queda de 200 m, de cabeça para baixo, vento de 30 m/s
  + W20 = 30 no chão e no ar, rampas, rotor falho + saturação, ρ a 4000 m, bateria esgotada no ar, voo para trás,
  queda plana com asa (α ≈ 90°), δ no limite e comando de δ = 100 rad, braços dobrando em voo, giro livre de 37 rad/s).
- SoC nunca < 0 (corte por `I_soc`); temperatura da bateria plausível (42,5 °C após 441 s a 400 kW); |q| = 1;
  integrador de rotação conserva energia e |L| (erro < 1e-11 até |ω| = 200 rad/s, 10 s).
- Integradores do controle estão todos limitados (`clamp`); ângulos acumulados (`angulo_pa_rad`, `angulo` das rodas) usam `%`.
- **Desempenho**: 14 ms de CPU por s simulado parado no chão, 22 ms/s em missão com piloto + Dryden, 31,5 ms/s em voo à
  frente com asa aberta (32–70× tempo real). Perfil (`--cpu-prof`): 19 % coletor de lixo, `secao` 10 %, `w_ar` 7,5 %,
  getter `Rotor.posicao` 5,5 % (aloca 2 arrays por chamada, chamado 4× por ponto aerodinâmico). Sem gargalo; otimização
  opcional: calcular `posicao`/`eixo` de cada rotor uma vez por passo.

---

## Achados (ordenados por gravidade)

### 1. ALTO — Repartição do teto de potência da bateria entre rotores trava um rotor "faminto"
- **Arquivo**: `src/sim/veiculo.js:155-172` (`frac = P_rot_ant[i] / somaAnt`).
- **Reproduzir**: `node avaliacao/a22_reparticao_potencia.mjs` (corpo preso; rotores 2–4 com T_cmd alto, rotor 1 vai de 0 ao mesmo T_cmd).
- **Efeito**: a fração de cada rotor é a sua parcela da potência do passo anterior. Quando a soma está perto de
  `P_disponivel_max_W` (≈ 382 kW — o que acontece em todo pairar com o projeto original), o rotor que estava com pouca
  potência não recupera a parcela: com T_cmd = 3600 N nos quatro, 3 s depois o rotor 1 está em **399 N / 6,3 kW** e os
  outros em 3551 N / 122 kW; com 3300 N, estaciona em 1962 N. `bateria.limitada` continua `false` (o corte é feito
  no rotor), então o controle não vê a causa. Em voo isso tira a autoridade diferencial (atitude/guinada) justamente
  no limite de potência e após uma falha/realocação.
- **Correção**: repartir pelo pedido **atual** — p.ex. calcular a potência elétrica que cada rotor precisaria para o seu
  T_cmd (`desempenho`) e, se a soma exceder o teto, escalar proporcionalmente (ou "water-filling"); alternativa mínima:
  `frac` proporcional a T_cmd^1,5 do passo atual. Sinalizar em `tele` quando o teto da bateria cortou os rotores.

### 2. ALTO — Pontos de casco "fantasmas": ponta da asa e braços contam mesmo com a asa recolhida / braços dobrados
- **Arquivo**: `src/fisica/contato.js:163-172` (pontos fixos de `projeto.geometria.casco_pontos_m`) e `src/sim/veiculo.js:205`
  (nenhuma informação de `abertura_asa`/`abertura_braco` é passada).
- **Reproduzir**: `node avaliacao/a22_casco_fantasma.mjs` (estrada, 30 m/s, esterço máximo, asa e braços fechados).
- **Efeito**: o carro rola 27° e fica **apoiado na ponta da asa aberta inexistente** `[0,12; 0,98; 4,5]` (Fn = 45 kN),
  com `dano = true`. Também impede o capotamento/deitar de lado (cenário `de_lado_no_chao`: o carro "nasce" com 3,5 m de
  penetração e é catapultado). Pontos dos braços `[±2,7; 0,45; ±1,3]` valem com braços dobrados.
- **Correção**: `ContatoCasco.calcular(estado, terreno, { abertura_asa, abertura_braco })`; escalar z dos pontos da asa
  por `abertura_asa` (como em `_faixasAsa`) e interpolar os pontos dos braços entre `posicoes_dobrado_m` e `posicoes_m`.

### 3. MÉDIO — Downwash na cauda explode com a asa quase recolhida + salto em abertura = 1e-3
- **Arquivo**: `src/aero/aerodinamica.js:362-368` e `:384` (`eps = 2·CL/(π·ARef)·φ`, `ARef = AR·abertura`).
- **Reproduzir**: `node avaliacao/a22_aero_abertura.mjs` (V = 40 m/s, α = 5°).
- **Efeito**: com 0,11 % de abertura o downwash salta de 0 para 0,14 rad e Mz de 349 para **2421 N·m**; pico de 0,25 rad e
  **3961 N·m** (cabrar) com 1 % de abertura; a sustentação total fica negativa (−1,3 kN) até ~10 % de abertura. Ocorre
  durante os 8 s de abertura/fecho da asa (e sob a esteira dos rotores em pairar).
- **Correção**: o downwash de uma asa de envergadura pequena não alcança a cauda: usar ε ∝ L_asa (ex.: `2·C·S_ef/(π·b_ef²)`
  multiplicado por um fator de alcance `≈ min(1, b_ef/ b)`), ou interpolar ε por `abertura`; remover o degrau tratando
  abertura → 0 de forma contínua (sem o corte em 1e-3, ou com rampa).

### 4. MÉDIO — Entradas não finitas envenenam a simulação permanentemente
- **Arquivos**: `src/sim/veiculo.js:146-150` (`clamp(NaN)` devolve NaN e fica em `this.sup` para sempre);
  `src/rotores/rotor.js:268-277` (`_empuxoPorPotencia` com `Tmax = Infinity`: `m = Infinity`, `P = NaN`, devolve `Infinity`).
- **Reproduzir**: `node avaliacao/a22_determinismo_desempenho.mjs` (parte 3). Também `a22_modulos.mjs` (Rotor `T_cmd=Infinity` → T = 0 isolado).
- **Efeito**: um único passo com `profundor_rad: NaN` deixa `sup.profundor_rad = NaN` e o estado do corpo NaN depois que o
  comando volta ao normal. `T_cmd_N = Infinity` (ex.: divisão por zero no controle) → `T_N = Infinity` e estado NaN em 3
  passos; no módulo isolado o mesmo comando dá empuxo **zero**. `flap/aileron NaN` direto em `Aerodinamica` → F NaN.
- **Correção**: na montagem, sanear comandos (`Number.isFinite(x) ? x : 0`) e limitar `T_cmd_N` a um máximo finito
  (ex.: T com Pmax em pairar × 2); no rotor, `if (!Number.isFinite(Tmax)) Tmax = Tteto`.

### 5. MÉDIO — Motor de roda girando ao contrário "regenera" com 1/η (cria energia)
- **Arquivo**: `src/estrada/rodas.js:263` e `:301` (`P_el = P_mec_motor/η` também quando `P_mec_motor < 0`).
- **Reproduzir**: `node avaliacao/a22_re_regen.mjs` (v = −10 m/s, acelerador 0,5).
- **Efeito**: com torque de tração e Ω < 0 a potência mecânica é negativa e a elétrica vira −P_mec/0,85: **−60,8 kJ elétricos
  para −51,7 kJ mecânicos (117,6 %)** — a bateria recebe mais do que a roda entregou.
- **Correção**: separar sinais por roda: `P_el += Pm > 0 ? Pm/η : Pm·η` (ou tratar o caso como freio regenerativo com o
  limite de `C_max_regen`). Obs.: não há marcha à ré (`acelerador ∈ [0,1]`), então "velocidade para trás" só ocorre rolando.

### 6. MÉDIO — Estado inicial `'chao'` ignora a declividade do terreno
- **Arquivo**: `src/sim/veiculo.js:88-91` (só `terreno.altura(0,0)`; atitude nivelada).
- **Reproduzir**: `node avaliacao/a22_rampa_inicio.mjs`.
- **Efeito**: as rodas dianteiras nascem enterradas: Fz de 12,8 kN (5 %) a **66 kN** (30 %) contra 2,9 kN estáticos;
  em 20 % o casco penetra 0,2 m e θ chega a 29°; em **30 % o carro é catapultado, capota de costas** e marca dano.
- **Correção**: posicionar com `θ = atan(declividade)` e altura pelo ponto das rodas (ou assentar com alguns passos de
  pré-equilíbrio sem registrar); aceitar `estadoInicial: { chao: true, x, z }`.

### 7. MÉDIO — Oscilação passo a passo (chatter) de Ω da roda e Fx do pneu em toques duros
- **Arquivo**: `src/estrada/rodas.js:238-251` e `:276-282` (linearização de Fx em torno do Ω antigo; corpo integrado
  explicitamente — rigidez de pneu em baixa velocidade D·B·C/σ ≈ 2 MN/m com I/r² ≈ 11 kg na roda).
- **Reproduzir**: `node avaliacao/a22_rodas_chatter.mjs`; trecho da queda de 200 m em `a22_cenarios.mjs`.
- **Efeito**: em queda **vertical** de 2 m (v_toque 6 m/s) aparecem |Fx| de 31,7 kN alternando sinal (10 inversões) e Ω
  trocando de sinal; a 5 m: 50 inversões, 36 kN. Na queda de 200 m, Ω alterna −32/+41 rad/s e Fx ±66 kN a cada passo.
  Toques ≤ 4 m/s estão limpos.
- **Correção**: limitar |κ_t| e |Fx| a μ·Fz já na linearização (usar a secante, não a tangente, quando |κ| > κ_pico),
  sub-passos internos da roda quando Fz·B·C·dt²·r²/(σ·I) > ~1, ou filtrar Fz no estado do pneu.

### 8. MÉDIO — Torque de reação "fantasma" após falha de rotor em voo à frente
- **Arquivo**: `src/rotores/rotor.js:355` (`Q = P/Ω`) com `:252-256` (Ω ∝ fatorMotor, P_ind = κ·T·(V_z+v_i)).
- **Reproduzir**: `node avaliacao/a22_modulos.mjs` (seção "Rotor falho em cruzeiro").
- **Efeito**: após `falhar()` a 55 m/s, T e Ω decaem com o mesmo τ e a razão fica constante: Q permanece em **≈ 285 N·m
  (o valor de cruzeiro) por 0,85 s com P ≈ 0**, e depois some em degrau quando Ω < 1e-6. Momento espúrio de guinada/rolagem
  logo no instante crítico da falha.
- **Correção**: com motor desligado o torque de eixo é 0 (ou −torque de moinho); usar `Q = ativo ? P/max(Ω, Ω_min) : 0`
  com decaimento τ, e não deixar `fatorMotor` levar Ω a zero mais rápido que a potência.

### 9. MÉDIO-BAIXO — Rodas no ar com acelerador aceleram sem limite
- **Arquivo**: `src/estrada/rodas.js:196-199` e `:252-257` (sem rotação máxima do motor, sem arrasto/atrito de mancal no ar).
- **Reproduzir**: `node avaliacao/a22_cenarios.mjs rodas_no_ar` e `node avaliacao/a22_cenarios.mjs rampa_acelerando`.
- **Efeito**: em 30 s no ar, Ω = **507 rad/s** (periferia a 167 m/s ≈ 600 km/h) consumindo potência; com acelerador 0,05
  e o carro capotado, Ω continua subindo (157 rad/s em 8 s). No toque, o pneu recebe escorregamento enorme.
- **Correção**: rotação máxima do motor (ex.: V_max/r), arrasto de mancal ∝ Ω, ou desligar tração quando nenhuma roda
  toca há > 0,5 s.

### 10. BAIXO — Rotor consome acima do teto e a telemetria de potência não fecha com a bateria
- **Arquivos**: `src/rotores/rotor.js:271` e `:325-352` (com `P_lim = 0` o empuxo vai a 0 mas o perfil a 35 % de Ω continua
  consumindo 1,3 kW/rotor); `src/sim/veiculo.js:211-214` (forças dos rotores não são reduzidas quando `P_fornecida < P_demanda`).
- **Reproduzir**: `node avaliacao/a22_cenarios.mjs bateria_esgotada` (após esgotar: `P_rotores = 5,26 kW`, `bateria.P_W = 0`);
  `a22_modulos.mjs` ("teto elétrico = 0 W").
- **Efeito**: energia consumida que a bateria não forneceu (pequena); auditorias de conservação falham por isso.
  Também P_eixo(T) não é monotônico em T pequeno em descida (P(20 N) < P(0)), o que viola a hipótese da bisseção.
- **Correção**: quando `P_lim < P(T=0)`, reduzir `fatorMotor`/Ω; na montagem, se `resBat.fator < 1`, escalar `F/M` dos
  rotores (ou repetir o passo do rotor com o teto real).

### 11. BAIXO — Telemetria compartilha arrays com o estado físico
- **Arquivo**: `src/sim/veiculo.js:258` (`pos_m: est.pos, vel_m_s: est.vel, q: est.q, omega_rad_s: est.omega`) e `:264` (`cg_O_m`).
- **Reproduzir**: `a22_determinismo_desempenho.mjs` parte 2 — alterar `tele.pos_m[1] += 100` move o carro 100 m.
- **Correção**: copiar (`[...est.pos]`) ou `Object.freeze` na telemetria/`mi.cg_O_m`.

### 12. BAIXO — Contato do casco ignora a carga (massa/inércia) da simulação
- **Arquivo**: `src/sim/veiculo.js:59` (`new ContatoCasco(projeto, cg)` sem `this.mi`: recalcula a inércia de projeto).
- **Efeito**: com `op.carga` (ocupante removido, CG deslocado, braços dobrados) as rigidezes/amortecimentos do casco são
  afinados para outra massa efetiva. **Correção**: `new ContatoCasco(projeto, cg, this.mi)`.

### 13. BAIXO — Estado `pairando` começa com motores parados
- **Arquivo**: `src/sim/veiculo.js:54-56` / `src/rotores/rotor.js:193-200` (`T_N = 0`, `fatorMotor = 0`).
- **Efeito**: o carro "pairando" cai livremente nos primeiros ~0,1–0,2 s até o empuxo subir (τ = 0,05 s).
- **Correção**: opção `T_inicial_N`/`fatorMotor = 1` no Rotor quando `estadoInicial.pairando`.

### 14. BAIXO — Validação de entradas físicas
- `isa(0, −300)` → ρ = −29,8 kg/m³ (`src/atmosfera/isa.js:57-58`), alcançável via `op.T_ambiente_C < −273`;
  `Bateria` com T = −270 °C → R = 5,8e306 Ω (`src/bateria/bateria.js:146`); `Rotor` com ρ = 0 → M/H NaN
  (`rotor.js:183,226`). Sugestão: `assert`/clamp no construtor (T > 150 K, ρ > 1e-4).
- `integrar` (`src/fisica/corpo_rigido.js:41-49`): o ponto fixo de 20 iterações não converge para |ω|·dt grande
  (|ω| = 1000 rad/s: erro de energia 0,9 % em 10 s). Fora do envelope; informativo.

### 15. BAIXO — Estruturas que crescem sem limite
- `registro` (`veiculo.js:299-314`): 34 séries a 10 Hz, sem teto (≈ 10 MB/h no navegador).
- `Vento.rajadas` (`vento.js:268`): cada tecla V em `main.js:64` adiciona uma rajada que é percorrida para sempre.
- Sugestão: buffer circular no registro do app; podar rajadas terminadas.

---

## Observações fora do escopo de "bug" (para o principal / agente 23)

- **O projeto original não decola com o controle**: missão `desdobrar → decolar` fica 90 s em `decolar` com vento calmo
  (`a22_determinismo_desempenho.mjs`; trajetória: y fica em 1,0 m, rotores ≈ 3100 N, P ≈ 380 kW). Causas medidas:
  teto da bateria (8 C ≈ **382 kW** em SoC 0,9) ≈ potência de pairar (368 kW a T = W/4) e **download da esteira sobre o
  corpo de 1,41 kN (12 % do peso)**. Parte disso é geométrica: com braços abertos os discos (y = 0,45 m, z = ±1,3 ± 1,0 m)
  cruzam a fuselagem (|z| ≤ 0,95 m, y de −1 a +1 m) — os pontos de planta do corpo ficam a 0,45 m sob o disco.
  Isso mascara qualquer teste de voo; vale conferir antes de avaliar o controle.
- Em curva de 30 m/s com esterço máximo o carro (CG alto, bitola 1,6 m) chega ao limite de capotamento (t/2h ≈ 0,94 g < μ = 1);
  hoje quem o segura é o ponto fantasma da asa (achado 2).

## Scripts

| script | o que faz |
|---|---|
| `a22_util.mjs` | invariantes (não finitos, SoC, T_bat, P < 0, empuxo com braço dobrado, CL com asa recolhida, |q|, |ω|, |v|) |
| `a22_cenarios.mjs [filtro]` | 25 cenários de borda com comandos fixos (`COMANDO_NEUTRO`) |
| `a22_modulos.mjs` | chamadas diretas: Rotor, resolverInducao, Aerodinamica (varredura de α, abertura, w = 0, ρ = 0), Bateria, isa, Vento, integrar |
| `a22_determinismo_desempenho.mjs` | determinismo bit a bit, ordem entre instâncias, mutação via tele, NaN, CPU por s simulado |
| `a22_reparticao_potencia.mjs` | achado 1 |
| `a22_casco_fantasma.mjs` | achado 2 |
| `a22_aero_abertura.mjs` | achado 3 |
| `a22_re_regen.mjs` | achado 5 |
| `a22_rampa_inicio.mjs` | achado 6 |
| `a22_rodas_chatter.mjs` | achado 7 |
