---
title: Auditoria de Regressão PDV MVP — P0, P1, P2, Plano de Correção e Lições Aprendidas
tags:
  - pontus
  - pdv
  - auditoria
  - regressao
  - seguranca
  - licoes-aprendidas
updated: 2026-12-27
summary: Auditoria linha a linha conduzida por 5 agentes especialistas sobre o MVP do Pontus PDV (branch feat/ponto-de-venda). Todos os 19 P0s, 32 P1s e 16 grupos P2 foram corrigidos e validados em 2026-12-27 (migrations 0015 & 0016 + 125/125 testes backend + 34/34 rotas frontend).
---

# 🔍 Auditoria de Regressão PDV MVP — P0, P1, P2 & Lições Aprendidas

Relacionado: [[00-INDEX]] | [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/Riscos-Tecnicos-e-Comerciais]] | [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/Decisoes-Arquiteturais-ADRs]] | [[05-Operacao/Dividas-Tecnicas-e-Auditorias]] | [[05-Operacao/Log-de-Sessoes]]

> [!TIP] Status Atual — `🟢 19/19 P0 + 32/32 P1 + 16/16 P2 RESOLVIDOS (2026-12-27)`
> Todos os achados **P0, P1 e P2** da auditoria foram corrigidos na branch isolada `feat/ponto-de-venda` (migrations `0015` e `0016` aplicadas no Supabase Pontus, `backend`: **26/26 suítes, 125/125 testes verdes**, incl. **RLS real nas 21 tabelas PDV + `WITH CHECK` + append-only `0016`**, `frontend pnpm check`: **0 erros, 34/34 rotas**).
> Recomendação final antes do merge em `Ambiente-DEV`/`main` (intocadas em `69e8005`): realizar uma **rodada final de QA ao vivo no navegador** cobrindo os 5 papéis (`admin`, `gerente`, `operador`, `garcom`, `cozinha`), impressão via `<iframe>` e fluxo offline.

---

## 1. Resumo Executivo & Metodologia

- **Branch auditada:** `feat/ponto-de-venda` (HEAD `4db6f5e`, commits `cc2f42c`..`4db6f5e`).
- **Base isolada:** `Ambiente-DEV` e `main` intocadas em `69e8005`.
- **Metodologia:** 5 auditores especialistas independentes (somente leitura) + verificação cruzada direta linha a linha no código-fonte:
  1. **Auditor 1 — Segurança, RLS & Legado:** Auth, RBAC, PIN, Rate-Limit, RLS, Billing & regressões nos módulos legados.
  2. **Auditor 2 — Integridade Financeira & ACID:** `orders.service.ts`, `pdv-loyalty.bridge.ts`, `cashback.service.ts`, `transacoes.service.ts`, `resgates.service.ts`, locks, idempotência e estoque.
  3. **Auditor 3 — Domínios PDV Backend & SQL:** Catálogo, Caixa, Mesas, KDS, Relatórios & Supabase Realtime Broadcast.
  4. **Auditor 4 — Contratos Frontend ↔ Backend & Admin:** `pdv.api.ts`, `pdv-order-actions.ts`, `/admin/pdv/*`, `AuthGuard`, `Sidebar`, `BillingBanner` e Landing Page.
  5. **Auditor 5 — POS UX, Offline, Impressão & Testes:** `(pdv)/*`, `offline-store.ts`, `print-transport.ts`, `barcode-scanner.ts`, atalhos e cobertura de testes.

### Placar Consolidado (Deduplicado)

| Severidade | Quantidade | Significado Operacional |
| :--- | :---: | :--- |
| 🚨 **P0 (Bloqueador)** | **19** | **✅ 19/19 RESOLVIDOS (2026-12-27)** — `0` abertos. Migration `0015` aplicada. |
| ⚠️ **P1 (Alta)** | **32** | **✅ 32/32 RESOLVIDOS (2026-12-27)** — `0` abertos. Migration `0016` aplicada. |
| 🔧 **P2 (Média)** | **16 grupos** | **✅ 16/16 RESOLVIDOS (2026-12-27)** — `0` abertos. **26/26 suítes (125/125 testes)** + **34/34 rotas**. |
| ✅ **Aprovados** | **12 pilares** | Invariantes arquiteturais e controles de segurança auditados e validados como sólidos. |

---

## 2. ✅ P0 — Bloqueadores de Release (19/19 RESOLVIDOS em 2026-12-27)

> **Validação:** `0015_p0_hardening_constraints.sql` aplicada no Supabase (`VIOLATING_ROWS=0`, 4 `CHECK` constraints ativas em `transactions`), `backend/tests/integration/pdv-p0-regression.test.ts` (**8/8**), `pdv-e2e-flow.test.ts` (**10/10**), `cashback-ledger.test.ts` (**7/7** — total **25/25 suítes, 120/120 testes**), `backend npm run build` (`exit 0`) e `frontend pnpm check` (**0 erros, 34/34 rotas**).

### Bloco A — Segurança Crítica, RBAC & Privacidade (`P0-01` a `P0-06`)

#### `P0-01` — Escalação de Privilégio em `PUT /usuarios/:id/pin` (`gerente` sobrescreve PIN de `admin`)
- **Evidência:** `backend/src/modules/usuarios/usuarios.routes.ts:12,20-22` · `usuarios.controller.ts:75-81` · `usuarios.service.ts:259-285`
- **Causa Raiz:** `PUT /usuarios/:id/pin` aceita `["admin", "gerente"]`, mas `request.user!.role` nunca é repassado para `definirPin`, que não verifica hierarquia ator vs alvo.
- **Reprodução / Impacto:** Um `gerente` obtém o `tenantUserId` do `admin` (exposto em `order_events`/`cash_shifts`), chama `PUT /usuarios/<adminId>/pin` e sobrescreve o PIN do proprietário. Depois forja aprovações de cancelamento, desconto ou sangria com `supervisorId = admin.id` e bloqueia o dono.
- **Correção Exata:** Passar `callerRole` para `usuariosService.definirPin`; se `callerRole === "gerente"`, rejeitar com `403 ForbiddenError` sempre que `usuario.role === "admin"` ou (`usuario.role === "gerente"` e `usuario.id !== operatorId`).
- **Agente Dono:** Agente A (Onda 1).

#### `P0-02` — Bypass Total de Rate-Limit via Headers `X-Terminal-Id`/`X-Tenant-Id` + Zero Lockout de PIN + DoS Síncrono `scryptSync`
- **Evidência:** `backend/src/app.ts:24-52` · `backend/src/modules/auth/auth.routes.ts:433-461` · `backend/src/shared/security/pin.ts:33,49-128` · `orders.service.ts:1252,1521,2271` · `cash-register.service.ts:611,619`
- **Causa Raiz:**
  1. `keyGenerator` em `app.ts` concatena `x-terminal-id` e `x-tenant-id` crus (sem validação) — inclusive em rotas **públicas** (`/public/consumer/quick-check/:cpf`, `/public/captacao/email/request-otp`, `/auth/invitations/public/:token`).
  2. Endpoints de PIN não possuem rate limit rígido nem bloqueio por tentativas falhas (PIN de 4 dígitos = apenas 10.000 combinações); `POST /auth/verify-pin` varre `ALL_ACTIVE_TEAM_ROLES` incluindo `admin`/`gerente`.
  3. `crypto.scryptSync` roda de forma síncrona na thread principal em loop linear por funcionário (~30–60ms × N por requisição).
- **Reprodução / Impacto:** Qualquer usuário ou atacante alterna `X-Terminal-Id`/`X-Tenant-Id` com UUID aleatório a cada request, ganhando buckets infinitos (bypass total + vazamento de memória no store de rate-limit), descobrindo PINs de supervisor e travando o event loop do Fastify.
- **Correção Exata:** Remover headers não autenticados do `keyGenerator` (rotas públicas estritamente por `req.ip`; autenticadas sem multiplicador controlado pelo cliente). Adicionar rate limit de 5/min + lockout persistente (ex.: 5 falhas → 15 min + `audit_logs`) em verificação de PIN. Trocar `scryptSync` por `util.promisify(crypto.scrypt)`.
- **Agente Dono:** Agente A (Onda 1).

#### `P0-03` — Vazamento de `pinHash` (`salt:scrypt`) nas Respostas de `usuarios` + `supervisorPin` na Query String
- **Evidência:** `backend/src/modules/usuarios/usuarios.service.ts:32-55,157-175,195-209` · `frontend/src/features/usuarios/usuarios.api.ts:18` · `frontend/src/features/pdv/pos/pdv-order-actions.ts:151`
- **Causa Raiz:** `listar`, `atualizar` e `alterarStatus` espalham `...u` ou retornam `.returning()` completo incluindo `pinHash` (não calculam `hasPin`). Além disso, `removeOrderItemExact` envia `DELETE /pdv/orders/:id/items/:itemId?supervisorPin=1234` na URL.
- **Reprodução / Impacto:** Qualquer leitura de `GET /usuarios` (ou `PUT`/`PATCH`) expõe o hash `salt:scrypt` de todos os supervisores (quebra offline de PIN de 4 dígitos em segundos). O `supervisorPin` na query string fica salvo em logs de proxy/Cloudflare/Render e histórico do navegador.
- **Correção Exata:** Projetar colunas explícitas em `listar`/`atualizar`/`alterarStatus` omitindo `pinHash` e emitindo `hasPin: Boolean(u.pinHash)`; remover `pinHash` de `usuarios.api.ts`; mover `supervisorPin` de `DELETE /items/:itemId` para header `X-Supervisor-Pin` ou JSON body (ignorando/rejeitando query string).
- **Agente Dono:** Agente A (backend, Onda 1) + Agente D (frontend, Onda 2).

