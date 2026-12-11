# Relatório: simulação 3D do carro voador elétrico de dois lugares

Data das execuções: 11/12/2026. Todos os números deste relatório saem de execuções reais do simulador. Os arquivos
JSON estão em `resultados/` (projeto original), `resultados/diag_bateria_folgada/` (diagnóstico) e
`resultados/corrigido/` (projeto corrigido). Os gráficos SVG ficam ao lado deles.

**Sementes.** O gerador aleatório (mulberry32, `src/util/aleatorio.js`) usou:
- 20261211 para os testes 1–7 e 10–12 e para o alcance;
- 20261215 para o teste 8;
- 20261216 para o teste 9.

Cada JSON registra a sua semente e a data. Com a mesma semente, a simulação dá exatamente os mesmos números.

**Ventos.** Cada teste foi repetido em três condições (`src/sim/cenarios.js`, `VENTOS`). Nas tabelas, "c / 5 / 10"
quer dizer, nesta ordem:

| Condição | Vento médio | Turbulência Dryden |
|---|---|---|
| calmo | 0 | nenhuma |
| 5 | 5 m/s lateral | leve, W20 = 7,7 m/s |
| 10 | 10 m/s lateral | moderada, W20 = 15,4 m/s |

Um resumo automático de todos os casos está em `resultados/RESUMO_RESULTADOS.md`
(`node avaliacao/resumo_resultados.mjs`).

---

## 0. Resumo em uma página

**O projeto original não fecha.** Na simulação, com a bateria real, o carro de 1.200 kg **não consegue sair do chão**.
O piloto automático aborta a decolagem em todos os ventos. Há três causas, que se somam:

1. **Download da esteira.** Os discos dos rotores (cubos em z = ±1,3 m, raio 1,0 m) ficam 0,65 m por cima da
   carroceria de cada lado. A esteira empurra o carro para baixo com 1,3 a 1,5 kN, que é 11 a 13 % do peso. O pairar
   passa de 365 kW (referência) para **421 a 441 kW** elétricos.
2. **Limite de 8C da bateria.** A corrente de 8C dá 382 kW com SoC 0,9 e 333 kW com SoC 0,2. A conta da seção 2 usa
   365 kW / 45,5 kWh = 8,03C, que já está no limite, e não inclui a queda de tensão I·R nem a queda do OCV com a
   descarga.
3. **Arrasto real em cruzeiro.** O corpo de carro (Cd 0,30 × 2,1 m², o mesmo do modo estrada) mais braços, cubos e
   empenagem dão um CD0 equivalente de **0,074**, e não 0,030. A 200 km/h o cruzeiro pede **150 kW** (referência:
   80 kW). O L/D fica em 5,9 (referência: 11,3). A missão de 30 km gastaria cerca de 42,5 kWh, mais do que os
   36,4 kWh úteis.

Também apareceram:
- margem estática negativa (−4,6 %), por causa do momento de Munk do corpo de 13 m³;
- instabilidade em guinada;
- perda do carro em qualquer falha de um motor em pairar ou subida. Isso vale para qualquer quadrirrotor sem
  redundância: com 3 rotores em equilíbrio de momento, o empuxo máximo é 0,61·W.

**O projeto corrigido fecha** (`projeto_corrigido.json`, revisão 2, feito pelo agente 23 e validado pelos agentes
de teste):
- rotores de 2,4 m, afastados para z = ±1,8 m (esteira fora da carroceria);
- 2 motores por rotor (115 kW de eixo por rotor);
- bateria de 56 kWh e 280 kg;
- carroceria mais limpa (Cd 0,25 e CdA extra de 0,06 m²);
- deriva maior;
- bagagem mais à frente;
- cruzeiro a 180 km/h;
- MTOW de **1.304 kg**.

Com essas mudanças:
- o carro paira com 339 a 347 kW;
- faz a missão de 30 km com 33,3 a 34,3 kWh e 22 a 24 % de reserva;
- pousa na vertical a 0,27 m/s;
- paira a 2.000 m em ISA+20;
- tem margem estática de +9,6 %;
- pousa com segurança em 24 de 24 falhas de um motor (pairar, subida e cruzeiro).

O que continua acima da referência é o cruzeiro: 138 kW a 200 km/h e 114 kW a 180 km/h, contra 80 kW. Esse valor
não fecha com um carro de rua de 2,1 m² de área frontal. Detalhes na seção 3.

| Aprovados por arquivo de teste | Original | Diagnóstico (bateria 12C) | **Corrigido** |
|---|---:|---:|---:|
| Testes 1, 2 e 5: decolagem e pouso (a11) | 0/18 | 9/9 | **9/9** |
| Testes 3 e 4: transição e cruzeiro (a12) | 3/13 | 8/13 | **10/13** |
| Teste 6: missão completa (a13) | 0/6 | 0/6 | **3/3** |
| Teste 7: rajadas (a14) | 9/36 | 33/36 | **34/36** |
| Teste 8: falha de motor (a15) | 6/25 | 6/25 | **24/25** |
| Teste 9: estol (a16) | 27/54 | 37/54 | **50/54** |
| Teste 10: estrada (a19) | 5/6 | — | ver §1.10 |
| Testes 11 e 12: cargas e altitude (a20) | 0/38 | 0/38 | **26/38** |
| Bateria (a18) | 1/10 | — | — |
| Alcance (a17) | 4/7 | 4/7 | **5/7** |

A versão "diagnóstico" é o projeto original com `C_max` = 12C. Ela separa o que é falta de bateria do que é falta de
rotor ou de aerodinâmica.

---

## 1. Testes da seção 4

### 0. Conferência dos cálculos de referência (seção 2)

`node src/referencia/calculos.js` refaz todos os números da seção 2 a partir de `projeto.json`. As 28 grandezas
conferem com erro abaixo de 1,5 %. A exceção é o 0–100 ideal (m·v²/2P = 5,79 s contra "6 s"), que o enunciado
arredonda.

| Grandeza | Calculado | Enunciado |
|---|---:|---:|
| Carga de disco | 936,8 N/m² | 937 |
| Velocidade induzida | 19,55 m/s | 19,6 |
| P ideal / eixo / elétrica em pairar | 230,2 / 328,8 / 365,4 kW | 230 / 329 / 365 |
| T/W com 4 × 110 kW | 1,214 | 1,2 |
| V de estol | 31,64 m/s | 31,6 |
| CL / CDi / L/D em cruzeiro | 0,519 / 0,0159 / 11,31 | 0,52 / 0,0159 / 11,3 |
| Arrasto / P elétrica em cruzeiro | 1.041 N / 80,0 kW | 1.041 / 80 |
| Energia da missão / útil | 30,27 / 36,33 kWh | 30,3 / 36,4 |
| Estrada: arrasto + rolagem, Wh/km, autonomia | 297,7 + 141,3 N, 143,5 Wh/km, 253,7 km | 298 + 141, 143, 250 |
| Taxa C em pairar | 8,03C | 8C |

O revisor de física (agente 21, `avaliacao/a21_revisao_fisica.md`) pôs cada módulo do simulador nas mesmas hipóteses
da seção 2:
- rotor, motor, asa, bateria e pneu reproduzem a referência com diferença de 0 a 3 %;
- **a integração não cria energia**: o resíduo é o viés analítico do Euler semi-implícito, abaixo de 1 J por passo;
- o balanço elétrico química − terminal − perdas fecha em menos de 3·10⁻⁹ J;
- 29 de 31 conferências de sinal passam; as 2 falhas são de estabilidade do projeto, não de sinal.

As diferenças grandes entre simulação e referência são de **hipótese**, e não de código:
- o CD0 do avião completo;
- o download da esteira;
- a corrente de 8C com queda de tensão.

### 1.1 Teste 1: pairar a 10 m por 60 s (agente 11)

**Pedido.**
- Desdobrar os braços e decolar até 10 m.
- Pairar 60 s e pousar.
- Comparar a potência real com 365 kW.

**Original.** O piloto **aborta a decolagem** nos 3 ventos: a bateria a 8C não entrega o pairar. Na tentativa
forçada (sem a checagem do piloto), o carro sobe só até 1,1–1,2 m com os rotores pedindo 358 a 372 kW e não passa do
efeito solo. Gráficos: `resultados/a11_forcado_t1_altitude.svg`, `resultados/a11_forcado_t1_potencia_total.svg`.

