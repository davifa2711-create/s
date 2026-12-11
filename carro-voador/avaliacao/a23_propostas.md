# Agente 23: propostas de correção do projeto

Resultado: `projeto_corrigido.json` (mesmo esquema de `projeto.json`, `"versao": "corrigido"`). Não alterei nenhum arquivo do
simulador. Todos os números "medido" abaixo vêm dos módulos reais. Nenhum foi copiado da referência.

| Script | O que faz |
|---|---|
| `node avaliacao/a23_gerar.mjs` | Gera `projeto_corrigido.json` com o laço de massa. Opções: `--dens 250`, `--D 2.2`, `--Cd 0.30`, `--sem-volume`, `--xbag -1.4` etc. |
| `node avaliacao/a23_avaliar.mjs <projeto> [--json saída]` | Mede pairar (Simulacao integrada), T/W, cruzeiro equilibrado, margens, varredura de V, missão com a Bateria real e estrada. |
| `[FATOR_ESTEIRA=1.03] node avaliacao/a23_missao_piloto.mjs <dist_m> [projeto…]` | Roda a missão com o `PilotoAutomatico`. |
| `node avaliacao/a23_falha_parcial.mjs [projeto…]` | Falha de um motor do rotor 1 (análise e Simulacao com comandos fixos). |
| `node src/referencia/calculos.js projeto_corrigido.json` | Recalcula a referência: as 28 grandezas conferem com erro abaixo de 0,3 %. |

Saídas gravadas: `avaliacao/a23_medidas_original.json` e `avaliacao/a23_medidas_corrigido.json`.

## Revisão 2: falha de um motor em pairar (2 motores por rotor)

> **O `projeto_corrigido.json` atual é a revisão 2.** As seções seguintes descrevem a revisão 1 (MTOW 1281,8 kg), que
> continua válida em tudo exceto nos números desta tabela.

- **Problema** (agente 15, `resultados/corrigido/a15_falhas.json`): com um motor parado em pairar ou subida, o carro cai
  em todas as versões.
- **Causa:** com 1 motor por rotor, sobra só o par diagonal oposto. Medi na revisão 1 com comandos fixos:
  ΣT = 2 × 4025 N, margem de empuxo de 0,652·W, a_y = −3,4 m/s².
- **Mudança:** `rotores.motores_por_rotor = 2`. `Pmax_eixo_W` é a potência total do rotor: com um motor parado o teto do
  rotor cai para Pmax/2.
- **Critério de equilíbrio com falha:** T1 = T4 e T2 = T3, nível do mar, fora do solo. A margem é
  (2·T(Pmax/2) + 2·T(Pmax))/W ≥ 1,05. A bateria (8C) tem de entregar essa potência no SoC do fim da missão (0,25).
- **Massa dos motores:** 5 kW/kg do total instalado mais 2 kg por inversor extra.
- **Laço de massa:** refeito (pairar ∝ m^1,5, energia, bateria) e convergiu em 5 iterações.

| Parâmetro | Revisão 1 | **Revisão 2** |
|---|---:|---:|
| `rotores.motores_por_rotor` | 1 | **2** |
| `rotores.Pmax_eixo_W` (total do rotor) | 110 000 | **115 000** (2 × 57,5 kW) |
| `rotores.massa_motor_kg` (2 motores + inversor extra) | 22 | **25** (23 + 2) |
| `bateria.capacidade_instalada_kWh` / massa | 55 / 275 kg | **56 / 280 kg** (R 0,0447 Ω, hA 222 W/K) |
| Estrutura (fuselagem + asa + empenagem) | 338,1 | 341,1 kg |
| **MTOW** | 1281,8 kg | **1304,0 kg** |

