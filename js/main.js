// =====================================================================
// main.js: liga tudo na tela.
// - Importa o PDF e transforma em ficha
// - Desenha a ficha (abas: Ficha, Combate, Magias, Itens, História)
// - Rola dados quando você toca em algo
// =====================================================================
import * as sistema from '../sistemas/dnd5e-2014.js';
import { lerCamposDoPdf } from './importar-pdf.js';
import { rolar, descrever, sinal } from './dados.js';
import { carregar, salvar, novoId } from './armazenamento.js';
import { iniciarTutorial, jaViu } from './tutorial.js';
import { entrarNaMesa, codigoValido } from './conexao.js';

// ---------- Estado do app ----------
let estado = carregar();          // { ativa, lista: [fichas] }
let abaAtual = 'principal';
let modoD20 = 'normal';           // modo do próximo d20: normal | vantagem | desvantagem
let historico = [];               // últimas rolagens
let avisoImport = false;          // mostra o aviso "confira os dados" logo após importar

const $ = (sel) => document.querySelector(sel);
// Protege textos vindos do PDF antes de colocar no HTML
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const fichaAtiva = () => estado.lista.find((f) => f.id === estado.ativa) || null;
function guardar() { salvar(estado); enviarFichaLogo(); }

// =====================================================================
// Importação
// =====================================================================
$('#arquivoPdf').addEventListener('change', async (ev) => {
  const arq = ev.target.files[0];
  ev.target.value = '';
  if (!arq) return;
  const msg = $('#msgImport');
  msg.textContent = 'Lendo a ficha...';
  try {
    const bytes = new Uint8Array(await arq.arrayBuffer());
    const campos = await lerCamposDoPdf(bytes, window.PDFLib);
    if (!campos.length) {
      msg.textContent = 'Esse PDF não tem campos preenchíveis. Por enquanto o app lê só a ficha oficial preenchível (fichas escaneadas virão depois).';
      return;
    }
    if (!sistema.reconheceFicha(campos)) {
      msg.textContent = 'Não reconheci esse modelo de ficha. Por enquanto o app lê a ficha oficial de D&D 5e (em inglês ou traduzida).';
      return;
    }
    const ficha = sistema.importarDoPdf(campos);
    ficha.id = novoId();
    estado.lista.push(ficha);
    estado.ativa = ficha.id;
    guardar();
    msg.textContent = '';
    avisoImport = true;
    abaAtual = 'principal';
    desenhar();
    if (codigoPendente) { conectarMesa(codigoPendente); codigoPendente = null; }
    else if (conexaoMesa) enviarFichaLogo();
    if (!jaViu()) setTimeout(tutorial, 400);
  } catch (e) {
    console.error(e);
    msg.textContent = 'Não consegui ler esse arquivo. Confira se é um PDF válido.';
  }
});

$('#btnBranco').addEventListener('click', () => {
  const ficha = sistema.fichaVazia();
  ficha.id = novoId();
  estado.lista.push(ficha);
  estado.ativa = ficha.id;
  guardar();
  desenhar();
  abrirEditar();
});

// =====================================================================
// Desenho da tela
// =====================================================================
function desenhar() {
  const f = fichaAtiva();
  $('#vazio').hidden = !!f;
  $('#ficha').hidden = !f;
  $('#abas').hidden = !f;
  $('#btnDados').hidden = !f;
  $('#btnTrocar').hidden = !estado.lista.length;
  $('#btnAjuda').hidden = !f;
  $('#btnMesa').hidden = !f;
  if (!f) return;

  const c = sistema.calcular(f);
  document.querySelectorAll('#abas button').forEach((b) => b.classList.toggle('ativa', b.dataset.aba === abaAtual));

  const telas = { principal: telaPrincipal, combate: telaCombate, magias: telaMagias, itens: telaItens, sobre: telaSobre };
  $('#ficha').innerHTML = cabecalho(f) + telas[abaAtual](f, c);
}

function cabecalho(f) {
  const sub = [f.classe && `${f.classe} ${f.nivel}`, f.raca, f.antecedente].filter(Boolean).map(esc).join(' · ');
  return `
  <div class="cabeca">
    <h2>${esc(f.nome)}</h2>
    <p class="sub">${sub || 'Toque em Editar para preencher'}</p>
    <div class="acoes-cabeca"><button class="botao-fantasma" id="btnEditar" data-acao="editar">Editar ficha</button></div>
    ${avisoImport ? `<p class="aviso">Ficha importada! As perícias e salvaguardas foram recalculadas a partir dos atributos. Confira se está tudo certo em <b>Editar ficha</b>.</p>` : ''}
  </div>`;
}

function barraModo() {
  const op = [['normal', 'Normal'], ['vantagem', 'Vantagem'], ['desvantagem', 'Desvantagem']];
  return `<div class="modo" id="barraModo"><span>Próximo d20:</span>${op.map(([v, t]) =>
    `<button data-modo="${v}" class="${modoD20 === v ? 'on' : ''}">${t}</button>`).join('')}</div>`;
}

function blocoPV(f) {
  const pct = Math.max(0, Math.min(100, (f.pvAtual / Math.max(1, f.pvMax)) * 100));
  return `
  <div class="vital pv" id="blocoPV">
    <button class="redondo" data-acao="pv" data-v="-1" aria-label="Perder 1 PV">−</button>
    <div>
      <span>Pontos de vida</span>
      <div class="numero">${f.pvAtual}<small> / ${f.pvMax}</small></div>
      ${f.pvTemp ? `<span>+${f.pvTemp} temporários</span>` : ''}
      <div class="barra"><i style="width:${pct}%"></i></div>
    </div>
    <button class="redondo" data-acao="pv" data-v="1" aria-label="Ganhar 1 PV">+</button>
    <div class="pv-controle">
      <input id="pvQtd" type="number" inputmode="numeric" min="0" placeholder="0" aria-label="Quantidade">
      <button class="botao-fantasma dano" data-acao="pvDano">Dano</button>
      <button class="botao-fantasma cura" data-acao="pvCura">Cura</button>
      <button class="botao-fantasma" data-acao="pvTemp">Temporário</button>
    </div>
  </div>`;
}

