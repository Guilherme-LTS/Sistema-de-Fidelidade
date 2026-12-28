import { Dado, LegalPage, type LegalSection } from "@/features/marketing/components/legal-page"
import { LEGAL_PUBLICADO } from "@/features/marketing/legal"
import { pageMetadata } from "@/features/marketing/lib/page-metadata"

export const metadata = {
  ...pageMetadata({
    path: "/privacidade",
    title: "Política de Privacidade | Pontus",
    description: "Quais dados o Pontus usa, para quê, com quem compartilha e como você exerce seus direitos.",
  }),
  ...(!LEGAL_PUBLICADO && { robots: { index: false, follow: false } }),
}

const secoes: LegalSection[] = [
  {
    id: "quem-somos",
    titulo: "Quem cuida dos seus dados",
    conteudo: (
      <>
        <p>
          O Pontus é operado por <Dado campo="razaoSocial" nome="razão social" />, CNPJ <Dado campo="cnpj" nome="CNPJ" />, com sede em{" "}
          <Dado campo="endereco" nome="endereço" />.
        </p>
        <p>
          O estabelecimento onde você compra decide as regras do programa dele e é o controlador dos dados desse programa. O Pontus trata
          esses dados em nome dele, como operador.
        </p>
        <p>
          O Pontus é controlador dos dados da sua conta na plataforma, que vale para todos os estabelecimentos participantes, e dos dados de
          cadastro e cobrança dos próprios estabelecimentos.
        </p>
      </>
    ),
  },
  {
    id: "dados",
    titulo: "Quais dados usamos",
    conteudo: (
      <>
        <p>
          <strong>Se você é cliente de um estabelecimento:</strong>
        </p>
        <ul>
          <li>CPF e, quando informados, nome, telefone e e-mail.</li>
          <li>Valor e data das compras registradas, pontos, cashback e resgates.</li>
          <li>Notas e comentários que você deixa nas avaliações.</li>
          <li>Suas preferências de aviso.</li>
          <li>Registro do seu consentimento, que pode incluir data, endereço IP, navegador e quem fez o cadastro.</li>
        </ul>
        <p>
          <strong>Se você tem ou trabalha em um estabelecimento:</strong>
        </p>
        <ul>
          <li>Nome, e-mail, telefone e perfil de acesso.</li>
          <li>Nome, CNPJ, endereço, localização e contatos do negócio.</li>
          <li>Histórico de ações no painel, que pode incluir endereço IP.</li>
          <li>Situação da assinatura e faturas. O número do cartão fica com a Stripe e não é guardado pelo Pontus.</li>
        </ul>
      </>
    ),
  },
  {
    id: "finalidades",
    titulo: "Para que usamos",
    conteudo: (
      <>
        <p>Usamos os dados para:</p>
        <ul>
          <li>Calcular saldos, registrar resgates e mostrar seu histórico no programa de que você participa.</li>
          <li>Criar e proteger sua conta.</li>
          <li>
            Enviar avisos do programa e campanhas do estabelecimento por e-mail. Os e-mails de campanha
            começam ligados para quem cria conta ou confirma o e-mail, e você pode desligar quando quiser.
          </li>
          <li>Evitar fraudes e manter registro das ações.</li>
          <li>Cobrar a assinatura dos estabelecimentos e cumprir obrigações legais.</li>
        </ul>
        <p>
          <strong>O que nos permite usar seus dados em cada caso:</strong>
        </p>
        <ul>
          <li>Primeiro cadastro do seu CPF no Pontus: seu consentimento.</li>
          <li>Sua conta, a assinatura e os avisos do programa: o contrato com você.</li>
          <li>Campanhas por e-mail: legítimo interesse do estabelecimento em falar com quem já é cliente dele.</li>
          <li>Contato por WhatsApp: sua autorização.</li>
          <li>Registros fiscais: obrigação legal.</li>
          <li>Prevenção de fraudes e registro das ações: legítimo interesse em manter o serviço seguro.</li>
        </ul>
        <p>Não vendemos seus dados pessoais.</p>
      </>
    ),
  },
  {
    id: "consulta-por-cpf",
    titulo: "Consulta rápida por CPF",
    conteudo: (
      <>
        <p>
          O Pontus permite consultar pontos digitando apenas o CPF, sem senha. Quem digitar um CPF cadastrado vê o primeiro nome, os
          estabelecimentos em que a pessoa participa, os saldos e os prêmios disponíveis.
        </p>
        <p>
          A consulta também informa se há e-mail, telefone, conta criada e autorização para WhatsApp, mas não mostra o contato nem o nome
          completo. Na recuperação de senha, aparece só uma parte do e-mail. O número de tentativas é limitado.
        </p>
      </>
    ),
  },
  {
    id: "compartilhamento",
    titulo: "Com quem compartilhamos",
    conteudo: (
      <>
        <p>
          Cada estabelecimento vê os dados dos clientes do programa dele. Se você já tem cadastro no Pontus, um estabelecimento novo que digitar
          seu CPF vê seu nome e pode incluir você no programa dele.
        </p>
        <p>Também usamos fornecedores que tratam dados para manter o serviço funcionando:</p>
        <ul>
          <li>Supabase: banco de dados, login e arquivos, em São Paulo.</li>
          <li>Render: servidor da aplicação, em São Paulo.</li>
          <li>Vercel: hospedagem do site e estatísticas de visita.</li>
          <li>Cloudflare: endereço do site e proteção da conexão.</li>
          <li>Resend: envio de e-mails.</li>
          <li>Stripe: cobrança da assinatura dos estabelecimentos.</li>
          <li>
            Google Maps e OpenStreetMap: mostram mapas e ajudam a buscar endereços. Ao carregar o mapa, eles recebem seu endereço IP e dados do
            navegador.
          </li>
        </ul>
        <p>
          Alguns desses fornecedores podem tratar dados fora do Brasil. Pelo nosso e-mail, você pode perguntar quais são, em que país atuam e
          qual garantia da LGPD usamos em cada caso.
        </p>
        <p>Também podemos compartilhar dados quando a lei ou uma ordem de autoridade exigir.</p>
      </>
    ),
  },
  {
    id: "avisos",
    titulo: "E-mails e avisos",
    conteudo: (
      <>
        <p>
          Todo e-mail de campanha traz um caminho para parar de receber promoções. Se você tem conta, também escolhe quais avisos do programa
          recebe. Se não tem conta, peça pelo nosso e-mail e desligamos os avisos para você.
        </p>
        <p>
          O estabelecimento só pode falar com você pelo WhatsApp se você autorizar, e você pode retirar essa autorização quando quiser. Hoje não enviamos
          SMS.
        </p>
      </>
    ),
  },
  {
    id: "navegador",
    titulo: "Cookies e armazenamento no navegador",
    conteudo: (
      <>
        <p>
          Guardamos no seu navegador o que é necessário para manter você conectado e lembrar escolhas, como o tema do painel. Se você limpar o
          navegador, precisará entrar de novo.
        </p>
        <p>
          Medimos as visitas e podemos medir cliques nos botões principais do site com o Vercel Analytics, que não usa cookies. Hoje o site não
          tem ferramentas de publicidade que acompanham você em outros sites.
        </p>
      </>
    ),
  },
  {
    id: "retencao",
    titulo: "Por quanto tempo guardamos",
    conteudo: (
      <>
        <p>
          Mantemos os dados enquanto sua conta ou o programa do estabelecimento estiver em uso. A exclusão não é
          automática: ela acontece quando você pede.
        </p>
        <ul>
          <li>
            Pedido de exclusão: em até 30 dias, depois de confirmar sua identidade, apagamos ou tornamos anônimos seus dados, inclusive no
            histórico interno. Guardamos só o que a lei exige ou o que for preciso para defesa em processos, usamos esses dados só para isso e
            avisamos o que ficou e por quê.
          </li>
          <li>Cobranças e documentos fiscais: guardados pelo prazo da lei, em geral 5 anos.</li>
        </ul>
        <p>Quando um estabelecimento pede o encerramento da conta, apagamos os dados do programa dele do mesmo jeito.</p>
      </>
    ),
  },
  {
    id: "direitos",
    titulo: "Seus direitos",
    conteudo: (
      <>
        <p>A LGPD garante que você possa pedir:</p>
        <ul>
          <li>Confirmação de que tratamos seus dados e acesso a eles.</li>
          <li>Correção do que estiver incompleto ou errado.</li>
          <li>Anonimização, bloqueio ou exclusão, quando a lei permitir.</li>
          <li>Portabilidade e informação sobre com quem compartilhamos.</li>
          <li>Retirada do consentimento e oposição a um tratamento.</li>
        </ul>
        <p>
          Peça pelo nosso canal de privacidade, o e-mail <Dado campo="emailContato" nome="e-mail de contato" />. O atendimento é gratuito, e a
          declaração completa sobre seus dados é entregue em até 15 dias. Podemos confirmar sua identidade antes de responder. Se o pedido for sobre o
          programa de um estabelecimento, você também pode falar direto com ele.
        </p>
        <p>Se não ficar satisfeito, você pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).</p>
      </>
    ),
  },
  {
    id: "menores",
    titulo: "Crianças e adolescentes",
    conteudo: (
      <>
        <p>
          O Pontus não é feito para crianças. Menores de 16 anos não devem criar conta, e quem tem 16 ou 17 anos precisa da autorização do pai,
          da mãe ou do responsável.
        </p>
        <p>
          Não pedimos data de nascimento, por isso podemos não saber a idade de quem se cadastra. Se você é responsável por um menor cadastrado sem
          autorização, escreva para a gente, e apagaremos os dados dele.
        </p>
      </>
    ),
  },
  {
    id: "seguranca",
    titulo: "Segurança",
    conteudo: (
      <p>
        A conexão com o site é criptografada, o acesso da equipe segue o perfil de cada pessoa e os dados de cada estabelecimento são
        separados. Nenhum sistema é totalmente imune. Se houver um incidente com risco relevante para você, avisaremos você e a ANPD, como
        manda a lei.
      </p>
    ),
  },
  {
    id: "mudancas",
    titulo: "Mudanças nesta política",
    conteudo: <p>Quando esta política mudar, atualizaremos a data no topo. Se a mudança for importante, avisaremos por e-mail ou na sua conta.</p>,
  },
]

export default function PrivacidadePage() {
  return (
    <LegalPage
      titulo="Política de Privacidade"
      resumo="Quais dados o Pontus usa, para quê, com quem compartilha e como você exerce seus direitos."
      secoes={secoes}
    />
  )
}
