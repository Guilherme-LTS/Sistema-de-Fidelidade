---
title: Cashback — Plano Estratégico e Arquitetura Consolidada
tags:
  - pontus
  - cashback
  - arquitetura
  - plano-estrategico
  - roadmap
updated: 2026-12-26
summary: Documento mestre consolidando pesquisa de mercado, integração com fidelidade, arquitetura técnica multi-tenant (subledger em centavos BRL), estratégia comercial, riscos, roadmap em etapas, plano de testes e decisões abertas para aprovação antes do código.
---

# 🏗️ Cashback — Plano Estratégico e Arquitetura Consolidada

Relacionado: [[00-INDEX]] | [[04-Produto-e-Design/Cashback-Pesquisa-de-Mercado]] | [[03-Regras-de-Negocio/Cashback-e-Integracao-Fidelidade]] | [[04-Produto-e-Design/Cashback-Estrategia-Comercial-e-Marketing]] | [[02-Infra-e-Integracoes/Supabase-DB-RLS-Storage]] | [[03-Regras-de-Negocio/Pontos-Resgates-e-Expiracao]]

> [!IMPORTANT] Status do Projeto
> **Fase atual: Implementado na branch `feat/sistema-cashback` (pronto para QA & merge).**  
> Migration `0011_add_cashback_module.sql` aplicada no Supabase Pontus com RLS hardened (`anon HEAD` → `401` nas 5 tabelas). Backend (`cashback`, `/configuracoes/modulos`, cron, notificações, testes unitários/integração) e Frontend (`/admin/cashback`, aba `Programas & Cashback`, Dashboard ROI, B2C `/acesso`, `/painel` e `/painel/[slug]`) concluídos.

---

## 1. Resumo Executivo da Oportunidade

O sistema atual do Pontus já resolve com solidez e segurança (auditado em produção em `40d1774`) o ciclo completo de **fidelidade por pontos**, **captação sem atrito (OTP/QR/NFC)** e **notificações escaláveis via Outbox**.

Adicionar **Cashback fechado (*closed-loop*)** amplia imediatamente o mercado endereçável da plataforma:
- Elimina a principal objeção de onboarding de restaurantes/varejos que **não querem gerenciar catálogo de prêmios físicos**.
- Reaproveita ~80% da infraestrutura já validada (`consumer_profiles`, `customers`, `audit_logs`, `notificacoes/outbox`, `cron`, `requireSubscription`, `RLS`).
- Permite ao Pontus vender um diferencial raro no SMB brasileiro: **Pontos, Cashback ou Híbrido em uma única assinatura**, sem comissão por venda e sem hardware obrigatório.
- Prepara o terreno perfeito para **`feat/ponto-de-venda`** (PDV já nascerá integrado aos dois modelos de benefício sem retrabalho).

---

## 2. Principais Referências de Mercado e Cases Analisados

Análise detalhada completa (com links oficiais) em [[04-Produto-e-Design/Cashback-Pesquisa-de-Mercado]]:
- **Regulação:** Resolução BCB nº 150/2021 (Art. 2º) — *closed-loop* dispensa licença BACEN.
- **Brasil:** **CRMBonus** (*giftback* de validade curta 15–45d, teto % por pedido, bloqueio de corrente de bônus, PIN opcional), **FideliZii** (carência, foco food service), **Donuz / Reton** (API REST com idempotência via `codigo_de_controle`), **Méliuz** (contraste *open-loop* que **não** adotaremos), e benchmarks **Saipos / Goomer / Izio&Co** (+15%–25% ticket médio, retorno > 35% em 30d, resgate saudável 40%–60%).
- **Internacional / APIs de referência:** **Square Loyalty API** (ledger append-only + eventos tipados + expiração), **Toast Loyalty** (descontos monetários em restaurantes, RBAC), **Voucherify** (earning rules, carência e limites de margem), **Talon.One** (**Subledgers** independentes + rollback priorizando `pending`) e **Shopify Store Credit API** (`Credit`, `Debit`, `DebitRevert`, `Expiration`, `balanceAfterTransaction`, FIFO por expiração).

---

## 3. Comparativo Síntese das Soluções Existentes

