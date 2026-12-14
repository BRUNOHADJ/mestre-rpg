// =====================================================================
// Conexão entre o PC da mesa e os celulares dos jogadores.
// ---------------------------------------------------------------------
// Usa PeerJS (WebRTC): os aparelhos conversam DIRETO entre si, sem um
// servidor nosso no meio. Um servidor público e gratuito do PeerJS só
// ajuda os dois a se "acharem" pelo código da mesa (ex.: KXQT).
//
// Mensagens são objetos simples, sempre com um "tipo":
//   celular -> mesa:  { tipo: 'ficha', ficha }      resumo da ficha
//                     { tipo: 'rolagem', ... }      resultado de dado
//   mesa -> celular:  { tipo: 'narracao', texto }   o que o mestre narrou
// =====================================================================

const PREFIXO = 'mestre-rpg-mesa-';
const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sem I e O, pra não confundir com 1 e 0

// ---------------------------------------------------------------------
// Servidores de "ponte" (STUN/TURN).
// Quando o celular está no 4G/5G ou numa rede que bloqueia conexão direta,
// os aparelhos não conseguem se falar sozinhos. Um servidor TURN repassa
// as mensagens. Usamos o do PeerJS e o Open Relay (grátis, metered.ca), que
// funciona até pela porta 443 (a mesma dos sites), difícil de bloquear.
// O Open Relay pede uma senha temporária feita com HMAC (padrão "TURN REST").
// ---------------------------------------------------------------------
async function credencialOpenRelay() {
  const usuario = String(Math.floor(Date.now() / 1000) + 24 * 3600); // vale por 24 h
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode('openrelayprojectsecret'),
    { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const assinatura = await crypto.subtle.sign('HMAC', chave, new TextEncoder().encode(usuario));
  const senha = btoa(String.fromCharCode(...new Uint8Array(assinatura)));
  return { usuario, senha };
}

async function servidoresIce() {
  const lista = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
  ];
  try {
    const { usuario, senha } = await credencialOpenRelay();
    lista.push({
      urls: [
        'turn:staticauth.openrelay.metered.ca:80',
        'turn:staticauth.openrelay.metered.ca:80?transport=tcp',
        'turn:staticauth.openrelay.metered.ca:443',
        'turns:staticauth.openrelay.metered.ca:443?transport=tcp',
      ],
      username: usuario, credential: senha,
    });
  } catch (e) { /* sem crypto.subtle (site sem https): segue sem o Open Relay */ }
  return lista;
}

// Opções do PeerJS. Permite usar um servidor PeerJS próprio (usado nos testes).
async function opcoesPeer() {
  const config = { iceServers: await servidoresIce() };
  try {
    const s = localStorage.getItem('mestre-rpg:peer-servidor');
    if (s) {
      const [host, port] = s.split(':');
      return { host, port: Number(port), path: '/', secure: false, debug: 0, config };
    }
  } catch (e) { /* sem armazenamento */ }
  return { debug: 0, config };
}

// ---------------------------------------------------------------------
// Caminho 2: "correio" MQTT (para quando a conexão direta não funciona).
// ---------------------------------------------------------------------
// Alguns Wi-Fi e operadoras bloqueiam a conexão direta entre aparelhos.
// Nesse caso as mensagens passam por um servidor público e grátis de MQTT
// (um "correio": cada um assina a sua caixa e o servidor entrega).
// Funciona em qualquer rede, porque usa a porta dos sites (WebSocket seguro).
// A mesa fica escutando em todos os servidores da lista; o celular usa o
// primeiro que responder.
function servidoresMqtt() {
  try {
    const s = localStorage.getItem('mestre-rpg:mqtt-servidor');
    if (s) return [s];
  } catch (e) { /* sem armazenamento */ }
  return ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
}
const topico = (codigo) => `mestre-rpg/v1/${codigo}`;
const idAleatorio = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');

function abrirMqtt(url) {
  if (!window.mqtt) return null;
  return window.mqtt.connect(url, { clientId: `mrpg_${idAleatorio()}`, reconnectPeriod: 4000, connectTimeout: 8000, clean: true });
}

// Lado da mesa: escuta todos os servidores
function mesaMqtt(codigo, { novaConexao, mensagem }) {
  const base = topico(codigo);
  const clientes = servidoresMqtt().map((url) => {
    const c = abrirMqtt(url);
    if (!c) return null;
    c.on('connect', () => c.subscribe(`${base}/mesa`, { qos: 1 }));
    c.on('message', (_t, bruto) => {
      let pacote; try { pacote = JSON.parse(bruto.toString()); } catch (e) { return; }
      if (!pacote?.de) return;
      const id = `mq:${pacote.de}`;
      novaConexao(id, (msg) => c.publish(`${base}/para/${pacote.de}`, JSON.stringify(msg), { qos: 1 }));
      if (pacote.msg && pacote.msg.tipo !== '_ola') mensagem(id, pacote.msg);
    });
    c.on('error', () => { /* tenta de novo sozinho */ });
    return c;
  }).filter(Boolean);
  return { fechar() { clientes.forEach((c) => c.end(true)); } };
}

