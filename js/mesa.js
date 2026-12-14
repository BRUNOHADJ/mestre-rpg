// =====================================================================
// mesa.js: a tela do PC/TV.
// - Cria a mesa (código + QR code) e recebe os celulares
// - Mostra a cena (imagem animada) e a narração em letra grande
// - Mostra os cartões do grupo (vida, CA, condições) em tempo real
// - Anuncia as rolagens dos jogadores na tela
// - Lê a narração em voz alta (voz grátis do navegador)
// - Etapa 2c: o mestre IA narra, pede rolagens e conduz o combate
// =====================================================================
import { criarMesa, gerarCodigo } from './conexao.js';
import { criarMestre } from './ia/mestre.js';
import { escolherModelo } from './ia/gemini.js';
import { AVENTURAS } from './ia/aventuras.js';
import { gerarImagem } from './ia/imagens.js';
import { criarVoz, VOZES_GEMINI } from './ia/voz.js';
import { rolar, descrever } from './dados.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ler = (k, padrao) => { try { const v = localStorage.getItem(k); return v === null ? padrao : JSON.parse(v); } catch (e) { return padrao; } };
const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };

// ---------- Estado ----------
let codigo = ler('mestre-rpg:mesa-codigo', null) || gerarCodigo();
let vozLigada = ler('mestre-rpg:mesa-voz', true);
const jogadores = new Map();   // fichaId -> { ficha, peerId, conectado }
const peerParaFicha = new Map();
let mesa = null;

// ---------- Cena padrão: uma paisagem noturna desenhada em SVG ----------
const CENA_PADRAO = 'data:image/svg+xml;utf8,' + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="ceu" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1026"/><stop offset=".6" stop-color="#3a1630"/><stop offset="1" stop-color="#7a1424"/></linearGradient>
    <radialGradient id="lua" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff6e0"/><stop offset=".6" stop-color="#f3dcb0"/><stop offset="1" stop-color="#f3dcb000"/></radialGradient>
  </defs>
  <rect width="1600" height="900" fill="url(#ceu)"/>
  <circle cx="1180" cy="230" r="150" fill="url(#lua)"/>
  <circle cx="1180" cy="230" r="80" fill="#fff3d6"/>
  <g fill="#fff" opacity=".7">${Array.from({ length: 60 }, (_, i) => `<circle cx="${(i * 263) % 1600}" cy="${(i * 97) % 420}" r="${1 + (i % 3)}"/>`).join('')}</g>
  <path d="M0 640 L180 420 L320 560 L520 330 L760 600 L940 450 L1120 620 L1340 400 L1600 610 L1600 900 L0 900Z" fill="#2a1022"/>
  <path d="M0 720 L220 560 L420 690 L640 520 L860 700 L1080 580 L1300 720 L1600 600 L1600 900 L0 900Z" fill="#1a0a16"/>
  <g fill="#0c0509">${Array.from({ length: 34 }, (_, i) => { const x = i * 50 + (i % 2) * 20; const h = 90 + (i * 37) % 120; return `<path d="M${x} 900 L${x + 22} ${900 - h} L${x + 44} 900Z"/>`; }).join('')}</g>