| Referência | Principal Lição Aproveitada no Pontus | O que Evitamos |
| :--- | :--- | :--- |
| **CRMBonus** | Validade curta (urgência), pedido mínimo, teto % no resgate e trava anti-corrente ("cashback sobre cashback"). | Contrato enterprise fechado e complexidade inicial. |
| **Donuz** | Chave de idempotência explícita em lançamentos de balcão. | Modelo de cobrança fragmentado por pacote de API. |
| **Méliuz** | Separação clara entre saldo `pending` e `available` + 1 conta/CPF. | Saque Pix *open-loop* (regulação BACEN/PLD). |
| **Square + Shopify** | **Ledger imutável append-only**, `balance_after_cents`, `DebitRevert` em cancelamentos e **FIFO por `expires_at ASC`**. | Exigir hardware/POS proprietário. |
| **Talon.One + Voucherify** | **Subledger separado** de pontos com regras independentes e travas de margem por pedido. | Motor genérico super-complexo antes do PMF. |

---

## 4. Modelo de Cashback Recomendado para a Pontus

- **Arranjo:** estritamente **fechado (*closed-loop*) por `tenant_id`** (nunca cross-tenant, sem saque Pix, sem P2P).
- **Precisão financeira:** **centavos inteiros BRL** (`integer`) + percentuais em **basis points** (`100 bps = 1,00%`), arredondamento `Math.floor` (sempre protegendo a margem do lojista, zero floats).
- **Ciclo de vida do lote:** `available_at` (carência configurável, default `0–1 dia`) → `expires_at` (validade configurável, default `45 dias`, 7–365d) → consumo **FIFO por `expires_at ASC`**.
- **Travas de margem nativas:** compra mínima para gerar, teto de cashback por pedido, saldo mínimo para resgate, pedido mínimo para resgate, **teto percentual do pedido** (ex.: máx. `30%` pago com cashback) e **trava anti-corrente** (`net_paid_only` por default).

---

## 5. Estratégia de Integração com o Sistema de Fidelidade

Análise completa em [[03-Regras-de-Negocio/Cashback-e-Integracao-Fidelidade]].  
**Arquitetura escolhida: Alternativa C** — *Subledgers independentes sobre núcleo compartilhado de identidade (`consumer_profiles`/`customers`), feature flags (`tenants.loyalty_enabled`, `tenants.cashback_enabled`) e orquestração única de compra*.

```mermaid
flowchart TD
  Compra["Evento de Compra / Caixa (CPF + Valor Bruto + Idempotency Key)"] --> Flags{"Feature Flags do Tenant"}
  Flags -->|"loyalty_enabled = true"| LoyaltySvc["TransacoesService (Pontos - transactions)"]
  Flags -->|"cashback_enabled = true"| CashbackSvc["CashbackService (Centavos - cashback_lots / ledger)"]
  LoyaltySvc --> Core["Núcleo Compartilhado: customers + audit_logs + notificacoes/outbox"]
  CashbackSvc --> Core
  Core --> B2C["Portal Consumidor + Quick Check + E-mail/WhatsApp"]
```

Os 4 cenários funcionam sem código duplicado e sem risco de regressão: **Somente Pontos**, **Somente Cashback**, **Híbrido (ambos)** e **Nenhum ativo (CRM/Avaliações)**. Desativar um módulo bloqueia apenas novos créditos, preservando saldos existentes para consulta/resgate até expirarem.

---

## 6. Arquitetura Técnica Proposta

### 6.1 Novos Módulos (Espelhando Convenção Atual do Monorepo)
- **Backend (`backend/src/modules/cashback/`):**
  - `cashback.routes.ts` — prefixo `/cashback` (B2B protegido por `requireAuth`, `requireSubscription`, `requireRole`) e `/consumer/cashback` (B2C `requireConsumerAuth`).
  - `cashback.controller.ts` — validação Zod, DTOs, mapeamento de erros (`AppError`, `ConflictError`).
  - `cashback.service.ts` — configuração, crédito, resgate FIFO com `FOR UPDATE`, expiração `SKIP LOCKED`, estorno de crédito, estorno de resgate (`CREDIT_REVERSAL_RESTORE`), ajuste manual e cálculo puro (`cashback.calculator.ts` 100% unit-testável!).