#### `P0-04` — Ausência de `requireRole` em TODAS as 13 Rotas de `/pdv/orders` + Bypass de `novato` via Query String
- **Evidência:** `backend/src/modules/pdv/orders/orders.routes.ts:144-294` · `orders.service.ts` (0 ocorrências de `.role`) · `backend/src/modules/usuarios/usuarios.controller.ts:6` · `backend/src/shared/security/require-subscription.ts:38-40` · `backend/src/shared/security/require-auth.ts:94-97`
- **Causa Raiz:**
  1. As 13 rotas de `/pdv/orders` aplicam apenas `requireAuth` + `requirePdvEnabled`, sem `requireRole`.
  2. `"novato"` é aceito como papel atribuível em `usuarios.controller.ts:6`, e `requireSubscription` ignora cobrança para `role === "novato"`.
  3. `require-auth.ts:94-97` usa `request.url.includes("/auth/me")` (que inclui query string!).
- **Reprodução / Impacto:** `cozinha`, `garcom` e `novato` conseguem fechar conta (`checkout`), dar desconto, cancelar pedido e remover taxa de serviço; um usuário recém-criado sem tenant burla o bloqueio de `novato` anexando `?x=/auth/me` na URL; atribuir `"novato"` a um operador real burla assinatura vencida.
- **Correção Exata:** Adicionar `requireRole` em todas as 13 rotas (`checkout`/`cancel`/`discount` → `["admin","gerente","operador"]`; `orders`/`items`/`fire`/`service-fee`/`delivery-status` → `+garcom`; `GET`/`sync/delta` → `+cozinha`). Remover `"novato"` de `teamRoleEnum`; restringir `require-subscription.ts:38` a `role === "novato" && !tenantId`; trocar `.includes(...)` por comparação exata de `pathname` (`request.url.split("?")[0]`).
- **Agente Dono:** Agente A (Onda 1).

#### `P0-05` — Bypass Total do Paywall & Trial de 14 Dias do PDV
- **Evidência:** `backend/src/modules/configuracoes/configuracoes.routes.ts:50-55` · `configuracoes.service.ts:210-266` · `backend/src/shared/security/require-entitlement.ts:8-16` · `backend/src/modules/billing/billing.routes.ts:331-395` · `backend/src/modules/billing/plan-limit.service.ts:93-151`
- **Causa Raiz:** `PUT /configuracoes/modulos` (intencionalmente sem `requireSubscription`) grava `pdvEnabled: true` sem checar entitlement ou trial; `requirePdvEnabled` lê apenas `tenants.pdv_enabled` (nunca checa `tenant_feature_trials.ends_at`); `getTenantEntitlements` tem **0 chamadores** no backend; `POST /billing/feature-trials/pdv` não checa assinatura ativa nem captura `23505` (retorna 500 em clique duplo).
- **Reprodução / Impacto:** Qualquer tenant — mesmo cancelado ou com trial expirado — envia `PUT /configuracoes/modulos` com `{ pdvEnabled: true }` e libera o PDV permanentemente.
- **Correção Exata:** Validar `entitlements.pdvCore === true` em `updateModulos` quando `pdvEnabled: true` e em `requirePdvEnabled` (checando expiração em tempo de leitura); exigir assinatura/trial base ativo em `POST /billing/feature-trials/pdv` e mapear `23505` para `409 ConflictError`.
- **Agente Dono:** Agente A (Onda 1).

#### `P0-06` — Quebra do Fechamento Cego em 2 Pontos (`balanceAfterCents` sem PIN + `expectedCashCents` no Realtime)
- **Evidência:** `backend/src/modules/pdv/cash-register/cash-register.service.ts:599-603,636-644,671,924-936` · `backend/src/modules/pdv/orders/orders.service.ts:2226-2236,2660-2670` · `backend/src/modules/pdv/realtime.broadcaster.ts:98-109`
- **Causa Raiz:**
  1. `supply_in` não exige PIN de supervisor e retorna `result.movement` completo, incluindo `balanceAfterCents = expectedCashCents + signedDelta`.
  2. `orders.service.ts` publica `{ shiftId, expectedCashCents }` em texto claro no canal Realtime `pdv:tenant:<id>:shift:<terminalId>`, assinado pelo próprio `operador`.
- **Reprodução / Impacto:** O operador lança suprimento de `1¢` (zero PIN) e descobre o saldo exato da gaveta (`balanceAfterCents - 1`), ou lê `expectedCashCents` na aba WS do DevTools a cada venda em dinheiro — anulando o Fechamento Cego.
- **Correção Exata:** Omitir `balanceAfterCents` no retorno de `recordMovement` quando `!isSupervisor(operatorRole)`; remover `expectedCashCents` dos payloads de `pdvBroadcaster.notifyShift` (emitir apenas `{ shiftId, eventType, updatedAt }`).
- **Agente Dono:** Agente C (Onda 2).

---

### Bloco B — Integridade Financeira, ACID, Concorrência & Regressão no Legado (`P0-07` a `P0-13`)

#### `P0-07` — Exploit de "Cashback Fantasma" (Dinheiro Grátis) & Acúmulo Prematuro em `partially_paid`
- **Evidência:** `backend/src/modules/pdv/orders/orders.service.ts:1875-1910,1985-2005` · `backend/src/modules/cashback/cashback.service.ts:827-868`
- **Causa Raiz:** `shouldInvokeBridge` (`!cashbackLotId && !loyaltyPointsTxId && (isFullPayment || cashbackRedeemCents > 0)`) não impede cashback em pagamentos parciais nem checa `!cashbackRedemptionId`. Quando `shouldInvokeBridge === false` (ou dá replay no mesmo `idempotencyKey`), a linha `1985` ainda insere `sale_payments(method='cashback', amountCents=cashbackRedeemCents)` com o valor cru do request, sem debitar carteira, teto ou PIN. Além disso, a parcela #1 parcial já credita pontos/cashback sobre 100% do pedido não pago.
- **Reprodução / Impacto:** Pedido de R\$ 100,00: (1) parcela parcial com R\$ 1,00 em dinheiro + R\$ 1,00 cashback real (já gera pontos/cashback de R\$ 100,00!); (2) segundo `checkout` com `{ cashbackRedeemCents: 9800, payments: [] }` pula o bridge e marca o pedido como `paid` com **R\$ 98,00 de cashback fantasma**.
- **Correção Exata:** Rejeitar `cashbackRedeemCents > 0` quando `!isFullPayment` (`400 CASHBACK_REQUIRES_FULL_PAYMENT`) ou quando `lockedOrder.cashbackRedemptionId` já existe; adicionar `!lockedOrder.cashbackRedemptionId` em `shouldInvokeBridge`; validar `loyaltyRes.cashbackRedeemedCents === cashbackRedeemCents` e gravar exclusivamente `loyaltyRes.cashbackRedeemedCents` em `sale_payments`.
- **Agente Dono:** Agente B (Onda 1).

#### `P0-08` — Mutações em Pedidos `partially_paid` Derrubam `totalCents < paidCents`
- **Evidência:** `backend/src/modules/pdv/orders/orders.service.ts:175-181,187-236,850,1075,1211,1486,1600,1840-1871`
- **Causa Raiz:** `assertOrderMutable` permite `partially_paid`, mas `recalculateOrderTotalsInTx` não impede `totals.totalCents < orderRow.paidCents`. No `checkout`, `Math.max(0, total - paid)` zera o saldo restante e marca o pedido como `paid` com `SUM(sale_payments) > total_cents` e zero estorno.
- **Reprodução / Impacto:** Pedido de R\$ 100,00 → pagamento parcial de R\$ 80,00 → `DELETE` de item de R\$ 60,00 (total cai para R\$ 40,00) → `checkout({ payments: [] })` encerra com `total = R$ 40,00` e `paid = R$ 80,00` sem devolver o excedente.
- **Correção Exata:** Em `recalculateOrderTotalsInTx`, lançar `409 ConflictError` se `paidCents > 0 && totals.totalCents < paidCents` (e bloquear mutações caso já exista `cashbackLotId`/`cashbackRedemptionId`/`loyaltyPointsTxId`); conferir `totals.totalCents >= lockedOrder.paidCents` no `checkout`.
- **Agente Dono:** Agente B (Onda 1).

#### `P0-09` — Dupla Subtração de Estornos em Dinheiro no Mesmo Turno & Corrupção Retroativa de Turnos Fechados
- **Evidência:** `backend/src/modules/pdv/cash-register/cash-register.service.ts:361-401,459-462,683-735` · `backend/src/modules/pdv/orders/orders.service.ts:2485-2507`
- **Causa Raiz:** `getShiftSummary` (L369) e `closeShift` (L691) filtram `sale_payments.status = 'captured'` (já excluindo pagamentos estornados!) e depois subtraem `refundsByMethod` de `sale_refunds` — subtraindo o estorno **duas vezes** (`R$ 40 - R$ 50 = -R$ 10` em vez de `+R$ 40`!). Quando um pedido de um turno já fechado é estornado depois, `cancelOrder` altera `sale_payments.status = 'refunded'` do turno antigo, corrompendo seu `getShiftSummary` histórico.
- **Reprodução / Impacto:** Já ocorre silenciosamente no Teste 8 de `pdv-e2e-flow.test.ts` (sem asserção em `closingTotalsByMethod`): turno com R\$ 50 vendido/cancelado + R\$ 40 vendido/mantido fecha com `netTotalsByMethod.cash = -1000` (-R\$ 10,00).
- **Correção Exata:** Buscar `inArray(salePayments.status, ["captured", "refunded"])` como ledger bruto de entradas do turno e abater `sale_refunds` processados naquele turno (`cashShiftId = shiftId AND status = 'completed'`); alinhar `cashShiftId` em estornos do mesmo turno e adicionar asserção de `closingTotalsByMethod` em `pdv-e2e-flow.test.ts`.
- **Agente Dono:** Agente B + Agente C (Ondas 1–2).

