---
title: PDV — Decisões Arquiteturais (ADRs 01–10) e Decisões Abertas
tags:
  - pontus
  - pdv
  - adr
  - decisoes
  - arquitetura
updated: 2026-12-26
summary: Registro canônico das 10 ADRs reconciliadas entre os 6 agentes especialistas e lista numerada de decisões abertas que precisam da aprovação do fundador antes de iniciar o código.
---

# 🏛️ Decisões Arquiteturais (ADRs) e Aprovações Pendentes

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/07-Roadmap/Roadmap-MVP-V1-e-Evolucoes]] | [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/Riscos-Tecnicos-e-Comerciais]]

---

## 1. Registro Canônico das 10 ADRs Reconciliadas

| ADR | Decisão Consolidada | Alternativas Descartadas | Consequência Principal |
| :--- | :--- | :--- | :--- |
| **ADR-01** | **Monolito Modular Fastify + `tenants.pdv_enabled = false`** (7 módulos sob `modules/pdv/` + `entitlements` + `PdvLoyaltyBridge` `*InTx`). | Microsserviços prematuros; acoplamento direto nas tabelas de fidelidade. | Zero regressão p/ tenants atuais; ACID real no checkout/estorno. |
| **ADR-02** | **Inteiros (centavos BRL / `bps` / `quantity_millis`), ordem fixa de `FOR UPDATE`, `version` otimista, `Idempotency-Key` + `append-only`.** | `numeric`/float; overwrite de estoque; locks sem ordem. | Zero erro de arredondamento, zero deadlock e trilha financeira auditável. |
| **ADR-03** | **MVP: Web/PWA + `Pontus Print Bridge` (Rust/Go) → V1.0: `Tauri v2` (Caixa) + PWA (Garçom) → Futuro: SmartPOS Android.** | Desktop separado (2 codebases); WebUSB/Zadig; Electron (~150 MB). | Uma única UI React/TS; impressão RAW/TCP 9100; instalador ~12 MB e A1 offline na V1.0. |
| **ADR-04** | **Full-screen `(pdv)/pdv/layout.tsx` (`/pdv/*`, `/kds/*`) + Back-office `/admin/pdv/*` + `middleware.ts` atualizado.** | Montar PDV dentro da Sidebar de `256px`. | Ganha ~25% largura útil em `1366x768`, zero clique acidental no admin e Dark Mode nativo. |
| **ADR-05** | **`FiscalProviderPort` + provedor flat/CNPJ (`Brasil NFe` PoC → `PlugNotas/NeverStop` escala); emissão sempre assíncrona via `domain_outbox`.** | Motor SEFAZ próprio; SAT-SP/MFE-CE (extintos 01/01/2026); **Nuvem Fiscal (encerrada 31/07/2026)**; NFC-e ilimitada em API por nota. | Protege margem bruta e mantém independência de fornecedor; SC bloqueado até PAF-NFC-e. |
| **ADR-06** | **Roles retrocompatíveis:** `'admin' \| 'gerente' \| 'operador' \| 'garcom' \| 'cozinha' \| 'novato'` + `pin_hash` + `max_discount_bps`. | Substituir `'operador'` por `'caixa'` (quebraria tenants/testes). | Compatibilidade total + contagem correta em `PlanLimitService`. |
| **ADR-07** | **Escada R\$ 99 / R\$ 189 / R\$ 299 + Add-ons (`+R$ 79` fiscal, `+R$ 39` terminal) + Grandfathering + `tenant_subscription_items` + `tenant_feature_trials` + Grace Period 5–7d + Closing-Only Mode.** | Incluir PDV em R\$ 99 (-44,3% margem!); cobrança por pedido; bloqueio `402` imediato no pico. | Margem bruta 40%–64%, proteção de caixa ao vivo e preservação de XMLs por 5 anos. |
| **ADR-08** | **Regras de negócio BR seguras por padrão:** cashback = `vDesc` (`discount`), gorjeta 10% opcional/fora da base Pontus, pizza meio-a-meio proporcional (PROCON), PAT VR/VA segregado. | Cashback na gaveta; maior valor como default; cobrar gorjeta na base Pontus. | Compliance trabalhista/tributário/consumerista sem engessar quem precisa configurar. |
| **ADR-09** | **Supabase Realtime Broadcast pós-commit + catch-up `GET /pdv/sync/delta`; Offline-First pragmático (bloqueia resgate/Pix/TEF offline).** | `postgres_changes` (gargalo WAL/RLS); Custom WS em RAM no Render; resgate offline. | Escala barata, latência ~40–80ms e zero *double-spend* no ledger FIFO. |
| **ADR-10** | **Hardening Pré-PDV:** RLS real (`pontus_app`), JWT local JWKS (`jose`), A1 Envelope Encryption/KMS, LGPD Art. 16 I + S3/R2 WORM, Render HA (2x Standard + Worker), PITR, Redis rate-limit, `/health/ready`. | Seguir com `DATABASE_URL` bypassando RLS e Render Starter SPOF. | Base robusta para transações financeiras e documentos fiscais reais. |

