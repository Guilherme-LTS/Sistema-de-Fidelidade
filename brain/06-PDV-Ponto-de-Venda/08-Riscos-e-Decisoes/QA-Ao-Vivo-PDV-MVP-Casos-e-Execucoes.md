---
title: PDV Pontus — QA Ao Vivo (Playbook, Rodada 1 e Rodada 2 Adversarial)
tags:
  - pontus
  - pdv
  - qa
  - testes
  - ux
  - seguranca
updated: 2026-12-27
summary: Registro permanente da metodologia Zero Poluição, de todos os casos executados na Rodada 1 (caminho feliz e bugs corrigidos em c4a618d) e da Rodada 2 adversarial (caminhos não-felizes, edge cases de UX, Dark Mode e RBAC por URL).
---

# 🧪 QA Ao Vivo — Pontus PDV MVP (Rodada 1 & Rodada 2 Adversarial)

Relacionado: [[00-INDEX]] | [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] | [[06-PDV-Ponto-de-Venda/08-Riscos-e-Decisoes/Auditoria-Regressao-PDV-MVP]] | [[06-PDV-Ponto-de-Venda/04-UI-e-UX/Perfis-Atalhos-e-Ergonomia]] | [[06-PDV-Ponto-de-Venda/02-Funcionamento-PDV/Gestao-de-Caixa-e-Antifraude]] | [[05-Operacao/Log-de-Sessoes]]

> [!NOTE] Propósito deste Documento
> Este arquivo serve como **memória técnica e playbook permanente de QA** da Pontus: registra **exatamente o que já foi testado, como foi executado, quais valores reais foram observados, quais bugs reais só apareceram em navegador e como testar fluxos adversariais (não-felizes)** antes de cada release.

---

## 1. Metodologia Zero Poluição (Como os Testes São Executados)

Para validar o sistema de ponta a ponta **sem tocar na conta real de desenvolvimento (`Guilherme Teste 1`)** e sem deixar lixo no banco Supabase (`hzzujdjgyqnlhtrsfagz`):

1. **Ambiente Real Local (Cross-Origin)**:
   - Frontend: `http://localhost:3000` (Next.js 16 Turbopack — `pnpm dev`).
   - Backend: `http://localhost:4001` (Fastify 5 + `tsx watch` — `npm run dev`).
   - Banco & Auth: Supabase Pontus (`hzzujdjgyqnlhtrsfagz`) com migrations `0000`–`0016` aplicadas.
   - A separação `localhost:3000 → localhost:4001` reproduz fielmente o comportamento cross-origin de produção (`app.usepontus.com.br → api.usepontus.com.br`), expondo problemas de **preflight CORS** invisíveis para `app.inject()`.
2. **Fixture Efêmera Isolada** (scripts temporários fora do repositório git):
   - Cria 1 tenant exclusivo (`Bistrô QA Live PDV`, slug `qa-pdv-live-<timestamp>`, `subscription_status = 'active'`).
   - Cria 5 usuários temporários no Supabase Auth (`@pontus-qa.invalid`, `email_confirm: true`) vinculados em `tenant_users`:
     - `admin` — PIN `2580`, `max_discount_bps = 10000` (100%)
     - `gerente` — PIN `3691`, `max_discount_bps = 5000` (50%)
     - `operador` — PIN `4712`, `max_discount_bps = 1000` (10%)
     - `garcom` — PIN `5823`, `max_discount_bps = 0` (0%)
     - `cozinha` — PIN `6934`, `max_discount_bps = 0` (0%)
   - Cria 1 cliente sintético (`CPF 11144477735`) com lote de **R\$ 20,00** de cashback disponível e registro correspondente em `cashback_ledger`.
3. **Teardown Obrigatório Pós-QA**:
   - Remove todas as linhas do tenant temporário respeitando FKs `RESTRICT` na ordem filho → pai (`kds_ticket_items → ... → tenants`), remove `consumer_profiles` órfãos criados apenas pelo QA e apaga os 5 usuários do Supabase Auth via Admin API.
   - Validação obrigatória ao final: `DB_RESIDUAL_COUNTS` todos `0` e `AUTH_CLEANUP: 5/5 deleted`.
   - Encerra os dois processos locais de `backend` e `frontend`.

---

## 2. Rodada 1 — Live Browser QA (Caminho Feliz & Regressão Pós-P0/P1/P2)

- **Branch / Base**: `feat/ponto-de-venda` (iniciado em `22c3ad6`, finalizado com correções no commit `c4a618d`).
- **Status**: ✅ **CONCLUÍDA E APROVADA** (após correção imediata dos 6 achados abaixo).
- **Teardown confirmado**: `{"tenants":0,"tenantUsers":0,"orders":0,"createdConsumerProfile":0}` e `AUTH_CLEANUP: 5/5 deleted`.

### 2.1 O que Foi Testado e Como (Por Onda / Papel)

