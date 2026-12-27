import { Link } from 'react-router'

import { Wordmark } from '../../components/wordmark.tsx'
import { readPrivacyContact } from '../../lib/env.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { PRIVACY_POLICY_VERSION } from '@financas/app-data/legal/policy.ts'

/**
 * Política de privacidade (LGPD). Texto-modelo para uma instância pessoal do
 * Fin4n: quem publicar uma instância aberta a outras pessoas deve revisá-lo
 * com quem entende de LGPD. Mudou algo relevante? Troque PRIVACY_POLICY_VERSION.
 */
export function PrivacyPolicyPage() {
  const contact = readPrivacyContact()
  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <p className="mb-6 text-foreground">
        <Wordmark />
      </p>
      <article className="flex flex-col gap-6 text-sm leading-relaxed [&_h2]:text-base [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:pl-5">
        <header>
          <h1 className="text-3xl font-bold tracking-tight">Política de privacidade</h1>
          <p className="text-muted-foreground">Versão {PRIVACY_POLICY_VERSION}</p>
        </header>

        <section className="flex flex-col gap-2">
          <h2>Quem cuida dos seus dados</h2>
          <p>
            O Fin4n é um app de código aberto. Cada instância tem um responsável (controlador, na
            LGPD): a pessoa que publicou o app e criou a sua conta. É com ela que você fala sobre os
            seus dados.
          </p>
          <p>
            Contato:{' '}
            {contact !== null ? (
              <a className="text-link underline underline-offset-4" href={`mailto:${contact}`}>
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
              sobra. A fatura que você importa segue a mesma regra do extrato: só os lançamentos
              saem do aparelho.
            </li>
            <li>
              Se quem administra esta instância ligar a fatura automática do cartão Inter: o PDF que
              chega no e-mail é aberto no servidor, com a senha guardada como segredo, e não fica
              salvo. Guardamos o vencimento, o total, as compras lidas (data, descrição, valor e
              parcela), o que você respondeu sobre cada uma e o texto das linhas que têm valor, com
              número de cartão, CPF e outros números longos apagados, para acertar a leitura. Nada
              disso vai para a IA. Sai na exportação e é apagado com a sua conta.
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
              Se você montar um plano de compra: o tipo da compra, o preço e de quando ele é, o mês
              em que você quer, quanto entra vendendo o antigo, quanto já tem guardado fora do app,
              quanto combinou de guardar por mês e os custos que você informar (como seguro e
              quilômetros). Também o que você anotar como separado e, se o app perguntar, a renda e
              o gasto de um mês normal. A conta que diz se dá e quando é feita no seu aparelho, sem
              IA. O app guarda a última resposta que você viu para avisar quando a data mudar. Nada
              disso vai para a IA nem para o Telegram.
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
              Se você cadastrar uma conta a pagar no app: o nome como você escrever, o valor, o
              vencimento, a categoria e a conta de onde sai, e o que você marcar em cada vencimento
              (paguei ou neste mês não tem). Se ela for ligada a uma cobrança do extrato, guardamos
              o mesmo código descrito acima, sem o nome de quem recebe. Fica até você excluir a
              conta a pagar. Nada disso vai para a IA nem para o Telegram.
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
            a sua própria conta, e o seu consentimento (art. 7º, I) para a IA, para a transcrição de
            áudio e para o conector do Claude ou do Muse, que você liga e desliga.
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
              controle do Fin4n.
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
              IA. Na lupa (o botão de busca no topo), a busca roda no próprio aparelho; a pergunta
              só vai para a IA quando você toca em Perguntar à IA, e conta como uma das 40 chamadas
              do dia. Junto com ela vão só os nomes e as descrições das telas do app que podem
              responder, nada dos seus lançamentos. A IA só escolhe uma dessas telas; o texto que
              aparece é sempre do app.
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
            <li>
              Anthropic, se você ligar o conector do Claude, e Meta, se você ligar o do Muse: veja a
              seção Conector do Claude e do Muse, logo abaixo.
            </li>
          </ul>
        </section>

        <section className="flex flex-col gap-2">
          <h2>Conector do Claude e do Muse (opcional)</h2>
          <p>
            O Claude, assistente de IA da Anthropic, pode ler e lançar no Fin4n em seu nome, de dois
            jeitos. Os dois começam desligados e só funcionam se você ligar:
          </p>
          <ul>
            <li>
              No claude.ai (app do celular, site, Desktop ou Claude Code): você adiciona o Fin4n
              como conector e aprova a conexão numa tela do app, com o código do 2FA. Os dados vão
              do servidor do Fin4n direto para o da Anthropic, sem passar pelo seu aparelho.
            </li>
            <li>
              No Claude Code do seu PC (MCP local): você entra uma vez com e-mail, senha e o código
              do 2FA. Fica guardada no PC só a sessão de login, fora da pasta do app, por até 30
              dias. A senha e o segredo do 2FA nunca são gravados.
            </li>
          </ul>
          <p>
            O que pode sair para a Anthropic: o que o Claude buscar para responder o que você pedir.
            A chave que ele recebe abre as contas (nome e saldo), as categorias, as regras de
            categoria e o orçamento só para leitura. Abre também os reembolsos (com o nome de quem
            te deve) e os lançamentos inteiros, para ler e gravar: valor, data, descrição, o texto
            original do extrato e um código interno de cada um. A descrição e o extrato podem trazer
            o nome de quem te mandou ou recebeu um Pix. Pelo serviço de login, a chave mostra o
            e-mail da sua conta. Ela não abre a sua senha, o 2FA, a chave Pix, as tags, as metas, a
            geladeira, os avisos, os ajustes nem o histórico de segurança.
          </p>
          <p>
            O que o Claude pode fazer: ler o que está acima e lançar, editar e excluir lançamentos,
            sempre como você e pelas mesmas regras do app. Para excluir, ele precisa pedir antes uma
            prévia do lançamento e usar o código que ela devolve, que vale 5 minutos e uma vez só.
            Se você não marcou &quot;Permitir sempre&quot; no Claude, ele te pede o OK antes de
            gravar. Ele não mexe em contas, categorias, tetos, transferências, parcelas, ajustes nem
            na sua conta.
          </p>
          <p>
            Na Anthropic, o que chega fica na sua conta do Claude e segue a política de privacidade
            e as configurações de lá, fora do controle do Fin4n. Apagar conversas é com você, no
            próprio Claude.
          </p>
          <p>O que guardamos aqui:</p>
          <ul>
            <li>
              qual app você aprovou, quando aprovou, quando cortou e quando o aviso de conexão saiu
              no Telegram;
            </li>
            <li>
              para a exclusão, o código do lançamento e um resumo (hash) do código de confirmação,
              apagados em até 10 minutos;
            </li>
            <li>quantos pedidos o Claude faz por minuto (até 60), para segurar abuso.</li>
          </ul>
          <p>
            A aprovação e o corte ficam no histórico de segurança, e a lista de aprovações sai no
            &quot;Exportar dados&quot;. O serviço de login guarda a sessão do conector, como guarda
            a sua.
          </p>
          <p>
            Por quanto tempo: a conexão do claude.ai vale até você cortar, sem prazo. A cada
            aprovação chega um aviso no Telegram, se ele estiver vinculado, mesmo no horário de
            silêncio, porque é um aviso de segurança. A sessão do PC vence em 30 dias.
          </p>
          <p>
            Como cortar: em Ajustes › Apps conectados, toque em Cortar acesso, e o Claude para na
            hora. Tirar o conector só no Claude não basta: corte também aqui. Sair da conta não
            corta a conexão do claude.ai. No PC, rode <code>pnpm mcp:sair</code> ou use &quot;Sair
            de todos os aparelhos&quot; em Ajustes. Ao excluir a sua conta, as conexões e os códigos
            de exclusão são apagados junto.
          </p>
          <p>
            O Muse, agente de IA da Meta, pode se conectar do mesmo jeito que o Claude no claude.ai:
            você aprova numa tela do app, com o código do 2FA, e a tela mostra que os dados vão para
            a Meta. A chave dele abre o mesmo que a do Claude e pode o mesmo, e tudo o que está
            acima sobre o que guardamos, por quanto tempo e como cortar vale igual. O que ele buscar
            sai do servidor do Fin4n direto para o da Meta e fica na sua conta de lá, pela política
            de privacidade e pelas configurações da Meta, fora do controle do Fin4n.
          </p>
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
          <h2>Aplicativo no celular (Android)</h2>
          <p>
            O aplicativo guarda uma cópia dos seus dados cifrada no aparelho, para abrir sem
            internet. Ela é apagada quando você sai da conta. Os lembretes de vencimento são
            agendados pelo próprio celular e não passam por nós.
          </p>
          <p>
            Compras do banco (opcional, desligado de fábrica): se você ligar, o aplicativo lê, no
            próprio celular, os avisos dos bancos que você escolher. Só ficam os que têm valor em
            reais; mensagem com código, senha ou token é descartada sem guardar. Do aviso ficam o
            valor, a loja, o dia e se foi no crédito, cifrados no aparelho por até 30 dias, para
            você conferir e lançar. O texto do aviso nunca sai do celular e é apagado quando o
            aplicativo abre. O Android dá essa permissão para todos os avisos do celular de uma vez;
            os dos outros aplicativos são ignorados. Você desliga e apaga tudo na mesma tela.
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
              em Ajustes quando quiser. O conector do Claude ou do Muse, se você aprovar, também lê
              e lança sem pedir o código a cada vez, até você cortar em Ajustes › Apps conectados.
            </li>
            <li>
              Isolamento por conta no próprio banco (Row Level Security): uma conta nunca enxerga
              outra.
            </li>
            <li>
              Conexão sempre criptografada (HTTPS) e saída automática após 30 minutos sem uso no
              site. No app do celular, a sessão fica cifrada no aparelho e a tela só abre com a sua
              digital, o seu rosto ou a senha da tela; em celular sem trava, vale a saída após 30
              minutos.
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
            <li>
              Acesso e portabilidade: em Ajustes, “Exportar dados” baixa tudo em JSON. No app de
              celular, dá para levar também só os lançamentos, em planilha (CSV).
            </li>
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
          <Link className="text-link underline underline-offset-4" to={PATHS.home}>
            Voltar para o app
          </Link>
        </p>
      </article>
    </div>
  )
}
