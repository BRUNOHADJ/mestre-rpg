// =====================================================================
// voz.js: a voz do narrador.
// ---------------------------------------------------------------------
// Dois motores:
//  - 'gemini': voz de IA do Google (bem mais natural). Plano grátis com
//    limite por dia; quando o limite acaba, cai sozinha para a do navegador.
//  - 'navegador': voz que já vem no Windows/Android/Chrome (grátis, robótica).
// As falas entram numa FILA e tocam na ordem. Enquanto toca, a frase da vez
// acende na tela (legenda).
// =====================================================================

export const VOZES_GEMINI = [
  { id: 'Charon', nome: 'Charon: grave e calma (narrador clássico)' },
  { id: 'Algenib', nome: 'Algenib: rouca, de taverna' },
  { id: 'Gacrux', nome: 'Gacrux: madura, de sábio' },
  { id: 'Orus', nome: 'Orus: firme' },
  { id: 'Fenrir', nome: 'Fenrir: animada, de aventura' },
  { id: 'Kore', nome: 'Kore: feminina, firme' },
  { id: 'Aoede', nome: 'Aoede: feminina, leve' },
  { id: 'Sulafat', nome: 'Sulafat: feminina, calorosa' },
];
// Vozes para NPCs (escolhida pelo nome do NPC, então ele sempre soa igual)
const VOZES_NPC = ['Puck', 'Kore', 'Fenrir', 'Leda', 'Algenib', 'Umbriel', 'Achird', 'Zephyr', 'Iapetus', 'Despina'];

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
const hash = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