</svg>`);

function mostrarCena(url) {
  $('#cenaImg').style.backgroundImage = `url("${url}")`;
  $('.cena').classList.toggle('foto', url !== CENA_PADRAO); // foto enviada não recebe filtro de cor
}
mostrarCena(ler('mestre-rpg:mesa-cena', null) || CENA_PADRAO);

// ---------- Conexão ----------
function abrirMesa() {
  $('#codigo').textContent = codigo;
  mesa = criarMesa(codigo, {
    aoAbrir: () => { gravar('mestre-rpg:mesa-codigo', codigo); atualizarStatus(); },
    aoConectar: (peerId) => {
      // Manda as narrações recentes pra quem acabou de chegar
      mesa.enviarPara(peerId, { tipo: 'bemvindo', codigo, narracoes: narracoesRecentes(), ia: true });
      atualizarStatus();
    },
    aoMensagem: receber,
    aoSair: (peerId) => {
      const fid = peerParaFicha.get(peerId);
      if (fid && jogadores.has(fid)) jogadores.get(fid).conectado = false;
      peerParaFicha.delete(peerId);
      desenharGrupo(); atualizarStatus();
    },
    aoErro: (tipo) => {
      if (tipo === 'codigo-em-uso') {
        // Outra aba já está usando esse código: gera outro
        mesa.fechar();
        codigo = gerarCodigo();
        abrirMesa();
      } else {
        $('#statusMesa').textContent = 'sem conexão, tentando de novo…';
      }
    },
  });
}

function atualizarStatus() {
  const n = mesa ? mesa.quantos() : 0;
  $('#statusMesa').textContent = n === 0 ? 'aguardando jogadores' : n === 1 ? '1 jogador conectado' : `${n} jogadores conectados`;
}

function receber(peerId, msg) {
  if (!msg || typeof msg !== 'object') return;
  const fid = peerParaFicha.get(peerId);
  if (fid && jogadores.has(fid)) {
    const j = jogadores.get(fid);
    j.visto = Date.now();
    if (!j.conectado && msg.tipo !== 'tchau') { j.conectado = true; desenharGrupo(); }
  }
  if (msg.tipo === 'tchau' && fid && jogadores.has(fid)) { jogadores.get(fid).conectado = false; desenharGrupo(); }
  if (msg.tipo === 'ficha' && msg.ficha?.id) {
    const novo = !jogadores.has(msg.ficha.id) || jogadores.get(msg.ficha.id).peerId !== peerId;
    peerParaFicha.set(peerId, msg.ficha.id);
    jogadores.set(msg.ficha.id, { ficha: msg.ficha, peerId, conectado: true, visto: Date.now() });
    desenharGrupo();
    desenharQuemFala();
    // Voltou depois de cair? Manda de novo as rolagens que estavam pendentes
    if (novo) for (const [id, p] of pendentes) if (p.fichaId === msg.ficha.id) mesa.enviarPara(peerId, { tipo: 'pedido', id, pedido: p.pedido });
  }
  if (msg.tipo === 'rolagem') anunciarRolagem(msg);
  if (msg.tipo === 'resposta') resolverPedido(msg.id, msg);
  if (msg.tipo === 'acao' && fid && jogadores.has(fid)) {
    const texto = String(msg.texto || '').trim().slice(0, 600);
    if (texto) enviarAoMestre(jogadores.get(fid).ficha.nome, texto);
  }
}

// ---------- Cartões do grupo ----------
function desenharGrupo() {
  const lista = [...jogadores.values()];
  if (!lista.length) {
    $('#cartoes').innerHTML = '<p class="vazio">Ninguém na mesa ainda. Toque em <b>Convidar jogadores</b>.</p>';
    return;
  }
  $('#cartoes').innerHTML = lista.map(({ ficha: f, conectado }) => {
    const pct = Math.max(0, Math.min(100, (f.pvAtual / Math.max(1, f.pvMax)) * 100));
    const espacos = (f.espacos || []).map((e) => `<span>${e.nivel}º</span>` +
      Array.from({ length: e.total }, (_, i) => `<i class="${i < e.usados ? 'usado' : ''}"></i>`).join('')).join(' ');
    return `
    <article class="cartao-jog ${conectado ? '' : 'fora'}">
      <div class="nome"><b>${esc(f.nome)}</b><span>${esc([f.classe, f.nivel].filter(Boolean).join(' '))}${conectado ? '' : ' · saiu'}</span></div>
      <div class="pv-barra ${pct <= 30 ? 'baixo' : ''}"><i style="width:${pct}%"></i></div>
      <div class="linha"><span>PV <b>${Number(f.pvAtual)}/${Number(f.pvMax)}</b>${f.pvTemp ? ` +${Number(f.pvTemp)}` : ''}</span><span>CA <b>${Number(f.ca)}</b></span><span>Percepção <b>${Number(f.percepcaoPassiva)}</b></span></div>
      ${espacos ? `<div class="espacos-mesa">${espacos}</div>` : ''}
      ${f.condicoes?.length ? `<div class="condicoes">${f.condicoes.map((c) => `<span>${esc(c)}</span>`).join('')}</div>` : ''}
    </article>`;
  }).join('');
}
desenharGrupo();

// O celular manda um "oi" a cada 5 s. Se sumir por 15 s, o cartão fica apagado.
setInterval(() => {
  let mudou = false;
  for (const j of jogadores.values()) {
    if (j.conectado && Date.now() - (j.visto || 0) > 15000) { j.conectado = false; mudou = true; }
  }
  if (mudou) desenharGrupo();
}, 3000);

// ---------- Rolagens ----------
const feed = ler('mestre-rpg:mesa-feed', []);
let timerAnuncio = 0;
function anunciarRolagem(r) {
  const selo = r.natural === 20 ? '<p class="selo">20 natural!</p>' : r.natural === 1 ? '<p class="selo falha">1 natural...</p>' : '';
  const box = $('#anuncio');
  box.innerHTML = `<p class="quem">${esc(r.nome)}</p><p class="oque">${esc(r.titulo)}</p>
    <p class="total">${Number(r.total)}</p>${selo}<p class="det">${esc(r.detalhe)}</p>`;
  box.hidden = false;
  box.style.animation = 'none'; void box.offsetWidth; box.style.animation = '';
  clearTimeout(timerAnuncio);
  timerAnuncio = setTimeout(() => { box.hidden = true; }, 4500);

  feed.unshift({ nome: r.nome, titulo: r.titulo, total: r.total, detalhe: r.detalhe });
  feed.length = Math.min(feed.length, 25);
  gravar('mestre-rpg:mesa-feed', feed);
  desenharFeed();
}
function desenharFeed() {
  $('#feed').innerHTML = feed.map((r) =>
    `<li><span>${esc(r.nome)}: ${esc(r.titulo)}</span><b>${Number(r.total)}</b><small>${esc(r.detalhe)}</small></li>`).join('');
}
desenharFeed();
$('#anuncio').addEventListener('click', () => { $('#anuncio').hidden = true; });

// ---------- Narração ----------
// O "diário" guarda tudo: o que os jogadores disseram e o que o mestre narrou.
// A TV mostra as últimas entradas como legenda; o botão Histórico mostra tudo.
let diario = ler('mestre-rpg:mesa-diario', []);
const guardarDiario = () => { diario = diario.slice(-150); gravar('mestre-rpg:mesa-diario', diario); };
const narracoesRecentes = () => diario.filter((e) => e.quem === 'mestre').slice(-3).map((e) => e.texto);

// Fala de NPC: uma linha no formato  Nome: "fala"
const LINHA_NPC = /^\s*([A-ZÀ-Ý][\wÀ-ÿ'’\- ]{0,30}?)\s*:\s*["“«—-]\s*(.+?)["”»]?\s*$/;
const limpar = (t) => String(t).replace(/\*\*?|__|#+\s/g, '');

// Quebra a narração em pedaços: frases do narrador e falas de NPC.
// Os mesmos pedaços servem para a legenda e para a voz.
function pedacosDe(texto) {
  const out = [];
  for (const linha of limpar(texto).split(/\n+/)) {
    if (!linha.trim()) continue;
    const m = linha.match(LINHA_NPC);
    if (m) { out.push({ npc: m[1], t: m[2], quebra: true }); continue; }
    const frases = linha.match(/[^.!?…]+[.!?…]*["”»]?\s*/g) || [linha];
    frases.forEach((f, i) => { if (f.trim()) out.push({ t: f.trim(), quebra: i === 0 && out.length > 0 }); });
  }
  return out;
}

function htmlMestre(texto, comVoz) {
  return pedacosDe(texto).map((p, i) => {
    const cls = `p-voz${comVoz ? ' por-dizer' : ''}`;
    const conteudo = p.npc ? `<span class="npc"><b>${esc(p.npc)}:</b> “${esc(p.t)}”</span>` : esc(p.t);
    return `${p.quebra ? '<br>' : ''}<span class="${cls}" data-p="${i}">${conteudo}</span> `;
  }).join('');
}

// Mostra o último pedido dos jogadores + a resposta do mestre (e a anterior, apagadinha)
function desenharNarracao(novaComVoz = false) {
  if (!diario.length) return;
  let inicio = diario.length - 1;
  // Volta até pegar a última fala de mestre anterior + as falas de jogador que vieram depois dela
  let mestres = 0;
  for (let i = diario.length - 1; i >= 0; i--) {
    if (diario[i].quem === 'mestre') mestres++;
    if (mestres > 2) break;
    inicio = i;
  }
  const trecho = diario.slice(inicio);
  const ultimoMestre = trecho.map((e) => e.quem).lastIndexOf('mestre');
  $('#narracao').innerHTML = trecho.map((e, i) => {
    const velha = i < ultimoMestre && e.quem === 'mestre';
    if (e.quem === 'jogador') return `<p class="jogador ${i < ultimoMestre - 1 ? 'velha' : ''}"><b>${esc(e.nome)}:</b> ${esc(e.texto)}</p>`;
    const ehNova = i === ultimoMestre;
    return `<p class="${velha ? 'velha' : ''} ${ehNova ? 'fala-nova atual' : ''}">${htmlMestre(e.texto, ehNova && novaComVoz)}</p>`;
  }).join('');
  $('#narracao').scrollTop = $('#narracao').scrollHeight;
}
desenharNarracao();

function narrar(texto) {
  diario.push({ quem: 'mestre', texto });
  guardarDiario();
  const comVoz = vozLigada && (iaConfig.voz || 'gemini') !== 'desligada';
  desenharNarracao(comVoz);
  if (comVoz) falar(texto, $('#narracao p.atual'));
  mesa?.enviarTodos({ tipo: 'narracao', texto: limpar(texto) });
}

function registrarJogador(nome, texto) {
  diario.push({ quem: 'jogador', nome, texto });
  guardarDiario();
  desenharNarracao();
}

$('#btnHistorico').addEventListener('click', () => {
  $('#listaHistorico').innerHTML = diario.length ? diario.map((e) => e.quem === 'jogador'
    ? `<p class="jogador"><b>${esc(e.nome)}:</b> ${esc(e.texto)}</p>`
    : `<p>${htmlMestre(e.texto, false)}</p>`).join('') : '<p>A aventura ainda não começou.</p>';
  $('#dlgHistorico').showModal();
  $('#listaHistorico').scrollTop = 1e6;
});

// ---------- Voz do narrador (veja js/ia/voz.js) ----------
// Enquanto fala, a frase da vez acende na tela, como uma legenda.
const voz = criarVoz({
  config: () => ({ motor: vozLigada ? (iaConfig.voz || 'gemini') : 'desligada', vozGemini: iaConfig.vozGemini || 'Charon', chave: iaConfig.chave }),
  aoAviso: (texto) => { $('#erroTexto').textContent = texto; $('#erroTentar').hidden = true; $('#erroIA').hidden = false; setTimeout(() => { $('#erroIA').hidden = true; $('#erroTentar').hidden = false; }, 8000); },
});
function falar(texto, paragrafo) {
  const spans = paragrafo ? [...paragrafo.querySelectorAll('.p-voz')] : [];
  voz.falar(pedacosDe(texto), {
    frase(i) {
      spans.forEach((s, j) => { s.classList.toggle('por-dizer', j > i); s.classList.toggle('falando', j === i); });
      spans[i]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    },
    fim() { spans.forEach((s) => s.classList.remove('por-dizer', 'falando')); },
  });
}

// ---------- Botões do topo ----------
function atualizarBotaoVoz() {
  $('#btnVoz').textContent = vozLigada ? 'Voz: ligada' : 'Voz: desligada';
  $('#btnVoz').setAttribute('aria-pressed', String(vozLigada));
}
atualizarBotaoVoz();
$('#btnVoz').addEventListener('click', () => {
  vozLigada = !vozLigada;
  gravar('mestre-rpg:mesa-voz', vozLigada);
  if (!vozLigada) voz.parar();
  atualizarBotaoVoz();
});

$('#btnTela').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => {});
});

$('#arqCena').addEventListener('change', (e) => {
  const arq = e.target.files[0];
  e.target.value = '';
  if (!arq) return;
  const leitor = new FileReader();
  leitor.onload = () => {
    mostrarCena(leitor.result);
    gravar('mestre-rpg:mesa-cena', leitor.result); // se for grande demais, só não fica salva
  };
  leitor.readAsDataURL(arq);
});

$('#btnConvidar').addEventListener('click', () => {
  const link = new URL(`./#mesa-${codigo}`, location.href).href;
  const qr = qrcode(0, 'M');
  qr.addData(link);
  qr.make();
  $('#qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 0, scalable: true });
  $('#codigoConvite').textContent = codigo;
  $('#linkConvite').textContent = link;
  $('#dlgConvite').showModal();
});

