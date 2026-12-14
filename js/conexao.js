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
  const conexoes = new Map(); // id do celular -> conexão
  let peer = null;
  let fechada = false;
  opcoesPeer().then((op) => { if (!fechada) ligar(new Peer(PREFIXO + codigo, op)); });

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
    fechar() { fechada = true; peer?.destroy(); },
  };
}

// ---------------------------------------------------------------------
// Lado do CELULAR: entra na mesa pelo código.
// Se a conexão cair, tenta reconectar sozinho a cada poucos segundos.
// ---------------------------------------------------------------------
export function entrarNaMesa(codigo, { aoAbrir, aoMensagem, aoFechar, aoErro, aoDemora }) {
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
