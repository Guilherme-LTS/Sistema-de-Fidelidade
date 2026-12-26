---
title: PDV — Roadmap de Implementação (Etapa 0, MVP, V1.0 e Evoluções)
tags:
  - pontus
  - pdv
  - roadmap
  - mvp
  - testes
updated: 2026-12-26
summary: Plano de execução em 4 etapas (Etapa 0 Pré-Requisitos, MVP, V1.0 Comercial/Fiscal e Evoluções ERP) com dependências, complexidade, riscos, critérios de saída e plano de QA/carga.
---

# 🗺️ Roadmap de Implementação — MVP, V1.0 e Evoluções

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/Decisoes-Arquiteturais-ADRs]] | [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/Riscos-Tecnicos-e-Comerciais]] | [[04-Produto-e-Design/Roadmap-e-Ideias-Futuras]]

```mermaid
flowchart LR
    E0["Etapa 0: Fundacao & Hardening<br/>(RLS, JWKS, InTx, Billing Multi-Item)"] --> E1["Etapa 1: MVP PDV<br/>(Balcao, Mesas, Caixa, KDS Web,<br/>Pontus Nativo, Print Bridge)"]
    E1 --> BETA["Onda 1: Beta Fechado<br/>(5-10 lojas balcao)"]
    BETA --> E2["Etapa 2: Versao 1.0<br/>(Tauri v2, NFC-e flat/CNPJ,<br/>Pix/TEF, Pizza Split, Balanca)"]
    E2 --> E3["Etapa 3: Evolucoes / ERP<br/>(iFood, Ficha Tecnica/CMV,<br/>SmartPOS, Redes/Multi-Loja)"]
```

---

## Etapa 0 — Fundação & Hardening Obrigatório *(Pré-1º Tenant PDV)*
- **Prioridade:** P0 · **Complexidade:** Média-Alta · **Dependência:** Aprovação das decisões abertas em [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/Decisoes-Arquiteturais-ADRs]].
- **Escopo:**
  1. Corrigir divergência `R$ 139,90` + depoimento *placeholder* em `frontend/src/app/(public)/page.tsx`.
  2. Ativar **RLS real (`pontus_app` em `APP_DATABASE_URL`)** + remover fallback em produção + teste de isolamento no CI.
  3. Migrar `require-auth.ts` para **JWT local JWKS (`jose`)** + tuning de `pg.Pool` (`max: 15`, `statement_timeout: 10s`).
  4. Refatorar core para `*InTx(tx)`: `cashback.service.ts`, `transacoes.service.ts` (`amount_spent_cents`, `status`, `idempotency_key`, estorno), `resgates.service.ts:52` e `audit.service.ts`.
  5. Migration `0012_pdv_foundation_and_entitlements.sql` (`tenants.pdv_enabled`, `roles` + `pin_hash` + `max_discount_bps`, `tenant_subscription_items`, `tenant_entitlements`, `tenant_feature_trials`, `past_due_since`).
  6. Evoluir `PlanLimitService` + `requireEntitlement` (403) + **Grace Period 5–7d + Closing-Only Mode** + atualização de `middleware.ts` (`/pdv/:path*`, `/kds/:path*`).
  7. Infra: `/health/live` + `/health/ready`, rate-limit segmentado (`1200 req/min` por `tenant:terminal`) + Redis preparado.
- **Critério de conclusão:** CI 100% verde (incl. teste real de RLS `pontus_app`), zero regressão em tenants `pdv_enabled = false`, login/cashback/fidelidade intactos.

---

## Etapa 1 — MVP PDV (`Pontus PDV` — Não-Fiscal + Fidelidade/Cashback Nativo)
- **Alvo:** Cafeterias, hamburguerias, lanchonetes, açaíterias, padarias e bares enxutos (MEIs / controle interno) — 1 a 3 caixas.
- **Prioridade:** P0 · **Complexidade:** Alta · **Dependência:** Etapa 0 concluída.
- **Módulos incluídos:**
  1. **Catálogo (`/admin/pdv/cardapio`):** categorias, produtos, grupos de modificadores (obrigatório/opcional), **Pausa Rápida 86** e **parser EAN-13 Prefixo `2`** (balança etiquetadora).
  2. **Caixa (`cash-register`):** abertura, suprimento, sangria (com PIN), troca de turno preservando mesas abertas, **Fechamento Cego** e alerta visual de limite em gaveta.
  3. **Balcão (`/pdv`):** grid `63%/37%`, Dark Mode, atalhos `F2–F10`/`1–6`/`Enter`/`ESC`/`Alt+L`, scanner HID `< 35ms`, senha diária `#001–#999`.
  4. **Mesas/Comandas (`/pdv/mesas`):** mapa visual, rodadas, transferência, junção, pré-conta não-fiscal, toggle 10% (excluído por padrão da base Pontus), divisão igualitária e pagamento parcial por valor.
  5. **Takeout & Delivery Básico:** taxa fixa por tabela de bairros + troco do motoboy.
  6. **Checkout Unificado Pontus:** 4 modos (`Pontos`, `Cashback`, `Híbrido`, `PDV Puro`), split multi-tender, smart cash bills, LGPD 1-toque e estorno 4 vias (`PIN Gerente`).
  7. **Cozinha & Impressão:** praças de preparo, **KDS Web nativo (`/kds`)** via **Supabase Realtime Broadcast** + impressão browser CSS 80mm + abstração `PrintTransport` (`Pontus Print Bridge` Rust/Go para RAW/TCP 9100/RJ11).
  8. **Resiliência Offline Básica:** IndexedDB (`catalog_snapshot` + `pending_ops`) p/ vendas dinheiro/POS avulso + acúmulo enfileirado (bloqueando resgate offline!).
  9. **Relatórios MVP:** Fechamento de caixa, Vendas por hora/canal, Ticket Médio (Pontus vs Avulso), Curva ABC e Exceções antifraude.
