# Mestre RPG

Um mestre de RPG com IA para jogar com os amigos na mesma mesa: o PC (ou a TV) narra a história e cada jogador usa a ficha do personagem no celular.

**Etapa atual (2a):** ficha no celular. O site lê a ficha oficial de D&D 5e em PDF e vira uma ficha digital, com dados de verdade, tutorial guiado e tudo salvo no navegador.

## Como os arquivos se organizam

```
app/
├── index.html              A página (estrutura da tela)
├── css/estilo.css          O visual (cores, tamanhos, layout)
├── js/
│   ├── main.js             Liga tudo: desenha a ficha, trata cliques
│   ├── importar-pdf.js     Lê os campos do PDF (não sabe nada de D&D)
│   ├── dados.js            Rolador de dados (sorteio de verdade, com crypto)
│   ├── armazenamento.js    Salva as fichas no navegador
│   └── tutorial.js         Tour guiado (botão Ajuda)
├── sistemas/
│   └── dnd5e-2014.js       O "encaixe" de regras do D&D 2014
├── vendor/pdf-lib.min.js   Biblioteca pronta para ler PDF (licença MIT)
├── manifest.webmanifest    Permite "instalar" o site na tela do celular
└── icone.svg               Ícone do app
```

## A ideia principal: separar as coisas

- **`sistemas/`** guarda as regras. Para adicionar outro sistema (Tormenta, D&D 2024), cria-se outro arquivo com as mesmas funções (`atributos`, `pericias`, `calcular`, `importarDoPdf`).
- **`importar-pdf.js`** só transforma o PDF numa lista de campos com posição na página.
- **`calcular()`** refaz modificadores, perícias e salvaguardas a partir dos atributos. Assim o app não depende de números digitados errado no PDF.

## Pegadinha da ficha traduzida

Na ficha em português, as perícias foram reordenadas em ordem alfabética, mas os campos por trás continuam com nomes em inglês na ordem original. Por isso o importador usa a **posição** de cada linha na página (de cima pra baixo), e não o nome do campo.

## Como rodar no seu computador

Os arquivos usam "módulos" de JavaScript, que não funcionam abrindo o `index.html` direto com dois cliques. É preciso um servidor local simples, por exemplo:

```
python -m http.server 8000
```

Depois, abra `http://localhost:8000` no navegador. (Na etapa de publicar no GitHub isso fica automático.)

## O que vem depois

- 2b: tela do mestre no PC/TV, conectada aos celulares
- 2c: mestre de IA com ferramentas (pede rolagens, muda PV, gasta magia)
- Ficha escaneada/foto (via IA), exportar de volta para PDF, modo offline
