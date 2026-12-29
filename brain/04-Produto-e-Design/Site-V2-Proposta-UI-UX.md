---
title: Site V2 — Proposta de UI/UX
tags:
  - pontus
  - landing
  - ux
  - proposta
updated: 2026-12-28
summary: Nova abordagem do site pedida pelo fundador. Menos texto, mais ilustração, uma página por item do menu e planos em dois cartões. Aprovada e implementada em feat/site-institucional.
---

# Site V2: Proposta de UI/UX

Relacionado: [[00-INDEX]] | [[04-Produto-e-Design/Landing-Page-Plano-de-Implementacao]] | [[04-Produto-e-Design/Identidade-Visual-e-UI]] | [[05-Operacao/QA-Site-Institucional]]

> **Status:** aprovada pelo fundador e **implementada** em `feat/site-institucional`, sem commit nem publicação. A coluna "hoje" abaixo descreve a versão anterior. Protótipo navegável: `brain/04-Produto-e-Design/propostas/site-v2-prototipo.html` (abrir no navegador).

## Diagnóstico (feedback do fundador, confirmado por medição)

| Página | Palavras hoje | Palavras no protótipo | Telas no celular hoje | Telas no protótipo |
| :--- | :-: | :-: | :-: | :-: |
| Início | 837 | cerca de 285 | 14,9 | 7,4 |
| Como funciona | 656 | cerca de 145 | 10,5 | 3,9 |
| Planos | 431 | cerca de 110 | 8,7 | 2,8 |
| Sobre | 260 | cerca de 90 | 5,6 | 2,6 |

- **Mensagem:** o título atual é uma frase de efeito e só o texto de apoio diz o que é o produto.
- **Visual:** Como funciona e Sobre não têm nenhum ícone. As explicações dependem de parágrafos.
- **Planos:** preço, teste, 14 linhas de recursos, exclusões e 6 dúvidas em seis seções seguidas.
- **Navegação:** no mesmo menu, Como funciona, Planos e Sobre abriam páginas; Simulador e Dúvidas rolavam a home. O botão "Ver em 4 passos" também rolava a home, embora exista uma página com o mesmo assunto.

## Referências consultadas em 2026-12-28
- **Square Loyalty, Loopy Loyalty e Stamp Me:** título de até 10 palavras que diz o que é o produto, e recursos com título de 2 a 4 palavras.
- **Donuz:** cartões de saldo e prêmio sobre a imagem principal.
- **Goomer:** blocos ilustrados por situação de uso.
- **Loopy Loyalty, Conta Azul e Nuvemshop:** cartões de preço lado a lado. Conta Azul e Basecamp mostram uma vez o que é igual em todos os planos.
- Nenhuma referência lida tinha um plano só. A solução dos dois cartões (Mensal e Anual) é uma adaptação nossa.

## Decisões propostas
1. **Título diz o que é:** "Programa de fidelidade que traz seu cliente de volta".
2. **Cada item do menu é uma página:** `/como-funciona`, `/recursos` (nova), `/planos`, `/duvidas` (nova) e `/sobre`. O menu nunca rola a página. `/simulador` (nova) é acessado pela home e pelo rodapé.
3. **Sem redirecionamentos:** `/#simulador` e `/#duvidas` nunca foram publicados; basta trocar os links internos.
4. **Planos:** dois cartões (Mensal R$ 99, Anual R$ 79 por mês com R$ 948 cobrados por ano), uma lista única do que está incluso e 4 dúvidas de cobrança.
5. **Texto:** uma ideia por bloco, uma frase de apoio e listas de até 3 itens com ícone.
6. **Ilustração própria:** loja com toldo, caixa e celular feitos em código, na paleta oficial. Sem fotos de banco nem clientes inventados.
7. **Mesma estrutura em todas as páginas:** título, uma frase, conteúdo ilustrado e chamada final (Planos usa os próprios cartões como chamada).

## Como ficou no código
- Textos, menu e dúvidas: `frontend/src/features/marketing/content.ts`. Páginas: `frontend/src/app/(public)/(marketing)/`.
- Peças das ilustrações: `components/illustrations.tsx` e `components/feature-art.tsx`. A cena do topo (`hero-demo.tsx`) é clicável: registra a compra e mostra o saldo mudar.
- Medido no código: início 309 palavras e 8,3 telas no celular; Como funciona 152 e 4,8; Planos 120 e 3,8. Fica um pouco acima do protótipo pelas informações do rodapé e pela demonstração.
- Diferenças do protótipo: Sobre ganhou contato (WhatsApp e e-mail) e o cartão de carimbo virou "nove cafés, o décimo é por conta da casa", para bater com o desenho de dez pontos.

## Cuidados mantidos
- Manter tudo que já foi corrigido em [[05-Operacao/QA-Site-Institucional]]: foco, menu ao voltar, letra grande, 320px e 404.
- Atualizar `middleware.ts`, `sitemap.ts`, medição de cliques e o mapa de módulos com as rotas novas.
- Informações que saem de vista (limites de campanha, assinatura durante o teste, convites pendentes) continuam nas respostas de `/duvidas`.
- Termos e Privacidade não mudam de conteúdo.