**Diagnóstico (bateria 12C).** O carro paira, mas com **437 a 441 kW** elétricos (+18 a +21 % sobre 365). O motor
mais carregado chega a 120 kW e a corrente a 9,8C.

**Corrigido.**

| Vento | P média dos rotores | Erro × 365 kW | P máx. por motor | Erro horizontal máx. | Erro de altitude máx. | C máx. | Toque | Resultado |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| calmo | 345,0 kW | 0 % (ref. do projeto corrigido: 345) | 90 kW | 0,00 m | 0,17 m | 6,1 | 0,31 m/s | ✅ |
| 5 | 339,0 kW | −1,7 % | 99,8 kW | 0,04 m | 0,17 m | 6,2 | 0,31 m/s | ✅ |
| 10 | 336,6 kW | −2,4 % | 123,9 kW | 0,21 m | 0,15 m | 6,6 | 0,27 m/s | ✅ |

- No projeto corrigido a referência teórica de pairar cai para 345 kW (`calculos.js projeto_corrigido.json`).
- Contra os 365 kW originais, o corrigido gasta 5,5 % menos com 104 kg a mais.
- Com vento lateral a potência cai um pouco: o fluxo de translação reduz a potência induzida.
- Com vento lateral o motor mais carregado sobe a 124 kW elétricos, ainda abaixo do teto de 115/0,9 = 128 kW.

Gráficos: `resultados/corrigido/a11_t1_potencia_motor.svg`, `resultados/corrigido/a11_t1_potencia_total.svg`,
`resultados/corrigido/a11_t1_altitude.svg`.

### 1.2 Teste 2: subida vertical até 100 m e pouso suave (agente 11)

**Original.** Não decola nos 3 ventos (piloto aborta). Na tentativa forçada chega a 1,1–1,2 m com 378 a 382 kW e
8,0C, e não sobe mais.

**Corrigido.**

| Vento | Altura máx. | Sobressinal | Subida até 99 m | v subida máx. | Pico de P | C máx. | Toque | Energia total | Resultado |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| calmo | 100,2 m | 0,15 m | 33,1 s | 4,0 m/s | 469 kW | 7,97 | 0,29 m/s | 10,8 kWh | ✅ |
| 5 | 100,2 m | 0,17 m | 33,1 s | 3,95 m/s | 471 kW | 8,0 | 0,29 m/s | 10,4 kWh | ✅ |
| 10 | 100,2 m | 0,19 m | 33,1 s | 3,92 m/s | 471 kW | 8,0 | 0,29 m/s | 10,3 kWh | ✅ |

A subida a 4 m/s encosta no limite de 8C, que limitou a bateria por 0,09 a 0,22 s. O pouso fica dentro de
v ≤ 1,5 m/s.

Gráficos: `resultados/corrigido/a11_t2_altitude.svg`, `resultados/corrigido/a11_t2_vz.svg`.

### 1.3 Teste 3: transição de pairar para cruzeiro a 200 km/h (agente 12)

**Pedido.** Medir tempo, distância, perda de altitude e ângulo de ataque máximo. Critério: perda ≤ 10 m, margem de
estol ≥ 0,10, sem estol.

**Original.**
- **3 (do chão):** não decola.
- **3b (começa pairando a 150 m):**
  - calmo e vento 5: os rotores não sustentam o carro enquanto a asa abre. O carro cai os 150 m e toca o chão a
    5,0 m/s (calmo) e 2,1 m/s (vento 5).
  - vento 10: a transição termina, mas com 109 m de perda e estol (margem −0,046).
- **3c (diagnóstico, já com asa aberta a 30 m/s):** passa em calmo e com vento 5 (16,3 s, 673 m, perda de 0,9 m).
  Com vento 10 a margem de estol fica em 0,081 e reprova.

**Corrigido.**

| Caso | Tempo | Distância | Perda de altitude | α máx. (corpo / faixa da asa) | Margem de estol mín. | n máx. | Resultado |
|---|---:|---:|---:|---:|---:|---:|---|
| 3 calmo | 44,0 s | 968 m | 0,20 m | 6,3° / 5,2° | 0,31 | 1,07 | ✅ |
| 3 vento 5 | 43,9 s | 984 m | 0,20 m | 6,9° / 5,7° | 0,27 | 1,21 | ✅ |
| 3 vento 10 | 43,8 s | 981 m | 0,24 m | 8,3° / 8,1° | 0,20 | 1,37 | ✅ |
| 3b vento 10 | 42,9 s | 889 m | 1,24 m | 9,8° / 8,7° | 0,12 | 1,23 | ✅ |
| 3c vento 10 | 16,3 s | 664 m | 0,79 m | 10,1° / 8,7° | 0,12 | 1,24 | ✅ |

A asa leva cerca de 8 s para abrir. Os rotores inclinam aos poucos até δ ≈ 90° e a asa assume a sustentação.

Gráficos: `resultados/corrigido/a12_t3_velocidade.svg`, `resultados/corrigido/a12_t3_alfa.svg`,
`resultados/corrigido/a12_t3_inclinacao_rotores.svg`, `resultados/corrigido/a12_t3_potencia.svg`.

### 1.4 Teste 4: cruzeiro de 30 km a 200 km/h (agente 12)

**Pedido.** Potência real contra 80 kW (critério ±15 %), consumo e temperatura da bateria.

| | Original (c / 5 / 10) | Corrigido (c / 5 / 10) | Referência |
|---|---|---|---:|
| P elétrica média | 150,2 / 149,4 / 148,8 kW | 138,3 / 137,1 / 136,1 kW | 80 kW |
| Energia em 30 km | 22,5 / 22,4 / 22,6 kWh | 20,7 / 20,6 / 20,6 kWh | 12,0 kWh |
| Consumo | 751 / 747 / 752 Wh/km | 691 / 686 / 688 Wh/km | 400 Wh/km |
| Arrasto total (calmo) | 2.007 N (corpo 1.378, asa 585) | 1.784 N (corpo 1.074, asa 661) | 1.041 N |
| L/D (calmo) | 5,87 | 7,18 | 11,3 |
| CL / α (calmo) | 0,539 / 2,0° | 0,592 / 2,7° | 0,52 |
| η propulsiva / total | 0,871 / 0,743 | 0,846 / 0,717 | 0,85 / 0,72 |
| T da bateria (início → fim) | 25 → 26,3 / 26,4 / 26,7 °C | 25 → 24,2 / 24,2 / 24,4 °C | < 60 °C |
| Resultado | ❌ ❌ ❌ | ❌ ❌ ❌ | |

**Reprovado nas duas versões.** O rotor e o motor reproduzem a referência: com D = 1.041 N dão 82,3 kW (agente 21). A
diferença vem do arrasto. O corpo sozinho responde por 1.378 N, mais que a referência inteira. A seção 2 trata o carro
como uma asa limpa com CD0 = 0,030, o que equivale a uma área de arrasto de 0,36 m². Só a carroceria, com Cd 0,30 e
2,1 m², já tem 0,63 m².

Na versão corrigida:
- a bateria maior (R menor, hA maior) esfria até perto do ambiente ISA a 300 m;
- a potência fica de 1,7 a 2,0 vezes a de referência.

**Varredura de velocidade** (3 km por ponto, calmo, 300 m):

| V | Original: P / Wh/km / L/D | Corrigido: P / Wh/km / L/D |
|---:|---|---|
| 126 km/h | 104,5 kW / 829 / 5,5 | 91,8 kW / 728 / 7,6 |
| 144 km/h | **85,2 kW / 592** / 7,3 | **85,1 kW / 591** / 7,9 |
| 162 km/h | 99,8 kW / 616 / 7,2 | 97,1 kW / 599 / 8,2 |
| 180 km/h | 120,7 kW / 671 / 6,6 | 113,7 kW / 632 / 7,9 |
| 200 km/h | 150,2 kW / 751 / 5,9 | 138,4 kW / 691 / 7,2 |
| 216 km/h | 178,0 kW / 824 / 5,3 | 162,3 kW / 751 / 6,6 |

- O menor consumo fica em 144 km/h (40 m/s) nas duas versões.
- Abaixo disso os rotores voltam a sustentar parte do peso e o consumo sobe.
- O corrigido adota 180 km/h: só +7 % de Wh/km sobre o ótimo, com folga de 1,3·V_estol limpo e 25 % mais rápido.

