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

// Permite usar um servidor PeerJS próprio (usado nos testes).
function opcoesPeer() {
  try {
    const s = localStorage.getItem('mestre-rpg:peer-servidor');
    if (s) {
      const [host, port] = s.split(':');
      return { host, port: Number(port), path: '/', secure: false, debug: 0 };
    }
  } catch (e) { /* sem armazenamento */ }
  return { debug: 0 };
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
  const peer = new Peer(PREFIXO + codigo, opcoesPeer());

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

  return {
    enviarTodos(msg) { for (const c of conexoes.values()) if (c.open) c.send(msg); },
    enviarPara(id, msg) { const c = conexoes.get(id); if (c?.open) c.send(msg); },
    quantos: () => conexoes.size,
    fechar() { peer.destroy(); },
  };
}

// ---------------------------------------------------------------------
// Lado do CELULAR: entra na mesa pelo código.
// Se a conexão cair, tenta reconectar sozinho a cada poucos segundos.
// ---------------------------------------------------------------------
export function entrarNaMesa(codigo, { aoAbrir, aoMensagem, aoFechar, aoErro }) {
  let peer = null;
  let conn = null;
  let saiu = false;
  let tentativas = 0;

  function conectar() {
    if (saiu) return;
    peer = new Peer(undefined, opcoesPeer());
    peer.on('open', () => {
      conn = peer.connect(PREFIXO + codigo, { reliable: true });
      conn.on('open', () => { tentativas = 0; aoAbrir?.(); });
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
    sair() { saiu = true; try { peer?.destroy(); } catch (e) { /* ok */ } },
  };
}
