---
title: PDV — Backend, Frontend, Realtime e Contrato Offline-First
tags:
  - pontus
  - pdv
  - backend
  - frontend
  - realtime
  - offline
updated: 2026-12-26
summary: Estrutura de diretórios backend, ponte PdvLoyaltyBridge (*InTx), Supabase Realtime Broadcast com catch-up cursor, estado frontend (TanStack Query/Zustand/IndexedDB) e ajustes em apiRequest e middleware.ts.
---

# ⚙️ Backend, Frontend, Realtime e Integrações

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Arquitetura-Geral-e-Auditoria-Pontus]] | [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Banco-de-Dados-e-Integridade]] | [[06-PDV-Ponto-de-Venda/05-Dispositivos-e-Infra/Impressoras-Perifericos-e-Offline]]

---

## 1. Módulos Fastify (`backend/src/modules/`)

- **`modules/entitlements/`**: resolve `pdv_core`, `pdv_tables_kds`, `pdv_fiscal_nfce`, `max_terminals`, `max_operators` a partir de `tenant_entitlements` (separado das feature flags em `tenants`). Middleware `requireEntitlement(feature)` retorna **`403 PLAN_UPGRADE_REQUIRED`**.
- **`modules/pdv/catalog/`**: categorias, produtos, modificadores, atributos fiscais e `reserveStockInTx` / `restoreStockInTx`.
- **`modules/pdv/cash-register/`**: `pos_terminals`, turnos, Fechamento Cego, `assertOpenShiftAndLockInTx`, `appendCashMovementInTx`.
- **`modules/pdv/tables/`**: áreas, mesas, comandas, transferência, junção e divisão de conta.
- **`modules/pdv/orders/`**: **Agregado Raiz** — criação, snapshot de itens, envio ao KDS, descontos, `checkoutOrder` e `cancelOrRefundOrder`.
- **`modules/pdv/payments/`**: `sale_payments` append-only (split multi-meio), troco, Pix/TEF assíncrono e `sale_refunds`.
- **`modules/pdv/kds/`**: estações, geração de tickets por categoria, `queued → in_progress → ready → bumped`, recall e SLA.
- **`modules/pdv/fiscal-gateway/`**: porta `IFiscalProvider` / `FiscalProviderPort` com adaptadores para provedor **flat/CNPJ** (`Brasil NFe` / `PlugNotas`), criptografia de CSC/A1, emissão assíncrona via `domain_outbox` e janela de 30 min SEFAZ.
- **`modules/pdv/bridges/pdv-loyalty.bridge.ts`**: **única ponte** entre PDV e `cashback` / `transacoes` / `clientes`.

### Refatoração Mínima Exigida no Core Existente
- Extrair `processOrderInTx(tx, input)`, `reverseCreditLotInTx` e `reverseRedemptionInTx` em `cashback.service.ts` (o método público atual abre `withTenantTransaction` e delega).
- Extrair `lancarPontosInTx(tx, input)` e criar `reverseTransactionInTx` em `transacoes.service.ts`.
- Corrigir `resgates.service.ts:52` para calcular saldo **dentro de `tx`**.
- **Regra de ouro fiscal:** NFC-e **nunca** é chamada dentro do `db.transaction` de checkout! O checkout commita em **`< 50ms`** com `fiscal_documents.status = 'queued'` + `domain_outbox`; o worker emite em 1–3s e notifica o terminal via Broadcast.

---

## 2. Tempo Real: Supabase Realtime Broadcast (`ADR-09`)

| Critério | Custom WS no Fastify | SSE + `LISTEN/NOTIFY` | **Supabase Realtime Broadcast (ESCOLHIDO)** |
| :--- | :--- | :--- | :--- |
| **Render HA / Stateless** | Ruim (estado em RAM, exige Redis) | Quebra no Pooler `6543` | **Excelente** (API 100% stateless) |
| **Carga no PostgreSQL** | Zero | Média/Alta | **Zero** (não usa WAL/CDC!) |
| **Dependências novas** | `@fastify/websocket` + Redis | Plugin SSE + pool `5432` | **Zero** (`@supabase/supabase-js` já instalado) |
| **Latência ponta-a-ponta** | ~30ms | ~50–100ms | **~40–80ms** (`sa-east-1`) |

> [!WARNING] Armadilha Evitada: NÃO Usar `postgres_changes`
> O `postgres_changes` (CDC) processa WAL em single-thread e avalia RLS por subscriber, degradando sob carga. Usaremos **Broadcast pós-commit** em canais privados por tenant:
> - `pdv:tenant:{tenantId}:kds` (`ticket.fired`, `ticket.status_changed`, `ticket.canceled`)
> - `pdv:tenant:{tenantId}:tables` (`table.updated`, `order.updated`, `product.availability_changed`)
> - `pdv:tenant:{tenantId}:shift:{terminalId}` (`shift.opened`, `shift.closed`, `pix.confirmed`, `fiscal.authorized`)
>
> **Catch-up Cursor:** todo evento carrega `{ eventSeq, entityId, version, emittedAt }`. Ao reconectar (`online`, `visibilitychange`), o cliente executa `GET /pdv/sync/delta?since={lastSyncedAt}` para garantir zero comanda perdida.

---

## 3. Estado Frontend, Contrato Offline & Hardening de Rotas

### Camadas de Estado (`frontend/src/features/pdv/`)
- **TanStack Query v5:** verdade do servidor (mesas, KDS, turno ativo).
- **Store local (Zustand/Reducer):** carrinho em montagem (`< 50ms`, zero rede).
- **IndexedDB (`pontus_pdv_db` no MVP → SQLite nativo no Tauri v2 na V1.0):** `catalog_snapshot` (com `catalogVersion`), `pending_ops` (FIFO durável) e `terminal_context`.

```ts
export interface OfflineQueuedOp {
  opId: string;                 // UUIDv7 == header Idempotency-Key
  tenantId: string;
  terminalId: string;
  cashShiftId: string;
  opType: "COUNTER_SALE_COMMIT" | "CASH_MOVEMENT" | "LOYALTY_EARN";
  baseCatalogVersion: number;
  payload: Record<string, unknown>;
  createdAtClient: string;      // ISO-8601
  retryCount: number;
  status: "queued" | "syncing" | "synced" | "conflict" | "failed";
  lastHttpStatus?: number;
  lastError?: string;
}
```

### Ajustes Obrigatórios em `apiRequest` e `middleware.ts` (`ADR-04`)
1. **`frontend/src/lib/api/client.ts`:** adicionar headers `Idempotency-Key`, `X-Terminal-Id` e `X-Operator-Token`. **Remover hard redirect cego em `401`** nas rotas `/pdv/*` e `/kds/*`: tentar 1 `refreshSession()` silencioso; se falha de rede/offline, manter o caixa operando localmente protegido pelo PIN em vez de jogar para `/login`.
2. **`frontend/src/middleware.ts` (e futura migração p/ `proxy.ts`):** incluir **`/pdv/:path*`** e **`/kds/:path*`** em `isMerchantB2BRoute` e `matcher` para preservar o isolamento `app.usepontus.com.br` vs `www.usepontus.com.br`.
3. **Rotas Admin de Retaguarda:** cardápio, regras fiscais, mesas admin e relatórios gerenciais permanecem sob **`/admin/pdv/*`** (dentro da Sidebar existente).
