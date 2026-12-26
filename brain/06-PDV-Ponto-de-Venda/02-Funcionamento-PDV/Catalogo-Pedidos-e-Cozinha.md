---
title: PDV — Catálogo Food Service, Pedidos e Cozinha (KDS vs ESC/POS)
tags:
  - pontus
  - pdv
  - catalogo
  - cozinha
  - kds
updated: 2026-12-26
summary: Modelagem real de catálogo food service (modificadores, combos, pizza meio-a-meio PROCON/CDC, pesáveis EAN-13, pausa rápida 86), roteamento por praças e ciclo de vida do item na cozinha.
---

# 🍔 Catálogo Food Service, Pedidos e Cozinha

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/02-Funcionamento-PDV/Operacao-Comercial-e-Fluxos-de-Venda]] | [[06-PDV-Ponto-de-Venda/03-Arquitetura-Tecnica/Banco-de-Dados-e-Integridade]] | [[06-PDV-Ponto-de-Venda/04-UI-e-UX/Fluxos-Wireframes-e-Telas]]

> [!WARNING] Por que PDV de Varejo Quebra em Restaurante
> Um catálogo `SKU + Preço` falha na primeira hora de uma hamburgueria, pizzaria ou açaíteria. O catálogo Pontus nasce preparado para as **6 realidades do food service brasileiro**.

---

## 1. As 6 Realidades de Catálogo Food Service

1. **Produtos Simples & Categorias:** código interno (PLU), foto opcional, unidade (`UN`, `KG`, `G`, `L`, `ML`), preço em centavos, atributos fiscais (`NCM`, `CEST`, `CFOP`, `CSOSN`) e vínculo à **praça de preparo**.
2. **Produtos Pesáveis (Balança):**
   - **Modo 1 — Etiqueta EAN-13 Prefixo `2` *(MVP — zero driver!)*:** padrão Toledo/Filizola/Urano: `[2][CCCCC PLU][PPPPP peso em g OU preço em centavos][DV]`. O leitor USB HID bipa e o PDV extrai produto + peso/preço automaticamente!
   - **Modo 2 — Balança Serial Direta com Tara *(V1.0)*:** protocolo serial (`ENQ 0x05`) via `Pontus Print Bridge` / `Tauri v2` (ex.: prato padrão 420g em self-service/açaí).
3. **Grupos de Complementos / Modificadores:** `min_select`, `max_select` (`min >= 1` obrigatório), permissão de repetição (`2x Bacon`), gratuitos (ponto da carne, retiradas) ou pagos (`+R$ 6,00`).
4. **Itens Fracionados (Pizza Meio-a-Meio / 3–4 Sabores — *V1.0*):**
   - Bordas, massas e observações/adicionais **por metade** separados claramente na comanda da cozinha.
   - > [!CAUTION] Conformidade PROCON / CDC (Art. 39, V e X) `[FATO VERIFICADO]`
     > A maioria dos Procons estaduais/municipais (SP, Santos, Fortaleza, MG etc.) considera cobrar pizza meio-a-meio pelo **maior valor** prática abusiva, exigindo **média proporcional** (`Soma / N`). **Decisão (`ADR-08`):** o Pontus suporta ambas as regras, mas usa **Proporcional como padrão** e exibe aviso de conformidade caso o lojista ative *Maior Valor*.
5. **Combos Estruturados (*V1.0*):** preço promocional fechado com slots de escolha (ex.: escolha 1 bebida + opção upgrade batata G `+R$ 5,00`).
6. **Observações Livres + Pausa Rápida "86" em 1 Clique (*MVP*):**
   - Observação destacada em negrito/laranja para alergias (*"ALERGIA A AMENDOIM"*) ou ajustes (*"SEM CEBOLA"*).
   - **Modo 86:** acabou a picanha às 21h? Gerente ou cozinha pausa o produto/complemento em 1 toque, bloqueando imediatamente todos os caixas e garçons em tempo real via Broadcast.

> **Fronteira de Estoque:** Forçar ficha técnica completa no MVP afasta o pequeno restaurante. **MVP:** apenas toggle disponível/esgotado + estoque simples opcional de unidades (latas/garrafas). **Fase 3 (ERP):** ficha técnica fracionada em g/ml, importação XML de compras e CMV Teórico vs Real.

---

## 2. Cozinha: Roteamento por Praça, Impressora Térmica e KDS

Cada categoria/produto aponta para uma **Praça de Preparo** (`Chapa`, `Cozinha Quente`, `Forno`, `Bar/Bebidas`, `Copa`, `Expedição`). Um pedido com *1 Picanha + 2 Chopes* envia a picanha só para a Cozinha e os chopes só para o Bar.

| Critério | Impressora Térmica (ESC/POS) | KDS Web Nativo (Tablet/Monitor) | Modelo Híbrido *(Recomendado)* |
| :--- | :--- | :--- | :--- |
| **Custo / Hardware** | Impressora 58/80mm dedicada | **Qualquer tablet/TV com browser** | KDS na chapa + Térmica no caixa/expedição |
| **Ambiente Hostil** | Robusta contra calor/gordura | Exige posição protegida de vapor | Melhor dos dois mundos |
| **Métricas de Tempo** | Não mede SLA | Cronômetro verde/âmbar/vermelho + agrupamento | Métricas de preparo em tempo real |
| **Cancelamentos** | Precisa imprimir via de alerta separada | Atualiza o card instantaneamente com destaque | Zero prato desperdiçado |
| **Sacola Delivery** | Ideal p/ grampear na sacola | Não gera etiqueta física | Expedição imprime etiqueta/cupom |

### Ciclo de Vida do Item (`kds_status`)
```mermaid
stateDiagram-v2
    [*] --> pending : Adicionado ao carrinho
    pending --> sent : Enviado p/ cozinha/bar
    pending --> [*] : Removido livremente (sem perda)
    sent --> preparing : Iniciado no KDS
    sent --> canceled : PIN gerente + motivo + flag produzido?
    preparing --> ready : Marcado pronto no KDS
    preparing --> canceled : PIN gerente + motivo + flag produzido?
    ready --> served : Entregue na mesa/balcao
    served --> [*]
```
Métricas geradas automaticamente: espera na fila (`preparing_at − sent_at`), tempo de preparo (`ready_at − preparing_at`) e tempo de expedição (`delivered_at − ready_at`).