// =====================================================================
// Mestre IA (etapa 2c)
// =====================================================================
let mestre = null;
const pendentes = new Map();   // id do pedido -> { fichaId, pedido, resolver }
let contadorPedido = 0;

// Lista do grupo como o mestre enxerga
const grupoParaIA = () => [...jogadores.values()].map((j) => ({ ...j.ficha, conectado: j.conectado }));
const fichaDoGrupo = (f) => jogadores.get(f.id);

// O que a tela da TV oferece ao mestre IA (veja criarMestre em js/ia/mestre.js)
const ferramentasDaMesa = {
  grupo: grupoParaIA,
  narrar,
  ler: (k, p) => ler(`mestre-rpg:${k}`, p),
  salvar: (k, v) => gravar(`mestre-rpg:${k}`, v),
  anunciar: (r) => anunciarRolagem(r),
  pensando(sim, aviso) {
    estadoPensando = sim ? (aviso || 'O mestre está pensando…') : null;
    atualizarStatusJogo();
  },
  erro(texto, falaOriginal) {
    $('#erroTexto').textContent = texto;
    $('#erroIA').hidden = false;
    $('#erroTentar').onclick = () => { $('#erroIA').hidden = true; mestre?.acao('', falaOriginal); };
  },
  // Pede uma rolagem no celular do jogador e espera a resposta
  pedirAoJogador(f, pedido) {
    return new Promise((resolver) => {
      const id = `p${Date.now().toString(36)}${contadorPedido++}`;
      pendentes.set(id, { fichaId: f.id, nome: f.nome, pedido, resolver });
      const j = fichaDoGrupo(f);
      if (j?.conectado) mesa.enviarPara(j.peerId, { tipo: 'pedido', id, pedido });
      desenharPedidos();
    });
  },
  // Muda PV, espaço de magia ou condição: aqui na TV e no celular
  async comandoFicha(f, comando) {
    const j = fichaDoGrupo(f);
    if (!j) return f;
    aplicarComando(j.ficha, comando);
    desenharGrupo();
    if (j.conectado) mesa.enviarPara(j.peerId, { tipo: 'comando', comando });
    return j.ficha;
  },
  combateMudou: desenharCombate,
  cenaMudou: mostrarAmbiente,
};

