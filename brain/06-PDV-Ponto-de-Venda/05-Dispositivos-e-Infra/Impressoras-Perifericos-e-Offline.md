---
title: PDV — Impressoras, Periféricos, Pagamentos Integrados e Offline-First
tags:
  - pontus
  - pdv
  - hardware
  - perifericos
  - escpos
  - offline
updated: 2026-12-26
summary: Guia técnico de impressoras térmicas brasileiras (ESC/POS RAW e TCP 9100), gaveta RJ11, leitores HID, balanças EAN-13 vs RS-232, POS vs Cloud REST vs TEF e arquitetura de sincronização Offline-First.
---

# 🖨️ Impressoras, Periféricos e Arquitetura Offline-First

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/05-Dispositivos-e-Infra/Web-vs-Desktop-vs-Hibrido]] | [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Backend-Frontend-e-Integracoes]]

---

## 1. Periféricos Físicos no Mercado Brasileiro `[FATO VERIFICADO]`

### 1.1 Impressoras Térmicas 58mm / 80mm (ESC/POS)
- **Modelos dominantes:** Epson TM-T20X, Bematech MP-4200 TH, Elgin i8/i9, Daruma DR800 e Sweda SI-300S.
- **Pegadinhas de campo:** `Elgin i9` precisa estar configurada em modo **ESC/POS** (não emulação legada); `Bematech MP-4200 TH` precisa estar em modo **RAW/Passthrough**.
- **Duas vias de impressão silenciosa (via `Pontus Print Bridge` / `Tauri v2`):**
  1. **USB (Caixa principal):** OS Print Spooler RAW API (`winspool.drv`: `OpenPrinter` / `StartDocPrinter("RAW")` / `WritePrinter`) — convive perfeitamente com `usbprint.sys`.
  2. **Rede Ethernet/Wi-Fi (Cozinha/Bar/Copa):** socket **TCP direto na porta `9100`** (Raw/JetDirect) — zero driver instalado no Windows! Garçom no celular envia pedido → nuvem avisa o Bridge/Tauri → abre socket para `192.168.1.50:9100` (Cozinha) e `.51:9100` (Bar) em `< 1s`.

### 1.2 Gaveta de Dinheiro (RJ11)
- Conectada via cabo **RJ11 (6 pinos)** à porta traseira *DK (Drawer Kick)* da impressora térmica.
- Comando ESC/POS **`ESC p m t1 t2`**:
  - **Pino 2 (padrão):** `1B 70 00 19 FA` (`50ms` ON, `500ms` OFF).
  - **Pino 5 (alternativo):** `1B 70 01 19 FA`.
- Toda abertura manual sem venda grava log obrigatório em `audit_logs`.

### 1.3 Leitor de Código de Barras & Balanças (Toledo, Filizola, Urano)
- **Leitor USB HID (>95% do mercado):** funciona **zero-install** no navegador via rajada `< 35ms/char` + `Enter` (`useBarcodeScanner`).
- **Balança Etiquetadora (EAN-13 Prefixo `2` — funciona 100% na Web!):** formato `[2][CCCCC PLU][PPPPP peso g ou preço centavos][DV]` → incluir já no **MVP**.
- **Balança Serial de Checkout (RS-232 / USB-Serial — V1.0):** envia `ENQ` (`0x05`) em `2400/4800/9600 bps 8N1` via `serialport` no Bridge/Tauri com tara automática.

### 1.4 Maquininhas: POS Avulso vs. SmartPOS Cloud REST vs. TEF

| Modalidade | Como Funciona | Adequação Pontus | Compliance RS / MT / MG |
| :--- | :--- | :--- | :--- |
| **POS Avulso** | Operador digita valor na maquininha solta. | MVP imediato (zero integração). Risco de erro humano. | **PROIBIDO em RS e MT**; malha fiscal MG. |
| **SmartPOS Cloud REST** *(ex.: Mercado Pago Point Orders API)* | Backend envia ordem; terminal mostra valor; webhook confirma. | **Melhor integração rápida para PDV Web** (zero DLL Windows). Preso à adquirente. | Atende se retornar `tpIntegra=1` + `cAut`/bandeira. |
| **TEF Multi-Adquirente** *(SiTef/Fiserv, PayGo/Setis, Stone Connect)* | Pinpad USB via Bridge/Tauri ou app SmartPOS. | Padrão ouro V1.0+ (Cielo, Rede, Stone, Getnet, PagBank). Exige homologação. | **100% conforme** (`tpIntegra=1`, `cAut`, `idTermPag`, `EndToEndId`). |

---

## 2. Offline-First Pragmático (`ADR-09`)

### Matriz de O Que PODE vs. NÃO PODE Operar Offline

| Operação | Offline? | Motivo / Estratégia |
| :--- | :---: | :--- |
| Venda balcão em Dinheiro / POS avulso | ✅ **Sim** | Salva local (IndexedDB + `storage.persist()` no MVP; SQLite no Tauri V1.0) com UUIDv7 e enfileira. |
| Impressão não-fiscal / cozinha / gaveta | ✅ **Sim** | Roteada localmente via Spooler RAW / TCP 9100. |
| Acúmulo (*earn*) Pontos / Cashback | ⚠️ **Sim (fila)** | Salva CPF + `external_order_ref` + `idempotency_key`; credita ao reconectar. Baixo risco. |
| NFC-e Contingência (`tpEmis=9`) | ⚠️ **Só V1.0** | Exige **Tauri/Bridge + Certificado A1 local**. Impossível em PWA puro sem internet! |
| Mesas / Comandas | ⚠️ **Parcial** | Mesmo terminal/LAN ok; bloquear fechamento se houver sync pendente em outro garçom. |
| **Resgate (*redeem*) Cashback / Pontos** | ❌ **NÃO** | **Risco crítico de *double-spend* no ledger FIFO (`FOR UPDATE`).** Bloquear na UI com aviso claro. |
| **Pix Dinâmico PSP / TEF Online** | ❌ **NÃO** | Exige autorização em tempo real. |

### Fila FIFO Local (Client Outbox), Backoff e Conflitos
- **Ordem causal estrita:** `1. shift.open` → `2. order.create/add_items` → `3. order.pay` → `4. fiscal.transmit_contingency` → `5. loyalty.earn` → `6. shift.close`.
- **Identificadores:** **UUIDv7** no cliente + `Idempotency-Key` único por mutação.
- **Retry & DLQ:** backoff `1s → 2s → 4s ... → 60s + jitter` para rede/`5xx`/`429`; erros definitivos (`400`, `409`, `422`) vão para **Dead-Letter Queue (DLQ) local** com alerta ao gerente **sem travar o restante da fila**.
- **Conflitos por domínio:** estoque via **delta append-only** (`inventory_movements`, nunca overwrite); mesas via **add-only de itens** (`version` otimista apenas em cancelar/transferir/fechar); sessão expirada pausa a fila e pede reautenticação **sem perder dados locais**.