Gráficos: `resultados/a12_t4_potencia.svg`, `resultados/a12_varredura_consumo_velocidade.svg`,
`resultados/corrigido/a12_varredura_consumo_velocidade.svg`, `resultados/corrigido/a12_t4_temperatura_bateria.svg`.

### 1.5 Teste 5: transição de volta e pouso vertical (agente 11)

**Pedido.** Começa em cruzeiro, desacelera, volta para a lei de pairar e pousa na vertical. Critério: perda ≤ 10 m,
sem estol, toque ≤ 1,5 m/s.

**Original.** Com a bateria real, quando chega a hora de pairar o piloto vê que a bateria não sustenta o pairar e faz
**pouso corrido de emergência com a asa**. Toques de 0,21 a 0,84 m/s, sem dano, mas não é um pouso vertical
(reprovado). Na tentativa forçada o pouso é vertical, mas perde 23 a 42 m na passagem para os rotores.

**Corrigido.**

| Vento | Desaceleração | Distância | Lei de pairar assume em | Perda de altitude | α máx. | Toque | Energia | Resultado |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| calmo | 49,9 s | 1.482 m | 31,8 s | 1,59 m | 8,6° | 0,29 m/s | 13,1 kWh | ✅ |
| 5 | 49,4 s | 1.526 m | 34,4 s | 1,03 m | 9,8° | 0,28 m/s | 12,5 kWh | ✅ |
| 10 | 55,3 s | 1.598 m | 38,2 s | 0,64 m | 9,9° | 0,29 m/s | 12,4 kWh | ✅ |

Gráficos: `resultados/corrigido/a11_t5_velocidade.svg`, `resultados/corrigido/a11_t5_altitude.svg`,
`resultados/corrigido/a11_t5_inclinacao_rotores.svg`.

### 1.6 Teste 6: missão completa (agente 13)

**Pedido.** Decolagem, 30 km e pouso. Comparar a energia total com 30,3 kWh e conferir a reserva de 20 %.

**Original.** Aborta na decolagem nos 3 ventos. Começando já no ar, aborta em 2,7 a 10 s.

**Diagnóstico (bateria 12C).** Termina a missão com 35,3 a 35,8 kWh, mas chega com **reserva de 0 a 0,5 %**, e o SoC
cai a 0,09–0,10: reprovado. O cruzeiro sozinho gastou 19,7 a 21,3 kWh.

**Corrigido.** Missão de 30 km a 180 km/h, cruzeiro a 300 m, descida com a asa até cerca de 30 m antes de voltar a
pairar.

| Vento | Tempo | Energia total | Pairar efetivo | Transições | Cruzeiro | Reserva útil | SoC final | T máx. da bateria | C máx. | Toque | Resultado |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| calmo | 807 s | **33,6 kWh** | 15,0 kWh (167 s) | 3,1 kWh | 17,8 kWh | 10,6 kWh (23,6 %) | 0,299 | 28,2 °C | 7,97 | 0,27 m/s | ✅ |
| 5 | 811 s | **33,3 kWh** | 14,7 kWh | 3,0 kWh | 17,9 kWh | 10,8 kWh (24,2 %) | 0,303 | 28,0 °C | 7,99 | — | ✅ |
| 10 | 830 s | **34,3 kWh** | 15,2 kWh | 2,9 kWh | 18,4 kWh | 9,9 kWh (22,0 %) | 0,285 | 28,0 °C | 7,97 | — | ✅ |

**Energia por fase, missão calma:**

| Fase | Energia | Duração | P média | P pico |
|---|---:|---:|---:|---:|
| decolar | 0,84 kWh | 8,7 s | 349 kW | 469 kW |
| subir até 300 m | 7,80 kWh | 74 s | 379 kW | — |
| transição para cruzeiro | 3,11 kWh | 40,5 s | 276 kW | — |
| cruzeiro (com a descida) | 17,78 kWh | 600 s | 107 kW | — |
| volta a pairar | 1,64 kWh | 45 s | 131 kW | — |
| pouso | 2,41 kWh | 27 s | 320 kW | — |

Contra a referência de 30,3 kWh, o corrigido gasta +11 % (33,6 kWh). O cruzeiro gasta +48 % (17,8 contra 12,0 kWh),
e o pairar fica perto do previsto (15,0 kWh em 167 s, contra 18,3 kWh em 180 s). Mesmo assim, a reserva fica acima de
20 % porque a bateria cresceu para 44,8 kWh úteis.

Gráficos: `resultados/corrigido/a13_t6_calmo_chao_potencia.svg`, `resultados/corrigido/a13_t6_calmo_chao_soc_energia.svg`,
`resultados/corrigido/a13_t6_calmo_chao_altitude_V.svg`.

### 1.7 Teste 7: rajadas laterais de 10 m/s (agente 14)

**Pedido.** Rajadas laterais de 10 m/s em pairar (10 m e 50 m) e na transição (V_ar > 25 m/s). Formas: 1−cos de 1, 3
e 6 s e degrau permanente. Fundo de turbulência Dryden com W20 = 0, 7,7 e 15,4 m/s. Critério: desvio < 3 m, rolagem
< 20°, sem tocar o chão.

**Original: 9/36.** Em pairar o carro não decola, ou começa pairando a 50 m e desce porque a bateria não sustenta.
Sem pairar estável a rajada não pode ser medida. Na transição, que começa já a 25 m/s, passam 9 de 12; os 3 degraus
reprovam com 3,1 a 3,2 m de desvio.

**Corrigido: 34/36.**

| Caso | Desvio por causa da rajada | Rolagem máx. | Guinada máx. | Perda de altitude | Resultado |
|---|---:|---:|---:|---:|---|
| Pairar 10 m, 12 casos | 0,05 a 0,22 m | 1,1 a 3,4° | 0,35 a 0,89° | ≤ 0,03 m | 12 ✅ |
| Pairar 50 m, 12 casos | 0,05 a 0,22 m | 1,0 a 3,4° | 0,35 a 0,88° | ≤ 0,02 m | 12 ✅ |
| Transição, 1−cos (9 casos) | 0,23 a 1,33 m | 1,8 a 3,2° | 3,9 a 15,2° | ≤ 0,70 m | 9 ✅ |
| Transição, degrau, W20 = 0 | 2,91 m | 2,8° | 16,4° | 0,13 m | ✅ |
| Transição, degrau, W20 = 7,7 | **3,10 m** | 3,3° | 18,2° | 0,29 m | ❌ |
| Transição, degrau, W20 = 15,4 | **3,60 m** | 3,9° | 19,7° | 0,61 m | ❌ |

- As duas reprovações são por desvio lateral (critério < 3 m) quando entra um vento lateral **permanente** de 10 m/s
  no meio da transição.
- O carro não corre risco: rolagem abaixo de 4°, sem estol, perda de altitude abaixo de 1 m.
- Ele se alinha com o vento relativo (guinada de 18 a 20°) e deriva antes que o controle de posição lateral corrija.
- Com W20 = 15,4 m/s os motores saturam por 0,02 a 0,10 s.

Gráficos: `resultados/corrigido/a14_pairar10_lateral.svg`, `resultados/corrigido/a14_pairar10_rolagem.svg`,
`resultados/corrigido/a14_transicao_lateral.svg`, `resultados/corrigido/a14_transicao_rolagem.svg`.

### 1.8 Teste 8: falha de um motor em pairar, subida e cruzeiro (agente 15, semente 20261215)

**Pedido.** Parar um motor (rotor 1, dianteiro esquerdo, ou rotor 3, traseiro esquerdo) em pairar a 10 m, em pairar
a 30 m, em subida a 4 m/s passando por 50 m e em cruzeiro a 200 km/h e 300 m. O carro consegue pousar? Critério:
toque ≤ 3 m/s, sem dano, sem capotar.

**Original: 6/25. Pairar e subida: o carro cai em todos os casos.**
- **Teoria do momento (8.T):** com 3 rotores em equilíbrio de momento em torno do CG, o empuxo máximo é 7.147 N, ou
  **0,61·W** (0,54·W com o download). Ele não sustenta o carro.
- **Pairar a 10 m:**
  - o empuxo médio dos 3 rotores fica em 6,1 a 7,0 kN;
  - o carro toca o chão em 0,7 a 1,4 s, a **6,9 a 8,4 m/s**, com dano no casco.