| Medido | Revisão 1 | Revisão 2 |
|---|---:|---:|
| Falha de 1 motor: margem de empuxo (sim, comandos fixos T1 = T4 = T(Pmax/2), T2 = T3 = T(Pmax)) | 0,652 (cai a −3,4 m/s²) | **1,052** (a_y = +0,51 m/s²). Análise do rotor: 1,059 |
| Falha: empuxos [T1, T2, T3, T4] | [0, 4025, 4025, 0] N | [2597, 4126, 4126, 2619] N |
| Falha: P elétrica no máximo / no equilíbrio | — | 386 / 351 kW |
| Falha: P máxima da bateria em SoC 0,25 / 0,9 | — | 412 / 471 kW (não limitou) |
| Falha: desequilíbrio de guinada (2·(Q2 − Q1)) | — | 355 N·m |
| Pairar normal (sim) | 336,4 kW (5,8C) | 345,2 kW (5,8C) |
| T/W normal | 1,284 | 1,300 |
| Cruzeiro a 50 m/s | 111,6 kW, L/D 7,76 | 112,8 kW, L/D 7,81 |
| Missão de referência (Bateria real) | 35,7 kWh de 44,0, reserva 21,1 % | 36,4 kWh de 44,8, **reserva 21,1 %** (SoC final 0,244) |
| Missão de 30 km com piloto (`FATOR_ESTEIRA=1.03`) | 34,0 kWh, SoC 0,278 | 34,7 kWh, SoC 0,278 |
| Margem estática / My(β = 0,05) | 9,4 % / −125 N·m | 9,6 % / −125 N·m |
| 0–100 km/h / consumo na estrada | 8,07 s / 130 Wh/km | 8,20 s / 131 Wh/km |

Medição: `node avaliacao/a23_falha_parcial.mjs [projeto…]`, que usa `falhaParcial` e `medirFalhaParcialSim` de
`a23_util.mjs`. O script chama `falharMotor(0)` no início, aplica comandos fixos, zera a velocidade em t = 1 s e mede
a_y entre 1,5 e 3 s. No equilíbrio faz bisseção em T2 = T3.

Observações:
- **Guinada.** A guinada fica livre nesse teste: ω_y = −0,23 rad/s em 3 s, porque o torque de reação está desequilibrado
  em 355 N·m. O controle precisa compensar com inclinação diferencial dos rotores (agente 7).
- **Repartição do teto da bateria.** Comandar T2 acima do possível corta artificialmente os rotores 1 e 4 (de 2,6 para
  2,2 kN). O culpado é a repartição do teto da bateria pela demanda do passo anterior (`veiculo.js`, achado 1 do
  agente 22), não falta de potência: a bateria tinha 470 kW para 386 pedidos. Por isso o teste do máximo comanda
  exatamente T(Pmax).
- **O critério que manda é o da falha.** Com 115 kW, o T/W normal (1,30) fica acima do mínimo de 1,25; com 110 kW a
  margem com falha seria de 1,046.

## Como medi

- **Pairar.** `new Simulacao(p, { estadoInicial: { pairando: 20 } })` com `COMANDO_NEUTRO`, `abertura_braco_cmd = 1` e
  `modo_rodas = 'voo'`.
  - Os empuxos são repartidos para dar momento nulo em torno do CG: iguais por par, com a fração dianteira dada pelo CG.
  - Faço bisseção no empuxo total até a aceleração vertical média ser nula entre 1,5 e 3,5 s. A velocidade é zerada em t = 1 s.
  - Leio `P_rotores_eletrica_W` e `_ultimoRes.resAero.F[1]` (download no corpo).
  - A potência necessária é medida numa cópia com `C_max = 30`. Depois repito com a bateria real para ver se ela a fornece.
- **Cruzeiro.** `Aerodinamica.calcular` em fluxo uniforme com L = W e Mz = 0 (profundor). A potência vem de
  `Rotor.desempenho(D/4, V cos α, V sin α)` em cada um dos 4 rotores (δ = 90°) mais `eficienciaMotor`.
- **Margem estática.** −dCm/dCL por diferença central em α (±0,01 rad) com o profundor de equilíbrio.
- **Guinada.** My em β = 0,05 rad. É estável se My < 0.
- **Missão.** `Bateria` real (8C, tensão, R(T,SoC), térmico) partindo de SoC 0,9: 90 s pairando, 30 km de cruzeiro e
  mais 90 s pairando, com 1,5 kW de auxiliares. Reserva = energia útil restante até SoC 0,1 dividida pela energia da missão.

