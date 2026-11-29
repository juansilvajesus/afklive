# AFK Live

Aplicativo desktop para conversar por voz e compartilhar tela com **quantas pessoas quiser** em uma sala privada, usando WebRTC P2P em malha. Interface escura, original e minimalista — não há chat, canais, servidores nem lista de amigos.

## Como funciona

1. Ao abrir, digite seu **nome** no topo do lobby — é obrigatório para gerar o código e entrar em qualquer sala.
2. O app gera automaticamente um código criptograficamente seguro (ex.: `A7K2-9QXM`) e exibe na tela.
3. Quem quer entrar também informa o nome, digita esse código e clica em **Conectar**. Não há limite de participantes.
4. A chamada de voz em grupo começa automaticamente. Qualquer pessoa pode transmitir a tela e várias telas aparecem ao mesmo tempo, em quadrados.
5. O código expira após 2 horas sem atividade (o keepalive do app renova a sala) e a sala é destruída quando fica vazia.

O servidor de sinalização **não recebe mídia**: ele só apresenta os participantes e repassa ofertas/respostas/candidatos ICE. Áudio e vídeo trafegam diretamente entre os computadores (P2P), com criptografia DTLS-SRTP. Cada par de participantes mantém sua própria conexão (malha P2P), por isso o consumo de upload e CPU cresce com o número de pessoas — o ideal é usar até umas 6 pessoas por sala. Quando a conexão direta não é possível, um servidor TURN pode ser configurado como fallback.

## Instalação

Requer **Node.js 18+**.

```bash
npm install
```

## Executando em desenvolvimento

São necessários três processos (o script `dev` inicia todos):

```bash
npm run dev
```

- Sinalização: `ws://localhost:3001` (`GET /health` retorna status)
- Interface: `http://127.0.0.1:5173`
- Janela Electron

Para testar entre **dois computadores diferentes**:

1. Escolha uma máquina para hospedar a sinalização e descubra o IP dela na rede (ex.: `192.168.1.10`).
2. Nessa máquina, rode `npm run signal` (ou deixe o `npm run dev` rodando).
3. Libere a porta `3001` no firewall.
4. Nos dois apps, abra **Configurações avançadas → Servidor de sinalização**, informe `ws://192.168.1.10:3001` e clique em **Aplicar**.
5. Copie o código gerado no primeiro app e conecte no segundo.

> Para usar pela internet, hospede o servidor de sinalização em um domínio com HTTPS/WSS e configure um TURN. O telecrop externo exige `turn:` (TLS) quando a página é servida por HTTPS.

## Testes

```bash
npm run test:e2e
```

O teste automatizado abre dois navegadores independentes com microfone falso, conecta os dois pelo código da sala e valida a negociação WebRTC (`Conectado` nos dois lados) e a propagação de mute/desmute. Requer Chrome ou Edge instalado; use `AFK_BROWSER_PATH` para apontar para outro executável.

Antes de usar em produção, faça também o teste manual entre **dois computadores diferentes** seguindo o passo a passo da seção anterior (sinalização acessível pelas duas máquinas, firewall liberado e TURN configurado se houver conexão direta bloqueada).

## Build e pacote

```bash
npm run build      # compila React/TypeScript em dist/
npm start          # abre o Electron usando dist/
npm run dist:win   # gera instalador NSIS em release/ com o ícone aplicado
npm run release    # gera o instalador e publica em updates/
```

No pacote instalado, o front-end é servido por um servidor HTTP local interno do Electron (evita problemas de módulos ES via `file://`).

## Configuração

### Sinalização

- Padrão: `ws://localhost:3001`
- Variável de ambiente: `AFK_SIGNALING_URL=ws://192.168.1.10:3001`
- Argumento: `electron . --signaling-url=ws://192.168.1.10:3001`
- Pela interface: **Configurações avançadas** (fica salvo no `localStorage` da máquina)

### TURN (opcional, recomendado para internet)

Crie um `.env` na raiz antes do build:

```env
VITE_TURN_URL=turn:turn.seuservidor.com:3478
VITE_TURN_USERNAME=usuario
VITE_TURN_CREDENTIAL=senha
```

Ou, para o Electron empacotado:

```bash
AFK_TURN_URL=turns:turn.seuservidor.com:5349 AFK_TURN_USERNAME=usuario AFK_TURN_CREDENTIAL=senha AFK_Live.exe
```

Sem TURN, a conexão depende de STUN e de ambos os lados conseguirem estabelecer um caminho direto (funciona bem na maioria das redes domésticas e LANs).

## Qualidade de vídeo

O seletor oferece **720p · 30 FPS**, **1080p · 30 FPS** e **4K · 60 FPS**. A escolha pode ser alterada antes ou durante a transmissão e define FPS e bitrate do codificador (`maxBitrate`, `maxFramerate`). A **resolução nativa da tela de quem transmite é preservada** — o vídeo não é reduzido para caber no preset — e o receptor ajusta o quadrado à proporção real da transmissão, exibindo-a com `object-fit: cover`: a imagem preenche o enquadramento sem bordas pretas, sem cortes e sem distorção. Com várias telas simultâneas, cada transmissão é exibida inteira com `contain` dentro do seu quadrado.

Por padrão o modo **Sem perda** fica ativo: a resolução capturada não é reduzida, o orçamento de bits é ampliado e o codificador prioriza detalhes de tela (`contentHint: detail`, `degradationPreference: maintain-resolution`). Clique no botão ao lado do seletor para alternar para **Adaptativo** — nesse modo, se o RTT/perda de pacotes subir, o app reduz resolução e bitrate para manter a fluidez. A preferência fica salva neste computador.

