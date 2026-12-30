---
title: Log de Sessões e Decisões
tags:
  - pontus
  - operacao
  - changelog
updated: 2026-12-30
summary: Registro cronológico enxuto do que foi feito em cada sessão de desenvolvimento com IA.
---

# 📓 Log de Sessões e Decisões

Relacionado: [[00-INDEX]]

> **Instrução para IA:** Ao finalizar uma implementação relevante, adicione uma entrada curta no topo desta lista com data, resumo do que mudou e arquivos principais afetados.

---

## 2026-12-30 — Botões do Caixa parados depois do lançamento
- Teste em produção mostrou os botões "Próximo cliente" e "Desfazer" descendo quando o saldo novo chegava; o clique podia cair no vazio.
- `atendimento-cliente.tsx`: saldo, carência e frase do prêmio previstos ficam invisíveis guardando o espaço até a resposta. Texto novo que dependa do saldo nesse cartão deve seguir o mesmo padrão.
- Medido com a resposta atrasada: cliente novo e existente, com e sem carência, computador e celular.

## 2026-12-30 — Aviso pronto no WhatsApp, pelo Caixa
- Depois do lançamento, o Caixa abre o WhatsApp da loja com o texto pronto. O número pode ser cadastrado ali, com autorização do cliente. Regras em [[02-Infra-e-Integracoes/WhatsApp-SMS-e-Captacao-Leads]].
- O aceite de WhatsApp passou a valer por loja. Contagem de alcance e cópia dos dados seguem a mesma regra.
- **Aplique a migration `0016` em produção antes do deploy do backend**: ele já lê as colunas novas.
- Produção conferida: nenhum cliente com celular ou aceite gravado, nada a migrar. `/auth/me` passou a trazer `tenant_slug`.
- Privacidade explica o aceite por loja e como retirar; os Termos não mudaram.

## 2026-12-30 — Cartaz da loja com QR Code
- Nova tela `/admin/cartaz`: a loja escolhe tamanho, frase e prêmios e imprime ou salva em PDF. Detalhes em [[02-Infra-e-Integracoes/WhatsApp-SMS-e-Captacao-Leads]]. Sem migration e sem mudança no servidor.
- O cartaz não é montado para loja só com cadastro (sem pontos nem cashback) nem para loja sem slug; a tela explica o motivo.
- O login do painel agora limpa os dados em cache da conta anterior na mesma aba.
- Quem mudar a arte deve gerar o PDF com nomes longos: a altura da folha é fixa e o QR Code fica embaixo.

## 2026-12-30 — Caixa com um CPF só e desfazer lançamento
- A tela Fidelidade virou **Caixa**: saldo, lançamento, troca por prêmio e correção no mesmo atendimento. O endereço `/admin/fidelidade` não mudou.
- Novo `POST /transacoes/:id/desfazer` (24 horas, pontos intactos, com auditoria). Regras em [[03-Regras-de-Negocio/Pontos-Resgates-e-Expiracao]]. Sem migration.
- Publicar o servidor antes do site ou junto: a tela nova depende da rota de desfazer.
- Em aberto: o perfil Novato não consegue consultar nem trocar, apesar do que a tela Equipe diz.

## 2026-12-29 — Limites de tentativas por conexão real
- `request.ip` passou a vir de `backend/src/shared/http/client-ip.ts`; vale para limites, auditoria e consentimentos. Regras em [[01-Arquitetura/Stack-e-Ambientes]].
- Depois de publicar, conferir em produção que duas conexões diferentes têm contadores separados.

## 2026-12-29 — Saldo por CPF só na página da loja
- Decisão do fundador: sem senha, a pessoa vê só o saldo da loja em que está. A consulta geral (`/public/consumer/quick-check`) foi removida, e `/acesso` abre no login.
- Regras em [[03-Regras-de-Negocio/Auth-B2B-vs-B2C-e-Roles]]. Privacidade atualizada; os Termos não mudaram. Sem migration.
- Links dos e-mails (`/painel/<loja>`) levam quem não tem sessão para `/fidelidade/<loja>`.
- Publicar servidor e site juntos: o servidor novo não atende a consulta geral do site antigo.

## 2026-12-29 — Encerramento da conta da loja
- O admin encerra a conta no painel, com 7 dias para desistir (prazo escolhido pelo fundador), e baixa cópia dos dados em CSV. Regras em [[03-Regras-de-Negocio/Auth-B2B-vs-B2C-e-Roles]].
- **Aplique a migration `0015` em produção antes do deploy do backend**: ele já lê as colunas novas.
- Termos e Privacidade descrevem o novo caminho; `TERMOS_VERSAO` passa a `2026-12-29.2`.
- Ensaiado com Supabase local de ponta a ponta. A chamada à Stripe só foi testada com simulação.
- Falta: cópia dos dados para pedidos de acesso do **cliente** (15 dias), que hoje é manual.

