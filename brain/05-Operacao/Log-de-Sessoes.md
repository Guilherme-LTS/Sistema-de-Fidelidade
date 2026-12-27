---
title: Log de Sessões e Decisões
tags:
  - pontus
  - operacao
  - changelog
updated: 2026-12-26
summary: Registro cronológico enxuto do que foi feito em cada sessão de desenvolvimento com IA.
---

# 📓 Log de Sessões e Decisões

Relacionado: [[00-INDEX]]

> **Instrução para IA:** Ao finalizar uma implementação relevante, adicione uma entrada curta no topo desta lista com data, resumo do que mudou e arquivos principais afetados.

---

## 2026-12-27 — Live Browser QA Completo do PDV MVP + Correção P0 CORS & `pg.Pool` (`feat/ponto-de-venda`)
- **Escopo**: QA completo ao vivo em navegador real (`localhost:3000` → `localhost:4001` → Supabase `hzzujdjgyqnlhtrsfagz`) nos **5 papéis** (`admin`, `operador`, `garcom`, `cozinha`, `gerente`) + Landing Page (desktop e mobile `375x812`), com tenant temporário dedicado e **teardown 100% limpo** (`0` linhas residuais, `5/5` usuários removidos do Auth).
- **Bugs reais capturados em navegador real e corrigidos**:
  1. **`[P0 Blocker]` CORS Preflight (`backend/src/config/cors.ts`)**: `X-Terminal-Id` e `Idempotency-Key` faltavam em `allowedHeaders`, bloqueando `POST /pdv/orders` em origem cruzada. Corrigido + teste de regressão `OPTIONS /pdv/orders` em `pdv-p1-p2-regression.test.ts` (`26/26` suítes, `126/126` testes).
  2. **`[P0 Estabilidade]` `pg.Pool` sem `.on("error")` (`backend/src/infra/database/db.ts`)**: Queda transitória de conexão ociosa com o Supabase Pooler derrubava o processo Node.js. Adicionados handlers em `pool` e `appPool`.
  3. **`[HIGH]` Validação de PIN no desconto `[F9]` (`pdv-order-actions.ts`, `counter-pos-view.tsx`)**: Carrinho local agora valida PIN de supervisor via `POST /auth/verify-pin` (sem sobrescrever `X-Operator-Token`) e exibe erro inline (`role="alert"`).
  4. **`[MEDIUM]` Overpaid não-dinheiro no Checkout (`checkout-modal.tsx`)**: `handleCompleteSale` agora bloqueia PIX/Cartão acima do saldo restante antes de enviar ao backend.
  5. **`[LOW/UX]`**: `login()` limpa `activeTenantId` residual (`auth-context.tsx`), botão direto **Sair** + nome completo no badge (`pdv-top-bar.tsx`), ajuste de `<kbd>ENTER</kbd>` (`checkout-modal.tsx`) e seletor de `status` em `mesas-admin-view.tsx`.
- **Evidência**: Todos os fluxos ponta a ponta aprovados (venda real `#1` `R$ 33,92` com troco `R$ 21,08`, Blind Close real `R$ 128,92`, `M1→M2`, `X-Supervisor-Pin` no header, KDS `Recall`, relatórios BRT `YYYY-MM-DD`, estorno 4-way de `#1` e `Ambiente-DEV`/`main` mantidos em `69e8005`).