function telaPrincipal(f, c) {
  const atrs = sistema.atributos.map((a) => `
    <button class="atributo" data-rolar="1d20${fmt(c.mod[a.id])}" data-titulo="Teste de ${a.nome}">
      <span class="abrev">${a.abrev}</span>
      <span class="mod">${sinal(c.mod[a.id])}</span>
      <span class="valor">${f.atributos[a.id]}</span>
    </button>`).join('');

  const salv = sistema.atributos.map((a) => {
    const tem = f.profSalvaguardas.includes(a.id);
    return `<button data-rolar="1d20${fmt(c.salvaguardas[a.id])}" data-titulo="Resistência de ${a.nome}">
      <span class="ponto ${tem ? 'sim' : ''}"></span><span>${a.nome}</span><span class="atr"></span><span class="bonus">${sinal(c.salvaguardas[a.id])}</span></button>`;
  }).join('');

  const per = sistema.pericias.map((p) => {
    const nivel = f.especialista?.includes(p.id) ? 'duplo' : f.profPericias.includes(p.id) ? 'sim' : '';
    const abrev = sistema.atributos.find((a) => a.id === p.atr).abrev;
    return `<button data-rolar="1d20${fmt(c.pericias[p.id])}" data-titulo="${p.nome}">
      <span class="ponto ${nivel}"></span><span>${p.nome}</span><span class="atr">${abrev}</span><span class="bonus">${sinal(c.pericias[p.id])}</span></button>`;
  }).join('');

  return `
  <div class="vitais">
    ${blocoPV(f)}
    <div class="vital"><b>${f.ca}</b><span>CA</span></div>
    <button class="vital" data-rolar="1d20${fmt(c.iniciativa)}" data-titulo="Iniciativa"><b>${sinal(c.iniciativa)}</b><span>Iniciativa</span></button>
    <div class="vital"><b>${esc(f.deslocamento).replace(/\s*m$/, '')}</b><span>Desloc. (m)</span></div>
    <div class="vital"><b>+${c.prof}</b><span>Proficiência</span></div>
  </div>
  ${barraModo()}
  <section class="secao"><h3>Atributos</h3><p class="dica">Toque num atributo para rolar um teste.</p><div class="atributos" id="gradeAtributos">${atrs}</div></section>
  <div class="duas-colunas">
    <section class="secao"><h3>Perícias</h3><p class="dica">Toque para rolar. Bolinha verde = você é treinado.</p><div class="lista" id="listaPericias">${per}</div>
      <p class="rotulo">Percepção passiva: ${c.percepcaoPassiva}</p></section>
    <section class="secao"><h3>Salvaguardas</h3><p class="dica">Toque para rolar um teste de resistência.</p><div class="lista">${salv}</div></section>
  </div>`;
}

function telaCombate(f, c) {
  const atq = f.ataques.length ? f.ataques.map((a, i) => `
    <div class="ataque">
      <div><h4>${esc(a.nome)}</h4><span class="info">${esc(a.bonus)} para acertar · ${esc(a.dano)}</span></div>
      <div class="botoes">
        <button class="botao-rolar" data-atacar="${i}">Atacar</button>
        <button class="botao-rolar leve" data-dano="${i}">Dano</button>
      </div>
    </div>`).join('') : '<p>Nenhum ataque cadastrado.</p>';

  const condicoes = ['Agarrado', 'Amedrontado', 'Atordoado', 'Caído', 'Cego', 'Contido', 'Enfeitiçado', 'Envenenado',
    'Exausto', 'Incapacitado', 'Inconsciente', 'Invisível', 'Paralisado', 'Petrificado', 'Surdo'];
  const m = f.testesMorte;
  const marcas = (tipo, n) => [0, 1, 2].map((i) => `<button class="marca ${i < n ? tipo : ''}" data-morte="${tipo}" data-i="${i}" aria-label="${tipo} ${i + 1}"></button>`).join('');

  return `
  <div class="vitais">${blocoPV(f)}
    <div class="vital"><b>${f.ca}</b><span>CA</span></div>
    <button class="vital" data-rolar="1d20${fmt(c.iniciativa)}" data-titulo="Iniciativa"><b>${sinal(c.iniciativa)}</b><span>Iniciativa</span></button>
    <div class="vital"><b>${esc(f.deslocamento).replace(/\s*m$/, '')}</b><span>Desloc. (m)</span></div>
    <div class="vital"><b>${f.dadosVidaRestantes}${esc(f.dadoVida)}</b><span>Dados de vida</span></div>
  </div>
  ${barraModo()}
  <section class="secao"><h3>Ataques</h3><p class="dica">Atacar rola o d20 para acertar. Se acertar, toque em Dano.</p><div class="cartao" id="cartaoAtaques">${atq}</div>
    ${f.notasAtaques ? `<p class="rotulo">Anotações</p><p class="texto">${esc(f.notasAtaques)}</p>` : ''}</section>
  <section class="secao"><h3>Condições</h3><div class="tags">${condicoes.map((n) =>
    `<button class="chip ${f.condicoes.includes(n) ? 'on' : ''}" data-condicao="${n}">${n}</button>`).join('')}</div></section>
  <section class="secao"><h3>Testes contra a morte</h3><div class="cartao morte">
    <div><span>Sucessos</span>${marcas('sucesso', m.sucessos)}</div>
    <div><span>Falhas</span>${marcas('falha', m.falhas)}</div>
    <div><button class="botao-rolar" data-rolar="1d20" data-titulo="Teste contra a morte" data-sem-modo="1">Rolar teste</button>
    <button class="botao-fantasma" data-acao="zerarMorte">Zerar</button></div>
  </div></section>
  <section class="secao"><h3>Descanso</h3><div class="descansos">
    <button class="botao-secundario" data-acao="curto">Descanso curto (gastar 1 dado de vida)</button>
    <button class="botao-principal" data-acao="longo">Descanso longo</button>
  </div></section>`;
}

