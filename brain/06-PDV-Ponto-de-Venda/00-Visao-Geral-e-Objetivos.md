---
title: PDV Pontus — Visão Geral, Objetivos e Índice Mestre (MOC)
tags:
  - pontus
  - pdv
  - moc
  - estrategia
  - arquitetura
updated: 2026-12-26
summary: Documento mestre (MOC) do planejamento estratégico, operacional, técnico, fiscal e comercial do Ponto de Venda (PDV) da Pontus, consolidando e reconciliando os 6 agentes especialistas.
---

# 🏪 PDV Pontus — Visão Geral e Objetivos (MOC)

Relacionado: [[00-INDEX]] | [[04-Produto-e-Design/Identidade-Visual-e-UI]] | [[04-Produto-e-Design/Roadmap-e-Ideias-Futuras]] | [[03-Regras-de-Negocio/Cashback-e-Integracao-Fidelidade]] | [[02-Infra-e-Integracoes/Stripe-Billing-e-Planos]]

> [!IMPORTANT] Status do Projeto — MVP Implementado em `feat/ponto-de-venda` (P0/P1/P2 Resolvidos & Rodada 1 QA Aprovada)
> O MVP (Etapa 0 + Etapa 1) teve os **19 P0 / 32 P1 / 16 grupos P2** resolvidos e validados na **Rodada 1 do Live Browser QA** (`c4a618d`, onde também foram corrigidos o preflight CORS de `X-Terminal-Id`/`Idempotency-Key` e o listener de erro do `pg.Pool`). A documentação completa dos testes e da **Rodada 2 adversarial (caminhos não-felizes & UX)** está em [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/QA-Ao-Vivo-PDV-MVP-Casos-e-Execucoes]]. `Ambiente-DEV` e `main` permanecem em `69e8005` até autorização de merge. Ver também [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/Auditoria-Regressao-PDV-MVP]] e [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/Decisoes-Arquiteturais-ADRs]].

> [!NOTE] Convenção de Rigor em Toda a Documentação do PDV
> - **`[FATO VERIFICADO]`**: Comprovado diretamente no código-fonte da Pontus, legislação oficial (SEFAZ/CONFAZ/LGPD/CTN/CLT/PAT) ou páginas oficiais públicas 2025/2026.
> - **`[ESTIMATIVA]`**: Modelagem financeira/técnica transparente sujeita a validação em piloto ou negociação B2B.
> - **`[HIPÓTESE]`**: Tese comercial ou de produto a ser validada com restaurantes reais antes de escala.
> - **`[DECISÃO]`**: Diretriz arquitetural/estratégica reconciliada entre os 6 agentes especialistas.

---

## 1. Tese de Produto — *"O Primeiro PDV de Recorrência do Brasil"*

A Pontus já resolveu, em produção (`69e8005`), **Fidelidade por Pontos**, **Cashback Closed-Loop** (4 modos), **Captação de Leads sem Atrito (QR/NFC + OTP)** e **Notificações Outbox Multicanal**. Porém, quando o restaurante usa um PDV externo desconectado da Pontus, ocorre a **dor fatal da sexta-feira à noite**: o operador precisa fechar a conta no PDV e **redigitar CPF + valor** em outra aba/tablet. Na fila cheia, ele para de oferecer fidelidade.

**Posicionamento proprietário:**
> *"O único PDV que já nasce com Fidelidade e Cashback no mesmo clique: você fecha a conta, emite o cupom e garante a próxima visita do cliente — agnóstico de maquininha e com 0% de comissão."*

### Os 4 Pilares Estratégicos Reconciliados
1. **Zero Duplo Lançamento (Killer Feature):** Venda, pagamento misto, resgate de cashback/pontos (com travas anti-corrente FIFO), acúmulo e auditoria ocorrem na **mesma tela (< 5 segundos)** e na **mesma transação ACID** via `external_order_ref`.
2. **Agnóstico de Hardware e de Adquirente:** Roda em qualquer computador/tablet/celular existente. O lojista mantém total liberdade para negociar taxas MDR com Stone, Rede, Cielo, PagBank ou Pix direto — sem lock-in de hardware descartável (Toast/Clover) e **sem entregar a base do salão ao iFood** (*Maquinona iFood Pago*).
3. **Arquitetura Evolutiva Sem Retrabalho:**
   - **MVP:** Next.js PWA (`/pdv/*`, `/kds/*`) + `Pontus Print Bridge` leve (Rust/Go) para impressão térmica RAW/TCP 9100 + gaveta RJ11.
   - **V1.0:** Mesma UI React/TS empacotada em **Tauri v2** (~12 MB via WebView2) para o caixa (SQLite offline imune à limpeza de cache + balança serial + TEF + assinatura A1 local `tpEmis=9`), enquanto garçons permanecem no PWA mobile.