## 2026-12-27 — Correção Integral dos 32 P1s e 16 Grupos P2 do PDV MVP (Branch `feat/ponto-de-venda`)
- **Multiagente (5 especialistas em paralelo — `B1`, `B2`, `B3`, `F1`, `F2`, `Ambiente-DEV`/`main` intocados em `69e8005`)**:
  - **Segurança, Billing, RLS `0016` & Operator Token (`B1`)**: `CASHIER_ROLES` liberando `gerente` nos 5 módulos legados + `GET /cashback/wallet/:cpf`; `operator-token.ts` (`X-Operator-Token` HMAC 8h em `verify-pin`/`require-auth`); `assertStrongPin` + `assertPinUniqueInTenant` + `ORDER BY` determinístico; `requireSubscriptionOrClosingOnly` fechado (apenas `GET`, `/close`, `/checkout` integral); `trialing` fail-closed; `logAuditEvent` com `SAVEPOINT` (`25P02`); join `auditoria.service.ts` aceitando `user_id` ou `tenant_users.id`; cache/ocultação de erro em `/health/ready`; `pastDueSince` sincronizado na Stripe (race mesmo segundo + `deleted` + `incomplete_expired`/`paused` bloqueados); `stripe*` ocultado em `getRestaurante`; proteção do último `admin` + delta líquido de operadores; migration `0016_p1_rls_and_ledger_hardening.sql` aplicada no Supabase (`REVOKE UPDATE, DELETE` em ledgers append-only + `NULLIF` em cashback RLS).
  - **ACID, Idempotência, Modificadores & Antifraude (`B2`)**: `requireSubscription` nas 7 rotas mutantes de `/pdv/orders` + `.max(int4)`; validação ownership de `terminalId`/`cashShiftId`; idempotência in-tx com TTL e replay `23505`; retry `RETRY_TABLE_LOCK` em mesa transferida; regras `minSelect`/`maxSelect`/`allowRepeat` em `addItem`; trava contra inflação de desconto via remoção `pending`; `effectiveWasProduced` monotônico; fallback/served para itens sem estação KDS; Modo 86 em `updateItem`; `tenantId` em 17 `UPDATE`s; estorno em dinheiro via `appendCashMovementInTx` (sinal positivo + sem saldo negativo); `NO_ELIGIBLE_LOYALTY_ITEMS` em `pdv-loyalty.bridge.ts`; replay híbrido `points` e contador OTP fora da `tx` em `cashback.service.ts`; `calculatePointsFromNetCents` e `unrecoveredPoints` em `transacoes.service.ts`; `deletedAt IS NULL` em `buscarPorCpf`.
  - **Domínios PDV, KDS, Relatórios & Realtime (`B3`)**: balança `unit = 'G'` em `pdv.calculator.ts`; `Authorization: Bearer` omitido para chaves opacas `sb_secret_...` + drenagem de body no `realtime.broadcaster.ts`; validação `linkedProductId` + cascata soft-delete (`categories`, `modifierGroups`, `areas`, `stations` com 409 se tickets ativos) + `lookupByCode` filtrando `isActive` + `seedDemo` serializado com 3 produtos; ownership + `Idempotency-Key` em `cash-register`; `FOR UPDATE` em `updateTable`/`deleteTable`; `mergeTables` com `notifyKds`, tickets `bumped` e exclusão de cancelamentos em relatórios; state machine KDS + bloqueio de recall em cancelados + validação `?status`; `cashVariances`/`cashOutflows` e `byOperator` exato em `/exceptions`; ABC R\$ 0 = Classe `C`.
  - **Frontend (`F1`, `F2`)**: single-flight mutex 401 + silent refresh em `/admin/*` + `X-Operator-Token`; `AuthGuard` nas 3 páginas `/admin/pdv/*`; consolidação de contratos (`pdv.types.ts`, `pdv.api.ts`, `pdv-order-actions.ts`); relatórios com datas BRT sem `Z`, validação `from <= to`, `isError` e cards de quebras/sangrias; `STATIONS_KEY` em seed; deep-link `?tab=cashback`; limpeza `/configuracoes/usuario`; `BillingBanner` completo (`unpaid`/`incomplete_expired`/`paused` + clock-skew); Landing com NFC-e `"Em breve"` (CDC) + `"Entrar"` mobile; `operatorToken` + cache offline de terminal/turno; remoção de `supervisorPin` do IndexedDB + bloqueio de sangria offline; modal de cancelamento pós-KDS com PIN; `[F9]` desconto validando `maxDiscountBps`/PIN; `garcom` acessando `/pdv?orderId=...` sem turno; balança `mode: "weight"`, `CustomizationModal` no scan, Modo 86 no `+`, lock de atalhos; `CheckoutModal` ADR-08 + `overpaidCents` + LGPD default `false` + `allowPartial`; KDS riscando `CANCELADO` + SLA por estação; `TablesView` `reserved`/`blocked`; `HistoryView` debounce + `refreshShift()` + `order.loyalty` real; guard `cartHasItems` nos `<Link>`.
- **Validação**: `0016` aplicada no Supabase; `backend` (**26/26 suítes, 125/125 testes**, incl. `pdv-rls-isolation.test.ts` em 21 tabelas + `WITH CHECK` + append-only `0016`, `pdv-p1-p2-regression.test.ts` 4/4, `pdv-e2e-flow.test.ts` 10/10, build OK); `frontend pnpm check` (**0 erros, 34/34 rotas**).

## 2026-12-27 — Correção Integral dos 19 P0s do PDV MVP (Branch `feat/ponto-de-venda`)
- **Escopo (apenas os 19 bloqueadores P0 — P1/P2 aguardam aprovação; `Ambiente-DEV` e `main` intocados em `69e8005`)**:
  - **Segurança, Auth, RBAC, Paywall & CI (`P0-01`..`P0-05`, `P0-17-BE`, `P0-19`)**: Hierarquia `gerente→admin` bloqueada em `PUT /usuarios/:id/pin`; `rateLimit` sem headers falsificáveis (`X-Terminal-Id`/`X-Tenant-Id`), `scrypt` assíncrono + lockout 5 tentativas/15 min; `pinHash` removido de `usuarios` e `supervisorPin` via header `X-Supervisor-Pin` (query string rejeitada); `requireRole` nas 13 rotas de `/pdv/orders` + fim do bypass `novato`/`?x=/auth/me`; paywall/expiração de trial PDV aplicados em `plan-limit.service.ts`/`configuracoes.service.ts`/`require-entitlement.ts` (exceção Closing-Only em `past_due`); `gerente` liberado em `/dashboard`; migration `0015_p0_hardening_constraints.sql` aplicada no Supabase (`CHECK remaining_points >= 0` e `status <> 'reversed' OR remaining_points = 0`); `backend/scripts/apply-ci-sql-migrations.mjs` integrado ao `.github/workflows/ci.yml`.
  - **ACID, Caixa, Cashback/Fidelidade, KDS Locks & Legado (`P0-06`..`P0-15`)**: `pdv.sequences.ts` compartilhado (`order_daily:YYYY-MM-DD`); Blind Close protegido (`balanceAfterCents` omitido + `expectedCashCents` fora do Realtime); bloqueio de cashback em pagamento parcial e asserção `debited === requested`; bloqueio de mutações pós-fidelidade e `totalCents < paidCents`; fim da dupla subtração de estorno em dinheiro no turno + resumo enriquecido (`ordersCount`/`canceledOrdersCount`/`totalSalesCents`/`totalDiscountsCents`/`totalCashbackRedeemedCents`); re-leitura `FOR UPDATE` pós-lock de `customers` + fim da ressurreição de lote `reversed` em `cashback.service.ts`; `customers FOR UPDATE` antes de `transactions` em `reverseTransactionInTx` + `.for("update")`/guard `gte` em `resgates.service.ts`; ordem canônica KDS antes de itens em `removeItem`/`cancelOrder`/`mergeTables`; filtros `status = 'active'` nos 7 módulos legados.
  - **Frontend (`P0-03-FE`, `P0-14-FE`, `P0-16`, `P0-17-FE`, `P0-18`)**: `X-Supervisor-Pin` + remoção de `pinHash`; contratos `openTable`/`fireOrder`/`requestTablePreBill`/`closeCashShift` corrigidos; `getDefaultHomeRoute` (sem lockout de `garcom`/`cozinha`/`gerente`), botões de retorno/logout no `AuthGuard`, `Sidebar` limpa e abas/Sair por papel no `PdvTopBar`; impressão térmica via `<iframe>` oculto + cache de probe do Print Bridge; motor offline com backoff exponencial, pausa em `401`, reatribuição de turno fechado em `409`, UI DLQ no `PdvTopBar` e blindagem offline no `AuthProvider`.
