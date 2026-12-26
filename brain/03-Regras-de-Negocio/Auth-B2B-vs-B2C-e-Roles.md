---
title: Autenticação B2B vs B2C, Perfis e Permissões (Roles)
tags:
  - pontus
  - regras-de-negocio
  - auth
  - roles
  - b2b
  - b2c
updated: 2026-12-26
summary: Separação entre autenticação de lojistas (B2B) e consumidores (B2C), papéis de equipe e regras de bloqueio por assinatura.
---

# 🔐 Autenticação B2B vs B2C, Perfis e Permissões (Roles)

Relacionado: [[00-INDEX]] | [[01-Arquitetura/Dominios-DNS-e-Roteamento]] | [[02-Infra-e-Integracoes/Supabase-DB-RLS-Storage]]

## 1. Dois Contextos de Autenticação no Mesmo Supabase Auth

Tanto os usuários de restaurantes (B2B) quanto os consumidores finais (B2C) autenticam no **Supabase Auth** (`auth.users`), mas são separados lógica e arquiteturalmente:

| Dimensão | Contexto B2B (Restaurante / Equipe) | Contexto B2C (Consumidor Final) |
| :--- | :--- | :--- |
| **Subdomínio em Produção** | `app.usepontus.com.br` | `www.usepontus.com.br` |
| **Tabela de Perfil** | `tenant_users` (`user_id` → `auth.users.id`) | `consumer_profiles` (`auth_user_id` → `auth.users.id`) |
| **Middleware no Backend** | `requireAuth` (`request.user`) | `requireConsumerAuth` (`request.consumer`) |
| **Rotas de Frontend** | `/login`, `/cadastro`, `/admin/*` | `/acesso`, `/painel`, `/perfil` |
| **Guard no Frontend** | `AuthProvider` (acoplado às rotas B2B) | `ConsumerAuthGuard` (no layout `(consumer)`) |

> **⚠️ Regra Crítica de Sessão no Frontend (registrada em `task.md`)**:
> - O `AuthProvider` B2B **não** deve envolver rotas globais fora do escopo administrativo, para não deslogar sessões de consumidor.
> - No login do consumidor (`consumer-auth-form.tsx`), sempre executar `supabase.auth.signOut()` explícito antes de injetar a nova sessão (`setSession`) e limpar o cache do React Query (`removeQueries`) para evitar *race conditions* entre sessões antigas e novas.

---

## 2. Roles B2B (`tenant_users.role` — `TeamRole`)

O middleware `requireRole([...])` controla o que cada membro da equipe pode fazer (CHECK constraint `tenant_users_role_check` atualizada na migration `0014` para substituir a legada `funcionarios_role_check`):

1. **`admin` (Proprietário / Administrador)**: acesso total (`/admin/*`, `/pdv/*`, `/kds`), assinatura Stripe, equipe, auditoria e configurações.
2. **`gerente` (Gerente de Loja — novo no PDV)**: acesso operacional completo (`/pdv/*`, `/kds`, `/admin/pdv/*`, `/admin/dashboard`), aprova sangrias/cancelamentos/estornos/descontos acima da alçada via **PIN 4–6 dígitos** (`scryptSync` + `timingSafeEqual` em `pin_hash varchar(255)`). Não altera assinatura Stripe nem exclui `admin`.
3. **`operador` (Operador de Caixa / Balcão)**: pontos, resgates, cashback, frente de caixa, próprio turno (Fechamento Cego) e abertura de mesas. Contabilizado no limite de equipe (`OPERATIONAL_ROLES`).
4. **`garcom` (Garçom Mobile — novo no PDV)**: `/pdv/mesas` e lançamento de rodadas; bloqueado em `/admin/*` e no fechamento financeiro padrão.
5. **`cozinha` (Monitor KDS — novo no PDV)**: `/kds` e pausa rápida (Modo 86); bloqueado em caixa, faturamento e `/admin/*`.
6. **`novato` (Estado transitório)**: autenticado sem vínculo ativo em `tenant_users`; acessa apenas `/auth/invitations*`, `/auth/me` e `/auth/tenants`.

> **Troca e Aprovação por PIN sem Derrubar Sessão:** `PUT /auth/pin`, `PUT /usuarios/:id/pin` e `POST /auth/verify-pin` permitem troca rápida (`Alt+L`) e aprovação gerencial (`verifySupervisorPin`) no terminal compartilhado, gravando `operator_id` + `supervisor_id` na auditoria.

---

## 3. Bloqueio por Inadimplência, Grace Period & Closing-Only Mode (`requireSubscription`)

- **Leituras (`GET`)**: sempre liberadas.
- **Grace Period de 5 dias (`past_due_since`)**: quando `subscriptionStatus === "past_due"` com `past_due_since` dentro de 5 dias, mutações seguem liberadas (evita travar o caixa no pico!), exibindo banner âmbar apenas para `admin`/`gerente`.
- **Closing-Only Mode (`requireSubscriptionOrClosingOnly`)**: após vencer o trial ou a carência de 5 dias, novas vendas/pedidos retornam **`HTTP 402`**, mas **fechar mesas já abertas e encerrar turnos em andamento** continua permitido.