function telaMagias(f) {
  const mg = f.magia;
  if (!mg) return `<section class="secao"><p>Este personagem não tem magias na ficha.</p></section>`;
  const niveis = mg.niveis.map((n, idx) => `
    <div class="nivel-magia cartao">
      <h4>${n.nivel}º nível <span class="espacos">${Array.from({ length: n.total }, (_, i) =>
        `<button class="espaco ${i < n.usados ? 'usado' : ''}" data-espaco="${idx}" data-i="${i}" aria-label="Espaço ${i + 1}${i < n.usados ? ' usado' : ' livre'}"></button>`).join('')}</span></h4>
      <ul class="tags">${n.magias.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>
    </div>`).join('');
  const atrNome = sistema.atributos.find((a) => a.id === mg.atributo)?.nome || '';
  return `
  <section class="secao">
    <div class="magia-topo">
      <div class="vital"><b>${esc(mg.cd)}</b><span>CD de magia</span></div>
      <button class="vital" data-rolar="1d20${fmt(parseInt(mg.ataque, 10) || 0)}" data-titulo="Ataque mágico"><b>${esc(mg.ataque)}</b><span>Ataque mágico</span></button>
      <div class="vital"><b style="font-size:18px">${esc(atrNome)}</b><span>Atributo</span></div>
    </div>
    ${barraModo()}
  </section>
  <section class="secao"><h3>Truques</h3><div class="cartao"><ul class="tags">${mg.truques.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div></section>
  <section class="secao"><h3>Magias e espaços</h3>
    <p class="dica">Toque num círculo para gastar ou recuperar um espaço de magia.</p><div id="niveisMagia">${niveis}</div></section>`;
}

function telaItens(f) {
  const moedas = [['pc', 'PC'], ['pp', 'PP'], ['pe', 'PE'], ['po', 'PO'], ['pl', 'PL']];
  return `
  <section class="secao"><h3>Moedas</h3><div class="moedas">${moedas.map(([k, n]) =>
    `<label>${n}<input type="number" inputmode="numeric" data-moeda="${k}" value="${Number(f.moedas[k]) || 0}"></label>`).join('')}</div></section>
  <section class="secao"><h3>Equipamento</h3>
    <textarea class="texto" data-campo="equipamento" aria-label="Equipamento">${esc(f.equipamento)}</textarea></section>
  <section class="secao"><h3>Proficiências e idiomas</h3>
    <textarea class="texto" data-campo="proficienciasIdiomas" aria-label="Proficiências e idiomas">${esc(f.proficienciasIdiomas)}</textarea></section>
  <section class="secao"><h3>Tesouro</h3>
    <textarea class="texto" data-campo="tesouro" aria-label="Tesouro">${esc(f.tesouro)}</textarea></section>`;
}

function telaSobre(f) {
  const t = f.tracos;
  const ap = f.aparencia || {};
  const apar = [['Idade', ap.idade], ['Altura', ap.altura], ['Peso', ap.peso], ['Olhos', ap.olhos], ['Pele', ap.pele], ['Cabelos', ap.cabelos]]
    .filter(([, v]) => v).map(([k, v]) => `<li>${k}: ${esc(v)}</li>`).join('');
  const bloco = (titulo, txt) => (txt ? `<p class="rotulo">${titulo}</p><p class="texto">${esc(txt)}</p>` : '');
  return `
  <section class="secao"><h3>Personalidade</h3><div class="cartao">
    ${bloco('Traços', t.personalidade)}${bloco('Ideais', t.ideais)}${bloco('Ligações', t.ligacoes)}${bloco('Defeitos', t.defeitos)}
    ${!(t.personalidade || t.ideais || t.ligacoes || t.defeitos) ? '<p>Nada preenchido.</p>' : ''}</div></section>
  ${apar ? `<section class="secao"><h3>Aparência</h3><div class="cartao"><ul class="tags">${apar}</ul></div></section>` : ''}
  ${f.caracteristicas ? `<section class="secao"><h3>Características e habilidades</h3><div class="cartao"><p class="texto">${esc(f.caracteristicas)}</p></div></section>` : ''}
  ${f.historia ? `<section class="secao"><h3>História</h3><div class="cartao"><p class="texto">${esc(f.historia)}</p></div></section>` : ''}
  ${f.aliados ? `<section class="secao"><h3>Aliados e organizações</h3><div class="cartao"><p class="texto">${esc(f.aliados)}</p></div></section>` : ''}
  <section class="secao"><p class="rotulo">Sistema: ${esc(sistema.nome)}</p></section>`;
}

// Converte bônus em texto de expressão: 3 -> "+3", -1 -> "-1"
function fmt(n) { return n >= 0 ? `+${n}` : `${n}`; }

// =====================================================================
// Rolagens
// =====================================================================
function mostrarResultado(titulo, res, acoes = []) {
  $('#resTitulo').textContent = titulo + (res.modo !== 'normal' && res.natural ? ` (${res.modo})` : '') + (res.critico ? ' (crítico)' : '');
  $('#resTotal').textContent = res.total;
  const selo = $('#resSelo');
  selo.className = 'res-selo';
  selo.textContent = '';
  if (res.natural === 20) { selo.textContent = '20 natural!'; selo.classList.add('critico'); }
  else if (res.natural === 1) { selo.textContent = '1 natural...'; selo.classList.add('falha'); }
  $('#resDetalhe').textContent = descrever(res);
  const box = $('#resAcoes');
  box.innerHTML = '';
  for (const a of acoes) {
    const b = document.createElement('button');
    b.className = 'botao-rolar';
    b.textContent = a.texto;
    b.addEventListener('click', a.fazer);
    box.appendChild(b);
  }
  $('#resultado').hidden = false;
  $('#resFechar').focus();

  historico.unshift({ titulo, total: res.total, detalhe: descrever(res) });
  // Se estiver na mesa, a rolagem aparece na TV também
  if (conexaoMesa?.conectado() && res.detalhes.length) {
    conexaoMesa.enviar({ tipo: 'rolagem', nome: fichaAtiva()?.nome || '?', titulo, total: res.total, detalhe: descrever(res), natural: res.natural });
  }
  historico = historico.slice(0, 30);
  desenharHistorico();
}

