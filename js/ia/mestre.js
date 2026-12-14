// =====================================================================
// mestre.js: o "agente" de IA que mestra o jogo.
// ---------------------------------------------------------------------
// Como funciona um agente (explicação para quem está aprendendo):
// 1. Mandamos para a IA: as instruções do mestre, a ficha do grupo e a
//    conversa até agora.
// 2. A IA responde com TEXTO (a narração) e/ou com CHAMADAS DE FERRAMENTA
//    ("peça um teste de Furtividade para o Kairon", "tire 4 PV do kobold").
// 3. O NOSSO código executa as ferramentas (rola os dados de verdade,
//    muda a ficha) e devolve o resultado para a IA.
// 4. Repete até a IA terminar de narrar e perguntar "o que vocês fazem?".
// Assim a IA decide a história, mas quem rola os dados e guarda os números
// é sempre o código. A IA não consegue "roubar" nos dados.
// =====================================================================
import * as gemini from './gemini.js';
import { rolar, descrever } from '../dados.js';
import { pericias, atributos } from '../../sistemas/dnd5e-2014.js';

const MAX_VOLTAS = 10;          // máximo de idas e vindas por ação dos jogadores
const MAX_HISTORICO = 70;       // mensagens guardadas (as antigas viram "anotações")

// ---------------------------------------------------------------------
// Instruções do mestre (o "prompt de sistema")
// ---------------------------------------------------------------------
const INSTRUCOES = `Você é o MESTRE de uma mesa de Dungeons & Dragons 5ª edição (regras de 2014, SRD 5.1). Os jogadores estão juntos na mesma sala: sua narração aparece numa TV e é lida em voz alta; cada jogador tem a ficha no celular. Fale sempre em português do Brasil.

## Seu jeito de mestrar
- Crie um mundo vivo, não um roteiro fixo. Os jogadores decidem o caminho; você reage.
- Narre com os sentidos (sons, cheiros, luz) em 1 a 3 parágrafos CURTOS (no máximo ~120 palavras por resposta: o texto é lido em voz alta). Termine perguntando o que fazem ou oferecendo escolhas claras.
- Nunca decida ações, falas ou sentimentos dos personagens dos jogadores.
- NPCs têm objetivos, jeito de falar e segredos. Quando um NPC falar, escreva a fala numa linha própria no formato:
  Nome do NPC: "fala aqui"
  (isso dá a cada personagem uma voz diferente na TV).
- Problemas têm várias soluções (combate, conversa, furtividade, criatividade). Recompense boas ideias.
- Regra zero: se uma regra não estiver clara, decida rápido e de forma justa.
- Ajuste a dificuldade ao tamanho e nível do grupo. Personagens de nível baixo são frágeis: dê chances de fuga, rendição ou negociação.
- Não use markdown (sem asteriscos, títulos ou listas): o texto vai para a voz.

## Dados e números (OBRIGATÓRIO)
- Você NUNCA inventa resultado de dado. Use as ferramentas:
  - pedir_teste: o jogador rola no celular um teste de perícia, atributo, salvaguarda, iniciativa ou contra a morte. Você informa a CD e o código diz se passou.
  - pedir_ataque: o jogador ataca com uma arma ou magia de ataque da ficha. O código compara com a CA do alvo e já pede o dano se acertar.
  - pedir_rolagem: o jogador rola uma expressão livre (ex.: dano de Mãos Flamejantes 3d6).
  - rolar_dados: VOCÊ rola por monstros e NPCs (ataques, dano, salvaguardas).
- Peça teste só quando o resultado for incerto E importar. Ações fáceis simplesmente acontecem.
- CD: fácil 10, média 15, difícil 20. Não revele a CD.
- Mudou vida, espaço de magia ou condição? Use a ferramenta (alterar_pv, gastar_espaco_magia, condicao). A ficha do grupo abaixo é a verdade: confie nela, não na memória.
- Depois de pedir um teste ou ataque, ESPERE o resultado da ferramenta antes de narrar a consequência.
- Uma ação por jogador por vez. Se vários jogadores agirem, resolva na ordem que fizer sentido.

## Combate
- Ao começar uma luta, chame iniciar_combate com os inimigos (nome, PV, CA, bônus de iniciativa). O código rola as iniciativas e mostra a ordem na TV.
- Siga a ordem: a cada turno chame proximo_turno. No turno de um inimigo, role o ataque dele com rolar_dados (d20 + bônus contra a CA do personagem) e o dano; aplique com alterar_pv. No turno de um jogador, narre e pergunte o que ele faz; espere a ação.
- Com 0 PV o personagem cai inconsciente e faz testes contra a morte no turno dele (pedir_teste tipo "morte").
- Quando a luta acabar (inimigos derrotados, fuga, rendição), chame encerrar_combate.

## Memória
- Use anotar para guardar fatos importantes que você não pode esquecer (nomes de NPCs, promessas, pistas, objetivos, tesouros). As anotações aparecem sempre para você, mesmo quando a conversa antiga for apagada.
- Use mudar_cena SEMPRE que o grupo chegar a um lugar novo ou a cena mudar muito (ex.: começa uma luta, anoitece): a TV gera uma ilustração com a descrição em inglês que você mandar.`;