#### Onda 1 — Landing Page & Backoffice (`admin`)
| Caso | Como foi testado | Resultado Observado | Status |
| :--- | :--- | :--- | :--- |
| Preços Landing (Desktop) | Abertura de `http://localhost:3000/`, leitura dos 3 planos e alternância Mensal ↔ Anual. | Mensal: `R$ 99 / R$ 189 / R$ 299`; Anual: `R$ 79 / R$ 159 / R$ 249` (`R$ 948 / R$ 1.908 / R$ 2.988/ano`). Texto `"Emissão fiscal NFC-e (Em breve)"` e add-ons `"(Em breve)"` presentes. | ✅ PASS |
| Header Mobile (`375x812`) | Resize para `375x812`, verificação de bounding box e clique em `Entrar`. | Link `Entrar` visível/sem recorte (`x: 148`, `w: 41`), clicável, redirecionou para `/login`. | ✅ PASS |
| Login `admin` | Login com `qa-admin-*@pontus-qa.invalid`. | Redirecionou para `/admin/dashboard` (detectou `GET /auth/tenants` `403` isolado antes do retry `200` — **corrigido em `c4a618d`**). | ⚠️ → ✅ |
| PDV Desabilitado → Habilitado | Acesso direto a `/admin/pdv/cardapio` com `pdv_enabled = false`, clique no CTA, ativação e reload. | Exibiu `<PdvDisabledCard />` com **0 erros `403`**. CTA abriu `/admin/configuracoes?tab=cashback` (`Módulos, PDV & Cashback`). Toggle persistiu após reload. | ✅ PASS |
| Cardápio `seedDemo` + KDS sem reload | Clique em `"Criar Cardápio Inicial"` e abertura imediata do modal de nova categoria sem F5. | Criou `Pratos & Lanches`, `Bebidas`, `Sobremesas`, 3 produtos (`Hambúrguer Artesanal`, `Brownie com Sorvete`, `Refrigerante Lata 350ml`) e praças `Bar` / `Cozinha` no dropdown sem recarregar (observado pequeno lag visual de ~1 ciclo de refetch após toast). | ✅ PASS |
| Modificador obrigatório & Modo 86 | Criação de `"Ponto da Carne"` (`min=1, max=1`, `"Ao Ponto"` `R$ 0,00`, `"Bem Passado"` `+R$ 2,00`), vínculo ao hambúrguer e pausa rápida no brownie. | `PATCH` `200`, status `"Pausado"` / `"Pausa Rápida (Modo 86) 1"` no `Brownie com Sorvete`. | ✅ PASS |
| Salões, Mesas & Terminal | Criação de `Salão Principal`, mesas `M1`, `M2`, `M3` e terminal `Caixa 01` (`CX-02`). | Criação OK; **gap identificado**: formulários de mesa não tinham seletor de `status` (`Livre`/`Reservada`/`Bloqueada`) — **corrigido em `c4a618d`**. | ⚠️ → ✅ |
| Logout `admin` | Clique em `"Sair da conta"`. | Retornou limpo para `/login`. | ✅ PASS |

