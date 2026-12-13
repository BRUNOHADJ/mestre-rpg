// =====================================================================
// Rolador de dados.
// Usa crypto.getRandomValues: um sorteio de verdade, feito pelo
// navegador, que ninguém (nem a IA) consegue "escolher".
// =====================================================================

// Sorteia um número de 1 até 'lados', sem viés
export function rolarDado(lados) {
  const limite = Math.floor(0x100000000 / lados) * lados;
  const buf = new Uint32Array(1);
  do { crypto.getRandomValues(buf); } while (buf[0] >= limite);
  return (buf[0] % lados) + 1;
}

// Entende textos como "1d20+5", "2d6 - 1", "1d4+1 perf.", "+3"
// Devolve { grupos: [{qtd, lados}], bonus } ou null se não entender
export function interpretar(expr) {
  const limpo = String(expr || '').toLowerCase().replace(/\s+/g, '');
  const trecho = limpo.match(/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*/);
  if (!trecho || !trecho[0]) return null;
  const grupos = [];
  let bonus = 0;
  for (const parte of trecho[0].match(/[+-]?[^+-]+/g)) {
    const sinal = parte.startsWith('-') ? -1 : 1;
    const p = parte.replace(/^[+-]/, '');
    if (p.includes('d')) {
      const [q, l] = p.split('d');
      grupos.push({ qtd: (parseInt(q, 10) || 1) * sinal, lados: parseInt(l, 10) });
    } else {
      bonus += sinal * parseInt(p, 10);
    }
  }
  return { grupos, bonus };
}

// Rola uma expressão. modo: 'normal' | 'vantagem' | 'desvantagem' (só para d20 único)
// critico: true dobra a quantidade de dados (acerto crítico)
export function rolar(expr, { modo = 'normal', critico = false } = {}) {
  const r = interpretar(expr);
  if (!r) return null;
  const detalhes = [];
  let total = r.bonus;
  let natural = null;

  const d20unico = r.grupos.length === 1 && r.grupos[0].lados === 20 && Math.abs(r.grupos[0].qtd) === 1;

  for (const g of r.grupos) {
    const qtd = Math.abs(g.qtd) * (critico ? 2 : 1);
    const sinal = g.qtd < 0 ? -1 : 1;
    if (d20unico && modo !== 'normal') {
      const a = rolarDado(20), b = rolarDado(20);
      const escolhido = modo === 'vantagem' ? Math.max(a, b) : Math.min(a, b);
      detalhes.push({ lados: 20, valores: [a, b], escolhido });
      total += escolhido * sinal;
      natural = escolhido;
    } else {
      const valores = Array.from({ length: qtd }, () => rolarDado(g.lados));
      const soma = valores.reduce((s, v) => s + v, 0);
      detalhes.push({ lados: g.lados, valores, escolhido: soma });
      total += soma * sinal;
      if (d20unico) natural = valores[0];
    }
  }
  return { expr, total, bonus: r.bonus, detalhes, natural, modo, critico };
}

// Escreve o resultado de um jeito fácil de ler: "d20 [14, 3] → 14 + 5 = 19"
export function descrever(res) {
  const partes = res.detalhes.map((d) => {
    const vals = d.valores.length > 1 ? `[${d.valores.join(', ')}]` : `${d.valores[0]}`;
    return `d${d.lados} ${vals}`;
  });
  const b = res.bonus ? (res.bonus > 0 ? ` + ${res.bonus}` : ` − ${Math.abs(res.bonus)}`) : '';
  return `${partes.join(' + ')}${b} = ${res.total}`;
}

// Formata um número como bônus: 3 -> "+3", -1 -> "−1"
export function sinal(n) {
  return n >= 0 ? `+${n}` : `−${Math.abs(n)}`;
}
