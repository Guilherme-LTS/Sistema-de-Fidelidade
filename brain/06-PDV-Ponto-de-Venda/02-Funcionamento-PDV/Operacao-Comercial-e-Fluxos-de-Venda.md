---
title: PDV — Operação Comercial e Fluxos de Venda
tags:
  - pontus
  - pdv
  - operacao
  - fluxos-de-venda
  - food-service
updated: 2026-12-26
summary: Funcionamento real dos canais de venda de restaurantes brasileiros (balcão/QSR, mesas, comandas, takeout e delivery), tipologia de estabelecimentos e as 5 maiores dores da sexta à noite.
---

# 🍽️ Operação Comercial e Fluxos de Venda

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/02-Funcionamento-PDV/Gestao-de-Caixa-e-Antifraude]] | [[06-PDV-Ponto-de-Venda/02-Funcionamento-PDV/Catalogo-Pedidos-e-Cozinha]] | [[06-PDV-Ponto-de-Venda/02-Funcionamento-PDV/Pagamentos-Descontos-e-Estornos]]

> [!NOTE] Realidade Setorial `[FATO VERIFICADO — Abrasel / Sebrae]`
> No Brasil, **35% a 40%** dos bares e restaurantes operam no empate ou prejuízo. A operação real de sexta à noite (20h–22h30) dita os requisitos de software — cada clique extra vira fila, erro e perda de receita.

---

## 1. Fluxos Reais por Canal de Venda

### 1.1 Balcão / Fast-Food / Cafeteria / Padaria (QSR)
- **Meta operacional:** Pedido simples em **`< 10 segundos`** (3–5 toques/teclas); ciclo completo pedido + pagamento + comprovante em **`< 30–45 segundos`**.
- **Requisitos essenciais:**
  - Venda direta **sem cadastro obrigatório** (CPF opcional em 1 clique/atalho para fidelidade/cashback e futura NFC-e).
  - Atalhos de teclado completos (`F2` busca, `qtd * código`, `F10` cobrar, `1–6` forma de pagamento, `Enter` concluir).
  - Grade visual de `★ Mais Vendidos` na tela inicial para touch/tablet.
  - **Senha de Retirada sequencial diária (`#001`–`#999`)** resetável no início do dia + nome opcional do cliente, impressa em destaque na via e refletida no KDS/TV.

### 1.2 Mesas e Comandas Individuais (Salão / Bares / Botecos / À la Carte)
- **Estados visuais no mapa:** `Livre` (verde/neutro), `Ocupada` (verde ativo), `Alerta Ociosa > X min` (âmbar — oportunidade de venda adicional), `Aguardando Pré-Conta` (laranja — giro iminente).
- **Comandas Individuais (Cartão/Pulseira/QR/Número):** múltiplas comandas vinculadas à mesma mesa (ex.: Mesa 12 com `#101`, `#102`, `#103`) ou avulsas no balcão.
- **Lançamento por Rodadas (`order_batch`):** bebidas → entradas → pratos → sobremesa. **Cada rodada envia apenas os itens novos à cozinha/bar**, nunca reimprimindo o que já foi produzido.
- **Operações obrigatórias de salão:**
  - Transferir mesa inteira (ex.: família trocou da M04 para M15).
  - Transferir item específico entre mesas/comandas (com log de auditoria).
  - Juntar mesas (`M05 + M06` → comanda única liberando `M06`).
  - **Dividir / Separar conta (*Split*):**
    1. *Igualitária* (total ÷ N pessoas).
    2. *Pagamento parcial por valor livre* (Cliente A paga R\$ 50 no Pix e sai; saldo fica aberto).
    3. *Por item* (Cliente A paga itens específicos — **escopo V1.0**).
- **Pré-Conta (Conferência):** documento **explicitamente NÃO fiscal**, exibindo itens, couvert artístico (se houver), sugestão opcional de 10% e totais com/sem taxa. **Regra antifraude:** reimpressões excessivas de pré-conta são auditadas!

### 1.3 Retirada (Takeout) e Delivery Próprio
- **Takeout:** nome + telefone + horário previsto de retirada + status `aguardando retirada` separado do salão.
- **Delivery Próprio:**
  - Cadastro rápido por telefone/CPF + endereço com **complemento e ponto de referência**.
  - **Taxa de entrega:** (1) tabela fixa por **bairro** (resolve 80% das PMEs — **MVP**); (2) **raio em km**; (3) **polígono no mapa** (V1.0).
  - **Estados:** `recebido` → `em preparo` → `pronto/expedição` → `saiu para entrega (motoboy X)` → `entregue` (ou `retornou/cancelado`).
  - **Troco & Acerto de Motoboy:** imprime *"Levar R\$ XX,XX de troco"* na comanda e consolida no fim da noite (diária + taxas + espécie recebida a prestar contas ao caixa).
- **Marketplaces (iFood):** integração bidirecional prevista para **Fase 3 (ERP)**, diferenciando pedidos *já pagos online* (não entram na gaveta) de *pagamento na entrega*.

---

## 2. Matriz por Tipologia de Estabelecimento Brasileiro

| Tipologia | Canal Dominante | Complexidade de Catálogo | Hardware Típico | Dor #1 no Pico |
| :--- | :--- | :--- | :--- | :--- |
| **Hamburgueria** | Balcão + Delivery + Mesa | Modificadores (ponto, extras, retiradas) + Combos | Térmica 80mm / KDS chapa + POS | Erro de personalização + fila delivery × salão |
| **Pizzaria** | Delivery + Mesa | Fracionados (2/3/4 sabores) + Bordas + Taxa bairro/km | Térmica 80mm forno + expedição | Cálculo meio-a-meio + troco motoboy |
| **Bar / Boteco** | Mesas + Comandas | Simples + porções + taxa 10% + couvert | Garçom mobile + impressora bar/cozinha | Dividir conta de 10 pessoas + divergência |
| **Cafeteria / Padaria** | Balcão rápido + Comanda | Simples + Etiqueta balança EAN-13 `2` + leites | Leitor USB HID + térmica 80mm | Fila matinal + duplo lançamento fidelidade |
| **Açaíteria / Sorveteria** | Balcão + Delivery | Peso (balança) OU copo c/ muitos adicionais | Balança checkout/etiqueta + térmica | Demora p/ lançar 8 complementos por copo |
| **Restaurante por Quilo** | Balança + Comanda/Balcão | Pesável c/ tara + bebidas + **VR/VA (PAT)** | Balança serial/etiqueta + POS VR/VA | Fila 12h–14h + split comida (VR) vs álcool |

---

## 3. As 5 Maiores Dores Reais na Sexta-Feira à Noite (20h–22h30)

1. **Lentidão e excesso de cliques** para personalizar itens ou dividir conta.
2. **Queda de internet no pico** travando PDVs 100% cloud e forçando volta ao papel.
3. **Caos de pedidos na cozinha / ticket perdido** (salão + balcão + delivery misturados).
4. **Fechamento de caixa que nunca bate** às 01h da manhã (crédito lançado como débito, POS solta).
5. **🔥 Duplo lançamento PDV ↔ Fidelidade (O Superpoder da Pontus):** com sistemas separados, na fila cheia o operador **desiste de pedir o CPF**. Na Pontus, fechar a venda, abater cashback/pontos e creditar o novo saldo ocorre em **1 único clique na mesma transação ACID**.
