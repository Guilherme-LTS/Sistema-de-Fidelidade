---
title: Regras de Negócio — Cashback e Integração com Fidelidade
tags:
  - pontus
  - regras-de-negocio
  - cashback
  - fidelidade
  - hibrido
updated: 2026-12-24
summary: Análise das 3 arquiteturas de coexistência entre Pontos e Cashback, matriz dos 4 cenários operacionais, regras matemáticas em centavos/basis points, travas anti-corrente, estornos e experiência B2B/B2C.
---

# 💵 Regras de Negócio — Cashback e Integração com Fidelidade

Relacionado: [[00-INDEX]] | [[03-Regras-de-Negocio/Pontos-Resgates-e-Expiracao]] | [[04-Produto-e-Design/Cashback-Pesquisa-de-Mercado]] | [[04-Produto-e-Design/Cashback-Plano-Estrategico-e-Arquitetura]]

> [!IMPORTANT] Princípio de Design
> Cada estabelecimento tem sua própria estratégia comercial. **Nenhum restaurante deve ser forçado** a usar pontos para ter cashback, nem forçado a desligar pontos ao ativar cashback.

---

## 1. Matriz dos 4 Cenários de Operação do Estabelecimento

Controlados por duas feature flags independentes na tabela `tenants` (`loyalty_enabled` e `cashback_enabled`):

| Cenário | `loyalty_enabled` | `cashback_enabled` | Caso de Uso Típico | Comportamento no Caixa e no Portal |
| :--- | :---: | :---: | :--- | :--- |
| **1. Somente Fidelidade (Pontos)** | `true` | `false` | Padrão atual de todos os tenants existentes (100% retrocompatível). Cafeterias, bares e restaurantes que preferem prêmios de baixo CMV. | UI atual intacta. Nenhuma tela ou campo de cashback polui o fluxo. |
| **2. Somente Cashback (R\$)** | `false` | `true` | Restaurantes, delivery próprio, salões e varejo que não querem gerenciar catálogo de prêmios e preferem *"X% de volta na próxima compra"*. | Sidebar oculta *Recompensas*; caixa exibe **Lançar Compra (+Cashback)** e **Usar Cashback (R\$)**; portal mostra apenas carteira em R\$. |
| **3. Híbrido (Pontos + Cashback)** | `true` | `true` | Operações maduras que combinam retenção rápida (cashback curto, ex.: 30d) com objetivo aspiracional (pontos para prato/drink especial). | Caixa unificado informa CPF + valor uma única vez (opcionalmente aplica resgate de cashback e credita pontos/cashback na mesma transação). |
| **4. Nenhum Ativo (CRM / Avaliações)** | `false` | `false` | Estabelecimento em onboarding, pausa temporária ou usando apenas captação QR/NFC e base de clientes (ou futuro PDV puro). | Bloqueia novos lançamentos/resgates de benefício; mantém histórico, consultas de saldo remanescente (para resgate até expirar), avaliações e base LGPD. |

> [!TIP] Regra de Segurança ao Desativar um Módulo
> Desativar `loyalty_enabled` ou `cashback_enabled` **nunca apaga saldos históricos**. Novos *créditos* param imediatamente, mas saldos ainda válidos continuam visíveis ao consumidor e resgatáveis (ou expirando normalmente via cron) até zerarem — evitando passivo jurídico com o consumidor (CDC).

---

## 2. Comparação das Alternativas de Coexistência Arquitetural

| Critério | Alternativa A: Acoplar em `transactions` atual | Alternativa B: Dois sistemas totalmente isolados | Alternativa C: Módulos independentes sobre núcleo comum ✅ |
| :--- | :--- | :--- | :--- |
| **Integridade financeira** | ❌ Mistura `points_earned` (inteiro abstrato) com centavos BRL (`numeric`/int); risco alto de erro de arredondamento e bug contábil. | ✅ Isolamento total de tabelas e cálculos. | ✅ Tabelas e ledgers dedicados (`cashback_lots`, `cashback_ledger`) separados de `transactions`. |
| **Experiência no caixa (< 3s)** | 🟡 Simples, porém confuso em modo híbrido. | ❌ Exige dois lançamentos separados pelo operador para a mesma compra. | ✅ **Evento único de compra no modo híbrido** (`POST /beneficios/compra` orquestrando ambos os serviços numa transação ACID). |
| **Reaproveitamento de infraestrutura** | ✅ Reaproveita tudo, mas com dívida técnica severa. | ❌ Duplica cadastro de CPF, LGPD, notificações, outbox e auditoria. | ✅ Compartilha `consumer_profiles`, `customers`, `audit_logs`, `notificacoes/outbox` e `cron`. |
| **Evolução futura (PDV/ERP)** | ❌ Exigiria reescrever o ledger ao lançar `feat/ponto-de-venda`. | 🟡 Integração duplicada no PDV. | ✅ O PDV dispara apenas `external_order_ref` e o orquestrador aplica as flags do tenant. |
| **Manutenção e desligamento individual** | ❌ Cheio de `IF mode === ...` espalhados no código de pontos. | ✅ Desliga fácil. | ✅ Cada domínio é independente; zero regressão nos fluxos de pontos existentes. |