4. **Unit Economics Saudável (Escada Good / Better / Best):** PDV **não** entra no plano de R$ 99/mês (margem bruta seria **-44,3%** com NFC-e!). A escada oficial proposta é `Fidelidade` **R$ 99** | `Pontus PDV` **R$ 189** | `Pontus Completo` **R$ 299** (+ add-ons cirúrgicos), com *grandfathering* total aos clientes atuais.

---

## 2. Mapa Completo desta Documentação (24 Notas Conectadas)

| Bloco | Nota | Conteúdo Principal |
| :--- | :--- | :--- |
| **Visão** | [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | Este índice mestre (MOC), tese, reconciliação multiagente e resumo executivo. |
| **01 · Mercado** | [[06-PDV-Ponto-de-Venda/01-Pesquisa-de-Mercado/Empresas-e-Concorrentes]] | Análise factual de 10 players BR (Saipos, Consumer, Goomer, Anota AI, GrandChef, KCMS, PagVendas, Stone/Ton, Bling/Omie, iFood) + 5 globais (Toast, Square, Lightspeed, Clover, TouchBistro). |
| **01 · Mercado** | [[06-PDV-Ponto-de-Venda/01-Pesquisa-de-Mercado/Benchmarking-e-Oportunidades]] | Matriz comparativa dos 15 players, *Whitespace* defensável e Anti-Escopo obrigatório do Dia 1. |
| **01 · Mercado** | [[06-PDV-Ponto-de-Venda/01-Pesquisa-de-Mercado/Estudos-de-Caso-e-Reclamacoes]] | Dores reais (Reclame Aqui, G2, Capterra, Trustpilot, Reddit) + cases Square Loyalty, Toast, TouchBistro e ameaça Maquinona iFood Pago. |
| **02 · Operação** | [[06-PDV-Ponto-de-Venda/02-Funcionamento-PDV/Operacao-Comercial-e-Fluxos-de-Venda]] | Fluxos reais de Balcão/QSR, Mesas, Comandas, Takeout, Delivery e dores críticas de sexta à noite. |
| **02 · Operação** | [[06-PDV-Ponto-de-Venda/02-Funcionamento-PDV/Gestao-de-Caixa-e-Antifraude]] | Ciclo de turno desacoplado de mesas abertas, Fechamento Cego, CLT Art. 2º, 7 fraudes internas + defesas e 7 relatórios essenciais. |
| **02 · Operação** | [[06-PDV-Ponto-de-Venda/02-Funcionamento-PDV/Catalogo-Pedidos-e-Cozinha]] | Modificadores, combos, pizza meio-a-meio (PROCON/CDC), pesáveis EAN-13 `2`, modo "86", praças e KDS vs impressora térmica. |
| **02 · Operação** | [[06-PDV-Ponto-de-Venda/02-Funcionamento-PDV/Pagamentos-Descontos-e-Estornos]] | Split multi-tender, troco, PAT (VR/VA vs álcool), Lei da Gorjeta 13.419/2017, alçadas e estorno 4 vias (regra 30 min SEFAZ). |
| **03 · Arquitetura** | [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Arquitetura-Geral-e-Auditoria-Pontus]] | Auditoria real do codebase (`file:line`), 12 gaps P0/P1/P2, topologia modular Fastify e isolamento `pdv_enabled = false`. |
| **03 · Arquitetura** | [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Banco-de-Dados-e-Integridade]] | Diagrama ER, Migration `0012`, 21 tabelas PDV em centavos/`quantity_millis`, RLS, hierarquia de locks, idempotência e estorno atômico. |
| **03 · Arquitetura** | [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Backend-Frontend-e-Integracoes]] | Contratos dos 7 módulos + `PdvLoyaltyBridge`, Supabase Realtime Broadcast (não `postgres_changes`), IndexedDB/offline e `middleware.ts`. |
| **03 · Arquitetura** | [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Seguranca-LGPD-e-Escalabilidade]] | RLS real `pontus_app`, JWKS local, Envelope Encryption A1, LGPD Art. 16 I vs CTN 5 anos + WORM, Render HA/PITR e 4 estágios de escala. |
| **04 · UI/UX** | [[06-PDV-Ponto-de-Venda/04-UI-e-UX/Fluxos-Wireframes-e-Telas]] | Paleta Pontus + Dark Mode, `(pdv)/pdv/layout.tsx` (`PdvTopBar` 48px), fluxos Mermaid e wireframes ASCII das 7 telas. |
| **04 · UI/UX** | [[06-PDV-Ponto-de-Venda/04-UI-e-UX/Perfis-Atalhos-e-Ergonomia]] | Perfis/PIN sem trocar sessão, atalhos `F2–F10`, scanner HID `< 35ms`, SLAs de clique/tempo, estados de rede e Poka-Yoke. |
| **05 · Infra/Fiscal** | [[06-PDV-Ponto-de-Venda/05-Dispositivos-e-Infra/Web-vs-Desktop-vs-Hibrido]] | Comparativo A vs B vs C1-QZ vs C1-Bridge vs C2 Tauri v2, conflito WebUSB Windows, SmartScreen/Azure Signing e plano em 3 fases. |
| **05 · Infra/Fiscal** | [[06-PDV-Ponto-de-Venda/05-Dispositivos-e-Infra/Impressoras-Perifericos-e-Offline]] | Impressoras BR, ESC/POS RAW + TCP 9100, gaveta RJ11, balanças EAN-13/serial, POS vs Cloud REST vs TEF, matriz offline e Client Outbox. |
| **05 · Infra/Fiscal** | [[06-PDV-Ponto-de-Venda/05-Dispositivos-e-Infra/Compliance-Fiscal-Brasil]] | Fim SAT-SP e MFE-CE (01/01/2026), exceção SC PAF-NFC-e, TEF↔NFC-e (RS/MT/PE/MG), fim Nuvem Fiscal, IBS/CBS e provedores flat/CNPJ. |
| **06 · Comercial** | [[06-PDV-Ponto-de-Venda/06-Modelo-Comercial/Precificacao-e-Unit-Economics]] | Bug `R$ 139,90` na Landing, benchmarks BR, 4 modelos de cobrança, tabela de margem bruta, taxas Stripe BR e break-even. |
| **06 · Comercial** | [[06-PDV-Ponto-de-Venda/06-Modelo-Comercial/Planos-Stripe-e-Go-To-Market]] | Tabela de planos e add-ons, grandfathering, refatoração Stripe multi-item/Grace Period, copy Landing e GTM em 3 ondas. |
| **07 · Roadmap** | [[06-PDV-Ponto-de-Venda/07-Roadmap/Roadmap-MVP-V1-e-Evolucoes]] | Etapas 0, 1 (MVP), 2 (V1.0) e 3 (ERP/Futuro) com dependências, riscos, critérios de saída e plano de QA/carga. |
| **08 · Governança** | [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/Riscos-Tecnicos-e-Comerciais]] | Matriz consolidada de riscos técnicos, fiscais, operacionais e comerciais com severidade e mitigações. |
| **08 · Governança** | [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/Decisoes-Arquiteturais-ADRs]] | As **10 ADRs reconciliadas (`ADR-01` a `ADR-10`)** + lista de decisões abertas para aprovação do fundador. |
| **08 · Governança** | [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/Auditoria-Regressao-PDV-MVP]] | Auditoria linha a linha multiagente do MVP (`feat/ponto-de-venda`): **19 P0 / 32 P1 / 16 P2**, plano de correção em 3 ondas e 12 lições aprendidas. |
| **08 · Governança** | [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/QA-Ao-Vivo-PDV-MVP-Casos-e-Execucoes]] | Playbook e evidências do QA Ao Vivo (**Rodada 1** caminho feliz + bugs `c4a618d`, e **Rodada 2** adversarial/UX). |
| **09 · Fontes** | [[06-PDV-Ponto-de-Venda/09-Referencias-e-Fontes]] | Índice consolidado de todas as URLs oficiais, normas legais e arquivos do repositório inspecionados. |