#### `P0-10` — TOCTOU Antes do Lock em `reverseCreditLotInTx` / `reverseRedemptionInTx` + Ressurreição de Lote `reversed`
- **Evidência:** `backend/src/modules/cashback/cashback.service.ts:1273-1311,1396-1488`
- **Causa Raiz:**
  1. Ambos fazem `SELECT` sem `FOR UPDATE` e validam `status === 'reversed'` **antes** de travar `customers FOR UPDATE`, sem reler a linha após o lock.
  2. `reverseRedemptionInTx:1436-1459` não verifica `if (lot.status === "reversed") continue;`.
- **Reprodução / Impacto:** Estornos concorrentes duplicam `CREDIT_REVERSAL_RESTORE` ou geram `clawbackCents` obsoleto. Cancelar Pedido 1 (que gerou lote `L0`) e depois cancelar Pedido 2 (que resgatou `L0`) ressuscita `L0` de `reversed` para `active` com saldo grátis.
- **Correção Exata:** Re-selecionar `cashbackLots`/`cashbackRedemptions` com `.for("update")` **depois** de `customers FOR UPDATE` e validar status sobre a linha fresca; no loop de `reverseRedemptionInTx`, ignorar `lot.status === "reversed"` e gravar no ledger apenas `actualRestoredCents`.
- **Agente Dono:** Agente B (Onda 1).

#### `P0-11` — Ausência de `customers FOR UPDATE` em `reverseTransactionInTx` Permite `remaining_points` Negativo (-100) e Double-Spend
- **Evidência:** `backend/src/modules/transacoes/transacoes.service.ts:194-238` · `backend/src/modules/resgates/resgates.service.ts:46-102` · `backend/drizzle/0000_gorgeous_goblin_queen.sql:105` · `0012_pdv_foundation_and_entitlements.sql:57-85`
- **Causa Raiz:** Em pedido loyalty-only, `reverseTransactionInTx` trava só `transactions` (não `customers`), enquanto `resgatarPremio` trava `customers` e lê `transactions` sem `FOR UPDATE`, subtraindo `remaining_points` sem `>= pontosAdeduzir` nem `CHECK (remaining_points >= 0)` no banco.
- **Reprodução / Impacto:** Chamadas simultâneas `POST /resgates` (100 pts) + `POST /pdv/orders/:id/cancel` → `cancelOrder` zera `T1` e `resgates` subtrai `100` deixando `remaining_points = -100` e liberando o prêmio.
- **Correção Exata:** Em `reverseTransactionInTx`, travar `SELECT id FROM customers WHERE id = ... FOR UPDATE` **antes** de `transactions FOR UPDATE`. Em `resgatarPremio`, adicionar `.for("update")`, `status = 'active'` e `gte(transactions.remainingPoints, pontosAdeduzir)` com `.returning()`. Adicionar `CHECK (remaining_points >= 0)` e `CHECK (status <> 'reversed' OR remaining_points = 0)` na migration `0015`.
- **Agente Dono:** Agente B (Onda 1).

#### `P0-12` — Deadlock AB-BA entre `orders`/`tables` e `kdsService` (`order_items`/`kds_ticket_items` ↔ `kds_tickets`)
- **Evidência:** `orders.service.ts:1263-1316,2441-2459` · `tables.service.ts:847-867` · `kds.service.ts:341-400,423-469`
- **Causa Raiz:** `removeItem`, `cancelOrder` e `mergeTables` atualizam `order_items`/`kds_ticket_items` **antes** de `kds_tickets`, enquanto `kdsService.updateTicketStatus` e `recallLastBumpedTicket` travam `kds_tickets FOR UPDATE` **antes** de `kds_ticket_items`/`order_items`.
- **Reprodução / Impacto:** Cozinha marca ticket "Em preparo"/"Pronto" no exato instante em que garçom cancela item/pedido ou mescla mesas → PostgreSQL aborta com `40P01 deadlock detected`.
- **Correção Exata:** Estender a ordem canônica para `cash_shifts → dining_tables → orders → kds_tickets (ORDER BY id ASC) → kds_ticket_items → order_items → catalog_products → customers`, travando `kds_tickets ORDER BY id ASC FOR UPDATE` antes de atualizar itens em `removeItem`, `cancelOrder` e `mergeTables`.
- **Agente Dono:** Agente B (Onda 1).

#### `P0-13` — REGRESSÃO CRÍTICA NO LEGADO: 7 Módulos Ignoram `transactions.status = 'reversed'`
- **Evidência:**
  - **Corrupção imediata hoje:**
    - `backend/src/modules/dashboard/dashboard.service.ts:57-69,136-145,162-167` (`emitidosAtual`, `emitidosAnterior`, `topClientes`, `chartEarned`)
    - `backend/src/modules/clientes/clientes.service.ts:321-359` (`extrato` lista compra estornada como crédito ativo mesmo com saldo `0`)
    - `backend/src/modules/consumer/consumer.routes.ts:293-302,448-500` (`total_transactions`, `last_transaction_date`, extrato B2C)
    - `backend/src/modules/captacao/captacao.service.ts:405-420` (`hasPurchaseTransaction` libera bônus após compra cancelada)
    - `backend/src/modules/notificacoes/notificacoes.service.ts:218-221,291-295` (`is_active_30d`)
  - **Defesa em profundidade ausente em `remaining_points`:** `clientes.service.ts:289-317` · `dashboard.service.ts:103-119` · `consumer.routes.ts:49-68,280-289` · `public.routes.ts:113-132,363-373` · `cron.controller.ts:35-49` · `notificacoes.service.ts:214-221,287-295,987-995,1210-1226`
- **Causa Raiz:** A migration `0012` introduziu `transactions.status = 'reversed'`, mas apenas `resgates.service.ts:59` e `cashback.service.ts:582` foram atualizados para filtrar `status = 'active'`.
- **Reprodução / Impacto:** Cliente compra R\$ 100 no PDV (+100 pts), pedido é cancelado/estornado (`status = 'reversed', remaining_points = 0`), mas `/dashboard` continua somando `+100 pts` no KPI, gráfico e Top Clientes; extratos B2B/B2C exibem `+100 pts` sem estorno; e cliente burla `requirePurchaseBeforeBonus = true` na captação QR/NFC.
- **Correção Exata:** Adicionar `status = 'active'` em todas as queries dos 7 módulos; exibir indicador/linha de estorno nos extratos B2B e B2C; adicionar `CHECK (status <> 'reversed' OR remaining_points = 0)` na migration `0015`.
- **Agente Dono:** Agente B (Onda 1).

---

### Bloco C — Fluxos Core Quebrados no PDV, Impressão, Offline, Mesas & Lockout de Papéis (`P0-14` a `P0-18`)

#### `P0-14` — Quebra Total de 4 Contratos Core no Frontend (`openTable`, `fireOrder`, `requestTablePreBill`, `closeCashShift`/`getCashShiftSummary`)
- **Evidência:**
  1. `openTable`: `pdv.api.ts:420-431` + `tables-view.tsx:148-161` vs `tables.service.ts:502` — retorna `{ table, order }`, mas UI lê `ord.id` (`undefined`) e navega para `/pdv?orderId=undefined` (400 UUID!).
  2. `fireOrder`: `pdv.api.ts:632-639` + `tables-view.tsx:198-199` + `counter-pos-view.tsx:430-431` vs `orders.service.ts:1456-1460` — retorna `{ firedCount, tickets, order }`, mas UI sobrescreve `activeOrder`/`detailOrder` apagando todos os itens e zerando totais!
  3. `requestTablePreBill`: `pdv.api.ts:433-440` + `tables-view.tsx:212-217` + `print-transport.ts:288-313` vs `tables.service.ts:621-629` — retorna `{ table, order, items, printCount, ... }`, mas UI corrompe `detailOrder` e imprime `Pedido #undefined` / `R$ 0,00` / `NaN%`.
  4. `closeCashShift`/`getCashShiftSummary`: `pdv.types.ts:213-222` + `pdv.api.ts:275-281,313-328` + `cash-register-modal.tsx:478-496` + `print-transport.ts:374-378` vs `cash-register.service.ts:470-493,831-841` — `ordersCount`, `canceledOrdersCount`, `totalSalesCents`, `totalDiscountsCents`, `totalCashbackRedeemedCents` não existem no JSON do backend (modal e cupom imprimem `undefined` e `R$ 0,00`!).
- **Correção Exata:** Tipar explicitamente os wrappers em `pdv.api.ts`/`pdv.types.ts`, desembrulhar `.order` em `tables-view.tsx`/`counter-pos-view.tsx`, montar `{ ...res.order, items: res.items }` na pré-conta, e enriquecer `closeShift` + `getShiftSummary` no backend com os agregados exatos alinhados 1:1 com a UI e o recibo 80mm.
- **Agente Dono:** Agente C (backend caixa, Onda 2) + Agente D (contratos/UI, Onda 2).

#### `P0-15` — Colisão Diária de `#orderNumber` entre Balcão e Mesas
- **Evidência:** `backend/src/modules/pdv/tables/tables.service.ts:47-57` (`seq_key = 'order_number'`) vs `backend/src/modules/pdv/orders/orders.service.ts:151-160,712-720` (`seq_key = 'order_daily:YYYY-MM-DD'`).
- **Causa Raiz:** `tables.service.ts` reimplementou a função de sequência usando uma chave estática divergente em vez da chave diária BRT (`America/Sao_Paulo`).
- **Reprodução / Impacto:** Balcão emite `#1` e Mesa 1 também emite `#1` no mesmo dia — colidindo no KDS, na busca e nos cupons térmicos.
- **Correção Exata:** Extrair `nextDailyOrderNumberInTx(tx, tenantId)` em `backend/src/modules/pdv/pdv.sequences.ts` e chamá-la em ambos os serviços.
- **Agente Dono:** Agente B (Onda 1).