function rolarD20(titulo, expr, { semModo = false } = {}) {
  const res = rolar(expr, { modo: semModo ? 'normal' : modoD20 });
  if (!res) return null;
  if (!semModo && modoD20 !== 'normal') { modoD20 = 'normal'; desenhar(); }
  return res;
}

function atacar(i) {
  const f = fichaAtiva();
  const a = f.ataques[i];
  const bonus = parseInt(String(a.bonus).replace('−', '-'), 10) || 0;
  const res = rolarD20(`Ataque: ${a.nome}`, `1d20${fmt(bonus)}`);
  const critico = res.natural === 20;
  mostrarResultado(`Ataque: ${a.nome}`, res, [{
    texto: critico ? 'Rolar dano crítico' : 'Rolar dano',
    fazer: () => rolarDano(i, critico),
  }]);
}

function rolarDano(i, critico = false) {
  const a = fichaAtiva().ataques[i];
  const res = rolar(a.dano, { critico });
  if (!res) { mostrarAviso(`Não entendi o dano "${a.dano}". Edite o ataque para algo como 1d6+2.`); return; }
  mostrarResultado(`Dano: ${a.nome}`, res);
}

function mostrarAviso(texto) {
  $('#resTitulo').textContent = 'Ops';
  $('#resTotal').textContent = '';
  $('#resSelo').textContent = '';
  $('#resDetalhe').textContent = texto;
  $('#resAcoes').innerHTML = '';
  $('#resultado').hidden = false;
}

$('#resFechar').addEventListener('click', () => { $('#resultado').hidden = true; });
$('#resultado').addEventListener('click', (e) => { if (e.target.id === 'resultado') $('#resultado').hidden = true; });

// ---------- Bandeja de dados ----------
let pool = {};      // { 20: 1, 6: 2 }
let modBandeja = 0;
const LADOS = [4, 6, 8, 10, 12, 20, 100];

$('#botoesDados').innerHTML = LADOS.map((l) => `<button data-lados="${l}">d${l}</button>`).join('') +
  `<button data-lados="limpa" aria-label="Limpar">×</button>`;

function exprBandeja() {
  const partes = Object.entries(pool).filter(([, q]) => q > 0).sort((a, b) => b[0] - a[0]).map(([l, q]) => `${q}d${l}`);
  if (!partes.length) return '';
  return partes.join('+') + (modBandeja ? fmt(modBandeja) : '');
}
function atualizarBandeja() {
  $('#exprAtual').textContent = exprBandeja() || 'Escolha os dados';
  $('#modValor').textContent = sinal(modBandeja);
}
$('#botoesDados').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.lados === 'limpa') { pool = {}; modBandeja = 0; }
  else pool[b.dataset.lados] = (pool[b.dataset.lados] || 0) + 1;
  atualizarBandeja();
});
$('#limparExpr').addEventListener('click', () => { pool = {}; modBandeja = 0; atualizarBandeja(); });
$('#modMenos').addEventListener('click', () => { modBandeja--; atualizarBandeja(); });
$('#modMais').addEventListener('click', () => { modBandeja++; atualizarBandeja(); });
$('#rolarBandeja').addEventListener('click', () => {
  const expr = exprBandeja();
  if (!expr) return;
  const usaModo = Object.keys(pool).length === 1 && pool[20] === 1;
  const res = usaModo ? rolarD20(expr, expr) : rolar(expr);
  mostrarResultado(expr, res);
});
$('#btnDados').addEventListener('click', () => { $('#bandeja').hidden = false; });
$('#fecharBandeja').addEventListener('click', () => { $('#bandeja').hidden = true; });

function desenharHistorico() {
  $('#historico').innerHTML = historico.map((h) =>
    `<li><span>${esc(h.titulo)}</span><b>${h.total}</b><small>${esc(h.detalhe)}</small></li>`).join('') || '<li><small>Nenhuma rolagem ainda.</small></li>';
}

// =====================================================================
// Cliques na ficha (um "ouvinte" só, para a ficha inteira)
// =====================================================================
$('#ficha').addEventListener('click', (e) => {
  const alvo = e.target.closest('button');
  if (!alvo) return;
  const f = fichaAtiva();
  const d = alvo.dataset;

  if (d.rolar) {
    const res = rolarD20(d.titulo, d.rolar, { semModo: !!d.semModo });
    if (res) mostrarResultado(d.titulo, res);
    return;
  }
  if (d.modo) { modoD20 = d.modo; desenhar(); return; }
  if (d.atacar) { atacar(+d.atacar); return; }
  if (d.dano) { rolarDano(+d.dano); return; }

  if (d.espaco !== undefined) {
    const n = f.magia.niveis[+d.espaco];
    // Toca num espaço livre -> gasta; num usado -> recupera
    n.usados = +d.i < n.usados ? n.usados - 1 : n.usados + 1;
    n.usados = Math.max(0, Math.min(n.total, n.usados));
    guardar(); desenhar(); return;
  }
  if (d.condicao) {
    const i = f.condicoes.indexOf(d.condicao);
    i >= 0 ? f.condicoes.splice(i, 1) : f.condicoes.push(d.condicao);
    guardar(); desenhar(); return;
  }
  if (d.morte) {
    const chave = d.morte === 'sucesso' ? 'sucessos' : 'falhas';
    const atual = f.testesMorte[chave];
    f.testesMorte[chave] = +d.i < atual ? +d.i : +d.i + 1;
    guardar(); desenhar(); return;
  }

  switch (d.acao) {
    case 'editar': abrirEditar(); break;
    case 'pv': mudarPV(f, +d.v); break;
    case 'pvDano': mudarPV(f, -qtdPV()); break;
    case 'pvCura': mudarPV(f, qtdPV()); break;
    case 'pvTemp': f.pvTemp = qtdPV(); guardar(); desenhar(); break;
    case 'zerarMorte': f.testesMorte = { sucessos: 0, falhas: 0 }; guardar(); desenhar(); break;
    case 'curto': descansoCurto(f); break;
    case 'longo': descansoLongo(f); break;
  }
});

