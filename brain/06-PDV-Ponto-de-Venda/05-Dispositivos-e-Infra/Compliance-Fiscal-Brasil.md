---
title: PDV — Compliance Fiscal e Regulatório Brasileiro (2025/2026)
tags:
  - pontus
  - pdv
  - fiscal
  - nfce
  - sefaz
  - lgpd
updated: 2026-12-26
summary: Panorama regulatório atualizado para 2026 — fim do SAT-SP e MFE-CE, exceção PAF-NFC-e em SC, obrigatoriedade TEF↔NFC-e (RS/MT/PE/MG), NT 2025.001/2025.002/2026.005, fim da Nuvem Fiscal e escolha reconciliada de provedor flat/CNPJ.
---

# ⚖️ Compliance Fiscal e Regulatório (Brasil 2025/2026) (`ADR-05`)

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/06-Modelo-Comercial/Precificacao-e-Unit-Economics]] | [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Seguranca-LGPD-e-Escalabilidade]] | [[06-PDV-Ponto-de-Venda/09-Referencias-e-Fontes]]

---

## 1. Obrigatoriedade por Regime Tributário `[FATO VERIFICADO]`

- **MEI** (*LC nº 123/2006 Art. 26 §6º; Res. CGSN nº 140/2018 Art. 106*): **dispensado** de emitir NFC-e/NF-e para **pessoa física**, **EXCETO** quando o cliente exigir a nota, em vendas para **PJ (CNPJ)** ou regras estaduais específicas. *(Excelente mercado inicial para o Pontus PDV Gerencial não-fiscal!)*
- **Simples Nacional (ME/EPP), Lucro Presumido e Lucro Real:** emissão obrigatória — **NFC-e (Modelo 65)** no varejo presencial/entrega local e **NF-e (Modelo 55)** para B2B, interestadual e devoluções.

---

## 2. Marcos Históricos de 2025/2026 (SEFAZ & CONFAZ) `[FATO VERIFICADO]`

1. **FIM DO SAT-CF-e EM SÃO PAULO (Portaria SRE nº 79/2024 e nº 40/2024):**
   - Novas ativações bloqueadas em 01/11/2024; **CF-e-SAT totalmente proibido desde 01/01/2026**. **NFC-e (Mod. 65)** é padrão único, e a Portaria SRE 40/2024 autorizou a **contingência offline (`tpEmis=9`) em SP**.
   - **Impacto:** **ZERO investimento em hardware/driver SAT legado!**
2. **FIM DO MFE NO CEARÁ (Decreto nº 36.417/2025):**
   - Último dia legal em 31/12/2025; **desde 01/01/2026, emissão exclusiva via NFC-e (Mod. 65)**. **ZERO investimento em MFE!**
3. **⚠️ EXCEÇÃO CRÍTICA — SANTA CATARINA (PAF-NFC-e / LCL):**
   - *Circular SEF/DIAT nº 22/2024* extinguiu TTDs 706–709 e exige credenciamento **PAF-NFC-e** (DTEC + Laudo de Conformidade **LCL** por Órgão Técnico Habilitado).
   - **Decisão:** **NÃO vender emissão fiscal em SC no MVP/V1.0** até concluir credenciamento ou usar parceiro homologado.
4. **INTEGRAÇÃO OBRIGATÓRIA TEF / PAGAMENTO ↔ NFC-e (*Convênio ICMS 134/2016 + NT 2023.004*):**
   - **RS** (*Decreto 56.670/2022*): obrigatório desde 01/01/2024 (cartões + Pix dinâmico; MEI/delivery isentos).
   - **MT** (*Decreto 599/2023 + Portaria 262/2023*): obrigatório e rigoroso (`tpIntegra=1`, `idTermPag`, `cAut`, `EndToEndId`).
   - **MG:** malha fiscal automatizada cruzando cartões (integração altamente recomendada).
   - **PE** (*Decreto 47.449/2019*): obrigatório para Regime Normal (regras diferenciadas para Simples/MEI).
5. **NOTAS TÉCNICAS CRÍTICAS 2025/2026:**
   - **NT 2025.001 (QR Code v3):** em produção desde 01/09/2025; coexiste com v2 (**CSC + ID Token**). Aceitar CSC hoje e suportar v3 via API fiscal.
   - **NT 2025.002 & NT 2026.005 (Reforma Tributária — EC 132/2023 + LC 214/2025):** 2026 é ano-teste **0,9% CBS + 0,1% IBS**; Simples Nacional ganha campos `tpRegimeIBSCBS`, `codigo_atividade_sn`, `cClassTrib`. **Torna motor SEFAZ próprio financeiramente inviável para SaaS enxuto!**