#### `P0-16` — Impressão Térmica no Navegador 100% Quebrada (`window.open(..., "noopener,noreferrer")` Sempre Retorna `null`)
- **Evidência:** `frontend/src/features/pdv/lib/print-transport.ts:127-143,165,185-191`
- **Causa Raiz:** Pela especificação WHATWG HTML, passar `noopener` ou `noreferrer` em `window.open()` obriga o navegador a retornar `null` sempre (mesmo com pop-ups liberados!). Além disso, `await probePontusBridge()` (700ms) quebra o user-gesture em Safari/Firefox e é executado duas vezes seguidas.
- **Reprodução / Impacto:** Qualquer venda/pré-conta/reimpressão sem Pontus Print Bridge local abre uma janela `about:blank` vazia e falha com `"Bloqueador de pop-up impediu a impressão"`.
- **Correção Exata:** Substituir `window.open` por impressão via `<iframe>` oculto (`srcdoc`/`contentDocument`, aguardar `onload`, `contentWindow.print()`, limpar em `afterprint`/timeout) e fazer probe do bridge apenas uma vez (com cache curto).
- **Agente Dono:** Agente E (Onda 3).

#### `P0-17` — Lockout Pós-Login Total para `garcom`, `cozinha` e `gerente`
- **Evidência:** `frontend/src/features/auth/components/login-form.tsx:86-90` · `alterar-senha-form.tsx:67-71` · `frontend/src/app/(public)/convites/aceitar/page.tsx:75,124,147,213` · `frontend/src/app/(admin)/admin/layout.tsx:22` · `admin/dashboard/page.tsx:65` · `admin/{notificacoes,equipe,auditoria}/page.tsx` · `auth-guard.tsx:35-49` · `sidebar.tsx:45,63,77,78` · `pdv-top-bar.tsx:85,133-143` · `backend/src/modules/dashboard/dashboard.routes.ts:12` · `notificacoes.routes.ts:14` · `auditoria.routes.ts:9` · `usuarios.routes.ts:14`
- **Causa Raiz:** Todos os fluxos de login/senha/convite redirecionam para `/admin/dashboard` (bloqueado para `garcom`, `cozinha` e `gerente`!). `AuthGuard` renderiza beco sem saída (sem botão de retorno nem Logout); `PdvTopBar` oculta link Admin sem oferecer Logout e mantém abas não autorizadas; `Sidebar` exibe 4 links que retornam 403 para `gerente`.
- **Correção Exata:** Criar helper único `getDefaultHomeRoute(role, pdvEnabled)` (`cozinha → /kds`, `garcom → /pdv/mesas`, `novato → /admin/fidelidade`, demais → `/admin/dashboard`); incluir `"gerente"` no Dashboard (FE+BE) e sincronizar RBAC/Sidebar de Equipe/Auditoria/Notificações; adicionar botões de Retornar e Sair em `AuthGuard`; adicionar botão de Sair e filtrar abas/Caixa por papel em `PdvTopBar`; mapear os 6 papéis no aceite de convite.
- **Agente Dono:** Agente D (Onda 2).

#### `P0-18` — Motor Offline-First com Loop Infinito 0ms, DLQ Invisível (401/409), Turno Fechado sem Fallback & `AuthProvider` Derrubando Sessão Offline
- **Evidência:** `frontend/src/features/pdv/pos/pdv-context.tsx:136,143,351-355` · `frontend/src/features/pdv/lib/offline-store.ts:312,331,373-375,426-436` · `frontend/src/lib/auth/auth-context.tsx:154-189`
- **Causa Raiz:**
  1. `useEffect([isOnline, pendingOpsCount, isSyncing, syncNow])` re-dispara em loop infinito de 0ms a cada erro 5xx/rede/sem-turno.
  2. `payload.cashShiftId ?? options.activeShiftId` nunca faz fallback se o turno original foi fechado (`409`), deixando pedido órfão no banco com estoque baixado.
  3. `401` após >1h offline move a venda paga para `"failed"`, que é filtrada fora de `pendingOpsCount` (`= 0`) sem nenhuma UI de recuperação (perda silenciosa de receita!).
  4. `AuthProvider` executa `signOut()` + redirect `/login` quando `/auth/me` falha offline.
- **Correção Exata:** Remover `isSyncing` do efeito de trigger e aplicar exponential backoff (`2s→4s→8s→30s→60s`) com `nextRetryAt`; tratar `401` pausando o drain + refresh silencioso; em `409 CASH_SHIFT_NOT_OPEN`, reatribuir para `activeShiftId` aberto (com tag `[OFFLINE_SHIFT_REASSIGNED]`); expor `failedOpsCount` + Drawer de DLQ no `PdvTopBar` (inspecionar erro, reatribuir turno, retentar, descartar com log); blindar `AuthProvider` para nunca deslogar em erro de rede offline nas rotas `/pdv`/`/kds`.
- **Agente Dono:** Agente E (Onda 3).

---

### Bloco D — CI/CD & Migrações (`P0-19`)

#### `P0-19` — Falha Determinística no GitHub Actions CI (`drizzle-kit push --force` Pula `0012`–`0014`)
- **Evidência:** `.github/workflows/ci.yml:42-53` · `backend/tests/integration/pdv-rls-isolation.test.ts:172-239,282-345` · `backend/src/infra/database/schema.ts` · `backend/drizzle/meta/_journal.json`
- **Causa Raiz:** `drizzle-kit push --force` aplica apenas `schema.ts` e ignora as migrations SQL manuais `0012`–`0014` (`ENABLE ROW LEVEL SECURITY`, policies, `REVOKE anon` e ~37 `CHECK` constraints). Em `postgres:16` limpo no CI, `pdv-rls-isolation.test.ts` cria `pontus_rls_test_role` (`canTestRealRls = true`) e falha 100% ao ler linhas de ambos os tenants sem RLS ativo.
- **Correção Exata:** Atualizar `.github/workflows/ci.yml` para criar a role `authenticated` (se ausente) e aplicar os SQLs idempotentes (`0011`–`0015`) após o push (ou usar um runner de migrations unificado); espelhar `CHECK` constraints no `schema.ts` e sincronizar `drizzle/meta/_journal.json`.
- **Agente Dono:** Agente A (Onda 1).

---

## 3. ✅ P1 — Alta Severidade (32/32 RESOLVIDOS em 2026-12-27)

### Segurança, Billing & RLS (`P1-01` a `P1-08`)

| ID | Achado | Evidência (`file:line`) | Correção Exata |
| :--- | :--- | :--- | :--- |
| `P1-01` | Cross-tenant FK IDORs em `terminalId`, `cashShiftId` e `linkedProductId` (FKs UUID simples não isolam tenant). | `orders.service.ts:744-745` · `tables.service.ts:469` · `catalog.service.ts:910,1005,1025` | Validar `id = ? AND tenant_id = ?` (e `deleted_at IS NULL`) dentro da transação antes de gravar qualquer FK vinda do cliente. |
| `P1-02` | `requireSubscriptionOrClosingOnly` aprova qualquer `POST` incondicionalmente + 8 rotas mutantes de `/pdv/orders` sem `requireSubscription`. | `require-subscription.ts:73-85` · `orders.routes.ts:178-285` | Anexar `requireSubscription` em `items`, `fire`, `discount`, `service-fee`, `delivery-status`; em `ClosingOnly`, rejeitar `allowPartial: true` e só liberar encerramento de pedido/turno já aberto. |
| `P1-03` | Race condition de `pastDueSince` na Stripe (mesmo segundo `event.created` entre `subscription.updated` e `invoice.payment_failed` → 0 dias de carência); `subscription.deleted` não limpa `pastDueSince`; `plan-limit.service.ts` diverge em `incomplete_expired`/`paused`; `BillingBanner` ignora `unpaid`/`incomplete_expired` + clock skew. | `billing.routes.ts:506-519,554-566,587-618,641-684` · `stripe.service.ts:293-306,607-615,734-745` · `plan-limit.service.ts:67-87` · `billing-banner.tsx:46` | Popular/limpar `pastDueSince` idempotentemente em todos os handlers de status; permitir `invoice.payment_failed` preencher `pastDueSince` com `event.created === lastEventAt`; alinhar `plan-limit.service.ts` e `BillingBanner` (incl. clamp `Math.max(0, elapsedMs)`). |
| `P1-04` | `withTenantTransaction` (`pontus_app`) com 0 chamadas em runtime; `UPDATE`/`DELETE` liberados em tabelas append-only (`cash_movements`, `inventory_movements`, `order_events`, `cashback_ledger`, `sale_payments`, `sale_refunds`); policies `TO authenticated` sem `pontus_app`. | `rls.ts:14-39` · `0011:166-172` · `0012:175-193` · `0013:526-561` · `0014:51-57` | Migration `0015`: `REVOKE UPDATE, DELETE` nas tabelas append-only (`DELETE` em payments/refunds); expandir policies para `TO authenticated, pontus_app`; planejar adoção gradual de `withTenantTransaction`. |
| `P1-05` | Colisão de PIN compartilhado & ordem de scan não-determinística (MVC/heap) atribuem ações ao supervisor errado + timing leak. | `pin.ts:49-128` · `auth.routes.ts:391-430` · `usuarios.service.ts:259-285` | Preferir seleção explícita `staffUserId` + PIN; se manter lookup por PIN, garantir unicidade por tenant na escrita e `ORDER BY` determinístico. |
| `P1-06` | `GET /configuracoes/restaurante` expõe `stripeBillingCachedDetails` (cartão/faturas) para `cozinha`/`garcom` + `GET /cashback/wallet/:cpf` sem `requireRole`. | `configuracoes.service.ts:33-51` · `configuracoes.routes.ts:36` · `cashback.routes.ts:19` | Projetar apenas campos públicos do restaurante (excluir `stripe*`); aplicar `requireRole(["admin","gerente","operador"])` em `GET /cashback/wallet/:cpf`. |
| `P1-07` | 6 módulos legados B2B bloqueiam o novo papel `gerente` (`clientes`, `transacoes`, `resgates`, `recompensas`, `dashboard`, `cashback` — incl. `POST /cashback/pin/request`). | `clientes.routes.ts:11` · `transacoes.routes.ts:11` · `resgates.routes.ts:11` · `recompensas.routes.ts:11` · `dashboard.routes.ts:12` · `cashback.routes.ts:24,29,36,41` | Centralizar `CASHIER_ROLES = ["admin","gerente","operador"]` em `roles.ts` e aplicar nas 6 rotas. |
| `P1-08` | Troca rápida de operador (`Alt+L` / PIN) é puramente cosmética no React state — backend continua executando com JWT/permissões/auditoria do usuário original. | `operator-pin-modal.tsx:133-136` · `pdv-context.tsx:98,359-368` · `api/client.ts:39-46` | Emitir token assinado de operador (`X-Operator-Token` vinculado a `tenantId` + `terminalId`) em `POST /auth/verify-pin` e resolvê-lo em `requireAuth`. |

