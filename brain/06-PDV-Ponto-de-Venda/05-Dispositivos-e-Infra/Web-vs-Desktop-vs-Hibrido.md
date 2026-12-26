---
title: PDV — Análise Comparativa Web vs Desktop vs Híbrido (Tauri v2)
tags:
  - pontus
  - pdv
  - plataforma
  - tauri
  - pwa
  - desktop
updated: 2026-12-26
summary: Comparativo técnico e econômico entre PDV Web/PWA, Desktop nativo dedicado e Arquitetura Híbrida (Print Bridge Rust/Go e Tauri v2), conflito WebUSB Windows, SmartScreen/Azure Signing e plano em 3 fases.
---

# 🖥️ Web vs. Desktop vs. Híbrido (`ADR-03`)

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/05-Dispositivos-e-Infra/Impressoras-Perifericos-e-Offline]] | [[06-PDV-Ponto-de-Venda/05-Dispositivos-e-Infra/Compliance-Fiscal-Brasil]] | [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/Decisoes-Arquiteturais-ADRs]]

---

## 1. Limitações Reais de Cada Abordagem `[FATO VERIFICADO]`

### Alternativa A — PDV Web Puro (Next.js 16 PWA)
- **Prós:** reusa 100% da stack atual (`frontend/`), deploy instantâneo, roda em PC, tablet e celular.
- **Limitações severas no caixa:**
  - **Impressão térmica silenciosa:** `window.print()` abre diálogo a cada cupom; `--kiosk-printing` é frágil e inexiste em Safari/Firefox.
  - **Conflito WebUSB no Windows:** impressoras térmicas (USB Class `07`) usam `usbprint.sys`. WebUSB exige `WinUSB` → `SecurityError: Access denied`. Trocar via *Zadig* **quebra a impressora no Windows Print Spooler**. WebUSB/WebSerial não existem em Safari/iOS nem Firefox.
  - **Eviction de armazenamento:** **Safari/WebKit ITP apaga `IndexedDB` / `localStorage` / Cache após 7 dias de inatividade**, salvo instalado na Tela Inicial como PWA (`webkit.org`). No Chrome, limpar dados do navegador destrói vendas offline não sincronizadas.
  - **Contingência NFC-e offline sem internet (`tpEmis=9`):** **impossível** em browser puro (exige assinatura XML local com Certificado A1).

### Alternativa B — Aplicação Desktop Nativa Separada (2 Codebases)
- **Prós:** controle total de periféricos, SQLite local, TEF e contingência A1.
- **Contras:** dobra o custo de UI/manutenção; não resolve celular/tablet de garçons (exigiria 3º app); distribuição Windows exige **Code Signing** (mesmo com **Azure Trusted Signing**, publishers novos começam com **reputação zero no SmartScreen** até acumular histórico).

### Alternativa C — Híbrida (Mesma Base Web React/TS + Camada Local)
- **C1-QZ (Web/PWA + QZ Tray):** embute JRE privado, mas para remover popups exige licença comercial paga: **US\$ 749/ano** (*Premium Support*, sem white-label) ou **US\$ 3.499/ano** (*Company Branded*). **Não oferece** SQLite offline, assinatura A1 nem TEF.
- **C1-Bridge (Web/PWA + `Pontus Print Bridge` em Rust/Go):** binário leve (~6–12 MB, `< 20 MB RAM`), zero licença recorrente, acessa **Windows Print Spooler RAW** (`WritePrinter`, convive com `usbprint.sys`), sockets **TCP `9100`**, porta Serial e extensível na V1.0.
- **C2 — Tauri v2 Desktop (Caixa) + PWA (Garçom):** mesma UI React/TS dentro de **Tauri v2** (Rust + `WebView2` nativo do Windows). **Instalador ~10–15 MB** (vs ~100–150 MB no Electron — crucial em PCs antigos com 4 GB RAM!), SQLite embutido (`tauri-plugin-sql`), auto-updater assinado (`tauri-plugin-updater`), suporte a `Azure Trusted Signing`, balança serial, TEF e A1 local.

---

## 2. Tabela Comparativa Rigorosa

| Critério | Alt. A — Web/PWA Puro | Alt. B — Desktop 2 Codebases | C1-QZ — Web + QZ Tray | C1-Bridge — Web + Rust/Go | **C2 — Web + Tauri v2 (Caixa)** |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Esforço inicial** | Baixo | Muito Alto | Baixo | Médio | Médio-Alto |
| **Custo licenças/manut.** | Baixo | Muito Alto | **US\$ 749–3.499/ano** | Médio | **Baixo-Médio** |
| **PC modesto (4GB RAM)** | Boa | Excelente | Boa (JRE) | Muito Boa | **Excelente (~12 MB)** |
| **Impressão RAW + RJ11 + Cozinha** | Inviável | Excelente | Muito Boa | **Excelente** | **Excelente** |
| **Balança Serial & TEF Local** | Inviável/Frágil | Excelente | Serial sim / **TEF não** | **Excelente** | **Excelente** |
| **Offline real + A1 `tpEmis=9`** | Fraco (sem A1) | Excelente | Fraco | Bom (se SQLite+A1) | **Excelente** |
| **Celular/Tablet Garçom** | Nativo (PWA) | Bloqueado | Nativo (PWA) | Nativo (PWA) | **Nativo (mesma UI PWA!)** |

---

## 3. Estratégia Recomendada em 3 Fases `[DECISÃO]`

1. **Fase 1 — MVP (Meses 0–3): Alt. A (Next.js PWA) + Alt. C1-Bridge enxuto (`PrintTransport`)**
   - PDV nasce em `app.usepontus.com.br/pdv`. Leitor USB HID e etiquetas EAN-13 `2` funcionam *zero-install*.
   - Abstrair impressão atrás de `PrintTransport` (`browser_print` → `pontus_bridge`). *QZ Tray fica apenas como acelerador descartável opcional nos primeiros 60 dias se não quisermos compilar o daemon no mês 1.*
2. **Fase 2 — V1.0 Comercial & Fiscal (Meses 3–9): Alt. C2 (`Tauri v2` no Caixa + PWA no Garçom)**
   - Um único ícone **"Pontus PDV"** no Windows do caixa com SQLite imune a limpeza de cache, impressão silenciosa, balança serial, ponte TEF e contingência fiscal offline `tpEmis=9` real. Garçons seguem no PWA.
3. **Fase 3 — Escala (Meses 9–18+): C2 + App SmartPOS Android**
   - Terminal embarcado para Stone, PagBank, Mercado Pago Point Smart e Cielo LIO.