- **Validação**: `0015` aplicada no Supabase (`VIOLATING_ROWS=0`); `backend` (**25/25 suítes, 120/120 testes**, incl. `pdv-p0-regression.test.ts` 8/8, `pdv-e2e-flow.test.ts` 10/10, `cashback-ledger.test.ts` 7/7, build OK); `frontend pnpm check` (**0 erros, 34/34 rotas**).
- **Próximo passo**: Parada obrigatória aguardando confirmação do usuário para iniciar os **32 P1s e 16 grupos P2**.

## 2026-12-26 — Auditoria Completa de Regressão Multiagente do PDV MVP (P0/P1/P2)
- **Escopo (somente leitura — ZERO código alterado, branch `feat/ponto-de-venda` @ `4db6f5e`)**: 5 auditores especialistas auditaram linha a linha segurança/RLS/legado, integridade financeira/ACID, domínios PDV backend/SQL/Realtime, contratos frontend↔backend/admin/auth/landing e POS UX/offline/impressão/testes.
- **Veredito (`🔴 NÃO APROVADO PARA MERGE` em `Ambiente-DEV`/`main`)**: **19 P0**, **32 P1**, **16 grupos P2** e **12 pilares aprovados**. Principais bloqueadores: escalação `gerente→admin` em `PUT /usuarios/:id/pin`, bypass de rate-limit via `X-Terminal-Id`/`X-Tenant-Id` + `scryptSync`, vazamento de `pinHash` + `supervisorPin` em query string, ausência de `requireRole` em `/pdv/orders` + bypass `novato`, paywall PDV burlável, quebra do Fechamento Cego (`balanceAfterCents` + Realtime), exploit cashback fantasma em `partially_paid`, dupla subtração de estorno em dinheiro no turno, TOCTOU/ressurreição de lote cashback, `remaining_points` negativo em `reverseTransactionInTx`, deadlock AB-BA no KDS, regressão de `transactions.status = 'reversed'` em 7 módulos legados, 4 contratos quebrados (`openTable`/`fireOrder`/`preBill`/`closeShift`), colisão `#orderNumber`, impressão `window.open+noopener`, lockout de `garcom`/`cozinha`/`gerente`, loop/DLQ offline e falha garantida no CI (`drizzle-kit push` pula `0012`–`0014`).
- **Documentação criada/atualizada**: [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/Auditoria-Regressao-PDV-MVP]] (com plano de correção em 3 ondas e 12 lições aprendidas), `00-Visao-Geral-e-Objetivos.md`, `00-INDEX.md` e `Dividas-Tecnicas-e-Auditorias.md`. Aguardando aprovação do usuário antes de executar as correções em código.

