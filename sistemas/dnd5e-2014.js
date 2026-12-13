// =====================================================================
// "Encaixe" de regras: D&D 5ª edição, regras de 2014 (SRD 5.1)
// ---------------------------------------------------------------------
// Tudo o que é específico do D&D fica AQUI. O resto do app só pergunta
// para este arquivo: "quais atributos existem?", "como calculo isso?".
// Para adicionar outro sistema no futuro (Tormenta, D&D 2024...), basta
// criar outro arquivo com as mesmas funções.
// =====================================================================

export const id = 'dnd5e-2014';
export const nome = 'D&D 5e (regras de 2014)';

// Os seis atributos do D&D
export const atributos = [
  { id: 'for', nome: 'Força', abrev: 'FOR' },
  { id: 'des', nome: 'Destreza', abrev: 'DES' },
  { id: 'con', nome: 'Constituição', abrev: 'CON' },
  { id: 'int', nome: 'Inteligência', abrev: 'INT' },
  { id: 'sab', nome: 'Sabedoria', abrev: 'SAB' },
  { id: 'car', nome: 'Carisma', abrev: 'CAR' },
];

// As 18 perícias, em ordem alfabética (igual à ficha em português)
export const pericias = [
  { id: 'acrobacia', nome: 'Acrobacia', atr: 'des' },
  { id: 'arcanismo', nome: 'Arcanismo', atr: 'int' },
  { id: 'atletismo', nome: 'Atletismo', atr: 'for' },
  { id: 'atuacao', nome: 'Atuação', atr: 'car' },
  { id: 'enganacao', nome: 'Enganação', atr: 'car' },
  { id: 'furtividade', nome: 'Furtividade', atr: 'des' },
  { id: 'historia', nome: 'História', atr: 'int' },
  { id: 'intimidacao', nome: 'Intimidação', atr: 'car' },
  { id: 'intuicao', nome: 'Intuição', atr: 'sab' },
  { id: 'investigacao', nome: 'Investigação', atr: 'int' },
  { id: 'animais', nome: 'Lidar com Animais', atr: 'sab' },
  { id: 'medicina', nome: 'Medicina', atr: 'sab' },
  { id: 'natureza', nome: 'Natureza', atr: 'int' },
  { id: 'percepcao', nome: 'Percepção', atr: 'sab' },
  { id: 'persuasao', nome: 'Persuasão', atr: 'car' },
  { id: 'prestidigitacao', nome: 'Prestidigitação', atr: 'des' },
  { id: 'religiao', nome: 'Religião', atr: 'int' },
  { id: 'sobrevivencia', nome: 'Sobrevivência', atr: 'sab' },
];

// ---------- Cálculos das regras ----------

// Modificador de atributo: (valor - 10) / 2, arredondado pra baixo
export function modificador(valor) {
  return Math.floor((Number(valor || 10) - 10) / 2);
}

// Bônus de proficiência: +2 no nível 1, sobe a cada 4 níveis
export function bonusProficiencia(nivel) {
  return 2 + Math.floor((Math.max(1, Number(nivel || 1)) - 1) / 4);
}

// Recebe a ficha e devolve tudo que é calculado a partir dela.
// Assim o app NUNCA confia em números digitados errado no PDF.
export function calcular(ficha) {
  const prof = bonusProficiencia(ficha.nivel);
  const mod = {};
  for (const a of atributos) mod[a.id] = modificador(ficha.atributos[a.id]);

  const salvaguardas = {};
  for (const a of atributos) {
    const temProf = ficha.profSalvaguardas.includes(a.id);
    salvaguardas[a.id] = mod[a.id] + (temProf ? prof : 0);
  }

  const periciasCalc = {};
  for (const p of pericias) {
    const nivelProf = ficha.especialista?.includes(p.id) ? 2 : ficha.profPericias.includes(p.id) ? 1 : 0;
    periciasCalc[p.id] = mod[p.atr] + prof * nivelProf;
  }

  return {
    prof,
    mod,
    salvaguardas,
    pericias: periciasCalc,
    iniciativa: mod.des,
    percepcaoPassiva: 10 + periciasCalc.percepcao,
  };
}

// ---------------------------------------------------------------------
// Importação da ficha oficial em PDF (e da tradução em português).
// Recebe a lista de campos lidos do PDF: { nome, tipo, valor, marcado, pagina, x, y }
// ---------------------------------------------------------------------

// Ajuda: pega o texto de um campo pelo nome (ignorando espaços sobrando)
function texto(campos, nome) {
  const c = campos.find((c) => c.nome.trim() === nome);
  return c && c.tipo === 'texto' ? String(c.valor || '').trim() : '';
}
function numero(campos, nome, padrao = 0) {
  const n = parseInt(texto(campos, nome).replace(/[^\d-]/g, ''), 10);
  return Number.isFinite(n) ? n : padrao;
}

