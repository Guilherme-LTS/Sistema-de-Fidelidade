---
title: Arquitetura de Captação de Leads, WhatsApp Cloud API e SMS
tags:
  - pontus
  - notificacoes
  - whatsapp
  - sms
  - captacao
updated: 2026-12-30
summary: Decisões arquiteturais, conformidade Meta Cloud API, custos de mensageria no Brasil e plano de captação de leads sem atrito (e-mail/telefone + pontos bônus configuráveis).
---

# 📲 Arquitetura de Captação de Leads, WhatsApp e SMS

Relacionado: [[00-INDEX]] | [[02-Infra-e-Integracoes/Resend-Emails]] | [[03-Regras-de-Negocio/Auth-B2B-vs-B2C-e-Roles]]

## 1. Problema de Negócio & Estratégia de Captação Sem Atrito

No balcão/caixa presencial, exigir que o operador peça o e-mail completo do cliente cria fila e atrito. Como resultado, a maioria dos clientes só fornece o CPF inicialmente. Para destravar alcance real em campanhas (e-mail e WhatsApp/SMS), adotamos captação **self-service pós-compra** impulsionada por recompensa (pontos bônus configuráveis pelo restaurante):

1. **Pós-Consulta de Pontos (`/fidelidade/[slug]`)**:
   - Cliente consulta o saldo apenas pelo CPF e vê oferta configurada pelo restaurante (ex: *"+10 pontos ao confirmar seu e-mail"*, *"+10 pontos ao cadastrar seu WhatsApp"*). A oferta aparece para qualquer CPF, para não revelar quem já ganhou; o bônus continua valendo uma vez.
   - Verificação de e-mail via código **OTP de 6 dígitos** (Resend, expiração de 15 min) sem exigir criação de senha.
   - Cadastro de telefone/WhatsApp com consentimento explícito **LGPD** (`opt-in`).
2. **QR Code / Tag NFC na Mesa (`/fidelidade/[slug]/avaliar`)**:
   - Cliente escaneia o QR/NFC na mesa, dá nota de **1 a 5 estrelas** (+ comentário opcional), informa CPF + telefone/e-mail e ganha pontos bônus de avaliação (com **cooldown configurável** por dias para evitar abuso).
3. **Página da loja (`/fidelidade/[slug]`)**: link e QR Code ficam em Configurações → Captação & Bônus (`qr-link-card.tsx`), ao lado do QR de avaliação. A consulta por essa página mostra só o saldo daquela loja.
4. **Cartaz para imprimir (`/admin/cartaz`, só admin)**: monta logo, frase, até 3 prêmios, regra de ganho e QR Code da página da loja, em A4 ou dois por folha. Arte em `frontend/src/features/cartaz/components/cartaz.tsx`, com medidas em `cqw` para servir à prévia e ao papel. A impressão usa a janela do navegador (também salva em PDF), sem biblioteca nova. Entradas: primeiros passos do Dashboard e Captação & Bônus.
5. **Trava Anti-Fraude Configurável**:
   - Cada restaurante define se libera bônus para qualquer CPF novo ou exige pelo menos **1 compra anterior** (`requirePurchaseBeforeBonus`) e limites individuais de pontos por ação.

### Aviso manual pelo WhatsApp da loja (Caixa)
- Depois de lançar, o botão **Avisar no WhatsApp** abre `wa.me` com o texto pronto. O atendente revisa e envia, um cliente por vez. Não é automação e não usa API. Texto em `frontend/src/features/fidelidade/aviso-whatsapp.ts`; tela em `components/aviso-whatsapp.tsx`.
- **O aceite vale por loja**: número e data ficam em `customers.whatsapp_phone` / `whatsapp_opt_in_at`. Entram pelo Caixa (operador marca que o cliente autorizou) ou pela página pública da loja. Quem tem conta própria controla pelo perfil (`consumer_profiles.phone` + `whatsapp_opt_in`), vale para todas as lojas dele e o Caixa não altera. A captação pública **não** liga `whatsapp_opt_in` no perfil: ele vale para todas as lojas e só a pessoa, logada, liga. Ao criar conta, o aceite por loja deixa de valer e a pessoa escolhe no perfil.
- A regra está em `whatsappAutorizadoSql()` (`backend/src/modules/clientes/whatsapp-cliente.service.ts`). **Todo uso do WhatsApp do cliente deve passar por ela.**
- Rotas: `PUT` e `DELETE /clientes/:id/whatsapp` (admin e operador), com prova na auditoria (`AUTHORIZE_WHATSAPP`, `REVOKE_WHATSAPP`), sem o número. O número só volta na resposta de `POST /transacoes`, nunca na consulta por CPF.
- Pela página pública, quem só sabe o CPF não troca um número já cadastrado no Caixa. Cadastro no Caixa não dá bônus.
- O texto só cita saldo confirmado; com carência, mostra a data de liberação e não diz quanto falta para o próximo prêmio.

---

## 2. WhatsApp Oficial (Meta Cloud API) vs. APIs Não-Oficiais