## Tabela de mudanças

| Parâmetro | Original | Corrigido | Motivo |
|---|---:|---:|---|
| `rotores.diametro_m` | 2,0 | **2,4** | Carga de disco de 937 para 695 N/m², P de pairar −17 % na mesma massa. |
| `rotores.posicoes_m` (z) | ±1,3 | **±1,8** | Esteira fora da carroceria. O download vai de 13,1 % a 0 %. |
| `rotores.posicoes_m` (x) | ±1,7 | **+1,756 / −1,644** | Os pares ficam a ±1,7 m do CG novo (x_CG = 0,056). |
| `rotores.posicoes_dobrado_m` | (±1,2; 0,55; ±0,55) | **(±1,3; 0,55; ±0,55)** | Pás dobráveis de 1,2 m apontando para o centro, com 0,2 m de folga entre elas. |
| `rotores.Pmax_eixo_W` | 110 000 | **110 000** (mantido) | O laço deu T/W 1,284 ≥ 1,25 com 110 kW. |
| `bateria.capacidade_instalada_kWh` | 45,5 | **55** | Reserva ≥ 20 % e 8C suficiente no fim da missão. |
| `bateria.massa_kg` | 228 | **275** | 200 Wh/kg (enunciado) |
| `bateria.C_max` | 8 | 8 (mantido) | O pairar pede 5,8C (antes, 9,3C). |
| `bateria.R_pack_25C_ohm` / `hA` | 0,055 / 180 | **0,0455 / 218** | Escalados com a capacidade (mais células em paralelo). |
| `corpo.Cd_frontal` | 0,30 | **0,25** | Fundo liso, traseira longa e rodas carenadas. Típico de EV atual (0,21–0,26). |
| `corpo.CdA_extra_voo_m2` | 0,12 | **0,06** | Braços com carenagem de perfil, ogivas nos cubos, rodas carenadas. |
| `corpo.volume_m3` | 13,0 | **7,7** | Correção de coerência: 13 m³ > A_frontal·L = 2,1·4,6 = 9,66 m³ (impossível). Uso 0,8·A·L. |
| `empenagem.vertical` | 1,0 m², h 0,8, y 1,35 | **1,6 m², h 1,2, y 1,55** | Estabilidade em guinada. A deriva é dobrável para a estrada (ver dimensões). |
| `empenagem.horizontal` | 2,2 m² | 2,2 (mantida) | Medido: +0,2 m² dá só +0,2 % de margem (braço curto). O CG resolve melhor. |
| `margem_bagagem` (massa, x) | 54 kg, x = −1,4 | **38 kg (3 % MTOW), x = −0,5** | Bagagem atrás dos bancos: o CG avança 0,04 m e a margem estática sobe. |
| `estrada.motores_roda.torque_max_Nm` | 1100 | **1250** | Mantém o 0–100 em ≈ 8 s com +82 kg (+5,5 kg de motor). |
| `missao_referencia.V_cruzeiro_m_s` | 55,56 (200 km/h) | **50 (180 km/h)** | Ótimo de energia com V ≥ 1,3·V_estol limpo (ver varredura). |
| `asa.CD0_referencia` | 0,030 | **0,0606** | CD0 equivalente real (`arrastoParasitaDetalhado`), para a referência ficar coerente com a simulação. |
| `massa.mtow_kg` | 1200 | **1281,8** | Soma dos itens após o laço de massa. |
| `geometria.casco_pontos_m` (pontas dos rotores) | (±2,7; 0,45; ±1,3) | **(2,956/−2,844; 0,45; ±1,8)** | Pontas dos discos novos. |
| `referencia.*` | seção 2 | recalculada | `calculos.js` sobre o projeto corrigido (erro < 0,3 %). |

Itens de massa novos ou alterados (kg):