function qtdPV() { return Math.max(0, parseInt($('#pvQtd')?.value, 10) || 0); }

// Dano gasta primeiro os PV temporários, como manda a regra
function mudarPV(f, delta) {
  if (delta < 0) {
    let dano = -delta;
    const doTemp = Math.min(f.pvTemp, dano);
    f.pvTemp -= doTemp;
    dano -= doTemp;
    f.pvAtual = Math.max(0, f.pvAtual - dano);
  } else {
    f.pvAtual = Math.min(f.pvMax, f.pvAtual + delta);
    if (f.pvAtual > 0) f.testesMorte = { sucessos: 0, falhas: 0 };
  }
  guardar(); desenhar();
}

function descansoCurto(f) {
  if (f.dadosVidaRestantes <= 0) { mostrarAviso('Você não tem mais dados de vida. Eles voltam no descanso longo.'); return; }
  const c = sistema.calcular(f);
  const res = rolar(`1${f.dadoVida}${fmt(c.mod.con)}`);
  const cura = Math.max(0, res.total);
  f.dadosVidaRestantes--;
  f.pvAtual = Math.min(f.pvMax, f.pvAtual + cura);
  guardar(); desenhar();
  mostrarResultado('Descanso curto: PV recuperados', res);
}

function descansoLongo(f) {
  f.pvAtual = f.pvMax;
  f.pvTemp = 0;
  f.testesMorte = { sucessos: 0, falhas: 0 };
  // Recupera metade dos dados de vida (mínimo 1)
  f.dadosVidaRestantes = Math.min(f.nivel, f.dadosVidaRestantes + Math.max(1, Math.floor(f.nivel / 2)));
  if (f.magia) f.magia.niveis.forEach((n) => { n.usados = 0; });
  guardar(); desenhar();
  mostrarAviso('Descanso longo: vida e espaços de magia recuperados.');
  $('#resTitulo').textContent = 'Bom descanso!';
}

// Textos editáveis direto na tela (equipamento, moedas)
$('#ficha').addEventListener('change', (e) => {
  const f = fichaAtiva();
  const el = e.target;
  if (el.dataset.campo) { f[el.dataset.campo] = el.value; guardar(); }
  if (el.dataset.moeda) { f.moedas[el.dataset.moeda] = Math.max(0, parseInt(el.value, 10) || 0); guardar(); }
});

// Abas
$('#abas').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  abaAtual = b.dataset.aba;
  avisoImport = false;
  desenhar();
  window.scrollTo({ top: 0 });
});

// =====================================================================
// Editar ficha
// =====================================================================
function abrirEditar() {
  const f = fichaAtiva();
  const dlg = $('#dlgEditar');
  const campo = (rot, nome, valor, tipo = 'text') =>
    `<label>${rot}<input type="${tipo}" name="${nome}" value="${esc(valor)}"></label>`;
  dlg.innerHTML = `
  <form method="dialog">
    <h3>Editar ficha</h3>
    ${campo('Nome do personagem', 'nome', f.nome)}
    <div class="grade2">${campo('Classe', 'classe', f.classe)}${campo('Nível', 'nivel', f.nivel, 'number')}</div>
    <div class="grade2">${campo('Raça', 'raca', f.raca)}${campo('Antecedente', 'antecedente', f.antecedente)}</div>
    <div class="grade3">${campo('CA', 'ca', f.ca, 'number')}${campo('PV máximo', 'pvMax', f.pvMax, 'number')}${campo('Deslocamento', 'deslocamento', f.deslocamento)}</div>
    <p class="rotulo">Atributos</p>
    <div class="grade3">${sistema.atributos.map((a) => campo(a.nome, 'atr_' + a.id, f.atributos[a.id], 'number')).join('')}</div>
    <p class="rotulo">Salvaguardas com proficiência</p>
    <div class="marcar">${sistema.atributos.map((a) =>
      `<label><input type="checkbox" name="salv" value="${a.id}" ${f.profSalvaguardas.includes(a.id) ? 'checked' : ''}>${a.nome}</label>`).join('')}</div>
    <p class="rotulo">Perícias com proficiência</p>
    <div class="marcar">${sistema.pericias.map((p) =>
      `<label><input type="checkbox" name="per" value="${p.id}" ${f.profPericias.includes(p.id) ? 'checked' : ''}>${p.nome}</label>`).join('')}</div>
    <div class="rodape-dlg">
      <button type="button" class="botao-fantasma" data-fechar>Cancelar</button>
      <button type="submit" class="botao-principal">Salvar</button>
    </div>
  </form>`;
  dlg.querySelector('[data-fechar]').addEventListener('click', () => dlg.close());
  dlg.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    f.nome = fd.get('nome') || f.nome;
    f.classe = fd.get('classe');
    f.nivel = Math.max(1, Math.min(20, parseInt(fd.get('nivel'), 10) || 1));
    f.raca = fd.get('raca');
    f.antecedente = fd.get('antecedente');
    f.ca = parseInt(fd.get('ca'), 10) || 10;
    f.pvMax = Math.max(1, parseInt(fd.get('pvMax'), 10) || 1);
    f.pvAtual = Math.min(f.pvAtual, f.pvMax);
    f.dadosVidaRestantes = Math.min(f.dadosVidaRestantes, f.nivel);
    f.deslocamento = fd.get('deslocamento');
    for (const a of sistema.atributos) f.atributos[a.id] = parseInt(fd.get('atr_' + a.id), 10) || 10;
    f.profSalvaguardas = fd.getAll('salv');
    f.profPericias = fd.getAll('per');
    guardar();
    dlg.close();
    avisoImport = false;
    desenhar();
  });
  dlg.showModal();
}