### Requisitos Técnicos Obrigatórios
- **Certificado Digital A1 (`.pfx`/`.p12`)** apenas (rejeitar A3 USB). Alertas de vencimento em D-30, D-15, D-7.
- **Contingência Offline `tpEmis=9` (*Ajuste SINIEF 19/2016, Cláusula 11ª*):** `dhCont` + `xJust` (≥15 chars), DANFE com tarja de contingência, **proibido inutilizar numeração**, SLA interno de transmissão **24h** da emissão. *Atenção:* API em nuvem só cobre queda da **SEFAZ**; queda da **internet da loja** exige assinatura local A1 (**Tauri v2** ou **PlugNotas NeverStop**).
- **Guarda de XML por 5 anos** (*CTN Arts. 173–174*) — bucket S3/R2 WORM com exportação mensal `.zip` para o contador.

---

## 3. Build vs. Buy — Comparativo Reconciliado de APIs Fiscais (2026)

> [!CAUTION] Alerta Crítico Verificado `[FATO VERIFICADO]`
> A **Nuvem Fiscal encerrou definitivamente suas operações em 31/07/2026** (domínios fora do ar). **Totalmente descartada.**

> [!WARNING] Reconciliação de Margem (Agente 5 × Agente 6)
> Um restaurante pequeno/médio emite **1.500 a 4.500 NFC-e/mês**. Pagar **R\$ 0,11–0,125/nota excedente** na Focus NFe custa **R\$ 187,50–562,50/mês por loja** — **quebrando qualquer SaaS SMB!** Por isso, **NUNCA** oferecer "NFC-e ilimitada" sobre API tarifada por documento.

| Provedor | Status 2026 | Contingência Offline | Modelo de Preço | Veredito Pontus |
| :--- | :--- | :--- | :--- | :--- |
| **Brasil NFe** | Ativo | Nuvem (validar PoC local) | **R\$ 49,90/mês flat por CNPJ — ilimitado** `[FATO]` | **🥇 V1.0 Inicial** *(validar SLA, 27 UFs e IBS/CBS em PoC antes de assinar!)* |
| **PlugNotas / TecnoSpeed** | Ativo (líder B2B) | **🏆 *NeverStop* local** (sem internet!) | Consultivo B2B (`[ESTIMATIVA]` R\$ 20–40/CNPJ em escala) | **🥇 V1.0+ / Escala** *(melhor cobertura fiscal + contingência real)* |
| **Focus NFe** | Ativo, 27 UFs | Só queda SEFAZ (nuvem) | Solo R\$ 94,90 (100 docs); Growth R\$ 572 (4.000 docs + R\$ 0,11–0,125 exced.) | ⚠️ **Só p/ PoC rápida** ou lojas de baixíssimo volume (< 100 docs/mês) |
| **Webmania** | Ativo, SDK Node/TS | Nuvem + webhook | R\$ 599,90/mês (2.000 docs + R\$ 0,45 exced.) | ❌ Excedente caro p/ restaurantes |
| **Nuvem Fiscal** | ❌ **ENCERRADA (31/07/2026)** | N/A | N/A | ❌ **ELIMINADA** |
| **Build Próprio (SEFAZ)** | 27 UFs + IBS/CBS | Controle total (`ACBrLib`) | R\$ 15k–30k+/mês eng. fiscal | ❌ Só reavaliar >150–200 lojas fiscais |

**Decisão (`ADR-05`):** isolar toda emissão atrás de **`FiscalProviderPort`** (*Ports & Adapters*), mantendo independência total do fornecedor.

---

## 4. Matriz de Priorização: Obrigatório / Recomendável / Futuro

| **OBRIGATÓRIO (Vender PDV Fiscal)** | **RECOMENDÁVEL (SLA & Segurança)** | **FUTURO (Escala Nacional)** |
| :--- | :--- | :--- |
| NFC-e (Mod. 65) Simples/Presumido/Real | Contingência `tpEmis=9` local (queda internet) | Homologação **PAF-NFC-e / LCL** para **SC** |
| NT 2025.001 (CSC + QR v3) & NT 2025.002/2026.005 (IBS/CBS) | Alerta vencimento A1 (D-30/D-15/D-7) | NF-e (Mod. 55) completa + MDe (compras) |
| TEF/Pagamento ↔ NFC-e em **RS** e **MT** | Exportação mensal XML `.zip` p/ contador | SmartPOS Android embarcado |
| Guarda XML **5 anos** (CTN Arts. 173–174) | Alerta se contingência > 12h sem envio | iFood/Delivery fiscal em lote |
| Preservação fiscal sobre LGPD (Art. 16, I) | RLS real, PITR, Render HA, WORM | Consolidação fiscal multi-lojas / franquias |
| Modo não-fiscal restrito a MEI / aviso legal | DLQ offline reconciliável | Conciliação automática cartões / SPED |
