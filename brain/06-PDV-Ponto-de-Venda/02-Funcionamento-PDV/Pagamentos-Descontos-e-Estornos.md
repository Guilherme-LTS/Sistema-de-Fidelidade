---
title: PDV — Pagamentos, Descontos, Gorjeta, PAT e Estornos
tags:
  - pontus
  - pdv
  - pagamentos
  - estorno
  - conformidade
updated: 2026-12-26
summary: Mecânica de pagamento misto (multi-tender), troco, regras legais PAT (VR/VA vs álcool), Lei da Gorjeta 13.419/2017, alçadas de desconto, cancelamentos pós-envio e estorno em 4 vias.
---

# 💳 Pagamentos, Descontos, Gorjeta e Estornos

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Banco-de-Dados-e-Integridade]] | [[06-PDV-Ponto-de-Venda/05-Dispositivos-e-Infra/Compliance-Fiscal-Brasil]] | [[03-Regras-de-Negocio/Cashback-e-Integracao-Fidelidade]]

---

## 1. Pagamento Misto (*Multi-Tender*), Troco e Cashback

É rotina no Brasil pagar uma única conta com **2 a 4 meios diferentes** (ex.: R\$ 10 Cashback Pontus + R\$ 50 Pix + R\$ 30 Débito).
- **Invariante contábil:** `SUM(sale_payments.amount_cents) == order.total_cents` (incluindo `method = 'cashback'`).
- **Regra do troco (somente espécie):** se o saldo é R\$ 33,00 e o cliente entrega R\$ 50,00:
  - `tendered_cents = 5000` | `amount_cents = 3300` | `change_cents = 1700` (validado por `CHECK` no PostgreSQL!).
  - O caixa contabiliza **R\$ 33,00** líquidos na gaveta — jamais R\$ 50,00.
- **Atalhos rápidos de cédula:** `[Exato]`, `[R$ 20]`, `[R$ 50]`, `[R$ 100]`, `[R$ 200]` (ou smart rounding dinâmico: `Exato / 75 / 80 / 100`).
- **Tratamento fiscal do Cashback (`ADR-08`):** padrão recomendado **`fiscal_treatment = 'discount'`** (`vDesc` desconto incondicional na NFC-e, evitando tributar desconto no Simples Nacional); `'payment'` (`99-Outros`) disponível como opção para validação do contador.

## 2. Conformidade PAT (VR/VA) e Lei da Gorjeta

> [!IMPORTANT] Regras Legais Brasileiras Integradas ao PDV `[FATO VERIFICADO]`
> - **PAT (Programa de Alimentação do Trabalhador — VR/VA):** é **proibido** pagar bebidas alcoólicas com VR/VA, cobrar taxa extra ou exigir valor mínimo exclusivo para VR/VA. Exemplo: conta de R\$ 78 (R\$ 58 almoço + R\$ 20 cervejas) → o PDV deve permitir split (R\$ 58 VR + R\$ 20 Pix/Débito) e sinalizar itens alcoólicos (V1.0).
> - **Lei da Gorjeta (Lei nº 13.419/2017) & CDC:** a taxa de serviço (10%) é **sempre opcional** (toggle 1-clique para remover/editar). Gorjeta **não é receita do restaurante** — pertence aos funcionários, com retenção máxima para encargos de **20% (Simples Nacional)** e **33% (Lucro Presumido/Real)**.
> - **Decisão Pontus (`ADR-08`):** por padrão, **excluir taxa de serviço (10%) e taxa de entrega** da base elegível de pontos/cashback (`eligible_loyalty_cents`).

---

## 3. Descontos, Alçadas e Cancelamento de Itens

- **Descontos (R\$ ou %):** por item (ex.: cortesia em 1 sobremesa atrasada) ou no total da conta.
- **Alçada por cargo (`max_discount_bps`):** operador inicia com **`0%`** (padrão antifraude); acima do teto exige **PIN de gerente/admin** + motivo obrigatório.
- **Consumo Staff & Cortesias:** classificar como tipos separados do cancelamento por erro (não distorce análise de perdas/CMV).

| Momento do Cancelamento | Risco | Regra no Pontus PDV |
| :--- | :--- | :--- |
| **Antes de enviar (`pending`)** | Baixo | Remoção livre pelo operador/garçom, sem registro de desperdício. |
| **Após enviado (`sent`/`preparing`/`ready`)** | Alto | **PIN de gerente** + motivo estruturado + flag **`"Já foi produzido?"`** (`Sim = Perda/Desperdício` \| `Não = Erro antes preparo`) + alerta imediato `CANCELADO` no KDS/impressora. |

---

## 4. Estorno Pós-Fechamento da Venda (Impacto em 4 Vias)

Cancelar uma venda já encerrada coordena obrigatoriamente **4 camadas** (ver diagrama ACID em [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Banco-de-Dados-e-Integridade]]):

1. **Caixa:** nunca reabrir turno fechado! Se estornado em espécie, lança saída `refund_cash_out` no **turno aberto atual** (ou transferência manual registrada fora da gaveta).
2. **Meios de Pagamento:** alerta obrigatório para estornar na maquininha POS/TEF ou devolver Pix (ou aciona API de estorno automático quando integrado).
3. **Fiscal (Regra SEFAZ NFC-e — Ajuste SINIEF 07/18 `[FATO VERIFICADO]`):**
   - Janela legal máxima de **30 minutos** após autorização (alguns estados têm 15–20 min) e mercadoria não saída.
   - **Passou de 30 min:** SEFAZ rejeita (`Rejeição 501`) → marcar `requires_return_nfe` e alertar o contador para emitir **NF-e de Devolução/Entrada**.
4. **Fidelidade & Cashback Pontus (na mesma transação ACID):**
   - **Reversão de crédito ganho (`reverseCreditLotInTx`):** faz clawback apenas do `remaining_cents` disponível; **nunca negativa o saldo** e grava `unrecovered_cents` para auditoria do gerente.
   - **Reversão de resgate usado (`reverseRedemptionInTx`):** devolve centavos aos lotes originais (estendendo validade em **+7 dias** se expiraram no intervalo).
   - **Reversão de pontos (`reverseTransactionInTx`):** marca a transação de pontos ligada ao pedido como `reversed`.
   - **Regra anti-corrente:** na venda original, pontos/cashback sempre incidem **somente sobre o valor líquido pago** (`eligible_loyalty_cents`), nunca sobre o trecho abatido com cashback.