---

## 2. Decisões Abertas Que Exigem Aprovação do Fundador (Antes do Código!)

> [!IMPORTANT] Checklist para Liberar a Etapa 0 e Etapa 1
> Nenhuma linha de código será escrita até que o fundador valide/ajuste estes 8 pontos:

1. **Aprovação da Escada de Preços e Add-ons:** confirma `Fidelidade` **R\$ 99** \| `Pontus PDV` **R\$ 189** \| `Pontus Completo` **R\$ 299** (anual ~16% off) + Fiscal **+R\$ 79** + Terminal **+R\$ 39** + Implantação VIP **R\$ 297**? *(E confirma política de Grandfathering aos pagantes atuais?)*
2. **Correção Imediata da Landing (`www.usepontus.com.br`):** aprova alinhar `R$ 139,90` → preços oficiais da Stripe e substituir o depoimento *placeholder* (já ou junto com a Etapa 0)?
3. **Recorte de Escopo do MVP:** aprova focar o MVP em **Balcão Rápido + Mesas Essenciais + Caixa Cego + KDS Web + Fidelidade/Cashback nativo + Não-Fiscal (MEI/controle interno)**, deixando **NFC-e, Tauri v2, Pizza fracionada e TEF** para a V1.0?
4. **Impressão Térmica no MVP:** prefere construir o **`Pontus Print Bridge` enxuto em Rust/Go** desde o início (zero licença recorrente) OU usar **QZ Tray** provisoriamente para validar em campo mais rápido? *(Ou começar apenas com `window.print` 80mm no Beta Fechado?)*
5. **Estratégia Fiscal na V1.0:** aprova realizar PoC técnica com **`Brasil NFe` (R\$ 49,90 flat/CNPJ)** e solicitar proposta B2B da **`PlugNotas / TecnoSpeed`** (*NeverStop* local), descartando definitivamente a Nuvem Fiscal e evitando API por nota em planos ilimitados?
6. **Estados Foco do Lançamento Comercial:** confirma **não** ofertar PDV fiscal em **SC** (PAF-NFC-e) e **RS/MT** (TEF obrigatório) até a conclusão da V1.0/TEF?
7. **Padrões Jurídicos/Contábeis Default (`ADR-08`):** confirma (a) excluir taxa de 10% e frete da base de pontos/cashback por padrão; (b) cashback como desconto incondicional (`vDesc`) na NFC-e; (c) pizza meio-a-meio com média proporcional como default?
8. **Lojas-Piloto (Onda 1 — Beta Fechado):** já existem 1 a 3 estabelecimentos próximos (ex.: operação da sua tia / parceiros) prontos para testar o MVP real no balcão?