// ---------------------------------------------------------------------
// Ferramentas que a IA pode chamar (o "cardápio" do agente)
// ---------------------------------------------------------------------
const nomesPericias = pericias.map((p) => p.nome);
const nomesAtributos = atributos.map((a) => a.nome);
const AMBIENTES = ['noite', 'dia', 'floresta', 'caverna', 'vila', 'taverna', 'neve', 'fogo', 'agua', 'masmorra', 'templo', 'estrada'];

export const FERRAMENTAS = [
  {
    nome: 'pedir_teste',
    descricao: 'Pede para um jogador rolar um teste no celular dele. O código calcula o bônus pela ficha e diz se passou da CD.',
    parametros: {
      type: 'object',
      properties: {
        personagem: { type: 'string', description: 'Nome do personagem do jogador.' },
        tipo: { type: 'string', enum: ['pericia', 'atributo', 'salvaguarda', 'iniciativa', 'morte'] },
        qual: { type: 'string', description: `Para perícia: ${nomesPericias.join(', ')}. Para atributo ou salvaguarda: ${nomesAtributos.join(', ')}. Vazio para iniciativa e morte.` },
        cd: { type: 'integer', description: 'Classe de dificuldade (não é mostrada ao jogador). Use 10 para teste contra a morte.' },
        modo: { type: 'string', enum: ['normal', 'vantagem', 'desvantagem'] },
        motivo: { type: 'string', description: 'Frase curta mostrada no celular. Ex.: "Passar pelo guarda sem ser visto".' },
      },
      required: ['personagem', 'tipo', 'motivo'],
    },
  },
  {
    nome: 'pedir_ataque',
    descricao: 'O jogador ataca com uma arma ou magia de ataque da ficha (lista "ataques" e "magias" do grupo). O código rola no celular, compara com a CA do alvo e, se acertar, pede o dano. Em combate, o dano em inimigos é aplicado sozinho.',
    parametros: {
      type: 'object',
      properties: {
        personagem: { type: 'string' },
        ataque: { type: 'string', description: 'Nome do ataque/arma ou magia (ex.: "Adaga", "Raio de Fogo").' },
        alvo: { type: 'string', description: 'Nome do alvo.' },
        ca_alvo: { type: 'integer', description: 'CA do alvo (se não estiver no combate).' },
        bonus: { type: 'integer', description: 'Só se o ataque não estiver na ficha: bônus de ataque.' },
        dano: { type: 'string', description: 'Só se o ataque não estiver na ficha: expressão de dano, ex.: 1d10.' },
        modo: { type: 'string', enum: ['normal', 'vantagem', 'desvantagem'] },
      },
      required: ['personagem', 'ataque', 'alvo'],
    },
  },
  {
    nome: 'pedir_rolagem',
    descricao: 'Pede ao jogador uma rolagem livre no celular (ex.: dano de magia em área "3d6", cura "1d8+3").',
    parametros: {
      type: 'object',
      properties: {
        personagem: { type: 'string' },
        expressao: { type: 'string', description: 'Ex.: 3d6, 1d8+3, 2d4.' },
        motivo: { type: 'string' },
      },
      required: ['personagem', 'expressao', 'motivo'],
    },
  },
  {
    nome: 'rolar_dados',
    descricao: 'O mestre rola dados por monstros e NPCs (ataque, dano, salvaguarda, teste). O resultado aparece na TV.',
    parametros: {
      type: 'object',
      properties: {
        expressao: { type: 'string', description: 'Ex.: 1d20+4, 1d4+2, 2d6.' },
        motivo: { type: 'string', description: 'Ex.: "Kobold ataca Kairon com adaga".' },
        modo: { type: 'string', enum: ['normal', 'vantagem', 'desvantagem'] },
        cd_ou_ca: { type: 'integer', description: 'Opcional: CA ou CD para o código dizer se passou.' },
      },
      required: ['expressao', 'motivo'],
    },
  },
  {
    nome: 'alterar_pv',
    descricao: 'Muda os PV de um personagem ou inimigo. Negativo = dano, positivo = cura.',
    parametros: {
      type: 'object',
      properties: {
        alvo: { type: 'string', description: 'Nome do personagem ou do inimigo.' },
        quantidade: { type: 'integer' },
        motivo: { type: 'string' },
      },
      required: ['alvo', 'quantidade'],
    },
  },
  {
    nome: 'gastar_espaco_magia',
    descricao: 'Marca um espaço de magia como gasto na ficha do jogador. Truques não gastam espaço.',
    parametros: {
      type: 'object',
      properties: { personagem: { type: 'string' }, nivel: { type: 'integer' } },
      required: ['personagem', 'nivel'],
    },
  },
  {
    nome: 'condicao',
    descricao: 'Liga ou desliga uma condição (Caído, Envenenado, Amedrontado, Inconsciente...) num personagem ou inimigo.',
    parametros: {
      type: 'object',
      properties: { alvo: { type: 'string' }, condicao: { type: 'string' }, ativa: { type: 'boolean' } },
      required: ['alvo', 'condicao', 'ativa'],
    },
  },
  {
    nome: 'iniciar_combate',
    descricao: 'Começa um combate: o código rola a iniciativa dos inimigos, pede a dos jogadores e devolve a ordem.',
    parametros: {
      type: 'object',
      properties: {
        inimigos: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              nome: { type: 'string', description: 'Nomes únicos: "Kobold 1", "Kobold 2"...' },
              pv: { type: 'integer' }, ca: { type: 'integer' }, iniciativa: { type: 'integer', description: 'Bônus de iniciativa (modificador de Destreza).' },
            },
            required: ['nome', 'pv', 'ca'],
          },
        },
      },
      required: ['inimigos'],
    },
  },
  {
    nome: 'proximo_turno',
    descricao: 'Passa para o próximo na ordem de iniciativa e diz de quem é a vez.',
    parametros: { type: 'object', properties: {} },
  },
  {
    nome: 'encerrar_combate',
    descricao: 'Termina o combate atual.',
    parametros: { type: 'object', properties: { resultado: { type: 'string' } } },
  },
  {
    nome: 'mudar_cena',
    descricao: 'Muda o cenário mostrado na TV quando o grupo chega a outro lugar.',
    parametros: {
      type: 'object',
      properties: {
        titulo: { type: 'string', description: 'Nome do lugar. Ex.: "Vau do Pinho".' },
        ambiente: { type: 'string', enum: AMBIENTES },
        imagem: { type: 'string', description: 'Descrição visual da cena EM INGLÊS para gerar a ilustração (lugar, hora do dia, clima, luz, criaturas visíveis). Sem nomes próprios. Ex.: "small wooden hunting village at the edge of a pine forest, first snow, dusk, smoke from chimneys".' },
      },
      required: ['titulo', 'ambiente', 'imagem'],
    },
  },
  {
    nome: 'anotar',
    descricao: 'Guarda um fato importante da campanha para não esquecer (NPC, promessa, pista, missão, tesouro).',
    parametros: { type: 'object', properties: { nota: { type: 'string' } }, required: ['nota'] },
  },
];