// As mesmas regras que o celular usa (dano gasta primeiro os PV temporários)
function aplicarComando(f, c) {
  if (c.acao === 'pv') {
    if (c.delta < 0) {
      let dano = -c.delta;
      const doTemp = Math.min(f.pvTemp || 0, dano);
      f.pvTemp = (f.pvTemp || 0) - doTemp; dano -= doTemp;
      f.pvAtual = Math.max(0, f.pvAtual - dano);
    } else f.pvAtual = Math.min(f.pvMax, f.pvAtual + c.delta);
  } else if (c.acao === 'espaco') {
    const e = (f.espacos || []).find((x) => x.nivel === c.nivel);
    if (e) e.usados = Math.min(e.total, e.usados + 1);
  } else if (c.acao === 'condicao') {
    f.condicoes = (f.condicoes || []).filter((x) => x.toLowerCase() !== String(c.condicao).toLowerCase());
    if (c.ativa) f.condicoes.push(c.condicao);
  }
}

function resolverPedido(id, r) {
  const p = pendentes.get(id);
  if (!p) return;
  pendentes.delete(id);
  desenharPedidos();
  p.resolver({ total: Number(r.total) || 0, natural: r.natural ?? null, detalhe: String(r.detalhe || '') });
}

// Se o celular do jogador cair, dá pra rolar por ele aqui na TV
function rolarAqui(id) {
  const p = pendentes.get(id);
  if (!p) return;
  const r = rolar(p.pedido.expr, { modo: p.pedido.modo || 'normal', critico: !!p.pedido.critico });
  if (!r) return;
  anunciarRolagem({ nome: p.nome, titulo: p.pedido.titulo, total: r.total, detalhe: descrever(r), natural: r.natural });
  mesa?.enviarTodos({ tipo: 'pedido-cancelado', id });
  resolverPedido(id, { total: r.total, natural: r.natural, detalhe: descrever(r) });
}