## 2026-12-26 — Implementação MVP do Pontus PDV (Etapa 0 + Etapa 1 — Branch `feat/ponto-de-venda`)
- **Multiagente (6 especialistas em paralelo, isolado em `feat/ponto-de-venda` — `Ambiente-DEV` e `main` intocados)**:
  - **Banco & Migrations (`0012`, `0013`, `0014`)**: +25 tabelas aplicadas de forma idempotente no Supabase Pontus (`hzzujdjgyqnlhtrsfagz`) em centavos BRL, `bps` e `quantity_millis` com RLS ativo, `anon` revogado e `tenant_isolation_*` (`NULLIF` em `request.jwt.claims`).
  - **Bugs reais capturados e corrigidos antes da produção**:
    1. `[P0]` `tenant_users.pin_hash` ampliado de `varchar(128)` para `varchar(255)` (hash `scrypt` gera 161 chars).
    2. `[P0]` CHECK constraint legada `funcionarios_role_check` substituída por `tenant_users_role_check` liberando os 6 papéis (`admin`, `gerente`, `operador`, `garcom`, `cozinha`, `novato`).
    3. `[P1]` Policies RLS das 25 novas tabelas protegidas com `NULLIF(..., '')` antes do cast `::json`.
    4. `[P1]` Baixa de estoque em `orders.service.ts` tornada atômica via SQL (`stock_quantity_millis - qty`).
    5. `[P1]` Contratos dos 5 relatórios em `pdv.types.ts` / `pdv.api.ts` / `relatorios-pdv-view.tsx` alinhados ao JSON exato de `reports.service.ts`.
    6. `[P1 UX]` Adicionado `<PdvDisabledCard />` + `enabled: pdvEnabled` nas 3 páginas `/admin/pdv/*` (eliminando spinner infinito + `403` quando PDV está inativo).
    7. `[P2 UI]` Adicionado `attribute="class"` no `<ThemeProvider>` em `frontend/src/app/layout.tsx` (Dark Mode nativo do PDV agora aplica `.dark` de `globals.css`).
  - **Backend**: `roles.ts`, `pin.ts`, `require-entitlement.ts`, Grace Period 5d + Closing-Only Mode, `*InTx` em `cashback`/`transacoes`/`resgates`/`audit`, billing multi-item + trial 14d, `/health/live` & `/health/ready`, rate-limit `/pdv` (1200 req/min) e módulos `catalog` (Modo 86 + EAN-13 `2`), `cash-register` (Fechamento Cego), `tables`, `kds`, `bridges/pdv-loyalty.bridge.ts`, `orders` (checkout ACID multi-tender + idempotência + estorno 4 vias + `/sync/delta`) e `reports`.
  - **Frontend**: Landing Page corrigida (`R$ 99 / R$ 189 / R$ 299`, placeholder removido), `middleware.ts` (`/pdv/*`, `/kds/*`), `api/client.ts` (silent refresh 401), toggles/PIN em Configurações/Equipe/Perfil, `/admin/pdv/{cardapio,mesas,relatorios}`, libs (`offline-store`, `print-transport`, `barcode-scanner`, `use-pdv-realtime`) e telas full-screen `(pdv)/` (`/pdv`, `/pdv/mesas`, `/pdv/historico`, `/kds`).
  - **QA**: `backend npm run check` **24/24 suítes, 111/111 testes verdes** (incl. **RLS real `NOBYPASSRLS`** e **10/10 E2E PDV**); `frontend pnpm check` **0 erros, 34/34 rotas**; QA ao vivo no navegador validado.

## 2026-12-26 — Planejamento Estratégico & Arquitetural Completo do PDV (Multiagente — Zero Código)
- **Escopo**: Execução de pesquisa, benchmarking, auditoria de código e blueprint arquitetural/comercial/fiscal do **Pontus PDV** com **6 agentes especialistas em paralelo**, consolidados e reconciliados em **10 ADRs (`ADR-01` a `ADR-10`)** — **nenhum arquivo de código-fonte foi alterado**.
- **Documentação criada (`brain/06-PDV-Ponto-de-Venda/` — 23 notas interconectadas)**:
  - `00-Visao-Geral-e-Objetivos.md` (MOC mestre), `01-Pesquisa-de-Mercado/` (10 players BR + 5 globais, whitespace, reclamações/cases), `02-Funcionamento-PDV/` (operação, Fechamento Cego, antifraude, catálogo/KDS, PAT/gorjeta/estorno 4 vias), `03-Arquitetura-Tecnica/` (12 gaps P0/P1/P2 auditados, 21 tabelas + Migration `0012`, `*InTx`, Realtime Broadcast, RLS real/JWKS/WORM), `04-UI-e-UX/` (full-screen `(pdv)/pdv/layout.tsx`, Dark Mode, 7 wireframes, atalhos, SLAs), `05-Dispositivos-e-Infra/` (Web/PWA + Print Bridge → Tauri v2, ESC/POS, offline, compliance fiscal 2026), `06-Modelo-Comercial/` (bug `R$ 139,90` na Landing, escada R\$ 99 / R\$ 189 / R\$ 299, unit economics, Stripe multi-item + Grace Period), `07-Roadmap/`, `08-Riscos-e-Decisoes/` e `09-Referencias-e-Fontes.md`.
- **Achados críticos registrados**: SAT-SP e MFE-CE extintos em 01/01/2026; **Nuvem Fiscal encerrada em 31/07/2026** (eliminada); SC exige PAF-NFC-e; RS/MT exigem TEF↔NFC-e; API fiscal por documento destrói margem em restaurantes (exigir provedor flat/CNPJ via `FiscalProviderPort`); divergência `R$ 139,90` em `frontend/src/app/(public)/page.tsx` vs `R$ 99,00` na Stripe.
- **Referências atualizadas**: `brain/00-INDEX.md`, `brain/04-Produto-e-Design/Roadmap-e-Ideias-Futuras.md` e `brain/02-Infra-e-Integracoes/Stripe-Billing-e-Planos.md`.