// Nomes dos campos de perícia na ficha oficial (em inglês, ordem original).
const CAMPOS_PERICIA = ['Acrobatics', 'Animal', 'Arcana', 'Athletics', 'Deception', 'History', 'Insight',
  'Intimidation', 'Investigation', 'Medicine', 'Nature', 'Perception', 'Performance', 'Persuasion',
  'Religion', 'SleightofHand', 'Stealth', 'Survival'];

export function reconheceFicha(campos) {
  // É a ficha oficial se tiver estes campos
  return ['CharacterName', 'STR', 'ClassLevel'].every((n) => campos.some((c) => c.nome.trim() === n));
}

export function importarDoPdf(campos) {
  // Classe e nível vêm juntos: "Feiticeiro 1" -> classe "Feiticeiro", nível 1
  const classeNivel = texto(campos, 'ClassLevel');
  const nivelMatch = classeNivel.match(/(\d+)\s*$/);
  const nivel = nivelMatch ? parseInt(nivelMatch[1], 10) : 1;
  const classe = classeNivel.replace(/\s*\d+\s*$/, '').trim();

  const atrs = {
    for: numero(campos, 'STR', 10), des: numero(campos, 'DEX', 10), con: numero(campos, 'CON', 10),
    int: numero(campos, 'INT', 10), sab: numero(campos, 'WIS', 10), car: numero(campos, 'CHA', 10),
  };

  // --- Proficiências ---
  // Pegadinha da ficha traduzida: as perícias foram reordenadas em ordem
  // alfabética em português, mas os campos continuam com nomes em inglês.
  // Solução: usar a POSIÇÃO na página (de cima pra baixo), e não o nome.
  const pg1 = (c) => c.pagina === 0;
  const linhasPericia = campos
    .filter((c) => pg1(c) && CAMPOS_PERICIA.includes(c.nome.trim()))
    .sort((a, b) => b.y - a.y); // de cima pra baixo
  const caixas = campos.filter((c) => pg1(c) && c.tipo === 'caixa');

  // Para cada linha de perícia, acha a caixinha marcada na mesma altura, à esquerda
  const profPericias = [];
  linhasPericia.forEach((linha, i) => {
    const caixa = caixas.find((cx) => Math.abs(cx.y - linha.y) < 6 && cx.x < linha.x && linha.x - cx.x < 40);
    if (caixa?.marcado && pericias[i]) profPericias.push(pericias[i].id);
  });

  // Salvaguardas: a ordem é sempre FOR, DES, CON, INT, SAB, CAR
  const CAMPOS_SALV = ['ST Strength', 'ST Dexterity', 'ST Constitution', 'ST Intelligence', 'ST Wisdom', 'ST Charisma'];
  const profSalvaguardas = [];
  CAMPOS_SALV.forEach((nome, i) => {
    const linha = campos.find((c) => pg1(c) && c.nome.trim() === nome);
    if (!linha) return;
    const caixa = caixas.find((cx) => Math.abs(cx.y - linha.y) < 6 && cx.x < linha.x && linha.x - cx.x < 40);
    if (caixa?.marcado) profSalvaguardas.push(atributos[i].id);
  });

  // --- Ataques (3 linhas na ficha) ---
  const ataques = [];
  const linhasAtaque = [
    ['Wpn Name', 'Wpn1 AtkBonus', 'Wpn1 Damage'],
    ['Wpn Name 2', 'Wpn2 AtkBonus', 'Wpn2 Damage'],
    ['Wpn Name 3', 'Wpn3 AtkBonus', 'Wpn3 Damage'],
  ];
  for (const [n, b, d] of linhasAtaque) {
    const nomeAtk = texto(campos, n);
    if (nomeAtk) ataques.push({ nome: nomeAtk, bonus: texto(campos, b), dano: texto(campos, d) });
  }

  // --- Magias (página 3) ---
  const magia = importarMagias(campos);

  return {
    sistema: id,
    nome: texto(campos, 'CharacterName') || 'Sem nome',
    jogador: texto(campos, 'PlayerName'),
    classe,
    nivel,
    raca: texto(campos, 'Race'),
    antecedente: texto(campos, 'Background'),
    tendencia: texto(campos, 'Alignment'),
    xp: texto(campos, 'XP'),
    atributos: atrs,
    profSalvaguardas,
    profPericias,
    especialista: [],
    ca: numero(campos, 'AC', 10),
    deslocamento: texto(campos, 'Speed') || '9 m',
    pvMax: numero(campos, 'HPMax', 1),
    pvAtual: numero(campos, 'HPCurrent', numero(campos, 'HPMax', 1)),
    pvTemp: numero(campos, 'HPTemp', 0),
    dadoVida: (texto(campos, 'HDTotal').match(/d\d+/) || ['d8'])[0],
    dadosVidaRestantes: nivel,
    testesMorte: { sucessos: 0, falhas: 0 },
    ataques,
    notasAtaques: texto(campos, 'AttacksSpellcasting'),
    magia,
    moedas: {
      pc: numero(campos, 'CP'), pp: numero(campos, 'SP'), pe: numero(campos, 'EP'),
      po: numero(campos, 'GP'), pl: numero(campos, 'PP'),
    },
    equipamento: texto(campos, 'Equipment'),
    proficienciasIdiomas: texto(campos, 'ProficienciesLang'),
    caracteristicas: [texto(campos, 'Features and Traits'), texto(campos, 'Feat+Traits')].filter(Boolean).join('\n\n'),
    tracos: {
      personalidade: texto(campos, 'PersonalityTraits'),
      ideais: texto(campos, 'Ideals'),
      ligacoes: texto(campos, 'Bonds'),
      defeitos: texto(campos, 'Flaws'),
    },
    aparencia: {
      idade: texto(campos, 'Age'), altura: texto(campos, 'Height'), peso: texto(campos, 'Weight'),
      olhos: texto(campos, 'Eyes'), pele: texto(campos, 'Skin'), cabelos: texto(campos, 'Hair'),
    },
    historia: texto(campos, 'Backstory'),
    aliados: texto(campos, 'Allies'),
    tesouro: texto(campos, 'Treasure'),
    condicoes: [],
  };
}