function desenharPedidos() {
  atualizarStatusJogo();
  $('#painelPedidos').hidden = pendentes.size === 0;
  $('#pedidos').innerHTML = [...pendentes].map(([id, p]) => `
    <li><b>${esc(p.nome)}: ${esc(p.pedido.titulo)}</b>
      <span>${esc(p.pedido.motivo || '')}${p.pedido.modo && p.pedido.modo !== 'normal' ? ` (com ${esc(p.pedido.modo)})` : ''}</span>
      <button class="btn" data-rolar-aqui="${esc(id)}">Rolar aqui na TV</button></li>`).join('');
}
$('#pedidos').addEventListener('click', (e) => {
  const b = e.target.closest('[data-rolar-aqui]');
  if (b) rolarAqui(b.dataset.rolarAqui);
});

function desenharCombate(c) {
  atualizarStatusJogo();
  $('#painelCombate').hidden = !c;
  if (!c) return;
  $('#rodada').textContent = c.ordem.length ? `rodada ${c.rodada}` : 'rolando iniciativa…';
  $('#ordemCombate').innerHTML = (c.ordem.length ? c.ordem : c.inimigos.map((i) => ({ nome: i.nome, lado: 'inimigo', iniciativa: '?' }))).map((o, i) => {
    const ini = o.lado === 'inimigo' ? c.inimigos.find((x) => x.nome === o.nome) : null;
    const jog = o.lado === 'jogador' ? [...jogadores.values()].find((j) => j.ficha.nome === o.nome)?.ficha : null;
    const pv = ini ? `PV ${ini.pv}/${ini.pvMax} · CA ${ini.ca}` : jog ? `PV ${jog.pvAtual}/${jog.pvMax}` : '';
    return `<li class="${o.lado} ${c.ordem.length && i === c.vez ? 'vez' : ''} ${ini && ini.pv <= 0 ? 'derrotado' : ''}">
      <span class="ini">${esc(o.iniciativa)}</span><span class="nome">${esc(o.nome)}</span><small>${esc(pv)}</small></li>`;
  }).join('');
}