## 2026-12-26 — Implementação Completa do Sistema de Cashback Closed-Loop (`feat/sistema-cashback`)
- **Banco & RLS (`backend/drizzle/0011_add_cashback_module.sql`)**:
  - Adicionados `loyalty_enabled` (default `true`) e `cashback_enabled` (default `false`) em `tenants` e `external_order_ref` em `transactions`.
  - Criadas 5 tabelas em centavos inteiros BRL / `bps` com CHECK constraints, partial unique indexes de idempotência, índice FIFO e **RLS hardened (`REVOKE anon` + policies `authenticated`)**: `tenant_cashback_settings`, `cashback_lots`, `cashback_redemptions`, `cashback_redemption_items` e `cashback_ledger` (append-only).
  - Aplicada no Supabase Pontus (`hzzujdjgyqnlhtrsfagz`); validado `anon HEAD` → HTTP `401` em todas as 5 tabelas.
- **Backend (`backend/src/modules/cashback/`)**:
  - Motor puro (`cashback.calculator.ts`), serviço ACID (`cashback.service.ts`) com lock `FOR UPDATE`, consumo FIFO, idempotência, 4 modos de operação (incluindo híbrido `both` / `choose_at_checkout`), PIN OTP opcional, estornos cirúrgicos (lote intacto/parcial sem saldo negativo + resgate com reativação `+7d` em lote expirado), ajuste manual auditado, métricas ROI e expiração `SKIP LOCKED`.
  - Rotas `/cashback/*` e `/configuracoes/modulos`, feature flags em `require-auth.ts` / `/auth/me`, guarda `LOYALTY_DISABLED` em `transacoes.service.ts`, CTEs isoladas em `/public/*quick-check*` e `/consumer/*`, cron (`/expire` e `/notify-expiring`) e notificações (`CASHBACK_EARNED`, `CASHBACK_REDEEMED`, `CASHBACK_EXPIRING`, `CASHBACK_REVERSED`).
  - Testes: `cashback-calculator.test.ts` e `cashback-ledger.test.ts` (concorrência, idempotência, FIFO, estornos, expiração e isolamento multi-tenant).
- **Frontend (`frontend/src/features/cashback/` + B2B/B2C)**:
  - Sidebar dinâmica por feature flags, aba `Programas & Cashback` em `/admin/configuracoes` com simulador ao vivo, página `/admin/cashback` (Balcão Rápido + Extrato & Estornos + Ajuste Manual), bloco de ROI no `/admin/dashboard` e suporte completo a Cashback/Pontos/Híbrido em `QuickCheckPanel`, `/painel` e `/painel/[slug]`.

## 2026-12-24 — Higienização de Branches & Planejamento Estratégico Completo de Cashback (`brain/`)
- **Branches**: Removidas com segurança (`git branch -d`) as 6 branches locais já mergeadas em `main` (`security/revisao-seguranca`, `feat/notificacoes-personalizadas`, `feat/captura-leads-bonus`, `feat/notificacoes-outbox-multicanal`, `fix/hardening-notificacoes-captacao`, `fix/hardening-pass-2`) e atualizadas `feat/sistema-cashback` e `feat/ponto-de-venda` para o topo da `Ambiente-DEV`.
- **Documentação estratégica de Cashback (zero alteração de código)**:
  - Criadas 4 novas notas em `brain/`: `Cashback-Pesquisa-de-Mercado.md` (BACEN Res. BCB 150, CRMBonus, FideliZii, Donuz, Méliuz, Saipos/Goomer/Izio, Square, Toast, Voucherify, Talon.One, Shopify Store Credit), `Cashback-e-Integracao-Fidelidade.md` (4 modos + subledger centavos/bps + regras anti-corrente + estornos), `Cashback-Estrategia-Comercial-e-Marketing.md` (ROI, KPIs e monetização em 2 fases) e `Cashback-Plano-Estrategico-e-Arquitetura.md` (documento mestre com 13 seções e decisões abertas).
  - Atualizadas referências cruzadas em `00-INDEX.md`, `Roadmap-e-Ideias-Futuras.md`, `Pontos-Resgates-e-Expiracao.md` e `Stripe-Billing-e-Planos.md`.

## 2026-12-23 — Auditoria Senior QA & Hardening P0/P1/P2 (`Ambiente-DEV`)
- **P0 — Segurança Crítica (Banco + Auth + Captação)**:
  - Aplicada migration `backend/drizzle/0010_hardening_rls_and_cleanup.sql` no Supabase (`hzzujdjgyqnlhtrsfagz`): removida policy legada permissiva `"consumer_profile_isolation"` (`qual = true`) de `consumer_profiles`, revogado acesso `anon`, adicionadas policies `auth.uid() = auth_user_id`, habilitado RLS em `public._migrations` e limpos telefones vazios + registro de dev `70439493277`. Revalidado via PostgREST `HEAD` (`401` em ambas tabelas).
  - Bloqueado account takeover em `POST /public/consumer/signup` (`409 CONFLICT`) contra CPFs que já possuem `contact_email` verificado por OTP diferente.
  - Bloqueada injeção não autenticada de telefone em contas com `auth_user_id` mesmo quando `phone` é `NULL`/`""` (`capturePhone` e `submitReview` + `phoneSkippedReason` + `hasAuthAccount` no quick-check), sem fabricar `phone_verified_at` sem OTP.