### Integridade ACID, Concorrência & Antifraude (`P1-09` a `P1-15`)

| ID | Achado | Evidência (`file:line`) | Correção Exata |
| :--- | :--- | :--- | :--- |
| `P1-09` | Corridas de Idempotência: `checkout` concorrente devolve `409` em vez de replay; chave expirada (>24h) causa rollback + replay obsoleto; `createOrder` retorna `409` e `addItem` estoura PG `23505` (HTTP 500!); `cashback.service.ts:828` não checa `transactions` no replay híbrido `points`. | `orders.service.ts:657-671,819-837,1703-1730,1808-1812,2153-2209` · `cashback.service.ts:827-868` · `transacoes.service.ts:163-180` | Re-checar e purgar chave expirada dentro da `tx` antes dos guards de status; tratar `23505` com replay em `createOrder`/`addItem` (checando `orderId`); consultar `transactions` por `pointsIdempotencyKey` no bridge. |
| `P1-10` | `orderMeta.tableId` lido sem lock antes da `tx` em `checkout`/`cancelOrder` deixa mesa transferida travada permanentemente como `occupied`. | `orders.service.ts:1733-1796,2081-2093,2278-2346,2557-2569` | Após travar `lockedOrder`, se `lockedOrder.tableId !== (lockedTable?.id ?? null)`, abortar e retentar a `tx` (até 2x) usando o `tableId` real. |
| `P1-11` | Contador de tentativas falhas do PIN OTP de cashback sofre rollback dentro de `processOrderInTx` (brute-force ilimitado via checkout PDV). | `cashback.service.ts:756-761,1129-1132` | Persistir `attempts + 1` fora da `tx` (conexão `db` standalone) ou propagar `{ pinInvalid: true }` antes de lançar `INVALID_PIN`. |
| `P1-12` | Regras de modificadores (`minSelect`, `maxSelect`, `allowRepeat`, grupo ativo/não-deletado) ignoradas em `addItem` + `productGroups.length === 0` vira `allowedGroupIds = null` (wildcard aberto). | `orders.service.ts:891-955` | Sempre buscar `catalogProductModifierGroups` joined com `catalogModifierGroups` (`isActive = true AND deletedAt IS NULL`); rejeitar opções se `productGroups.length === 0`; validar `minSelect`, `maxSelect` e `allowRepeat`. |
| `P1-13` | Bypass antifraude do PIN de desconto: inflar carrinho com itens `pending` → aplicar 5% sem PIN → remover itens `pending` → pedido 100% grátis sem PIN. | `orders.service.ts:211-233,1232-1364,1504-1541` | Revalidar `appliedBps` sempre que `removeItem`/`updateItem` reduzir `subtotalCents` com `discountCents > 0`; limitar/limpar desconto ou exigir `supervisorPin` + `PDV_DISCOUNT_OVERRIDE`. |
| `P1-14` | Corrupção de estoque em `removeItem`: usa `wasProduced` cru do input (vazando estoque em `pending`) e sobrescreve `wasProduced = true` já gravado pelo KDS. | `orders.service.ts:1235,1267,1327` · `kds.service.ts:388-390` | Calcular `effectiveWasProduced = isPostKitchen ? (Boolean(input.wasProduced) || item.wasProduced) : false` uma vez e reutilizar em tudo; incluir `nextStatus === "bumped"` em `kds.service.ts:388`. |
| `P1-15` | `logAuditEvent({ ..., tx })` engole exceções SQL dentro de transação PostgreSQL sem `SAVEPOINT`, deixando `tx` abortada (`25P02`). | `backend/src/shared/audit.service.ts:61-78` | Quando `params.tx` for informado, isolar com savepoint (`tx.transaction`) ou relançar o erro para manter atomicidade financeira. |

### Domínios PDV Backend, Relatórios & Realtime (`P1-16` a `P1-24`)

| ID | Achado | Evidência (`file:line`) | Correção Exata |
| :--- | :--- | :--- | :--- |
| `P1-16` | Soft-delete de `categories`, `dining_areas` e `kds_stations` deixa FKs lógicas órfãs (404 em edições) + `deleteModifierGroup` deixa opções com `isActive = true`. | `catalog.service.ts:374-405,1081-1124` · `tables.service.ts:128-155` · `kds.service.ts:181-208` | Cascatear `NULL` / `isActive = false` dentro da `tx` no soft-delete; bloquear `deleteStation` com `409` se houver tickets ativos (`queued/in_progress/ready`). |
| `P1-17` | `lookupByCode` retorna produtos inativos (`isActive = false`) + erro 1000× em balança `unit = "G"`. | `catalog.service.ts:186-252` · `pdv.calculator.ts:205-210` | Filtrar `isActive = true` em `lookupByCode` (e grupos ativos); normalizar `scaleInfo.quantityMillis` pela unidade do produto (`KG` vs `G`). |
| `P1-18` | Race condition em `seedDemo` (HTTP 500 `23505` / categorias duplicadas) + não invalida `STATIONS_KEY` no admin + copy promete produtos/complementos não criados. | `catalog.service.ts:1126-1223` · `cardapio-admin-view.tsx:139-145,424` | Travar `SELECT id FROM tenants ... FOR UPDATE` em `seedDemo`; invalidar `STATIONS_KEY` + emitir `notifyCatalog`; alinhar copy ou semear produtos/complementos. |
| `P1-19` | Falta de ownership guard (`shift.openedBy === operatorId`) em `recordMovement` & `closeShift` + `POST /cash-shifts/:id/movements` ignora `Idempotency-Key` (duplica sangria offline) + PIN de supervisor em texto claro no IndexedDB. | `cash-register.service.ts:589-682` · `cash-register.routes.ts:140-179` · `cash-register-modal.tsx:331-345` · `offline-store.ts:49-55,399-415` | Validar `openedBy` para não-supervisores; ligar `Idempotency-Key` → `recordMovement` → `appendCashMovementInTx`; proibir sangria com PIN offline (nunca persistir PIN em IndexedDB). |
| `P1-20` | TOCTOU race em `deleteTable` & `updateTable` (sem `FOR UPDATE` permite deletar/resetar mesa recém-aberta). | `tables.service.ts:303-357,382-411` | Envolver ambas em `db.transaction` + `.for("update")` revalidando `currentOrderId`/`status` dentro do lock. |
| `P1-21` | `mergeTables` & `transferTable`: mesclagem grava `status = 'canceled'` poluindo relatórios antifraude, não chama `notifyKds`, deixa tickets `bumped` órfãos e descarta taxa/desconto/cliente. | `tables.service.ts:709-770,853-985` · `reports.service.ts:118-126,426-435` | Excluir mesclagens dos indicadores de cancelamento; emitir `notifyKds` pós-commit; padronizar `tableLabelSnapshot`; reconciliar tickets `bumped`, taxa, desconto e `bill_requested`. |
| `P1-22` | KDS: itens `kdsStationId = null` ficam presos como `sent` sem ticket; falta de state machine (`bumped` direto pula `wasProduced = true`); Recall ressuscita pedidos cancelados; `KdsView` mostra itens cancelados como ativos e `CounterPosView` não tem modal de PIN para cancelar item pós-KDS. | `kds.service.ts:246-331,351-472,490-502` · `orders.service.ts:278-298` · `kds-view.tsx:243-274` · `counter-pos-view.tsx:406-424,1019-1051` | Estação fallback ou `served` sem ticket; state machine estrita + `wasProduced = true` em `bumped`; filtrar pedidos cancelados/estornados no Recall; riscar `CANCELADO` no `KdsView`; criar mini-modal com motivo + `wasProduced` + PIN no `CounterPosView`. |
| `P1-23` | Relatórios: `/exceptions` omite quebras de caixa & sangrias, `byOperator` soma edições repetidas de desconto e remoções pré-cozinha; frontend envia datas UTC (`Z`) deslocando vendas das 21h–23h59 BRT e ignora `isError`. | `reports.service.ts:409-613` · `relatorios-pdv-view.tsx:75-107,525` | Incluir `cashVariances`/`cashOutflows` em `/exceptions`; apurar descontos por operador de `orders WHERE status='paid'` e filtrar `isPostKitchen = true`; enviar `{ from, to }` `YYYY-MM-DD` sem `Z` e exibir erro quando `isError`. |
| `P1-24` | `realtime.broadcaster.ts` envia `Authorization: Bearer sb_secret_...` (401 Invalid JWT em chaves opacas Supabase), canais públicos sem `private: true`, 4 serviços dão `await` (+2s latência) + faltam `notifyCatalog` em categorias/modificadores/estoque/seed; `audit_logs.operator_id` grava `tenantUserId` em vez de `authUserId` em 4 módulos. | `realtime.broadcaster.ts:44-60` · `use-pdv-realtime.ts:72-87` · `{catalog,cash-register,tables,kds}.{service,routes}.ts` · `auditoria.service.ts:75-76` | Remover `Bearer` para chaves opacas (manter `apikey`); habilitar `private: true` + RLS em `realtime.messages`; mudar para `void pdvBroadcaster.notify*`; completar `notifyCatalog`; padronizar `authUserId` em `logAuditEvent` (ou ajustar join em `auditoria.service.ts`). |