**Decisão Recomendada:** **Alternativa C** — *Subledgers independentes sobre núcleo compartilhado de identidade, feature flags e orquestração de compra*.

---

## 3. Regras Anti-Conflito e Anti-Duplicidade no Modo Híbrido

Quando **ambos** os módulos estão ativos (`loyalty_enabled = true` e `cashback_enabled = true`), configuramos explicitamente em `tenant_cashback_settings`:

1. **Política de Acúmulo Híbrido (`hybrid_earn_mode`)**:
   - **`both` (default):** uma única compra gera **pontos E cashback** simultaneamente (ex.: 1 ponto a cada R\$ 5 + 3% de cashback).
   - **`choose_at_checkout`:** o caixa escolhe na hora se aquela compra específica pontua em Fidelidade **ou** gera Cashback (útil para campanhas específicas).
2. **Regra de Ouro Anti-Corrente (`earn_on_redemption_order`)**:
   - **Nunca** calcular novo cashback (ou novos pontos) sobre a parcela paga com saldo de cashback!
   - Opções configuráveis pelo lojista:
     - **`net_paid_only` (recomendado como default):** `valor_elegivel = valor_bruto - cashback_usado`. Ex.: conta de R\$ 100,00 paga com R\$ 20,00 de cashback + R\$ 80,00 no cartão → novo cashback (5%) incide apenas sobre **R\$ 80,00** = **R\$ 4,00**.
     - **`none` (estilo CRMBonus):** qualquer compra que utilize resgate de cashback **não gera novo cashback** naquela visita (máxima proteção de margem).
3. **Resgate Combinado na Mesma Compra**:
   - Permite abater saldo de cashback em R\$ e acumular pontos sobre o valor líquido efetivamente pago, ou escolher apenas um — controlado por `allow_points_and_cashback_redemption_same_order` (default: `false` no MVP para simplificar a regra no caixa).
4. **Identidade e Chave de Idempotência**:
   - Toda mutação de compra/resgate aceita `idempotency_key` (única por `tenant_id`), garantindo que clique duplo ou retry de internet no balcão **nunca** gere crédito ou débito duplicado em nenhum dos dois ledgers.

---

## 4. Regras Matemáticas e de Negócio do Cashback

> [!IMPORTANT] Zero Ponto Flutuante (Floating-Point)
> Todos os valores monetários são armazenados e calculados como **inteiros em centavos BRL** (`integer`, ex.: `R$ 15,50` = `1550`). Todos os percentuais são armazenados em **basis points (`bps`)** (`100 bps = 1,00%`, ex.: `500 = 5,00%`, `1250 = 12,50%`).

### 4.1 Acúmulo (Crédito)
- `net_amount_cents = gross_amount_cents - redeemed_cashback_cents`
- Se `net_amount_cents < min_purchase_cents` → cashback gerado = `0`.
- `raw_cashback_cents = Math.floor((net_amount_cents * cashback_rate_bps) / 10000)` *(arredondamento sempre para baixo, protegendo a margem do lojista)*.
- Se `max_cashback_per_order_cents` estiver definido e `raw_cashback_cents > max_cashback_per_order_cents` → aplica o teto.
- **Carência**: `available_at = now() + grace_period_days` (default recomendado: **`0` ou `1` dia**).
- **Validade**: `expires_at = available_at + expiration_days` (default recomendado: **`45` dias**; faixa permitida: `7` a `365` dias).

### 4.2 Classificação de Saldo (Idêntica à Fidelidade)
- **Disponível**: `status = 'active'` e `remaining_cents > 0` e `available_at <= now()` e `expires_at > now()`.
- **Pendente (em carência)**: `status = 'active'` e `remaining_cents > 0` e `available_at > now()`.
- **Expirando em breve**: saldo disponível cujo `expires_at <= now() + 7 days` (ou `days_before` da configuração de notificações).

### 4.3 Utilização (Resgate / Débito FIFO)
1. Adquire lock pessimista na linha do cliente (`SELECT id FROM customers WHERE id = $1 FOR UPDATE`) — impede *double-spending* simultâneo em dois caixas.
2. Valida **travas de margem**:
   - `requested_cents >= min_redemption_cents` (ex.: mínimo R\$ 1,00 ou R\$ 5,00).
   - `gross_amount_cents >= min_order_for_redemption_cents` (ex.: pedido mínimo de R\$ 30,00 para usar saldo).
   - `max_allowed_by_percent = Math.floor((gross_amount_cents * max_redemption_percent_bps) / 10000)` (ex.: `3000 bps = 30%` do valor total da conta → protege o caixa garantindo entrada mínima de 70% de dinheiro novo).
   - `requested_cents <= Math.min(available_balance_cents, max_allowed_by_percent)`.
