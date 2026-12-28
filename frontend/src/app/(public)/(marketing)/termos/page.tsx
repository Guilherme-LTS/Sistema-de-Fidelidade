import Link from "next/link"
import { Dado, LegalPage, type LegalSection } from "@/features/marketing/components/legal-page"
import { CONTATO, PLANO } from "@/features/marketing/content"
import { LEGAL_PUBLICADO } from "@/features/marketing/legal"
import { formatBRLInteiro } from "@/features/marketing/lib/format"
import { pageMetadata } from "@/features/marketing/lib/page-metadata"

export const metadata = {
  ...pageMetadata({
    path: "/termos",
    title: "Termos de Uso | Pontus",
    description: "As regras para usar o Pontus, para estabelecimentos e para quem participa dos programas de fidelidade.",
  }),
  ...(!LEGAL_PUBLICADO && { robots: { index: false, follow: false } }),
}

const secoes: LegalSection[] = [
  {
    id: "sobre-os-termos",
    titulo: "Sobre estes termos",
    conteudo: (
      <>
        <p>
          O Pontus é operado por <Dado campo="razaoSocial" nome="razão social" />, CNPJ <Dado campo="cnpj" nome="CNPJ" />, com sede em{" "}
          <Dado campo="endereco" nome="endereço" />. Estes termos valem
          para os estabelecimentos que assinam o Pontus, para suas equipes e para os clientes que participam dos programas.
        </p>
        <p>
          O uso dos dados pessoais está explicado na <Link href="/privacidade">Política de Privacidade</Link>.
        </p>
      </>
    ),
  },
  {
    id: "servico",
    titulo: "O que o Pontus faz",
    conteudo: (
      <>
        <p>
          O Pontus permite que um estabelecimento crie seu programa de pontos, cashback ou os dois, registre compras e resgates, receba
          avaliações e envie avisos aos clientes.
        </p>
        <p>
          O Pontus não emite nota fiscal, não processa o pagamento das compras no estabelecimento e não garante aumento de vendas. Simulações
          mostradas no site são estimativas.
        </p>
      </>
    ),
  },
  {
    id: "conta",
    titulo: "Sua conta",
    conteudo: (
      <ul>
        <li>Informe dados verdadeiros e mantenha-os atualizados.</li>
        <li>Guarde sua senha. Cada pessoa da equipe deve usar o próprio acesso.</li>
        <li>Quem cria a conta de um estabelecimento declara que pode representá-lo.</li>
        <li>Para contratar o Pontus é preciso ter 18 anos ou mais.</li>
        <li>Avise a gente se suspeitar de uso indevido.</li>
      </ul>
    ),
  },
  {
    id: "teste",
    titulo: "Teste grátis",
    conteudo: (
      <>
        <p>O estabelecimento pode testar por 14 dias sem cadastrar cartão. Se não assinar, nada é cobrado.</p>
        <p>
          Depois do teste, sem assinatura ativa, você continua consultando seus dados, mas não registra compras nem entrega prêmios pelo
          painel. Avaliações e contatos enviados pelos clientes ainda podem entrar e, se o bônus estiver ligado, gerar pontos.
        </p>
      </>
    ),
  },
  {
    id: "assinatura",
    titulo: "Assinatura e pagamento",
    conteudo: (
      <>
        <ul>
          <li>
            O plano custa {formatBRLInteiro(PLANO.mensal)} por mês ou {formatBRLInteiro(PLANO.anualTotal)} por ano, cobrados no cartão de
            crédito pela Stripe.
          </li>
          <li>A assinatura se renova sozinha ao fim de cada período, até ser cancelada.</li>
          <li>O plano inclui até 10 pessoas ativas na equipe, além do administrador. Convites pendentes também contam.</li>
          <li>Se o pagamento falhar, vale a mesma regra de quem está sem assinatura ativa, até a regularização.</li>
        </ul>
        <p>
          Se o preço mudar, avisaremos por e-mail com pelo menos 30 dias de antecedência. O novo valor só vale a partir da renovação seguinte, e
          você pode cancelar antes dela.
        </p>
      </>
    ),
  },
  {
    id: "cancelamento",
    titulo: "Cancelamento e reembolso",
    conteudo: (
      <>
        <p>O cancelamento é feito no painel, sem multa. O acesso continua até o fim do período já pago, e não há nova cobrança.</p>
        <p>
          Você pode desistir em até 7 dias corridos depois da primeira cobrança e receber de volta o valor integral. Não precisa
          explicar o motivo. Peça pelo e-mail <a href={`mailto:${CONTATO.email}`}>{CONTATO.email}</a> ou pelo{" "}
          <a href={CONTATO.whatsappUrl} target="_blank" rel="noopener noreferrer">WhatsApp {CONTATO.whatsapp}</a>. Confirmamos o recebimento e
          pedimos o estorno no mesmo cartão. A assinatura é encerrada, e o prazo para aparecer na fatura depende do banco.
        </p>
        <p>
          Depois desses 7 dias, não devolvemos o valor proporcional do período já iniciado, salvo cobrança indevida, falha grave do serviço ou
          quando a lei exigir.
        </p>
      </>
    ),
  },
  {
    id: "estabelecimento",
    titulo: "Responsabilidades do estabelecimento",
    conteudo: (
      <ul>
        <li>Definir regras claras, informá-las aos clientes e cumprir os prêmios e o cashback oferecidos.</li>
        <li>Obter o consentimento do cliente antes de cadastrar o CPF e usar os dados só para o programa.</li>
        <li>Registrar compras e resgates corretamente.</li>
        <li>Enviar campanhas verdadeiras e respeitar quem não quer receber.</li>
        <li>Cumprir suas obrigações fiscais, de consumo e de proteção de dados.</li>
      </ul>
    ),
  },
  {
    id: "dados-dos-clientes",
    titulo: "Dados dos seus clientes",
    conteudo: (
      <>
        <p>
          Nos dados do seu programa, você decide como usar e o Pontus trata os dados para prestar o serviço, seguindo suas instruções e a lei.
        </p>
        <p>
          Nós protegemos esses dados, usamos apenas os fornecedores listados na <Link href="/privacidade">Política de Privacidade</Link> e
          avisamos você sem demora se houver um incidente que os afete. Também ajudamos a responder aos pedidos dos seus clientes.
        </p>
        <p>
          Quando você pede o encerramento da conta, pode receber uma cópia desses dados. Depois nós os apagamos, no prazo e com as exceções da
          Política de Privacidade.
        </p>
      </>
    ),
  },
  {
    id: "cliente",
    titulo: "Pontos, cashback e prêmios",
    conteudo: (
      <>
        <p>
          Cada programa pertence ao estabelecimento que o criou. É ele quem define validade, limites e prêmios, e quem responde pela entrega.
        </p>
        <ul>
          <li>Pontos e cashback valem apenas no estabelecimento em que foram ganhos.</li>
          <li>O saldo não vira dinheiro, não rende juros e não pode ser transferido por Pix.</li>
          <li>O saldo pode vencer, conforme a regra do programa.</li>
          <li>Registros feitos por erro ou fraude podem ser corrigidos.</li>
        </ul>
      </>
    ),
  },
  {
    id: "uso-proibido",
    titulo: "O que não é permitido",
    conteudo: (
      <ul>
        <li>Usar dados de outra pessoa sem autorização ou criar compras falsas.</li>
        <li>Consultar CPFs de terceiros ou coletar dados em massa.</li>
        <li>Tentar invadir, sobrecarregar ou copiar o sistema.</li>
        <li>Enviar conteúdo ilegal, ofensivo ou enganoso.</li>
      </ul>
    ),
  },
  {
    id: "disponibilidade",
    titulo: "Disponibilidade e responsabilidade",
    conteudo: (
      <>
        <p>
          Trabalhamos para manter o Pontus no ar, mas podem ocorrer manutenções e falhas, inclusive de fornecedores. O serviço depende de
          conexão com a internet.
        </p>
        <p>
          Cada parte responde pelos danos que causar, nos limites da lei. Nada nestes termos retira direitos garantidos pelo Código de Defesa do
          Consumidor.
        </p>
      </>
    ),
  },
  {
    id: "encerramento",
    titulo: "Suspensão e encerramento",
    conteudo: (
      <>
        <p>
          Podemos suspender uma conta em caso de fraude, risco à segurança ou descumprimento destes termos. Antes de suspender, avisamos por
          e-mail o motivo e damos prazo para corrigir, exceto em caso de fraude, risco à segurança ou ordem legal.
        </p>
        <p>
          Você pode pedir o encerramento da sua conta pelo e-mail <Dado campo="emailContato" nome="e-mail de contato" />.
        </p>
        <p>
          O saldo dos clientes é um compromisso do seu estabelecimento. Antes de encerrar o programa, avise seus clientes e dê um prazo razoável
          para usarem pontos e cashback.
        </p>
      </>
    ),
  },
  {
    id: "marca",
    titulo: "Marca e conteúdo",
    conteudo: (
      <p>
        A marca, o sistema e os textos do Pontus pertencem à empresa que o opera. O estabelecimento continua dono da própria marca, das imagens
        e do conteúdo que envia, e autoriza o uso deles para o programa funcionar.
      </p>
    ),
  },
  {
    id: "mudancas",
    titulo: "Mudanças, lei e contato",
    conteudo: (
      <>
        <p>
          Podemos atualizar estes termos. A data no topo mostra a versão atual, e mudanças importantes serão avisadas por e-mail ou no painel.
        </p>
        <p>
          Vale a lei brasileira. Antes de qualquer processo, fale com a gente para tentarmos resolver. Se for preciso, o consumidor pode escolher
          o foro de onde mora. Nos demais casos, vale o foro da sede da empresa que opera o Pontus.
        </p>
        <p>
          Dúvidas: <Dado campo="emailContato" nome="e-mail de contato" />.
        </p>
      </>
    ),
  },
]

export default function TermosPage() {
  return (
    <LegalPage
      titulo="Termos de Uso"
      resumo="As regras para usar o Pontus, para estabelecimentos e para quem participa dos programas."
      secoes={secoes}
    />
  )
}
