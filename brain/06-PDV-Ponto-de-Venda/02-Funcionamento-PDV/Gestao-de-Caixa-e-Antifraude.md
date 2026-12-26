---
title: PDV — Gestão de Caixa, Turnos, Antifraude e Relatórios Essenciais
tags:
  - pontus
  - pdv
  - caixa
  - antifraude
  - relatorios
updated: 2026-12-26
summary: Ciclo de vida do turno de caixa (desacoplado de mesas abertas), Fechamento Cego, alerta trabalhista CLT Art. 2º, 7 fraudes reais internas com defesas e os 7 relatórios essenciais.
---

# 💵 Gestão de Caixa, Antifraude e Relatórios Essenciais

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/02-Funcionamento-PDV/Operacao-Comercial-e-Fluxos-de-Venda]] | [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Banco-de-Dados-e-Integridade]] | [[06-PDV-Ponto-de-Venda/04-UI-e-UX/Fluxos-Wireframes-e-Telas]]

---

## 1. Ciclo de Vida do Turno de Caixa (`cash_shifts`)

O caixa de um restaurante é um **livro-razão físico append-only por terminal e por turno** — nunca apenas um totalizador de vendas.

1. **Abertura (Fundo de Troco):** operador conta cédulas/moedas físicas e abre turno vinculado ao seu usuário individual e terminal. **Invariante crítica:** no máximo **1 turno aberto/fechando por terminal** (`UNIQUE PARTIAL INDEX`).
2. **Suprimento (Reforço):** entrada de espécie do cofre no meio do turno (troco para notas de R\$ 100/200). Exige motivo + registro imutável (`supply_in`).
3. **Sangria (Retirada):** retirada de espécie para o cofre ou pequena despesa de emergência (categorizar *"Despesa de Caixa"* separado de *"Sangria p/ Cofre"* para não distorcer a DRE!).
   - **Limite configurável:** aviso visual/sonoro no MVP; opção de bloqueio suave de vendas em dinheiro na V1.0 até realizar sangria com comprovante impresso.
4. **Troca de Turno com Salão Aberto *(Regra de Ouro do Food Service)*:**
   - Diferente do varejo de roupas, o restaurante **não fecha o salão** na troca do almoço para o jantar.
   - **Arquitetura correta:** **`orders` (mesas/comandas) pertencem ao estabelecimento, NÃO ao turno de caixa (`cash_shifts`).** O Operador A encerra seu turno normalmente mesmo com mesas abertas; o Operador B abre seu novo turno e recebe os pagamentos das mesas antigas. **O dinheiro entra no turno de quem efetivamente recebeu.**
   - No encerramento definitivo do expediente, o sistema alerta/bloqueia se houver mesas ou entregas pendentes.
5. **Conferência Cega (*Blind Close* — Default ON):**
   - Operador informa **apenas** o que contou fisicamente (dinheiro + comprovantes POS/VR/Pix manual). **Os valores esperados ficam ocultos.**
   - Após confirmar o encerramento imutável, o sistema calcula:
     - `Dinheiro Esperado = Fundo de Troco + Vendas Dinheiro (líquido de troco) + Suprimentos − Sangrias − Estornos Dinheiro`
     - `Diferença = Contado − Esperado` (`< 0` Falta/Quebra | `> 0` Sobra — *sobra também é erro grave*, indica troco a menos ou Pix/Cartão lançado como Dinheiro!).
6. **Conciliação Separada por Meio de Pagamento:**
   - **Dinheiro:** contagem física na gaveta.
   - **Pix:** separar *Pix Dinâmico/Integrado* (webhook automático) vs *Pix Manual/Estático* (risco de comprovante falso — exigir confirmação no app do banco!).
   - **Débito / Crédito:** conferência pelo resumo impresso da POS (MVP) ou automática via NSU/TEF (V1.0).
   - **VR / VA (PAT):** segregados de cartões comuns por terem **MDR e liquidação distintos** (D+15 a D+30).
   - **Cashback Pontus:** **JAMAIS entra na gaveta nem soma como cartão.** Aparece em linha própria (`Meio Interno / Abatimento Cashback Pontus`).

> [!CAUTION] Alerta Trabalhista — CLT Art. 2º `[FATO VERIFICADO]`
> O risco do negócio pertence ao empregador. Descontar quebra de caixa do salário **sem previsão contratual + adicional de quebra de caixa** ou prova individualizada de dolo/culpa gera passivo trabalhista. Por isso, **login/PIN individual por operador** é obrigatório para auditoria justa.

---

## 2. As 7 Fraudes Internas Clássicas & Defesas no Pontus PDV

| Fraude Real no Restaurante | Como Acontece | Defesa Nativa no Pontus PDV |
| :--- | :--- | :--- |
| **1. Cancelar após pagamento em dinheiro** | Cliente paga R\$ 80 em espécie e sai; caixa cancela e embolsa. | Bloqueio pós-envio/pós-pré-conta sem **PIN de gerente** + alerta *"cancelamento após pré-conta"*. |
| **2. Desconto / cortesia para amigos** | Aplica 30% de desconto e cobra cheio (ou recebe gorjeta). | Alçada `max_discount_bps` (padrão `0%` para operador) + motivo obrigatório + relatório de exceções. |
| **3. Venda "por fora" ("Caixa 2")** | Entrega cerveja/prato sem lançar no sistema e embolsa. | Regra *"cozinha/bar só produz com KDS/ticket"* + conferência de estoque simples em itens Curva A. |
| **4. Login compartilhado (`CAIXA1/1234`)** | Impede responsabilizar quem errou ou desviou. | Troca instantânea por **PIN individual 4–6 dígitos** gravando `operator_id` + `supervisor_id`. |
| **5. Transferência fantasma de mesa** | Move itens pagos p/ "mesa lixeira" e cancela às 01h. | `order_events` append-only registrando origem, destino, ator e horário de toda transferência/junção. |
| **6. Sangria oculta / desvio de sobra** | Retira dinheiro sem registrar ou vê sobra na tela aberta. | **Fechamento Cego** + PIN em sangrias altas + comprovante térmico para grampear no malote. |
| **7. Golpe do Pix falso** | Cliente exibe comprovante agendado/editado no pico. | Alerta visual no Pix manual + **Pix Dinâmico via webhook** (V1.0) com baixa automática. |

---

## 3. Os 7 Relatórios Essenciais (Sem Ruído de ERP)

1. **Resumo de Fechamento de Caixa** (por turno e consolidado diário, separando *Cashback Pontus Resgatado*, 10% gorjeta e taxas de entrega).
2. **Vendas por Hora, Dia e Canal** (mapa de calor para escalar equipe).
3. **Ticket Médio & Giro** — com comparativo **Clientes Fidelizados Pontus vs. Avulsos** (prova direta de ROI!).
4. **Curva ABC de Produtos (80/20)** — Classe A (~20% itens = ~80% receita) nunca pode faltar. Evolui para **Matriz BCG** com ficha técnica na Fase 3.
5. **Desempenho por Garçom & Base de Rateio dos 10%** (respeitando tetos da Lei da Gorjeta: 20% Simples / 33% Presumido-Real).
6. **Relatório de Exceções (Antifraude & Perdas)** — cancelamentos, descontos, cortesias e consumo de staff por operador/autorizador/% da receita *(benchmark saudável: `< 1%–2%`)*.
7. **CMV Estimado (Fase 3 — ERP)** — benchmark Abrasel/Sebrae: **28%–35%** geral; regra de ouro **`CMV + Folha ≤ 65%`**.