3. **Dedução FIFO por `expires_at ASC`**: consome primeiro os lotes mais próximos do vencimento, decrementa `cashback_lots.remaining_cents`, cria `cashback_redemptions` + itens detalhados em `cashback_redemption_items`, e insere uma entrada imutável `DEBIT_REDEMPTION` em `cashback_ledger` com `balance_after_cents`.

### 4.4 Expiração Automática (Cron)
- Integrado ao webhook existente `POST /webhooks/cron/expire` (ou endpoint dedicado `/webhooks/cron/expire-cashback`) protegido por `CRON_SECRET`.
- Seleciona lotes vencidos com `FOR UPDATE SKIP LOCKED`, zera `remaining_cents`, muda `status = 'expired'` e grava evento imutável `DEBIT_EXPIRATION` em `cashback_ledger` + `audit_logs`.

### 4.5 Cancelamentos, Estornos e Ajustes Manuais
- **Estorno de Compra que Gerou Crédito (`reverseCashbackCredit`)**:
  - Restrito a `role: "admin"` (ou operador com permissão explícita futura).
  - Se o lote está intacto (`remaining_cents === original_cents`) → zera `remaining_cents`, marca `status = 'reversed'` e grava `DEBIT_REVERSAL`.
  - Se o lote já foi **parcialmente ou totalmente gasto** → no MVP, estorna o `remaining_cents` restante (nunca gera saldo negativo confuso no balcão) e registra `unrecovered_cents` no `metadata` do `cashback_ledger` e `audit_logs` para acompanhamento gerencial.
- **Estorno de Compra que Usou Resgate (`reverseCashbackRedemption`)**:
  - Lê todos os registros de `cashback_redemption_items` vinculados ao resgate (padrão Shopify `DebitRevert`).
  - Restaura os centavos nos lotes originais e grava `CREDIT_REVERSAL_RESTORE` no `cashback_ledger`.
  - Se algum lote original já expirou entre o resgate e o estorno, estende `expires_at` por **+7 dias** (`status = 'active'`) para não punir o consumidor pelo cancelamento.
- **Ajuste Manual (`manualAdjust`)**:
  - Restrito a `admin` no MVP, exigindo `reason` obrigatório (mín. 5 chars) + gravação imutável `ADJUSTMENT_CREDIT` / `ADJUSTMENT_DEBIT` no ledger e `audit_logs`.

### 4.6 Antifraude no Balcão
- **Chave de idempotência** obrigatória no frontend/API.
- **RBAC**: apenas `admin` altera regras, faz estornos e ajustes manuais; `operador` apenas lança compras e aplica resgates dentro das travas configuradas; `novato` bloqueado.
- **PIN OTP opcional para resgates altos** (`require_pin_above_cents`, default `null` / desligado para preservar velocidade < 3s; quando configurado, ex.: acima de R\$ 30,00, envia código de 6 dígitos por e-mail via Resend — e futuramente WhatsApp/SMS — reaproveitando `otp.utils.ts`).

---

## 5. Experiência Esperada (B2B Admin vs. B2C Consumidor)

### Painel Admin B2B (`app.usepontus.com.br`)
- **Configurações → Programas de Benefício**: dois switches claros e independentes (*Programa de Pontos* e *Sistema de Cashback*) com explicação do modo ativo (Somente Pontos / Somente Cashback / Híbrido / Desativado).
- **Sidebar dinâmica**: exibe *Recompensas* quando `loyalty_enabled` está ativo; exibe *Cashback* quando `cashback_enabled` está ativo.
- **Tela de Caixa (`Lançar / Resgatar`)**:
  - Digita CPF + Valor da conta.
  - Se o cliente tem saldo de cashback disponível e o pedido atinge o mínimo, exibe toggle rápido *"Abater até R\$ XX,XX de saldo"* (respeitando o teto % automaticamente) e calcula na hora o valor líquido a cobrar no cartão/Pix + o novo cashback/pontos que o cliente vai ganhar.
- **Histórico & Estornos**: tabela paginada com botão **"Estornar"** (apenas `admin`, com confirmação em modal e motivo).

### Portal & Consulta Pública B2C (`www.usepontus.com.br`)
- **Consulta Rápida (só em `/fidelidade/[slug]`; `/acesso` exige login)**: exibe saldo em **pontos** e/ou saldo em **R\$ disponíveis** (e em carência / expirando em breve), respeitando as flags ativas do estabelecimento. Zero vazamento de PII mascarada.
- **Painel Autenticado (`/painel/[slug]`)**: abas limpas (*Pontos* | *Cashback* no modo híbrido; sem aba vazia quando apenas um módulo está ativo) + extrato legível por tipo de movimentação (*Cashback ganho*, *Cashback usado*, *Cashback expirado*, *Estorno*).
- **Notificações**: reaproveita `notifications` e `notification_outbox` com novos tipos (`CASHBACK_EARNED`, `CASHBACK_REDEEMED`, `CASHBACK_EXPIRING`, `CASHBACK_REVERSED`).