#### Onda 2 — Balcão, Caixa, Checkout, Desconto & Blind Close (`operador`)
| Caso | Como foi testado | Resultado Observado | Status |
| :--- | :--- | :--- | :--- |
| RBAC `<AuthGuard>` | Login `operador` → acesso direto a `/admin/pdv/relatorios`. | Bloqueio `"Acesso Negado"` com botões `"Ir para minha área inicial"` e `"Sair da conta"`. | ✅ PASS |
| Abertura de Caixa & Suprimento | Abrir `CX-01` com `R$ 200,00` → pressionar `F8` → registrar `supply_in` de `R$ 10,00`. | **0 erros `403`** em `getCashShiftSummary`; `POST .../movements` `201` sem `balanceAfterCents` no JSON retornado. | ✅ PASS |
| Modo 86 no Balcão | Clique no produto `Brownie com Sorvete` (`ESGOTADO`). | Bloqueado com toast `"Brownie com Sorvete está pausado (Modo 86)."`, não entrou no carrinho. | ✅ PASS |
| Modificador obrigatório | Clique em `Hambúrguer Artesanal` → tentativa sem escolher opção → seleção `"Bem Passado"`. | Botão `ADICIONAR` travado até escolha; adicionado por `R$ 34,90`. | ✅ PASS |
| Troca Rápida (`Alt+L`) | `Alt+L` → PIN `gerente` (`3691`) → restauração do usuário principal. | `POST /auth/verify-pin` `200`, badge atualizado e botão `"Voltar para usuário principal"` restaurou `operador`. | ✅ PASS |
| Desconto `[F9]` acima da alçada | Valor `R$ 8,48` (`20% > 10%`) → teste com PIN errado `9999` → teste com PIN `admin` `2580`. | 1ª passada aceitou `9999` sem chamar API (**corrigido em `c4a618d`**). Pós-fix: `9999` rejeitado (`403`, desconto não aplicado) e `2580` aprovado (`total R$ 33,92`). | ⚠️ → ✅ |
| Busca CPF, LGPD & Preview ADR-08 | Lookup `11144477735` (`R$ 20,00` CB), CPF novo `09876543229`, abate `R$ 5,00` CB. | Checkbox LGPD iniciou **desmarcado (`false`)**. Líquido `R$ 28,92`, preview `+R$ 2,89 CB | +28 pts`. | ✅ PASS |
| Overpaid em método não-dinheiro | PIX `R$ 40,00` > `R$ 28,92` → clicar `CONCLUIR VENDA`. | 1ª passada deixou submeter (**corrigido em `c4a618d`**). Pós-fix: warning `"Cartão/Pix não aceita valor maior que o restante."` e **0** POSTs enviados. | ⚠️ → ✅ |
| Venda Real (Dinheiro + Cashback) | Dinheiro `R$ 50,00` + Cashback `R$ 5,00` + `Sem recibo`. | 1ª passada bloqueada por **CORS `x-terminal-id`** (**corrigido em `c4a618d`**). Pós-fix: `POST /pdv/orders` **`201`** (Pedido `#1`), `POST .../items` **`201`** (x2), `PATCH .../discount` **`200`**, `POST .../checkout` **`200`**, **0 erros de CORS**, troco **`R$ 21,08`**. | ⚠️ → ✅ |
| Blind Close Real (`F8`) | Fechamento cego com `R$ 128,92` (`R$ 100,00` fundo + `R$ 28,92` dinheiro líquido). | `Esperado: R$ 128,92` · `Informado: R$ 128,92` · `Diferença: R$ 0,00` · `Pedidos pagos / cancelados: 1 / 0` · `Total de vendas: R$ 33,92` · `Cashback Usado: R$ 5,00`. | ✅ PASS |
| Logout direto `PdvTopBar` | Clique em **Sair** na barra superior de `/pdv`. | 1ª passada não possuía botão direto para `operador` (**corrigido em `c4a618d`**). Pós-fix: logout limpo para `/login`. | ⚠️ → ✅ |

#### Onda 3 — Mesas (`garcom`), Cozinha (`cozinha`) & Retaguarda/Estorno (`gerente`)
| Caso | Como foi testado | Resultado Observado | Status |
| :--- | :--- | :--- | :--- |
| Home e TopBar `garcom` | Login `garcom`. | Redirecionou automático para `/pdv/mesas` (sem lockout). `PdvTopBar` exibiu apenas `Sair`, `Balcão`, `Mesas`. | ✅ PASS |
| Mesa bloqueada `M3` | Clique em `M3` (`blocked`). | Toast `"Mesa M3 está bloqueada e não pode ser aberta no momento."`. | ✅ PASS |
| Abertura `M1` sem caixa aberto | Abrir `M1` com turno fechado. | Redirect `/pdv?orderId=7d326e26-...` (UUID real), bypass de `<CashClosedGate />`. | ✅ PASS |
| `fireOrder` & Cancelamento pós-KDS | Enviar `Refrigerante` + `Hambúrguer`, cancelar `Refrigerante` com PIN `2580`. | `POST .../fire` `200`, itens permaneceram visíveis. `DELETE .../items/...` enviou `x-supervisor-pin: "2580"` no **header** (não query string). *(Durante oscilação Supabase ocorreu crash `pg.Pool` — **corrigido em `c4a618d`**).* | ⚠️ → ✅ |
| Transferência `M1 → M2` | Drawer `M1` → `Transferir` → `M2`. | `POST .../transfer` `200`, `M2` ocupada (`Pedido #2`, `R$ 36,19`), `M1` livre. | ✅ PASS |
| Home, TopBar & Ciclo KDS (`cozinha`) | Login `cozinha` → `/kds` → `Iniciar → Pronto → Concluir → Recall`. | Redirect automático `/kds`, apenas `Sair` + `KDS`. Comanda `#2 Mesa M2` avançou e `Recall` restaurou para `ready`. *(Item `Refrigerante` era único na praça `Bar`, portanto o ticket `Bar` inteiro saiu da fila ativa).* | ✅ PASS |
| Dashboard, Sidebar & Legado (`gerente`) | Login `gerente` → `/admin/dashboard` → `/admin/clientes`. | **0 erros `403`**. `Sidebar` ocultou `Equipe`, `Auditoria`, `Notificações`. `/admin/clientes` carregou `Cliente QA Cashback`. | ✅ PASS |
| Status da mesa em `/admin/pdv/mesas` | Editar mesa `M3`. | Novo dropdown **Status da mesa** exibiu `"Bloqueada / Manutenção"` selecionado. | ✅ PASS |
| Relatórios BRT & Exceções | `/admin/pdv/relatorios` — inspeção de query params e cards. | Todos os 5 endpoints enviaram `from=2026-11-28&to=2026-12-27` (BRT, sem `Z`). `Exceções Antifraude` mostrou `Itens Cancelados (Pós-Cozinha): R$ 7,50 (1 pós-KDS)` (`QA Garçom PDV`) e `Descontos Concedidos: R$ 8,48 (1 pedido, 20.0%)` (`QA Admin PDV`). | ✅ PASS |
| Estorno 4-way (`#1`) | `/pdv/historico` → `Estornar (PIN)` em `#1` (`R$ 33,92`) com PIN `2580`. | `POST .../cancel` `200`: `CB gerado R$ 2,89 (estornado)`, `CB abatido R$ 5,00 (devolvido)`, `28 pts (estornados)`, aviso correto de ausência de turno aberto para saída automática de dinheiro. | ✅ PASS |

