---
title: Autenticação B2B vs B2C, Perfis e Permissões (Roles)
tags:
  - pontus
  - regras-de-negocio
  - auth
  - roles
  - b2b
  - b2c
updated: 2026-12-29
summary: Separação entre autenticação de lojistas (B2B) e consumidores (B2C), papéis de equipe e regras de bloqueio por assinatura.
---

# 🔐 Autenticação B2B vs B2C, Perfis e Permissões (Roles)

Relacionado: [[00-INDEX]] | [[01-Arquitetura/Dominios-DNS-e-Roteamento]] | [[02-Infra-e-Integracoes/Supabase-DB-RLS-Storage]]

## 1. Dois Contextos de Autenticação no Mesmo Supabase Auth

Tanto os usuários de restaurantes (B2B) quanto os consumidores finais (B2C) autenticam no **Supabase Auth** (`auth.users`), mas são separados lógica e arquiteturalmente:

| Dimensão | Contexto B2B (Restaurante / Equipe) | Contexto B2C (Consumidor Final) |
| :--- | :--- | :--- |
| **Subdomínio em Produção** | `app.usepontus.com.br` | `www.usepontus.com.br` |
| **Tabela de Perfil** | `tenant_users` (`user_id` → `auth.users.id`) | `consumer_profiles` (`auth_user_id` → `auth.users.id`) |
| **Middleware no Backend** | `requireAuth` (`request.user`) | `requireConsumerAuth` (`request.consumer`) |
| **Rotas de Frontend** | `/login`, `/cadastro`, `/admin/*` | `/acesso`, `/painel`, `/perfil` |
| **Guard no Frontend** | `AuthProvider` (acoplado às rotas B2B) | `ConsumerAuthGuard` (no layout `(consumer)`) |

> **⚠️ Regra Crítica de Sessão no Frontend (registrada em `task.md`)**:
> - O `AuthProvider` B2B **não** deve envolver rotas globais fora do escopo administrativo, para não deslogar sessões de consumidor.
> - No login do consumidor (`consumer-auth-form.tsx`), sempre executar `supabase.auth.signOut()` explícito antes de injetar a nova sessão (`setSession`) e limpar o cache do React Query (`removeQueries`) para evitar *race conditions* entre sessões antigas e novas.

### Cadastro do consumidor (CPF → login)
O vínculo entre CPF e login é feito **só pelo backend** (`consumer-signup.service.ts`), nunca pelo gatilho de `auth.users`:
1. `POST /public/consumer/signup/request-code`: envia código de 6 dígitos ao e-mail (15 min, 5 tentativas). Não informa nada sobre o CPF.
2. `POST /public/consumer/signup/verify-email`: prova o e-mail. Se o CPF já é cliente de alguma loja, devolve um código para mostrar no caixa (7 dias, 5 tentativas) e o nome da loja.
3. `POST /clientes/confirmar-acesso` (admin/operador, tela Clientes): o operador confere documento com foto e digita o código. Gera auditoria `CONFIRM_CONSUMER_ACCESS`.
4. `POST /public/consumer/signup`: cria o login com a senha e vincula o perfil. `POST .../status` informa a etapa.

- **Quem pode confirmar**: só a loja ativa **mais antiga** no histórico do CPF.
- E-mail verificado pela captação **não** dispensa o caixa.
- Loja com assinatura vencida não consegue confirmar (`402`), como qualquer outra escrita.

### Aceite dos Termos pelo lojista
- `cadastro-form.tsx` exige o aceite e envia `termsVersion` (`TERMOS_VERSAO` em `features/marketing/legal.ts`). O gatilho `handle_new_user` grava `ACCEPT_TERMS` em `audit_logs`, com a data do servidor (migration `0014`).
- `legal.ts` está completo: a caixa e as páginas legais aparecem no próximo deploy do site. **Aplique a migration `0014` antes**, ou o aceite não fica registrado.
- Mudou o conteúdo dos Termos? Atualize `vigenciaTermos` e `TERMOS_VERSAO` juntos. Lojas criadas antes do aceite não têm registro e precisam ser avisadas por e-mail.

