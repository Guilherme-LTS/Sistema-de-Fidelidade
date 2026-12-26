---
title: PDV — UI/UX, Fluxos de Navegação, Wireframes e Telas
tags:
  - pontus
  - pdv
  - ui-ux
  - wireframes
  - design-system
updated: 2026-12-26
summary: Especificação visual alinhada à identidade Pontus (verde/laranja + Dark Mode obrigatório), layout full-screen (pdv)/pdv/layout.tsx, diagramas Mermaid e wireframes ASCII das 7 telas do PDV.
---

# 🎨 Fluxos de Navegação, Wireframes e Telas (`ADR-04`)

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/04-UI-e-UX/Perfis-Atalhos-e-Ergonomia]] | [[04-Produto-e-Design/Identidade-Visual-e-UI]] | [[03-Regras-de-Negocio/Cashback-e-Integracao-Fidelidade]]

> [!IMPORTANT] Fonte de Verdade Visual
> 100% alinhado a `brain/04-Produto-e-Design/Identidade-Visual-e-UI.md` e `frontend/src/app/globals.css`: **Verde `#006323` / `#2E9B4F`, Laranja `#E8762C`, Fundo `#F4FAF6`, Dark `#0D1F16`, fontes `Plus Jakarta Sans` + `Inter`** *(zero paleta legada Teal/Gold)*.

---

## 1. Tokens Semânticos, Dark Mode e Layout Full-Screen

| Papel no PDV | Token CSS | Light | Dark (`.dark`) | Diretriz WCAG |
| :--- | :--- | :--- | :--- | :--- |
| **Fundo Canvas** | `--background` | `#F4FAF6` | `#0D1F16` | Elimina clarão no dia e cansaço ocular à noite. |
| **Cards / Carrinho** | `--card` | `#FFFFFF` | `#132B1E` | Superfícies de produto, comanda e modais. |
| **Texto Principal** | `--foreground` | `#0D1F16` | `#F4FAF6` | Contraste `> 13:1` (AAA). |
| **Ação Principal** | `--primary` | `#006323` | `#2E9B4F` | Categorias ativas, confirmações. Branco em `>= 18px bold` no Dark. |
| **CTA Crítico & Pontus** | `--accent` | `#E8762C` | `#E8762C` | **Cor escassa (máx. 1 CTA principal/tela):** `COBRAR [F10]`, Cashback/Pontos, `Conta` e alertas KDS. Texto pequeno claro → `#C25614`. |
| **Sucesso / Alerta / Erro** | `--success` / `--pos-warning` / `--destructive` | `#16A34A` / `#D97706` / `#DC2626` | `#16A34A` / `#F59E0B` / `#DC2626` | Novo token `--pos-warning` para mesa ociosa (`> 35m`) e KDS `10–20m`. |

- **Dark Mode nativo obrigatório:** bares/restaurantes noturnos, KDS na cozinha sob vapor e economia de até 30% de bateria OLED nos celulares de garçons. Toggle 1-toque `☀️/🌙` na `PdvTopBar`, persistido por dispositivo.
- **Full-Screen Dedicado (`frontend/src/app/(pdv)/pdv/layout.tsx`):** a sidebar admin (`256px`) consome ~25% da largura em `1366x768`. Por isso:
  - Operação em tela cheia: `/pdv/*` e `/kds/*` (`h-dvh w-screen overflow-hidden`, `PdvTopBar` de **`48px`** com abas `Balcão | Mesas | Histórico | KDS`, status `Online/Sincronizando/Offline`, turno, `[F8]`, Dark Mode, Tela Cheia e troca por PIN).
  - Retaguarda (com sidebar normal): **`/admin/pdv/*`** (Cardápio, Regras Fiscais, Relatórios, Mesas Admin) + botão destacado **`Abrir PDV`** na sidebar.

