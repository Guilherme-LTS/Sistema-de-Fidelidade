---
title: PDV — Perfis de Usuário, Atalhos, Ergonomia e Métricas de UX
tags:
  - pontus
  - pdv
  - ux
  - perfis
  - atalhos
  - acessibilidade
updated: 2026-12-26
summary: Matriz de UX por perfil (admin, gerente, operador, garcom, cozinha, novato) com PIN sem troca de sessão, mapa de atalhos F2–F10, scanner USB HID, SLAs de cliques/tempo, estados de rede e 8 controles Poka-Yoke.
---

# ⌨️ Perfis de Usuário, Atalhos, Ergonomia e SLAs de UX

Relacionado: [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/04-UI-e-UX/Fluxos-Wireframes-e-Telas]] | [[03-Regras-de-Negocio/Auth-B2B-vs-B2C-e-Roles]] | [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/Decisoes-Arquiteturais-ADRs]]

---

## 1. Matriz de Experiência por Perfil (`ADR-06`)

Evolução retrocompatível de `tenant_users.role` mantendo **`operador`** (Operador de Caixa/Balcão) e **`novato`** (bloqueado até aceitar convite), adicionando `gerente`, `garcom` e `cozinha` + **PIN numérico 4–6 dígitos**.

| Dimensão | Caixa (`operador`) | Garçom (`garcom`) | Cozinha (`cozinha`) | Gerente (`gerente`) | Proprietário (`admin`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Dispositivo** | Desktop/Touch `1366x768+` | Smartphone PWA `360–430px` | Tablet/TV na praça | Caixa + Celular | Laptop + Celular |
| **Tela Inicial** | `/pdv` | `/pdv/mesas` | `/kds` | `/pdv` ou `/admin/dashboard` | `/admin/dashboard` |
| **Acesso Direto** | Balcão, mesas, checkout, próprio turno (cego), histórico turno (leitura) | Abrir mesa/comanda, lançar itens, pré-conta, prontos no KDS | Fila da praça, `preparando`→`pronto`, pausa rápida 86 | Tudo do PDV + divergências caixa + histórico + 86 | Total (`/pdv`, `/kds`, `/admin/*`) |
| **Exige PIN / Bloqueado** | Cancelar venda/item enviado, estorno, desconto > teto, sangria alta (**PIN Gerente**); ver esperado antes de fechar / editar cardápio (**Bloqueado**) | Receber/fechar conta (configurável), cancelar enviado (**PIN Gerente**), `/admin/*` (**Bloqueado**) | Caixa, preços, faturamento, clientes, cancelamentos (**Bloqueado**) | Billing Stripe, excluir loja, chaves fiscais, remover `admin` (**Bloqueado**) | Apenas trava de assinatura após carência + closing-only |

> **Aprovação por PIN Sem Trocar Sessão:** quando o operador precisa de override gerencial, um modal numérico solicita o PIN do gerente **no próprio terminal**; o evento grava `operator_id` + `supervisor_id` em `audit_logs`/`order_events` e o caixa segue logado no operador sem perder 1 segundo.

---

## 2. Mapa de Atalhos de Teclado (`desktop`; ocultos em `@media (pointer: coarse)`)

| Tecla | Contexto | Ação |
| :--- | :--- | :--- |
| **`F2`** | Balcão | Foca e seleciona busca de produto/código. |
| **`F4`** | Balcão / Checkout | Foca campo **CPF Pontus (Fidelidade/Cashback)**. |
| **`F6`** | Global PDV | Alterna **Balcão ↔ Mapa de Mesas**. |
| **`F8`** | Global PDV | Abre **Gestão de Caixa** (Sangria/Suprimento/Fechamento). |
| **`F9`** | Balcão | Desconto manual rápido (PIN se acima do teto). |
| **`F10`** | Balcão / Mesas | Abre **Checkout Unificado Pontus**. |
| **`+` / `-` / `Delete`** | Balcão (fora de input) | Incrementa / decrementa / remove item selecionado. |
| **`1` a `6`** | Checkout (fora de input) | `1` Dinheiro · `2` Pix · `3` Débito · `4` Crédito · `5` VR/VA · `6` Outros. |
| **`Enter`** | Modais / Checkout | Confirma personalização, adiciona pagamento ou conclui venda (`restante = 0`). |
| **`ESC`** | Global PDV | Fecha modal/drawer ou limpa busca (nunca fecha a aba nem apaga o carrinho). |
| **`Alt + L`** | Global PDV | Bloqueio / troca rápida de operador por PIN. |

### Leitor de Código de Barras USB HID (`useBarcodeScanner`)
- Listener global `keydown` detectando rajada de teclas **`< 35ms`** + `Enter` (`length >= 6`).
- Consulta catálogo local (memória/IndexedDB) em **`< 10ms`** sem exigir foco no input.
- Suporte nativo ao parser **EAN-13 Prefixo `2`** (etiqueta de balança peso/preço!).
- Feedback multimodal: flash verde `120ms` + bip agudo opcional (`880Hz`) no sucesso; toast vermelho + bip grave duplo (`240Hz`) se inexistente/esgotado; vibração `navigator.vibrate(15)` no mobile do garçom.

---

## 3. SLAs Mensuráveis de UX & Estados de Rede

| Métrica | Alvo (SLA) | Cenário de Aceite |
| :--- | :---: | :--- |
| Cliques — Venda balcão simples | **`<= 4 cliques`** | Card → `COBRAR [F10]` → `Pix`/Dinheiro Exato → `CONCLUIR [ENTER]` *(3 toques com scanner HID)*. |
| Tempo médio — Venda simples | **`< 8 segundos`** | Do 1º toque até disparo do comprovante. |
| Tempo médio — Venda com CPF + Cashback | **`< 12 segundos`** | Inclui busca CPF, toggle `"Abater Cashback"` e conclusão. |
| Latência de UI (toque → carrinho) | **`< 50ms`** | Estado 100% otimista local. |
| Consulta Carteira Pontus (CPF) | **`< 300ms` (p95)** | Skeleton apenas dentro do card de CPF. |
| Recibo / NFC-e pós-pagamento | **`< 5 segundos`** | Impressão local `< 1,5s`; emissão fiscal assíncrona via worker. |
| Taxa de erro de clique / Curva aprendizado | **`< 1%` / `< 10 min`** | Alvos `>= 48x48px`, Lei de Fitts (`COBRAR` no canto inferior direito). |

### Feedback de Rede na `PdvTopBar`
- **`🟢 Online`:** operação 100% em tempo real.
- **`🟡 Sincronizando (N)`:** barra fina `3px` com `.animate-barberpole` (já existe em `globals.css`) enquanto drena a fila sem interromper vendas.
- **`🔴 Offline (Contingência)`:** faixa não-bloqueante (`28px`): vendas em dinheiro/POS avulso e impressão local continuam; **toggle `"Abater Cashback"` é desabilitado com aviso claro** (*"Resgate indisponível offline; CPF salvo para creditar ao reconectar"*).

---

## 4. Os 8 Controles Poka-Yoke (Prevenção de Erro Humano)

1. Bloqueio de venda com caixa fechado (evita vendas órfãs).
2. Confirmação antes de sair (`← Admin` ou `beforeunload`) com carrinho cheio.
3. Botão `CONCLUIR VENDA` desabilitado no 1º clique + `idempotencyKey` única (+ alerta anti-toque duplo se >5x o mesmo item em `< 2s`).
4. Alerta de **troco suspeito** (ex.: digitou `R$ 5.000,00` sem vírgula em conta de `R$ 50,00`).
5. Bloqueio em tempo real de **item pausado (Modo 86)** mesmo se já estava no carrinho.
6. **Fechamento Cego** real (zero viés de confirmação).
7. **Consentimento LGPD inline de 1 toque** para CPF novo (sem formulário que trava fila).
8. **Estorno rastreável:** exige `PIN Gerente` + `motivo >= 5 chars` + preview explícito do impacto no ledger Pontus antes de confirmar.
