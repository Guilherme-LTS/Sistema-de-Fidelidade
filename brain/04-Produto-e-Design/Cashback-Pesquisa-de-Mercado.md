---
title: Cashback — Pesquisa de Mercado e Referências Oficiais
tags:
  - pontus
  - cashback
  - pesquisa-de-mercado
  - produto
  - referencias
updated: 2026-12-24
summary: Análise aprofundada de players nacionais e internacionais de cashback/fidelidade, documentações técnicas oficiais, regulação BACEN (Resolução BCB nº 150/2021) e decisões sobre o que adotar ou rejeitar no Pontus.
---

# 🔎 Cashback — Pesquisa de Mercado e Referências Oficiais

Relacionado: [[00-INDEX]] | [[04-Produto-e-Design/Cashback-Plano-Estrategico-e-Arquitetura]] | [[03-Regras-de-Negocio/Cashback-e-Integracao-Fidelidade]] | [[04-Produto-e-Design/Cashback-Estrategia-Comercial-e-Marketing]]

> [!IMPORTANT] Objetivo desta nota
> Documentar com base em **documentações oficiais, APIs e centrais de ajuda** como empresas líderes operam cashback e créditos de loja no Brasil e no mundo, evitando que o Pontus copie práticas inadequadas (como modelos *open-loop* regulados pelo Banco Central) ou cometa erros clássicos de arquitetura financeira.

---

## 1. Base Regulatória no Brasil (Closed-Loop vs. Open-Loop)

> [!CAUTION] Regra de Ouro Regulatória — Resolução BCB nº 150/2021 (Art. 2º)
> O Pontus **deve operar exclusivamente em arranjo fechado (*closed-loop*) de propósito limitado** por estabelecimento ou rede/franquia do mesmo grupo econômico.