- **Orquestrador Híbrido (opcional leve):** `backend/src/modules/beneficios/beneficios.routes.ts` (ou rota `/cashback/compra`) para lançar **resgate de cashback + crédito de pontos + crédito de cashback** em **uma única transação PostgreSQL ACID** no modo híbrido.
- **Integrações com módulos existentes:**
  - `cron`: adicionar expiração de cashback e aviso `CASHBACK_EXPIRING` ao fluxo diário (`/webhooks/cron/expire` e `/notify-expiring`).
  - `notificacoes` / `outbox`: adicionar tipos `CASHBACK_EARNED`, `CASHBACK_REDEEMED`, `CASHBACK_EXPIRING`, `CASHBACK_REVERSED` e variáveis `{{valor_cashback}}`, `{{saldo_cashback}}`.
  - `public` & `consumer`: estender `quick-check` e `/consumer/dashboard` / `/consumer/tenant/:slug` com flags ativas e resumo da carteira de cashback (zero PII mascarada).
  - `dashboard`: incluir bloco de KPIs de ROI do cashback quando `cashback_enabled = true`.
  - **Gancho futuro para `feat/ponto-de-venda`**: campo opcional `external_order_ref` (ex.: ID do pedido do PDV) em `cashback_lots`, `cashback_redemptions` e `transactions`.
- **Frontend (`frontend/src/features/cashback/`):**
  - `cashback.api.ts`, `use-cashback.ts` (TanStack Query), telas B2B (`/admin/cashback` para caixa/extrato/estornos + aba em `/admin/configuracoes` para regras e switches de módulo) e componentes B2C (card de carteira em R\$, extrato legível, widget no Quick Check).

---

## 7. Estrutura de Dados e Principais Regras de Negócio

### 7.1 Diagrama Entidade-Relacionamento Proposto

```mermaid
erDiagram
  TENANTS ||--o| TENANT_CASHBACK_SETTINGS : "configura"
  TENANTS ||--o{ CASHBACK_LOTS : "emite"
  TENANTS ||--o{ CASHBACK_LEDGER : "audita"
  CUSTOMERS ||--o{ CASHBACK_LOTS : "possui lotes"
  CUSTOMERS ||--o{ CASHBACK_REDEMPTIONS : "resgata"
  CUSTOMERS ||--o{ CASHBACK_LEDGER : "movimenta"
  CASHBACK_REDEMPTIONS ||--|{ CASHBACK_REDEMPTION_ITEMS : "detalha FIFO"
  CASHBACK_LOTS ||--o{ CASHBACK_REDEMPTION_ITEMS : "deduz"
```

### 7.2 Alterações em `tenants` (Retrocompatíveis)
- `loyalty_enabled` (`boolean`, `NOT NULL`, `DEFAULT true`)
- `cashback_enabled` (`boolean`, `NOT NULL`, `DEFAULT false`)