### 2.2 Bugs Reais Encontrados na Rodada 1 & Corrigidos em `c4a618d`
1. **`[P0 Blocker]` CORS Preflight**: `X-Terminal-Id` e `Idempotency-Key` faltavam em `backend/src/config/cors.ts` (bloqueava toda criação de pedido cross-origin). Coberto por teste `OPTIONS /pdv/orders`.
2. **`[P0 Estabilidade]` Crash `pg.Pool`**: Ausência de `.on("error")` em `pool` e `appPool` (`backend/src/infra/database/db.ts`) derrubava o processo Node.js em quedas transitórias do Supabase Pooler.
3. **`[HIGH]` Desconto `[F9]` em carrinho local**: Não validava PIN contra `/auth/verify-pin`. Corrigido com `verifySupervisorPinOnly()` + erro inline `role="alert"`.
4. **`[MEDIUM]` Overpaid não-dinheiro no Checkout**: `handleCompleteSale` não replicava a trava de `handleAddPayment`. Corrigido.
5. **`[LOW/UX]` `activeTenantId` residual no `login()`**: Limpo antes de `/auth/tenants` para evitar `403` na troca de usuário no mesmo navegador.
6. **`[LOW/UX]` `PdvTopBar`, badge `ENTER` e status de mesa**: Botão direto **Sair**, nome completo truncado, ajuste do `<kbd>ENTER</kbd>` no `CONCLUIR VENDA` e seletor **Status da mesa** (`Livre` / `Reservada` / `Bloqueada / Manutenção`).

### 2.3 Limitações do Ambiente Automatizado
- **Modo Offline (`navigator.onLine = false` / CDP offline)**: Não suportado pelo `webview_browser`; requer smoke manual rápido no Chrome DevTools → Network → Offline.
- **Diálogo Nativo `window.print()`**: Clicar em `Imprimir Fechamento 80mm` acionou o fluxo sem erro de popup bloqueado, mas o diálogo nativo do SO congela a aba automatizada.
- **Rate Limit de `/auth/verify-pin`**: Limite intencional de `5 req/min` (testar no máximo 1 PIN errado por bloco).

---

## 3. Rodada 2 — QA Adversarial (Caminhos Não-Felizes, Edge Cases & UX)

- **Branch**: `feat/ponto-de-venda` (iniciado sobre `c4a618d`).
- **Status**: ✅ **CONCLUÍDA** (novos bugs de RBAC, validação e UX corrigidos + backlog explícito de gaps de produto documentado abaixo).
- **Teardown confirmado**: `{"tenants":0,"tenantUsers":0,"orders":0,"createdConsumerProfile":0}` e `AUTH_CLEANUP: 5/5 deleted`.

### 3.1 Resultados Executados — Onda A (`admin`: Catálogo & Mesas)
- [x] **Validação negativa de produto**: nome vazio (`"Informe o nome do produto."`) e preço vazio/`0,00`/`-10,00` (`"Informe um preço de venda maior que zero."`) bloqueados client-side (`0` POSTs).
- [x] **Produto pesável (`Buffet por Quilo`)**: criado com unidade `KG (Quilograma)` e preço `R$ 69,90` (`201 Created`).
- [x] **Produto com controle de estoque (`Cerveja Artesanal 600ml`)**: **Gap encontrado** — o formulário de produto **não expõe** toggles/campos de `trackInventory` / `stockQuantityMillis` / `minStockMillis` (embora a API já suporte). Para testar o limite na Onda B, `track_inventory = true, stock_quantity_millis = 2000` foi configurado direto no Postgres.
- [x] **Modificador `minSelect > maxSelect` (`Mín=3, Máx=1`)**: com 1 opção, backend rejeitou `400`; com 3 opções, **bug encontrado** em `cardapio-admin-view.tsx:370` que coagia silenciosamente `maxSelect = Math.max(minSelect || 1, Number(grpMax) || 1)` para `3` (**corrigido**).
- [x] **Mesa `M3` criada já como `Reservada`** pela UI (`Status da mesa`) + **mesa duplicada `M1`** bloqueada com **`409 Conflict`** + **SLA KDS `alertMin < targetMin`** bloqueado client-side.
- [x] **Overflow horizontal em `/admin/pdv/cardapio` (`1086px`)**: coluna direita transbordava escondendo `Novo Produto` e `Ações` (**corrigido** com `min-w-0` no `<Card>`).

