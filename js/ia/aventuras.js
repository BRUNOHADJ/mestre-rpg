// =====================================================================
// aventuras.js: aventuras prontas que o mestre IA pode conduzir.
// Para criar outra, copie um bloco e mude o texto.
// =====================================================================

export const AVENTURAS = [
  {
    id: 'nova',
    nome: 'Aventura nova (a IA cria)',
    descricao: 'O mestre inventa uma aventura curta e original para o grupo.',
    texto: `Crie uma aventura ORIGINAL e curta de fantasia medieval (1 a 2 horas de jogo), adequada ao nível e ao tamanho do grupo.
Antes de narrar, planeje em segredo: um gancho claro, um vilão ou problema com motivo compreensível, 3 cenas (uma social, uma de exploração e uma com chance de combate que também possa ser resolvida conversando) e um final com consequências.
Guarde esse plano com a ferramenta anotar logo no início (os jogadores não veem as anotações). Use as histórias e traços dos personagens para criar ganchos pessoais.`,
  },
  {
    id: 'escamas',
    nome: 'Escamas na Neve',
    descricao: 'Kobolds famintos e uma escama dourada (a aventura do teste no chat).',
    texto: `Aventura: "Escamas na Neve" (segredo do mestre, não revele de uma vez).
Gancho: início do inverno. O grupo chega à vila de caçadores de Vau do Pinho, à beira da floresta. Há duas semanas somem galinhas, cabras e carne defumada. Os moradores culpam "demônios" e desconfiam de forasteiros. A líder da vila, Marta Pedregosa (anã, ríspida, justa), oferece 25 PO a quem resolver.
NPCs: Marta Pedregosa (quer paz e comida no inverno); Tobias, menino de 10 anos que viu "lagartixas de pé, com lanças" (ninguém acredita); Edrim, caçador que quer matar o culpado e ficar com a recompensa (rival ou aliado).
Cena 1, a vila: investigação e preconceito. Pistas: pegadas pequenas de três dedos, um pedaço de escama dourada perto do galinheiro, o relato de Tobias.
Cena 2, a floresta: rastrear até as colinas (Sobrevivência CD 12). Armadilha de laço kobold (Percepção CD 12 para notar; se falhar, salvaguarda de Destreza CD 12 ou fica pendurado e perde 1d4 PV). Um kobold batedor pode fugir para avisar os outros.
Cena 3, a toca: caverna rasa com 6 kobolds famintos liderados por Raspa-Ouro. Eles acharam uma escama dourada antiga e acreditam que um Grande Dragão Dourado vai voltar para cuidar deles. Roubam porque o inverno chegou cedo e não sabem caçar no frio. Quem mostrar herança dracônica ou falar Dracônico impressiona os kobolds (vantagem em Carisma com eles). Soluções: lutar, intimidar, negociar (devolver o que sobrou, ensinar a caçar), levar Raspa-Ouro até Marta. Edrim pode chegar no meio e complicar. Em combate, só 2 ou 3 kobolds lutam por vez; os outros fogem.
Kobold: CA 12, PV 5, iniciativa +2, adaga +4 (1d4+2 perfurante), funda +4 (1d4+2). Táticas de Bando: vantagem no ataque se um aliado estiver ao lado do alvo. Sensibilidade à luz do sol: desvantagem em ataques sob o sol.
Raspa-Ouro: como kobold, PV 12, lança +4 (1d6+2). Covarde: com 4 PV ou menos implora perdão.
Final: voltar à vila e mostrar as consequências das escolhas. Recompensas: 25 PO, a escama dourada e, se fizerem amizade, os kobolds como aliados.`,
  },
  {
    id: 'propria',
    nome: 'Descrever a minha',
    descricao: 'Escreva a ideia da aventura e o mestre conduz.',
    texto: '',
  },
];
