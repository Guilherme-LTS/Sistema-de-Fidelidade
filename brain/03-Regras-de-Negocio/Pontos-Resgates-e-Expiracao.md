---
title: Regras de Negócio — Pontos, Resgates FIFO e Expiração
tags:
  - pontus
  - regras-de-negocio
  - fidelidade
  - fifo
  - pontos
updated: 2026-12-30
summary: Como funcionam o cálculo de pontos, prazo de carência, expiração, dedução FIFO em resgates e o cronjob de expiração.
---

# 🎯 Regras de Negócio — Pontos, Resgates FIFO e Expiração

Relacionado: [[00-INDEX]] | [[02-Infra-e-Integracoes/Supabase-DB-RLS-Storage]] | [[03-Regras-de-Negocio/Cashback-e-Integracao-Fidelidade]]

## 1. Lançamento de Pontos (`transacoes.service.ts`)

Quando o operador ou admin lança uma compra para um cliente via CPF:
1. **Validação de CPF**: Limpa pontuação e valida dígitos verificadores (`validateAndCleanCPF`).
2. **Cálculo de Conversão**:
   - Cada restaurante define `pointsConversionReal` (padrão: `R$ 1,00` = `1 ponto`).
   - Fórmula: `pontosGanhos = Math.floor(valorCompra / pointsConversionReal)`.
   - Se `pontosGanhos === 0`, retorna erro informando o valor mínimo de compra do estabelecimento.
3. **Carência e Validade**:
   - `availableAt = now + loyaltyGracePeriodDays` (padrão: `0` dias → disponível na hora).
   - `expiresAt = now + loyaltyExpirationDays` (padrão: `90` dias; a tela exige no mínimo `1`). Conta a partir da compra, não do fim da carência.
4. **Resolução Automática de Cliente + LGPD**:
   - Se o CPF já é cliente do restaurante (`customers`), lança direto.
   - Se não é cliente do restaurante, busca na base global (`consumer_profiles`):
     - **Já existe em `consumer_profiles`**: exige `lgpdConsentimento === true` e vincula ao restaurante (`vincularPerfilExistente`). Vale o nome que o perfil já tem; o digitado no caixa é ignorado.
     - **Não existe em `consumer_profiles`**: exige `lgpdConsentimento === true` na requisição; cria o `consumer_profile` global (o nome é opcional: o caixa pode digitá-lo no lançamento ou o consumidor preenche depois no portal) e o vínculo em `customers`.
5. **Registro e Auditoria**:
   - Insere em `transactions` com `pointsEarned = pontosGanhos` e `remainingPoints = pontosGanhos`.
   - Grava `ADD_POINTS` em `audit_logs`.

### 1.1 Desfazer um lançamento errado (`POST /transacoes/:id/desfazer`)
- **Quem**: admin e operador da própria loja. **Quando**: até 24 horas depois (`DESFAZER_LANCAMENTO_HORAS`).
- **Só vale para** lançamento de compra (`source = 'purchase'`, não bônus) com todos os pontos intactos (`remaining_points = points_earned`). Se algum ponto já virou prêmio ou venceu, é recusado.
- Usa a mesma trava do cliente que o resgate. A linha de `transactions` é **apagada**, então saldo, extrato e relatórios se corrigem sozinhos; o rastro fica em `audit_logs` (`REVERSE_POINTS`), gravado na mesma transação do banco.
- Os avisos no painel do cliente ("você ganhou", "prêmio liberado") que deixaram de ser verdade são retirados. E-mail já enviado não volta.
- Em compra híbrida, desfaz só os pontos; o cashback tem estorno próprio na tela de Cashback.
- O cadastro do cliente continua, mesmo que o lançamento desfeito tenha sido o primeiro.

### 1.2 Tela Caixa (`/admin/fidelidade`)
- Um CPF só: mostra saldo e prêmios, lança, troca e desfaz sem digitar de novo. Componentes em `frontend/src/features/fidelidade/components/` (`caixa-view`, `atendimento-cliente`, `lancamento-form`, `premios-do-cliente`, `ultimas-movimentacoes`).
- Só resposta "não encontrado" é tratada como cliente novo; falha de conexão mostra erro e pede para tentar de novo.
- Se o saldo não puder ser atualizado, a tela esconde o saldo e as trocas e oferece "Atualizar saldo"; a confirmação do lançamento continua visível.
- `POST /resgates` aceita `pointsCost` (custo que o caixa confirmou). Se o prêmio mudou de custo, responde 409 e a tela pede nova confirmação.
- O perfil `novato` vê um aviso: a API não libera nenhuma operação de caixa para ele, apesar de Equipe descrevê-lo como "Apenas saldo e resgate". Decisão em aberto.

---

## 2. Classificação do Saldo do Cliente

Em todas as consultas de saldo (`clientes.service.ts` e `consumer.routes.ts`), os pontos de cada lote (`transactions.remaining_points > 0`) são classificados em tempo real:
- **Pontos Disponíveis**: `available_at <= now()` e `expires_at > now()`.
- **Pontos Pendentes (em carência)**: `available_at > now()`.
- **Pontos Expirando**: pontos disponíveis cujo `expires_at <= now() + 30 days`.

---

## 3. Resgate de Recompensas com FIFO e Lock (`resgates.service.ts`)

1. **Transação + Row Lock Anti-Concorrência**:
   - Abre `db.transaction` e executa `SELECT id FROM customers WHERE id = ... FOR UPDATE`.
   - Impede *double-spending* caso dois cliques ou dois caixas tentem resgatar prêmios simultaneamente para o mesmo CPF.
2. **Validação de Saldo**:
   - Confere se `pontosDisponiveis >= recompensa.pointsCost`.
3. **Dedução FIFO (First-In, First-Out por data de expiração)**:
   - Busca todas as transações com `remainingPoints > 0`, `availableAt <= now` e `expiresAt > now`, ordenadas por **`expiresAt ASC`** (os pontos que vencem mais cedo são consumidos primeiro).
   - Deduz iterativamente `remainingPoints` de cada transação e grava cada abatimento na tabela de razão **`redemption_items`** (`redemptionId`, `transactionId`, `pointsDeducted`).
4. **Auditoria**: Grava `REDEEM_REWARD` em `audit_logs`.

---

## 4. Expiração Automática via Cron (`cron.controller.ts`)

- **Endpoint**: `POST /cron/expire-points` (protegido por header `Authorization: Bearer ${CRON_SECRET}`).
- **Concorrência Segura**:
  - Busca transações com `expiresAt < now()` e `remainingPoints > 0` usando `.for("update", { skipLocked: true })`.
  - Se dois workers de cron rodarem ao mesmo tempo, `SKIP LOCKED` evita processamento duplicado.
- **Rastreabilidade Contábil**:
  - Para cada lote vencido, cria um registro em `expirations`, um item em `expiration_items` apontando para a `transactionId`, zera `transactions.remainingPoints = 0` e grava `POINTS_EXPIRED` em `audit_logs`.
