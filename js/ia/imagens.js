// =====================================================================
// imagens.js: gera a imagem de cada cena.
// ---------------------------------------------------------------------
// Dois jeitos:
//  - 'gratis': Pollinations (sem chave, sem custo). Limite: 1 imagem a
//    cada ~45 s por internet. Como só gera quando a cena muda, basta.
//  - 'gemini': Gemini Flash Image ("Nano Banana"). Precisa de faturamento
//    ativo no Google (cerca de US$ 0,04 ≈ R$ 0,25 por imagem). Se falhar,
//    cai sozinho para o modo grátis.
// =====================================================================

const ESTILO = 'fantasy tabletop RPG scene, cinematic wide shot, dramatic lighting, detailed digital painting, rich colors, no text, no letters, no watermark';

// Espera a imagem carregar de verdade (ou desiste depois de um tempo)
function carregar(url, ms = 90000) {
  return new Promise((ok, falha) => {
    const img = new Image();
    const t = setTimeout(() => { img.src = ''; falha(new Error('demorou demais')); }, ms);
    img.onload = () => { clearTimeout(t); ok(url); };
    img.onerror = () => { clearTimeout(t); falha(new Error('não carregou')); };
    img.src = url;
  });
}

async function pollinations(descricao) {
  const prompt = encodeURIComponent(`${descricao}. ${ESTILO}`.slice(0, 900));
  const semente = Math.floor(Math.random() * 1e6);
  // 1024 x 576 = formato de TV (16:9) dentro do tamanho máximo grátis
  const url = `https://image.pollinations.ai/prompt/${prompt}?width=1024&height=576&nologo=true&seed=${semente}&referrer=mestre-rpg`;
  return carregar(url);
}

let modeloImagem = null;
async function gemini(descricao, chave) {
  const BASE = 'https://generativelanguage.googleapis.com/v1beta';
  if (!modeloImagem) {
    const r = await fetch(`${BASE}/models?pageSize=200`, { headers: { 'x-goog-api-key': chave } });
    const { models = [] } = await r.json();
    const nomes = models.map((m) => m.name.replace(/^models\//, '')).filter((n) => /flash-image/.test(n));
    // Prefere a versão mais nova
    nomes.sort((a, b) => parseFloat((b.match(/gemini-([\d.]+)/) || [])[1] || 0) - parseFloat((a.match(/gemini-([\d.]+)/) || [])[1] || 0));
    modeloImagem = nomes[0] || 'gemini-2.5-flash-image';
  }
  const r = await fetch(`${BASE}/models/${modeloImagem}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: `${descricao}. ${ESTILO}` }] }],
      generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '16:9' } },
    }),
  });
  if (!r.ok) throw new Error(`Gemini imagem: erro ${r.status}`);
  const dados = await r.json();
  const parte = dados.candidates?.[0]?.content?.parts?.find((p) => p.inlineData);
  if (!parte) throw new Error('Gemini não devolveu imagem');
  return `data:${parte.inlineData.mimeType || 'image/png'};base64,${parte.inlineData.data}`;
}

// Devolve { url, fonte } ou lança erro se nenhum jeito funcionou
export async function gerarImagem(descricao, { modo = 'gratis', chave = '' } = {}) {
  if (modo === 'desligado' || !descricao) throw new Error('imagens desligadas');
  if (modo === 'gemini' && chave) {
    try { return { url: await gemini(descricao, chave), fonte: 'gemini' }; }
    catch (e) { console.warn('Imagem paga falhou, usando a grátis:', e.message); }
  }
  return { url: await pollinations(descricao), fonte: 'gratis' };
}