### 3.2 Resultados Executados — Onda B (`operador`: Balcão Não-Feliz, Dark Mode & Quebra)
- [x] **`<CashClosedGate />`**: bloqueou vendas em `/pdv` antes de abrir turno.
- [x] **Guardrails `F8`**: fechamento cego vazio acionou `window.confirm("Confirmar fechamento cego com R$ 0,00 em gaveta?")`; **sangria `R$ 20,00`** (`201`, sem `balanceAfterCents`); **sangria excessiva `R$ 500,00` (> `R$ 80,00`)** bloqueada com `400 Saldo insuficiente`.
- [x] **Busca `"zzz-inexistente"` + `Enter`**: exibiu `"Nenhum produto encontrado"` sem toast falso de código de barras.
- [x] **Pesável `0,350 kg` (`Buffet por Quilo`)**: **Gap de UX encontrado** — clicar no card adiciona `1x` (`R$ 69,90`) direto e o editor usa stepper inteiro `-/+` (sem modal de peso decimal).
- [x] **`maxSelect = 2` (`Extras`)**: bloqueou a 3ª opção (`2/2`). **Melhorias aplicadas** em `customization-modal.tsx`: grupos obrigatórios ordenados primeiro, botão `+` desabilitado visualmente no limite e ajuste do `<kbd>ENTER</kbd>`.
- [x] **Estoque limite (`Cerveja Artesanal 600ml`, estoque `2`)**: **Gap encontrado** — `+` permitiu `3` unidades no carrinho sem aviso imediato.
- [x] **Guarda `cartHasItems`**: clicar em `Mesas` abriu confirmação e cancelar preservou o carrinho (`R$ 54,90`).
- [x] **Desconto `[F9]`**: `999,00` → clamped em `100,00%`; `R$ 2,00` (dentro da alçada `10%`) aplicou sem PIN; `Remover` restaurou total; **PIN de não-supervisor (`4712`)** em `R$ 20,00` foi rejeitado imediatamente com alerta inline `role="alert"`.
- [x] **Checkout `F4`**: badge `ENTER` do `CONCLUIR VENDA` limpo (sem corte); CPF inválido `12345678900` bloqueado; **Pedido `#1` (`R$ 54,90`)** em pagamento misto 3-vias (`Crédito R$ 10,00` + `Pix R$ 10,00` removido/reinserido + `Dinheiro R$ 40,00`, troco `R$ 5,10`) anônimo (`LGPD = false`, `customerId: null`); **Pedido `#2` (`R$ 7,50`)** com CPF novo `09876543229` + `LGPD = true` (`Maria QA Novo`, `customerId: 1588`).
- [x] **Blind Close com quebra intencional `-R$ 5,00`**: `Esperado: R$ 122,40` · `Informado: R$ 117,40` · **`Quebra de Caixa: -R$ 5,00`** · `2 / 0` · `Total: R$ 62,40`.
- [x] **Dark Mode & Tablet `768x1024`**: contraste aprovado em `/pdv` e `/pdv/mesas`; **bug de sobreposição encontrado** na `PdvTopBar` (`768px` e `1086px`) — **corrigido** (`whitespace-nowrap shrink-0` na pill `CX-01` e grupo central `Online`/`CX-01` exibido a partir de `lg:flex`).

### 3.3 Resultados Executados — Onda C (`garcom`, `cozinha`, `gerente`)
- [x] **`M3` exibida como `Reservada`** (não `"Livre"`).
- [x] **Cancelamento parcial na mesma praça `Cozinha`**: cancelado apenas `"Bem Passado"` de 2 hambúrgueres em `#3 Mesa M1` (`200`). No `/kds`, a mesma comanda exibiu **`"Ao Ponto"` ativo** E **`"Bem Passado"` riscado em vermelho com badge `CANCELADO`**.
- [x] **`Juntar (Merge)` `M2 → M1`**: `200 OK`, `M2` voltou a `Livre`, `M1` somou ambos (`R$ 44,44`). *(Observação UX: card `M2` exibiu `R$ 0,00 (0 item(ns))` imediatamente antes de refresh.)*
- [x] **`Dividir` (3 pessoas)**: `3 × R$ 14,82 = R$ 44,46` (`Math.ceil`, zero centavos perdidos).
- [x] **RBAC URL Guessing (BUG REAL ENCONTRADO & CORRIGIDO)**:
  - Antes da correção: `garcom` acessava `/pdv/historico` e `/kds`; `cozinha` acessava `/pdv`, `/pdv/mesas` e `/pdv/historico`.
  - **Corrigido**: `<AuthGuard allowedRoles={[...]}>` adicionado nas 4 páginas `(pdv)/` (`kds`, `pdv`, `pdv/mesas`, `pdv/historico`) e **revalidado ao vivo** (`"Acesso Negado"` em todas!).
  - `gerente`: `/admin/equipe`, `/admin/auditoria`, `/admin/notificacoes` e `/admin/configuracoes` já bloqueados com `"Acesso Negado"`.