### 7.3 Novas Tabelas (Migration futura `0011_add_cashback_module.sql` — com RLS ativo + revogação para `anon`)
| Tabela | Campos-Chave | Índices & Constraints Críticas |
| :--- | :--- | :--- |
| **`tenant_cashback_settings`** | `tenant_id` (unique FK), `rate_bps` (default `500`), `min_purchase_cents` (default `0`), `max_cashback_per_order_cents` (nullable), `grace_period_days` (default `0`), `expiration_days` (default `45`), `min_redemption_cents` (default `100`), `min_order_for_redemption_cents` (default `0`), `max_redemption_percent_bps` (default `3000`), `earn_on_redemption_order` (`'net_paid_only' \| 'none'`), `hybrid_earn_mode` (`'both' \| 'choose_at_checkout'`), `allow_combined_redemption` (bool default `false`), `require_pin_above_cents` (nullable) | `CHECK (rate_bps BETWEEN 0 AND 5000)`, `CHECK (max_redemption_percent_bps BETWEEN 1 AND 10000)`, `CHECK (expiration_days BETWEEN 1 AND 365)`, `UNIQUE (tenant_id)` |
| **`cashback_lots`** | `id` (uuid PK), `tenant_id`, `customer_id`, `source` (`'purchase' \| 'bonus_email' \| 'bonus_phone' \| 'bonus_review' \| 'adjustment'`), `gross_amount_cents`, `net_eligible_cents`, `original_cents`, `remaining_cents`, `rate_bps_applied`, `available_at`, `expires_at`, `status` (`'active' \| 'depleted' \| 'expired' \| 'reversed'`), `external_order_ref`, `idempotency_key`, `operator_id`, `created_at` | `CHECK (original_cents >= 0 AND remaining_cents >= 0 AND remaining_cents <= original_cents)`, **unique parcial `(tenant_id, idempotency_key)`**, índice FIFO `(tenant_id, customer_id, status, expires_at)` |
| **`cashback_redemptions`** | `id` (uuid PK), `tenant_id`, `customer_id`, `gross_amount_cents`, `cashback_used_cents`, `net_paid_cents`, `status` (`'completed' \| 'reversed'`), `external_order_ref`, `idempotency_key`, `operator_id`, `reversed_by`, `reversed_at`, `reversal_reason`, `created_at` | `CHECK (cashback_used_cents > 0 AND net_paid_cents >= 0)`, **unique parcial `(tenant_id, idempotency_key)`**, índice `(tenant_id, created_at)` |
| **`cashback_redemption_items`** | `id` (uuid PK), `redemption_id` (FK cascade), `lot_id` (FK), `cents_deducted`, `cents_restored` (default `0`), `created_at` | `CHECK (cents_deducted > 0 AND cents_restored >= 0 AND cents_restored <= cents_deducted)` |
| **`cashback_ledger`** *(append-only / imutável)* | `id` (uuid PK), `tenant_id`, `customer_id`, `event_type` (`'CREDIT_PURCHASE' \| 'CREDIT_BONUS' \| 'CREDIT_REVERSAL_RESTORE' \| 'ADJUSTMENT_CREDIT' \| 'DEBIT_REDEMPTION' \| 'DEBIT_EXPIRATION' \| 'DEBIT_REVERSAL' \| 'ADJUSTMENT_DEBIT'`), `amount_cents` (positivo crédito / negativo débito), `balance_after_cents`, `lot_id`, `redemption_id`, `operator_id`, `reason`, `metadata` (jsonb), `created_at` | Índice `(tenant_id, customer_id, created_at DESC)`, `(tenant_id, event_type, created_at DESC)`. **Nunca sofre `UPDATE` ou `DELETE`**. |

### 7.4 Segurança, Isolamento e Auditoria
- Todas as 5 tabelas nascem com **RLS habilitado**, `REVOKE ALL FROM anon`, policy por `tenant_id` (`request.jwt.claims` / `app.current_tenant`) e filtros explícitos `WHERE tenant_id = ...` em todas as queries do serviço.
- Locks pessimistas: `SELECT id FROM customers WHERE id = $1 FOR UPDATE` em créditos com resgate, resgates e estornos; `FOR UPDATE SKIP LOCKED` no cron de expiração.
- Auditoria dupla: `cashback_ledger` (contábil imutável) + `audit_logs` (ações administrativas com IP e operador).

---

## 8. Experiência Esperada para Estabelecimentos e Consumidores

- **Estabelecimento (Somente Cashback):** painel limpo sem abas de prêmios; caixa em 1 passo (*CPF + Valor → confirma desconto sugerido se houver saldo → mostra novo cashback gerado*).
- **Estabelecimento (Híbrido):** caixa único unificado mostrando claramente quanto o cliente pode abater em R\$ + quanto vai ganhar de pontos e/ou cashback após o desconto.
- **Consumidor (Portal & Quick Check):** saldo claro em R\$ (separando *Disponível*, *Em carência* e *Expirando em breve*), regras transparentes do estabelecimento (ex.: *"Use até 30% da sua conta"*), extrato amigável sem jargão técnico e alertas automáticos de crédito e vencimento.

---

## 9. Estratégia de Comercialização, Posicionamento e Monetização

Resumo executivo (detalhes completos em [[04-Produto-e-Design/Cashback-Estrategia-Comercial-e-Marketing]]):
- **Posicionamento:** *"Pontos ou Cashback — ou os dois — sem comissão por venda e sem totem obrigatório."*
- **Argumento matador:** custo efetivo real = `% × taxa de resgate` (ex.: 8% × 35% = **2,8% sobre faturamento** vs. 15%–30% em marketplaces de delivery).
- **Monetização recomendada em 2 fases:**
  - **Fase 1 (0–50 clientes):** incluso no **Plano Pro** atual (e Trial de 14 dias) para acelerar conversão e retenção.
  - **Fase 2 (escala pós-PDV/WhatsApp):** tiers na Stripe (`Essencial`: 1 módulo; `Pro`: Híbrido + QR/NFC + Notificações + ROI; `Scale`: PDV + WhatsApp Oficial + multi-lojas), mantendo clientes iniciais em preço legado.