## 2026-12-29 — Exclusão de dados do cliente (LGPD)
- A loja (admin) exclui um cliente dela; o cliente exclui a própria conta em Meu Perfil. Regras em [[03-Regras-de-Negocio/Auth-B2B-vs-B2C-e-Roles]].
- Sem migration. Em produção, `transactions` e `redemptions` não apagam em cascata com `customers`; por isso a rotina anonimiza o vínculo em vez de apagá-lo.
- Lista de clientes e limite do plano passam a ignorar clientes excluídos.
- Testes: `cpf-privacy-and-consent` e `consumer-signup-takeover` dividiam o mesmo CPF fictício e falhavam às vezes. Cada arquivo de teste deve usar CPFs só seus.

## 2026-12-29 — Publicação do site novo e dos textos legais
- O fundador confirmou a revisão do advogado e o uso do próprio CNPJ para vender software.
- `vigencia` e `TERMOS_VERSAO` passam a 29/12/2026 (`legal.ts`). Migration `0014` aplicada em produção antes do merge do PR 29.

## 2026-12-29 — Ensaio da loja nova
Jornada completa em ambiente local isolado (cadastro → prêmio → pontos → saldo do cliente → resgate). Corrigido o que travava quem usa pela primeira vez:
- Dashboard mostra três passos para o administrador até haver prêmio e 5 clientes (`primeiros-passos.tsx`).
- Página da loja consultava todas as lojas em vez de só a dela (`fidelidade/[slug]/page.tsx`); link e QR dela agora aparecem no painel.
- Lançamento aceita o nome do cliente; cadastro de prêmio mostra quanto o cliente precisa gastar; textos de validade, carência e nome da loja corrigidos.
- Endereço da loja troca acentos em vez de apagá-los (`0014_record_terms_acceptance.sql`). Lojas existentes mantêm o endereço atual.
- Não ensaiado: envio de foto e logo, criação da conta do cliente, pagamento. Como operador, só foi conferida a exibição do Dashboard e da tela de pontos.

## 2026-12-29 — Consentimento por loja e medição por visita
- Cadastrar em outra loja um CPF que já consentiu não substitui mais o consentimento original; o aceite de cada loja vai para a auditoria dela (`clientes.service.ts`, teste em `cpf-privacy-and-consent.test.ts`).
- `click-tracker.tsx`: eventos únicos voltam a contar a cada visita à página.

## 2026-12-28 — Identificação de quem opera o Pontus
- `legal.ts` preenchido com o CNPJ do fundador (provisório). Termos, Privacidade e a caixa de aceite aparecem no próximo deploy do site.
- Antes de publicar: revisão do advogado, migration `0014` em produção e confirmação do contador sobre tipo de empresa e atividade.
- Ao trocar de CNPJ: atualizar `LEGAL`, `vigencia` e `TERMOS_VERSAO`.

## 2026-12-28 — Textos legais revisados e aceite dos Termos no cadastro da loja
- Termos: papéis da LGPD e compromissos do Pontus como operador, aviso de incidente em 48 horas, limite de indenização para lojas (12 meses de assinatura), cópia dos dados no encerramento e 30 dias de aviso para mudanças. **Limite de indenização e regras para menores aguardam validação de advogado.**
- Privacidade: seção "Dados fora do Brasil" (Res. CD/ANPD 19/2024), base legal de campanhas e SMS, nome atual da ANPD.
- Site, portal do cliente e tela de assinatura deixaram de contradizer a Política (`content.ts`, `painel/[slug]/page.tsx`, `assinatura-view.tsx`, `cliente-modal.tsx`).
- Cadastro da loja exige o aceite e envia `termsVersion`; o gatilho grava `ACCEPT_TERMS` na auditoria (`0014_record_terms_acceptance.sql`). A caixa só aparece quando `legal.ts` está completo.
- Editar um cliente não troca mais a data nem o operador do consentimento original (`clientes.service.ts`).
- Testes: `consumer-signup-takeover.test.ts`, `cpf-privacy-and-consent.test.ts`.

## 2026-12-28 — Captação com respostas neutras e consentimento explícito
- `captacao.service.ts`: mesma resposta para qualquer CPF (código por e-mail, telefone e avaliação) e consentimento LGPD obrigatório em todas; envio do código em segundo plano.
- Telas: caixa de autorização no e-mail, caixa separada e opcional para SMS e avisos que valem para todos os casos (`quick-contact-capture-card.tsx`, `nfc-review-form.tsx`).
- Produção conferida: nenhum cliente com `sms_opt_in` ligado, nada a corrigir nos dados. Sem migration.
- Testes: `cpf-privacy-and-consent.test.ts`, `captacao-bonus.test.ts`.