- **P1 — LGPD, Concorrência, Extrato & UX**:
  - `PUT /consumer/profile` agora normaliza telefone vazio para `NULL` e revoga `whatsapp_opt_in`/`sms_opt_in`; `GET /consumer/tenant/:slug/transactions` exibe descrições reais por `transactions.source` (`bonus_email`, `bonus_phone`, `bonus_review`, `manual`).
  - Eliminada race condition de `status = 'queued'` em `sendCampaign` (nasce `queued` antes do `enqueue` e nunca é sobrescrita após `processPendingBatch`); alinhado opt-out LGPD (`email_opt_in` + `email_promotions`) em `getSegmentStats` e `sendCampaign`.
  - Checkboxes LGPD/WhatsApp em `nfc-review-form.tsx` e `quick-contact-capture-card.tsx` agora iniciam desmarcados (`false`).
  - `OTP_SECRET` obrigatório em produção (`env.ts`), adicionado `API_BASE_URL` opcional para unsubscribe, `OTP_SECRET` dedicado adicionado ao `backend/.env` local, estados `isError` com retry em `/admin/notificacoes`, `/perfil` e aba Captação, além de paginação de avaliações.
- **P2 — Polimento**:
  - Padronizado `ConflictError` (`code: "CONFLICT"`) em `captacao.service.ts`, validação `tenant.isActive` no tenant quick-check, remoção de crase/caracteres estendidos GSM-7 em `sms.channel.ts`, `<Analytics />` condicionado a `VERCEL === "1"` em `layout.tsx`, `not-found.tsx` em PT-BR para `/fidelidade/[slug]/avaliar`, badge `(campanhas em breve)` no alcance de WhatsApp, reescrita incondicional `://app.` → `://www.` nos links de e-mail B2C e nome mockado `"Maria"` alinhado à prévia da UI.

## 2026-12-20 — 2ª Regressão & Hardening Cirúrgico Final (`fix/hardening-pass-2`)
- **P0-1 / P1-1 — Outbox `dedupe_key` e isolamento de lote**: Corrigida colisão global de `dedupe_key` em `dispatchSingleNotification` incluindo `consumerProfileId` (`${consumerProfileId}:${dedupeKey}:email`); adicionado `enqueueReturningIds` + filtro `ids?: string[]` em `processPendingBatch` e flush único em lote no fim de `processExpiringPointsReminders`.
- **P1-2 — Ciclo de vida de campanhas `queued -> sent`**: `sendCampaign` marca `queued` também em retries transitórios; `outbox.service.ts` promove campanhas automaticamente para `sent` ao drenar a última mensagem, e `/admin/notificacoes` exibe badge de status (`Na fila` / `Concluída`).
- **P1-3 / P1-4 — Telefone legado & Unsubscribe seguro contra scanners**: Bloqueada sobrescrita não autenticada de telefones legados em contas com `authUserId` (`capturePhone`/`submitReview` + normalização em `PUT /consumer/profile`); `GET /public/notificacoes/unsubscribe` agora apenas renderiza confirmação HTML sem mutação, efetivando o descadastro exclusivamente no `POST` (`application/x-www-form-urlencoded` e JSON).
- **P0-2 / P2**: `CRON_SECRET` ajustado para `.min(8)` em `env.ts`, priorização de bônus não resgatados no quick-check global, aviso no toggle de WhatsApp/SMS em `/perfil` e atualização de `Stack-e-Ambientes.md`.

## 2026-12-13 — Hardening Completo Pós-Regressão (P0 + P1 + P2) (`fix/hardening-notificacoes-captacao`)
- **Segurança & Privacidade (P0)**:
  - Bloqueado sequestro de `contact_email` via CPF (`requestEmailOtp`/`verifyEmailOtp` retornam HTTP `409` caso já exista e-mail verificado diferente ou `authUserId`).
  - Lock atômico `.for("update")` + filtro `tenant_id` no OTP (impede replay cross-tenant), inserções idempotentes `onConflictDoNothing` em `resolveOrCreateCustomerInTx`, trava anti-review-bombing (1 avaliação/CPF/24h por tenant) e remoção de `maskedEmail`/`maskedPhone` dos endpoints públicos de `quick-check` (além de sincronização de `contact_email` no signup).
- **Confiabilidade, LGPD & Performance (P1/P2)**:
  - `EmailChannel` com mapeamento exato por índice (`sendConsumerNotificationBatchDetailed`) e `OutboxService` com atualização em lote via `jsonb_to_recordset` (fim do N+1 de `UPDATE`s) + `AbortSignal.timeout(10s)` nos adaptadores Meta Cloud API e Zenvia.
  - Descadastro LGPD 1-clique assinado por HMAC-SHA256 (`GET/POST /public/notificacoes/unsubscribe`, `unsubscribe-token.ts`) para leads sem senha, toggle real de revogação WhatsApp/SMS em `/perfil`, roteamento de e-mails transacionais pelo Outbox, `OTP_SECRET`/`CRON_SECRET` validados em `env.ts` e workflow `.github/workflows/cron.yml`.
- **QA**: `backend npm run check` (19/19 suítes, 63/63 testes com `http-routes-hardening.test.ts` via `app.inject`) e `frontend pnpm check` aprovados.