### Privacidade por CPF e consentimento
- `consumer_profiles` é global e guarda o **primeiro** consentimento: editar o cliente ou cadastrá-lo pelo painel em outra loja não troca `consent_date` nem `consent_operator_id`. Exceção: criar a conta de consumidor grava o aceite dado pelo próprio cliente.
- O aceite de **cada loja** tem a data em `customers.created_at`. No cadastro pelo painel e em pontos, a auditoria da loja também grava `consentimentoLgpd: true` com o operador.
- **Loja sem vínculo não vê dados do perfil global**: `GET /clientes/documento/:cpf` e a carteira de cashback devolvem `nome: null` (e nenhum e-mail) enquanto o CPF não for cliente daquela loja. PIN de resgate só é enviado para clientes da loja.
- **Primeiro vínculo exige `lgpdConsentimento: true`** em pontos e cashback, mesmo que o CPF já exista em outra loja. Depois do vínculo, não se pede de novo.
- **Consulta sem senha (`quick-check`)**: existe só por loja e devolve saldo, prêmios e ofertas de bônus. Não informa nome, contato, conta, bônus já ganhos nem outras lojas. CPF que não é cliente recebe a mesma resposta de quem está sem saldo. Limite: 30 consultas a cada 10 minutos por conexão. Ver todas as lojas exige login.
- **Opt-in por canal**: autorizar WhatsApp não autoriza SMS. `sms_opt_in` só muda quando `smsOptIn` vem explícito.
- **WhatsApp por loja**: o aceite dado a uma loja não vale para outra. Regra em [[02-Infra-e-Integracoes/WhatsApp-SMS-e-Captacao-Leads]].

### Exclusão de dados (LGPD)
Rotina em `clientes/exclusao-dados.service.ts`. Vale na hora e não tem volta.

| Quem pede | Onde | O que acontece |
| :--- | :--- | :--- |
| Loja, a pedido do cliente (só `admin`) | Clientes → lixeira → `POST /clientes/:id/excluir` (CPF digitado e pedido confirmado) | Tira a pessoa **desta loja**. Outras lojas e a conta pessoal continuam. Sem conta e sem outra loja, o perfil global também some. |
| O próprio cliente | Meu Perfil → `POST /consumer/account/delete` (senha) | Apaga a pessoa de **todas as lojas**, o perfil global e o login. Se o login também é de equipe de loja, fica o acesso ao painel. |

- **Some**: nome, CPF, contatos, consentimento, avisos, códigos, comentários, motivos digitados pela loja, referências externas e os dados da pessoa em `audit_logs`.
- **Fica, sem identificação**: valores e datas de compras e resgates e a nota das avaliações. O vínculo passa ao perfil neutro `document = 'EXCLUIDO'`, único para todos, com `customers.deleted_at` preenchido.
- **Saldo**: pontos e cashback são encerrados como expiração. Estorno em cliente excluído é recusado.
- **Corrida**: quem mexe em saldo chama `lockActiveCustomer` (`shared/customer-lock.ts`) dentro da transação, e `logAuditEvent` tira os dados de cliente já excluído. Fluxo novo que credita ou debita precisa fazer o mesmo.
- **Registro**: `DELETE_CUSTOMER` na auditoria, só com o id interno e a origem (`loja` ou `cliente`).
- **Voltar ao programa**: o mesmo CPF pode se cadastrar de novo, do zero e com novo aceite.
- **Assinatura vencida não bloqueia** a exclusão feita pela loja (sem `requireSubscription`).
- **Pedido por e-mail**: não há tela interna do Pontus. Quem tem conta exclui em Meu Perfil; quem não tem, a loja exclui.
- **Coluna nova com dado de cliente?** Trate na rotina. O teste `exclusao-dados.test.ts` falha até ela ser incluída na lista. Vale para `orders.customer_document_snapshot`, do PDV.
- **Log do Supabase Auth** (`auth.audit_log_entries`): guarda o e-mail mesmo depois de apagar o login. Em produção está vazio (29/12/2026). Se for ligado, inclua a limpeza na rotina.