- **Pairar a 30 m e subida:**
  - toque a **14 a 19 m/s**;
  - impacto de até 25 m/s.
- **Cruzeiro (6/6 ✅):**
  - a asa sustenta o carro e os 3 rotores restantes dão empuxo horizontal;
  - o piloto faz um **pouso corrido** em cerca de 123 s, tocando a 0,25 a 0,59 m/s vertical e 36 a 38 m/s horizontal.
  - Isso precisa de pista ou estrada livre de cerca de 1 km. Não é um pouso vertical.

**Esse resultado não é defeito do controle.** Nenhum quadrirrotor sem redundância sobrevive à perda de um rotor
pairando. A correção de projeto é dar **2 motores independentes por rotor** (ver §3.4).

**Corrigido: 2 motores por rotor.** A falha de um motor reduz o teto do rotor à metade.
- O agente 23 mediu com comandos fixos: margem de empuxo de **1,052·W** com um motor parado (a_y = +0,51 m/s²).
- Desequilíbrio de guinada: 355 N·m, compensado pela inclinação diferencial dos rotores.

Ao detectar a falha, o piloto automático faz um **pouso de precaução imediato**:
- em pairar ou subida, pousa na vertical no lugar;
- em cruzeiro, desce com a asa até cerca de 30 m, volta a pairar e pousa na vertical.

Resultado do corrigido: **24/25**.

| Caso (rotor 1 ou 3 com um motor parado) | Tempo até tocar | Toque vertical (c / 5 / 10) | Dano | Resultado |
|---|---:|---|---|---|
| Pairar a 10 m | 8,0 a 9,4 s | 0,28 / 0,27 / 0,45–0,50 m/s | não | 6 ✅ |
| Pairar a 30 m | 21,9 a 22,8 s | 0,28 / 0,28 / 0,27–0,28 m/s | não | 6 ✅ |
| Subida a 4 m/s, falha a 50 m | 35,9 a 36,3 s | 0,28 / 0,28 / 0,30 m/s | não | 6 ✅ |
| Cruzeiro a 300 m | 162 a 195 s | 0,27 / 0,28 / 0,22–0,60 m/s | não | 6 ✅ |
| 8.T: perda de um rotor **inteiro** (teoria) | — | razão T_máx/W = 0,65 | — | ❌ |

- O 8.T continua reprovado de propósito: ele mede a perda do rotor inteiro (hélice ou braço), que a redundância de
  motores não cobre.
- Para sobreviver à perda de um rotor inteiro seria preciso passar a 6 ou 8 rotores. O agente 23 não fez esse
  dimensionamento. Fica como ponto aberto para a análise de segurança (FHA).

Gráficos: `resultados/corrigido/a15_t8_pairar10_altitude.svg`, `resultados/corrigido/a15_t8_subida50_vz.svg`,
`resultados/corrigido/a15_t8_cruzeiro300_altitude.svg`, `resultados/a15_t8_pairar10_vz.svg` (original, queda).

### 1.9 Teste 9: estol e recuperação (agente 16, semente 20261216)

**Pedido.** Medir a V de estol real e a recuperação a partir de 114 km/h (31,6 m/s) e abaixo: 28, 25 e 20 m/s,
com e sem flap. Critério de recuperação: perda ≤ 30 m, n entre 0 e 2,5, sem pouso de emergência.

**V de estol do avião completo** (desaceleração lenta, calmo):

| | Original | Corrigido | Fórmula (W da versão, CLmáx) |
|---|---:|---:|---:|
| Flap 0 (CLmáx da asa 1,35) | 33,6 m/s (121 km/h) | 35,7 m/s | 34,9 m/s (original) |
| Flap máx. (CLmáx 1,60) | **31,1 m/s (112 km/h)** | 32,7 m/s (118 km/h) | 31,6 m/s (original) / 32,9 m/s (corrigido) |

A referência de 114 km/h confere: o simulador mede 112 km/h, porque a empenagem e o corpo somam um pouco de
sustentação. O corrigido estola 2,9 km/h mais rápido, por causa dos 104 kg a mais.

**Estol sem rotores (16.a).**
- No original, a partir de 25 m/s e com vento, o carro **entra em atitude descontrolada**: α chega a 179°, isto é,
  capota de costas, porque a margem estática é negativa (−4,6 %).
- No corrigido, com margem de +9,6 %, o carro **baixa o nariz sozinho**: α máx. de 16 a 22° e n de 1,6 a 2,0 nos 8
  casos calmos.

**Recuperação com os rotores (16.b).**

| | V0 = 31,6 | 28 | 25 | 20 m/s |
|---|---:|---:|---:|---:|
| Original, calmo, perda de altitude | 136 m | 136 m | 136 m | 137 m |
| Corrigido, calmo | 4,3 m | 5,0 m | 7,5 m | 15,3 m |
| Corrigido, vento 5 | 6,6 m | 8,6 m | 11,0 m | **31,6 m** ❌ |
| Corrigido, vento 10 | 8,6–9,0 m | 12,4–12,8 m | 15,0 m | **50,3–50,8 m** ❌ |

**Original: 27/54. Corrigido: 50/54.**
- No original a recuperação perde mais de 130 m porque a bateria não dá potência de pairar.
- No corrigido só reprovam os 4 casos a 20 m/s (63 % de V_estol) com turbulência: o carro perde 32 a 51 m antes de
  parar a descida. Em calmo, a 20 m/s, perde só 15 m.
- Consequência de operação: com turbulência moderada, a velocidade mínima com a asa deve ser 25 m/s
  (0,8·V_estol com flap). Abaixo disso o voo deve ser só nos rotores.

Gráficos: `resultados/corrigido/a16_c_CL_alfa.svg`, `resultados/a16_a_alfa_f0.svg` (original, capotando),
`resultados/corrigido/a16_a_alfa_f0.svg`, `resultados/corrigido/a16_b_alt_cruzeiro.svg`.

### 1.10 Teste 10: modo estrada (agente 19, projeto original)

| Medida | Simulado (calmo) | Referência | Resultado |
|---|---:|---:|---|
| 0–100 km/h | **7,86 s** (5 m/s e 10 m/s laterais: 7,86 / 7,85; proa de 10 m/s: 8,09) | ideal 6 s, realista 8 s | ✅ |
| Frenagem 100–0 | **40,3 m** em 2,91 s, 0,97 g médio (10 m/s lateral: 40,8 m) | — | ✅ |
| Consumo a 100 km/h | **149,3 Wh/km** sem auxiliares, **164,3** com os 1,5 kW de auxiliares | 143 Wh/km | ✅ (+4 % sem aux.) |
| Autonomia a 100 km/h | **220,0 km**, rodados até SoC 0,1 (7.889 s simulados) | ≈ 250 km | ❌ |
| Rampa de 10 % | Velocidade sustentada **144,5 km/h**; a 100 km/h pede 55,4 kW; 0–100 na rampa em 11,7 s; não recua na partida | — | ✅ |
| Velocidade de menor consumo | **40 km/h**, 100,1 Wh/km com auxiliares, ≈ 363 km de autonomia | — | ✅ |

Detalhes:
- **0–100.** Abaixo de cerca de 43 km/h o limite é o torque (2 × 1.100 N·m). O pico elétrico é de 95,7 kW.
- **Frenagem.** A regeneração recupera só 8,2 Wh (6,4 % da energia cinética), porque é limitada pelo torque do
  motor e pela fração do freio traseiro.
- **Vento.** O vento de proa de 10 m/s sobe o consumo a 213 Wh/km e baixa a autonomia para 170 km.
- **Autonomia.** A diferença contra os 250 km vem dos **auxiliares** (1,5 kW, cerca de 15 Wh/km a 100 km/h) e de
  +4 % de arrasto da empenagem exposta e do escorregamento do pneu. A seção 2 não conta os auxiliares.

**Projeto corrigido na estrada** (medido pelo agente 23 com o mesmo modelo de rodas):
- 0–100 em 8,20 s, com 1.250 N·m por roda para compensar a massa;
- consumo de 131 Wh/km sem auxiliares (Cd 0,25);
- autonomia de **291 km** a 100 km/h, com 152,9 Wh/km incluindo os auxiliares (agente 17, §1.13).