## 2026-12-13 — Etapa 2: Arquitetura Outbox Multi-Canal (`feat/notificacoes-outbox-multicanal`)
- **Banco & RLS (`0009_add_notification_outbox.sql`)**: Criada tabela `notification_outbox` com RLS ativo, índice parcial único em `dedupe_key` e índice composto `(status, next_attempt_at)`.
- **Adaptadores Oficiais (`backend/src/infra/notifications/channels/`)**: Criada interface `INotificationChannel` com `EmailChannel` (Resend Batch), `WhatsAppCloudChannel` (exclusivamente **Meta Cloud API** oficial via templates aprovados) e `SmsChannel` (Zenvia v2 com normalizador GSM-7 `normalizeSmsTextGsm7` de 160 chars). Variáveis opcionais adicionadas em `env.ts` e `.env.example`.
- **Worker Concorrente (`outbox.service.ts` + `/webhooks/cron/process-outbox`)**: Consome lotes com `FOR UPDATE SKIP LOCKED`, recuperação de locks órfãos, backoff exponencial (`1m -> 5m -> 15m -> 60m -> dead_letter`) e integração direta em `sendCampaign`.
- **QA**: Testes unitários (`notification-channels.test.ts`), testes de integração com concorrência real (`notification-outbox.test.ts`) e `npm run check` completo (18/18 suítes, 59/59 testes passando).

## 2026-12-13 — Etapa 1: Captação de Leads Sem Atrito, Bônus Configuráveis e QR/NFC (`feat/captura-leads-bonus`)
- **Banco & RLS (`0008_add_lead_capture_and_bonus.sql`)**: Adicionadas colunas `contact_email`, `email_verified_at`, `phone_verified_at`, `email_opt_in`, `whatsapp_opt_in`, `whatsapp_opt_in_at`, `sms_opt_in` em `consumer_profiles`, coluna `source` em `transactions` e 4 novas tabelas com RLS (`tenant_bonus_settings`, `customer_bonus_claims`, `contact_verifications`, `tenant_reviews`).
- **Backend (`backend/src/modules/captacao/`)**: Verificação rápida de e-mail via OTP 6 dígitos no Resend (`otp.ts`, sem senha), cadastro de WhatsApp com opt-in LGPD + trava contra sobrescrita não autenticada (HTTP 409), avaliação 1–5 estrelas QR/NFC com cooldown configurável e trava opcional de 1ª compra (`requirePurchaseBeforeBonus`), além de métricas de alcance por canal (`reach`) e suporte a `contact_email` em campanhas.
- **Frontend (`frontend/src/features/captacao/`)**: Nova aba `Captação & Bônus` em `/admin/configuracoes` com gerador/download de QR Code + link NFC e lista de avaliações, barra de alcance por canal em `/admin/notificacoes`, card pós-consulta no `<QuickCheckPanel />` e página pública mobile-first `/fidelidade/[slug]/avaliar`.
- **QA**: Testes unitários (`captacao-otp.test.ts`), testes de integração no Supabase (`captacao-bonus.test.ts`), `npm run check` (52/52 testes), `pnpm check` (27 rotas) e QA ao vivo no navegador validados.

## 2026-12-13 — Validação E2E de Notificações (Resend Batch + CTE) & Plano de Captação/Outbox
- **Otimizações e Validações em `feat/notificacoes-personalizadas`**:
  - Aplicada migration `0007_add_notifications_system.sql` diretamente no Supabase com verificação de RLS ativo nas 4 tabelas.
  - Refatorado `getSegmentStats` para uma única consulta SQL com **CTE** e envio em massa migrado para `resend.batch.send` (chunks de até 100 destinatários).
  - Validado envio real de e-mail via Resend (`no-reply@usepontus.com.br`) com entrega confirmada pelo usuário e suítes completas passando (`backend`: 14/14 suítes / 43 testes; `frontend`: `pnpm check` com 26 rotas).
- **Documentação adicionada**: Criada nota [[02-Infra-e-Integracoes/WhatsApp-SMS-e-Captacao-Leads]] consolidando arquitetura de captação sem atrito, Meta Cloud API oficial e fila Outbox multicanal.

## 2026-11-25 — Sistema de Notificações Personalizadas (`feat/notificacoes-personalizadas`)
- **Arquitetura implementada**:
  - **Banco & RLS**: 4 novas tabelas em `schema.ts` + migration `backend/drizzle/0007_add_notifications_system.sql` (`tenant_notification_settings`, `consumer_notification_preferences`, `notification_campaigns`, `notifications` com `dedupe_key` idempotente e RLS habilitado).
  - **Backend (`backend/src/modules/notificacoes/`)**: motor seguro de variáveis (`{{nome}}`, `{{pontos}}`, `{{saldo}}`, `{{moeda}}`, `{{restaurante}}`, `{{premio}}`, `{{dias}}`), template HTML oficial Pontus no Resend (`notification.ts`), rotas B2B (`/notificacoes/*`) com anti-spam (5 campanhas/24h) + envio de e-mail teste (`/notificacoes/teste-email`), rotas B2C (`/consumer/notificacoes/*`), gatilhos assíncronos em `transacoes` e `resgates`, e webhook de cron `/webhooks/cron/notify-expiring`.
  - **Frontend (`frontend/src/features/notificacoes/`)**: página `/admin/notificacoes` (Automáticas & Templates + Campanhas Segmentadas com prévia ao vivo), sininho `<ConsumerNotificationBell />` no header do consumidor e card funcional `<ConsumerPreferencesCard />` em `/perfil` (LGPD).