export function criarVoz({ config, aoAviso }) {
  // config(): { motor: 'gemini'|'navegador'|'desligada', vozGemini, chave }
  const fila = [];
  let tocando = false;
  let ctx = null;
  let fonteAtual = null;
  let modelos = null;          // modelos de voz disponíveis para a chave
  let geminiCansou = 0;        // quando o limite grátis acabou, espera um tempo antes de tentar de novo
  let geracao = 0;             // muda quando paramos tudo (descarta o que estava na fila)

  // O navegador só deixa tocar som depois de um clique na página
  const destravar = () => {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  };
  window.addEventListener('pointerdown', destravar, { capture: true });
  window.addEventListener('keydown', destravar, { capture: true });

  // ---------------- Gemini ----------------
  async function escolherModelos(chave) {
    if (modelos) return modelos;
    const r = await fetch(`${BASE}/models?pageSize=200`, { headers: { 'x-goog-api-key': chave } });
    if (!r.ok) throw new Error(`modelos: ${r.status}`);
    const { models = [] } = await r.json();
    const v = (n) => parseFloat((n.match(/gemini-([\d.]+)/) || [])[1] || 0);
    modelos = models.map((m) => m.name.replace(/^models\//, '')).filter((n) => /tts/.test(n))
      .sort((a, b) => (/lite/.test(a) - /lite/.test(b)) || (v(b) - v(a)) || (/preview/.test(a) - /preview/.test(b)));
    if (!modelos.length) throw new Error('nenhum modelo de voz');
    return modelos;
  }

  // Monta o pedido: narrador sozinho, ou narrador + 1 NPC (o Gemini aceita até 2 vozes)
  function montarPedido(pedacos, vozNarrador) {
    const npcs = [...new Set(pedacos.filter((p) => p.npc).map((p) => p.npc))];
    const instrucao = 'Leia em português do Brasil, como o narrador de uma mesa de RPG de fantasia: ritmo calmo, pausas dramáticas, voz envolvente.';
    if (npcs.length === 1) {
      const npc = npcs[0].replace(/[^\wÀ-ÿ]/g, '') || 'Personagem';
      let vozNpc = VOZES_NPC[hash(npcs[0]) % VOZES_NPC.length];
      if (vozNpc === vozNarrador) vozNpc = VOZES_NPC[(hash(npcs[0]) + 1) % VOZES_NPC.length];
      const texto = pedacos.map((p) => (p.npc ? `${npc}: ${p.t}` : `Narrador: ${p.t}`)).join('\n');
      return {
        texto: `${instrucao} ${npc} é um personagem da história e fala com emoção.\n${texto}`,
        speechConfig: { multiSpeakerVoiceConfig: { speakerVoiceConfigs: [
          { speaker: 'Narrador', voiceConfig: { prebuiltVoiceConfig: { voiceName: vozNarrador } } },
          { speaker: npc, voiceConfig: { prebuiltVoiceConfig: { voiceName: vozNpc } } },
        ] } },
      };
    }
    const texto = pedacos.map((p) => (p.npc ? `${p.npc} diz: "${p.t}"` : p.t)).join(' ');
    return { texto: `${instrucao}\n${texto}`, speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: vozNarrador } } } };
  }

  async function gerarGemini(pedacos, cfg) {
    const lista = await escolherModelos(cfg.chave);
    const { texto, speechConfig } = montarPedido(pedacos, cfg.vozGemini || 'Charon');
    let ultimoErro = null;
    for (const modelo of lista.slice(0, 3)) {
      const r = await fetch(`${BASE}/models/${modelo}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.chave },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: texto }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig } }),
      });
      if (!r.ok) { ultimoErro = Object.assign(new Error(`voz: ${r.status}`), { status: r.status }); continue; }
      const dados = await r.json();
      const parte = dados.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      if (!parte) { ultimoErro = new Error('voz: sem áudio'); continue; }
      return pcmParaBuffer(parte.inlineData.data, parte.inlineData.mimeType);
    }
    throw ultimoErro || new Error('voz falhou');
  }

  // O Gemini devolve áudio "cru" (PCM 16 bits, 24 kHz). Convertemos para o formato do navegador.
  function pcmParaBuffer(base64, mime = '') {
    destravar();
    const taxa = parseInt((mime.match(/rate=(\d+)/) || [])[1], 10) || 24000;
    const bin = atob(base64);
    const n = bin.length >> 1;
    const buf = ctx.createBuffer(1, n, taxa);
    const canal = buf.getChannelData(0);
    for (let i = 0; i < n; i++) {
      let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
      if (v >= 32768) v -= 65536;
      canal[i] = v / 32768;
    }
    return buf;
  }

  // Toca o áudio e acende as frases proporcionalmente ao tamanho de cada uma
  function tocarBuffer(buf, pedacos, legenda) {
    return new Promise((pronto) => {
      destravar();
      const fonte = ctx.createBufferSource();
      fonte.buffer = buf;
      fonte.connect(ctx.destination);
      fonteAtual = fonte;
      const total = pedacos.reduce((s, p) => s + p.t.length, 0) || 1;
      let acumulado = 0;
      const marcas = pedacos.map((p) => { const ini = acumulado; acumulado += p.t.length; return (ini / total) * buf.duration * 1000; });
      const timers = marcas.map((ms, i) => setTimeout(() => legenda.frase(i), ms));
      fonte.onended = () => { timers.forEach(clearTimeout); fonteAtual = null; legenda.fim(); pronto(); };
      legenda.frase(0);
      fonte.start();
    });
  }

  // ---------------- Navegador ----------------
  function vozesPt() { return 'speechSynthesis' in window ? speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith('pt')) : []; }
  function falarNavegador(pedacos, legenda) {
    return new Promise((pronto) => {
      if (!('speechSynthesis' in window)) { legenda.fim(); pronto(); return; }
      const vozes = vozesPt();
      const narrador = vozes.find((v) => /br/i.test(v.lang)) || vozes[0];
      let terminou = false;
      const acabar = () => { if (!terminou) { terminou = true; legenda.fim(); pronto(); } };
      pedacos.forEach((p, i) => {
        const fala = new SpeechSynthesisUtterance(p.t);
        fala.lang = 'pt-BR';
        if (p.npc) {
          const h = hash(p.npc);
          fala.voice = vozes.length > 1 ? vozes[h % vozes.length] : narrador;
          fala.pitch = 0.6 + (h % 9) / 10; fala.rate = 0.9 + ((h >> 4) % 4) / 20;
        } else { if (narrador) fala.voice = narrador; fala.rate = 0.95; }
        fala.onstart = () => legenda.frase(i);
        if (i === pedacos.length - 1) fala.onend = acabar;
        fala.onerror = acabar;
        speechSynthesis.speak(fala);
      });
      // Segurança: se a voz travar, segue a fila
      setTimeout(acabar, 5000 + pedacos.reduce((s, p) => s + p.t.length, 0) * 110);
    });
  }

  // ---------------- Fila ----------------
  async function processar() {
    if (tocando) return;
    tocando = true;
    while (fila.length) {
      const item = fila[0];
      const minhaGeracao = geracao;
      let buf = null;
      if (item.audio) { try { buf = await item.audio; } catch (e) { buf = null; } }
      if (minhaGeracao !== geracao) break;
      fila.shift();
      if (buf) await tocarBuffer(buf, item.pedacos, item.legenda);
      else if (config().motor !== 'desligada') await falarNavegador(item.pedacos, item.legenda);
      else item.legenda.fim();
    }
    tocando = false;
  }

  return {
    // Põe uma narração na fila. `legenda` = { frase(i), fim() }
    falar(pedacos, legenda) {
      const cfg = config();
      if (cfg.motor === 'desligada' || !pedacos.length) { legenda.fim(); return; }
      const item = { pedacos, legenda, audio: null };
      if (cfg.motor === 'gemini' && cfg.chave && Date.now() > geminiCansou) {
        // Já começa a gerar o áudio agora, enquanto a fala anterior ainda toca
        item.audio = gerarGemini(pedacos, cfg).catch((e) => {
          console.warn('Voz do Gemini falhou, usando a do navegador:', e.message);
          if (e.status === 429) { geminiCansou = Date.now() + 10 * 60 * 1000; aoAviso?.('O limite grátis da voz do Gemini acabou por agora. Usando a voz do navegador por 10 minutos.'); }
          throw e;
        });
      }
      fila.push(item);
      processar();
    },
    // Para tudo (botão de voz desligado, microfone ligado)
    parar() {
      geracao++;
      fila.splice(0).forEach((i) => i.legenda.fim());
      try { fonteAtual?.stop(); } catch (e) { /* já parou */ }
      if ('speechSynthesis' in window) speechSynthesis.cancel();
      tocando = false;
    },
    // Botão "Testar voz"
    testar(cfg) {
      const pedacos = [{ t: 'Saudações, aventureiros. A neve cai sobre a vila, e algo se move entre os pinheiros. O que vocês fazem?' }];
      if (cfg.motor === 'gemini' && cfg.chave) {
        return gerarGemini(pedacos, cfg).then((buf) => tocarBuffer(buf, pedacos, { frase() {}, fim() {} }));
      }
      return falarNavegador(pedacos, { frase() {}, fim() {} });
    },
    ocupada: () => tocando || fila.length > 0,
  };
}
