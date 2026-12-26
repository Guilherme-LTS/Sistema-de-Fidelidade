---
title: PDV — Segurança, RLS Real, LGPD, Disponibilidade e Escalabilidade
tags:
  - pontus
  - pdv
  - seguranca
  - lgpd
  - escalabilidade
  - rls
updated: 2026-12-26
summary: Ativação de RLS real (pontus_app), JWT local via JWKS, Envelope Encryption para certificado A1, conflito LGPD Art. 16 I vs CTN 5 anos (WORM), Render HA + Supabase PITR e roadmap de escala em 4 estágios.
---

# 🔐 Segurança, LGPD, Disponibilidade e Escalabilidade (`ADR-10`)

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Arquitetura-Geral-e-Auditoria-Pontus]] | [[06-PDV-Ponto-de-Venda/05-Dispositivos-e-Infra/Compliance-Fiscal-Brasil]] | [[05-Operacao/Dividas-Tecnicas-e-Auditorias]]

---

## 1. Endurecimento Obrigatório de Segurança

### 1.1 Migração para RLS Real (`APP_DATABASE_URL` + role `pontus_app`)
Hoje `db.ts:9-22` tem fallback silencioso `env.APP_DATABASE_URL || env.DATABASE_URL` (role `postgres`, `rolbypassrls = true`) e `withTenantTransaction` tem **0 callers**.
1. Criar role `pontus_app` (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`) com privilégios estritos (sem `UPDATE`/`DELETE` em ledgers/auditoria).
2. Aplicar `ENABLE/FORCE ROW LEVEL SECURITY` nas tabelas existentes e nas 21 novas tabelas PDV.
3. Remover o fallback silencioso para `DATABASE_URL` quando `NODE_ENV === "production"`.
4. Adicionar **teste real no CI** (`npm run check`) conectando como `pontus_app`, setando Tenant A e provando que ler/atualizar Tenant B retorna **`0 rows` mesmo sem cláusula `WHERE`**.
*(Nota: `set_config(..., true)` é transacional — funciona corretamente no Supavisor Transaction Pooler porta `6543`.)*

### 1.2 Autenticação Rápida: JWT Local via JWKS (`jose`)
Substituir `supabaseAuthGateway.getUser(token)` em `require-auth.ts:50` por verificação criptográfica local via JWKS + cache LRU de **30s** para `tenant_users`/entitlements (invalidado em mudança de permissão/assinatura). **Resultado:** latência cai de ~80–150ms para **`< 2ms`** e elimina dependência síncrona do Auth API no pico.

### 1.3 Certificado Digital A1 (`.pfx`) & Auditoria Imutável
- **Minimização (padrão):** enviar `.pfx` + senha direto ao cofre da API fiscal via TLS e **não** persistir cópia descriptografável no banco.
- **Quando armazenado (multi-provedor / renovação):** **Envelope Encryption (AES-256-GCM + AWS/GCP KMS `sa-east-1`)** com `DEK` única por certificado e `AAD = tenant_id + certificate_id` (impede troca entre tenants). *Não depender de `pgsodium` direto* (em depreciação no Supabase).
- **No terminal offline (Tauri/Bridge):** Windows DPAPI / Credential Manager (`keyring` em Rust).
- **Auditoria imutável (`audit_logs` + `order_events`):** sem `UPDATE`/`DELETE` para `pontus_app`; evoluir na V1.0 para *hash chain* (`prev_hash` + `SHA-256`).

---

## 2. Conflito LGPD vs. Retenção Fiscal (5 Anos) `[FATO VERIFICADO]`

- **Base legal:** **Art. 16, inciso I da LGPD (Lei nº 13.709/2018)** autoriza manter dados pessoais após término do tratamento para cumprimento de obrigação legal/regulatória — prevalecendo sobre pedido de exclusão (Art. 18).
- **Prazo:** **5 anos** (CTN Arts. 173–174 + Ajuste SINIEF 19/2016) — recomendado **5 anos + ano corrente (~6 anos)**.
- **Arquitetura obrigatória:**
  1. Segregar estritamente **CRM/Fidelidade** (`consumer_profiles`, `customers`, `notifications`) de **Documentos Fiscais** (`fiscal_documents` + XMLs).
  2. Em pedido de exclusão LGPD: **anonimizar/remover** perfil de CRM/marketing, mantendo XMLs fiscais isolados com `retention_reason = 'LEGAL_OBLIGATION_FISCAL_5Y'` (proibido usar para marketing!).
  3. **Storage WORM:** como o **Supabase PITR NÃO faz backup do Supabase Storage**, gravar XMLs em bucket **AWS S3 / Cloudflare R2 (`sa-east-1`) com versionamento + Object Lock (WORM)** e replicação cross-region.

---

## 3. Disponibilidade, Failover e Escalabilidade em 4 Estágios

### Mudanças de Infraestrutura para Produção PDV `[FATO VERIFICADO / ESTIMATIVA]`
- **Fim do SPOF no Render:** migrar `render.yaml` de `starter` (\$7, 512MB, 1 instância) para **Workspace Pro (\$25) + mínimo 2 instâncias Standard (`1c-2g`, \$25 cada, `sao-paulo`) + 1 Background Worker** dedicado ao `domain_outbox` (poll 2–5s).
- **Supabase Pro (\$25) + PITR 7 dias (\$100):** rollback ao segundo para erro humano/migration defeituosa.
- **Backend `app.ts`:**
  - Dividir `/health` em `/health/live` (processo vivo) e `/health/ready` (`SELECT 1` com timeout 2s).
  - Plugar **Redis (Upstash / Render Key-Value)** no `@fastify/rate-limit` (obrigatório com ≥2 instâncias) e segmentar tiers: **`1200 req/min` por `tenant:terminal`** em `/pdv/*`, `300 req/min` em `/admin/*`, `100 req/min` em rotas públicas.
  - Pool PG (`db.ts`): `max: 15`, `idleTimeoutMillis: 30_000`, `connectionTimeoutMillis: 5_000`, `statement_timeout: 10_000` (pool único de app; `DATABASE_URL` só para migrations/crons).
- **Observabilidade:** Sentry (web + backend + Tauri), monitor externo (Better Stack/UptimeRobot) a cada 30s em `/health/ready`, Status Page (`status.usepontus.com.br`) e alerta crítico se qualquer nota em contingência (`tpEmis=9`) passar de **12h** sem transmissão.

| Estágio | Porte | Arquitetura de Infraestrutura |
| :--- | :--- | :--- |
| **Estágio 0** | Pré-1º tenant PDV | RLS real (`pontus_app`), JWKS local, `pg.Pool` tuned, Rate Limit por terminal, Grace Mode no `requireSubscription`. |
| **Estágio 1** | 1–50 lojas PDV | Render Pro (2x Standard + Worker) + Supabase Pro/PITR + Realtime Broadcast + R2/S3 WORM + Redis rate-limit. |
| **Estágio 2** | 50–300 lojas | Entidade `organizations` (`tenants.organization_id`), cardápio mestre + overrides por loja, cashback cross-store opcional, cache compartilhado em Redis. |
| **Estágio 3** | 300–2.000+ lojas | Particionamento mensal (`RANGE created_at`) em `orders`, `order_items`, `order_events`, `sale_payments`, `cash_movements`, `cashback_ledger`, `domain_outbox`; Read Replica (`READ_DATABASE_URL`) para BI/DRE mantendo checkout **`P95 < 50ms`**; extração eventual do `fiscal-gateway`. |