Gráficos: `resultados/a19_t10a_aceleracao.svg`, `resultados/a19_t10b_frenagem.svg`, `resultados/a19_t10d_autonomia_soc.svg`,
`resultados/a19_t10e_rampa.svg`, `resultados/a19_t10f_consumo_velocidade.svg`.

### 1.11 Teste 11: cargas e posição do CG (agente 20)

**Pedido.** Carro leve (1 ocupante) e carro no peso máximo, com o CG deslocado 0,15 e 0,30 m para a frente e para
trás. Missão curta: pairar 30 s, transição, 60 s de cruzeiro, volta e pouso.

**Original: 0/19.** Com o peso máximo o carro não decola em nenhuma posição de CG. O carro leve (1.056 kg) decola só
com vento 10, porque a turbulência ajuda o piloto a passar a checagem. Mesmo assim reprova: perde 9 m pairando, tem
margem estática de −2,7 % e toca a 5,2 m/s. Com o CG 0,30 m para trás a margem estática cai para −9,4 %.

**Corrigido: 7/19.**

| Caso (calmo) | Massa | x_CG | Margem estática | P de pairar | Motor mais carregado / folga | Resultado (c / 5 / 10) |
|---|---:|---:|---:|---:|---:|---|
| leve | 1.175 kg | +0,052 m | 7,4 % | 296,5 kW | 68 kW / 41 % | ✅ ❌ ❌ |
| máximo | 1.304 kg | +0,056 m | 9,6 % | 346,2 kW | 78 kW / 33 % | ✅ ❌ ❌ |
| CG +0,15 m à frente | 1.304 kg | +0,081 m | 11,7 % | 346,2 kW | 79 kW / 31 % | ✅ ❌ ❌ |
| CG +0,15 m atrás | 1.304 kg | +0,030 m | 7,5 % | 346,2 kW | 79 kW / 31 % | ✅ ❌ ❌ |
| CG +0,30 m à frente | 1.304 kg | +0,106 m | 13,8 % | — | — | ✅ ❌ ❌ |
| CG +0,30 m atrás | 1.304 kg | +0,005 m | > 5 % | — | 87 kW / 20 % | ✅ ❌ ❌ |

Os deslocamentos de "0,15 m" e "0,30 m" são os do item de bagagem. O CG do carro inteiro anda menos que isso.

- **Calmo:** todos os casos passam. Decola, paira, faz a transição e pousa a 0,31 m/s sem saturar.
- **Com vento:** todos os 12 casos reprovam por um **critério de conforto, e não de segurança**. A oscilação de
  arfagem no cruzeiro com turbulência fica em 4,8 a 10,0° pico a pico, contra o limite de 2°.
  - Não há saturação, estol nem dano.
  - O controlador de cruzeiro não tem amortecimento de rajada (gust load alleviation).
  - O período aparente é de 2,5 s, no curto período do avião.
- **Achado de projeto: pairar com vento cruzado.** Com 10 m/s lateral e o nariz mantido no rumo, os rotores 2 e 3
  vão a 98 a 101 kW de eixo, com só 3 % de folga, para segurar a guinada contra o momento de catavento da deriva maior.
  O controle deve virar o nariz para o vento quando paira (§3.8).

Gráficos: `resultados/corrigido/a20_t11_motores_x_cg.svg`, `resultados/corrigido/a20_t11_max_potencia_motores.svg`.

### 1.12 Teste 12: pairar a 1.000 m e 2.000 m (agente 20)

| Altitude e temperatura | ρ | Original: P pedida | Original: P disponível da bateria | Corrigido: P pairando | Corrigido: folga motor / bateria | Resultado (orig. / corr.) |
|---|---:|---:|---:|---:|---:|---|
| 0 m ISA | 1,224 | 440,8 kW | 382,5 kW | 346,7 kW | 32 % / 27 % | ❌ / ✅ |
| 0 m ISA+20 | 1,144 | 455,8 kW | 382,5 kW | 358,5 kW | 30 % / 24 % | ❌ / ✅ |
| 1.000 m ISA | 1,111 | 462,7 kW | 382,5 kW | 363,9 kW | 29 % / 23 % | ❌ / ✅ |
| 1.000 m ISA+20 | 1,037 | 478,8 kW (motores no teto) | 382,5 kW | 376,6 kW | 27 % / 20 % | ❌ / ✅ |
| 2.000 m ISA | 1,005 | 481,1 kW (motores no teto) | 382,5 kW | 382,4 kW | 26 % / 19 % | ❌ / ✅ |
| 2.000 m ISA+20 | 0,937 | 478,7 kW (motores no teto) | 382,5 kW | 396,0 kW | 23 % / 16 % | ❌ / ✅ |

- **Original:** reprova nas 18 combinações.
  - Ao nível do mar a bateria falta em 58 kW.
  - A 2.000 m também os motores chegam ao teto (folga de 0,1 %).
  - A altitude-densidade máxima calculada para pairar com o original é **−3.122 m**: o projeto não paira nem abaixo
    do nível do mar.
- **Corrigido:** passa nas 18 combinações.
  - A potência cresce como ρ^(−1/2): +14 % de 0 m a 2.000 m em ISA+20.
  - Altitude-densidade máxima para pairar: **5.993 m**.

Gráficos: `resultados/corrigido/a20_t12_potencia_altitude.svg`, `resultados/corrigido/a20_t12_motor_altitude.svg`.

### 1.13 Alcance máximo no ar e na rua (agente 17)

**Pedido.** Até onde o carro vai, no ar e na rua, até a bateria acabar, na velocidade ótima e na de referência.
Comparar com os 30 km e os 250 km previstos.

**No ar, cruzeiro puro** (começa a 300 m já em cruzeiro, até perder 30 m de altitude por falta de potência):

| | Original | Corrigido |
|---|---:|---:|
| Velocidade de menor Wh/km | 40 m/s (144 km/h), 592 Wh/km, 85 kW | 42,5 m/s (153 km/h), 590 Wh/km, 90 kW |
| Distância na velocidade ótima | 60,6 km (SoC final 0,105) | 74,9 km (SoC 0,106) |
| Distância a 200 km/h | 47,8 km (SoC 0,108) | 63,9 km (SoC 0,108) |
| Referência (36,4 kWh a 80 kW e 200 km/h) | 91 km | — |

Com vento lateral o consumo por km de solo cai 3 a 5 % na velocidade ótima. Um efeito pequeno do modelo de derrapagem
do corpo: ver as limitações.

**Missão completa** (decolagem vertical, subida a 300 m, cruzeiro, pouso vertical):

| | Original | Diagnóstico (12C) | Corrigido |
|---|---:|---:|---:|
| Velocidade ótima, com 20 % de reserva | não decola (estimativa: 25,9 km) | 27,0 km (reserva 19 %) ❌ | **43,9 km**, reserva 19,2 %, toque 0,29 m/s ✅ |
| 200 km/h, com 20 % de reserva | não decola (estimativa: 20,8 km) | 21,7 km (reserva 18 %) ❌ | **38,0 km**, reserva 18,6 % ❌ (limite) |
| Velocidade ótima até SoC 0,1 | — | 39,2 km | 58,8 km |
| Velocidade ótima até a bateria esgotar | — | — | 67,0 km: o pouso final é forçado, toque a 7,4 m/s |
| 200 km/h até SoC 0,1 / até esgotar | — | — | 50,6 km / 57,6 km (toque a 7,3 m/s) |

- **Original.** Nem na velocidade ótima ele chega aos 30 km com reserva: o máximo estimado é 25,9 km, e isso se
  conseguisse decolar.
- **Corrigido.** Faz 44 km na velocidade ótima e 38 km a 200 km/h, os dois com cerca de 19 % de reserva útil.
- **Bateria até o fim.** Abaixo de SoC 0,03 a bateria não sustenta o pouso vertical, que passa a ser uma queda
  controlada a mais de 7 m/s. É mais um argumento para a reserva mínima de 20 % e o SoC mínimo de 0,1 no piloto.

**Na rua** (extrapolado de 20 km rodados; o agente 19 validou o método contra uma corrida real até SoC 0,1):

| | Original | Corrigido |
|---|---:|---:|
| 40 km/h, ótimo | 100,2 Wh/km, **363 km** | 101,7 Wh/km, **440 km** |
| 100 km/h | 164,3 Wh/km, **220 km** | 152,9 Wh/km, **291 km** |
| Referência | 250 km a 100 km/h | |