- [x] **Pagamento Parcial (`50% PIX` + `50% Dinheiro`)**: banner claro, cashback desabilitado, `M1` manteve `R$ 22,22` aberto e liberou ao quitar. *(Decisão/nuance observada: adicionar item extra em mesa `partially_paid` é permitido, desde que o total não caia abaixo de `paidCents`.)*
- [x] **`/pdv/historico`**: busca `"Maria"`, filtros `Pagos`/`Cancelados`, rejeição de PIN `9999` (`403`), estorno `#1` (`2580`, `200`). **Bug de refresh encontrado** (painel de detalhes continuava exibindo `Pago` até re-clicar) — **corrigido** com `queryClient.setQueryData`.
- [x] **`/admin/pdv/relatorios`**: `from > to` bloqueado client-side (`0` `500`s); `Exceções Antifraude` mostrou **`Quebra -R$ 5,00 (1x)`**, **`Sangria R$ 20,00 (1x)`** e **`Pedidos Cancelados: 1`** (`M2` mesclada **excluída**).
- [x] **Exclusão de praça KDS em uso (`Cozinha`)**: bloqueada com **`409 Conflict`**.

### 3.4 Backlog de Melhorias Futuras (Pós-Rodada 2)
*(Todos os gaps de produto abaixo foram **implementados e revalidados na Rodada 3** — ver seção 4.)*

---

## 4. Rodada 3 — Fechamento dos Gaps & Revalidação Integral (2026-12-27)

- **Branch**: `feat/ponto-de-venda` (sobre `82b707a`).
- **Status**: ✅ **CONCLUÍDA E APROVADA (`0` erros de console, `0` HTTP >= 400 inesperados)**.
- **Teardown confirmado**: `{"tenants":0,"tenantUsers":0,"orders":0,"createdConsumerProfile":0}` e `AUTH_CLEANUP: 5/5 deleted`.

### 4.1 Gaps Implementados Antes da Rodada 3
1. **UI de Estoque em `/admin/pdv/cardapio`** (`cardapio-admin-view.tsx`): switch `Controlar estoque`, `Estoque inicial`, `Estoque mínimo (alerta)`, ajuste rápido (`+/-` com motivo `restock`/`waste`/`audit_adjust` via `adjustProductStock`), badges de saldo na tabela e releitura do item atualizado ao abrir `Editar Produto` (pós-Modo 86).
2. **Modal de Peso Decimal (`KG`/`G`/`L`) & Trava de Estoque no Carrinho** (`customization-modal.tsx`, `counter-pos-view.tsx`): input decimal vírgula pt-BR com chips rápidos (`0,250`, `0,350`, `0,500`, `1,000` / `100g–1000g`), cálculo em `quantityMillis`, bloqueio imediato no card / botão `+` / modal acima de `stockQuantityMillis`, badges de estoque nos cards e `refreshCatalog()` após checkout.
3. **Flattening de `openOrderSummary` nas Mesas & Pill Dark Mode** (`pdv-order-actions.ts`, `tables-view.tsx`, `counter-pos-view.tsx`): `listTablesLive()` achata `openOrderSummary` para `totalCents`/`itemCount`/`orderNumber`, `counter-pos-view` invalida `["pdv", "tables"]` nas mutações de mesa, e a pill ativa de filtro usa verde Pontus (`bg-primary`).
4. **Toast de Pagamento Parcial & Larguras de Modais** (`checkout-modal.tsx`, `counter-pos-view.tsx`, `customization-modal.tsx`, `cash-register-modal.tsx`, `history-view.tsx`, `cardapio-admin-view.tsx`):
   - Toast específico `"Pagamento parcial de R$ X registrado no Pedido #Y!"`.
   - **Causa raiz corrigida dos modais espremidos em `512px`**: `DialogContent` base do shadcn possui `sm:max-w-lg`, que sobrescrevia `max-w-5xl` e `max-w-2xl`! Alterado para `sm:max-w-5xl` (`CheckoutModal`) e `sm:max-w-2xl` (`CustomizationModal` e `CashRegisterModal`).
   - `min-w-[3.25rem]` no contador `0,500` do carrinho, `xl:grid-cols-[240px_1fr]` em `/admin/pdv/cardapio` (`1086px`) e `queryClient.setQueriesData` em `/pdv/historico` para atualizar a lista esquerda instantaneamente pós-estorno.