// ---------- Linha de status: diz claramente o que a mesa está esperando ----------
let estadoPensando = null;
let ultimoStatus = '';
function atualizarStatusJogo() {
  let texto = ''; let tipo = ''; let alvo = null;
  const c = mestre?.combate();
  if (pendentes.size) {
    const p = [...pendentes.values()];
    const nomes = [...new Set(p.map((x) => x.nome))];
    texto = `🎲 ${nomes.join(' e ')}: role ${p[0].pedido.titulo} no celular`;
    tipo = 'rolar'; alvo = nomes;
  } else if (estadoPensando) {
    texto = estadoPensando; tipo = 'pensando';
  } else if (c?.ordem?.length && c.ordem[c.vez]?.lado === 'jogador') {
    texto = `⚔️ Vez de ${c.ordem[c.vez].nome}: o que você faz?`; tipo = 'vez'; alvo = [c.ordem[c.vez].nome];
  } else if (mestre && diario.some((e) => e.quem === 'mestre')) {
    texto = 'O que vocês fazem? Digam no celular ou escrevam aqui embaixo.'; tipo = 'vez';
  }
  $('#statusJogo').hidden = !texto;
  $('#statusJogo').className = `status-jogo ${tipo}`;
  $('#statusTexto').textContent = texto;
  $('#statusPontos').hidden = tipo !== 'pensando';
  const chave = JSON.stringify([texto, alvo]);
  if (chave !== ultimoStatus) {
    ultimoStatus = chave;
    mesa?.enviarTodos({ tipo: 'status', texto, modo: tipo, alvo });
  }
}

// ---------- Cena: título, cor do ambiente e ilustração gerada ----------
let pedidoImagem = 0;
function trocarImagem(url) {
  const nova = $('#cenaImgNova');
  nova.style.backgroundImage = `url("${url}")`;
  nova.classList.add('mostrar');
  setTimeout(() => {
    $('#cenaImg').style.backgroundImage = `url("${url}")`;
    nova.classList.remove('mostrar');
  }, 2600);
  $('.cena').classList.add('foto');
}
async function mostrarAmbiente(c) {
  $('.cena').dataset.ambiente = c?.ambiente || '';
  $('#tituloCena').hidden = !c?.titulo;
  $('#tituloCena').textContent = c?.titulo || '';
  if (!c) return;
  if (c.url) { trocarImagem(c.url); return; }          // já gerada antes (ao recarregar a página)
  // Enquanto a ilustração não chega, mostra a paisagem desenhada com a cor do ambiente
  mostrarCena(CENA_PADRAO);
  const modo = iaConfig.imagens || 'gratis';
  if (!c.imagem || modo === 'desligado') return;
  const meu = ++pedidoImagem;
  let modoUsado = modo;
  if (modo === 'gemini' && (iaConfig.pagas || 0) >= 40) modoUsado = 'gratis'; // limite de gasto
  try {
    const { url, fonte } = await gerarImagem(c.imagem, { modo: modoUsado, chave: iaConfig.chave });
    if (fonte === 'gemini') { iaConfig.pagas = (iaConfig.pagas || 0) + 1; gravar('mestre-rpg:ia-config', iaConfig); }
    if (meu !== pedidoImagem) return;                   // a cena já mudou de novo
    trocarImagem(url);
    c.url = url;
    if (!gravar('mestre-rpg:ia-cena', c)) { delete c.url; }
  } catch (e) {
    console.warn('Não consegui gerar a imagem da cena:', e.message);
  }
}