O critério era ±10 % de 250 km. Por isso reprova nos dois: o original fica abaixo (−12 %) e o corrigido fica acima
(+17 %).

Gráficos: `resultados/corrigido/a17_ar_whkm_V.svg`, `resultados/corrigido/a17_alcance_V.svg`,
`resultados/corrigido/a17_missao_alcance_soc.svg`, `resultados/corrigido/a17_missao_alcance_potencia.svg`.

### 1.14 Bateria: descarga, calor, 8C e fim de carga (agente 18, projeto original)

- **Missão de referência com a bateria real (18.1aa).**
  - Pairar de 365 kW, cruzeiro de 80 kW.
  - Mesmo com os números da própria seção 2, **o limite de 8C é atingido aos 80 s de decolagem** e limita 100 s no
    total (falta máxima de 30 kW).
  - Motivo: a 8C fixo, P = I·(OCV − I·R), e a potência cai com o SoC. Com 8C a potência máxima é de 402,5 kW em SoC
    1,0, 382,5 kW em 0,9, 342,6 kW em 0,5 e 319,4 kW em 0,1.
  - **Abaixo de SoC 0,74 a bateria não entrega os 365 kW de pairar.**
  - Energia de 29,9 kWh, reserva de 19,2 % da missão.
- **Com o cruzeiro realista (18.1ab, 1.900 N, 142,7 kW).**
  - A missão gasta 38,5 kWh e o SoC termina em 0,021: **a bateria acaba**.
  - A tensão mínima é de 557 V, o corte.
  - A bateria entrega só 64 % da demanda no fim do pouso.
- **Fim de carga (18.2).**
  - Pousar na vertical com 90 s de pairar a partir de SoC 0,30 já é impossível: T/W efetivo de 0,92 a 0,95.
  - O SoC mínimo para pousar na vertical é 0,92, isto é, só com a bateria quase cheia.
- **Calor (18.3).**
  - Pairar contínuo: a bateria aquece cerca de 4 K/min (I²R ≈ 15 kW contra hA·ΔT ≤ 7 kW).
  - Chega a 41,6 °C (ambiente de 15 °C) ou 50,7 °C (ambiente de 35 °C) quando a energia acaba, aos 403 s.
  - Não chega aos 60 °C: **o limite é a energia e a corrente, não o calor.**
- **Sensibilidade (18.5).**
  - Com o cruzeiro realista de 141 kW, a missão só fecha com **60,6 kWh** a 8C (303 kg).
  - Com 10 % de download, só fecha com 65 kWh.
  - Com a realimentação de massa, perto de 73 kWh (1.336 kg), o que passa do teto de 110 kW por rotor.
  - Esse foi o ponto de partida do laço de massa do agente 23.

Gráficos: `resultados/a18_t4_Pmax_8C_soc.svg`, `resultados/a18_t1_corrente_C.svg`, `resultados/a18_t2_pouso_fim_carga.svg`,
`resultados/a18_t3_calor_pairar.svg`, `resultados/a18_t5_sensibilidade_capacidade.svg`.

---

## 2. Achados de física e de software durante o trabalho

O caçador de erros (agente 22, `avaliacao/a22_erros.md`) achou 15 problemas no simulador. Os 11 de gravidade média e
alta e a maioria dos baixos foram corrigidos pelos donos dos módulos **antes** das execuções finais.

| Achado | Gravidade | Correção |
|---|---|---|
| Repartição do teto da bateria entre rotores pela potência do passo anterior travava um rotor "faminto" em zero | alta | Repartição pela demanda min(T_cmd, T_máx do motor)^1,5 (`veiculo.js`) |
| Pontas da asa recolhida e braços dobrados contavam como casco na estrada | alta | Casco de estrada separado |
| Downwash na cauda explodia com a asa quase fechada | média | `aero/` |
| Entradas NaN ou infinitas envenenavam o estado | média | Comandos sanitizados |
| Motor de roda girando ao contrário "regenerava" com 1/η (criava energia) | média | `estrada/rodas.js` |
| Chatter da roda em toques duros; roda no ar acelerava sem limite | média | `estrada/rodas.js` |
| Torque de reação "fantasma" depois da falha de um rotor | média | `rotores/rotor.js` |
| Rotor consumindo acima do teto elétrico | baixa | `rotores/rotor.js` |
| Telemetria compartilhando arrays com o estado | baixa | cópias |
| Casco ignorando a massa real | baixa | `ContatoCasco` recebe a massa e a inércia |