| Item | Original | Corrigido | Regra usada |
|---|---:|---:|---|
| bateria | 228 | 275 | E/200 Wh/kg; espessura 0,14 → 0,169 m |
| motores de voo | 4 × 22 | 4 × 22 | 5 kW/kg |
| braço + rotor | 4 × 15 | 4 × 20,3 | Pás 6·(D/2)² + 1,5 kg de articulação; braço 9 kg × (T_max/T_max0) |
| fuselagem / asa | 230 / 90 | 237,8 / 93,1 | +0,5 % por 1 % de MTOW |
| empenagem (acréscimo) | — | 7,2 | 12 kg/m² × 0,6 m² |
| rodas + motores de roda | 80 | 91,5 | +5,5 kg de torque, +6 kg de carenagens |
| margem (bagagem) | 54 | 38 | 3 % do MTOW |
| **MTOW** | **1200** | **1281,8** | Ponto fixo em 6 iterações (1350 → 1306,6 → … → 1281,8) |

## Problemas: causa, mudança, antes/depois (medido)

### 1. O carro não paira (download da esteira e potência)

- **Causa.**
  - Os discos (z = 1,3 ± 1,0) cobrem 0,65 m da carroceria de cada lado. Os 4 pontos de planta dos cantos ficam dentro dos
    tubos de esteira, o que dá −1545 N (13,1 % de W) quando o empuxo é o de equilíbrio.
  - O pairar precisa de ΣT = 13,3 kN e **440 kW** elétricos, com 100,6 kW de eixo no rotor mais carregado.
  - A bateria a 8C dá 382 kW em SoC 0,9: o carro desce a −0,99 m/s² com os 4 rotores saturados.
- **Mudança.**
  - Cubos em z = ±1,8 e D = 2,4 m. Mantive y = 0,45: subir os cubos acima do teto põe a empenagem
    (y 0,95, |z| ≤ 1,2) na esteira dos rotores traseiros. No modelo, a esteira só age a jusante, e os pontos de planta
    ficam em y = 0.
  - Com o cubo a 0,45 m acima do plano dos pontos, o raio da esteira é rz = 0,86R = 1,03 m. A distância aos pontos é
    1,17 m = 1,13·rz: fora do tubo (o corte vai de 0,9 a 1,1·rz).
- **Antes → depois.**

| Grandeza | Antes | Depois |
|---|---:|---:|
| Download | 13,1 % W | 0,0 % W |
| P elétrica de pairar | 440,0 kW | **336,4 kW** |
| Taxa C | 9,3C | 5,8C |
| Rotores saturados | 480/480 passos | 0 |
| P de eixo máxima por rotor | 100,6 kW | 75,7 kW (carga 0,69) |

  - Com a bateria real: antes a_y = −0,99 m/s²; depois a_y = 0,00 sem saturação.
  - A referência teórica sem download dá 336,1 kW. Confere com a simulação.
- **Resíduo não modelado.** Fisicamente, uma faixa de 0,35 m de cada disco (z de 0,6 a 0,95) ainda fica sobre o capô e a
  tampa traseira, abaixo do disco.
  - Estimei 0,14 m² por rotor de esteira contraída a 350 Pa × Cd 1,1, cerca de 210 N (1,6 % de W, +2,5 % de potência).
  - Isso cabe na folga de T/W.
  - Requisito geométrico: capô e tampa traseira abaixo de y ≈ 0,30 m na faixa |z| > 0,6 m.
  - Para zerar o resíduo seria preciso z ≥ 2,15 m (envergadura dos discos de 6,7 m e braços de 1,4 m).

### 2. T/W insuficiente

| Grandeza | Antes | Depois |
|---|---:|---:|
| T/W com Pmax de eixo | 1,214 | **1,284** |
| T/W descontando o download | 1,055 | **1,284** |
| T/W limitado pela bateria em SoC 0,2 | 0,814 | **1,124** |
| P máx. da bateria em SoC 0,9 / 0,2 / 0,1 | 382 / 333 / 319 kW | 462 / 402 / 386 kW |