// =====================================================================
// Trocar de ficha / apagar / importar outra
// =====================================================================
$('#btnTrocar').addEventListener('click', () => {
  const dlg = $('#dlgFichas');
  dlg.innerHTML = `
  <form method="dialog">
    <h3>Suas fichas</h3>
    ${estado.lista.map((f) => `
      <div class="item-ficha">
        <span><b>${esc(f.nome)}</b><br><small>${esc([f.classe, f.nivel].filter(Boolean).join(' '))}</small></span>
        <span>
          <button type="button" class="botao-fantasma" data-abrir="${f.id}">Abrir</button>
          <button type="button" class="botao-fantasma dano" data-apagar="${f.id}">Apagar</button>
        </span>
      </div>`).join('')}
    <div class="rodape-dlg">
      <button type="button" class="botao-secundario" data-nova>Importar outra ficha</button>
      <button type="button" class="botao-fantasma" data-fechar>Fechar</button>
    </div>
  </form>`;
  dlg.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.fechar !== undefined) dlg.close();
    if (b.dataset.abrir) { estado.ativa = b.dataset.abrir; guardar(); dlg.close(); abaAtual = 'principal'; desenhar(); }
    if (b.dataset.nova !== undefined) { estado.ativa = null; guardar(); dlg.close(); desenhar(); }
    if (b.dataset.apagar) {
      if (b.dataset.confirmar) {
        estado.lista = estado.lista.filter((f) => f.id !== b.dataset.apagar);
        if (estado.ativa === b.dataset.apagar) estado.ativa = estado.lista[0]?.id || null;
        guardar(); dlg.close(); desenhar();
      } else {
        b.dataset.confirmar = '1';
        b.textContent = 'Confirmar?';
      }
    }
  };
  dlg.showModal();
});

// =====================================================================
// Tutorial
// =====================================================================
function irPara(aba) { abaAtual = aba; avisoImport = false; desenhar(); }

function tutorial() {
  const f = fichaAtiva();
  const passos = [
    { titulo: 'Bem-vindo à sua ficha!', texto: `Vou te mostrar em 1 minuto como usar a ficha de ${esc(f.nome)} durante o jogo. Você pode rever este tutorial no botão <b>Ajuda</b>, lá no topo.`, antes: () => irPara('principal') },
    { alvo: '#blocoPV', titulo: 'Pontos de vida', texto: 'Use <b>−</b> e <b>+</b> para ajustes rápidos. Levou um golpe? Digite o número no campo e toque em <b>Dano</b>. Foi curado? Digite e toque em <b>Cura</b>.' },
    { alvo: '#gradeAtributos', titulo: 'Tudo que é tocável, rola', texto: 'O número grande é o modificador. Quando o mestre pedir um teste (ex.: "teste de Força"), é só <b>tocar no atributo</b> e o app rola o d20 e soma tudo pra você.' },
    { alvo: '#listaPericias', titulo: 'Perícias', texto: 'Mesma ideia: o mestre pediu "Percepção"? Toque em <b>Percepção</b>. A bolinha verde mostra em quais perícias você é treinado.' },
    { alvo: '#barraModo', titulo: 'Vantagem e desvantagem', texto: 'Se o mestre disser que você tem vantagem, toque em <b>Vantagem</b> antes de rolar. O app rola dois d20 e fica com o maior. Depois da rolagem, ele volta sozinho para Normal.' },
    { alvo: '#cartaoAtaques', titulo: 'Atacando', texto: 'Na aba <b>Combate</b>: toque em <b>Atacar</b>. Se o mestre disser que acertou, toque em <b>Rolar dano</b> na mesma janela. No 20 natural, o dano crítico é automático.', antes: () => irPara('combate') },
    { alvo: '#niveisMagia', titulo: 'Magias', texto: 'Na aba <b>Magias</b>: cada círculo é um espaço de magia. Lançou uma magia? <b>Toque num círculo</b> para gastá-lo. O descanso longo recupera todos.', antes: () => irPara(f.magia ? 'magias' : 'combate') },
    { alvo: '#btnDados', titulo: 'Dados livres', texto: 'Precisa rolar outra coisa? O botão vermelho abre a <b>bandeja de dados</b>: escolha os dados (ex.: d6 duas vezes = 2d6), ajuste o modificador e role.', antes: () => irPara('principal') },
    { alvo: '#abas', titulo: 'Abas', texto: '<b>Ficha</b>: atributos e perícias. <b>Combate</b>: ataques, condições e descanso. <b>Magias</b>. <b>Itens</b>: moedas e equipamento (dá pra editar). <b>História</b>: personalidade e aparência.' },
    { alvo: '#btnMesa', titulo: 'Jogando com o grupo', texto: 'Quando o mestre abrir a mesa no PC ou na TV, toque em <b>Mesa</b> e digite o código de 4 letras (ou leia o QR code da TV). Sua vida e suas rolagens aparecem na tela de todo mundo.', antes: () => irPara('principal') },
    { alvo: '#btnEditar', titulo: 'Algo errado?', texto: 'Se algum número veio diferente da sua ficha, toque em <b>Editar ficha</b> para corrigir atributos, CA, vida e perícias treinadas. Tudo fica salvo neste celular.' },
  ].filter((p) => !p.alvo || p.alvo !== '#niveisMagia' || f.magia);
  iniciarTutorial(passos);
}
$('#btnAjuda').addEventListener('click', tutorial);

