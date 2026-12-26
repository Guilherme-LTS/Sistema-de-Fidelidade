---
title: PDV — Benchmarking Comparativo, Whitespace e Anti-Escopo
tags:
  - pontus
  - pdv
  - benchmarking
  - posicionamento
  - estrategia
updated: 2026-12-26
summary: Matriz comparativa consolidada dos 15 concorrentes (BR + Global), definição do whitespace defensável da Pontus e anti-escopo obrigatório do Dia 1.
---

# 📐 Benchmarking Comparativo e Oportunidades (*Whitespace*)

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/01-Pesquisa-de-Mercado/Empresas-e-Concorrentes]] | [[06-PDV-Ponto-de-Venda/06-Modelo-Comercial/Precificacao-e-Unit-Economics]] | [[06-PDV-Ponto-de-Venda/06-Modelo-Comercial/Planos-Stripe-e-Go-To-Market]]

---

## 1. Matriz Comparativa Consolidada (15 Players)

| Player | Plataforma / Dispositivos | Preço Base (Mensal / Anual) | Cobrança Extra / Escala | Offline | Fidelidade / Cashback Nativo | Principal Fraqueza |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| **Saipos (BR)** | Web + App Garçom/KDS | ≥ **R\$ 240,79/mês** *(tabela oculta)* | Add-ons (Bot, KDS, Totem, Multi-CNPJ) | Fraco | Básico (usa terceiro à parte) | Quedas no pico, suporte lento, opaco |
| **Consumer (BR)** | Desktop Windows + Mobile | R\$ 0 / **R\$ 59,90–269,90** *(anual)* | TEF/PDV, Totem, multa 20% | **Sim** | MenuDino/planos altos | UI legada, suporte fds restrito |
| **Goomer (BR)** | Web QR + Tablet + Totem | R\$ 0 / **R\$ 99,90–299,90** *(mensal)* | **+R\$ 70–99,90 QR** + PDV externo | Não | A partir de R\$ 184,90 | Não substitui PDV fiscal (2 contas) |
| **Anota AI (BR)** | Web + Bot WhatsApp | **R\$ 99,99 / 199,99 / 299,99** *(vol.)* | Sobe por pedidos no mensal | Não | **Sim** (cashback + cupons) | Bot instável no pico, cancelamento difícil |
| **GrandChef (BR)** | Desktop Windows + Web Pro | **R\$ 199,90–299,90** *(mensal)* | Hist. NFC-e/terminais | **Sim** | Básico | Curva aprendizado, sync, SEFAZ |
| **KCMS (BR)** | Híbrido + SmartPOS + Kiosk | R\$ 0 / **R\$ 271 / 396 / 772** *(mensal)* | Por POS, users, NFC-e; fds só Pro | **Sim** | Ausente na matriz | Preço explode p/ R\$ 772; sem fidelidade |
| **PagVendas (BR)** | SmartPOS PagBank + Web | **R\$ 0** (≥ R\$ 1k) / **R\$ 29,90** | MDR PagBank + aparelho | Limitado | Básico | Travamentos, dor fiscal, lock-in |
| **Stone / Ton (BR)** | SmartPOS Android | Aparelho + app terceiro | MDR + mensalidade app | Depende | Não nativo | Suporte "fogo cruzado" |
| **Bling / Omie (BR)** | Web ERP | Bling **R\$ 60–1.250**; Omie cotação | Pedidos API / faturamento | Não (Bling) | Inexistente no balcão | Zero ergonomia de restaurante |
| **iFood / Maquinona** | Gestor + SmartPOS Adyen | 12%–23% + 3,2% delivery | MDR + CRM separado | Não | **Sim** (via WhatsApp) | Lock-in e **captura dos dados do salão** |
| **Toast (EUA)** | Hardware Android próprio | \$0 (MDR alto) / **\$69+** | +\$50/term., KDS, Loyalty | Parcial | Add-on pago | Lock-in extremo, fee creep, suporte |
| **Square (EUA)** | iPad / Web / Terminal | **\$0 / \$49 / \$149** | KDS \$20–30, Kiosk \$30–99 | Sim *(risco loja)* | **Incluso no Plus (EUA)** | Bloqueio fundos (90–120d) |
| **Lightspeed (EUA)** | iPad + Web + Pulse | **\$69 / \$189 / \$399** *(anual)* | KDS \$30, API só no \$399 | Sim | Módulos/parceiros | Contratos rígidos, caro p/ SMB |
| **Clover (EUA)** | Hardware Android fechado | **~\$55–115** + hardware | App Market + PCI oculto | Parcial | Apps terceiros | Contratos 36m via ISOs, multas |
| **TouchBistro (EUA)** | iPad + Mac Mini LAN | **\$69 / \$119** *(anual)* | **Add-ons "Get a Quote"** | **Sim** | Add-on opaco | Explosão de fatura, auto-renovação |