### Frontend Contratos, POS UX, Compliance & Landing (`P1-25` a `P1-32`)

| ID | Achado | Evidência (`file:line`) | Correção Exata |
| :--- | :--- | :--- | :--- |
| `P1-25` | Tempestade de refresh 401 concorrente em `api/client.ts` (sem mutex `activeRefreshPromise` → risco de revogação de refresh token rotation) + falta de `<AuthGuard allowedRoles={["admin","gerente"]}>` nas 3 páginas `/admin/pdv/*`. | `frontend/src/lib/api/client.ts:85-106` · `admin/pdv/{cardapio,mesas,relatorios}/page.tsx` | Implementar single-flight `activeRefreshPromise` em `client.ts`; envolver as 3 páginas admin PDV com `<AuthGuard allowedRoles={["admin","gerente"]}>`. |
| `P1-26` | 14 drifts residuais em `pdv.api.ts` / `pdv.types.ts` / `pdv-order-actions.ts` (`checkoutOrder`, `updateOrderServiceFee`, `cancelOrder`, `deleteOrderItem`, `listOrders`, `listCashShifts`, `adjustProductStock`, `lookupCatalogCode`, `getCatalog`/`kdsStations`, `transferTable`/`mergeTable`, `updateKdsTicketStatus`/`recallKdsTicket`, `getSyncDelta`, e `null` em `cardBrand/nsu/authCode/acquirer/providerRef` em `checkoutOrderExact`). | `pdv.api.ts` · `pdv.types.ts` · `pdv-order-actions.ts:25-30,160-170` | Consolidar `pdv-order-actions.ts` de volta no único `pdv.api.ts` + `pdv.types.ts` 100% fiel aos schemas Zod e retornos de serviço do backend. |
| `P1-27` | Desconto `[F9]` em `CounterPosView` não valida `maxDiscountBps` nem coleta PIN/motivo — falha `403` no checkout após já ter criado pedido órfão com estoque baixado. | `counter-pos-view.tsx:500-520,1324-1361` · `checkout-modal.tsx:648-657` | Comparar bps com `activeOperator.maxDiscountBps`; exigir motivo + PIN quando exceder (bloquear offline se exceder cap). |
| `P1-28` | `CashClosedGate` bloqueia `garcom` de lançar itens em mesas (`/pdv?orderId=...`) e quebra reload offline (`activeTerminal`/`activeShift` não são reidratados do IndexedDB). | `counter-pos-view.tsx:612-614` · `pdv-context.tsx:207-261` | Liberar `/pdv?orderId=...` sem turno aberto (travar apenas `CheckoutModal`); persistir/reidratar `activeTerminal`, `activeShift` e `userProfile` offline. |
| `P1-29` | `CheckoutModal`: `maxRedeemCents` calcula sobre total com taxa de serviço 10% (violando ADR-08 → 400), ignora `minRedemptionCents`, e ativar cashback após pagamentos parciais gera overpayment silencioso (`400 OVERPAYMENT_NOT_ALLOWED`). | `checkout-modal.tsx:174-222,336-338,410-431` | Calcular `eligibleLoyaltyCents` idêntico ao backend; checar `minRedemptionCents`; rastrear `overpaidCents = Math.max(0, paidByEntriesCents - netDueCents)` e bloquear/reajustar pagamentos. |
| `P1-30` | Consentimento LGPD no `CheckoutModal` inicia `true` e envia `lgpdConsent: true` silenciosamente offline ou antes do lookup resolver. | `checkout-modal.tsx:137,269,404-407,465,666` | Iniciar `false` (ação afirmativa LGPD Art. 8º); exibir checkbox offline ou `not_found`; permitir venda anônima se desmarcado. |
| `P1-31` | Balança EAN-13 `2` hardcoded `mode: "price"` no frontend vs `mode: "weight"` no backend (~9× subfaturamento); scan pula `CustomizationModal` obrigatório; Modo 86 burlado pelo `+` e backend `updateItem`; colisão de atalhos atrás de `CashRegisterModal`/`OperatorPinModal`. | `counter-pos-view.tsx:346-424,523-580` · `orders.service.ts:1057-1184` | Compartilhar modo de balança configurável; abrir `CustomizationModal` quando houver modificadores; checar `isAvailable` no `+` e em `updateItem` (`qtyDiff > 0`); incluir `cashModalOpen || pinModalOpen` em `modalOpen`. |
| `P1-32` | Landing Page anuncia **"Emissão fiscal NFC-e inclusa"** e add-ons não implementados na Stripe (risco CDC Art. 30/35). | `frontend/src/app/(public)/page.tsx:55-92,238-240` · `billing.routes.ts:109-113` | Marcar NFC-e explicitamente como `"Em breve"` / alinhar copy com o que está ativo até a Etapa 2 fiscal + multi-item Stripe. |

---

## 4. ✅ P2 — Média Severidade, Polimento & Lacunas de Testes (16/16 RESOLVIDOS em 2026-12-27)

- **`P2-01`** · PINs fracos (`0000`, `1234`) aceitos e `PUT /auth/pin` sem reautenticação (`pin.ts:8-19`, `auth.routes.ts:391-430`).
- **`P2-02`** · `/health/ready` isento de rate limit e vaza `err.message` em 503 (`app.ts:56-60,122-148`).
- **`P2-03`** · `syncSubscriptionItems` engole erro em `tx` sem savepoint e não limpa itens/entitlements em cancelamento/downgrade (`billing.routes.ts:21-73,531-572`).
- **`P2-04`** · Limite de operadores com falso-positivo em mudança lateral (`operador → gerente`), auto-rebaixamento do último `admin` e `use-usuarios.ts` sem invalidar `["auth-profile"]` (`usuarios.service.ts:146-149,301-304`, `usuarios-view.tsx:113-119`).
- **`P2-05`** · `requireSubscription` falha aberto em `trialing` sem `periodEnd` (`require-subscription.ts:51-55`) + reforço de `tenantId` em 18 `UPDATE`s pós-lock de `orders.service.ts`.
- **`P2-06`** · `cancelOrder` permite `expectedCashCents` negativo e grava sinal negativo em `cash_movements` vs `appendCashMovementInTx` (`orders.service.ts:2509-2536`).
- **`P2-07`** · `pdvLoyaltyBridge` fabrica `grossOrderCents = cashbackRedeemCents` quando `eligibleLoyaltyCents === 0` (`pdv-loyalty.bridge.ts:297-308`); float IEEE-754 em `lancarPontosInTx` (`transacoes.service.ts:63-66`); `unrecoveredPoints` ausente em `reverseTransactionInTx`; `buscarPorCpf` sem `deletedAt IS NULL`.
- **`P2-08`** · `customerDocumentSnapshot` `max(18)` vs `varchar(14)`; mesa `blocked` aceita em `createOrder:692`; status `closing` sem saída em `cash-register.service.ts:246`; `stockQuantityMillis` negativo / falta `.max(2_147_483_647)` int4; `catalogVersion` não muda em updates abaixo do max.
- **`P2-09`** · Edge-cases de relatórios (`getAbcProducts` classifica R\$ 0 como Classe A; `getLoyaltyComparison` retorna `+100%` com 0 anônimos; `getExceptions` soma `failed` refunds); `kds.routes.ts` ignora `?status` inválido; `realtime.broadcaster.ts` não drena `response.body`.
- **`P2-10`** · Deep-links de `PdvDisabledCard` e `PdvShellGate` sem `?tab=cashback` + renomear aba para `"Módulos, PDV & Cashback"`.
- **`P2-11`** · Endpoints mortos `/configuracoes/usuario` em `configuracoes.api.ts:64-75`; `UsuarioModal` permite `name: ""`; `UsuarioPerfil` omite `phone`; `AdminHeader` mostra `"Configurações"` a não-admins; `BillingBanner` branch morto `trialDays === 0`; Landing oculta `"Entrar"` no mobile; `MesasAdminView` slug vazio em pontuação pura; `/admin/*` 401 sem silent refresh.
- **`P2-12`** · Guard `cartHasItems` burlado por `<Link>`/`F6` e sem cleanup no unmount; botão `"Remover"` desconto não chama backend em `activeOrder`; `"Ir para Pagamento Parcial"` sem `allowPartial` no `CheckoutModal`.
- **`P2-13`** · `CustomizationModal` sem deps no `useEffect`; edição de item pesável `350g` arredonda para `1kg`; `Enter` na busca textual dispara erro de código de barras.
- **`P2-14`** · `KdsView` ignora `targetPrepSeconds`/`alertPrepSeconds` da estação e clock skew; `TablesView` rotula mesas `reserved`/`blocked` como `"Livre"`.
- **`P2-15`** · `HistoryView` sem debounce, não chama `refreshShift()` após estorno em dinheiro, ignora `manual_required`/`cashbackUnrecoveredCents` e hardcoda `"Sim (lote vinculado)"`; `CashRegisterModal` dispara 403 para `operador` ao abrir (`getCashShiftSummary`) e permite fechar cego com campo vazio (`R$ 0,00`) ou com `pendingOpsCount > 0`.
- **`P2-16`** · Lacunas de testes automatizados: `pdv-rls-isolation.test.ts` testa `SELECT` em apenas 3/21 tabelas, 0 `INSERT`/`UPDATE`/`DELETE` `WITH CHECK` e passa silencioso se `!canTestRealRls`; `pdv-e2e-flow.test.ts` omite 3/4 modos Pontus, OTP, `allowPartial`, `maxDiscountBps`, post-KDS void, `merge`, `manual_required`, Modo 86, RBAC `garcom`/`cozinha`, `verify-pin`, `/sync/delta`, `lookup`; 0 testes unitários frontend de `offline-store`, `print-transport`, `barcode-scanner` e contratos.