O motor fica em 110 kW: o rotor maior compensa os +82 kg.

### 3. Arrasto de voo e velocidade de cruzeiro

- **Causa.** CdA parasita de 0,887 m² (CD0 0,0739), dos quais o corpo tem 0,63 m² (Cd 0,30 × 2,1) e os extras 0,12 m².
  A 55,6 m/s: D = 2047 N, L/D 5,75, **151,4 kW**.
- **Mudança.**
  - Cd 0,25 e extras 0,06. O CdA vai a 0,727 m² e o CD0 a 0,0606.
  - Cruzeiro a 50 m/s. Na varredura do projeto corrigido o mínimo de energia por km fica em 40–42,5 m/s (576–578 Wh/km).
    Mas a V_estol limpo de 35,6 m/s (CLmax 1,35, 1282 kg), 42,5 m/s é só 1,19·V_estol.
  - 50 m/s dá 1,40·V_estol limpo e 1,53·V_estol com flaps, por 628 Wh/km (+9 %).
- **Antes → depois.** Em 200 km/h, 1200 kg: D 2047 N, L/D 5,75, 151,4 kW.
  Em 180 km/h, 1282 kg: **D 1621 N, L/D 7,76, 111,6 kW** (η hélice 0,850, η motor 0,853; a referência dá 112,2 kW).
  Na missão com o piloto o cruzeiro mediu 113,5 kW médios (auxiliares incluídos).

| V [m/s] | 40 | 42,5 | 45 | 47,5 | **50** | 52,5 | 55,6 | 60 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| D [N] | 1505 | 1504 | 1526 | 1566 | **1621** | 1690 | 1792 | 1964 |
| P elétrica [kW] | 81,4 | 87,0 | 93,9 | 102,1 | **111,6** | 122,3 | 137,3 | 161,7 |
| Wh/km (com aux.) | 576 | 578 | 589 | 606 | **628** | 655 | 693 | 756 |
| Margem estática | 19,7 % | 16,5 % | 13,7 % | 11,4 % | **9,4 %** | 7,7 % | 6,0 % | 3,9 % |

### 4. Energia da missão

| Grandeza | Antes | Depois |
|---|---:|---:|
| Demanda (pairar 440 kW × 180 s + 151 kW × 540 s + aux.) | ≈ 45,0 kWh | — |
| Energia útil 90 → 10 % | 36,4 kWh | 44,0 kWh |
| Energia gasta na missão, Bateria real | 39,3 kWh (+5,7 kWh pedidos e não entregues) | **35,7 kWh** |
| SoC final | 0,001 | **0,245** |
| Energia útil restante | — | 7,53 kWh |
| Reserva | 0 % | **21,1 %** |
| Temperatura final da bateria | — | 27,7 °C |
| P disponível mínima no pouso | — | 406 kW (contra 338 pedidos) |

- **Antes:** a bateria foi a 0 % e o limite de 8C cortou até 355 kW.
- **Mudança:** 55 kWh e 275 kg. O laço de massa achou a menor capacidade que dá reserva ≥ 20 %, nenhuma potência cortada
  e T/W da bateria ≥ 1,10 no SoC do fim.

### 5. Estabilidade estática

- **Causa.** O momento de Munk do corpo (K·Vol = 5,96 m³) domina em arfagem e guinada.
  - Margem estática: −4,6 % c em cruzeiro (55,6 m/s) e −1,6 % c com α = 3° e 50 m/s.
  - Guinada: My(β = 0,05) = **+717 N·m**, instável (corpo +1126, deriva −409).
  - O volume de 13 m³ é fisicamente impossível com área frontal de 2,1 m² e comprimento de 4,6 m.
- **Mudança.**
  - `volume_m3` 7,7 (coeficiente prismático 0,8).
  - Deriva de 1,6 m² com 1,2 m de altura.
  - Bagagem e margem atrás dos bancos (x = −0,5).
  - Rotores recentrados no CG.
- **Antes → depois.**

