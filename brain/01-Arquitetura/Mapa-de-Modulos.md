---
title: Mapa de Módulos (Backend e Frontend)
tags:
  - pontus
  - arquitetura
  - modulos
updated: 2026-12-26
summary: Localização exata de cada módulo e responsabilidade no backend Fastify e no frontend Next.js.
---

# 🗂️ Mapa de Módulos (Backend e Frontend)

Relacionado: [[00-INDEX]] | [[01-Arquitetura/Stack-e-Ambientes]]

## 1. Backend (`backend/src/`)

### Infraestrutura (`backend/src/infra/`)
- `auth/supabase-auth.gateway.ts`: Validação de JWT (`getUser`), login para verificação de senha (`verifyPassword`), criação/atualização/deleção de usuários via `SUPABASE_SECRET_KEY`.
- `database/db.ts`: Instâncias Drizzle `db` (`DATABASE_URL`) e `appDb` (`APP_DATABASE_URL`).
- `database/rls.ts`: Helper `withTenantTransaction` que injeta `request.jwt.claims` e `app.current_tenant`.
- `database/schema.ts`: Definição de todas as 28 tabelas e relações do Drizzle ORM.
- `email/email.service.ts` + `templates/`: Singleton do Resend para envio de convites (`invitation.ts`), notificações/batch (`notification.ts`) e código OTP sem senha (`otp.ts`).
- `notifications/channels/`: Adaptadores multi-canal desacoplados (`channel.interface.ts`, `email.channel.ts`, `whatsapp-cloud.channel.ts` oficial Meta Cloud API, `sms.channel.ts` Zenvia GSM-7).
- `storage/storage.gateway.ts`: Upload de imagens (`upsert: true`) para buckets do Supabase Storage.

### Middlewares e Helpers Compartilhados (`backend/src/shared/`)
- `security/require-auth.ts`: Autentica lojista/equipe (`tenant_users`) ou usuário `novato` com convite pendente (inclui flags `pdvEnabled`, `defaultServiceFeeBps`, `pastDueSince`, `maxDiscountBps`, `hasPin`).
- `security/require-consumer-auth.ts`: Autentica consumidor final (não exige vínculo em `tenant_users`).
- `security/require-role.ts`: Restringe acesso por role (`TeamRole` em `security/roles.ts`: `admin`, `gerente`, `operador`, `garcom`, `cozinha`, `novato`).
- `security/require-entitlement.ts`: Bloqueia rotas `/pdv/*` com `403 PDV_MODULE_DISABLED` quando `pdv_enabled !== true`.
- `security/pin.ts`: Hash/verificação de PIN operacional 4–6 dígitos (`scryptSync` + `timingSafeEqual`) para troca rápida e aprovação gerencial (`verifySupervisorPin` / `verifyOperatorPin`).
- `security/require-subscription.ts`: Bloqueia mutações com **HTTP 402** após expiração do **Grace Period de 5 dias** em `past_due`; exporta `requireSubscriptionOrClosingOnly` para permitir fechar mesas/turnos abertos mesmo vencido.
- `validators/cpf.ts`: Limpeza e validação matemática de dígitos verificadores de CPF.
- `audit.service.ts`: Helper `logAuditEvent` para gravar na tabela `audit_logs`.