## 2026-12-28 — Novo cadastro do consumidor em etapas
- Cadastro em etapas com código por e-mail e, para CPF com histórico, confirmação no caixa da loja mais antiga (`consumer-signup.service.ts`, tabela `consumer_signup_requests`, modal em Clientes).
- Gatilho `handle_new_user` deixa de criar ou vincular perfil de consumidor (`0013`). **Migrations 0012 e 0013 aplicadas em produção**; ver [[05-Operacao/Dividas-Tecnicas-e-Auditorias]].
- Limite de requisições (`@fastify/rate-limit`) voltou a responder `429`; respondia `500`.
- Recuperação de senha passou a responder sempre a mesma mensagem e não altera mais o vínculo do login.
- Testes: `consumer-signup-takeover.test.ts`. Página de Privacidade do site ajustada ao novo comportamento.

## 2026-12-28 — Privacidade por CPF, consentimento no vínculo e opt-in de SMS
- Consulta pública por CPF sem `hasAuthAccount`/`hasVerifiedEmail`; loja sem vínculo não recebe nome nem e-mail (`clientes.service.ts`, `cashback.service.ts`); PIN de resgate só para clientes da loja.
- Consentimento LGPD obrigatório no primeiro vínculo em `transacoes.service.ts` e `cashback.service.ts`, com ajuste nas telas de lançamento e de cashback.
- `captacao.service.ts` não grava mais `sms_opt_in` quando só WhatsApp foi autorizado.
- `ON CONFLICT` de `customers` passou a citar o predicado do índice parcial (falhava em banco criado por `drizzle-kit push`; em produção há também um índice único não parcial).
- Testes: `cpf-privacy-and-consent.test.ts`.

## 2026-12-28 — Proposta do Site V2 (`feat/site-institucional`)
- **Feedback do fundador**: textos confusos e longos, poucos elementos visuais, planos extensos e navegação que mistura páginas com rolagem.
- **Entregue**: diagnóstico medido, estudo de referências e protótipo navegável em [[04-Produto-e-Design/Site-V2-Proposta-UI-UX]]. Aprovado pelo fundador.
- **Implementado**: sete páginas (novas: `/recursos`, `/simulador`, `/duvidas`), menu só com páginas, planos em dois cartões, ilustrações próprias e nova imagem de compartilhamento. Rotas, sitemap e middleware atualizados. Regressão em [[05-Operacao/QA-Site-Institucional]].

## 2026-12-28 — Fechamento do QA do site (`feat/site-institucional`)
- **Decisões do fundador**: lançar só o site a partir da `main`; Termos e Privacidade redigidos pela IA; e-mail e WhatsApp pessoais como contato provisório; Vercel no plano grátis por enquanto.
- **Últimos ajustes**: foco visível em todos os links, botões e controles; tabela acessível pelo teclado; simulador que sempre fecha a conta; cabeçalho sem sobra em 320px.
- **Regressão na versão de produção local aprovada.** Problemas, causas e soluções em [[05-Operacao/QA-Site-Institucional]].
- **Pendente**: razão social, CNPJ e endereço; revisão por advogado; plano da Vercel (Hobby não permite uso comercial); achados do sistema registrados fora do repositório.

## 2026-12-28 — Auditoria do site institucional, rodada 3 (`feat/site-institucional`)
- **Privacidade**: textos alinhados ao que o sistema faz. Bases legais em lista.
- **Visual**: foco escuro nos botões da regra de pontos, botão da demonstração fixo também com barra de rolagem e lista do plano sem corte em 360px com letra de 32px.
- **Trava legal**: `TEXTO_LEGAL_APROVADO` já é `true`. Preencher os dados da empresa publica Termos e Privacidade sem esperar o advogado. O fundador decide se volta para `false`.
- **Pendente no sistema**: achados registrados fora do repositório.

## 2026-12-28 — Auditoria do site institucional, rodada 2 (`feat/site-institucional`)
- **Letra grande no celular**: sem rolagem lateral nem palavra partida em 320, 375 e 412px com letra de até 24px, e em 375 e 412px com 32px. Só o e-mail quebra; a tabela comparativa rola por dentro. Os ajustes usam `max-[20rem]`, que não muda nada na letra padrão.
- **Menu do celular** fecha também ao voltar entre âncoras da mesma página. Foco com contorno escuro no seletor de modos e nas perguntas.
- **Termos e Privacidade**: consentimento só no primeiro cadastro do CPF, SMS não é enviado, exclusão de dados explicada uma vez e base legal de avisos e campanhas.
- **Pendente**: advogado validar as bases legais (vínculos seguintes ao primeiro cadastro, avisos e campanhas) e confirmar que o SMS está desligado em produção antes de publicar.