| Grandeza | Antes | Depois |
|---|---:|---:|
| Margem em cruzeiro | −4,6 % c | **+9,4 % c** |
| Margem a α = 3°, 50 m/s | −1,6 % c | **+7,6 % c** |
| Margem a 55,6 m/s (ainda ≥ 5 %) | — | +6,0 % |
| My(β = 0,05) | +717 N·m | **−125 N·m**, estável (corpo +538, deriva −663) |
| Profundor de equilíbrio a 50 m/s | — | +3,2° |
| Profundor de equilíbrio a 40 m/s | — | −1,5° |
| Profundor de equilíbrio a 38 m/s com flap 15° | — | −2,0° |

- **Sem a correção do volume** (`--sem-volume`):
  - Margem de 2,8 % / 1,2 % e My = +246 N·m, instável mesmo com a deriva de 1,6 m².
  - Alternativa: bagagem no porta-malas dianteiro (x = +1,55). A margem vai a 8,4 % / 6,2 %, mas a guinada exige deriva
    acima de 2,2 m² (com 2,2 m² ainda dá +137 N·m).
  - Com a bagagem na frente e o volume corrigido a margem vai a 15 %, e o profundor não equilibra perto do estol com flap
    cheio. Por isso escolhi x = −0,5.

### 6. Estrada

| Grandeza | Antes | Depois |
|---|---:|---:|
| 0–100 km/h | 7,86 s | **8,07 s** (com 1250 N·m; medido com 1100 N·m na massa nova: 8,34 s) |
| Consumo só das rodas | 154 Wh/km | **130 Wh/km** (Cd menor) |
| Autonomia de referência | 250 km | 337 km |

## Dimensões dobradas (≤ 4,6 × 1,9 × 2,0 m)

- **Braço.** Pivô vertical na quina da carroceria (x ≈ ±2,15, z ≈ ±0,85), com cerca de 1,0 m até o cubo aberto
  (x ±1,7, z ±1,8). Gira para dentro até o cubo dobrado em (±1,3; 0,55; ±0,55).
- **Pás.** As 3 pás têm articulação na raiz (como hélices dobráveis) e se alinham ao braço, apontando para o centro do teto.
  - Pás de 1,2 m vão de |x| = 1,3 a |x| = 0,1: 0,2 m de folga entre o rotor dianteiro e o traseiro.
  - Largura: |z| ≤ 0,55 + 0,15 = 0,70 m < 0,95 m.
  - Rotores de 2,4 m cabem. 2,6 m não caberia (as pás se tocariam no centro).
- **Deriva.** Vai de y = 0,95 a 2,15 m, ou seja, até 3,15 m do chão.
  - A original (y de 0,95 a 1,75) **já passava** do limite de 2,0 m.
  - Proposta: deriva articulada na base, deitada sobre a empenagem horizontal no modo estrada.
- **Asa.** 9 m, sem mudança (já recolhida pelo mecanismo original).

## Alternativa: células de 250 Wh/kg (`node avaliacao/a23_gerar.mjs --dens 250`)

O laço converge em **MTOW 1173,6 kg**, com bateria de 50 kWh / 200 kg e **Pmax de 95 kW** (motores de 19 kg).

| Grandeza | Valor medido |
|---|---:|
| Pairar | 294,7 kW (5,6C) |
| T/W | 1,271 (1,152 pela bateria em SoC 0,2) |
| Cruzeiro | 105,8 kW |
| Missão | 32,7 kWh de 40,0 kWh úteis, reserva 20,4 % |
| Margem estática | 8,3 % / 8,0 % |
| 0–100 km/h | 7,41 s |

A massa cai 108 kg e o MTOW fica abaixo dos 1200 kg do enunciado. Mantive 200 Wh/kg como proposta principal porque é o
valor do enunciado. 250 Wh/kg no nível do pacote é o estado da arte de 2025–26.

## Sensibilidade (laço de massa refeito a cada caso)

