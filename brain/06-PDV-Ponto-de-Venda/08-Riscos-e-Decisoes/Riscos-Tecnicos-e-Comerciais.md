---
title: PDV — Matriz de Riscos Técnicos, Fiscais, Operacionais e Comerciais
tags:
  - pontus
  - pdv
  - riscos
  - governanca
  - seguranca
updated: 2026-12-26
summary: Matriz consolidada de riscos técnicos, fiscais, operacionais e comerciais do Pontus PDV com severidade, gatilho de alerta e plano concreto de mitigação.
---

# ⚠️ Riscos Técnicos, Fiscais, Operacionais e Comerciais

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/Decisoes-Arquiteturais-ADRs]] | [[06-PDV-Ponto-de-Venda/05-Dispositivos-e-Infra/Compliance-Fiscal-Brasil]] | [[06-PDV-Ponto-de-Venda/06-Modelo-Comercial/Precificacao-e-Unit-Economics]]

---

## 1. Matriz Consolidada de Riscos

| ID | Categoria | Risco Identificado | Sev. | Prob. | Sinal de Alerta | Mitigação Concreta |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| **R-01** | **Técnico / Seg.** | Vazamento cross-tenant por ausência de RLS real (`DATABASE_URL` bypassa RLS) | 🔴 Crítico | Média | Query nova sem `WHERE tenant_id` | Ativar `pontus_app` (`NOBYPASSRLS`) em `APP_DATABASE_URL`, remover fallback em prod e rodar teste de isolamento no CI (Etapa 0). |
| **R-02** | **Operacional** | Queda do PDV na sexta/sábado à noite (SPOF Render Starter / Wi-Fi instável) | 🔴 Crítico | Alta | `5xx`/timeout ou perda de comanda | Render Pro (2 instâncias Standard + Worker), Broadcast com catch-up cursor, fila offline IndexedDB → SQLite/Tauri v2 na V1.0. |
| **R-03** | **Comercial** | Travar caixa ao vivo em falha de cartão (`past_due` → `402` imediato) | 🔴 Crítico | Alta | Reclamação/churn instantâneo | **Grace Period de 5–7 dias** + **Closing-Only Mode** (nunca impedir fechamento de mesas/turno abertos). |
| **R-04** | **Financeiro / Fiscal** | Estouro de margem com API fiscal cobrada por documento (ex.: Focus NFe) | 🔴 Crítico | Alta | Custo fiscal > R\$ 50/loja/mês | **Proibir** NFC-e ilimitada em API por nota. Usar `FiscalProviderPort` flat/CNPJ (`Brasil NFe` PoC / `PlugNotas` B2B) e plano ≥ R\$ 268–299. |
| **R-05** | **Fiscal / Legal** | Vender PDV fiscal em **SC** (PAF-NFC-e) ou **RS/MT** (TEF obrigatório) sem compliance | 🔴 Crítico | Média | Rejeição/autuação SEFAZ no cliente | Bloquear onboarding fiscal em SC até LCL; sinalizar/bloquear RS e MT até integração TEF/SmartPOS (`tpIntegra=1`). |
| **R-06** | **Comercial** | Explosão do custo de suporte (almoço, jantar, sáb–dom) | 🔴 Crítico | Alta | >3 tickets/loja/mês no pico | Precificação com suporte embutido (R\$ 189/299), self-onboarding + vídeos 60s, Implantação VIP opcional (R\$ 297) e contratação escalonada em 30/80 lojas. |
| **R-07** | **Financeiro** | *Double-spend* de cashback/pontos em operação offline | 🟠 Alto | Média | Saldo negativo ou crédito duplicado | Bloquear explicitamente resgate offline na UI; apenas acúmulo (*earn*) enfileirado com UUIDv7 + `Idempotency-Key`. |
| **R-08** | **Técnico** | Eviction de dados offline (Safari ITP 7d / usuário limpar cache Chrome) | 🟠 Alto | Média | Venda local sumiu antes do sync | `navigator.storage.persist()` + instruir PWA no MVP; **SQLite nativo no Tauri v2** na V1.0 para o caixa. |
| **R-09** | **Fiscal** | Perda de XMLs fiscais (obrigação legal de 5 anos — CTN) | 🟠 Alto | Baixa | Falta de backup do Storage | Storage dedicado **S3/R2 WORM (Object Lock)** separado do Supabase PITR + exportação `.zip` mensal. |
| **R-10** | **Técnico** | Conflito driver WebUSB vs Windows Print Spooler (`usbprint.sys`) | 🟠 Alto | Alta | Impressora para fora do browser | **Não** usar WebUSB/Zadig; usar Spooler RAW (`winspool.drv`) + TCP `9100` via `Pontus Print Bridge` / `Tauri v2`. |
| **R-11** | **Produto** | *Feature creep* de ERP ("cadê iFood, SPED, folha, ficha técnica?") | 🟠 Alto | Alta | Backlog infla >6 meses sem lançar | Qualificação rígida de ICP (balcão/salão enxuto 1–3 caixas) + Anti-Escopo explícito na Landing. |
| **R-12** | **Comercial** | Ciclo de venda longo (3x–5x maior que Fidelidade) & ameaça Maquinona iFood Pago | 🟡 Médio | Alta | Baixa conversão tráfego frio | Estratégia Cavalo de Troia (`Fidelidade` R\$ 99 → Trial PDV 14d in-app) + discurso de soberania de dados (Anti-iFood) + canal Contadores. |
| **R-13** | **Trabalhista / Legal** | Passivo por desconto de quebra de caixa (CLT Art. 2º), gorjeta (13.419/17), PAT ou pizza maior valor | 🟡 Médio | Média | Reclamação trabalhista/PROCON | Login/PIN individual, Fechamento Cego, 10% opcional/fora da base Pontus, pizza proporcional default e aviso PAT VR/VA. |
| **R-14** | **Comercial** | Divergência atual `R$ 139,90` (Landing) vs `R$ 99,00` (Stripe) | 🟡 Médio | Alta | Perda de conversão / desconfiança | Corrigir `frontend/src/app/(public)/page.tsx` imediatamente na Etapa 0. |
| **R-15** | **Operacional** | Dependência de fornecedor fiscal único (ex.: lição do fim da Nuvem Fiscal em jul/2026) | 🟡 Médio | Média | Mudança de preço / encerramento | Abstração `FiscalProviderPort` + guarda própria dos XMLs em bucket WORM Pontus (nunca depender só do storage do emissor!). |