// ---------- Jogadores falando com o mestre ----------
function enviarAoMestre(nome, texto) {
  if (!mestre) { abrirConfigIA('Configure o mestre IA para começar a aventura.'); return; }
  registrarJogador(nome, texto);
  mestre.acao(nome, texto);
}

function desenharQuemFala() {
  const sel = $('#quemFala');
  const atual = sel.value;
  const nomes = [...jogadores.values()].map((j) => j.ficha.nome);
  sel.innerHTML = `<option value="">O grupo</option>` + nomes.map((n) => `<option>${esc(n)}</option>`).join('');
  if (nomes.includes(atual)) sel.value = atual;
  else if (nomes.length === 1) sel.value = nomes[0];
}
desenharQuemFala();

$('#formFalar').addEventListener('submit', (e) => {
  e.preventDefault();
  const texto = $('#txtFalar').value.trim();
  if (!texto) return;
  enviarAoMestre($('#quemFala').value || 'O grupo', texto);
  $('#txtFalar').value = '';
});
$('#txtFalar').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#formFalar').requestSubmit(); }
});

// Microfone (reconhecimento de voz do navegador; funciona no Chrome e no Edge)
const Reconhecer = window.SpeechRecognition || window.webkitSpeechRecognition;
if (Reconhecer) {
  $('#btnMic').hidden = false;
  let rec = null;
  $('#btnMic').addEventListener('click', () => {
    if (rec) { rec.stop(); return; }
    rec = new Reconhecer();
    rec.lang = 'pt-BR'; rec.interimResults = true;
    voz.parar();
    $('#btnMic').classList.add('ouvindo');
    rec.onresult = (ev) => { $('#txtFalar').value = [...ev.results].map((r) => r[0].transcript).join(' '); };
    rec.onend = () => { rec = null; $('#btnMic').classList.remove('ouvindo'); };
    rec.start();
  });
}

$('#erroFechar').addEventListener('click', () => { $('#erroIA').hidden = true; });

// ---------- Configuração do mestre IA ----------
let iaConfig = ler('mestre-rpg:ia-config', { chave: '', aventura: 'nova', propria: '', imagens: 'gratis' });

$('#iaAventuras').innerHTML += AVENTURAS.map((a) => `
  <label><input type="radio" name="aventura" value="${a.id}"><b>${esc(a.nome)}</b><small>${esc(a.descricao)}</small></label>`).join('');
$('#iaAventuras').addEventListener('change', () => {
  $('#iaPropria').hidden = $('#formIA').aventura.value !== 'propria';
});