A resolução real também depende da fonte capturada, da banda disponível e do hardware de codificação disponível.

## Permissões e captura de tela

- **Microfone**: solicitado no momento em que a chamada é estabelecida.
- **Tela/janela**: ao clicar em **Transmitir**, o app abre um seletor com miniaturas reais de telas e janelas do sistema operacional (via `desktopCapturer` do Electron). Selecione a fonte desejada para iniciar.
- **Áudio do sistema**: no seletor, a opção **Transmitir áudio do sistema (som do jogo)** vem marcada por padrão. No Windows ela usa o *loopback* do dispositivo de saída (`audio: 'loopback'`), então o som do jogo/música vai junto com a tela. Desmarque se quiser enviar apenas a imagem. O microfone continua funcionando normalmente e viaja em uma faixa separada.
- A captura para imediatamente ao clicar em **Fechar tela** ou ao usar o controle nativo de "parar compartilhamento" do sistema.
- Se o seletor não abrir ou o **X** não responder, reinstale com o instalador mais recente: versões antigas podiam travar a resposta do `getDisplayMedia` no Electron 33.

## Controles da chamada

A interface da chamada tem apenas dois controles principais, mais os volumes:

| Botão | Comportamento |
| --- | --- |
| **Mute / Desmute** | Liga/desliga a transmissão do seu microfone em tempo real |
| **Transmitir / Fechar tela** | Inicia/interrompe o compartilhamento de tela |
| **Voz do amigo** | Controla o volume do microfone de todos os outros participantes |
| **Som da transmissão** | Controla o volume do áudio do sistema (som do jogo) recebido junto com as telas |

Os dois volumes são independentes e ficam salvos no computador. O indicador de quem está falando reage apenas à voz, não ao som do jogo. Cada tela recebida aparece em um quadrado com o nome de quem a compartilha.

O botão discreto **Encerrar**, no topo, sai da chamada e gera uma nova sala.

Pressione **F11** (ou use o botão de tela cheia na barra superior) para alternar o app entre a janela normal e a tela cheia; **Esc** também sai da tela cheia. A transmissão usa a resolução nativa da fonte escolhida — selecione **tela inteira** no seletor para enviar 100% do monitor — e o receptor ajusta o enquadramento à proporção recebida, exibindo a imagem completa sem cortes.

## Atualizações automáticas

O app verifica atualizações ao abrir e a cada 30 minutos. O servidor de sinalização serve o instalador e o `latest.yml` em **`/updates/`**, e o app descobre esse endereço a partir da URL de sinalização configurada (`wss://host` → `https://host/updates`). Se o túnel Cloudflare mudar, atualize a URL de sinalização no app — o canal de updates acompanha, sem precisar rebuildar.

Para publicar uma versão nova:

1. Aumente o `"version"` em `package.json` (ex.: `1.0.1` → `1.0.2`).
2. Rode `npm run release`.
3. Pronto: quem já usa o app recebe o download automático e instala ao fechar, ou clica em **Reiniciar e instalar** no aviso que aparece.

É necessário instalar manualmente a **primeira** versão com este recurso (a `1.0.1`); depois disso, as próximas chegam sozinhas. Como o app não é assinado digitalmente, o Windows pode mostrar o aviso do SmartScreen na instalação.

## Logotipo e instalador

O logotipo (onda verde-menta sobre fundo grafite) fica em `build/icon.svg`. Para regenerar os ícones: `npm run icon`. Para gerar o instalador com o ícone já aplicado ao executável e ao instalador: `npm run dist:win` — o resultado fica em `release/AFK Live Setup 1.0.0.exe`. O `npm run dist` padrão continua disponível, mas não troca o ícone do `.exe` neste ambiente sem privilégio de administrador.

## Estrutura

```
afklive/
├── electron/
│   ├── main.cjs          # janela, permissões, seletor de tela, servidor local
│   ├── preload.cjs       # API segura exposta ao React
│   ├── updater.cjs       # verificação/download/instalação de updates
│   └── update-url.cjs    # deriva a URL do feed a partir da sinalização
├── signaling/
│   └── server.cjs        # salas, códigos, expiração, retransmissão ICE
├── build/
│   ├── icon.svg          # logotipo vetorial da marca
│   ├── icon.png          # ícone 512px para o instalador
│   └── icon.ico          # ícone do executável/barra de tarefas no Windows
├── scripts/
│   ├── make-icon.cjs     # regenera o PNG/ICO a partir do SVG (npm run icon)
│   ├── set-icon.cjs      # aplica o ICO ao .exe empacotado (npm run icon:apply)
│   └── publish-update.cjs # copia o build de release/ para updates/
├── src/
│   ├── hooks/useCall.ts  # sinalização + WebRTC + mídia + adaptação
│   ├── components/       # interface
│   └── App.tsx
├── updates/              # instalador + latest.yml servidos em /updates/
└── vite.config.mjs
```

## Segurança

- Códigos gerados com `crypto.randomBytes` e amostragem por rejeição.
- Tokens de retomada por participante para reconexão sem sequestro de sessão.
- Nome obrigatório no lobby, validação de código e expiração automática; sem limite de participantes.
- Mídia criptografada por WebRTC; o servidor de sinalização não vê áudio nem vídeo.
- Recursos de microfone e captura são liberados ao sair da chamada.
