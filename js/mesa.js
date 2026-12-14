// =====================================================================
// mesa.js: a tela do PC/TV.
// - Cria a mesa (código + QR code) e recebe os celulares
// - Mostra a cena (imagem animada) e a narração em letra grande
// - Mostra os cartões do grupo (vida, CA, condições) em tempo real
// - Anuncia as rolagens dos jogadores na tela
// - Lê a narração em voz alta (voz grátis do navegador)
// =====================================================================
import { criarMesa, gerarCodigo } from './conexao.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ler = (k, padrao) => { try { const v = localStorage.getItem(k); return v === null ? padrao : JSON.parse(v); } catch (e) { return padrao; } };
const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };

// ---------- Estado ----------
let codigo = ler('mestre-rpg:mesa-codigo', null) || gerarCodigo();
let vozLigada = ler('mestre-rpg:mesa-voz', true);
const jogadores = new Map();   // fichaId -> { ficha, peerId, conectado }
const peerParaFicha = new Map();
let narracoes = ler('mestre-rpg:mesa-narracoes', []);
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

function mostrarCena(url) { $('#cenaImg').style.backgroundImage = `url("${url}")`; }
mostrarCena(ler('mestre-rpg:mesa-cena', null) || CENA_PADRAO);

// ---------- Conexão ----------
function abrirMesa() {
  $('#codigo').textContent = codigo;
  mesa = criarMesa(codigo, {
    aoAbrir: () => { gravar('mestre-rpg:mesa-codigo', codigo); atualizarStatus(); },
    aoConectar: (peerId) => {
      // Manda as narrações recentes pra quem acabou de chegar
      mesa.enviarPara(peerId, { tipo: 'bemvindo', codigo, narracoes: narracoes.slice(-3) });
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
    peerParaFicha.set(peerId, msg.ficha.id);
    jogadores.set(msg.ficha.id, { ficha: msg.ficha, peerId, conectado: true, visto: Date.now() });
    desenharGrupo();
  }
  if (msg.tipo === 'rolagem') anunciarRolagem(msg);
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
function desenharNarracao(nova = false) {
  if (!narracoes.length) return;
  const ultimas = narracoes.slice(-2);
  $('#narracao').innerHTML = ultimas.map((t, i) =>
    `<p class="${nova && i === ultimas.length - 1 ? 'fala-nova' : ''}" style="${i < ultimas.length - 1 ? 'opacity:.55' : ''}">${esc(t)}</p>`).join('');
  $('#narracao').scrollTop = $('#narracao').scrollHeight;
}
desenharNarracao();

function falar(texto) {
  if (!vozLigada || !('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const fala = new SpeechSynthesisUtterance(texto);
  fala.lang = 'pt-BR';
  const voz = speechSynthesis.getVoices().find((v) => v.lang?.toLowerCase().startsWith('pt'));
  if (voz) fala.voice = voz;
  fala.rate = 0.95;
  speechSynthesis.speak(fala);
}

$('#formNarrar').addEventListener('submit', (e) => {
  e.preventDefault();
  const texto = $('#txtNarrar').value.trim();
  if (!texto) return;
  narracoes.push(texto);
  narracoes = narracoes.slice(-30);
  gravar('mestre-rpg:mesa-narracoes', narracoes);
  desenharNarracao(true);
  falar(texto);
  mesa?.enviarTodos({ tipo: 'narracao', texto });
  $('#txtNarrar').value = '';
});
// Ctrl+Enter também narra
$('#txtNarrar').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('#formNarrar').requestSubmit();
});

// ---------- Botões do topo ----------
function atualizarBotaoVoz() {
  $('#btnVoz').textContent = vozLigada ? 'Voz: ligada' : 'Voz: desligada';
  $('#btnVoz').setAttribute('aria-pressed', String(vozLigada));
}
atualizarBotaoVoz();
$('#btnVoz').addEventListener('click', () => {
  vozLigada = !vozLigada;
  gravar('mestre-rpg:mesa-voz', vozLigada);
  if (!vozLigada) speechSynthesis?.cancel();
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

// Começa!
abrirMesa();