// Lado do celular: tenta os servidores um por um
function celularMqtt(codigo, { aoAbrir, aoMensagem, aoFalha, aoSemResposta }) {
  const base = topico(codigo);
  const meuId = idAleatorio();
  const lista = servidoresMqtt();
  let cliente = null; let aberto = false; let fim = false; let i = 0;
  let timerOla = 0; let respondeu = false;

  function tentar() {
    if (fim) return;
    if (i >= lista.length) { aoFalha?.(); i = 0; setTimeout(tentar, 5000); return; }
    const c = abrirMqtt(lista[i]);
    if (!c) { aoFalha?.(); return; }
    cliente = c;
    let desistiu = false;
    const proximo = () => { if (desistiu || aberto) return; desistiu = true; c.end(true); i++; tentar(); };
    const relogio = setTimeout(proximo, 10000);
    c.on('connect', () => {
      c.subscribe(`${base}/para/${meuId}`, { qos: 1 }, () => {
        // Diz "olá" até a mesa responder (a mesa responde com "bemvindo")
        // Servidor ok, mas ninguém respondeu em 15 s: o código deve estar errado (ou a mesa fechada)
        setTimeout(() => { if (!respondeu && !fim && cliente === c) aoSemResposta?.(); }, 15000);
        const ola = () => { if (!respondeu && !fim) { c.publish(`${base}/mesa`, JSON.stringify({ de: meuId, msg: { tipo: '_ola' } }), { qos: 1 }); timerOla = setTimeout(ola, 3000); } };
        ola();
      });
    });
    c.on('message', (_t, bruto) => {
      let msg; try { msg = JSON.parse(bruto.toString()); } catch (e) { return; }
      if (!respondeu) { respondeu = true; aberto = true; clearTimeout(relogio); clearTimeout(timerOla); aoAbrir?.(); }
      aoMensagem?.(msg);
    });
    c.on('error', () => { if (!aberto) proximo(); });
  }
  tentar();

  return {
    enviar(msg) { if (aberto && cliente?.connected) { cliente.publish(`${base}/mesa`, JSON.stringify({ de: meuId, msg }), { qos: 1 }); return true; } return false; },
    conectado: () => aberto && !!cliente?.connected,
    sair() { fim = true; clearTimeout(timerOla); try { cliente?.end(true); } catch (e) { /* ok */ } },
  };
}

export function gerarCodigo() {
  const buf = new Uint32Array(4);
  crypto.getRandomValues(buf);
  return Array.from(buf, (n) => LETRAS[n % LETRAS.length]).join('');
}

export function codigoValido(c) {
  return /^[A-Z]{4}$/.test(String(c || '').toUpperCase());
}

// ---------------------------------------------------------------------
// Lado da MESA (PC/TV): cria a sala e espera os celulares.
// ---------------------------------------------------------------------
export function criarMesa(codigo, { aoAbrir, aoConectar, aoMensagem, aoSair, aoErro }) {
  const conexoes = new Map(); // id do celular -> conexão (PeerJS ou MQTT)
  let peer = null;
  let fechada = false;
  opcoesPeer().then((op) => { if (!fechada) ligar(new Peer(PREFIXO + codigo, op)); });

  // Caminho 2: os celulares que não conseguem conexão direta chegam pelo MQTT.
  // Cada um vira uma "conexão" igual às outras, com open e send.
  const ultimoSinal = new Map();
  const correio = mesaMqtt(codigo, {
    novaConexao(id, enviar) {
      ultimoSinal.set(id, Date.now());
      if (conexoes.has(id)) return;
      conexoes.set(id, { open: true, send: enviar, mqtt: true });
      aoConectar?.(id);
    },
    mensagem(id, msg) {
      ultimoSinal.set(id, Date.now());
      if (msg?.tipo === 'tchau') setTimeout(() => { if (conexoes.delete(id)) aoSair?.(id); }, 500);
      aoMensagem?.(id, msg);
    },
  });
  // MQTT não avisa quando o celular some: 30 s sem sinal = saiu
  const vigia = setInterval(() => {
    for (const [id, t] of ultimoSinal) {
      if (Date.now() - t > 30000 && conexoes.get(id)?.mqtt) { conexoes.delete(id); ultimoSinal.delete(id); aoSair?.(id); }
    }
  }, 5000);

  function ligar(p) {
  peer = p;
  peer.on('open', () => aoAbrir?.(codigo));
  peer.on('connection', (conn) => {
    conn.on('open', () => { conexoes.set(conn.peer, conn); aoConectar?.(conn.peer); });
    conn.on('data', (msg) => aoMensagem?.(conn.peer, msg));
    conn.on('close', () => { conexoes.delete(conn.peer); aoSair?.(conn.peer); });
    conn.on('error', () => { conexoes.delete(conn.peer); aoSair?.(conn.peer); });
  });
  // Se a internet piscar, tenta voltar sozinho
  peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => peer.reconnect(), 2000); });
  peer.on('error', (e) => aoErro?.(e.type === 'unavailable-id' ? 'codigo-em-uso' : e.type, e));
  }

  return {
    enviarTodos(msg) { for (const c of conexoes.values()) if (c.open) c.send(msg); },
    enviarPara(id, msg) { const c = conexoes.get(id); if (c?.open) c.send(msg); },
    quantos: () => conexoes.size,
    fechar() { fechada = true; clearInterval(vigia); correio.fechar(); peer?.destroy(); },
  };
}