// =====================================================================
// Mesa: conexão com a tela do PC/TV
// =====================================================================
let conexaoMesa = null;
let codigoMesa = null;
let estadoMesa = 'fora'; // fora | conectando | conectado
let codigoPendente = (location.hash.match(/^#mesa-([A-Za-z]{4})$/) || [])[1]?.toUpperCase() || null;
if (codigoPendente) history.replaceState(null, '', location.pathname);

// O que a TV (e o mestre IA) precisa saber. Fica de fora a história
// longa, o equipamento e os dados pessoais do jogador.
function resumoFicha(f) {
  const c = sistema.calcular(f);
  const curto = (t, n) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
  return {
    id: f.id, nome: f.nome, classe: f.classe, nivel: f.nivel, raca: f.raca, antecedente: f.antecedente,
    pvAtual: f.pvAtual, pvMax: f.pvMax, pvTemp: f.pvTemp, ca: f.ca, condicoes: f.condicoes, deslocamento: f.deslocamento,
    percepcaoPassiva: c.percepcaoPassiva, iniciativa: c.iniciativa,
    atributos: f.atributos, mod: c.mod, salvaguardas: c.salvaguardas, pericias: c.pericias,
    ataques: (f.ataques || []).map((a) => ({ nome: a.nome, bonus: a.bonus, dano: a.dano })),
    magia: f.magia ? { cd: f.magia.cd, ataque: f.magia.ataque, truques: f.magia.truques } : null,
    espacos: (f.magia?.niveis || []).map((n) => ({ nivel: n.nivel, total: n.total, usados: n.usados, magias: n.magias })),
    idiomas: curto(f.proficienciasIdiomas, 300),
    tracos: curto(f.caracteristicas, 700),
  };
}
let timerEnvio = 0;
function enviarFichaLogo() {
  clearTimeout(timerEnvio);
  timerEnvio = setTimeout(() => {
    const f = fichaAtiva();
    if (f && conexaoMesa?.conectado()) conexaoMesa.enviar({ tipo: 'ficha', ficha: resumoFicha(f) });
  }, 250);
}

function atualizarBotaoMesa() {
  const b = $('#btnMesa');
  b.classList.toggle('conectado', estadoMesa === 'conectado');
  b.textContent = estadoMesa === 'conectado' ? `Mesa ${codigoMesa}` : estadoMesa === 'conectando' ? 'Conectando…' : 'Mesa';
}

function conectarMesa(cod) {
  sairDaMesa();
  codigoMesa = cod.toUpperCase();
  estadoMesa = 'conectando';
  atualizarBotaoMesa();
  conexaoMesa = entrarNaMesa(codigoMesa, {
    aoAbrir: () => { estadoMesa = 'conectado'; atualizarBotaoMesa(); enviarFichaLogo(); },
    aoMensagem: receberDaMesa,
    aoFechar: () => { if (conexaoMesa) { estadoMesa = 'conectando'; atualizarBotaoMesa(); } },
    aoDemora: (n) => {
      if (n === 2) mostrarAviso(`A conexão com a mesa ${codigoMesa} está demorando. Continuo tentando. Se não entrar, conecte o celular no mesmo Wi-Fi do PC.`);
    },
    aoErro: (tipo) => {
      const cod = codigoMesa;
      sairDaMesa();
      mostrarAviso(tipo === 'mesa-nao-encontrada'
        ? `Não achei a mesa ${cod}. Confira o código na tela do PC/TV e se ela está aberta.`
        : 'Perdi a conexão com a mesa. Toque em Mesa para entrar de novo.');
    },
  });
}
// "Oi" a cada 5 s, pra mesa saber que o celular continua aqui
setInterval(() => { if (conexaoMesa?.conectado()) conexaoMesa.enviar({ tipo: 'oi' }); }, 5000);
// Ao fechar a página, avisa a mesa
window.addEventListener('pagehide', () => { if (conexaoMesa?.conectado()) conexaoMesa.enviar({ tipo: 'tchau' }); });

function sairDaMesa() {
  if (conexaoMesa?.conectado()) conexaoMesa.enviar({ tipo: 'tchau' });
  conexaoMesa?.sair();
  conexaoMesa = null;
  estadoMesa = 'fora';
  atualizarBotaoMesa();
  $('#formAcao').hidden = true;
  $('#pedidoMestre').hidden = true;
  pedidos.clear();
}
function receberDaMesa(msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.tipo === 'narracao') mostrarFala(msg.texto);
  if (msg.tipo === 'bemvindo') {
    enviarFichaLogo(); // a mesa pode ter sido recarregada: manda a ficha de novo
    if (Array.isArray(msg.narracoes) && msg.narracoes.length) mostrarFala(msg.narracoes.at(-1));
    if (msg.ia) { $('#formAcao').hidden = false; $('#falaMestre').hidden = false; if (!$('#falaTexto').textContent) $('#falaTexto').textContent = 'Conectado! Quando a aventura começar, a fala do mestre aparece aqui.'; }
  }
  if (msg.tipo === 'status') mostrarStatus(msg);
  if (msg.tipo === 'pedido' && msg.id && msg.pedido) receberPedido(msg.id, msg.pedido);
  if (msg.tipo === 'pedido-cancelado') { pedidos.delete(msg.id); mostrarProximoPedido(); }
  if (msg.tipo === 'comando' && msg.comando) aplicarComando(msg.comando);
}
// Linha que diz o que a mesa espera: "pensando…", "Sua vez!", "Lyra: role Furtividade"
function mostrarStatus({ texto, modo, alvo }) {
  const eu = fichaAtiva()?.nome;
  const minhaVez = Array.isArray(alvo) && alvo.includes(eu);
  const el = $('#mestrePensando');
  el.textContent = minhaVez && modo === 'vez' ? 'Sua vez! O que você faz?' : modo === 'pensando' ? 'pensando…' : (texto || '');
  el.hidden = !texto;
  $('#falaMestre').classList.toggle('sua-vez', minhaVez || (modo === 'vez' && !alvo));
  if (minhaVez && modo === 'vez') navigator.vibrate?.([80, 60, 80]);
}
function mostrarFala(texto) {
  $('#falaTexto').textContent = String(texto || '');
  $('#falaMestre').hidden = false;
  $('#falaMestre').classList.remove('recolhida');
}
$('#fecharFala').addEventListener('click', () => {
  // Com o mestre IA, a caixa fica (só recolhe o texto); sem ele, some
  if ($('#formAcao').hidden) $('#falaMestre').hidden = true;
  else $('#falaMestre').classList.toggle('recolhida');
});

// ---------- O jogador diz o que faz ----------
$('#formAcao').addEventListener('submit', (e) => {
  e.preventDefault();
  const texto = $('#txtAcao').value.trim();
  if (!texto) return;
  if (!conexaoMesa?.conectado()) { mostrarAviso('Você não está conectado à mesa. Toque em Mesa para entrar.'); return; }
  conexaoMesa.enviar({ tipo: 'acao', texto });
  $('#txtAcao').value = '';
  $('#txtAcao').blur();
});
$('#txtAcao').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#formAcao').requestSubmit(); }
});
const Reconhecer = window.SpeechRecognition || window.webkitSpeechRecognition;
if (Reconhecer) {
  $('#btnMicCel').hidden = false;
  let rec = null;
  $('#btnMicCel').addEventListener('click', () => {
    if (rec) { rec.stop(); return; }
    rec = new Reconhecer();
    rec.lang = 'pt-BR'; rec.interimResults = true;
    $('#btnMicCel').classList.add('ouvindo');
    rec.onresult = (ev) => { $('#txtAcao').value = [...ev.results].map((r) => r[0].transcript).join(' '); };
    rec.onend = () => { rec = null; $('#btnMicCel').classList.remove('ouvindo'); };
    rec.start();
  });
}

