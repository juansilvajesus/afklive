# DESENVOLVA UM APLICATIVO DE COMUNICAÇÃO P2P

Crie um software desktop de comunicação em tempo real para duas pessoas, inspirado na praticidade de chamadas de voz e compartilhamento de tela do Discord, mas com design original, minimalista e independente.

## 1. Objetivo do aplicativo

O aplicativo deve permitir que duas pessoas se conectem em uma chamada privada através de um código de conexão aleatório.

Ao abrir o aplicativo, o usuário terá a opção de:

- Criar uma sala e gerar um código aleatório.
- Digitar o código de outra pessoa e entrar na sala dela.
- Conversar por voz.
- Mutar e desmutar o próprio microfone.
- Transmitir a própria tela.
- Encerrar a transmissão de tela.

O aplicativo deve ser simples, leve, rápido e intuitivo.

## 2. Interface

Crie uma interface moderna, minimalista e escura.

Não copie a interface, os ícones, o layout ou a identidade visual do Discord.

Use um design original com:

- Fundo escuro, preferencialmente grafite.
- Botões com cantos arredondados.
- Ícones simples e intuitivos.
- Animações suaves ao clicar nos botões.
- Interface responsiva.
- Poucos elementos visuais.
- Indicadores visuais de conexão.

A tela principal deve conter somente as funcionalidades essenciais.

## 3. Funcionalidades principais

A interface da chamada deve possuir APENAS dois controles principais:

**[ Mute / Desmute ] | [ Transmitir / Fechar tela ]**

### Botão 1 — Mute / Desmute

Permitir que o usuário desligue ou ligue seu microfone durante a chamada.

Requisitos:

- Quando o microfone estiver ativo, o botão deve indicar "Mute".
- Quando o microfone estiver desligado, deve indicar "Desmute".
- Ao mutar, o áudio do usuário deixa de ser enviado ao outro participante.
- Ao desmutar, o áudio volta a ser transmitido.
- Exibir uma indicação visual quando o microfone estiver mutado.
- O estado do microfone deve ser atualizado instantaneamente.

### Botão 2 — Transmitir / Fechar tela

Permitir que o usuário compartilhe a tela do computador com o outro participante.

Ao clicar em "Transmitir", abrir a janela nativa de seleção de compartilhamento, permitindo selecionar:

- Tela inteira.
- Janela de um aplicativo.
- Janela disponível para compartilhamento, conforme suporte do sistema operacional.

Após iniciar a transmissão, o botão deverá mudar para "Fechar tela".

Ao clicar em "Fechar tela", interromper imediatamente o compartilhamento.

## 4. Qualidade de transmissão

Disponibilizar três opções de qualidade para compartilhamento de tela:

- 720p — 30 FPS
- 1080p — 30 FPS
- 4K — 60 FPS

A qualidade poderá ser selecionada antes ou durante a transmissão, se tecnicamente possível.

O aplicativo deve utilizar a melhor qualidade possível dentro da capacidade da conexão e do hardware, respeitando a opção escolhida pelo usuário.

Se a conexão não suportar a qualidade selecionada, tentar adaptar a transmissão ou exibir um aviso ao usuário.

## 5. Sistema de conexão entre amigos

O sistema de conexão deve ser extremamente simples.

### Criar uma chamada

Quando o usuário abrir o aplicativo:

1. Gerar automaticamente um código aleatório de conexão.
2. Exibir o código em destaque na interface.
3. Disponibilizar um botão para copiar o código.
4. Aguardar que outra pessoa digite esse código para entrar.
5. Quando o segundo usuário entrar, iniciar a chamada de voz automaticamente.

O código deve ser único, imprevisível e temporário, evitando colisões e acessos não autorizados.

### Entrar em uma chamada

A interface deve possuir um campo de texto com o placeholder:

"Digite o código da chamada..."

E um botão:

"Conectar"

Quando o usuário digitar o código de seu amigo e clicar em "Conectar":

1. Validar o código.
2. Localizar a sala correspondente.
3. Conectar os dois usuários.
4. Estabelecer comunicação de áudio.
5. Permitir o compartilhamento de tela entre os participantes.

O aplicativo deve suportar somente duas pessoas por sala.

Se a sala estiver cheia, exibir uma mensagem informando que a chamada já possui dois participantes.

## 6. Interface da chamada

Após os dois usuários se conectarem, mostrar uma interface limpa contendo:

- Status da conexão.
- Nome ou identificador dos participantes.
- Indicador de quem está falando.
- Indicador de microfone mutado.
- Visualização da tela compartilhada, quando houver.
- Botão "Mute / Desmute".
- Botão "Transmitir / Fechar tela".

Não adicionar chat de texto, canais, servidores, lista de amigos, emojis, bots ou outras funcionalidades desnecessárias.

O foco é exclusivamente voz e compartilhamento de tela.

## 7. Tecnologia e comunicação

Utilize tecnologias apropriadas para comunicação em tempo real.

Preferencialmente:

- WebRTC para comunicação de áudio e vídeo/screen share.
- Comunicação P2P quando possível.
- Servidor de sinalização para encontrar e conectar os participantes.
- STUN para descoberta de conectividade.
- TURN como fallback quando conexões diretas não forem possíveis.
- Criptografia de mídia e conexão.
- Captura de microfone e tela utilizando APIs nativas apropriadas.

O compartilhamento de tela deve utilizar a captura nativa do sistema operacional ou APIs suportadas pela tecnologia escolhida.

## 8. Segurança e estabilidade

- Os códigos de chamada devem ser gerados com aleatoriedade criptograficamente segura.
- Os códigos devem expirar após determinado período sem uso.
- Encerrar salas vazias automaticamente.
- Não permitir mais de duas pessoas na mesma sala.
- Evitar que usuários não autorizados entrem em chamadas.
- Exibir erros claros caso o microfone ou captura de tela não estejam disponíveis.
- Tratar desconexões inesperadas.
- Permitir reconexão quando possível.
- Liberar recursos de áudio e captura ao sair da chamada.
- Não manter o microfone ativo quando o usuário estiver fora de uma chamada.

## 9. Estilo visual

O design deve transmitir:

- Simplicidade.
- Privacidade.
- Velocidade.
- Modernidade.
- Facilidade de uso.

Crie uma identidade visual original. A interface deve ser organizada, sem excesso de menus ou elementos.

O aplicativo deve abrir rapidamente e consumir poucos recursos.

## 10. Resultado esperado

Entregue um software desktop funcional, não apenas um protótipo visual.

Implementar de verdade:

- Geração de códigos de chamada.
- Criação e entrada em salas.
- Conexão entre dois computadores diferentes pela internet.
- Comunicação de voz bidirecional.
- Mute e desmute.
- Compartilhamento de tela.
- Seleção de qualidade 720p/30 FPS, 1080p/30 FPS e 4K/60 FPS.
- Encerramento de chamada.
- Tratamento de erros.
- Interface moderna e minimalista.

Priorize a funcionalidade, estabilidade, baixa latência e facilidade de uso.

Antes de finalizar, teste o fluxo completo de conexão entre dois usuários em computadores diferentes.