---

## 5. ✅ Controles & Fluxos Auditados que PASSARAM (12 Pilares Sólidos)

1. **XSS / HTML Injection em `print-transport.ts`:** `escapeHtml()` aplicado em todos os campos dinâmicos dos 4 cupons térmicos e `<title>`.
2. **Criptografia de PIN (`pin.ts`):** Salt aleatório de 16 bytes + `scrypt` 64 bytes + `crypto.timingSafeEqual`.
3. **Hardening de `0014` & `anon` Revogado:** `pin_hash` em `varchar(255)`, `tenant_users_role_check` com 6 papéis, `NULLIF` em `request.jwt.claims` e `REVOKE ALL FROM anon` nas 25 tabelas.
4. **Paridade de Partial Unique Indexes:** Todos os 18 índices únicos parciais/filtrados batem entre `0012`/`0013` e `schema.ts`.
5. **Matemática Base `pdv.calculator.ts` & ADR-08:** Clamps, exclusão de gorjeta/frete da base de fidelidade, rateio proporcional de desconto, troco exato, `splitEqualCents` e dígito EAN-13.
6. **Ordem Canônica Base das 5 Tabelas Principais:** `cash_shifts → dining_tables → orders → catalog_products → customers` respeitada nos fluxos principais.
7. **Bloqueio de Cashback/Pontos Offline:** Travado na UI (`checkout-modal.tsx`) e no payload (`offline-store.ts`).
8. **Idempotência de Duplo-Clique no Checkout:** `submittingRef` síncrono + `idempotencyKeyRef` travado + matemática em centavos inteiros.
9. **Stripe Webhook HMAC & `FOR UPDATE`:** Raw Buffer isolado, `constructWebhookEvent`, deduplicação PK `23505` e `FOR UPDATE`.
10. **Cron Secret (`cron.controller.ts`):** Comparação constant-time com SHA-256 + `timingSafeEqual`.
11. **Core SQL de Relatórios (`getSummary`, `getSalesByHour`, `getAbcProducts`):** Isolamento multi-tenant, fuso `America/Sao_Paulo`, separação de cashback e `GROUP BY` seguro.
12. **Compatibilidade Supabase Realtime Channels:** Os 4 tópicos batem 100% entre `realtime.broadcaster.ts` e `use-pdv-realtime.ts`, e `@supabase/realtime-js@2.108.2` aceita `{ event: "*" }`.

---

## 6. 🛠️ Plano de Remediação Multiagente (3 Ondas Ordenadas)

> Execução **pendente de aprovação explícita** antes de editar qualquer arquivo de código-fonte.

```mermaid
flowchart LR
  O1A["Onda 1 · Agente A\nSegurança, Auth, Billing,\nMigration 0015 & CI"] --> O2C["Onda 2 · Agente C\nDomínios PDV Backend,\nCaixa, Relatórios & Realtime"]
  O1B["Onda 1 · Agente B\nLegado transactions=reversed\n& Core Financeiro ACID"] --> O2C
  O1A --> O2D["Onda 2 · Agente D\nContratos pdv.api.ts,\nRBAC/Rotas, Admin & Landing"]
  O2C --> O3E["Onda 3 · Agente E\nPOS/KDS, Impressão iframe,\nOffline Backoff & DLQ"]
  O2D --> O3E
  O3E --> O3F["Onda 3 · Agente F\nTestes Regressão, CI Limpo\n& Live Browser QA (5 papéis)"]
```

- **Onda 1 — Fundação, Segurança, DB (`0015`), CI & Regressão no Legado (Paralelo):**
  - **Agente A (Security, Auth, Billing & RLS Hardening):** `P0-01`, `P0-02`, `P0-03` (backend), `P0-04`, `P0-05`, `P0-19` (CI + migration `0015`), `P1-01`..`P1-07`, `P2-01`..`P2-05`.
  - **Agente B (Legacy Regression & Financial ACID Core):** `P0-07`..`P0-13`, `P0-15` (`pdv.sequences.ts`), `P1-09`..`P1-15`, `P2-06`..`P2-08`.
- **Onda 2 — Domínios PDV Backend, Realtime & Contratos Unificados (Paralelo após Onda 1):**
  - **Agente C (PDV Backend Domains, Reports & Realtime):** `P0-06`, `P0-09` (reconciliação caixa), `P0-14` (enriquecer `closeShift`/`getShiftSummary`), `P1-16`..`P1-24`, `P2-09`.
  - **Agente D (Frontend Contracts, Auth/RBAC, Admin Backoffice & Landing):** `P0-03` (header `X-Supervisor-Pin` & remover `pinHash`), `P0-14` (unificar `pdv-order-actions.ts` → `pdv.api.ts`), `P0-17`, `P1-08` (token assinado de operador), `P1-25`, `P1-26`, `P1-32`, `P2-10`, `P2-11`.
- **Onda 3 — Frontend POS/KDS/Offline/Impressão + Suíte de Testes & QA Ao Vivo:**
  - **Agente E (Frontend POS, KDS, Offline Engine & Thermal Printing):** `P0-16` (`<iframe>` print), `P0-18` (backoff + DLQ UI + `AuthProvider` offline guard), `P1-27`..`P1-31`, `P2-12`..`P2-15`.
  - **Agente F (QA & Regression Test Engineer + Live Browser QA):** `P2-16` — expandir `pdv-rls-isolation.test.ts` (21 tabelas + `INSERT`/`UPDATE`/`DELETE` + falha explícita sem RLS), criar testes de regressão cobrindo todos os 19 P0s e P1s críticos, rodar `backend npm run check` + `frontend pnpm check` + Postgres limpo espelhando o CI + Browser QA ao vivo nos 5 papéis (`admin`, `gerente`, `operador`, `garcom`, `cozinha`).

---

## 7. 🧠 Lições Aprendidas — Engenharia Sênior (12 Regras Permanentes)

1. **Regra do Novo Estado em Tabela Legada (`status = 'reversed'`):** Sempre fazer busca global por TODOS os `FROM <tabela>` antes de introduzir um novo estado de ciclo de vida — nunca atualizar apenas o módulo novo.
2. **Proibição de APIs Paralelas (`pdv-order-actions.ts` vs `pdv.api.ts`):** Nunca contornar contratos quebrados criando um módulo sombra; corrigir o cliente principal e travar com testes de contrato.
3. **Impressão Térmica Web (`window.open` + `noopener`):** Jamais passar `noopener`/`noreferrer` quando precisar escrever em `popup.document`; usar `<iframe>` oculto para recibos 80mm assíncronos.
4. **Rate-Limit `keyGenerator` Nunca Confia em Headers do Cliente:** Concatenar `X-Terminal-Id` ou `X-Tenant-Id` não validados cria bypass universal e exaustão de memória.
5. **Re-Leitura Obrigatória Pós-`FOR UPDATE`:** Sob `READ COMMITTED`, qualquer estado lido antes de um lock `FOR UPDATE` está obsoleto; sempre reler e revalidar após adquirir o lock.
6. **Ordem Canônica de Locks Inclui `UPDATE`s Implícitos (KDS):** Deadlocks AB-BA surgem quando um serviço faz `SELECT ... FOR UPDATE` no pai e outro faz `UPDATE` silencioso nos filhos antes do pai.
7. **Sem `request.url.includes(...)` em Middlewares de Segurança:** Query strings são controladas pelo atacante (`?x=/auth/me`); sempre validar `pathname` estrito (`request.url.split("?")[0]`).
8. **Blind Close É Invariante Transversal (REST + Mutações + Realtime):** Esconder `expectedCashCents` no `GET` não basta se `POST /movements` retorna `balanceAfterCents` ou o Realtime publica `expectedCashCents`.
9. **Sequência Única Compartilhada & Projeção Explícita de Colunas:** Centralizar `tenant_sequences` em um único helper por domínio e jamais retornar `...row` de tabelas com credenciais (`pinHash`) ou cache financeiro (`stripeBillingCachedDetails`).
10. **Soft-Delete Não Dispara `ON DELETE SET NULL/RESTRICT`:** Todo soft-delete precisa limpar/validar referências filhas na mesma transação (`categories`, `dining_areas`, `kds_stations`, `modifier_groups`).
11. **CI Deve Espelhar Migrations SQL + RLS (Não Só `drizzle-kit push`):** Testes de RLS/`CHECK` que só passam em dev pré-migrado quebram deterministicamente no GitHub Actions.
12. **Matriz Única de Papéis (`roles.ts` + `getDefaultHomeRoute`):** Ao adicionar papéis (`gerente`, `garcom`, `cozinha`), revisar obrigatoriamente: rotas legadas, redirecionamentos pós-login/convite, `AuthGuard`, `Sidebar`, `PdvTopBar` e hierarquia ator-vs-alvo.
13. **Preflight CORS Cross-Origin & `pg.Pool` Error Listener:** Testes `app.inject()` **não** simulam preflight CORS de navegadores reais (`OPTIONS`) nem quedas transitórias de conexões ociosas no Supabase Pooler. Sempre manter `corsConfig.allowedHeaders` sincronizado com `frontend/src/lib/api/client.ts` (incluindo `X-Terminal-Id` e `Idempotency-Key`) e anexar `.on("error", ...)` em todo `pg.Pool`.

