---
title: Log de Sessões e Decisões
tags:
  - pontus
  - operacao
  - changelog
updated: 2026-12-28
summary: Registro cronológico enxuto do que foi feito em cada sessão de desenvolvimento com IA.
---

# 📓 Log de Sessões e Decisões

Relacionado: [[00-INDEX]]

> **Instrução para IA:** Ao finalizar uma implementação relevante, adicione uma entrada curta no topo desta lista com data, resumo do que mudou e arquivos principais afetados.

---

## 2026-12-28 — Captação com respostas neutras e consentimento explícito
- `captacao.service.ts`: mesma resposta para qualquer CPF (código por e-mail, telefone e avaliação) e consentimento LGPD obrigatório em todas; envio do código em segundo plano.
- Telas: caixa de autorização no e-mail, caixa separada e opcional para SMS e avisos que valem para todos os casos (`quick-contact-capture-card.tsx`, `nfc-review-form.tsx`).
- Produção conferida: nenhum cliente com `sms_opt_in` ligado, nada a corrigir nos dados. Sem migration.
- Testes: `cpf-privacy-and-consent.test.ts`, `captacao-bonus.test.ts`.

## 2026-12-28 — Novo cadastro do consumidor em etapas
- Cadastro em etapas com código por e-mail e, para CPF com histórico, confirmação no caixa da loja mais antiga (`consumer-signup.service.ts`, tabela `consumer_signup_requests`, modal em Clientes).
- Gatilho `handle_new_user` deixa de criar ou vincular perfil de consumidor (`0013`). **Migrations 0012 e 0013 escritas, não aplicadas**; ordem em [[05-Operacao/Dividas-Tecnicas-e-Auditorias]].
- Limite de requisições (`@fastify/rate-limit`) voltou a responder `429`; respondia `500`.
- Recuperação de senha passou a responder sempre a mesma mensagem e não altera mais o vínculo do login.
- Testes: `consumer-signup-takeover.test.ts`.

## 2026-12-28 — Privacidade por CPF, consentimento no vínculo e opt-in de SMS
- Consulta pública por CPF sem `hasAuthAccount`/`hasVerifiedEmail`; loja sem vínculo não recebe nome nem e-mail (`clientes.service.ts`, `cashback.service.ts`); PIN de resgate só para clientes da loja.
- Consentimento LGPD obrigatório no primeiro vínculo em `transacoes.service.ts` e `cashback.service.ts`, com ajuste nas telas de lançamento e de cashback.
- `captacao.service.ts` não grava mais `sms_opt_in` quando só WhatsApp foi autorizado.
- `ON CONFLICT` de `customers` passou a citar o predicado do índice parcial (falhava em banco criado por `drizzle-kit push`; em produção há também um índice único não parcial).
- Testes: `cpf-privacy-and-consent.test.ts`.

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