## 2026-12-28 — Auditoria do site institucional, rodada 1 (`feat/site-institucional`)
- **Site**: botão de teste no cabeçalho do celular e após o simulador, simulador mais conservador (ticket R$ 40, retorno 20%), WhatsApp nas dúvidas e em Sobre, menu que fecha ao trocar de página ou perder o foco, foco visível nos botões laranja e suporte a letra maior do navegador.
- **404 em português** para o app inteiro em `frontend/src/app/not-found.tsx`.
- **Termos e Privacidade** ajustados ao que o código faz: bases legais, mapas de terceiros, saída só de promoções, desistência em 7 dias, dados dos clientes e suspensão com aviso.
- **Pendente no sistema**: achados registrados fora do repositório.

## 2026-12-28 — Nova Landing Page (`feat/site-institucional`)
- **Landing refeita** em `frontend/src/app/(public)/(marketing)/` + `frontend/src/features/marketing/`: demonstração interativa no topo, seletor Pontos/Cashback/Os dois, simulador de retorno, QR/NFC, comparativo, plano único real (R$ 99/mês ou R$ 948/ano) e FAQ. Cabeçalho com menu no celular e rodapé próprios.
- **PDV oculto por decisão do fundador**: seção pronta, controlada por `MOSTRAR_PDV` em `content.ts`.
- **`globals.css`**: escopo `.force-light` mantém o site claro mesmo com o painel em modo escuro.
- **Páginas `/como-funciona` e `/planos`** criadas, com canonical próprio (`lib/page-metadata.ts`), entrada no `sitemap.ts` e no `middleware.ts` (rotas B2C, `app.` redireciona para `www.`). A cobrança descrita segue o código: só cartão, e o limite de 10 pessoas não conta o administrador.
- **Página `/sobre`** publicada sem história do fundador (texto não fornecido). **`/termos` e `/privacidade`** em rascunho, escritos a partir do que o código faz e travados por `legal.ts` (404 em produção até aprovação).
- **Cadastro do consumidor**: o link "Termos de Uso" apontava para `/regulamento` (inexistente) e agora vai para `/termos`. Os dois links do aceite só funcionam em produção após a aprovação dos textos.
- **Pendente no sistema**: achados registrados fora do repositório.
- **SEO e medição**: canonical removido do layout raiz, JSON-LD com preços reais só na home (antes, preço "0" em todas as páginas), imagem de compartilhamento 1200x630 e cliques medidos no Vercel Analytics. Ver [[02-Infra-e-Integracoes/Tags-SEO-e-Analytics]].
- **Verificação final**: build, tipos e lint sem erros; nenhum link interno quebrado; axe sem violações nas 4 páginas, nos rascunhos legais e na seção PDV; sem rolagem lateral a partir de 320px. Celular simulado (4G lento, CPU 4x): conteúdo principal em 2,2s na home e até 1,5s nas demais, sem saltos de layout.
- **Pendente**: dados da empresa e aprovação jurídica dos textos legais; contato comercial; medir cadastro concluído e assinatura. Ver [[04-Produto-e-Design/Landing-Page-Plano-de-Implementacao]].

## 2026-12-26 — Implementação Completa do Sistema de Cashback Closed-Loop (`feat/sistema-cashback`)
- **Banco & RLS (`backend/drizzle/0011_add_cashback_module.sql`)**:
  - Adicionados `loyalty_enabled` (default `true`) e `cashback_enabled` (default `false`) em `tenants` e `external_order_ref` em `transactions`.
  - Criadas 5 tabelas em centavos inteiros BRL / `bps` com CHECK constraints, partial unique indexes de idempotência, índice FIFO e **RLS hardened (`REVOKE anon` + policies `authenticated`)**: `tenant_cashback_settings`, `cashback_lots`, `cashback_redemptions`, `cashback_redemption_items` e `cashback_ledger` (append-only).
  - Aplicada no Supabase Pontus (`hzzujdjgyqnlhtrsfagz`); validado `anon HEAD` → HTTP `401` em todas as 5 tabelas.
- **Backend (`backend/src/modules/cashback/`)**:
  - Motor puro (`cashback.calculator.ts`), serviço ACID (`cashback.service.ts`) com lock `FOR UPDATE`, consumo FIFO, idempotência, 4 modos de operação (incluindo híbrido `both` / `choose_at_checkout`), PIN OTP opcional, estornos cirúrgicos (lote intacto/parcial sem saldo negativo + resgate com reativação `+7d` em lote expirado), ajuste manual auditado, métricas ROI e expiração `SKIP LOCKED`.
  - Rotas `/cashback/*` e `/configuracoes/modulos`, feature flags em `require-auth.ts` / `/auth/me`, guarda `LOYALTY_DISABLED` em `transacoes.service.ts`, CTEs isoladas em `/public/*quick-check*` e `/consumer/*`, cron (`/expire` e `/notify-expiring`) e notificações (`CASHBACK_EARNED`, `CASHBACK_REDEEMED`, `CASHBACK_EXPIRING`, `CASHBACK_REVERSED`).
  - Testes: `cashback-calculator.test.ts` e `cashback-ledger.test.ts` (concorrência, idempotência, FIFO, estornos, expiração e isolamento multi-tenant).