```mermaid
flowchart LR
    Admin["Admin Pontus (/admin/*)"]
    MenuAdmin["Tela 7: Cardapio (/admin/pdv/cardapio)"]
    TopBar["PdvTopBar 48px (/pdv)"]
    Balcao["Tela 1: Balcao (/pdv)"]
    ModalMod["Tela 2: Personalizacao"]
    Mesas["Tela 3: Mesas (/pdv/mesas)"]
    Checkout["Tela 4: Checkout Unificado Pontus"]
    Caixa["Tela 5: Gestao de Caixa (F8)"]
    Historico["Tela 6A: Historico e Estornos (/pdv/historico)"]
    KDS["Tela 6B: Cozinha KDS (/kds)"]

    Admin --> MenuAdmin
    Admin -- "Botao Abrir PDV" --> TopBar
    TopBar --> Balcao & Mesas & Historico & KDS
    TopBar -- "F8" --> Caixa
    Balcao -- "Adicionais/combo" --> ModalMod --> Balcao
    Mesas -- "Lancar itens" --> Balcao
    Mesas -- "F10" --> Checkout
    Balcao -- "COBRAR F10" --> Checkout
    Checkout -- "Concluida" --> Balcao
    Checkout & Mesas --> KDS
```

---

## 2. Tela 1 — Frente de Caixa / Balcão (`/pdv`) — Grid `63% / 37%`

Meta: venda simples em **`<= 4 cliques` / `< 8s`**. Cards `>= 116x108px`, `gap-2.5`, preço em `Plus Jakarta Sans Bold tabular-nums`, estado `ESGOTADO` bloqueado (opacidade 45%), botão gigante laranja **`COBRAR R$ XX,XX [F10]`** ancorado no canto inferior direito (`h-16`, `20px Bold`).

```text
+------------------------------------------------------------------------------------------------------+
| [<- Admin] [P] [Balcao*] [Mesas (8)] [Historico] [KDS (4)] | (o) Online | Caixa #01: Joao | [F8] [D] |
+------------------------------------------------------------+-----------------------------------------+
| [Q Buscar produto, codigo ou bipar EAN...          [F2] ]  | COMANDA ATUAL  [Balcao v]    [Limpar]   |
|------------------------------------------------------------+-----------------------------------------+
| [★ Top] [Burgers*] [Combos] [Porcoes] [Bebidas] [Sobrem.]  | +-------------------------------------+ |
|------------------------------------------------------------| | [CPF] Maria Silva  •••.452.118-••   | |
| +-------------+ +-------------+ +-------------+ +--------+ | | Cashback: R$ 18,50 | 420 pts   [F4] | |
| | [Foto]      | | [Foto]      | | [Foto]      | | [Foto] | | +-------------------------------------+ |
| | Smash Duplo | | Classic BBQ | | Chicken Cr. | | Veggie | |                                         |
| | + opcoes    | | + opcoes    | | + opcoes    | |        | | 2x Smash Duplo                R$ 69,80  |
| | R$ 34,90    | | R$ 38,90    | | R$ 31,90    | |R$ 33,00| |    Ao ponto, +Bacon, Sem cebola         |
| +-------------+ +-------------+ +-------------+ +--------+ |    [-]  [ 2 ]  [+]          [Editar]  |
|                                                            | --------------------------------------- |
| +-------------+ +-------------+ +-------------+ +--------+ | 1x Coca-Cola Lata 350ml        R$ 7,50  |
| | ====azul=== | | ====azul=== | | ===cinza=== | | ==lar= | |    [-]  [ 1 ]  [+]          [Editar]  |
| | Batata M    | | Onion Rings | | Milkshake   | | Combo  | | --------------------------------------- |
| | R$ 16,00    | | R$ 22,00    | | [ESGOTADO]  | |R$ 49,90| | 1x Batata Frita M             R$ 16,00  |
| +-------------+ +-------------+ +-------------+ +--------+ +-----------------------------------------+
|                                                            | Subtotal (4 itens)            R$ 93,30  |
|                                                            | Previsao ganho: +R$ 4,66 cashback       |
|                                                            | +=====================================+ |
|                                                            | |     COBRAR  R$ 93,30     [F10]      | |
|                                                            | +=====================================+ |
+------------------------------------------------------------+-----------------------------------------+
```

---

## 3. Tela 2 — Modal de Personalização (Auto-Avanço & Pizza Split)

Stepper horizontal sem scroll infinito. Grupos `min=1, max=1` **auto-avançam em `100ms`**. Chips 1-toque (`Sem cebola`, `Molho à parte`, `Sem gelo`). Na V1.0, alternador `[Inteira] | [2 Sabores] | [3 Sabores]` exibindo a regra ativa (`Média proporcional` padrão PROCON/CDC).

