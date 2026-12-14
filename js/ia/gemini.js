// =====================================================================
// gemini.js: conversa com a IA do Google (Gemini), plano grátis.
// ---------------------------------------------------------------------
// Este é o "provedor" de IA. O resto do app não sabe que é o Gemini:
// se um dia trocarmos por outro (Claude, Groq...), basta criar outro
// arquivo com a mesma função `perguntar` e o mesmo formato de resposta.
//
// Formato que o mestre usa:
//   historico: [{ papel: 'jogadores'|'mestre'|'ferramenta', ... }]  (formato do Gemini, guardado como veio)
//   resposta:  { texto, chamadas: [{ id, nome, args }], conteudo }
// =====================================================================

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

// Pergunta à API quais modelos esta chave pode usar e escolhe o melhor
// "flash" (rápido e com cota grátis maior). Assim o app não quebra quando
// o Google lança ou aposenta um modelo.
export async function escolherModelo(chave) {
  const r = await fetch(`${BASE}/models?pageSize=200`, { headers: { 'x-goog-api-key': chave } });
  if (!r.ok) throw await erroDaApi(r);
  const { models = [] } = await r.json();
  const nomes = models
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''));
  const versao = (n) => parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
  const nota = (n) => {
    if (!/^gemini-[\d.]+-flash/.test(n)) return -1;           // só a família flash
    if (/image|audio|tts|live|thinking|exp|embed/.test(n)) return -1;
    let p = versao(n) * 10;
    if (/lite/.test(n)) p -= 3;                               // lite: mais fraco, mas cota maior
    if (/preview/.test(n)) p -= 6;                            // preview pode sumir sem aviso
    if (/-\d{3}$|-\d{2}-\d{4}$/.test(n)) p -= 1;              // versões com data fixa
    return p;
  };
  const melhor = nomes.filter((n) => nota(n) >= 0).sort((a, b) => nota(b) - nota(a));
  if (!melhor.length) throw new Error('Essa chave não tem nenhum modelo Gemini Flash disponível.');
  return { modelo: melhor[0], reserva: melhor.find((n) => /lite/.test(n) && n !== melhor[0]) || null };
}

// Erros da API viram mensagens em português
async function erroDaApi(r) {
  let detalhe = '';
  try { detalhe = (await r.json())?.error?.message || ''; } catch (e) { /* sem corpo */ }
  const e = new Error(detalhe || `Erro ${r.status}`);
  e.status = r.status;
  if (r.status === 400 && /API key/i.test(detalhe)) e.amigavel = 'A chave da IA não é válida. Confira se copiou inteira.';
  else if (r.status === 403) e.amigavel = 'Essa chave não tem permissão para usar o Gemini.';
  else if (r.status === 429) e.amigavel = 'O limite grátis da IA foi atingido por agora.';
  else if (r.status >= 500) e.amigavel = 'O servidor da IA está instável.';
  return e;
}

// Converte nossas ferramentas para o formato do Gemini
function ferramentasGemini(ferramentas) {
  return [{
    functionDeclarations: ferramentas.map((f) => ({
      name: f.nome, description: f.descricao, parameters: f.parametros,
    })),
  }];
}

// Uma "volta" de conversa: manda o histórico e recebe a resposta do mestre.
export async function perguntar({ chave, modelo, sistema, historico, ferramentas, sinal }) {
  const corpo = {
    systemInstruction: { parts: [{ text: sistema }] },
    contents: historico,
    tools: ferramentasGemini(ferramentas),
    generationConfig: { temperature: 0.9, maxOutputTokens: 2048 },
  };
  const r = await fetch(`${BASE}/models/${encodeURIComponent(modelo)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave },
    body: JSON.stringify(corpo),
    signal: sinal,
  });
  if (!r.ok) throw await erroDaApi(r);
  const dados = await r.json();
  const cand = dados.candidates?.[0];
  const conteudo = cand?.content || { role: 'model', parts: [] };
  if (!conteudo.role) conteudo.role = 'model';
  if (!conteudo.parts) conteudo.parts = [];
  const texto = conteudo.parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim();
  const chamadas = conteudo.parts.filter((p) => p.functionCall)
    .map((p, i) => ({ id: p.functionCall.id || `c${i}`, nome: p.functionCall.name, args: p.functionCall.args || {} }));
  return { texto, chamadas, conteudo, motivo: cand?.finishReason, bloqueio: dados.promptFeedback?.blockReason };
}

// Mensagens no formato do Gemini
export const msgJogadores = (texto) => ({ role: 'user', parts: [{ text: texto }] });
export const msgResultados = (resultados) => ({
  role: 'user',
  parts: resultados.map((r) => ({ functionResponse: { name: r.nome, ...(r.id && !/^c\d+$/.test(r.id) ? { id: r.id } : {}), response: { resultado: r.resultado } } })),
});
