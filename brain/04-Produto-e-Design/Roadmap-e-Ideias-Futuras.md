---
title: Roadmap de Produto e Ideias Futuras
tags:
  - pontus
  - produto
  - roadmap
  - ideias
updated: 2026-12-26
summary: Consolidação das ideias de evolução de produto (Ideias_Futuras.txt e README.md) para próximas sprints da Pontus.
---

# 🚀 Roadmap de Produto e Ideias Futuras

Relacionado: [[00-INDEX]] | [[03-Regras-de-Negocio/Pontos-Resgates-e-Expiracao]]

## 1. Novas Features de Produto (`Ideias_Futuras.txt`)

Ideias estratégicas anotadas para expansão do produto e aumento de valor percebido:

1. **✅ Totem / Display NFC na Mesa ou Caixa + Avaliação do Restaurante (Entregue em `40d1774`)**:
   - Página pública `/fidelidade/[slug]/avaliar` com QR Code/NFC, nota 1–5 estrelas, bônus configuráveis e trava anti-spam 24h.
2. **✅ Sistema de Cashback Fechado (`feat/sistema-cashback` — Entregue em `69e8005`)**:
   - Subledger closed-loop em centavos BRL/bps, 4 modos integrados à Fidelidade, QA ao vivo aprovado e deploy em `main`. Ver [[04-Produto-e-Design/Cashback-Plano-Estrategico-e-Arquitetura]].
3. **📋 Módulo de Ponto de Venda (PDV — `feat/ponto-de-venda` — Planejamento Estratégico e Arquitetural Concluído)**:
   - Pesquisa multiagente completa (23 notas, zero código escrito), benchmarking, arquitetura, UI/UX, dispositivos, compliance fiscal 2026, precificação e roadmap em [[06-PDV-Ponto-de-Venda/00-Visao-Geral-e-Objetivos]] e [[06-PDV-Ponto-de-Venda/07-Roadmap/Roadmap-MVP-V1-e-Evolucoes]].
4. **Evolução para ERP de Restaurantes**:
   - Expandir a partir do PDV + Fidelidade + Cashback para um **ERP enxuto para restaurantes**, podendo vender o ERP como produto principal ou upsell de ticket maior.

---

## 2. Melhorias Comerciais, Marketing e Escala

- **Tags de Conversão e Tráfego Pago**:
  - Instalar Google Tag Manager (GTM), GA4 e Meta Pixel na Landing Page (`www.usepontus.com.br`) e no funil de cadastro/checkout (`app.usepontus.com.br`). Veja [[02-Infra-e-Integracoes/Tags-SEO-e-Analytics]].
- **Comunicação Ativa com Consumidores (Resend / WhatsApp)**:
  - Notificações automáticas por e-mail (ou WhatsApp futuro) quando pontos estiverem próximos de expirar (`pontos_expirando` em 30 dias) ou quando o cliente atingir saldo suficiente para resgatar um prêmio.
- **Rotinas de Backup e Observabilidade (do `README.md`)**:
  - Backups automáticos / Point-in-Time Recovery no Supabase.
  - Integração dos logs estruturados Pino com ferramenta de monitoramento.