// ---------------------------------------------------------------------
// Lado do CELULAR: entra na mesa pelo código.
// Se a conexão cair, tenta reconectar sozinho a cada poucos segundos.
// ---------------------------------------------------------------------
function entrarDireto(codigo, { aoAbrir, aoMensagem, aoFechar, aoErro, aoDemora }) {
  let peer = null;
  let conn = null;
  let saiu = false;
  let tentativas = 0;
  let relogio = 0;

  async function conectar() {
    if (saiu) return;
    const op = await opcoesPeer();
    if (saiu) return;
    peer = new Peer(undefined, op);
    // Se em 20 s não abrir, a rede provavelmente está bloqueando: tenta de novo
    clearTimeout(relogio);
    relogio = setTimeout(() => { if (!conn?.open) { aoDemora?.(tentativas + 1); tentarDeNovo(); } }, 20000);
    peer.on('open', () => {
      conn = peer.connect(PREFIXO + codigo, { reliable: true });
      conn.on('open', () => { clearTimeout(relogio); tentativas = 0; aoAbrir?.(); });
      conn.on('error', () => tentarDeNovo());
      conn.on('data', (msg) => aoMensagem?.(msg));
      conn.on('close', () => { aoFechar?.(); tentarDeNovo(); });
    });
    peer.on('error', (e) => {
      if (e.type === 'peer-unavailable' && tentativas === 0) aoErro?.('mesa-nao-encontrada');
      tentarDeNovo();
    });
  }
  function tentarDeNovo() {
    if (saiu) return;
    try { peer?.destroy(); } catch (e) { /* já fechado */ }
    tentativas++;
    if (tentativas > 20) { aoErro?.('desistiu'); return; }
    setTimeout(conectar, Math.min(10000, 1500 * tentativas));
  }
  conectar();

  return {
    enviar(msg) { if (conn?.open) { conn.send(msg); return true; } return false; },
    conectado: () => !!conn?.open,
    sair() { saiu = true; clearTimeout(relogio); try { peer?.destroy(); } catch (e) { /* ok */ } },
  };
}

// ---------------------------------------------------------------------
// Entrar na mesa: tenta a conexão direta (mais rápida). Se em 8 s não der,
// usa o caminho do MQTT, que funciona em qualquer rede.
// ---------------------------------------------------------------------
export function entrarNaMesa(codigo, { aoAbrir, aoMensagem, aoFechar, aoErro, aoDemora }) {
  let atual = null;      // a conexão que está valendo
  let saiu = false;
  let usandoCorreio = false;

  function irParaCorreio() {
    if (saiu || usandoCorreio) return;
    usandoCorreio = true;
    try { atual?.sair(); } catch (e) { /* ok */ }
    let falhas = 0;
    atual = celularMqtt(codigo, {
      aoAbrir,
      aoMensagem,
      aoFalha: () => { falhas++; aoDemora?.(falhas + 1); },
      aoSemResposta: () => aoErro?.('mesa-nao-encontrada'),
    });
  }

  atual = entrarDireto(codigo, {
    aoAbrir: () => { clearTimeout(relogio); aoAbrir?.(); },
    aoMensagem,
    aoFechar,
    aoErro: (tipo) => {
      // Mesa não encontrada pela conexão direta pode ser só o servidor do PeerJS fora do ar:
      // tenta o correio antes de desistir
      if (tipo === 'mesa-nao-encontrada' || tipo === 'desistiu') irParaCorreio();
      else aoErro?.(tipo);
    },
    aoDemora: () => irParaCorreio(),
  });
  const relogio = setTimeout(() => { if (!atual.conectado()) irParaCorreio(); }, 8000);

  return {
    enviar: (msg) => atual?.enviar(msg) || false,
    conectado: () => !!atual?.conectado(),
    sair() { saiu = true; clearTimeout(relogio); atual?.sair(); },
    caminho: () => (usandoCorreio ? 'correio' : 'direto'),
  };
}