- **Frontend (`frontend/src/features/cashback/` + B2B/B2C)**:
  - Sidebar dinâmica por feature flags, aba `Programas & Cashback` em `/admin/configuracoes` com simulador ao vivo, página `/admin/cashback` (Balcão Rápido + Extrato & Estornos + Ajuste Manual), bloco de ROI no `/admin/dashboard` e suporte completo a Cashback/Pontos/Híbrido em `QuickCheckPanel`, `/painel` e `/painel/[slug]`.

## 2026-12-24 — Higienização de Branches & Planejamento Estratégico Completo de Cashback (`brain/`)
- **Branches**: Removidas com segurança (`git branch -d`) as 6 branches locais já mergeadas em `main` (`security/revisao-seguranca`, `feat/notificacoes-personalizadas`, `feat/captura-leads-bonus`, `feat/notificacoes-outbox-multicanal`, `fix/hardening-notificacoes-captacao`, `fix/hardening-pass-2`) e atualizadas `feat/sistema-cashback` e `feat/ponto-de-venda` para o topo da `Ambiente-DEV`.
- **Documentação estratégica de Cashback (zero alteração de código)**:
  - Criadas 4 novas notas em `brain/`: `Cashback-Pesquisa-de-Mercado.md` (BACEN Res. BCB 150, CRMBonus, FideliZii, Donuz, Méliuz, Saipos/Goomer/Izio, Square, Toast, Voucherify, Talon.One, Shopify Store Credit), `Cashback-e-Integracao-Fidelidade.md` (4 modos + subledger centavos/bps + regras anti-corrente + estornos), `Cashback-Estrategia-Comercial-e-Marketing.md` (ROI, KPIs e monetização em 2 fases) e `Cashback-Plano-Estrategico-e-Arquitetura.md` (documento mestre com 13 seções e decisões abertas).
  - Atualizadas referências cruzadas em `00-INDEX.md`, `Roadmap-e-Ideias-Futuras.md`, `Pontos-Resgates-e-Expiracao.md` e `Stripe-Billing-e-Planos.md`.

## 2026-12-23 — Auditoria Senior QA & Hardening P0/P1/P2 (`Ambiente-DEV`)
- **P0 — Segurança Crítica (Banco + Auth + Captação)**:
  - Aplicada migration `backend/drizzle/0010_hardening_rls_and_cleanup.sql` no Supabase (`hzzujdjgyqnlhtrsfagz`): removida policy legada permissiva `"consumer_profile_isolation"` (`qual = true`) de `consumer_profiles`, revogado acesso `anon`, adicionadas policies `auth.uid() = auth_user_id`, habilitado RLS em `public._migrations` e limpos telefones vazios + registro de dev `70439493277`. Revalidado via PostgREST `HEAD` (`401` em ambas tabelas).
  - Bloqueado account takeover em `POST /public/consumer/signup` (`409 CONFLICT`) contra CPFs que já possuem `contact_email` verificado por OTP diferente.
  - Bloqueada injeção não autenticada de telefone em contas com `auth_user_id` mesmo quando `phone` é `NULL`/`""` (`capturePhone` e `submitReview` + `phoneSkippedReason` + `hasAuthAccount` no quick-check), sem fabricar `phone_verified_at` sem OTP.
- **P1 — LGPD, Concorrência, Extrato & UX**:
  - `PUT /consumer/profile` agora normaliza telefone vazio para `NULL` e revoga `whatsapp_opt_in`/`sms_opt_in`; `GET /consumer/tenant/:slug/transactions` exibe descrições reais por `transactions.source` (`bonus_email`, `bonus_phone`, `bonus_review`, `manual`).
  - Eliminada race condition de `status = 'queued'` em `sendCampaign` (nasce `queued` antes do `enqueue` e nunca é sobrescrita após `processPendingBatch`); alinhado opt-out LGPD (`email_opt_in` + `email_promotions`) em `getSegmentStats` e `sendCampaign`.
  - Checkboxes LGPD/WhatsApp em `nfc-review-form.tsx` e `quick-contact-capture-card.tsx` agora iniciam desmarcados (`false`).
  - `OTP_SECRET` obrigatório em produção (`env.ts`), adicionado `API_BASE_URL` opcional para unsubscribe, `OTP_SECRET` dedicado adicionado ao `backend/.env` local, estados `isError` com retry em `/admin/notificacoes`, `/perfil` e aba Captação, além de paginação de avaliações.