---

## 8. 🧪 Validação Live Browser QA (Pós-Correções P0/P1/P2 — 2026-12-27)

> Registro detalhado caso a caso, metodologia Zero Poluição e Rodada 2 adversarial (caminhos não-felizes & UX) em [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/QA-Ao-Vivo-PDV-MVP-Casos-e-Execucoes]].

- **Ambiente**: `http://localhost:3000` (Next.js 16 Turbopack) → `http://localhost:4001` (Fastify + `tsx watch`) → Supabase Pontus (`hzzujdjgyqnlhtrsfagz`).
- **Estratégia Zero Poluição**: Tenant temporário dedicado (`Bistrô QA Live PDV`), 5 usuários Auth efêmeros (`admin`, `gerente`, `operador`, `garcom`, `cozinha`) com PINs fortes e cliente sintético `11144477735` (R\$ 20,00 cashback). **100% removido no teardown** (`tenants: 0, tenantUsers: 0, orders: 0, createdConsumerProfile: 0`, `5/5` usuários deletados do Supabase Auth).
- **Veredito Pós-QA**: `🟢 APROVADO PARA MERGE` (após correção imediata dos bugs abaixo capturados em navegador real — branch `feat/ponto-de-venda`, `Ambiente-DEV` e `main` ainda intocados em `69e8005` até autorização do usuário).

### Bugs Reais Capturados e Corrigidos no Live QA

| Severidade | Achado Descoberto no Navegador Real | Correção Aplicada | Status |
| :--- | :--- | :--- | :--- |
| **P0 (Blocker)** | Preflight **CORS** bloqueava `POST /pdv/orders` em origem cruzada (`x-terminal-id` e `idempotency-key` ausentes em `corsConfig.allowedHeaders`). | Adicionados `X-Terminal-Id` e `Idempotency-Key` em `backend/src/config/cors.ts` + teste `OPTIONS /pdv/orders` em `pdv-p1-p2-regression.test.ts`. | ✅ Corrigido & revalidado (`201`/`200` sem CORS) |
| **P0 (Estabilidade)** | Queda transitória de rede com Supabase Pooler (`UND_ERR_CONNECT_TIMEOUT`) derrubou o Node.js com `Unhandled 'error' event` por falta de `pool.on("error")` em `pg.Pool`. | Adicionados listeners `pool.on("error")` e `appPool.on("error")` em `backend/src/infra/database/db.ts`. | ✅ Corrigido & backend reiniciado estável |
| **HIGH** | Modal `[F9]` Desconto em carrinho local (`!activeOrder`) aceitava PIN inválido (`9999`) sem consultar `/auth/verify-pin`. | Adicionado `verifySupervisorPinOnly()` (sem sobrescrever `X-Operator-Token`) + validação imediata + alerta inline `role="alert"` em `counter-pos-view.tsx`. | ✅ Corrigido & revalidado (`403` bloqueia `9999`; `2580` aplica) |
| **MEDIUM** | `handleCompleteSale` no `CheckoutModal` não bloqueava sobrepagamento em PIX/Cartão (`tendered > remainingCents`), ao contrário de `handleAddPayment`. | Adicionada trava `if (selectedMethod !== "cash" && tendered > remainingCents)` em `checkout-modal.tsx`. | ✅ Corrigido & revalidado (`0` POSTs enviados) |
| **LOW / UX** | `login()` enviava `activeTenantId` residual (`403` isolado em `GET /auth/tenants`); `PdvTopBar` sem botão direto **Sair** para `operador` e badge exibindo só 1ª palavra; `CONCLUIR VENDA` cortando badge `ENTER`; `MesasAdminView` sem seletor de `status` (`free`/`reserved`/`blocked`). | Limpeza de `activeTenantId` no `login()` (`auth-context.tsx`), botão **Sair** + nome completo truncado (`pdv-top-bar.tsx`), ajuste de largura/breakpoint do `<kbd>ENTER</kbd>` (`checkout-modal.tsx`) e seletor de status em `mesas-admin-view.tsx`. | ✅ Corrigido & revalidado |

### Matriz de Fluxos Validados (5 Papéis + Landing)

| Onda / Papel | Fluxos Verificados | Resultado |
| :--- | :--- | :--- |
| **Onda 1 — Landing & `admin`** | Planos `R$ 99 / R$ 189 / R$ 299`, toggle Mensal/Anual, NFC-e & add-ons `"(Em breve)"`, header mobile `Entrar` (`375x812`), `<PdvDisabledCard />` (0 `403`s) → `?tab=cashback` → ativação PDV persistida, `seedDemo` com praças KDS (`Bar`, `Cozinha`) sem reload, modificador obrigatório `"Ponto da Carne"` em `Hambúrguer Artesanal`, Modo 86 em `Brownie com Sorvete`, área `Salão Principal` + mesas `M1`/`M2`/`M3` + terminal `CX-02`. | ✅ PASS |
| **Onda 2 — `operador`** | Redirect `/admin/dashboard`, `GET /auth/tenants` `200`, `<AuthGuard>` bloqueando `/admin/pdv/relatorios`, abertura de turno (`CX-01`, `R$ 100,00`), `F8` sem `403`, `supply_in` sem `balanceAfterCents`, Modo 86 bloqueado, modificador obrigatório, `Alt+L` troca rápida (`3691`) + restauração, `[F9]` desconto (PIN `9999` rejeitado / `2580` aprovado → `R$ 33,92`), CPF `11144477735` (`R$ 20,00` CB), LGPD `false` por padrão (`09876543229`), preview ADR-08, PIX `R$ 40,00` bloqueado, venda real Dinheiro `R$ 50,00` (`POST /pdv/orders` `201`, `checkout` `200`, troco `R$ 21,08`, Pedido `#1`), Blind Close real (`Esperado R$ 128,92`, `Informado R$ 128,92`, `Diferença R$ 0,00`, `1 / 0`, `R$ 33,92`, CB `R$ 5,00`), botão **Sair** na `PdvTopBar`. | ✅ PASS |
| **Onda 3 — `garcom`** | Redirect automático `/pdv/mesas`, `PdvTopBar` (`Sair`, `Balcão`, `Mesas`), mesa bloqueada `M3` exibe toast, abertura `M1` sem caixa aberto (`/pdv?orderId=<uuid>`), `fireOrder` (`200`, itens permanecem no carrinho), cancelamento pós-KDS com `X-Supervisor-Pin` no **header** (não query string), transferência `M1 → M2` (`200`), drawer `M2` completo, logout limpo. | ✅ PASS |
| **Onda 3 — `cozinha`** | Redirect automático `/kds`, `PdvTopBar` (`Sair`, `KDS`), comanda `#2 Mesa M2` (`Hambúrguer Artesanal » Ao Ponto`) em `Cozinha` (ticket `Bar` cancelado ao remover o único item), ciclo `INICIAR PREPARO → MARCAR PRONTO → CONCLUIR` + `Recall` restaurando para `ready`, logout limpo. | ✅ PASS |
| **Onda 3 — `gerente`** | `/admin/dashboard` com métricas e 0 `403`s, `Sidebar` ocultando `Equipe`/`Auditoria`/`Notificações`, rota legada `/admin/clientes` `200 OK`, seletor `Status da mesa` em `/admin/pdv/mesas` exibindo `Bloqueada / Manutenção` em `M3`, `/admin/pdv/relatorios` enviando `from`/`to` BRT (`YYYY-MM-DD`, sem `Z`) + cards `cashVariances`/`cashOutflows` e operador exato (`QA Garçom PDV`: `R$ 7,50`, `QA Admin PDV`: `R$ 8,48`), estorno 4-way do Pedido `#1` em `/pdv/historico` (`200 OK`: CB gerado `R$ 2,89` estornado, CB abatido `R$ 5,00` devolvido, `28 pts` estornados). | ✅ PASS |

### Limitações Conhecidas do Navegador Automatizado (Não Bloqueantes)
- **Contingência Offline (`navigator.onLine = false` / `Network.emulateNetworkConditions`)**: Não suportado pelo ambiente `webview_browser` automatizado (cobertura feita via testes/revisão de código; recomendável smoke rápido manual no Chrome DevTools → Network → Offline antes do primeiro cliente em loja).
- **Diálogo Nativo `window.print()`**: Clicar em `Imprimir Fechamento 80mm` acionou o fluxo de impressão sem erro de popup bloqueado, mas o diálogo nativo do SO congela a aba automatizada; por isso o checkout da venda real e a pré-conta não dispararam o diálogo nativo durante o teste automatizado.
- **KDS Item Cancelado (observação)**: Quando o item cancelado é o **único** item da comanda da estação (`Bar`), o ticket inteiro é cancelado e sai da fila ativa (`queued,in_progress,ready`), permanecendo registrado em `Exceções Antifraude` (`R$ 7,50 · 1 pós-KDS`).