### Encerramento da conta da loja
Módulo `encerramento`. Só `admin`, em Configurações → Perfil do Estabelecimento, com senha e nome da loja.

1. **Pedido** (`POST /encerramento`): marca `tenants.closure_scheduled_at` para 7 dias depois, fecha pagamentos em aberto e cancela a renovação na Stripe, e avisa os administradores por e-mail. Se a Stripe falhar, a marcação é desfeita.
2. **Durante os 7 dias**: a loja funciona normalmente, a equipe vê um aviso no painel, e contratar ou reativar plano é recusado (409). `POST /encerramento/desistir` cancela o pedido; a renovação da assinatura **não** volta sozinha.
3. **Fim do prazo** (`POST /webhooks/cron/close-tenants`, chamado pelo `cron.yml`): desativa a loja, encerra as assinaturas, apaga as imagens, os dados e os logins da equipe. Se algo falhar, a exclusão no banco é desfeita e a próxima execução recomeça; a loja continua desativada, e o que já foi cancelado na Stripe ou apagado do armazenamento não volta. A execução aparece com erro no GitHub Actions.

- **Fica**: `stripe_invoices` (prazo fiscal), a linha de `tenants` sem dados (`closed_at` preenchido) e, na auditoria, só o aceite dos Termos e os registros do encerramento.
- **Continuam existindo**: clientes com conta própria ou de outra loja e logins de equipe que também são de outra loja ou de consumidor.
- **Tabela nova com `tenant_id`** é apagada sem mexer no código. **Tabela filha sem `tenant_id`** precisa de exclusão em cascata. **Coluna nova em `tenants`** é esvaziada se aceitar nulo; senão, o teste `encerramento-loja.test.ts` falha até ela ser tratada.
- **Cópia dos dados** (`GET /encerramento/copia/:tipo`): cinco planilhas CSV, disponíveis a qualquer momento, mesmo sem assinatura ativa.

---

## 2. Roles B2B (`tenant_users.role`)

O middleware `requireRole(["admin", ...])` controla o que cada membro da equipe pode fazer:

1. **`admin` (Proprietário / Administrador do Restaurante)**:
   - Acesso total ao painel `/admin/*`.
   - Único que pode gerenciar **Assinatura/Stripe** (`/billing/*`), **Configurações do Restaurante**, **Convidar/Remover Equipe** (`/usuarios/*`) e visualizar **Auditoria**. Também é o único que pode **excluir os dados de um cliente**.
2. **`operador` (Atendente / Caixa)**:
   - Focado na operação rápida de balcão/caixa: lançar pontos (`/transacoes`), resgatar recompensas (`/resgates`), cadastrar/consultar clientes (`/clientes`).
   - Sujeito ao limite de operadores do plano (`PlanLimitService.checkOperatorLimit`: máx. 10 no plano Pro/Trial, somando operadores ativos + convites pendentes).
3. **`novato` (Estado transitório)**:
   - Usuário autenticado no Supabase Auth que ainda não possui registro ativo em `tenant_users` (ex: acabou de criar conta para aceitar um convite).
   - O `requireAuth` permite ao `novato` acessar **apenas** `/auth/invitations*`, `/auth/me` e `/auth/tenants`. Qualquer outra rota retorna `403 Forbidden`.

---

## 3. Bloqueio por Inadimplência ou Fim de Trial (`requireSubscription`)

Aplicado nos módulos operacionais (`clientes`, `transacoes`, `recompensas`, `resgates`, `usuarios`):
- **Leituras (`GET`)**: Sempre liberadas, mesmo com assinatura vencida/cancelada, para que o lojista não perca visibilidade dos seus dados.
- **Mutações (`POST`, `PUT`, `PATCH`, `DELETE`)**: Exigem `subscriptionStatus === "active"` ou `"trialing"` dentro da validade de 14 dias. Exceção: excluir dados de cliente. Caso contrário, retorna **HTTP `402 Payment Required`**, acionando o modal/aviso de regularização no frontend.