- **P2 — Polimento**:
  - Padronizado `ConflictError` (`code: "CONFLICT"`) em `captacao.service.ts`, validação `tenant.isActive` no tenant quick-check, remoção de crase/caracteres estendidos GSM-7 em `sms.channel.ts`, `<Analytics />` condicionado a `VERCEL === "1"` em `layout.tsx`, `not-found.tsx` em PT-BR para `/fidelidade/[slug]/avaliar`, badge `(campanhas em breve)` no alcance de WhatsApp, reescrita incondicional `://app.` → `://www.` nos links de e-mail B2C e nome mockado `"Maria"` alinhado à prévia da UI.

## 2026-12-20 — 2ª Regressão & Hardening Cirúrgico Final (`fix/hardening-pass-2`)
- **P0-1 / P1-1 — Outbox `dedupe_key` e isolamento de lote**: Corrigida colisão global de `dedupe_key` em `dispatchSingleNotification` incluindo `consumerProfileId` (`${consumerProfileId}:${dedupeKey}:email`); adicionado `enqueueReturningIds` + filtro `ids?: string[]` em `processPendingBatch` e flush único em lote no fim de `processExpiringPointsReminders`.
- **P1-2 — Ciclo de vida de campanhas `queued -> sent`**: `sendCampaign` marca `queued` também em retries transitórios; `outbox.service.ts` promove campanhas automaticamente para `sent` ao drenar a última mensagem, e `/admin/notificacoes` exibe badge de status (`Na fila` / `Concluída`).
- **P1-3 / P1-4 — Telefone legado & Unsubscribe seguro contra scanners**: Bloqueada sobrescrita não autenticada de telefones legados em contas com `authUserId` (`capturePhone`/`submitReview` + normalização em `PUT /consumer/profile`); `GET /public/notificacoes/unsubscribe` agora apenas renderiza confirmação HTML sem mutação, efetivando o descadastro exclusivamente no `POST` (`application/x-www-form-urlencoded` e JSON).
- **P0-2 / P2**: `CRON_SECRET` ajustado para `.min(8)` em `env.ts`, priorização de bônus não resgatados no quick-check global, aviso no toggle de WhatsApp/SMS em `/perfil` e atualização de `Stack-e-Ambientes.md`.

## 2026-12-13 — Hardening Completo Pós-Regressão (P0 + P1 + P2) (`fix/hardening-notificacoes-captacao`)
- **Segurança & Privacidade (P0)**:
  - Bloqueado sequestro de `contact_email` via CPF (`requestEmailOtp`/`verifyEmailOtp` retornam HTTP `409` caso já exista e-mail verificado diferente ou `authUserId`).
  - Lock atômico `.for("update")` + filtro `tenant_id` no OTP (impede replay cross-tenant), inserções idempotentes `onConflictDoNothing` em `resolveOrCreateCustomerInTx`, trava anti-review-bombing (1 avaliação/CPF/24h por tenant) e remoção de `maskedEmail`/`maskedPhone` dos endpoints públicos de `quick-check` (além de sincronização de `contact_email` no signup).
- **Confiabilidade, LGPD & Performance (P1/P2)**:
  - `EmailChannel` com mapeamento exato por índice (`sendConsumerNotificationBatchDetailed`) e `OutboxService` com atualização em lote via `jsonb_to_recordset` (fim do N+1 de `UPDATE`s) + `AbortSignal.timeout(10s)` nos adaptadores Meta Cloud API e Zenvia.
  - Descadastro LGPD 1-clique assinado por HMAC-SHA256 (`GET/POST /public/notificacoes/unsubscribe`, `unsubscribe-token.ts`) para leads sem senha, toggle real de revogação WhatsApp/SMS em `/perfil`, roteamento de e-mails transacionais pelo Outbox, `OTP_SECRET`/`CRON_SECRET` validados em `env.ts` e workflow `.github/workflows/cron.yml`.
- **QA**: `backend npm run check` (19/19 suítes, 63/63 testes com `http-routes-hardening.test.ts` via `app.inject`) e `frontend pnpm check` aprovados.

## 2026-12-13 — Etapa 2: Arquitetura Outbox Multi-Canal (`feat/notificacoes-outbox-multicanal`)
- **Banco & RLS (`0009_add_notification_outbox.sql`)**: Criada tabela `notification_outbox` com RLS ativo, índice parcial único em `dedupe_key` e índice composto `(status, next_attempt_at)`.
- **Adaptadores Oficiais (`backend/src/infra/notifications/channels/`)**: Criada interface `INotificationChannel` com `EmailChannel` (Resend Batch), `WhatsAppCloudChannel` (exclusivamente **Meta Cloud API** oficial via templates aprovados) e `SmsChannel` (Zenvia v2 com normalizador GSM-7 `normalizeSmsTextGsm7` de 160 chars). Variáveis opcionais adicionadas em `env.ts` e `.env.example`.
- **Worker Concorrente (`outbox.service.ts` + `/webhooks/cron/process-outbox`)**: Consome lotes com `FOR UPDATE SKIP LOCKED`, recuperação de locks órfãos, backoff exponencial (`1m -> 5m -> 15m -> 60m -> dead_letter`) e integração direta em `sendCampaign`.
- **QA**: Testes unitários (`notification-channels.test.ts`), testes de integração com concorrência real (`notification-outbox.test.ts`) e `npm run check` completo (18/18 suítes, 59/59 testes passando).