## 2026-11-24 — Revisão de Segurança (`security/revisao-seguranca`)
- **Auditoria completa** de SQL Injection, XSS/HTML Injection, Open Redirect, IDOR, Mass Assignment, CORS, Rate Limiting e Security Headers.
- **Correções aplicadas**:
  - **Open Redirect bloqueado** em `frontend/src/app/auth/callback/route.ts` via `sanitizeRedirectPath` (rejeita `//evil.com`, `@evil.com` e URLs externas).
  - **Security Headers OWASP** adicionados em `frontend/next.config.mjs` (removido `Access-Control-Allow-Origin: *` das páginas; adicionados `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `HSTS`).
  - **CORS endurecido** em `backend/src/config/cors.ts` com parse `new URL(origin)`, exigindo `https:` para `*.usepontus.com.br` e restringindo `localhost` a `NODE_ENV !== "production"`.
  - **HTML Injection bloqueado** no template de convite (`backend/src/infra/email/templates/invitation.ts`).
  - **Protocolo `javascript:` bloqueado** com `safeHttpUrlSchema` (`backend/src/shared/validators/url.ts`) aplicado a `logoUrl`, `socialLinks.*` e `recompensas.imageUrl`, além de `escapeLikePattern` na busca de auditoria.
  - **Convites endurecidos** (`auth.routes.ts`): validação UUID no `:token`, verificação obrigatória de expiração no `/accept`, comparação case-insensitive de e-mail e execução dentro de `db.transaction`.
  - **Rotas públicas e equipe blindadas**: rate limit rígido (`5–20 req/min`) em `/public/consumer/*`, remoção de `admin.listUsers()` sem paginação em `public.routes.ts` e `usuarios.service.ts`, remoção de vazamento de `error.message` em 500s (`public.routes.ts`, `dashboard.controller.ts`), `crypto.timingSafeEqual` no `CRON_SECRET`, proteção contra auto-exclusão/auto-desativação de admin e remoção de `novato` das rotas operacionais.
  - **Testes unitários** de segurança adicionados em `backend/tests/unit/security-validators.test.ts`.
  - **Ajustes pós-regressão ao vivo**: ativado `trustProxy: true` no Fastify (`app.ts`) para IP real atrás de Cloudflare + Render, adicionado `.nullable()` em `logoUrl`/`socialLinks`, corrigido *hydration mismatch* de `domains.ts` (SSR vs Client) e corrigido link `/painel` em `footer.tsx` (`DOMAINS.landing`).

## 2026-11-24 — Regressão Completa, Correções de Frontend/CI e Limpeza do Repositório
- **O que foi feito**:
  - Rodada completa de regressão (`typecheck`, `lint`, `build`) em `backend/` e `frontend/`.
  - **Frontend**: Corrigidos **12 erros de ESLint**, incluindo um bug real de `react-hooks/rules-of-hooks` (`useBillingState` chamado após early return em `assinatura-view.tsx`), funções declaradas após `useEffect` (`convites/aceitar/page.tsx`, `checkout-success-modal.tsx`, `trial-onboarding-modal.tsx`) e aspas não escapadas em JSX (`painel/[slug]/page.tsx`, `programa-fidelidade-tab.tsx`).
  - **CI (`.github/workflows/ci.yml`)**: Job `frontend-check` atualizado de `pnpm build` para `pnpm check` (`typecheck && lint && build`).
  - **Configuração & Docs**: `backend/.env.example` atualizado (`RESEND_API_KEY` adicionada, variáveis obsoletas `ESSENCIAL` removidas) e `README.md` atualizado (logo corrigida, Stripe/Billing marcados como concluídos, link para `brain/`).
  - **Limpeza**: Removidos 14 arquivos `.md`/`.txt` legados da raiz (já consolidados no Vault `brain/`), 5 scripts soltos em `backend/src/` (`advance-time.ts`, `list_tables.ts`, `reset-full.ts`, `reset.ts`, `wipe.ts`) e `backend/result.json`.

## 2026-11-23 — Criação do Cérebro no Obsidian (`brain/`) e Auditoria Inicial
- **Contexto**: Retomada do projeto Pontus (`usepontus.com.br`) com foco em organização de contexto para IA, novas features e preparação comercial.
- **O que foi feito**:
  - Varredura completa do monorepo (`frontend/`, `backend/`, `render.yaml`, `storage-rls.sql`, `usepontus.com.br.txt`).
  - Criação do Vault do Obsidian dentro do repositório em `brain/` com índice MOC (`00-INDEX.md`) e 11 notas temáticas cobrindo Arquitetura, DNS/Cloudflare, Supabase, Stripe, Resend, Tags/SEO, Regras FIFO de Fidelidade, Auth B2B/B2C, Identidade Visual oficial e Dívidas Técnicas.
  - Criação do arquivo `AGENTS.md` na raiz do repositório para orientar agentes de IA a consultarem `brain/00-INDEX.md` antes de qualquer tarefa.
  - Atualização do `.gitignore` para ignorar estados de janela locais do Obsidian (`brain/.obsidian/workspace*.json` e `cache`).