---

## 3. Reconciliação Multiagente (Divergências Resolvidas)

O planejamento foi executado por **6 agentes especialistas em paralelo** e consolidado sem contradições internas:

| Divergência Encontrada Entre Agentes | Resolução Canônica Adotada (Ver [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/Decisoes-Arquiteturais-ADRs]]) |
| :--- | :--- |
| **Emissor Fiscal:** Agente 2 citou *SAT-SP* e *Nuvem Fiscal*; Agente 6 recomendou *Focus NFe Growth*; Agente 5 provou que cobrança por documento destrói a margem de restaurante. | **`ADR-05`:** SAT-SP e MFE-CE **extintos em 01/01/2026**; **Nuvem Fiscal encerrada em 31/07/2026** (eliminada). Adotar `FiscalProviderPort` com provedor **flat por CNPJ** (`Brasil NFe` R$ 49,90/CNPJ na validação V1.0, evoluindo para contrato B2B `PlugNotas/NeverStop` ~R$ 20–40/CNPJ na escala). **Jamais** prometer NFC-e ilimitada em API tarifada por nota. |
| **Papéis (`role`):** Agente 1 propôs `'caixa'`; Agentes 2 e 4 propuseram manter `'operador'` como caixa. | **`ADR-06`:** Manter **`'operador'`** (100% retrocompatível com `tenant_users` e `auth.routes`) e adicionar `'gerente'`, `'garcom'` e `'cozinha'` (mantendo `'admin'` e `'novato'`). Atualizar `PlanLimitService` para contabilizar todos os papéis operacionais. |
| **Rotas Frontend:** Agente 1 sugeriu `/admin/pdv`; Agente 4 propôs `(pdv)/pdv/layout.tsx` fora da sidebar. | **`ADR-04`:** Operação em tela cheia usa `/pdv/*` e `/kds/*` via Route Group `(pdv)/pdv/layout.tsx` (`h-dvh`, `PdvTopBar` 48px) com `middleware.ts` atualizado. Retaguarda (cardápio, regras fiscais, relatórios gerenciais) fica em `/admin/pdv/*` (com botão **Abrir PDV** na sidebar). |
| **Plataforma Desktop vs Web:** Agente 2 sugeriu QZ Tray; Agente 6 detalhou custo anual do QZ Tray vs Rust/Tauri v2. | **`ADR-03`:** MVP em Web/PWA + `Pontus Print Bridge` (Rust/Go, zero licença recorrente; QZ Tray apenas se quiser acelerar 60 dias sabendo do custo US\$ 749–3.499/ano). V1.0 evolui para **Tauri v2** no caixa + PWA no garçom. |
| **Política de Inadimplência (`past_due`):** Agente 1 propôs *Closing-Only Mode* imediato; Agente 5 propôs *Grace Period* 5–7d. | **`ADR-07`:** **Duas camadas de proteção:** (1) **Grace Period de 5–7 dias** sem travar vendas (banner apenas para `admin`/`gerente`); (2) vencida a carência, **Closing-Only Mode** (permite receber mesas já abertas e fechar turno atual, bloqueando apenas novas vendas/abertura de turno). |
| **Escopo MVP vs V1.0:** Pizza meio-a-meio e divisão por item. | **MVP enxuto** (balcão rápido, mesas essenciais, divisão igualitária/valor, modificadores, EAN-13 `2`, KDS web, impressão browser + Print Bridge). **V1.0** recebe fracionados 2–4 sabores, combos avançados, divisão por item, balança serial, Tauri v2, Pix dinâmico/TEF e NFC-e. |