---

## 2. O *Whitespace* Defensável da Pontus

O restaurante SMB brasileiro (1–3 caixas) sofre uma **esquizofrenia de ferramentas**:
- **PDVs/ERPs tradicionais** cobram R\$ 200–400+/mês e tratam retenção como acessório fraco (exigindo pagar +R\$ 200–350 em Fidelimax/Donuz = **R\$ 500–600/mês** + dupla digitação).
- **Maquininhas SmartPOS** criam lock-in em adquirente ou — no caso da **Maquinona iFood Pago** — **entregam os clientes presenciais do restaurante ao mesmo marketplace que cobra 15%–26%**.
- **Apps QR** (Goomer) exigem manter um segundo PDV fiscal.

### Os 6 Diferenciais de Ataque (`"O Square Plus da Retenção no Brasil"`)
1. **PDV + Fidelidade + Cashback (4 Modos) na Mesma Tela em `< 5s`:** zero duplo lançamento; `external_order_ref` e transação ACID única.
2. **Agnóstico de Hardware e de Adquirente:** funciona em PC/tablet/celular existente; liberdade total de taxa MDR (Stone, Rede, Cielo, PagBank, Pix direto).
3. **Soberania Real da Base de Clientes (Anti-iFood):** os dados do salão e do balcão pertencem 100% ao restaurante (LGPD), nunca ao marketplace.
4. **Loop Fechado Venda → Captação → Retenção:** une PDV com o módulo já entregue `/fidelidade/[slug]/avaliar` (QR/NFC + bônus configuráveis + Outbox multicanal).
5. **Preço 100% Transparente, Self-Serve e Sem Armadilhas:** tabela aberta na Stripe, zero taxa de implantação obrigatória, zero comissão por pedido, zero multa rescisória oculta e cancelamento 1-clique no portal.
6. **Dashboard de ROI Automático (inspirado no Square Loyalty 360°):** compara faturamento de clientes fidelizados vs. avulsos, multiplicador de cashback e economia vs. 23% do iFood.

---

## 3. Anti-Escopo Obrigatório do Dia 1 (Onde NÃO Competir)

> [!WARNING] Proteção Contra Feature Creep de ERP
> Tentar copiar Saipos, KCMS ou Omie no Dia 1 destrói a simplicidade, estoura o custo de suporte e adia o lançamento em 12+ meses.

| Não Fazer no Dia 1 | Por Que Evitar Agora | Quando / Como Reavaliar |
| :--- | :--- | :--- |
| **ERP Contábil / SPED / Folha / Ponto** | Complexidade trabalhista/fiscal extrema, zero sinergia com recorrência no balcão. | Não é core Pontus; exportar dados/XML para o contador. |
| **Motor Fiscal SEFAZ Próprio** | 27 UFs + Reforma Tributária (IBS/CBS NT 2025.002/2026.005) exigem time fiscal dedicado. | V1.0 via API flat/CNPJ (`FiscalProviderPort`), ver [[06-PDV-Ponto-de-Venda/05-Dispositivos-e-Infra/Compliance-Fiscal-Brasil]]. |
| **Hardware Proprietário / Subadquirência** | CAPEX massivo, logística, PCI-DSS, risco BACEN e bloqueios de conta estilo Square. | Manter agnóstico; integrar SmartPOS via software na Fase 3. |
| **Fine Dining Ultra-Complexo** | *Coursing* multi-etapas, reservas avançadas, 6 praças simultâneas geram UX pesada. | Focar MVP em balcão rápido/fast-casual/bares enxutos (1–3 caixas). |
| **Bot Genérico de WhatsApp / Marketplace Delivery** | Concorrer com Anota AI/iFood em suporte logístico 24/7 no pico não é o foco inicial. | WhatsApp Pontus = notificações transacionais e reativação via Meta Cloud API. |
| **Integração Nativa iFood no MVP** | Homologação e SLA de suporte sáb/dom drenam engenharia antes de validar o balcão. | Fase 3 (ou webhooks abertos na V1.0 + QR na embalagem p/ trazer o cliente p/ canal próprio). |