**Continuam abertos (baixa gravidade, documentados):**
- o estado inicial `'chao'` não usa a declividade do terreno (#6), e os testes começam em chão plano;
- o estado `pairando` começa com os motores em repouso e cai cerca de 0,1 s (#13);
- falta validação de entradas físicas absurdas, como temperatura abaixo de 0 K (#14);
- o registro no navegador cresce sem limite (#15).

O revisor de física corrigiu na montagem:
- o fator de carga, que incluía g;
- o sinalizador `bateria.limitada`;
- as constantes da ISA vindas do projeto.

O controle (agente 7) foi refinado com base nos testes:
- pouso sem oscilação de arfagem;
- corte de empuxo só com as 4 rodas carregadas;
- limite de α na volta;
- rumo de cruzeiro pela linha de voo;
- descida com a asa até 30 m antes de voltar a pairar;
- aborto de decolagem quando a potência não basta;
- estimativa de pairar adaptativa;
- alocação com falha parcial e pouso de precaução.

**Verificação automática:** `npm test` roda 128 testes (unidade dos módulos e sistema). Todos passaram na última
execução.

---

## 3. O que precisa mudar no projeto

Cada item traz o problema, a causa, a mudança com o novo valor e o resultado da simulação refeita. As mudanças estão
em `projeto_corrigido.json`. A justificativa detalhada e o laço de massa estão em `avaliacao/a23_propostas.md`.

**Conclusão geral: o projeto original não fecha.**
- Ele não decola com a bateria especificada.
- Ele não cumpre a missão de 30 km com 20 % de reserva.
- Ele não é estável em arfagem.

O projeto fecha com as mudanças abaixo, a um custo de **+104 kg de MTOW (1.304 kg)** e **+10,5 kWh de bateria**.

### 3.1 Download da esteira sobre a carroceria: o carro não paira

- **Problema.** Pairar a 1.200 kg pede 440 kW elétricos (+21 % sobre 365 kW), com 100,6 kW de eixo no rotor mais
  carregado (91 % do teto).
- **Causa.**
  - Com cubos em z = ±1,3 m e raio de 1,0 m, cada disco cobre 0,65 m da largura da carroceria (1,9 m).
  - A esteira bate no teto e no capô e empurra o carro para baixo com 1.545 N (13,1 % de W).
  - A seção 2 não considera isso.
- **Mudança.**
  - Rotores de **2,0 → 2,4 m** de diâmetro, com pás dobráveis de 1,2 m.
  - Cubos afastados de **z = ±1,3 → ±1,8 m**.
  - Pares a ±1,7 m do CG em x (+1,756 / −1,644 m).
  - A esteira passa por fora da carroceria (distância de 1,13 raio de esteira) e a carga de disco cai de 937 para
    695 N/m².
- **Resultado.**

| | Original | Corrigido |
|---|---:|---:|
| Download | 13,1 % de W | 0 % |
| P de pairar | 440 kW (9,3C) | **336 kW** com a massa da revisão 1; **345 kW** com a revisão 2 (5,8C) |
| Rotores saturados | 480 de 480 passos | 0 |

  Nos testes, o pairar ficou em 337 a 347 kW nos três ventos (teste 1).

### 3.2 Bateria: corrente de 8C e energia

- **Problema.**
  - A 8C a bateria dá 382 kW com SoC 0,9 e 319 kW com SoC 0,1, contra os 440 kW pedidos.
  - Com a referência de 365 kW, ela não sustenta o pairar abaixo de SoC 0,74.
  - Em energia, a missão real gasta 38,5 a 42,5 kWh contra 36,4 úteis.
- **Causa.**
  - A seção 2 dimensiona a bateria só pela energia.
  - A potência máxima a corrente fixa cai com o OCV e com a queda I·R.
  - O pouso, que é o pairar mais crítico, acontece no fim da descarga.
- **Mudança.**
  - Bateria de **45,5 → 56 kWh** e **228 → 280 kg** a 200 Wh/kg.
  - R do pacote de 0,055 → 0,0447 Ω e hA de 180 → 222 W/K (mais células em paralelo).
  - C_max mantido em 8.
  - Critério: a potência máxima no SoC do fim da missão (0,25) cobre o pairar com um motor falho.
- **Resultado.**
  - Pairar a 5,8 a 6,6C.
  - P máxima da bateria de 471 kW em SoC 0,9 e 412 kW em SoC 0,25.
  - Missão de 30 km com 33,3 a 34,3 kWh e 22 a 24 % de reserva útil (teste 6).
  - Temperatura máxima de 28 °C.

### 3.3 Arrasto em cruzeiro (CD0 real) e velocidade de cruzeiro

- **Problema.** A 200 km/h o cruzeiro pede 150 kW e 751 Wh/km, com L/D de 5,9, contra 80 kW, 400 Wh/km e 11,3.
- **Causa.**
  - CD0 equivalente de 0,074 contra 0,030.
  - A carroceria (Cd 0,30 × 2,1 m² = 0,63 m²) sozinha dá 1.378 N a 200 km/h.
  - Braços e cubos somam mais 0,12 m².
- **Mudança.**
  - Carroceria de **Cd 0,30 → 0,25**: fundo liso, traseira alongada, rodas carenadas. É o valor típico de um carro
    elétrico atual.
  - Braços e cubos com carenagem: CdA extra de **0,12 → 0,06 m²**.
  - Velocidade de cruzeiro de **200 → 180 km/h** (50 m/s): o ponto de menor energia por km com folga de
    1,3·V_estol sem flap.
  - Para a referência ficar coerente com a simulação, CD0 de referência de 0,030 → **0,061**.
- **Resultado.**
  - A 200 km/h: 138 kW (−8 %), L/D de 7,2.
  - A 180 km/h: 114 kW e 632 Wh/km.
  - O mínimo continua em 144 km/h (85 kW, 591 Wh/km).
- **O que não fecha.** Os 80 kW da seção 2 em cruzeiro não são alcançáveis com uma carroceria de carro de 2,1 m² de
  área frontal. Na simulação, nem o ótimo de 144 km/h chega lá. Para chegar perto de 80 kW a 200 km/h, o carro
  precisaria de CdA total de cerca de 0,36 m², a área de arrasto de um avião leve. Isso não combina com um carro de
  rua de 1,9 × 2,0 m. A missão de 30 km fecha mesmo assim, porque a bateria corrigida cobre o cruzeiro real.

### 3.4 Falha de um motor em pairar ou subida: queda certa

- **Problema.** No original, todos os 12 casos de falha em pairar e subida terminam em impacto a 6,9 a 19 m/s.
- **Causa.** Com 1 motor por rotor, perder um rotor deixa o carro sem controle de momento para sustentar o peso: o
  empuxo máximo é de 0,61·W.
- **Mudança.**
  - **2 motores independentes por rotor**, cada um com o seu inversor.
  - **115 kW de eixo por rotor** (2 × 57,5 kW).
  - Massa de 22 → **25 kg** por rotor.
  - Critério: (2·T(P/2) + 2·T(P))/W ≥ 1,05.
- **Resultado.**
  - Margem de **1,052·W** com um motor parado, medida na simulação com comandos fixos.
  - T/W normal de 1,30 (era 1,21).
  - Teste 8 com o piloto: 24 de 24 falhas de motor terminam em pouso vertical a 0,22–0,60 m/s, sem dano (§1.8).

### 3.5 Estabilidade longitudinal e direcional

- **Problema.**
  - Margem estática de −4,6 % da corda: o avião é instável em arfagem.
  - Instável em guinada (My em β = 0,05 com sinal errado).
  - No estol sem rotores o carro capota de costas (α de 179°).
- **Causa.**
  - O momento de Munk do corpo, com volume declarado de **13 m³**. Esse valor é impossível: é maior que
    A_frontal × L = 9,66 m³.
  - Deriva pequena (1,0 m²) para o corpo longo.
  - Bagagem de 54 kg atrás (x = −1,4 m).
- **Mudança.**
  - Volume do corpo de **13 → 7,7 m³** (0,8·A·L). É uma correção de coerência dos dados.
  - Deriva de **1,0 → 1,6 m²** (altura de 0,8 → 1,2 m, dobrável para a estrada).
  - Bagagem de **54 kg em x = −1,4 → 38 kg em x = −0,5 m**, atrás dos bancos.
  - A empenagem horizontal ficou em 2,2 m². O agente 23 mediu que +0,2 m² dá só +0,2 % de margem, por causa do braço
    curto. Mover o CG rende mais.
- **Resultado.**
  - Margem estática de **+9,6 %** no peso máximo e +7,4 % no carro leve.
  - Faixa medida de CG com margem ≥ 5 %: x_CG de +0,005 a +0,106 m (teste 11).
  - My(β = 0,05) = −125 N·m, estável.
  - O estol sem rotores sai sozinho, com α máx. de 16 a 22°.

### 3.6 Massa máxima de decolagem

- **Problema.** Os 54 kg de margem não cobrem as correções acima.
- **Mudança.** O laço de massa (pairar ∝ m^1,5, energia, bateria e estrutura) convergiu em **1.304 kg**:

| Item | Original | Corrigido |
|---|---:|---:|
| Bateria | 228 | 280 |
| Motores de voo | 88 | 100 |
| Braços e rotores | 60 | 82 |
| Fuselagem + asa + empenagem | 320 | 341 |
| Rodas e motores das rodas | 80 | 91,5 |
| Chassi | 70 | 70 |
| Interior e sistemas | 120 | 120 |
| Ocupantes | 180 | 180 |
| Bagagem e margem | 54 | 39 |
| **MTOW** | **1.200** | **1.304** |

  O valor de 1.304 kg é a soma dos itens de `projeto_corrigido.json`.

- **Resultado.** V de estol com flap de 32,7 m/s (118 km/h). Para manter a mesma V_estol a asa teria de crescer de 12
  para cerca de 13 m², mas não foi preciso: a transição e a recuperação passam com 12 m².

### 3.7 Modo estrada: autonomia de 250 km

- **Problema.** Autonomia de 220 km a 100 km/h, contra 250 km.
- **Causa.** Os auxiliares (1,5 kW, 15 Wh/km) ficaram fora da conta da seção 2, mais 4 % de arrasto da empenagem.
- **Mudança.** Nenhuma mudança específica além do Cd 0,25 e da bateria maior do projeto corrigido. Basta corrigir a
  especificação: 220 km a 100 km/h com auxiliares no original. O corrigido mede 291 km (§1.13).
- **Torque das rodas.** De 1.100 → **1.250 N·m** por roda, para manter o 0–100 em 8,2 s com 1.304 kg.

### 3.8 Controle: pairar com vento cruzado e transição com vento permanente

São mudanças de software, não de projeto. Elas não aparecem no `projeto.json`.

- **Pairar com vento cruzado de 10 m/s.** Os rotores 2 e 3 vão a 98 a 101 kW de eixo, com 3 % de folga, só para
  segurar o rumo contra o catavento da deriva maior. **Mudança proposta:** em pairar, alinhar o nariz com o vento
  relativo quando |vento| > 5 m/s. O momento de guinada cai para perto de zero e a folga dos motores volta a cerca
  de 30 %.
- **Degrau de vento na transição.** Deriva de 3,1 a 3,6 m (teste 7). **Mudança:** o controle de posição lateral deve
  usar a estimativa do vento (feedforward) e não só o erro de posição.
- **Turbulência em cruzeiro.** A arfagem oscila 4,8 a 10° pico a pico com turbulência moderada (teste 11). **Mudança:**
  amortecimento de arfagem com realimentação de q no profundor e alívio de rajada com flaps. É conforto, não
  segurança.
- **Velocidade mínima com a asa.** Com turbulência, V ≥ 25 m/s. Abaixo disso, voo só nos rotores (teste 9).

---

## 4. Projeto original contra projeto corrigido

| Parâmetro | Original | Corrigido | Motivo |
|---|---:|---:|---|
| MTOW | 1.200 kg | **1.304 kg** | laço de massa |
| Diâmetro dos rotores | 2,0 m | **2,4 m** (pás dobráveis) | carga de disco |
| Posição lateral dos cubos | ±1,3 m | **±1,8 m** | esteira fora da carroceria |
| Posição longitudinal dos cubos | ±1,7 m | **+1,756 / −1,644 m** | pares a ±1,7 m do CG |
| Motores por rotor | 1 | **2** | falha de um motor |
| Potência de eixo por rotor | 110 kW | **115 kW** (2 × 57,5) | margem com falha ≥ 1,05 |
| Massa de motor por rotor | 22 kg | **25 kg** | 5 kW/kg + inversor |
| Bateria | 45,5 kWh, 228 kg | **56 kWh, 280 kg** | 8C no fim da missão e reserva |
| R do pacote / hA | 0,055 Ω / 180 W/K | **0,0447 Ω / 222 W/K** | mais células em paralelo |
| Cd frontal | 0,30 | **0,25** | arrasto de cruzeiro |
| CdA extra em voo | 0,12 m² | **0,06 m²** | carenagem de braços e cubos |
| Volume do corpo (Munk) | 13 m³ | **7,7 m³** | coerência e estabilidade |
| Deriva | 1,0 m² | **1,6 m²** | guinada |
| Bagagem | 54 kg em x = −1,4 m | **38–39 kg em x = −0,5 m** | margem estática |
| Torque por roda | 1.100 N·m | **1.250 N·m** | 0–100 em cerca de 8 s |
| Velocidade de cruzeiro | 200 km/h | **180 km/h** | energia |
| Asa | 12 m², AR 6,75 | 12 m², AR 6,75 (mantida) | — |
| **Resultados medidos** | | | |
| P de pairar | 440 kW (não decola) | **337–347 kW** | |
| T/W | 1,21 (sem bateria) | **1,30**; 1,05 com um motor falho | |
| P a 200 km/h / 180 km/h | 150 / 121 kW | **138 / 114 kW** | ref. 80 kW |
| Missão de 30 km | não decola (42,5 kWh estimados) | **33,3–34,3 kWh, reserva 22–24 %** | ref. 30,3 kWh |
| Margem estática | −4,6 % | **+9,6 %** | |
| V_estol com flap | 31,1 m/s | 32,7 m/s | ref. 31,6 |
| Altitude-densidade máx. para pairar | não paira | **5.993 m** | |
| 0–100 km/h | 7,86 s | 8,20 s | |
| Estrada a 100 km/h | 149 Wh/km (164 com aux.), 220 km | 153 Wh/km com aux., **291 km** | ref. 143 Wh/km, 250 km |
| Alcance da missão no ar, 20 % de reserva | não decola (estimativa: 25,9 km) | **43,9 km** a 153 km/h; 38,0 km a 200 km/h | ref. 30 km |

---

## 5. Limitações da simulação

O que o simulador **não captura**, e o que ainda precisa de túnel de vento, bancada e certificação.

**Aerodinâmica.**
- Faixas (strip theory) com linha sustentadora simplificada.
- Pós-estol pelo modelo de Viterna: o CL e o CD acima de 20° são estimativas. A recuperação de estol e o comportamento
  em α alto precisam de túnel de vento, com o carro inteiro e os rotores girando.
- O corpo é um conjunto de coeficientes: Cd, Munk e arrasto com derrapagem pela fórmula
  Cd(1 + 2,5·min(sin²β, sin²20°)). Não há CFD nem medida.
  - O arrasto do corpo **com vento lateral na estrada cai** em vez de subir (agente 19). É um defeito conhecido do
    modelo de derrapagem do corpo no modo estrada.
- Interferência asa-corpo, efeito de canard dos braços e esteira da asa sobre a empenagem: só modelos de primeira
  ordem.
- Efeito solo da asa e do rotor por fórmulas empíricas (Cheeseman–Bennett). Sem recirculação nem ingestão de esteira
  perto do chão.

**Rotores.**
- Teoria do momento com Glauert, FM calibrada em 0,70 e κ = 1,15. Não há teoria de elemento de pá nem modelo de anel
  de vórtice (vortex ring state) em descida vertical rápida.
  - O piloto limita a descida a cerca de 1,6 m/s, mas o modelo **não pune** descidas mais rápidas.
- Esteira modelada como tubo reto a jusante. Sem contração realista, sem interação entre rotores e sem esteira
  arrastada pelo vento.
  - O download de 13 % no original é uma estimativa: precisa de túnel de vento ou de teste em bancada com a
    carroceria.
- Inclinação dos rotores (tilt) e articulação dos braços: sem dinâmica nem folga mecânica. A inércia com os braços
  dobrados não é recalculada.
- Ruído (acústica): não modelado. Vai ser decisivo na certificação urbana.

**Estrutura e motores.**
- Corpo rígido: sem aeroelasticidade, flutter da asa dobrável, flexão dos braços ou fadiga.
- Motores: atraso de 1ª ordem (50 ms) e eficiência por mapa. Sem modelo térmico do motor e do inversor nem desligamento
  por temperatura. Os 5 kW/kg e o pico de 110 a 115 kW precisam de teste de bancada.

**Bateria.**
- Modelo de 1 nó térmico, sem gradiente entre células, sem envelhecimento e sem dispersão entre células.
- A taxa de 8C sustentada por 3 minutos, com o pacote a mais de 50 °C, precisa de bancada.
- Propagação térmica e segurança (DO-311A ou equivalente) não estão no escopo.

**Atmosfera e vento.**
- Dryden MIL-F-8785C com vento médio uniforme. Sem cisalhamento urbano, esteira de prédios, térmicas ou
  microexplosões.

**Controle.**
- O controlador é um projeto de simulação: sem sensores com ruído, sem atraso de estimação e sem redundância de
  computadores.
- Certificação (SC-VTOL da EASA, ou FAA parte 21.17(b) com powered-lift) exige análise de falhas (FHA e SSA), DO-178C
  e DO-254. Nada disso foi feito.

**Estrada.**
- Pacejka simplificado, sem carga transferida para a dinâmica lateral completa.
- Rampa com quina (degrau de declividade sem curva de concordância).
- O estado inicial "no chão" ignora a declividade (achado #6).

**Dados de projeto do enunciado tomados como hipótese.**
- Empenagem (2,2 m² e 1,0 m²), volume do corpo, posições de massa e eficiências de cruzeiro (0,85 × 0,85).
- Os números absolutos do relatório dependem deles. As **tendências** (download, 8C, CD0 e redundância) são
  robustas.

---

## 6. Agentes, arquivos e como reproduzir

O contrato entre os agentes está em `CONTRATO.md`, e todos os valores de projeto em `projeto.json`. Cada agente
editou só a sua pasta.

| # | Função | Pasta e arquivos |
|---|---|---|
| 1 | Corpo rígido, inércia, contato | `src/fisica/` |
| 2 | Rotores e motores | `src/rotores/` |
| 3 | Aerodinâmica da asa e do corpo | `src/aero/` |
| 4 | Atmosfera ISA e vento Dryden | `src/atmosfera/` |
| 5 | Bateria | `src/bateria/` |
| 6 | Modo estrada | `src/estrada/` |
| 7 | Controle de voo e piloto automático | `src/controle/` |
| 8 | Visual 3D | `src/visual/` |
| 9 | Câmeras | `src/cameras/` |
| 10 | Painel e gráficos | `src/painel/` |
| 11–20 | Testes da seção 4 | `testes/a11_*` … `testes/a20_*`, `resultados/` |
| 21 | Revisor de física | `avaliacao/a21_*` |
| 22 | Caçador de erros | `avaliacao/a22_*` |
| 23 | Avaliador do projeto | `avaliacao/a23_*`, `projeto_corrigido.json` |
| — | Principal: montagem, cenários, referência, resumo | `src/sim/`, `src/util/`, `src/referencia/`, `src/main.js`, `avaliacao/resumo_resultados.mjs` |

**Comandos:**

```bash
cd carro-voador
npm install
npm run dev                         # simulação 3D no navegador (teclas 1–5: missões; H: ajuda)
npm test                            # 128 testes automáticos
node src/referencia/calculos.js     # confere a seção 2
node testes/a11_decolagem_pouso.mjs # cada script roda as três versões (original, diagnóstico, corrigido)
PROJETO=projeto_corrigido.json node testes/a13_missao.mjs   # só uma versão
node avaliacao/resumo_resultados.mjs                        # gera resultados/RESUMO_RESULTADOS.md
```
