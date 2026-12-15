import { Link } from 'react-router'

import { readPrivacyContact } from '../../lib/env.ts'
import { PATHS } from '../auth/domain/authStep.ts'
import { PRIVACY_POLICY_VERSION } from './policy.ts'

/**
 * Política de privacidade (LGPD). Texto-modelo para uma instância pessoal do
 * Finanças: quem publicar uma instância aberta a outras pessoas deve revisá-lo
 * com quem entende de LGPD. Mudou algo relevante? Troque PRIVACY_POLICY_VERSION.
 */
export function PrivacyPolicyPage() {
  const contact = readPrivacyContact()
  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <p className="mb-6 text-lg font-semibold tracking-tight text-primary">Finanças</p>
      <article className="flex flex-col gap-6 text-sm leading-relaxed [&_h2]:text-base [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:pl-5">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">Política de privacidade</h1>
          <p className="text-muted-foreground">Versão {PRIVACY_POLICY_VERSION}</p>
        </header>

        <section className="flex flex-col gap-2">
          <h2>Quem cuida dos seus dados</h2>
          <p>
            O Finanças é um app de código aberto. Cada instância tem um responsável (controlador, na
            LGPD): a pessoa que publicou o app e criou a sua conta. É com ela que você fala sobre os
            seus dados.
          </p>
          <p>
            Contato:{' '}
            {contact !== null ? (
              <a className="text-primary underline underline-offset-4" href={`mailto:${contact}`}>
                {contact}
              </a>
            ) : (
              'o e-mail de quem administra esta instância (peça a quem te convidou).'
            )}
          </p>
        </section>

        <section className="flex flex-col gap-2">
          <h2>O que guardamos e por quê</h2>
          <ul>
            <li>
              E-mail e senha, para você entrar. A senha é guardada só como hash (bcrypt), nunca em
              texto.
            </li>
            <li>
              O segredo do app autenticador (2FA) e os códigos de recuperação, guardados só como
              hash.
            </li>
            <li>
              Contas, categorias, lançamentos, tags, orçamentos, regras de categoria e regras de
              alerta que você cria ou importa. O arquivo do extrato é lido no seu aparelho: só os
              lançamentos dele (data, valor e descrição) vão para o servidor. O arquivo em si, com
              agência e número da conta, não sai do aparelho. A descrição pode trazer o nome de quem
              te mandou ou recebeu um Pix: ela fica só na sua conta, para você reconhecer o
              lançamento, e nunca vai para a IA. O nome que você der a cada conta no app fica como
              você digitou: não coloque nele número de cartão nem de conta.
            </li>
            <li>
              Se você cadastrar um cartão de crédito: o dia de fechamento, o dia de vencimento e o
              limite, para saber em qual fatura cada compra e cada parcela cai e quanto do limite
              sobra. A fatura importada segue a mesma regra do extrato: só os lançamentos saem do
              aparelho.
            </li>
            <li>
              Se você registrar que alguém te deve parte de um gasto: o nome como você escrever, o
              valor e quando recebeu, para tirar essa parte do seu gasto e lembrar quem falta pagar.
              Esse nome é de outra pessoa: um apelido ou o primeiro nome basta. Ele fica só na sua
              conta e nunca vai para a IA.
            </li>
            <li>
              Se você guardar um desejo na geladeira: o nome como você escrever, o valor, o dia de
              perguntar de novo e o que você decidiu (ainda quero, desisti ou comprei), para a
              Preguiça perguntar na data e somar o placar do ano. O nome guardado fica só na sua
              conta e no seu chat do Telegram: nunca vai para a IA nem para o aviso guardado. Se
              você ditar o desejo por áudio, vale o que está dito sobre a transcrição de áudio. A
              simulação do "Cabe no bolso?" não grava nada.
            </li>
            <li>
              Se você marcar uma conta que se repete como conta fixa ou mandar ignorar: um código
              calculado a partir do nome e a sua escolha, para não perguntar de novo. O código não
              mostra o nome, mas continua sendo um dado seu. Na conta do ano, também o dia e o valor
              da última cobrança, para a Formiga avisar antes. Tudo isso fica até você tirar a conta
              da lista ou excluir a sua conta, mesmo que apague o lançamento. O Raio-X e o plano
              para sair das dívidas não gravam nada.
            </li>
            <li>
              Se você cadastrar uma chave Pix para cobrar: a chave (que pode ser CPF, CNPJ, celular,
              e-mail ou chave aleatória), o nome e a cidade que aparecem no Pix, para o botão Cobrar
              montar o Pix copia e cola. Ela fica só na sua conta: nunca vai para a IA, para o bot
              nem para os avisos. Trocar ou apagar a chave fica no histórico de segurança, sem o
              valor dela. Fica até você apagar a chave ou excluir a conta. A mensagem de cobrança
              não é gravada.
            </li>
            <li>
              Se você fizer o fechamento do mês: as metas (nome como você escrever e valor alvo, se
              quiser), quanto da sobra de cada mês você anotou em cada uma, e o foco do mês (a
              categoria e o número máximo de vezes), para o Pirarucu avisar quando chegar lá. O app
              só anota: nenhum dinheiro é movido. Na baixa sugerida de um reembolso (&quot;É o Pix
              da Bia?&quot;), a comparação é feita no seu aparelho, e quando você responde &quot;Não
              é&quot;, só o par de ids fica guardado nele, para não perguntar de novo.
            </li>
            <li>
              Os avisos dos vigias (cobrança repetida, gasto fora do normal, teto do orçamento,
              tendência da quinzena, fechamento do mês, lembrete da geladeira, assinatura mais cara
              ou nova, conta do ano chegando, juros ou tarifa cobrados e foco do mês no limite).
              Eles são calculados no servidor do app, por regras, a partir dos seus lançamentos, sem
              IA. Cada aviso guarda só ids, datas e valores, nunca a descrição nem o nome de quem te
              deve.
            </li>
            <li>
              Um histórico de segurança (ex.: códigos gerados, dados exportados), para você
              acompanhar a conta.
            </li>
            <li>A data e a versão em que você aceitou esta política.</li>
            <li>
              Se você ligar o bot do Telegram: o número do chat (chat_id), para o bot responder e
              avisar só você; a última conta que você usou no bot; e, por até 2 dias, o número de
              cada mensagem recebida, para não lançar a mesma duas vezes. O gasto que você manda por
              lá vira um lançamento comum, com a frase como descrição. Também guardamos o horário de
              silêncio que você escolher e quando cada aviso foi mandado ao Telegram, para não
              mandar o mesmo duas vezes.
            </li>
            <li>
              Registros técnicos do login (endereço IP, navegador e horário de cada entrada),
              guardados pelo serviço de login para proteger a conta.
            </li>
          </ul>
          <p>
            Não pedimos CPF, telefone, endereço nem o número, a validade ou o código de segurança do
            cartão. A chave Pix pode ser um CPF ou um celular, mas só entra se você mesmo cadastrar
            para cobrar, e a chave aleatória serve igual. Não usamos cookies de rastreamento nem
            analytics.
          </p>
        </section>

        <section className="flex flex-col gap-2">
          <h2>Base legal</h2>
          <p>
            Execução do serviço que você pediu (art. 7º, V, da LGPD) para a conta e os dados
            financeiros, legítimo interesse (art. 7º, IX) para o histórico de segurança, que protege
            a sua própria conta, e o seu consentimento (art. 7º, I) para a IA e para a transcrição
            de áudio, que você liga e desliga em Ajustes.
          </p>
        </section>

        <section className="flex flex-col gap-2">
          <h2>Quem mais trata os dados (operadores)</h2>
          <ul>
            <li>Supabase: banco de dados, login e funções do servidor.</li>
            <li>Vercel: hospedagem do app no navegador (não recebe seus dados financeiros).</li>
            <li>
              GitHub, se quem administra a instância ligar a cópia de segurança: uma vez por semana,
              um servidor temporário do GitHub copia os dados do banco, confere a cópia e a
              criptografa antes de guardar. O arquivo fica num repositório privado e só abre com uma
              chave que não fica no GitHub.
            </li>
            <li>
              Telegram, se você ligar o bot: passam pelos servidores do Telegram os gastos que você
              mandar, as respostas do bot (saldos e resumo do mês, quando você pede) e os avisos dos
              vigias marcados com &quot;Também no Telegram&quot;. Esses avisos chegam sozinhos, fora
              do horário de silêncio, e trazem valores, nomes de categoria e de conta e a descrição
              dos lançamentos que eles citam. O aviso do foco do mês traz o nome da categoria.
            </li>
            <li>
              O app que você escolher no compartilhar do celular (WhatsApp, por exemplo), quando
              você toca em Enviar no Cobrar: a mensagem vai com o valor e o Pix copia e cola, que
              leva a sua chave, o nome e a cidade. Dali em diante, ela fica com aquele app, fora do
              controle do Finanças.
            </li>
            <li>
              IA, só se você ligar em Ajustes › IA (começa desligada, e desligar vale na hora):
              quando o app ou o bot não entendem uma frase de gasto ou uma pergunta, o texto vai
              para a Groq e, se ela falhar, para a Amazon (Bedrock), ou para o provedor que quem
              administra a instância configurar. Antes de sair, o app esconde e-mail, CPF, CNPJ,
              telefone e números longos (conta, cartão). O resto vai como você escreveu: se a frase
              tiver valor, nome de banco ou de pessoa, eles vão junto; por isso, evite nomes de
              outras pessoas. A IA só devolve as partes da frase; quem confere e calcula é o app.
              Nunca vão dados que já estão guardados no app, como saldos, totais, extratos, nomes de
              conta ou de categoria. No texto digitado, o que o app entende sozinho não passa pela
              IA.
            </li>
            <li>
              Transcrição de áudio, só se você ligar em Ajustes › IA › Áudio no Telegram (começa
              desligada, é separada da IA de texto e desligar vale na hora): cada áudio de voz que
              você grava para o bot, de até 30 segundos, vai inteiro para a Groq (ou para o provedor
              de transcrição que quem administra a instância configurar) virar texto. No áudio não
              dá para esconder nada antes de sair: vai a sua voz e tudo o que der para ouvir. Por
              isso, não fale CPF, número de cartão ou senha, e não mande áudio de outras pessoas
              (áudio encaminhado é recusado). Volta só o texto; dele, o app esconde e-mail, CPF,
              CNPJ, telefone e números longos antes de lançar ou de mandar à IA de texto. O app não
              guarda o áudio nem o texto ouvido: fica só o lançamento, como qualquer outro. Segundo
              a Groq, o que passa pela transcrição não fica guardado por padrão, mas pode ficar até
              30 dias para investigar falhas ou abuso. Quem administra a instância pode desligar
              essa retenção na conta da Groq.
            </li>
          </ul>
        </section>

        <section className="flex flex-col gap-2">
          <h2>Dados fora do Brasil</h2>
          <p>
            Esses serviços podem guardar ou processar dados em outros países, como os Estados
            Unidos. O banco pode ficar em São Paulo, se quem administra a instância escolher essa
            região. A transferência segue o art. 33 da LGPD, com base nas cláusulas de proteção de
            dados de cada fornecedor.
          </p>
        </section>

        <section className="flex flex-col gap-2">
          <h2>Como protegemos</h2>
          <ul>
            <li>
              Login com senha forte e 2FA obrigatório: sem o código do app autenticador, nenhum dado
              abre no app. A exceção é o bot do Telegram, se você ligar: no chat vinculado, ele
              responde saldos e o resumo do mês, lança gastos pendentes e manda os avisos que você
              marcar para o Telegram, protegido pela segurança da sua conta do Telegram. Desvincule
              em Ajustes quando quiser.
            </li>
            <li>
              Isolamento por conta no próprio banco (Row Level Security): uma conta nunca enxerga
              outra.
            </li>
            <li>
              Conexão sempre criptografada (HTTPS) e saída automática após 30 minutos sem uso.
            </li>
            <li>
              Cópia de segurança semanal, quando quem administra a instância liga, criptografada
              antes de ser guardada, para os dados voltarem se algo der errado no banco.
            </li>
          </ul>
        </section>

        <section className="flex flex-col gap-2">
          <h2>Por quanto tempo</h2>
          <p>
            Enquanto a conta existir. Os avisos dos vigias saem sozinhos depois de 180 dias. Ao
            dispensar um aviso, o conteúdo dele é apagado na hora, e só fica uma marca para ele não
            voltar, que sai junto nos 180 dias. Ao excluir a conta, a conta e todos os dados do app
            são apagados na hora. Os registros técnicos do login ficam com o serviço de login até
            expirarem. Cada cópia de segurança criptografada se apaga sozinha em 30 dias: um dado
            excluído some de todas as cópias em até 30 dias. As mensagens que o bot mandou (saldos,
            resumo, gastos, avisos) ficam no seu histórico do Telegram mesmo depois de desvincular
            ou excluir a conta: para apagá-las, apague a conversa no Telegram. O mesmo vale para os
            áudios que você mandou ao bot. Desligar a transcrição não apaga os lançamentos que já
            vieram de áudio: eles ficam como qualquer outro, e você edita ou apaga no app.
          </p>
        </section>

        <section className="flex flex-col gap-2">
          <h2>Seus direitos (art. 18 da LGPD)</h2>
          <ul>
            <li>Acesso e portabilidade: em Ajustes, “Exportar dados” baixa tudo em JSON.</li>
            <li>Correção: edite os dados direto no app.</li>
            <li>Exclusão: em Ajustes, “Excluir conta” apaga tudo.</li>
            <li>Informação, revogação e qualquer outro pedido: use o contato acima.</li>
          </ul>
        </section>

        <section className="flex flex-col gap-2">
          <h2>Mudanças nesta política</h2>
          <p>
            Se algo relevante mudar, a versão muda e o app pede o seu aceite de novo na próxima
            entrada.
          </p>
        </section>

        <p>
          <Link className="text-primary underline underline-offset-4" to={PATHS.home}>
            Voltar para o app
          </Link>
        </p>
      </article>
    </div>
  )
}