function abrirConfigIA(msg = '') {
  $('#iaChave').value = iaConfig.chave || '';
  $('#formIA').aventura.value = iaConfig.aventura || 'nova';
  $('#iaPropria').value = iaConfig.propria || '';
  $('#formIA').imagens.value = iaConfig.imagens || 'gratis';
  $('#iaVoz').value = iaConfig.voz || 'gemini';
  $('#iaVozGemini').value = iaConfig.vozGemini || 'Charon';
  $('#iaVozGemini').disabled = $('#iaVoz').value !== 'gemini';
  $('#iaPropria').hidden = iaConfig.aventura !== 'propria';
  $('#iaMsg').textContent = msg;
  $('#iaContinuar').hidden = !(ler('mestre-rpg:ia-historico', []).length && iaConfig.modelo);
  if (!$('#dlgIA').open) $('#dlgIA').showModal();
}
$('#btnIA').addEventListener('click', () => abrirConfigIA());
$('#iaVozGemini').innerHTML = VOZES_GEMINI.map((v) => `<option value="${v.id}">${esc(v.nome)}</option>`).join('');
$('#iaVoz').addEventListener('change', () => { $('#iaVozGemini').disabled = $('#iaVoz').value !== 'gemini'; });
$('#iaTestarVoz').addEventListener('click', async () => {
  const motor = $('#iaVoz').value;
  if (motor === 'desligada') return;
  const chave = $('#iaChave').value.trim();
  if (motor === 'gemini' && !chave) { $('#iaMsg').textContent = 'Cole a chave da IA para testar a voz do Gemini.'; return; }
  $('#iaMsg').textContent = 'Gerando a voz…';
  try {
    await voz.testar({ motor, chave, vozGemini: $('#iaVozGemini').value });
    $('#iaMsg').textContent = '';
  } catch (e) {
    $('#iaMsg').textContent = e.status === 429 ? 'O limite grátis da voz do Gemini acabou por hoje. A voz do navegador continua funcionando.' : `Não consegui gerar a voz do Gemini (${e.message}).`;
  }
});
$('#iaCancelar').addEventListener('click', () => $('#dlgIA').close());

async function prepararMestre() {
  const chave = $('#iaChave').value.trim();
  const aventura = $('#formIA').aventura.value;
  const propria = $('#iaPropria').value.trim();
  if (!chave) { $('#iaMsg').textContent = 'Cole a chave da IA.'; return null; }
  if (aventura === 'propria' && propria.length < 15) { $('#iaMsg').textContent = 'Descreva a aventura em pelo menos uma frase.'; return null; }
  $('#iaMsg').textContent = 'Conferindo a chave…';
  try {
    // Só pergunta os modelos de novo se a chave mudou
    const modelos = chave === iaConfig.chave && iaConfig.modelo ? iaConfig : await escolherModelo(chave);
    iaConfig = { ...iaConfig, chave, aventura, propria, imagens: $('#formIA').imagens.value || 'gratis', voz: $('#iaVoz').value, vozGemini: $('#iaVozGemini').value, modelo: modelos.modelo, reserva: modelos.reserva };
    gravar('mestre-rpg:ia-config', iaConfig);
  } catch (e) {
    $('#iaMsg').textContent = e.amigavel || `Não consegui usar essa chave: ${e.message}`;
    return null;
  }
  const textoAventura = aventura === 'propria' ? `Aventura pedida pelo grupo: ${propria}\nDesenvolva os detalhes (NPCs, cenas, segredos) e guarde com anotar.` : AVENTURAS.find((a) => a.id === aventura).texto;
  const config = { chave, modelo: iaConfig.modelo, reserva: iaConfig.reserva, aventura: textoAventura };
  if (mestre) mestre.atualizarConfig(config);
  else mestre = criarMestre(ferramentasDaMesa, config);
  $('#dlgIA').close();
  return mestre;
}

$('#formIA').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (ler('mestre-rpg:ia-historico', []).length && !confirm('Começar uma aventura nova apaga a aventura salva. Continuar?')) return;
  const m = await prepararMestre();
  if (!m) return;
  if (!jogadores.size && !confirm('Ninguém entrou na mesa ainda. Começar mesmo assim? (os jogadores podem entrar depois)')) return;
  diario = []; guardarDiario();
  iaConfig.pagas = 0; gravar('mestre-rpg:ia-config', iaConfig);
  $('#narracao').innerHTML = '';
  m.comecar();
});
$('#iaContinuar').addEventListener('click', async () => {
  const m = await prepararMestre();
  if (m) m.retomar();
});

// Ao abrir a tela: se já existe configuração, deixa o mestre pronto
if (iaConfig.chave && iaConfig.modelo) {
  const av = iaConfig.aventura === 'propria' ? `Aventura pedida pelo grupo: ${iaConfig.propria}` : (AVENTURAS.find((a) => a.id === iaConfig.aventura) || AVENTURAS[0]).texto;
  mestre = criarMestre(ferramentasDaMesa, { chave: iaConfig.chave, modelo: iaConfig.modelo, reserva: iaConfig.reserva, aventura: av });
  desenharCombate(mestre.combate());
  mostrarAmbiente(mestre.cena());
} else {
  setTimeout(() => abrirConfigIA(), 300);
}

// Começa!
atualizarStatusJogo();
abrirMesa();