// ---------- O mestre pede uma rolagem ----------
const pedidos = new Map(); // id -> pedido (podem chegar vários, ex.: ataque e depois dano)
function receberPedido(id, pedido) {
  pedidos.set(id, pedido);
  mostrarProximoPedido();
  navigator.vibrate?.(150);
}
function mostrarProximoPedido() {
  const [id, p] = pedidos.entries().next().value || [];
  if (!id) { $('#pedidoMestre').hidden = true; return; }
  const modo = p.modo && p.modo !== 'normal' ? ` com ${p.modo}` : '';
  $('#pedidoTitulo').textContent = p.titulo;
  $('#pedidoMotivo').textContent = [p.motivo, modo && `Role${modo}.`].filter(Boolean).join(' · ');
  $('#pedidoRolar').textContent = `Rolar ${p.expr}${modo}`;
  $('#pedidoRolar').dataset.id = id;
  $('#pedidoMestre').hidden = false;
  $('#pedidoRolar').focus();
}
$('#pedidoRolar').addEventListener('click', () => {
  const id = $('#pedidoRolar').dataset.id;
  const p = pedidos.get(id);
  if (!p) return;
  const res = rolar(p.expr, { modo: p.modo || 'normal', critico: !!p.critico });
  if (!res) return;
  pedidos.delete(id);
  $('#pedidoMestre').hidden = true;
  mostrarResultado(p.titulo, res);
  conexaoMesa?.enviar({ tipo: 'resposta', id, total: res.total, natural: res.natural, detalhe: descrever(res) });
  // Se tiver outro pedido na fila, mostra depois de fechar o resultado
  if (pedidos.size) setTimeout(mostrarProximoPedido, 1200);
});

// ---------- O mestre muda a ficha (dano, cura, magia, condição) ----------
function aplicarComando(c) {
  const f = fichaAtiva();
  if (!f) return;
  if (c.acao === 'pv' && Number.isFinite(c.delta)) mudarPV(f, c.delta);
  else if (c.acao === 'espaco' && f.magia) {
    const n = f.magia.niveis.find((x) => x.nivel === c.nivel);
    if (n) { n.usados = Math.min(n.total, n.usados + 1); guardar(); desenhar(); }
  } else if (c.acao === 'condicao' && c.condicao) {
    f.condicoes = f.condicoes.filter((x) => x.toLowerCase() !== String(c.condicao).toLowerCase());
    if (c.ativa) f.condicoes.push(c.condicao);
    guardar(); desenhar();
  }
}

$('#btnMesa').addEventListener('click', () => {
  const dlg = $('#dlgMesa');
  const conectado = estadoMesa !== 'fora';
  dlg.innerHTML = conectado ? `
    <form method="dialog">
      <h3>Mesa ${esc(codigoMesa)}</h3>
      <p>${estadoMesa === 'conectado' ? 'Você está na mesa. Sua vida, condições e rolagens aparecem na tela do mestre.' : 'Tentando reconectar à mesa…'}</p>
      <div class="rodape-dlg">
        <button type="button" class="botao-fantasma dano" data-sair>Sair da mesa</button>
        <button type="submit" class="botao-principal">Ok</button>
      </div>
    </form>` : `
    <form method="dialog" id="formMesa">
      <h3>Entrar na mesa</h3>
      <label>Código que aparece na tela do PC/TV
        <input id="inpCodigo" class="codigo-input" type="text" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD">
      </label>
      <p id="erroCodigo" class="msg"></p>
      <div class="rodape-dlg">
        <button type="button" class="botao-fantasma" data-fechar>Cancelar</button>
        <button type="submit" class="botao-principal">Entrar</button>
      </div>
      <p class="link-mesa">Você é o mestre? <a href="mesa.html">Abrir a tela da mesa neste aparelho</a></p>
    </form>`;
  dlg.querySelector('[data-sair]')?.addEventListener('click', () => { sairDaMesa(); dlg.close(); });
  dlg.querySelector('[data-fechar]')?.addEventListener('click', () => dlg.close());
  dlg.querySelector('#formMesa')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const cod = $('#inpCodigo').value.trim().toUpperCase();
    if (!codigoValido(cod)) { $('#erroCodigo').textContent = 'O código tem 4 letras.'; return; }
    dlg.close();
    conectarMesa(cod);
  });
  dlg.showModal();
});

// Chegou pelo QR code (#mesa-ABCD) e já tem ficha? Entra direto.
if (codigoPendente && fichaAtiva()) { conectarMesa(codigoPendente); codigoPendente = null; }
else if (codigoPendente) $('#msgImport').textContent = `Importe sua ficha para entrar na mesa ${codigoPendente}.`;

// Começa!
desenharHistorico();
desenhar();