// As magias ficam espalhadas pela página 3, em 3 colunas.
// Cada nível começa com um campo "SlotsTotal". Usamos a posição de cada
// campo para descobrir de qual nível ele é.
function importarMagias(campos) {
  const pg = campos.filter((c) => c.pagina === 2);
  const tituloClasse = texto(campos, 'Spellcasting Class 2');
  const nomes = pg.filter((c) => /^Spells \d+$/.test(c.nome.trim()) && String(c.valor || '').trim());
  const cabecalhos = pg.filter((c) => /^SlotsTotal \d+$/.test(c.nome.trim()));
  if (!nomes.length && !tituloClasse) return null;

  const coluna = (x) => (x < 210 ? 0 : x < 400 ? 1 : 2);
  // Ordena os cabeçalhos: coluna da esquerda pra direita, e de cima pra baixo => níveis 1 a 9
  cabecalhos.sort((a, b) => coluna(a.x) - coluna(b.x) || b.y - a.y);
  const niveis = cabecalhos.map((c, i) => ({
    nivel: i + 1, col: coluna(c.x), y: c.y,
    total: parseInt(c.valor, 10) || 0,
    usados: parseInt(texto(campos, c.nome.trim().replace('SlotsTotal', 'SlotsRemaining')), 10) || 0,
    magias: [],
  }));
  const truques = [];

  for (const m of nomes) {
    const col = coluna(m.x);
    // O cabeçalho mais próximo ACIMA da magia, na mesma coluna
    const acima = niveis.filter((n) => n.col === col && n.y > m.y).sort((a, b) => a.y - b.y)[0];
    const nomeMagia = String(m.valor).trim();
    if (acima) acima.magias.push({ nome: nomeMagia, y: m.y });
    else truques.push({ nome: nomeMagia, y: m.y });
  }
  const porAltura = (a, b) => b.y - a.y;
  const atrTexto = texto(campos, 'SpellcastingAbility 2').toLowerCase();
  const atr = atributos.find((a) => atrTexto.startsWith(a.nome.toLowerCase().slice(0, 3)))?.id || 'car';

  return {
    classe: tituloClasse,
    atributo: atr,
    cd: texto(campos, 'SpellSaveDC  2') || texto(campos, 'SpellSaveDC 2'),
    ataque: texto(campos, 'SpellAtkBonus 2'),
    truques: truques.sort(porAltura).map((t) => t.nome),
    niveis: niveis
      .filter((n) => n.total > 0 || n.magias.length)
      .map((n) => ({ nivel: n.nivel, total: n.total, usados: Math.min(n.usados, n.total), magias: n.magias.sort(porAltura).map((m) => m.nome) })),
  };
}

// Ficha em branco, para quem quiser criar sem PDF
export function fichaVazia() {
  return {
    sistema: id, nome: 'Novo personagem', jogador: '', classe: '', nivel: 1, raca: '', antecedente: '',
    tendencia: '', xp: '0', atributos: { for: 10, des: 10, con: 10, int: 10, sab: 10, car: 10 },
    profSalvaguardas: [], profPericias: [], especialista: [], ca: 10, deslocamento: '9 m',
    pvMax: 8, pvAtual: 8, pvTemp: 0, dadoVida: 'd8', dadosVidaRestantes: 1,
    testesMorte: { sucessos: 0, falhas: 0 }, ataques: [], notasAtaques: '', magia: null,
    moedas: { pc: 0, pp: 0, pe: 0, po: 0, pl: 0 }, equipamento: '', proficienciasIdiomas: '',
    caracteristicas: '', tracos: { personalidade: '', ideais: '', ligacoes: '', defeitos: '' },
    aparencia: {}, historia: '', aliados: '', tesouro: '', condicoes: [],
  };
}