### Módulos de Domínio (`backend/src/modules/`)
| Módulo | Prefixo HTTP | Responsabilidade Principal |
| :--- | :--- | :--- |
| `auth` | `/auth` | `/me` (dados do usuário + limites do plano + lazy init do Stripe Customer), `/change-password`, `/profile`, registro de tenant e aceite de convites. |
| `billing` | `/billing` | Checkout Stripe (`/checkout`), sincronização (`/sync-checkout`), portal de faturamento (`/portal`), troca/cancelamento/retomada de plano e webhook (`/webhook`). |
| `clientes` | `/clientes` | Busca por CPF (local no tenant e global em `consumer_profiles`), cadastro com aceite LGPD, consulta de saldo e extrato. |
| `transacoes` | `/transacoes` | Lançamento de pontos por CPF + valor gasto em R$, cálculo de conversão, carência e expiração. |
| `recompensas` | `/recompensas` | CRUD de prêmios do restaurante + upload de imagem no bucket `tenant-rewards`. |
| `resgates` | `/resgates` | Resgate de prêmio por CPF com lock `FOR UPDATE` no cliente e dedução **FIFO** nas transações. |
| `configuracoes` | `/configuracoes` | Dados do restaurante, logo (`tenant-logos`), regras de pontos (`pointsConversionReal`, carência, validade, `pointName`), **feature flags de módulos (`/modulos`)**, horário de funcionamento e links sociais. |
| `cashback` | `/cashback` | Subledger closed-loop em centavos BRL/bps (`cashback.calculator.ts`): config, consulta de carteira, PIN OTP opcional, pedido híbrido ACID (`/orders` com FIFO + `FOR UPDATE` + idempotência), extrato, métricas ROI (`/metrics`), estorno de lote/resgate e ajuste manual. |
| `usuarios` | `/usuarios` | Gestão de equipe (`tenant_users`) e envio/revogação de convites (`invitations`), respeitando limite de operadores do plano (`PlanLimitService`). |
| `dashboard` | `/dashboard` | KPIs do restaurante, gráficos de pontuação/resgates, top clientes e atividades recentes. |
| `auditoria` | `/auditoria` | Listagem paginada e filtrada de `audit_logs` do tenant. |
| `consumer` | `/consumer` | Portal autenticado do consumidor final (`/dashboard` multi-restaurantes, `/profile`, `/tenant/:slug`). |
| `public` | `/public` | Consulta pública de pontos/extrato por CPF e dados públicos de parceiros. |
| `notificacoes` | `/notificacoes`, `/consumer/notificacoes` | Central B2B de notificações automáticas e campanhas segmentadas via Outbox Transacional (`outbox.service.ts`), métricas de alcance por canal, preferências B2C (LGPD), sininho e gatilhos em transações/resgates. |
| `captacao` | `/captacao`, `/public/captacao` | Regras configuráveis de bônus por restaurante, verificação rápida de e-mail por OTP 6 dígitos (sem senha), captação WhatsApp com opt-in LGPD e avaliações 1–5 estrelas QR/NFC com cooldown. |
| `cron` | `/webhooks/cron` | Webhooks protegidos por `CRON_SECRET` para expirar pontos vencidos (`/expire`), lembrar pontos a vencer (`/notify-expiring`) e drenar a fila multicanal (`/process-outbox`) via `SKIP LOCKED`. |
| `pdv` | `/pdv` | **Ponto de Venda (MVP Não-Fiscal)**: `pdv.calculator.ts` (centavos/`quantity_millis`/EAN-13 `2`), `realtime.broadcaster.ts` (Supabase Broadcast), `catalog` (Modo 86), `cash-register` (Fechamento Cego/PIN), `tables`, `kds`, `bridges/pdv-loyalty.bridge.ts` (`*InTx`), `orders` (checkout ACID multi-tender + idempotência + estorno 4 vias + `/sync/delta`) e `reports` (5 relatórios). |

---

## 2. Frontend (`frontend/src/`)

### Grupos de Rotas (`frontend/src/app/`)
- `(public)/`: Landing page (`www.usepontus.com.br`), página pública do estabelecimento (`/fidelidade/[slug]`) e avaliação QR/NFC na mesa (`/fidelidade/[slug]/avaliar`).
- `(auth)/`: Telas de autenticação B2B (`/login`, `/cadastro`, `/alterar-senha`, `/confirmacao-pendente`, `/convites`).
- `(admin)/admin/`: Painel B2B do restaurante (`dashboard`, `clientes`, `fidelidade`, `cashback`, `recompensas`, `notificacoes`, `configuracoes`, `assinatura`, `auditoria`, `equipe`, `perfil`, `pdv/cardapio`, `pdv/mesas`, `pdv/relatorios`).
- `(pdv)/`: Operação PDV e KDS em tela cheia (`h-dvh`, `PdvTopBar` 48px, Dark Mode, offline IndexedDB): `/pdv`, `/pdv/mesas`, `/pdv/historico` e `/kds`.
- `(consumer)/`: Portal B2C do consumidor final (`/acesso`, `/painel`, `/perfil`).

### Features (`frontend/src/features/`)
Organizadas de forma espelhada aos módulos do backend (`assinatura`, `auditoria`, `auth`, `captacao`, `cashback`, `clientes`, `configuracoes`, `consumer`, `dashboard`, `fidelidade`, `notificacoes`, `pdv` [`admin/`, `pos/`, `lib/`], `perfil`, `public`, `recompensas`, `resgates`, `usuarios`), contendo componentes de UI, hooks de query/mutation e serviços de chamada à API (`*.api.ts`).