> [!CAUTION] Regra de Ouro — Zero APIs Não-Oficiais
> É **terminantemente proibido** integrar Evolution API, Baileys, WPPConnect ou wrappers baseados em WhatsApp Web. A Meta detecta e bane números em disparos automatizados, colocando em risco o canal oficial da Pontus e a reputação dos restaurantes.

### Diretrizes da Meta Cloud API (`graph.facebook.com`)
- **Canal Oficial Único no MVP**: Utilizar a WABA oficial da Pontus (com possibilidade futura de *Embedded Signup* para WABAs próprias dos clientes Enterprise).
- **Templates Obrigatórios**: Toda mensagem proativa fora da janela de 24h de atendimento exige template previamente aprovado pela Meta:
  - **Utility (`UTILITY`)**: Confirmação de pontos, aviso de pontos prestes a vencer, confirmação de resgate (~R$ 0,035–0,039/msg no Brasil).
  - **Authentication (`AUTHENTICATION`)**: Código OTP (~R$ 0,035/msg).
  - **Marketing (`MARKETING`)**: Promoções, cupons e campanhas segmentadas (~R$ 0,32–0,36/msg no Brasil). Requer *opt-in* explícito e respeita limite de frequência da Meta (máx. 2 mensagens de marketing por usuário a cada 24h).
- **Monetização Futura**: Pacotes de créditos de Marketing WhatsApp/SMS poderão ser comercializados via Stripe (separados da assinatura mensal base).

---

## 3. SMS Transacional e Fallback (Brasil)

- **Provedores Alvo**: **Zenvia** (~R$ 0,06–0,11/SMS) ou AWS SNS (~US$ 0,03/SMS).
- **Normalização GSM-7 Obrigatória**: Caracteres acentuados do português (`á`, `ç`, `ã`, `é`) forçam codificação **UCS-2**, reduzindo o limite de 1 SMS de **160 caracteres para apenas 70 caracteres** (dobrando/triplicando o custo). Todo adaptador de SMS deve passar o texto por `normalizeSmsTextGsm7()` (remoção de diacríticos via NFD) antes do envio.

---

## 4. Escalabilidade de Envios (100 → 100.000+ mensagens) — Implementado

- **Migration & RLS (`backend/drizzle/0009_add_notification_outbox.sql`)**: Tabela `notification_outbox` com `dedupe_key` único parcial e política de isolamento por tenant.
- **Worker & Retry (`backend/src/modules/notificacoes/outbox.service.ts`)**: Consumo concorrente seguro em lotes via `SELECT ... FOR UPDATE SKIP LOCKED`, atualização em lote via `jsonb_to_recordset`, recuperação de locks órfãos (>10 min) e backoff exponencial (`1m -> 5m -> 15m -> 60m` até `dead_letter`), além do endpoint `POST /webhooks/cron/process-outbox` e agendador em `.github/workflows/cron.yml`.
- **Adaptadores Multi-Canal (`backend/src/infra/notifications/channels/`)**: `INotificationChannel` implementado por `EmailChannel` (Resend Batch por índice), `WhatsAppCloudChannel` (Meta Cloud API oficial via `META_WHATSAPP_ACCESS_TOKEN` / `META_WHATSAPP_PHONE_NUMBER_ID` / `META_WHATSAPP_API_VERSION`, timeout 10s) e `SmsChannel` (Zenvia v2 via `ZENVIA_API_TOKEN` / `ZENVIA_SMS_FROM` com `normalizeSmsTextGsm7`, timeout 10s).
- **Captação Sem Atrito & Segurança (`backend/src/modules/captacao/` & `frontend/src/features/captacao/`)**: OTP por e-mail de 6 dígitos (pepper dedicado `OTP_SECRET` obrigatório em produção + lock atômico por tenant + trava contra troca de e-mail/telefone por quem não está logado; o cadastro com senha segue [[03-Regras-de-Negocio/Auth-B2B-vs-B2C-e-Roles]]), WhatsApp com opt-in LGPD **desmarcado por padrão** (contas com senha não são alteradas, mesmo quando `phone` é `NULL`/`""`, sem fabricar `phone_verified_at` sem OTP), descadastro 1-clique assinado por HMAC (`GET` confirmação / `POST` mutação em `/public/notificacoes/unsubscribe` via `API_BASE_URL`), extrato B2C rotulado por `transactions.source`, normalizador GSM-7 estrito (sem crase/caracteres estendidos) e página pública QR/NFC `/fidelidade/[slug]/avaliar` com 404 em PT-BR e trava anti-review-bombing (24h).
- **Respostas iguais para qualquer CPF**: as rotas de `/public/captacao/*` não podem indicar se o CPF tem cadastro, conta, e-mail ou telefone. Pedido de código e telefone respondem sempre como aceitos; o que não pode ser alterado simplesmente não é gravado nem enviado. O bônus de telefone não vem na resposta, aparece no saldo. O e-mail de código sai em segundo plano e, se falhar, o código é descartado. **Ao mudar essas rotas, manter os testes de `cpf-privacy-and-consent.test.ts`.**
- **Consentimento nunca presumido**: `lgpdConsent: true` é obrigatório em todas as captações e vem de uma caixa marcada pela pessoa. SMS tem caixa própria, opcional.