- **Fundamento Legal**: Lei nº 12.865/2013 e [Resolução BCB nº 150/2021](https://www.bcb.gov.br/) (substituiu a Circular BCB nº 3.682/2013).
- **Por que isso importa**:
  - Créditos de cashback resgatáveis **exclusivamente como desconto diferido em compras futuras no próprio restaurante emissor** configuram **arranjo fechado de propósito limitado** — dispensado de autorização como Instituição de Pagamento (IP) pelo Banco Central e fora do SPB.
  - **Riscos de descaracterização (o que NÃO fazer)**: permitir saque em Pix, transferência entre usuários (P2P) ou uso do saldo acumulado em um restaurante A para abater conta no restaurante B (sem vínculo societário/mesma marca). Isso transformaria o Pontus em arranjo aberto/instituição de pagamento regulada, exigindo licença BACEN, capital mínimo, PLD/KYC bancário e tributação específica.

---

## 2. Players Nacionais Analisados

### 2.1 CRMBonus (Giftback / Vale Bônus)
- **Fontes oficiais**: [crmbonus.com.br](https://www.crmbonus.com.br/) | [Central de Ajuda Vale Bônus / CRMBonus](https://valebonus.zendesk.com/) | [Termos e LGPD](https://www.crmbonus.com.br/)
- **Modelo**: *Giftback* pós-compra focado em **urgência de recompra** (não é carteira eterna de dinheiro).
- **Mecânica e Regras**:
  - Percentual típico entre **10% e 30%** do valor da compra inicial.
  - Validade **curta e temporária** (geralmente **15 a 45 dias**) para acelerar o retorno.
  - **Valor mínimo na compra de resgate** (frequentemente proporcional ao bônus, ex.: pedido mínimo de 2x–3x o valor do crédito).
  - **Teto de desconto por pedido** (ex.: o crédito abate no máximo **30% a 50%** do novo carrinho, garantindo entrada de dinheiro novo).
  - **Validação antifraude no balcão**: cliente informa celular e confirma resgate com **código PIN temporário** enviado via SMS/WhatsApp.
  - **Trava anti-corrente**: compras pagas total ou parcialmente com *giftback* **não geram novo *giftback***.
  - **Estorno/devolução**: devolução total cancela o *giftback* gerado; devolução parcial recalcula o saldo conforme política da marca.
  - **Uso exclusivo**: vinculado ao CPF/celular do comprador, válido apenas na marca/grupo emissor.
- **Modelo comercial**: SaaS B2B enterprise/mid-market (forte presença em redes e ecossistema iFood), normalmente via contrato consultivo.

### 2.2 FideliZii
- **Fontes oficiais**: [fidelizi.com.br](https://www.fidelizi.com.br/)
- **Modelo**: Fidelidade física para *food service* e varejo (totem/tablet no balcão + automação de reativação).
- **Mecânica e Regras**:
  - Identificação rápida por **CPF ou telefone** no balcão/tablet.
  - Foco histórico em pontos/visitas com troca por prêmios do próprio cardápio (CMV baixo).
  - **Carência padrão** (ex.: 1 dia) para mitigar erros de caixa e fraudes de uso imediato.
  - **Validade configurável** (ex.: 12 meses).
  - Automação de reativação ("Funil Automágico") via WhatsApp/SMS para clientes inativos.
- **Modelo comercial**: Assinatura mensal SaaS + **taxa de implantação** (não divulga tabela fixa aberta; varia por número de terminais/filiais e nível de automação).

### 2.3 Donuz / Reton
- **Fontes oficiais**: [donuz.com.br](https://www.donuz.com.br/) | Documentação API REST (`https://donuz.co/api/v1/`) | [Reton](https://www.reton.com.br/)
- **Modelo**: Plataforma brasileira SaaS com suporte tanto a **pontos** quanto a **cashback** e API REST aberta para PDV/ERP.
- **Arquitetura Técnica Observada**:
  - Autenticação por header `Token: SEU_TOKEN`.
  - Endpoints centrais: `/cliente`, `POST /ponto` (lança pontos/cashback), `GET /saldo/{ID}/{cliente}`, `GET /ponto/{ID}` (extrato).
  - **Idempotência**: recomenda uso de **`codigo_de_controle`** para impedir lançamentos duplicados em retries de rede.
  - Suporte a regras por produto/SKU/categoria, filiais e validade configurável.
- **Modelo comercial**: SaaS mensal por pacote (volume de clientes, lojas, app white-label ou IA de retenção Reton).

### 2.4 Méliuz (Referência de Cashback Open-Loop — Contraste)
- **Fontes oficiais**: [meliuz.com.br](https://www.meliuz.com.br/) | [Central de Ajuda Méliuz](https://atendimento.meliuz.com.br/)
- **Modelo**: Marketplace de cashback *open-loop* (saldo em reais sacável via Pix a partir de R\$ 20 para conta do mesmo CPF).
- **Mecânica e Regras**:
  - **Pendente → Confirmado**: saldo aparece como pendente e só confirma em **30 a 90 dias** (após janela de devolução da loja parceira).
  - **Expiração**: até 365 dias para contas ativas; 182 dias por inatividade; prazos curtos em campanhas especiais (ex.: 28 dias).
  - **Estornos**: devolução, troca, cancelamento ou uso de cupom não oficial cancela o cashback mesmo após aparecer como pendente.
  - **Antifraude/PLD**: 1 conta por CPF, análise de conta bancária de mesmo titular, bloqueio cautelar em anomalias.
- **Por que NÃO replicar integralmente**: exigir saque Pix e confirmação em 90 dias traz carga regulatória BACEN/PLD e mata a urgência de retorno do restaurante. O que aproveitamos é apenas o rigor de **estados pendente/confirmado** e **1 conta por CPF**.

### 2.5 Ecossistema Food Service Brasil (Saipos, Goomer, Izio&Co — Benchmarks)
- **Fontes de referência**: [Saipos](https://saipos.com/) | [Goomer](https://www.goomer.com.br/) | [Takeat (estudo cashback restaurantes)](https://takeat.app/) | [GlowPDV](https://glowpdv.com/) | [Repediu / Izio&Co](https://repediu.com.br/)
- **Principais Benchmarks de Mercado para Restaurantes**:
  - **Ticket médio**: clientes que resgatam saldo tendem a gastar **15% a 25% a mais** na visita (efeito psicológico de "dinheiro de volta" reduzindo resistência a bebidas, entradas e sobremesas).
  - **Taxa de retorno em 30 dias**: meta saudável de **> 35%** dos clientes que receberam cashback.
  - **Taxa de resgate ativo (saudável)**: **40% a 60%** do saldo emitido.
    - *Abaixo de 40%*: crédito esquecido ou resgate burocrático no caixa.
    - *Acima de 60%*: percentual possivelmente alto demais, corroendo margem como desconto disfarçado.
  - **Referência de custo vs. Delivery**: comissões de marketplaces de delivery giram entre **15% e 30%**; cashback próprio com custo efetivo de **4% a 8%** para manter o cliente no canal direto gera ROI claramente superior.

---

## 3. Players Internacionais & APIs Técnicas de Referência

### 3.1 Square Loyalty API
- **Documentação oficial**: [Square Loyalty API Overview](https://developer.squareup.com/docs/loyalty-api/overview) | [Square Loyalty Pricing](https://squareup.com/us/en/software/loyalty)
- **Padrões Técnicos de Ouro**:
  - **Ledger estritamente imutável (append-only)**: nenhum evento é editado ou apagado; toda alteração de saldo gera novo registro em `SearchLoyaltyEvents`.
  - **Tipos explícitos de evento**: `ACCUMULATE_POINTS`, `ACCUMULATE_PROMOTION_POINTS`, `CREATE_REWARD`, `DELETE_REWARD`, `EXPIRE_POINTS`, `ADJUST_POINTS`, `OTHER` (usado para *clawback* automático de reembolsos).
  - **Reembolso automático**: `POST /v2/refunds` ligado ao `order_id` deduz automaticamente o saldo correspondente.
  - **Expiração visível**: expõe `expiring_point_deadlines` por conta (lotes prestes a vencer).
  - **Webhooks**: `loyalty.account.updated` e `loyalty.event.created`.
- **Modelo comercial (EUA)**: assinatura mensal **por loja**, escalonada pelo volume de visitas de fidelidade/mês: US\$ 45–49 (0–500 visitas), ~US\$ 75 (501–1.500), ~US\$ 105 (1.501–10.000).

### 3.2 Toast Loyalty (Nativo para Restaurantes)
- **Documentação oficial**: [Toast Central — Loyalty](https://central.toasttab.com/)
- **Mecânica**:
  - Pontos por dólar gasto ou por visita, conversíveis em **desconto monetário fixo** (ex.: US\$ 5 / US\$ 10 off), percentual ou item grátis (com teto de valor).
  - Vínculo por telefone, e-mail ou cartão de crédito; até 5 níveis de recompensa.
  - **Exclusão de marketplaces 3P**: pedidos de Uber Eats / DoorDash / Grubhub não geram benefício.
  - Ajustes manuais restritos por permissão gerencial (`Gift Card Adjustment`).
- **Modelo comercial**: vendido como **módulo add-on** na suíte *Marketing Essentials* (junto com gift cards, e-mail e SMS).

### 3.3 Voucherify (Motor API-First de Promoções e Cashback)
- **Documentação oficial**: [Voucherify Docs — Loyalty Programs](https://docs.voucherify.io/)
- **Padrões Técnicos de Ouro**:
  - **Earning Rules** flexíveis: valor fixo, percentual sobre pedido ou fórmula dinâmica; janelas de data/horário/dia da semana.
  - **Pending Period (Carência em dias)**: bloqueia uso imediato do saldo até passar a janela de cancelamento/devolução.
  - **Multi-Wallet**: carteiras independentes (ex.: pontos, cashback, créditos promocionais) com regras próprias de expiração e carência.
  - **Guardrails de margem**: limites de ganho e de resgate por cliente (dia/semana/mês/ano) e globais do programa.

### 3.4 Talon.One (Subledgers e Rollbacks Transacionais)
- **Documentação oficial**: [Talon.One Docs — Loyalty](https://docs.talon.one/)
- **Padrões Técnicos de Ouro**:
  - **Subledgers**: separa múltiplos saldos lógicos (ex.: pontos vs. cashback) dentro do mesmo programa, cada um com seus próprios estados.
  - **3 estados de saldo explícitos**: `Current` (disponível), `Pending` (em carência) e `Tentative` (simulado em checkout aberto).
  - **Rollback transacional inteligente**: cancelamento de sessão devolve saldo gasto; em devolução parcial, **estorna primeiro lotes ainda `pending`**, evitando impactar saldo já utilizado.

### 3.5 Shopify Store Credit API (Padrão-Ouro de Ledger Monetário)
- **Documentação oficial**: [Shopify GraphQL Admin API — Store Credit](https://shopify.dev/docs/api/admin-graphql)
- **Padrões Técnicos de Ouro**:
  - Conta monetária por moeda (`StoreCreditAccount`), sem misturar pontos abstratos com dinheiro.
  - **4 tipos canônicos de transação no ledger**:
    1. `StoreCreditAccountCreditTransaction` (crédito/emissão com `expiresAt` opcional por lote)
    2. `StoreCreditAccountDebitTransaction` (uso/resgate ou débito manual)
    3. `StoreCreditAccountDebitRevertTransaction` (estorno de débito — devolve ao cliente quando compra com resgate é cancelada!)
    4. `StoreCreditAccountExpirationTransaction` (baixa automática ao atingir `expiresAt`)
  - **Consumo FIFO automático**: sempre debita primeiro o crédito que **vence mais cedo**.
  - Campo **`balanceAfterTransaction`** para auditoria imediata e reconciliação rápida.

---

## 4. Tabela Comparativa Consolidada

| Player | Tipo / Foco | Carência (*Pending*) | Expiração | Travas de Margem | Estorno / Reversão | Antifraude | Modelo Comercial |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **CRMBonus** | Varejo BR (*Giftback* fechado) | Configurável | Curta (15–45d) | Pedido mín. + teto % (30–50%) + sem corrente | Cancela bônus em devolução | PIN SMS/WhatsApp no caixa | SaaS consultivo |
| **FideliZii** | Food/Varejo BR (Pontos + totem) | Padrão ~1d | Configurável (~12m) | Troca por itens CMV baixo | Manual / via suporte | Carência + CPF/tel | Mensalidade + implantação |
| **Donuz / Reton** | Varejo BR (Pontos + Cashback + API) | Configurável | Configurável | Regras por SKU / valor | Via API/painel | `codigo_de_controle` (idempotência) | SaaS por pacote/filiais |
| **Méliuz** | Marketplace BR (*open-loop* Pix) | 30–90 dias | 182–365d | Regras por categoria/parceiro | Cancela se pedido devolvido | PLD, 1 conta/CPF, mesmo titular Pix | Comissão (CPA) de parceiros |
| **Square Loyalty** | POS Global (Ledger + Eventos) | Não é foco central | Em meses (`P12M`) | Regras máx. (não acumula promos) | Automático (`OTHER` clawback) | Ledger imutável + webhooks | US\$ 45–105/mês por loja |
| **Toast Loyalty** | Restaurantes EUA (POS nativo) | Imediato | Opcional | Exclui 3P delivery; teto por item | Espelhado no POS | RBAC para ajustes manuais | Add-on (*Marketing Essentials*) |
| **Voucherify** | API-first Promoções/Fidelidade | Sim (em dias) | Flexível (lote/data) | Limites ganho/resgate por janela | Via API / regras | Multi-wallet + validações | SaaS por volume API |
| **Talon.One** | Enterprise Rule Engine | Sim (`Pending`) | Por lote/ilimitado | Regras granulares de sessão | Rollback automático (prioriza `pending`) | Subledgers isolados | SaaS enterprise |
| **Shopify Store Credit** | E-commerce Global (Moeda real) | Via emissão | `expiresAt` por lote | Saldo fechado na loja | `DebitRevert` nativo | Escopos GraphQL + ledger imutável | Incluso na plataforma |

---

## 5. O Que Adotar vs. O Que Rejeitar no Pontus

| Prática | Decisão para o Pontus | Justificativa |
| :--- | :---: | :--- |
| Arranjo fechado (*closed-loop*) por tenant (sem saque Pix / P2P) | **✅ Adotar (Obrigatório)** | Conformidade com Resolução BCB nº 150/2021 e foco real em recompra no próprio restaurante. |
| Ledger **imutável append-only** + `balance_after_cents` (Square + Shopify) | **✅ Adotar** | Rastreabilidade contábil perfeita, auditoria imediata e facilidade para conciliação futura com PDV/ERP. |
| **Subledger/tabelas independentes** para Cashback vs. Pontos (Talon.One + Voucherify) | **✅ Adotar** | Evita misturar unidades inteiras (pontos) com dinheiro (centavos BRL) e destrava modo híbrido limpo. |
| **Consumo FIFO por `expires_at ASC`** + carência (`grace_period_days`) | **✅ Adotar** | Reaproveita o padrão já validado no Pontus (`resgates.service.ts`) e protege contra uso indevido imediato. |
| **Travas de margem estilo CRMBonus**: pedido mínimo, teto % de desconto no pedido, sem "cashback sobre cashback" | **✅ Adotar** | Protege o restaurante de sangrar margem ou criar ciclo infinito de descontos. |
| **Idempotência obrigatória (`idempotency_key`)** estilo Donuz/Stripe | **✅ Adotar** | Elimina créditos/resgates duplicados em instabilidades de rede no balcão. |
| **`CREDIT_REVERSAL_RESTORE` (`DebitRevert`)** para estorno de resgate (Shopify) | **✅ Adotar** | Garante justiça e consistência quando uma compra com cashback é cancelada. |
| **PIN OTP opcional** para resgates acima de R\$ X (CRMBonus) | **🟡 Adotar como opcional** | Excelente proteção contra fraude no caixa, mas deve ser configurável para não atrasar o balcão (< 3s) em tickets baixos. |
| Saque via Pix / carteira aberta *open-loop* (Méliuz) | **❌ Rejeitar** | Carga regulatória BACEN/PLD desproporcional e quebra o incentivo de recompra no estabelecimento. |
| Taxa de implantação obrigatória / totem físico obrigatório (FideliZii) | **❌ Rejeitar** | Vai contra a proposta de valor self-service do Pontus (*"para quem tem restaurante, não para quem tem TI"*). |
| Cobrança de comissão % sobre vendas | **❌ Rejeitar** | Grande argumento comercial contra marketplaces de delivery; receita previsível via SaaS. |
| Saldo negativo/dívida complexo no MVP para clawback pós-consumo | **❌ Adiar (v2)** | Confunde o consumidor no caixa; no MVP estornar apenas `remaining_cents` disponível + registrar `unrecovered_cents` em auditoria. |
