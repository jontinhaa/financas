# 0040 — Sessão, bloqueio e dados no aparelho

Status: proposto (2026-12-24)

## Contexto
No site, a sessão vive no navegador e a pessoa sai depois de 30 minutos sem uso (ADR 0011). No celular, pedir senha e código a cada meia hora faria a pessoa largar o app ou desligar a proteção. E o cofre do Android não garante valores do tamanho da sessão do Supabase.

## Decisão
- **Sessão cifrada**: chave AES-256 no `expo-secure-store` (só com o aparelho desbloqueado, sem sair dele) e a sessão, em AES-256-GCM, no SQLite. O nome do registro entra na autenticação, então um texto não abre no lugar de outro. Não abriu, é apagado e a pessoa entra de novo. Tudo fora do backup do Android.
- **Aparelho com digital, rosto ou senha da tela**: o app bloqueia ao abrir e ao voltar depois de 2 minutos fora. A tela fica coberta e fora do leitor de tela até a pessoa provar quem é. A sessão continua. Se não der para conferir a trava do aparelho, bloqueia.
- **Aparelho sem trava nenhuma**: vale a regra do site, sai depois de 30 minutos sem uso, contados pela hora gravada (vale mesmo se o Android fechar o app).
- **Quem acabou de entrar** com senha e código não precisa da digital em seguida.
- **Sair** apaga a chave; o que sobrar no SQLite não abre.
- O segundo fator segue exigido pelo servidor em toda leitura (RLS `aal2`). O bloqueio é da tela, não troca nada disso.
- Cadastro, ligar o 2FA, trocar a senha e usar código de recuperação continuam no site nesta etapa; o app diz qual passo falta e abre o endereço.
- Nada de `console` no app, e a tela de erro não mostra o texto do erro.

## Consequências
- Quem conhece a senha da tela do celular abre o Fin4n. É o mesmo risco dos apps de banco que aceitam a senha do aparelho.
- A prévia do app na lista de recentes ainda mostra a tela. Esconder pede mais um módulo; fica para a etapa das funções, com aprovação.