---

## 10. Riscos Técnicos, Operacionais, Regulatórios e Comerciais

| Risco | Prob. | Impacto | Mitigação |
| :--- | :---: | :---: | :--- |
| **Fraude de caixa (operador lança cashback para próprio CPF)** | Média | Alto | Trava de `idempotency_key`, auditoria por `operator_id`, alerta futuro de anomalias no dashboard, limite de ajuste/estorno apenas para `admin`, PIN opcional em resgates altos. |
| **Corrosão de margem por configuração ruim ("cashback de 30% sem teto")** | Alta | Alto | Defaults conservadores (`5%`, validade `45d`, teto `30%`, `net_paid_only`), alerta visual na UI acima de `15%` e KPI de *Custo Efetivo* no dashboard. |
| **Double-spending (dois caixas resgatando mesmo saldo ao mesmo tempo)** | Baixa | Alto | Lock `FOR UPDATE` em `customers` dentro da transação ACID + `CHECK (remaining_cents >= 0)`. |
| **Erro de arredondamento financeiro (float JS)** | Média | Alto | 100% **inteiros em centavos + `bps`** com `Math.floor`. Zero `number` decimal no backend. |
| **Enquadramento regulatório BACEN** | Baixa | Crítico | Modelo estritamente *closed-loop* por tenant (sem saque Pix, sem P2P, sem saldo cross-tenant). |
| **Confusão do operador no modo híbrido** | Média | Médio | Tela unificada de caixa que oculta opções desativadas e mostra resumo final claro (*"Cobrar R\$ X no cartão"*). |
| **Desativar módulo deixando passivo com cliente** | Baixa | Médio | Desativar bloqueia apenas **novos créditos**; saldos existentes continuam visíveis e resgatáveis até expirar. |

---

## 11. Roadmap de Implementação Dividido em Etapas (`feat/sistema-cashback`)

1. **Etapa 0 — Fundação & Banco (1–2 dias):**
   - Migration `0011_add_cashback_module.sql` (`loyalty_enabled`/`cashback_enabled` em `tenants` + 5 novas tabelas + constraints + RLS + `REVOKE anon`).
   - Atualizar `schema.ts` e `brain/` se houver ajustes.
2. **Etapa 1 — Motor Financeiro & APIs Core (3–4 dias):**
   - `cashback.calculator.ts` (puro: centavos/bps, travas de margem, `net_paid_only` vs `none`).
   - `cashback.service.ts` (config, crédito, resgate FIFO `FOR UPDATE`, estorno de crédito, estorno de resgate `DebitRevert`, ajuste manual, idempotência).
   - Rotas B2B (`/cashback/*`), B2C (`/consumer/cashback/*`) e orquestrador híbrido opcional.
   - Suíte completa de testes unitários e de integração (concorrência + RLS + estornos).
3. **Etapa 2 — Expiração, Notificações & Captação (2 dias):**
   - Cron de expiração (`SKIP LOCKED`) + lembretes `CASHBACK_EXPIRING` via `notification_outbox`.
   - Gatilhos automáticos (`CASHBACK_EARNED`, `CASHBACK_REDEEMED`, `CASHBACK_REVERSED`) + templates configuráveis.
   - *(Se aprovado na Seção 13)* bônus de captação QR/NFC em centavos quando tenant for só Cashback.
4. **Etapa 3 — Interfaces B2B e B2C (3–4 dias):**
   - Switches independentes (`loyalty_enabled` / `cashback_enabled`) + formulário de regras com simulador visual em `/admin/configuracoes`.
   - Sidebar dinâmica + tela `/admin/cashback` (operação rápida de caixa < 3s + extrato + estorno admin).
   - Atualização de `/acesso`, `/fidelidade/[slug]`, `/painel`, `/painel/[slug]` para todos os 4 modos.
