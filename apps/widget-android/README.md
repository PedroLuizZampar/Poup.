# Widget do Poup. para Android

App nativo pequeno (APK de ~100 KB, sem dependências) que põe um resumo do Poup.
na tela inicial. Existe porque uma PWA não consegue criar widget no Android. Lê
`/resumo`, `/orcamentos` e `/transacoes` da API de widgets ([docs/WIDGETS.md](../../docs/WIDGETS.md)).

## O que mostra

| Tamanho | Conteúdo |
| --- | --- |
| Estreito (2 colunas) | Saldo e saldo do mês. |
| Largo | Também entradas e saídas do mês e, se a altura deixar, a próxima fatura (em alerta a partir de 3 dias). |
| Alto | Também quanto do que entrou já saiu, faturas abertas (com dois cartões ou mais), orçamentos com barra e as últimas transações. A altura decide quantas linhas (`Textos.linhas`). |

O olho oculta os valores e a seta atualiza. Tocar no resto abre o Poup. Atualiza
sozinho a cada 30 minutos, o mínimo do Android. Sem internet, mantém o último
número e mostra de quando ele é. Segue o tema claro ou escuro do aparelho.

## Instalar

1. Abra o `poup-widget.apk` no celular e permita a instalação (Android 8+).
2. No Poup., em **Perfil → Conectar ao Claude**, gere um token "Widget do celular".
3. Abra o **Poup. Widget**, confira o endereço, cole o token no segundo campo e toque em **Conectar**.
4. Segure a tela inicial → **Widgets** → **Poup. Widget** e arraste.

## Segurança

- Token e última resposta ficam cifrados com chave do Android Keystore, fora do backup.
- Só `https`, sem seguir redirecionamento: o token não vai para outro endereço.
- O domínio não está no código, porque o repositório é público. O build o preenche com
  `POUP_WIDGET_ENDERECO=https://... ./build.sh`.

## Compilar

```bash
./build.sh
```

Roda os testes e gera `build/poup-widget.apk`. As ferramentas vêm do apt do
Ubuntu 24.04 (a lista está no topo do script), sem Gradle nem SDK do Google. Por
isso o código é Java 8 sem lambda e compila contra o SDK 23.

**Chave de assinatura.** O Android só atualiza o app se o APK novo tiver a mesma
chave. O script cria `chave.p12` se ela faltar; ela fica fora do git. Com outra
chave, é preciso desinstalar e conectar de novo. Para reusar uma guardada:
`POUP_WIDGET_CHAVE=/caminho/chave.p12 ./build.sh`. A cada versão, suba
`versionCode` no `AndroidManifest.xml`.