```text
+------------------------------------------------------------------------------+
| PERSONALIZAR: Smash Duplo (Base R$ 34,90)                            [ESC X] |
| [✓ 1. Ponto da Carne] [2. Adicionais (1/5)*] [3. Acompanhamento] [4. Obs.]   |
|------------------------------------------------------------------------------|
| +-------------------------------+   +-------------------------------+        |
| | Bacon Crocante       +R$ 6,00 |   | Cheddar Extra        +R$ 5,00 |        |
| |                 [-] [ 1 ] [+] |   |                 [-] [ 0 ] [+] |        |
| +-------------------------------+   +-------------------------------+        |
| OBSERVACOES RAPIDAS (1 toque): [✓ Sem cebola] [Sem picles] [Molho a parte]   |
|------------------------------------------------------------------------------|
| Qtd: [-] [ 1 ] [+]            [  ADICIONAR AO PEDIDO • R$ 40,90  [ENTER]  ]  |
+------------------------------------------------------------------------------+
```

---

## 4. Tela 3 — Mapa de Mesas & Comandas (Desktop + Garçom Mobile)

Status semânticos (cor + ícone + texto): `○ Livre` (borda neutra), `● Ocupada` (verde), `⏱ Ociosa > 35m` (âmbar `--pos-warning`), `🧾 Conta Pedida` (laranja `--accent`).

```text
Desktop (/pdv/mesas):
+------------------------------------------------------------------+-----------------------------------+
| Setor: [Todos*] [Salao] [Varanda] [Comandas]  [Q Mesa/Comanda..] | MESA 07  •  ● Ocupada (48 min)    |
|------------------------------------------------------------------+-----------------------------------|
| +--------------+ +--------------+ +--------------+ +-----------+ | 2x Chopp IPA 500ml      R$ 36,00  |
| | == VERDE === | | == CINZA === | | == AMBAR === | | =LARANJA= | | 1x Picanha na Chapa     R$ 119,00 |
| |  M01  ●      | |  M02  ○      | |  M03  ⏱      | |  M04  🧾  | | 1x Porcao Fritas        R$ 28,00  |
| |  R$ 86,00    | |  Livre       | |  46m ociosa  | | R$ 214,00 | | Taxa Servico (10%)       R$ 18,30 |
| +--------------+ +--------------+ +--------------+ +-----------+ | TOTAL                   R$ 201,30 |
|                                                                  | [+ LANCAR ITENS] [Pre-conta]      |
| [+ Nova Comanda Avulsa]                                          | [Dividir] [Transferir] [Juntar]   |
|                                                                  | [  FECHAR CONTA R$ 201,30 [F10] ] |
+------------------------------------------------------------------+-----------------------------------+

Mobile PWA Garçom (390px — 3 toques até a cozinha):
+-----------------------------------+
| [P] Salao v   (o) Online  [KDS 2] |
| [Todas] [Minhas*] [Conta] [Livres]|
| +---------------+ +-------------+ |
| | M01  ●   24m  | | M04  CONTA  | |  <- Cards >= 165x110px (polegar)
| | R$ 86,00      | | R$ 214,00   | |
| +---------------+ +-------------+ |
| [ + LANCAMENTO RAPIDO MESA ]      |
| [Mesas*]  [Comandas]  [Prontos(2)]|  <- Bottom Tab Bar 56px
+-----------------------------------+
```

---

## 5. Tela 4 — Checkout Unificado Pontus (`< 5s`)

Adapta-se automaticamente aos **4 modos do estabelecimento** (`Somente Pontos`, `Somente Cashback`, `Híbrido both/choose_at_checkout`, `PDV Puro`). Inclui: CPF `< 300ms`, toggle 1-clique `"Abater Cashback"` (com teto anti-corrente visível), PIN OTP inline (quando `>= requirePinAboveCents`), mini-card LGPD 1-toque para CPF novo, split payment e 4 botões inteligentes de cédula.

