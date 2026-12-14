---
title: Arquitetura de Captação de Leads, WhatsApp Cloud API e SMS
tags:
  - pontus
  - notificacoes
  - whatsapp
  - sms
  - captacao
updated: 2026-12-13
summary: Decisões arquiteturais, conformidade Meta Cloud API, custos de mensageria no Brasil e plano de captação de leads sem atrito (e-mail/telefone + pontos bônus configuráveis).
---

# 📲 Arquitetura de Captação de Leads, WhatsApp e SMS

Relacionado: [[00-INDEX]] | [[02-Infra-e-Integracoes/Resend-Emails]] | [[03-Regras-de-Negocio/Auth-B2B-vs-B2C-e-Roles]]

## 1. Problema de Negócio & Estratégia de Captação Sem Atrito

No balcão/caixa presencial, exigir que o operador peça o e-mail completo do cliente cria fila e atrito. Como resultado, a maioria dos clientes só fornece o CPF inicialmente. Para destravar alcance real em campanhas (e-mail e WhatsApp/SMS), adotamos captação **self-service pós-compra** impulsionada por recompensa (pontos bônus configuráveis pelo restaurante):

1. **Pós-Consulta de Pontos (`/acesso` ou `/fidelidade/[slug]`)**:
   - Cliente consulta o saldo apenas pelo CPF e vê oferta configurada pelo restaurante (ex: *"+10 pontos ao confirmar seu e-mail"*, *"+10 pontos ao cadastrar seu WhatsApp"*).
   - Verificação de e-mail via código **OTP de 6 dígitos** (Resend, expiração de 15 min) sem exigir criação de senha.
   - Cadastro de telefone/WhatsApp com consentimento explícito **LGPD** (`opt-in`).
2. **QR Code / Tag NFC na Mesa (`/fidelidade/[slug]/avaliar`)**:
   - Cliente escaneia o QR/NFC na mesa, dá nota de **1 a 5 estrelas** (+ comentário opcional), informa CPF + telefone/e-mail e ganha pontos bônus de avaliação (com **cooldown configurável** por dias para evitar abuso).
3. **Trava Anti-Fraude Configurável**:
   - Cada restaurante define se libera bônus para qualquer CPF novo ou exige pelo menos **1 compra anterior** (`requirePurchaseBeforeBonus`) e limites individuais de pontos por ação.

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

## 4. Escalabilidade de Envios (100 → 100.000+ mensagens)

Para suportar alto volume sem travar requests HTTP ou perder mensagens em picos/falhas de terceiros:
- **Transactional Outbox (`notification_outbox`)**: Campanhas e notificações gravam linhas na fila persistente em Postgres em vez de disparar diretamente na requisição.
- **Processamento Concorrente Seguro**: Worker em `/webhooks/cron/process-outbox` consome lotes usando `SELECT ... FOR UPDATE SKIP LOCKED`.
- **Retry com Backoff Exponencial**: Falhas transitórias reagendam com atraso progressivo (`1 min -> 5 min -> 15 min -> dead_letter`).
- **Abstração Multi-Canal (`INotificationChannel`)**: Interface desacoplada para `EmailChannel` (Resend Batch), `WhatsAppCloudChannel` (Meta) e `SmsChannel` (Zenvia).
