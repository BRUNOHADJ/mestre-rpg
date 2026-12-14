# Mestre RPG

Um mestre de RPG com IA para jogar com os amigos na mesma mesa: o PC (ou a TV) narra a história e cada jogador usa a ficha do personagem no celular.

**Etapa atual (2c):**
- **Celular (`index.html`):** ficha digital importada do PDF oficial de D&D 5e, dados de verdade, tutorial. O jogador diz o que faz e rola o que o mestre pede.
- **PC/TV (`mesa.html`):** tela do mestre com QR code de convite, cena animada, cartões do grupo, rolagens ao vivo e combate.
- **Mestre IA:** o Gemini (plano grátis do Google) narra, pede testes, aplica dano e conduz o combate. Quem rola os dados e guarda os números é sempre o código.

## Como os arquivos se organizam

```
./
├── index.html              Ficha no celular
├── mesa.html               Tela do mestre (PC/TV)
├── css/estilo.css          Visual do celular
├── css/mesa.css            Visual da TV
├── js/
│   ├── main.js             Celular: desenha a ficha, trata cliques, conversa com a mesa
│   ├── mesa.js             TV: grupo, rolagens, narração com voz, combate
│   ├── conexao.js          Liga celular e TV: direto (PeerJS) ou pelo "correio" MQTT público
│   ├── ia/gemini.js        Conversa com a IA (trocável por outro provedor)
│   ├── ia/mestre.js        O agente mestre: instruções + ferramentas + ciclo
│   ├── ia/aventuras.js     Aventuras prontas
│   ├── ia/imagens.js       Ilustração de cada cena (grátis ou Gemini pago)
│   ├── ia/voz.js           Voz do narrador (Gemini ou navegador), em fila, com legenda
│   ├── importar-pdf.js     Lê os campos do PDF (não sabe nada de D&D)
│   ├── dados.js            Rolador de dados (sorteio de verdade, com crypto)
│   ├── armazenamento.js    Salva as fichas no navegador
│   └── tutorial.js         Tour guiado (botão Ajuda)
├── sistemas/
│   └── dnd5e-2014.js       O "encaixe" de regras do D&D 2014
├── vendor/                 Bibliotecas prontas: pdf-lib, PeerJS, MQTT.js, qrcode (licenças MIT)
├── manifest.webmanifest    Permite "instalar" o site na tela do celular
└── icone.svg               Ícone do app
```

## A ideia principal: separar as coisas

- **`sistemas/`** guarda as regras. Para adicionar outro sistema (Tormenta, D&D 2024), cria-se outro arquivo com as mesmas funções (`atributos`, `pericias`, `calcular`, `importarDoPdf`).
- **`importar-pdf.js`** só transforma o PDF numa lista de campos com posição na página.
- **`calcular()`** refaz modificadores, perícias e salvaguardas a partir dos atributos. Assim o app não depende de números digitados errado no PDF.

## Como o mestre IA funciona (um "agente")

1. A TV manda para a IA: as instruções de mestre, as fichas do grupo, o combate, as anotações e a conversa.
2. A IA responde com narração e/ou **chamadas de ferramenta**: `pedir_teste`, `pedir_ataque`, `rolar_dados`, `alterar_pv`, `iniciar_combate`, `anotar`...
3. O código executa: o celular do jogador mostra o botão **Rolar**, a ficha muda sozinha, a ordem de iniciativa aparece na TV.
4. O resultado volta para a IA, que continua narrando. A IA nunca inventa um número de dado.

## Pegadinha da ficha traduzida

Na ficha em português, as perícias foram reordenadas em ordem alfabética, mas os campos por trás continuam com nomes em inglês na ordem original. Por isso o importador usa a **posição** de cada linha na página (de cima pra baixo), e não o nome do campo.

## Como rodar no seu computador

Os arquivos usam "módulos" de JavaScript, que não funcionam abrindo o `index.html` direto com dois cliques. É preciso um servidor local simples, por exemplo:

```
python -m http.server 8000
```

Depois, abra `http://localhost:8000` no navegador. (Na etapa de publicar no GitHub isso fica automático.)

## O que vem depois

- 2d: mapa; voz melhor (paga, com limite de gasto)
- Ficha escaneada/foto (via IA), exportar de volta para PDF, modo offline