5. **Etapa 4 — Dashboard de ROI, QA Completo & Piloto (2 dias):**
   - Cards de ROI (*Receita de Retornos*, *Multiplicador*, *Custo Efetivo %*, *Taxa de Resgate*).
   - Auditoria Senior QA (segurança, PostgREST `anon` `401`, concorrência real, navegador nos 4 modos, Gmail) antes do merge em `Ambiente-DEV` → `main`.

---

## 12. Critérios de Validação e Testes Necessários

- **Unitários (`cashback-calculator.test.ts`):**
  - Arredondamento `Math.floor` em centavos/bps (nunca gera centavo extra nem float tipo `0.30000000004`).
  - `min_purchase_cents`, `max_cashback_per_order_cents`, `min_redemption_cents`, `min_order_for_redemption_cents`, `max_redemption_percent_bps`.
  - Regra anti-corrente (`net_paid_only` vs `none`).
  - Matriz dos 4 estados (`loyalty_enabled` × `cashback_enabled`).
- **Integração (`cashback-ledger.test.ts`):**
  - Concorrência real (`Promise.all` de 2 resgates simultâneos disputando o mesmo saldo) → apenas 1 passa, saldo nunca fica negativo.
  - Idempotência (`idempotency_key` repetida) → retorna operação existente sem duplicar lote/débito.
  - Consumo FIFO por `expires_at ASC` através de múltiplos lotes.
  - Estorno de crédito (lote intacto vs. parcialmente consumido → `unrecovered_cents` auditado).
  - Estorno de resgate (`CREDIT_REVERSAL_RESTORE` restaurando lote original e estendendo +7d se já vencido).
  - Expiração concorrente com `SKIP LOCKED`.
  - Isolamento multi-tenant + RLS PostgREST `anon` → `401`.
- **E2E no Navegador:**
  - Testar cada um dos **4 modos** (Somente Pontos, Somente Cashback, Híbrido, Nenhum ativo) garantindo zero regressão em tenants só-Pontos e fluxo de caixa < 3 segundos.

---

## 13. Decisões que Precisam da Sua Aprovação Antes de Codificar

Responda cada item (ou aprove os padrões recomendados):

1. **Padrão de `earn_on_redemption_order` (anti-corrente):**
   - *(Recomendado)* **`net_paid_only`** (gera cashback apenas sobre o valor novo pago em dinheiro/cartão) **ou** `none` (estilo CRMBonus: compra com resgate não gera novo cashback)?
2. **Defaults iniciais ao ativar Cashback em um novo restaurante:**
   - *(Recomendado)* **`5%`** (`500 bps`), carência **`0` dia** (ou `1` dia?), validade **`45` dias**, resgate mínimo **`R$ 1,00`**, teto de resgate **`30%`** da conta.
3. **Resgate simultâneo de Pontos + Cashback no mesmo pedido (modo híbrido):**
   - *(Recomendado)* Bloqueado no MVP (`allow_combined_redemption: false`) para manter o caixa simples — mantém **acúmulo** híbrido liberado (`both`). Aprova?
4. **PIN OTP de confirmação no resgate de cashback:**
   - *(Recomendado)* Opcional e **desligado por padrão** (acionado apenas se o restaurante configurar *"exigir PIN acima de R\$ X"*). Aprova?
5. **Bônus de Captação QR/NFC para restaurantes "Somente Cashback":**
   - *(A decidir)* Quando `loyalty_enabled = false` e `cashback_enabled = true`, o bônus por confirmar e-mail/WhatsApp/avaliação deve poder ser configurado em **R\$ de cashback** (ex.: `+R$ 2,00`) na Etapa 2, ou deixamos isso para uma melhoria separada pós-MVP?
6. **Monetização inicial:**
   - *(Recomendado)* **Fase 1 incluso no Plano Pro atual** (sem aumento de preço inicial) para fechar os primeiros ~50 clientes, migrando para tiers na Fase 2 pós-PDV/WhatsApp. Aprova?
7. **Estorno de compra cujo cashback já foi gasto pelo cliente:**
   - *(Recomendado)* No MVP, estornar apenas o saldo disponível restante (`remaining_cents`) e registrar `unrecovered_cents` em auditoria (sem gerar saldo negativo confuso). Aprova?
