# ADR 0041: Atualização dentro do app

- **Status:** aceita
- **Data:** 2026-12-25
- **Fatia:** 22 (app Android, etapa G)
- **Completa:** ADR 0011, 0012 e 0038

## Contexto

O app é instalado por APK, sem loja. O dono pediu que, quando mudar, o próprio app avise, mostre
o que mudou e atualize.

## Decisão

1. **Um caminho só: o APK inteiro.** O plano previa também a atualização só do código
   (`expo-updates`), que exige um servidor de pacotes assinado e uma chave a mais para guardar.
   Com cerca de 40 MB por versão, um caminho que serve para tudo vale mais que dois.
2. **A lista de versões** fica em `private.app_releases`, lida por `newer_app_releases` só por
   quem entrou com o 2FA. Quem pulou versões vê tudo o que mudou.
3. **O arquivo** fica num espaço privado do Supabase, com link que vale uma hora. Ficam os
   arquivos das 3 últimas versões.
4. **Quem publica é o fluxo do GitHub**, pela função `app-release`, com um token que só serve
   para isso (`FIN4N_PUBLISH_TOKEN` lá, `APP_RELEASE_TOKEN` aqui). A chave de serviço não sai
   do Supabase. Sem o token, o APK sai só como arquivo.
5. **O app confere o SHA-256** antes de abrir o instalador e apaga o que veio cortado. O Android
   ainda pede a confirmação da pessoa e recusa assinatura diferente.
6. **Avisa sem atrapalhar**: a tela abre sozinha uma vez por versão, e um cartão fica no Início.
   Só a versão marcada como `obrigatoria` cobre o app, e o que espera internet continua subindo.
7. **O texto do que mudou tem um dono só**, `apps/mobile/apk-teste.json`: vai na publicação e
   aparece uma vez depois de atualizar.

## Consequências

- O primeiro APK com esta função ainda é instalado à mão.
- Sem a migration `20261225170000` e a função publicada, o app segue como se não houvesse versão.
- Limite de 50 MB por arquivo no plano grátis. O APK de teste 4 tinha 34 MB.