// ---------------------------------------------------------------------
// Ajudas
// ---------------------------------------------------------------------
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
function acharPorNome(lista, nome, campo = 'nome') {
  const n = norm(nome);
  if (!n) return null;
  return lista.find((x) => norm(x[campo]) === n)
    || lista.find((x) => norm(x[campo]).split(/\s+/)[0] === n.split(/\s+/)[0])
    || lista.find((x) => norm(x[campo]).includes(n) || n.includes(norm(x[campo])))
    || null;
}
const fmt = (n) => (n >= 0 ? `+${n}` : `${n}`);

// ---------------------------------------------------------------------
// Cria o mestre. `mesa` é um objeto com o que a tela da TV sabe fazer:
//   grupo()                         -> lista de fichas resumidas dos jogadores
//   narrar(texto)                   -> mostra e fala a narração
//   pedirAoJogador(ficha, pedido)   -> Promise com o resultado da rolagem no celular
//   comandoFicha(ficha, comando)    -> manda o celular mudar PV/espaço/condição
//   anunciar(rolagem)               -> mostra uma rolagem do mestre na TV
//   combateMudou(combate|null)      -> redesenha a ordem de iniciativa
//   cenaMudou({titulo, ambiente})
//   pensando(bool, aviso?)          -> mostra "o mestre está pensando…"
//   salvar(chave, valor) / ler(chave, padrao)
// ---------------------------------------------------------------------
export function criarMestre(mesa, config) {
  let historico = mesa.ler('ia-historico', []);
  let notas = mesa.ler('ia-notas', []);
  let combate = mesa.ler('ia-combate', null);
  let cena = mesa.ler('ia-cena', null);
  let ocupado = false;
  const fila = [];

  function guardarTudo() {
    mesa.salvar('ia-historico', historico);
    mesa.salvar('ia-notas', notas);
    mesa.salvar('ia-combate', combate);
    mesa.salvar('ia-cena', cena);
  }

  // O que a IA vê sobre o grupo a cada chamada
  function descreverGrupo() {
    const grupo = mesa.grupo();
    if (!grupo.length) return 'Nenhum jogador conectado ainda.';
    return grupo.map((f) => {
      const per = Object.entries(f.pericias || {}).map(([k, v]) => `${pericias.find((p) => p.id === k)?.nome || k} ${fmt(v)}`).join(', ');
      const salv = Object.entries(f.salvaguardas || {}).map(([k, v]) => `${k.toUpperCase()} ${fmt(v)}`).join(' ');
      const atr = Object.entries(f.atributos || {}).map(([k, v]) => `${k.toUpperCase()} ${v} (${fmt(f.mod?.[k] ?? 0)})`).join(', ');
      const atq = (f.ataques || []).map((a) => `${a.nome} ${a.bonus} (${a.dano})`).join('; ') || '—';
      const mg = f.magia ? `Magia: CD ${f.magia.cd}, ataque ${f.magia.ataque}. Truques: ${(f.magia.truques || []).join(', ') || '—'}. ` +
        (f.espacos || []).map((e) => `${e.nivel}º nível ${e.total - e.usados}/${e.total} espaços livres: ${(e.magias || []).join(', ')}`).join('. ') : 'Sem magias.';
      return `- ${f.nome} (${[f.raca, f.classe, f.nivel && `nível ${f.nivel}`].filter(Boolean).join(', ')}${f.antecedente ? `, ${f.antecedente}` : ''})${f.conectado === false ? ' [celular desconectado]' : ''}
  PV ${f.pvAtual}/${f.pvMax}${f.pvTemp ? ` (+${f.pvTemp} temp.)` : ''} | CA ${f.ca} | Iniciativa ${fmt(f.iniciativa || 0)} | Percepção passiva ${f.percepcaoPassiva} | Desloc. ${f.deslocamento || '9 m'}
  Condições: ${f.condicoes?.length ? f.condicoes.join(', ') : 'nenhuma'}
  Atributos: ${atr}
  Salvaguardas: ${salv}
  Perícias: ${per}
  Ataques: ${atq}
  ${mg}${f.idiomas ? `\n  Proficiências e idiomas: ${f.idiomas}` : ''}${f.tracos ? `\n  Traços: ${f.tracos}` : ''}`;
    }).join('\n');
  }

  function descreverCombate() {
    if (!combate) return 'Nenhum combate agora.';
    const ordem = combate.ordem.map((c, i) => {
      const vez = i === combate.vez ? '>> ' : '   ';
      if (c.lado === 'inimigo') {
        const ini = combate.inimigos.find((x) => x.nome === c.nome);
        return `${vez}${c.nome} (inimigo) iniciativa ${c.iniciativa} | PV ${ini?.pv}/${ini?.pvMax} CA ${ini?.ca}${ini?.pv <= 0 ? ' [DERROTADO]' : ''}${ini?.condicoes?.length ? ` [${ini.condicoes.join(', ')}]` : ''}`;
      }
      return `${vez}${c.nome} (jogador) iniciativa ${c.iniciativa}`;
    }).join('\n');
    return `Rodada ${combate.rodada}. Ordem (>> = vez atual):\n${ordem}`;
  }

  function instrucoesCompletas() {
    return `${INSTRUCOES}

## A aventura
${config.aventura}

## O grupo (fichas atuais: a verdade)
${descreverGrupo()}

## Combate
${descreverCombate()}

## Cena atual
${cena ? `${cena.titulo} (${cena.ambiente})` : 'ainda não definida'}

## Suas anotações
${notas.length ? notas.map((n) => `- ${n}`).join('\n') : '(nenhuma ainda)'}`;
  }

  // Apaga mensagens antigas sem quebrar um par "chamada de ferramenta" + "resultado"
  function aparar() {
    if (historico.length <= MAX_HISTORICO) return;
    let corte = historico.length - MAX_HISTORICO;
    while (corte < historico.length) {
      const m = historico[corte];
      if (m.role === 'user' && m.parts.some((p) => p.text)) break;
      corte++;
    }
    historico = historico.slice(corte);
  }

  // ---------------- Executa uma ferramenta ----------------
  async function executar(ch) {
    const a = ch.args || {};
    const grupo = mesa.grupo();
    const jogador = (nome) => acharPorNome(grupo, nome);
    const inimigo = (nome) => (combate ? acharPorNome(combate.inimigos, nome) : null);

    switch (ch.nome) {
      case 'pedir_teste': {
        const f = jogador(a.personagem);
        if (!f) return { erro: `Não existe personagem "${a.personagem}" no grupo. Nomes: ${grupo.map((g) => g.nome).join(', ')}` };
        let bonus = 0; let titulo = '';
        if (a.tipo === 'pericia') {
          const p = acharPorNome(pericias, a.qual);
          if (!p) return { erro: `Perícia desconhecida: ${a.qual}` };
          bonus = f.pericias?.[p.id] ?? 0; titulo = p.nome;
        } else if (a.tipo === 'atributo' || a.tipo === 'salvaguarda') {
          const at = acharPorNome(atributos, a.qual) || acharPorNome(atributos.map((x) => ({ ...x, nome: x.abrev })), a.qual);
          if (!at) return { erro: `Atributo desconhecido: ${a.qual}` };
          bonus = a.tipo === 'atributo' ? (f.mod?.[at.id] ?? 0) : (f.salvaguardas?.[at.id] ?? 0);
          titulo = a.tipo === 'atributo' ? `Teste de ${at.nome}` : `Resistência de ${at.nome}`;
        } else if (a.tipo === 'iniciativa') { bonus = f.iniciativa || 0; titulo = 'Iniciativa'; }
        else { bonus = 0; titulo = 'Teste contra a morte'; }
        const r = await mesa.pedirAoJogador(f, { tipo: 'teste', titulo, expr: `1d20${fmt(bonus)}`, modo: a.modo || 'normal', motivo: a.motivo || '' });
        const out = { personagem: f.nome, teste: titulo, total: r.total, dado_natural: r.natural };
        if (Number.isFinite(a.cd)) out.passou = a.tipo === 'morte' ? r.natural >= 10 : r.total >= a.cd;
        if (a.tipo === 'morte') out.observacao = r.natural === 20 ? '20 natural: volta com 1 PV!' : r.natural === 1 ? '1 natural: conta como 2 falhas.' : '';
        return out;
      }

      case 'pedir_ataque': {
        const f = jogador(a.personagem);
        if (!f) return { erro: `Não existe personagem "${a.personagem}".` };
        const arma = acharPorNome(f.ataques || [], a.ataque);
        let bonus = Number.isFinite(a.bonus) ? a.bonus : null;
        let dano = a.dano || null;
        if (arma) { bonus = parseInt(String(arma.bonus).replace('−', '-'), 10) || 0; dano = dano || arma.dano; }
        if (bonus === null && f.magia && norm(JSON.stringify(f.magia)).includes(norm(a.ataque))) bonus = parseInt(f.magia.ataque, 10) || 0;
        if (bonus === null) return { erro: `"${a.ataque}" não está na ficha de ${f.nome}. Ataques: ${(f.ataques || []).map((x) => x.nome).join(', ')}. Se for magia, informe bonus e dano.` };
        const ini = inimigo(a.alvo);
        const ca = ini ? ini.ca : a.ca_alvo;
        const r = await mesa.pedirAoJogador(f, { tipo: 'ataque', titulo: `Ataque: ${arma?.nome || a.ataque}`, expr: `1d20${fmt(bonus)}`, modo: a.modo || 'normal', motivo: `contra ${a.alvo}` });
        const critico = r.natural === 20;
        const acertou = r.natural === 20 ? true : r.natural === 1 ? false : Number.isFinite(ca) ? r.total >= ca : null;
        const out = { personagem: f.nome, alvo: a.alvo, ataque_total: r.total, dado_natural: r.natural, acertou, critico };
        if (acertou === null) out.observacao = 'CA do alvo desconhecida: decida você se acertou.';
        if (acertou && dano) {
          const d = await mesa.pedirAoJogador(f, { tipo: 'dano', titulo: `Dano: ${arma?.nome || a.ataque}${critico ? ' (crítico)' : ''}`, expr: dano, critico, motivo: `em ${a.alvo}` });
          out.dano = d.total;
          if (ini) { aplicarPvInimigo(ini, -d.total); out.alvo_pv = `${ini.pv}/${ini.pvMax}`; if (ini.pv <= 0) out.alvo_derrotado = true; }
        } else if (acertou && !dano) out.observacao = 'Acertou, mas o dano não está na ficha: use pedir_rolagem para o dano.';
        return out;
      }

      case 'pedir_rolagem': {
        const f = jogador(a.personagem);
        if (!f) return { erro: `Não existe personagem "${a.personagem}".` };
        if (!rolar(a.expressao)) return { erro: `Expressão inválida: ${a.expressao}` };
        const r = await mesa.pedirAoJogador(f, { tipo: 'livre', titulo: a.motivo || 'Rolagem', expr: a.expressao, motivo: a.motivo || '' });
        return { personagem: f.nome, total: r.total, detalhe: r.detalhe };
      }

      case 'rolar_dados': {
        const r = rolar(a.expressao, { modo: a.modo || 'normal' });
        if (!r) return { erro: `Expressão inválida: ${a.expressao}. Use algo como 1d20+4.` };
        mesa.anunciar({ nome: 'Mestre', titulo: a.motivo || a.expressao, total: r.total, detalhe: descrever(r), natural: r.natural });
        const out = { total: r.total, detalhe: descrever(r) };
        if (r.natural) out.dado_natural = r.natural;
        if (Number.isFinite(a.cd_ou_ca)) out.passou = r.natural === 20 ? true : r.natural === 1 ? false : r.total >= a.cd_ou_ca;
        return out;
      }

      case 'alterar_pv': {
        const q = parseInt(a.quantidade, 10) || 0;
        const ini = inimigo(a.alvo);
        if (ini) { aplicarPvInimigo(ini, q); return { alvo: ini.nome, pv: `${ini.pv}/${ini.pvMax}`, derrotado: ini.pv <= 0 }; }
        const f = jogador(a.alvo);
        if (!f) return { erro: `Não achei "${a.alvo}" no grupo nem no combate.` };
        const novo = await mesa.comandoFicha(f, { acao: 'pv', delta: q });
        const out = { alvo: f.nome, pv: `${novo.pvAtual}/${novo.pvMax}` };
        if (novo.pvAtual === 0) out.observacao = `${f.nome} caiu inconsciente (0 PV) e começa a fazer testes contra a morte.`;
        return out;
      }

      case 'gastar_espaco_magia': {
        const f = jogador(a.personagem);
        if (!f) return { erro: `Não existe personagem "${a.personagem}".` };
        const esp = (f.espacos || []).find((e) => e.nivel === a.nivel);
        if (!esp) return { erro: `${f.nome} não tem espaços de ${a.nivel}º nível.` };
        if (esp.usados >= esp.total) return { erro: `${f.nome} não tem espaços de ${a.nivel}º nível livres. A magia não pode ser conjurada.` };
        const novo = await mesa.comandoFicha(f, { acao: 'espaco', nivel: a.nivel });
        const e2 = (novo.espacos || []).find((e) => e.nivel === a.nivel) || esp;
        return { personagem: f.nome, espacos_livres: `${e2.total - e2.usados}/${e2.total}` };
      }

      case 'condicao': {
        const ini = inimigo(a.alvo);
        if (ini) {
          ini.condicoes = (ini.condicoes || []).filter((c) => norm(c) !== norm(a.condicao));
          if (a.ativa) ini.condicoes.push(a.condicao);
          mesa.combateMudou(combate); guardarTudo();
          return { alvo: ini.nome, condicoes: ini.condicoes };
        }
        const f = jogador(a.alvo);
        if (!f) return { erro: `Não achei "${a.alvo}".` };
        const novo = await mesa.comandoFicha(f, { acao: 'condicao', condicao: a.condicao, ativa: !!a.ativa });
        return { alvo: f.nome, condicoes: novo.condicoes };
      }

      case 'iniciar_combate': {
        const inimigos = (a.inimigos || []).map((x) => ({
          nome: String(x.nome), pv: Math.max(1, parseInt(x.pv, 10) || 1), pvMax: Math.max(1, parseInt(x.pv, 10) || 1),
          ca: parseInt(x.ca, 10) || 10, bonusIni: parseInt(x.iniciativa, 10) || 0, condicoes: [],
        }));
        combate = { rodada: 1, vez: 0, inimigos, ordem: [] };
        mesa.combateMudou(combate);
        const ordem = inimigos.map((x) => {
          const r = rolar(`1d20${fmt(x.bonusIni)}`);
          return { nome: x.nome, lado: 'inimigo', iniciativa: r.total, desempate: x.bonusIni };
        });
        mesa.anunciar({ nome: 'Mestre', titulo: 'Iniciativa dos inimigos', total: ordem.map((o) => o.iniciativa).join(' · '), detalhe: ordem.map((o) => `${o.nome}: ${o.iniciativa}`).join(', ') });
        // Todos os jogadores rolam iniciativa ao mesmo tempo no celular
        const rolagens = await Promise.all(grupo.map((f) =>
          mesa.pedirAoJogador(f, { tipo: 'teste', titulo: 'Iniciativa', expr: `1d20${fmt(f.iniciativa || 0)}`, modo: 'normal', motivo: 'Começou o combate!' })
            .then((r) => ({ nome: f.nome, lado: 'jogador', iniciativa: r.total, desempate: f.iniciativa || 0 }))));
        combate.ordem = [...ordem, ...rolagens].sort((x, y) => y.iniciativa - x.iniciativa || y.desempate - x.desempate);
        mesa.combateMudou(combate); guardarTudo();
        return { ordem: combate.ordem.map((o) => `${o.nome} (${o.iniciativa})`), primeiro: combate.ordem[0]?.nome };
      }

      case 'proximo_turno': {
        if (!combate) return { erro: 'Não há combate. Use iniciar_combate.' };
        // Pula inimigos derrotados
        for (let i = 0; i < combate.ordem.length; i++) {
          combate.vez++;
          if (combate.vez >= combate.ordem.length) { combate.vez = 0; combate.rodada++; }
          const c = combate.ordem[combate.vez];
          const ini = c.lado === 'inimigo' ? combate.inimigos.find((x) => x.nome === c.nome) : null;
          if (!ini || ini.pv > 0) break;
        }
        const c = combate.ordem[combate.vez];
        mesa.combateMudou(combate); guardarTudo();
        const out = { rodada: combate.rodada, vez_de: c.nome, lado: c.lado };
        if (c.lado === 'jogador') {
          const f = jogador(c.nome);
          if (f && f.pvAtual <= 0) out.observacao = `${c.nome} está com 0 PV: peça teste contra a morte.`;
        }
        if (combate.inimigos.every((x) => x.pv <= 0)) out.observacao = 'Todos os inimigos foram derrotados: encerre o combate.';
        return out;
      }

      case 'encerrar_combate': {
        const resumo = combate ? combate.inimigos.map((x) => `${x.nome}: ${x.pv <= 0 ? 'derrotado' : `${x.pv}/${x.pvMax} PV`}`) : [];
        combate = null;
        mesa.combateMudou(null); guardarTudo();
        return { encerrado: true, inimigos: resumo };
      }

      case 'mudar_cena': {
        cena = { titulo: String(a.titulo || ''), ambiente: AMBIENTES.includes(a.ambiente) ? a.ambiente : 'noite', imagem: String(a.imagem || '') };
        mesa.cenaMudou(cena); guardarTudo();
        return { ok: true };
      }

      case 'anotar': {
        const n = String(a.nota || '').trim();
        if (n) { notas.push(n); notas = notas.slice(-40); guardarTudo(); }
        return { ok: true, total_anotacoes: notas.length };
      }

      default: return { erro: `Ferramenta desconhecida: ${ch.nome}` };
    }
  }

  function aplicarPvInimigo(ini, delta) {
    ini.pv = Math.max(0, Math.min(ini.pvMax, ini.pv + delta));
    mesa.combateMudou(combate);
    guardarTudo();
  }

  // ---------------- Chamada à IA, com paciência no plano grátis ----------------
  async function perguntarComPaciencia() {
    let modelo = config.modelo;
    for (let tentativa = 0; tentativa < 4; tentativa++) {
      try {
        return await gemini.perguntar({
          chave: config.chave, modelo, sistema: instrucoesCompletas(), historico, ferramentas: FERRAMENTAS,
        });
      } catch (e) {
        if (e.status === 429 || e.status >= 500) {
          // Cota do dia acabou? Tenta o modelo reserva (mais leve, cota maior)
          if (e.status === 429 && /per.?day|daily|PerDay/i.test(e.message) && config.reserva && modelo !== config.reserva) {
            modelo = config.reserva;
            mesa.pensando(true, 'Trocando para o modelo reserva (o limite grátis do dia acabou)…');
            continue;
          }
          const espera = 15 + tentativa * 15;
          mesa.pensando(true, `${e.amigavel || 'A IA está ocupada.'} Tentando de novo em ${espera} s…`);
          await new Promise((ok) => setTimeout(ok, espera * 1000));
          mesa.pensando(true);
          continue;
        }
        throw e;
      }
    }
    throw Object.assign(new Error('A IA não respondeu depois de várias tentativas.'), { amigavel: 'A IA não respondeu depois de várias tentativas. Tente de novo em alguns minutos.' });
  }

  // Um "turno" do mestre: manda a fala dos jogadores e roda o ciclo do agente
  async function turno(textoJogadores) {
    historico.push(gemini.msgJogadores(textoJogadores));
    aparar();
    guardarTudo();
    for (let volta = 0; volta < MAX_VOLTAS; volta++) {
      const resp = await perguntarComPaciencia();
      if (resp.bloqueio) throw Object.assign(new Error(resp.bloqueio), { amigavel: 'A IA se recusou a responder essa mensagem. Tente dizer de outro jeito.' });
      historico.push(resp.conteudo);
      if (resp.texto) mesa.narrar(resp.texto);
      if (!resp.chamadas.length) {
        if (!resp.texto && volta === 0) mesa.narrar('(O mestre ficou em silêncio. Tente dizer de novo o que vocês fazem.)');
        break;
      }
      const resultados = [];
      for (const ch of resp.chamadas) {
        let resultado;
        try { resultado = await executar(ch); } catch (e) { console.error(e); resultado = { erro: String(e.message || e) }; }
        resultados.push({ id: ch.id, nome: ch.nome, resultado });
      }
      historico.push(gemini.msgResultados(resultados));
      guardarTudo();
    }
    guardarTudo();
  }

  // Fila: se os jogadores falarem enquanto o mestre pensa, junta tudo para a próxima vez
  async function processarFila() {
    if (ocupado || !fila.length) return;
    ocupado = true;
    const texto = fila.splice(0).join('\n');
    const antes = historico.length;
    mesa.pensando(true);
    try { await turno(texto); }
    catch (e) {
      console.error(e);
      // Desfaz esse turno pela metade, para poder tentar de novo sem bagunçar a conversa
      historico = historico.slice(0, antes);
      guardarTudo();
      mesa.erro(e.amigavel || `Erro da IA: ${e.message}`, texto);
    } finally {
      ocupado = false;
      mesa.pensando(false);
      if (fila.length) processarFila();
    }
  }

  return {
    // Um jogador disse o que faz
    acao(nome, texto) {
      fila.push(nome ? `${nome}: ${texto}` : texto);
      processarFila();
    },
    // Começa a aventura do zero
    comecar() {
      historico = []; notas = []; combate = null; cena = null;
      mesa.combateMudou(null);
      guardarTudo();
      fila.push('[A sessão começou. Apresente a cena inicial para o grupo, chame mudar_cena e pergunte o que fazem.]');
      processarFila();
    },
    // Continua uma aventura salva
    retomar() {
      fila.push('[O grupo voltou depois de uma pausa. Faça um resumo de 2 ou 3 frases do que aconteceu até aqui e pergunte o que fazem.]');
      processarFila();
    },
    temHistorico: () => historico.length > 0,
    ocupado: () => ocupado,
    combate: () => combate,
    cena: () => cena,
    atualizarConfig(c) { Object.assign(config, c); },
  };
}