## 2026-12-13 — Etapa 1: Captação de Leads Sem Atrito, Bônus Configuráveis e QR/NFC (`feat/captura-leads-bonus`)
- **Banco & RLS (`0008_add_lead_capture_and_bonus.sql`)**: Adicionadas colunas `contact_email`, `email_verified_at`, `phone_verified_at`, `email_opt_in`, `whatsapp_opt_in`, `whatsapp_opt_in_at`, `sms_opt_in` em `consumer_profiles`, coluna `source` em `transactions` e 4 novas tabelas com RLS (`tenant_bonus_settings`, `customer_bonus_claims`, `contact_verifications`, `tenant_reviews`).
- **Backend (`backend/src/modules/captacao/`)**: Verificação rápida de e-mail via OTP 6 dígitos no Resend (`otp.ts`, sem senha), cadastro de WhatsApp com opt-in LGPD + trava contra sobrescrita não autenticada (HTTP 409), avaliação 1–5 estrelas QR/NFC com cooldown configurável e trava opcional de 1ª compra (`requirePurchaseBeforeBonus`), além de métricas de alcance por canal (`reach`) e suporte a `contact_email` em campanhas.
- **Frontend (`frontend/src/features/captacao/`)**: Nova aba `Captação & Bônus` em `/admin/configuracoes` com gerador/download de QR Code + link NFC e lista de avaliações, barra de alcance por canal em `/admin/notificacoes`, card pós-consulta no `<QuickCheckPanel />` e página pública mobile-first `/fidelidade/[slug]/avaliar`.
- **QA**: Testes unitários (`captacao-otp.test.ts`), testes de integração no Supabase (`captacao-bonus.test.ts`), `npm run check` (52/52 testes), `pnpm check` (27 rotas) e QA ao vivo no navegador validados.

## 2026-12-13 — Validação E2E de Notificações (Resend Batch + CTE) & Plano de Captação/Outbox
- **Otimizações e Validações em `feat/notificacoes-personalizadas`**:
  - Aplicada migration `0007_add_notifications_system.sql` diretamente no Supabase com verificação de RLS ativo nas 4 tabelas.
  - Refatorado `getSegmentStats` para uma única consulta SQL com **CTE** e envio em massa migrado para `resend.batch.send` (chunks de até 100 destinatários).
  - Validado envio real de e-mail via Resend (`no-reply@usepontus.com.br`) com entrega confirmada pelo usuário e suítes completas passando (`backend`: 14/14 suítes / 43 testes; `frontend`: `pnpm check` com 26 rotas).
- **Documentação adicionada**: Criada nota [[02-Infra-e-Integracoes/WhatsApp-SMS-e-Captacao-Leads]] consolidando arquitetura de captação sem atrito, Meta Cloud API oficial e fila Outbox multicanal.

## 2026-11-25 — Sistema de Notificações Personalizadas (`feat/notificacoes-personalizadas`)
- **Arquitetura implementada**:
  - **Banco & RLS**: 4 novas tabelas em `schema.ts` + migration `backend/drizzle/0007_add_notifications_system.sql` (`tenant_notification_settings`, `consumer_notification_preferences`, `notification_campaigns`, `notifications` com `dedupe_key` idempotente e RLS habilitado).
  - **Backend (`backend/src/modules/notificacoes/`)**: motor seguro de variáveis (`{{nome}}`, `{{pontos}}`, `{{saldo}}`, `{{moeda}}`, `{{restaurante}}`, `{{premio}}`, `{{dias}}`), template HTML oficial Pontus no Resend (`notification.ts`), rotas B2B (`/notificacoes/*`) com anti-spam (5 campanhas/24h) + envio de e-mail teste (`/notificacoes/teste-email`), rotas B2C (`/consumer/notificacoes/*`), gatilhos assíncronos em `transacoes` e `resgates`, e webhook de cron `/webhooks/cron/notify-expiring`.
  - **Frontend (`frontend/src/features/notificacoes/`)**: página `/admin/notificacoes` (Automáticas & Templates + Campanhas Segmentadas com prévia ao vivo), sininho `<ConsumerNotificationBell />` no header do consumidor e card funcional `<ConsumerPreferencesCard />` em `/perfil` (LGPD).