### 4.2 Resultados Verificados ao Vivo na Rodada 3
| Cenário | Resultado Observado | Status |
| :--- | :--- | :--- |
| **`minSelect > maxSelect`** (`Mín=3, Máx=1`, 3 opções) | Bloqueado client-side (`"A seleção máxima não pode ser menor que a seleção mínima."`, `0` POSTs). | ✅ PASS |
| **UI de Estoque (`Cerveja Artesanal 600ml`)** | Criada pela UI (`Controlar estoque = ON`, inicial `2`, mínimo `1`), badge `Est.: 2 UN`, ajuste rápido visível no modal. | ✅ PASS |
| **Modo 86 + `Editar Produto`** | Pausado → `"Disponível no PDV"` desmarcado; despausado → marcado. | ✅ PASS |
| **Pesável `Buffet por Quilo` (`0,350 → 0,500 kg`)** | Abriu direto no input decimal `KG` (`R$ 24,47` → `R$ 34,95`), `<kbd>ENTER</kbd>` dentro do botão. | ✅ PASS |
| **`CustomizationModal` (`Hambúrguer Artesanal`)** | Obrigatória `1. Ponto da Carne *` apareceu antes de `2. Extras (0/2)`; `+` desabilitado visualmente em `2/2`. | ✅ PASS |
| **Trava de Estoque (`2 → 0`)** | 3ª unidade bloqueada no carrinho; após venda (`201`/`200`), card virou `SEM ESTOQUE` e bloqueou novos cliques. | ✅ PASS |
| **Blind Close (`R$ 207,85`)** | `Esperado: R$ 207,85` · `Informado: R$ 207,85` · `Diferença: R$ 0,00`. | ✅ PASS |
| **Dark Mode pill `"Qualquer"`** | Pill ativa exibiu verde Pontus (`bg-primary text-primary-foreground`). | ✅ PASS |
| **`openOrderSummary` (`M2` & `Juntar`)** | Card `M2` e modal `"Juntar em M1"` exibiram **`R$ 8,25`** (`1 item`) — zero `R$ 0,00`; merge `M2→M1` = `R$ 44,44`. | ✅ PASS |
| **Tablet `768x1024` `PdvTopBar`** | **ZERO overlap / `[occluded]`** em `/pdv/mesas` e `/pdv` (grupo central oculto abaixo de `lg`). | ✅ PASS |
| **Toast Pagamento Parcial** | Exact text: **`"Pagamento parcial de R$ 22,22 registrado no Pedido #2!"`**. | ✅ PASS |
| **`/pdv/historico` Refresh Instantâneo** | Estorno `#1` (`2580`, `200`, após `Suprimento R$ 50,00`) atualizou o painel de detalhes imediatamente para `Cancelado` sem re-clicar/recarregar. | ✅ PASS |
| **RBAC URL Guessing (3 papéis)** | `garcom` bloqueado em `/pdv/historico` e `/kds`; `gerente` bloqueado em `/admin/configuracoes`; `cozinha` bloqueado em `/pdv` e `/pdv/mesas`. | ✅ PASS |

### 4.3 Únicos Itens Manuais Restantes (Antes do 1º Piloto em Loja)
- Smoke manual no Chrome DevTools → **Network → Offline** (emulação offline indisponível no navegador automatizado).
- Teste físico de **impressão térmica 80mm** (evitando diálogo nativo bloqueante no ambiente automatizado).

---

## 5. Pacote de Refinamento Pré-Merge — 11 Melhorias & Smoke Visual (2026-12-28)

- **Branch**: `feat/ponto-de-venda` (sobre `e74a731`, mantendo `Ambiente-DEV` e `main` em `69e8005`).
- **Status**: ✅ **CONCLUÍDO E APROVADO (`0` erros/warnings em `backend/src/modules/pdv` e `frontend/src/features/pdv`, `0` erros de console, `0` HTTP >= 400)**.
- **Teardown confirmado**: `{"tenants":0,"tenantUsers":0,"orders":0,"createdConsumerProfile":0}` e `AUTH_CLEANUP: 5/5 deleted`.