```text
+------------------------------------------------------------------------------------------------------+
| FINALIZAR VENDA • Balcao #408                                                                [ESC X] |
+-------------------------------------------------+----------------------------------------------------+
| 1. CLIENTE & BENEFICIOS PONTUS                  | 2. FORMAS DE PAGAMENTO                             |
| CPF: [ 123.456.789-00        ] [Buscar/Limpar]  | [1 Dinheiro*] [2 Pix QR] [3 Debito]                |
| +---------------------------------------------+ | [4 Credito]   [5 VR/VA]  [6 Outros]                |
| | Maria Silva  •  Cashback: R$ 18,50          | |                                                    |
| | Pontos: 420 pts   [Resgatar Premio]         | | VALOR RECEBIDO: [ R$ 100,00 ]                      |
| | [ON ===o] Abater Cashback: [ 18,50 ]        | | [Exato 74,80] [75,00] [80,00] [100,00*]            |
| +---------------------------------------------+ |                                                    |
| Subtotal: R$ 93,30 | (-) Cashback: -R$ 18,50    | • Cashback Pontus: -R$ 18,50 | Dinheiro: R$ 100,00 |
| LIQUIDO:  R$ 74,80                              | RESTANTE: R$ 0,00  |  TROCO: R$ 25,20              |
| Ganho (sobre R$ 74,80): +R$ 3,74 CB | +14 pts   | [● NFC-e + Cupom] [○ WhatsApp] [○ Sem recibo]      |
|                                                 | [    ✓ CONCLUIR VENDA & EMITIR     [ENTER]       ] |
+-------------------------------------------------+----------------------------------------------------+
```

```mermaid
flowchart TD
    Open["Abre Checkout F10 (gera idempotencyKey)"] --> CPF{"Informa CPF?"}
    CPF -- "Nao" --> Pay["Seleciona metodo(s)"]
    CPF -- "Sim" --> Lookup["Consulta Carteira (<300ms)"]
    Lookup -- "not_found" --> LGPD["Nome opcional + LGPD 1-toque"] --> Pay
    Lookup -- "found" --> Benefits["Saldo Cashback/Pontos + Toggle/Premio"]
    Benefits --> Pin{"Exige PIN OTP?"}
    Pin -- "Sim" --> Otp["Valida PIN 6 digitos"] --> Pay
    Pin -- "Nao" --> Pay
    Pay --> Split{"Restante == R$ 0,00?"}
    Split -- "Nao" --> Pay
    Split -- "Sim" --> Commit["Transacao ACID: Pedido + Pagamento + Pontus Ledger"] --> Receipt["Recibo / NFC-e async (<5s)"]
```

---

## 6. Tela 5 — Gestão de Caixa (`[F8]`) com Fechamento Cego

- **Abertura:** bloqueia vendas até informar fundo de troco (com calculadora rápida de cédulas).
- **Sangria/Suprimento:** motivo `>= 5 chars` + chips 1-toque + PIN de gerente acima do teto.
- **Fechamento Cego:** Etapa 1 oculta totais esperados; Etapa 2 revela `Esperado vs Informado` destacando quebra (`-R$ 7,50` vermelho) ou sobra (âmbar), com linha própria `Cashback Usado` e impressão 80mm.

---

## 7. Tela 6A — Histórico/Estornos (`/pdv/historico`) & Tela 6B — KDS (`/kds`)

- **Histórico & Estorno:** busca `< 3s` por nº/CPF/valor; `Cancelar/Estornar` exige **PIN de gerente** + motivo + **preview explícito do impacto** (caixa, maquininha, janela 30 min NFC-e, clawback cashback, restore `+7d` e pontos).
- **KDS (Dark Mode padrão):** leitura a `1,5m`, semáforo `0–10m` verde / `10–20m` âmbar / `> 20m` vermelho, observações em **CAIXA ALTA LARANJA (`» SEM CEBOLA`, `» +BACON`)**, filtro de praça, botão `[INICIAR PREPARO]` → `[MARCAR PRONTO ✓]` e `Recall (5)`.

---

## 8. Tela 7 — Gestão de Cardápio (`/admin/pdv/cardapio`)

Dentro do Admin com sidebar, em 3 abas no padrão `CashbackAdminView`:
1. **`Produtos & Categorias`** (drag-and-drop de categorias, switch inline `Disponível / 86`, accordion fiscal `NCM/CFOP/CSOSN` recolhido com defaults inteligentes).
2. **`Grupos de Complementos`** (reutilizáveis em lote com `min`/`max`/obrigatório).
3. **`Pausa Rápida (Modo 86)`** (switches gigantes sincronizados via Broadcast em tempo real).