| Variante | MTOW [kg] | Bateria [kWh] | Pmax [kW] | Observação |
|---|---:|---:|---:|---|
| Proposta (D 2,4, Cd 0,25, extras 0,06, 50 m/s) | 1281,8 | 55 | 110 | |
| Cd 0,30 e extras 0,12 (arrasto original) | 1324,8 | 61 | 115 | Cruzeiro 131 kW |
| Cd 0,30 e extras 0,06 | 1303,2 | 58,5 | 110 | |
| D = 2,2 m | 1327,5 | 61 | 125 | Pairar 387 kW |
| V = 47,5 m/s | 1267,1 | 53,5 | 105 | 1,34·V_estol |
| Torque de roda 1100 N·m | 1263,7 | 54 | 105 | 0–100 de 8,34 s. O salto vem dos degraus de 5 kW e 0,5 kWh. |

## Missão com o piloto automático (`src/controle/piloto.js` atual)

Fases: desdobrar, decolar até 15 m, subir até 100 m a 4 m/s, transição, cruzeiro, transição para pairar e pouso.

- **Original, 3 km:** abortada no solo. O piloto avisa "pairar precisa ~435 kW, bateria dá 382 kW".
- **Corrigido, 3 km:** concluída em 263 s, 17,1 kWh, sem dano, toque suave.
- **Corrigido, 30 km** (com `FATOR_ESTEIRA=1.03`): concluída em 803 s, **34,0 kWh**, SoC final 0,278 (cerca de 9,3 kWh
  úteis restantes, ~27 % da missão), toque a 0,29 m/s.

| Fase | Tempo [s] | P média [kW] | Observação |
|---|---:|---:|---|
| Decolagem | 8,7 | 340 | |
| Subida | 24 | 367 | 4 m/s, encosta no teto de 8C (460 kW) |
| Transição | 40,5 | 266 | |
| Cruzeiro | 600 | 113,5 | |
| Transição para pairar | 45,9 | 130 | θ máximo de 19° |
| Pouso | 78 | 332 | |

**Achado para o agente 7.** `CONFIG_PILOTO.fator_esteira_pairar = 1,12` está fixo e representa o download do projeto
*original*.
- Com o projeto corrigido (download medido de 0 %), o piloto estima 402 kW para pairar no fim do cruzeiro. A bateria dá
  412 kW × 0,97, e ele troca o pouso vertical por "pouso corrido com a asa" (missão de 30 km sem `FATOR_ESTEIRA`).
- A potência real medida é de 338 kW.
- Sugestão: medir o download na própria telemetria (ΣT − m·g em pairar estável) ou ler o fator de `projeto.json`.
  Com 1,03 a missão fecha.

## Observações para o agente principal (não corrigidas por mim)

1. **Rotor traseiro e asa na inclinação.**
   - Ao inclinar de δ = 0 para 90°, o bordo dianteiro do disco traseiro, (x_cubo + R·cos δ; 0,45 + R·sin δ), passa por
     cerca de (−0,6 a −0,8; ~1,0) quando δ ≈ 30°. A asa está em y = 0,98, com bordo de fuga em x = −0,88.
   - Isso já acontecia no original (cubo −1,7, R 1,0) e continua no corrigido.
   - Correção possível: inclinar a asa recolhida/aberta antes do rotor, ou cubo traseiro em x ≤ −2,0 com a mesma distância ao CG.
2. Os pontos de planta do corpo em y = 0 (aerodinamica.js) tornam irrelevante a altura do cubo. Se forem para o teto
   (y = 1,0), como sugeriu o agente 21, cubos acima do teto passam a fazer diferença.
3. `rotor.js` calibra o Cd0 de perfil com `mtow_kg` e o θ_ef de cruzeiro com `referencia.arrasto_cruzeiro_N` e
   `missao_referencia.V_cruzeiro_m_s`. Por isso atualizei `referencia` com o `calculos.js` do projeto corrigido:
   η hélice 0,85 a 50 m/s e T = 405 N por rotor.
4. Os testes 11–20 devem rodar com `PROJETO=projeto_corrigido.json`. Os resultados vão para `resultados/corrigido/`.