---

## 4. Resumo das 6 Frentes (Visão Relâmpago)

- **Mercado (Agente 3):** Gap claro entre ERPs/PDVs caros e sem fidelidade (R\$ 200–400+/mês + Fidelimax/Donuz à parte), SmartPOS com lock-in (PagVendas/Stone/Maquinona iFood Pago) e apps QR que não substituem o caixa (Goomer).
- **Operação (Agente 2):** O coração do food service brasileiro é **velocidade de balcão (< 10s)**, **mesas desacopladas do turno de caixa**, **Fechamento Cego**, **modificadores/praças**, **conformidade PAT/Lei da Gorjeta/PROCON** e **zero duplo lançamento**.
- **Arquitetura (Agente 1):** O codebase já tem **centavos inteiros/bps**, **`external_order_ref`**, **outbox `SKIP LOCKED`** e **Stripe idempotente** — mas possui **6 gaps P0** que precisam ser fechados antes do 1º restaurante em produção (destaque: RLS real `pontus_app`, JWKS local, `*InTx`, RBAC/PIN, Billing multi-item e Realtime Broadcast).
- **UI/UX (Agente 4):** Visual verde/laranja oficial Pontus adaptado com **Dark Mode operacional obrigatório**, alvos `>= 48x48px`, `tabular-nums`, atalhos `F2–F10`, scanner HID transparente (`< 35ms`) e venda simples em **`<= 4 cliques / < 8s`**.
- **Infra, Dispositivos & Fiscal (Agente 6):** SAT-SP e MFE-CE morreram em 01/01/2026; SC exige PAF-NFC-e; RS/MT exigem TEF↔NFC-e; Nuvem Fiscal encerrou em 31/07/2026; LGPD Art. 16, I preserva XMLs por 5 anos (bucket WORM separado do PITR); Render Starter (SPOF) deve evoluir para 2 instâncias Standard + Worker.
- **Produto & Comercial (Agente 5):** Correção imediata da divergência `R$ 139,90` na Landing vs `R$ 99,00` na Stripe; escada **R\$ 99 / R\$ 189 / R\$ 299** mantendo **40%–64% de margem bruta** e ponto de equilíbrio enxuto em **~50 clientes pagantes** (MRR ~R\$ 9.000).
