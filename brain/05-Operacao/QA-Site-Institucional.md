---
title: QA do Site Institucional — Problemas, Causas e Soluções
tags:
  - pontus
  - operacao
  - qa
  - landing
updated: 2026-12-28
summary: Auditoria e regressão do site (feat/site-institucional). Traz cada problema com causa, solução e como evitar, os resultados finais e o que não foi testado. Consultar antes de mexer no site.
---

# QA do Site Institucional

Relacionado: [[00-INDEX]] | [[04-Produto-e-Design/Landing-Page-Plano-de-Implementacao]] | [[05-Operacao/Dividas-Tecnicas-e-Auditorias]] | [[02-Infra-e-Integracoes/Tags-SEO-e-Analytics]]

## Como foi feito
1. Quatro agentes auditaram visual, marketing, uso e fatos (texto comparado com o código): 41 achados.
2. Os achados aprovados passaram por três rodadas: um agente implementou e dois independentes verificaram, um a tela e outro o texto. O que falhou voltou para a implementação.
3. A terceira rodada foi aprovada só com pontos de gravidade baixa. Depois vieram os últimos ajustes e a regressão na versão de produção.

## Problemas e soluções

| Problema | Causa | Solução | Como evitar |
| :--- | :--- | :--- | :--- |
| Botões como "Registrar compra" sem a mãozinha | O Tailwind v4 usa o cursor padrão em `button` | Regra em `globals.css`, dentro de `.force-light` | Usar `button` ou `a` de verdade; a regra cobre o resto |
| Menu do celular continuava aberto ao navegar ou voltar | Só observava o `pathname`, que não muda entre âncoras | Também ouve `popstate`, `hashchange` e a saída do foco | Testar o botão voltar com âncoras da mesma página |
| Letra grande do navegador causava rolagem lateral e palavras partidas | Larguras fixas; o primeiro conserto (`break-words` geral) partiu até o preço | `min-w-0`, quebra de linha, tamanhos com `vw` abaixo de `20rem` e tabela que rola por dentro | Nunca pôr `break-words` no layout; testar com letra de 20, 24 e 32px |
| Sobra lateral de 12px em janela de 320px com barra de rolagem | O cabeçalho precisava de 317px e a área útil era de 305px | Vãos menores abaixo de `20.5rem` | Testar 320px com e sem barra de rolagem |
| Botão da demonstração mudava de lugar entre cliques | A mensagem trocava de uma para duas linhas | Altura reservada pela largura do próprio cartão (`@container`) | Medir a posição do botão em cliques seguidos |
| Foco do teclado fraco ou invisível | Contorno padrão verde claro, contraste de 2,4:1 | Contorno de 2px na cor do texto, em `globals.css` | Não usar `outline-none` sem substituto |
| Falso botão na ilustração de `/como-funciona` | Ilustração com aparência clicável | Trocado por texto | O que não clica não deve parecer botão |
| Endereço inexistente mostrava a tela padrão em inglês | Não havia `app/not-found.tsx` | Página 404 em português com duas saídas | Conferir a 404 em cada regressão |
| Barra de rolagem e controles escuros no site claro | O painel grava o tema no `html` | `color-scheme: light` com `html:has(.force-light)` | Testar o site com o tema escuro salvo |
| Conta do simulador podia não fechar por R$ 1 | Cada valor era arredondado só na exibição | Cashback arredondado antes de calcular o saldo | Calcular com o mesmo valor que aparece na tela |
| Textos prometiam mais do que o sistema faz | Copy escrita sem ler o backend | Textos refeitos a partir do código | Conferir no código cada promessa, preço e prazo |
| Política citava registros de acesso, SMS e limites de consulta de forma incorreta | Rascunho genérico | Texto ajustado ao que o código faz | Mudou coleta, fornecedor ou canal? Atualizar a Privacidade na mesma entrega |
| `tsc` acusava rotas `/pdv` e `/kds` inexistentes | Cache `.next` de outra branch | Novo `next build` | Refazer o build ao trocar de branch |

## Site V2 (2026-12-28)

| Problema | Causa | Solução | Como evitar |
| :--- | :--- | :--- | :--- |
| Menu misturava páginas e rolagem | `NAV_ITEMS` tinha âncoras da home | Uma página por item | Não pôr `/#ancora` no menu |
| CPF cortado nas ilustrações estreitas | Letra fixa em cartão que encolhe | Letra pela largura do cartão (`cqw` com `@container`) | Medir ilustrações em 320, 768 e 1024px |
| Cartões de recurso apertados no tablet | Duas colunas dentro de duas colunas | Ilustração abaixo do texto entre 768 e 1023px | Olhar 768px, não só celular e computador |

**Regressão na versão de produção local:** build, tipos e lint sem erro; sete páginas em nove larguras (320 a 1440px) sem rolagem lateral nem ilustração cortada; axe sem violações em 375 e 1440px; nenhum link interno quebrado; menu, voltar, Esc, foco, simulador e dúvidas funcionando; `/recursos`, `/simulador` e `/duvidas` redirecionam de `app` para `www`. Letra do navegador em 20, 24 e 32px sem rolagem lateral em 375px. Celular simulado: conteúdo principal entre 1,2s e 1,4s, sem saltos de layout. Continua valendo a lista "Não testado".

## Resultado da versão anterior (versão de produção local)
- Build, lint (0 erros, 22 avisos) e tipos sem erro.
- `/`, `/como-funciona`, `/planos` e `/sobre` respondem 200. `/termos` e `/privacidade` respondem 404 e ficam fora do rodapé e do sitemap até preencher `legal.ts`.
- Nenhum link interno nem âncora quebrados. Axe sem violações em 375 e 1440px. Sem rolagem lateral em 320, 375, 768, 1024 e 1440px. Nenhum erro de console, exceto o esperado na 404.
- Celular simulado (CPU 4x mais lenta, rede limitada): conteúdo principal entre 1,3s e 1,4s, sem saltos de layout.

## Não testado
- Safari, Firefox e aparelhos reais (só Edge sem janela, com celular emulado).
- Envio dos formulários de cadastro, abertura do WhatsApp e do e-mail, valores cadastrados na Stripe e variáveis de produção (por exemplo, se o SMS está desligado).
- Tela do painel com o teste vencido.

## Limites conhecidos
- Tela de 320px com letra de 32px ainda tem rolagem lateral.
- Com letra aumentada no celular, o botão da demonstração ainda muda de lugar.