- **Critérios de conclusão (SLAs de Aceite):** venda simples **`<= 4 cliques / < 8s`**, venda com CPF+Cashback **`< 12s`**, checkout **`P95 < 100ms`**, Beta Fechado rodando 14 dias em 5–10 lojas sem perda de venda ou divergência de ledger.

---

## Etapa 2 — Versão 1.0 (`Pontus Completo` — Comercial, Hardware & Fiscal)
- **Prioridade:** P1 · **Complexidade:** Alta · **Dependência:** Validação do Beta Fechado + PoC fiscal flat/CNPJ.
- **Escopo:**
  1. **Tauri v2 Desktop** para o caixa (`~12 MB`, SQLite local imune a limpeza de cache, auto-updater + Azure Trusted Signing), mantendo garçom no PWA.
  2. **NFC-e (`Mod. 65`)** via `FiscalProviderPort` + Render Background Worker (`2–5s`) + provedor flat/CNPJ (`Brasil NFe` PoC → `PlugNotas/NeverStop` escala), alertas A1 D-30/D-15/D-7, janela 30 min SEFAZ, NT 2025.001 (QR v3) + NT 2025.002/2026.005 (IBS/CBS), bucket **S3/R2 WORM** (5 anos) + `.zip` mensal p/ contador. *(Bloquear SC até credenciamento PAF-NFC-e.)*
  3. **Pagamentos Integrados:** Pix Dinâmico (webhook baixa automática) + SmartPOS Cloud REST (ex.: Mercado Pago Orders API) + TEF multi-adquirente (**obrigatório p/ RS e MT**).
  4. **Catálogo & Salão Avançados:** Pizza fracionada 2–4 sabores (padrão proporcional PROCON/CDC), combos estruturados, balança serial RS-232, divisão de conta **por item**, Painel TV de senhas, flag PAT (álcool vs VR/VA), taxa delivery por raio km/polígono (`Leaflet`), acerto motoboy e sangria bloqueante.
  5. **Infra HA:** Render Pro (2x Standard + Worker), Supabase Pro + PITR 7d, Sentry + Better Stack + Status Page.
- **Critério de conclusão:** 1º lote de 20–30 lojas pagantes em produção fiscal fora de SC, zero perda de nota em contingência `tpEmis=9` e suporte dentro da margem projetada.

---

## Etapa 3 — Evoluções Futuras / ERP Enxuto (`Pontus Rede`)
- **Prioridade:** P2 · **Complexidade:** Muito Alta.
- **Escopo:**
  1. Integração bidirecional **iFood Merchant API** (Rappi/99Food) + Cardápio Digital Próprio Pontus com cashback nativo.
  2. **Ficha técnica**, baixa de insumos g/ml, importação XML compras (NF-e Mod. 55 / MDe), **CMV Teórico vs Real**, **Matriz BCG** e DRE gerencial (`CMV + Folha ≤ 65%`).
  3. **Multi-loja / Franquias (`organizations`):** cardápio mestre + overrides por unidade, cashback cross-store opcional e dashboard consolidado.
  4. **App SmartPOS Android** embarcado (Stone/PagBank/Cielo LIO/MP) + **PAF-NFC-e / LCL** para liberar **Santa Catarina (SC)**.
  5. Particionamento mensal PostgreSQL + Read Replica (`READ_DATABASE_URL`) para escala 300–2.000+ lojas.

---

## Plano Mínimo de Testes (Obrigatório Antes de Cada Release)
1. **Unitários:** calculadora `quantity_millis`/centavos, troco, split multi-tender, EAN-13 `2`, pizza proporcional/maior valor, teto cashback + gorjeta excluída.
2. **Integração DB (RLS real `pontus_app`):** isolamento cross-tenant sem `WHERE`, concorrência de 2 garçons na mesma mesa (`version`), 2 vendas simultâneas no mesmo turno, idempotência/replay `422`, estorno ACID completo (caixa + cashback clawback + restore `+7d` + pontos + estoque).
3. **Carga:** simular restaurante pico (10 garçons + 3 caixas + 2 KDS = 30–50 req/s no mesmo NAT), provando que rate-limit não bloqueia e checkout mantém `P95 < 100ms`.
4. **Chaos / Offline:** desconectar Wi-Fi durante venda, tentar resgatar cashback (deve bloquear!), reconectar e validar drenagem FIFO sem duplicidade; testar falha de cartão Stripe (`past_due` → Grace Period → Closing-Only Mode).