## 2026-11-24 — Revisão de Segurança (`security/revisao-seguranca`)
- **Auditoria completa** de SQL Injection, XSS/HTML Injection, Open Redirect, IDOR, Mass Assignment, CORS, Rate Limiting e Security Headers.
- **Correções aplicadas**:
  - **Open Redirect bloqueado** em `frontend/src/app/auth/callback/route.ts` via `sanitizeRedirectPath` (rejeita `//evil.com`, `@evil.com` e URLs externas).
  - **Security Headers OWASP** adicionados em `frontend/next.config.mjs` (removido `Access-Control-Allow-Origin: *` das páginas; adicionados `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `HSTS`).
  - **CORS endurecido** em `backend/src/config/cors.ts` com parse `new URL(origin)`, exigindo `https:` para `*.usepontus.com.br` e restringindo `localhost` a `NODE_ENV !== "production"`.
  - **HTML Injection bloqueado** no template de convite (`backend/src/infra/email/templates/invitation.ts`).
  - **Protocolo `javascript:` bloqueado** com `safeHttpUrlSchema` (`backend/src/shared/validators/url.ts`) aplicado a `logoUrl`, `socialLinks.*` e `recompensas.imageUrl`, além de `escapeLikePattern` na busca de auditoria.
  - **Convites endurecidos** (`auth.routes.ts`): validação UUID no `:token`, verificação obrigatória de expiração no `/accept`, comparação case-insensitive de e-mail e execução dentro de `db.transaction`.
  - **Rotas públicas e equipe blindadas**: rate limit rígido (`5–20 req/min`) em `/public/consumer/*`, remoção de `admin.listUsers()` sem paginação em `public.routes.ts` e `usuarios.service.ts`, remoção de vazamento de `error.message` em 500s (`public.routes.ts`, `dashboard.controller.ts`), `crypto.timingSafeEqual` no `CRON_SECRET`, proteção contra auto-exclusão/auto-desativação de admin e remoção de `novato` das rotas operacionais.
  - **Testes unitários** de segurança adicionados em `backend/tests/unit/security-validators.test.ts`.
  - **Ajustes pós-regressão ao vivo**: ativado `trustProxy: true` no Fastify (`app.ts`) para IP real atrás de Cloudflare + Render, adicionado `.nullable()` em `logoUrl`/`socialLinks`, corrigido *hydration mismatch* de `domains.ts` (SSR vs Client) e corrigido link `/painel` em `footer.tsx` (`DOMAINS.landing`).

## 2026-11-24 — Regressão Completa, Correções de Frontend/CI e Limpeza do Repositório
- **O que foi feito**:
  - Rodada completa de regressão (`typecheck`, `lint`, `build`) em `backend/` e `frontend/`.
  - **Frontend**: Corrigidos **12 erros de ESLint**, incluindo um bug real de `react-hooks/rules-of-hooks` (`useBillingState` chamado após early return em `assinatura-view.tsx`), funções declaradas após `useEffect` (`convites/aceitar/page.tsx`, `checkout-success-modal.tsx`, `trial-onboarding-modal.tsx`) e aspas não escapadas em JSX (`painel/[slug]/page.tsx`, `programa-fidelidade-tab.tsx`).
  - **CI (`.github/workflows/ci.yml`)**: Job `frontend-check` atualizado de `pnpm build` para `pnpm check` (`typecheck && lint && build`).
  - **Configuração & Docs**: `backend/.env.example` atualizado (`RESEND_API_KEY` adicionada, variáveis obsoletas `ESSENCIAL` removidas) e `README.md` atualizado (logo corrigida, Stripe/Billing marcados como concluídos, link para `brain/`).
  - **Limpeza**: Removidos 14 arquivos `.md`/`.txt` legados da raiz (já consolidados no Vault `brain/`), 5 scripts soltos em `backend/src/` (`advance-time.ts`, `list_tables.ts`, `reset-full.ts`, `reset.ts`, `wipe.ts`) e `backend/result.json`.

## 2026-11-23 — Criação do Cérebro no Obsidian (`brain/`) e Auditoria Inicial
- **Contexto**: Retomada do projeto Pontus (`usepontus.com.br`) com foco em organização de contexto para IA, novas features e preparação comercial.
- **O que foi feito**:
  - Varredura completa do monorepo (`frontend/`, `backend/`, `render.yaml`, `storage-rls.sql`, `usepontus.com.br.txt`).
  - Criação do Vault do Obsidian dentro do repositório em `brain/` com índice MOC (`00-INDEX.md`) e 11 notas temáticas cobrindo Arquitetura, DNS/Cloudflare, Supabase, Stripe, Resend, Tags/SEO, Regras FIFO de Fidelidade, Auth B2B/B2C, Identidade Visual oficial e Dívidas Técnicas.
  - Criação do arquivo `AGENTS.md` na raiz do repositório para orientar agentes de IA a consultarem `brain/00-INDEX.md` antes de qualquer tarefa.
  - Atualização do `.gitignore` para ignorar estados de janela locais do Obsidian (`brain/.obsidian/workspace*.json` e `cache`).