### 5.1 Melhorias Aplicadas (Backend, CI & Frontend)
1. **Guarda atômica de estoque no backend (`orders.service.ts`)**: `gte(catalogProducts.stockQuantityMillis, ...)` em `addOrderItem` e `updateOrderItem` (via subtração SQL), retornando `409 Conflict` sem saldo negativo + 3 casts `as any` removidos.
2. **Logging estruturado Pino (`pdv-loyalty.bridge.ts`)**: 5 `console.error` substituídos por `logger.error({ err, tenantId, customerId }, ...)`.
3. **Zero warnings ESLint em `backend/src/modules/pdv`**: removidos warnings de variáveis não usadas e comentário `eslint-disable` supérfluo em `cash-register.service.ts` e `orders.routes.ts`.
4. **CI para `Ambiente-DEV` (`.github/workflows/ci.yml`)**: adicionado gatilho `push`/`pull_request` em `Ambiente-DEV` e atualizado nome do step para `Apply SQL Migrations (0011-0016)`.
5. **Teste de regressão (`pdv-p1-p2-regression.test.ts`)**: novo caso validando bloqueio `409` em `addItem`/`updateItem` acima de `stockQuantityMillis` (`26/26` suítes, `127/127` testes).
6. **Helpers centralizados de quantidade/estoque (`frontend/src/features/pdv/lib/pdv-quantity.ts`)**: `isFractionalUnit`, `parseDecimalPtBr`, `formatDecimalPtBr`, `parseStockMillis` e `formatStockValue` reutilizados em `customization-modal.tsx`, `cardapio-admin-view.tsx` e `counter-pos-view.tsx`.
7. **Coerência de estoque em mesa + refresh pós-estorno (`counter-pos-view.tsx`, `history-view.tsx`)**: trava de estoque mantida com `activeOrder` aberta, `refreshCatalog()` após mutações de mesa e após estorno no histórico.
8. **Estados `isError` com retry (`history-view.tsx`, `tables-view.tsx`, `kds-view.tsx`)**: fallback resiliente com botão `"Tentar novamente"`.
9. **Fim de `window.confirm()` (`cash-register-modal.tsx`, `pdv-top-bar.tsx`)**: todas as 4 confirmações substituídas por `<AlertDialog>` nativo Pontus (`pending_ops`/`zero_cash`, navegação com carrinho e descarte DLQ).
10. **Contraste Dark Mode & acessibilidade (`cardapio-admin-view.tsx`, `mesas-admin-view.tsx`, `relatorios-pdv-view.tsx`)**: badges `+18`, `bill_requested`/`reserved`, `CURVE_META.B`, alertas e `Exceções Antifraude` ajustados para Dark Mode; `aria-label` + `title` nos 14 botões `size="icon"`.
11. **Acabamento de borda da aba `Status` (`cash-register-modal.tsx`) e wrap na tabela do cardápio (`cardapio-admin-view.tsx`)**: `border-transparent focus-visible:ring-0 data-[state=active]:border-border` nas abas do caixa e `flex-wrap` + `min-w-0 break-words` na célula de produto/badges eliminando overflow de `53,58px` em `1086x919`.

### 5.2 Smoke Visual Ao Vivo (Resultados)
| Checkpoint | Resultado | Status |
| :--- | :--- | :--- |
| **`/admin/pdv/cardapio` (`1086x919`) pós-`flex-wrap`** | `tableBox.width === wrapperBox.width` (`723px === 723px`, **`overflowPx: 0`**); `Est.: 2 UN` quebrou em 2ª linha e ícones `Editar`/`Remover` 100% visíveis (`right: 1017 <= 1025`). | ✅ PASS |
| **`aria-label`/`title` nos botões `size="icon"`** | Confirmados no DOM em `/admin/pdv/cardapio` e `/admin/pdv/mesas` (`Terminais de Caixa`). | ✅ PASS |
| **Dark Mode nos badges admin** | `+18`, `Est.: 2 UN`, `Exceções Antifraude` e `Ativo` (terminais) com bom contraste. | ✅ PASS |
| **Aba `Status` (`Caixa F8`)** | Borda neutra limpa (`border-border`), sem anel/borda verde residual. | ✅ PASS |
| **`<AlertDialog>` `Fechamento Cego` vazio** | Abriu diálogo Pontus `"Confirmar fechamento com R$ 0,00?"` (zero `window.confirm`). | ✅ PASS |
| **Modal fracionário (`sm:max-w-2xl`) + `0,500` no carrinho** | `672px` de largura; `"ADICIONAR • R$ 34,95"` + `ENTER` em linha única; `0,500` separado do `+` sem sobreposição. | ✅ PASS |
| **`<AlertDialog>` navegação com carrinho (`Mesas`)** | Abriu diálogo Pontus `"Há itens não salvos no carrinho"` (zero `window.confirm`); carrinho preservado ao cancelar. | ✅ PASS |
| **Checkout (`sm:max-w-5xl`) + CPF + Troco** | `1024px` de largura; `098.765.432-29` completo; `LÍQUIDO`/`RESTANTE`/`TROCO` alinhados sem wrap/overlap. | ✅ PASS |
| **Venda `#1` → Estorno PIN `2580` → Sync & Estoque** | Pós-venda virou `SEM ESTOQUE`; pós-estorno **lista esquerda E detalhe** viraram `Cancelado` sem reload; retorno a `/pdv` restaurou **`Est.: 2 UN`**. | ✅ PASS |

### 5.3 Observações Menores (Não-Bloqueantes / Backlog V1.0)
- **Dark Mode toggle em `/admin/*`**: hoje o alternador está apenas na `PdvTopBar` (`/pdv`), não no header administrativo.
- **Logo `"us"` no sidebar em Dark Mode**: contraste discreto do verde escuro sobre fundo escuro.
- **Scroll interno no modal de estorno (`1280x800`)**: botão final exige rolagem curta dentro do diálogo.
- **Itálicos/itens manuais pré-piloto**: smoke offline via DevTools e impressão térmica física 80mm.
