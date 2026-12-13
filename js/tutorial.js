// =====================================================================
// Tutorial guiado: destaca uma parte da tela por vez e explica pra que
// serve. Abre sozinho na primeira vez e pelo botão "Ajuda" no topo.
// Cada passo: { alvo: seletor CSS (ou nada = centro), titulo, texto, antes() }
// =====================================================================

const CHAVE_VISTO = 'mestre-rpg:tutorial-visto';

export function jaViu() {
  try { return localStorage.getItem(CHAVE_VISTO) === '1'; } catch (e) { return false; }
}
function marcarVisto() {
  try { localStorage.setItem(CHAVE_VISTO, '1'); } catch (e) { /* sem armazenamento */ }
}

export function iniciarTutorial(passos) {
  let i = 0;

  // Camadas: o "buraco" iluminado e o cartão com o texto
  const foco = document.createElement('div');
  foco.className = 'tut-foco';
  const cartao = document.createElement('div');
  cartao.className = 'tut-cartao';
  cartao.setAttribute('role', 'dialog');
  cartao.setAttribute('aria-live', 'polite');
  const bloqueio = document.createElement('div');
  bloqueio.className = 'tut-bloqueio';
  document.body.append(bloqueio, foco, cartao);

  // Trava a página enquanto o tutorial estiver aberto: só o tutorial
  // pode rolar a tela (para mostrar cada parte), o dedo do jogador não.
  const travar = (e) => e.preventDefault();
  const travarTeclas = (e) => {
    if ([' ', 'PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.preventDefault();
  };
  document.documentElement.classList.add('tut-ativo');
  document.addEventListener('touchmove', travar, { passive: false });
  document.addEventListener('wheel', travar, { passive: false });
  document.addEventListener('keydown', travarTeclas);

  function fechar() {
    marcarVisto();
    foco.remove(); cartao.remove(); bloqueio.remove();
    document.documentElement.classList.remove('tut-ativo');
    document.removeEventListener('touchmove', travar);
    document.removeEventListener('wheel', travar);
    document.removeEventListener('keydown', travarTeclas);
    window.removeEventListener('resize', posicionar);
    cancelAnimationFrame(animacao);
    window.scrollTo({ top: 0 });
  }

  function posicionar() {
    const p = passos[i];
    const el = p.alvo ? document.querySelector(p.alvo) : null;
    if (!el) {
      // Sem alvo: escurece a tela toda e centraliza o cartão
      foco.style.cssText = 'top:50%;left:50%;width:0;height:0';
      cartao.dataset.lugar = 'centro';
      return;
    }
    const r = el.getBoundingClientRect();
    const m = 6;
    foco.style.cssText = `top:${r.top - m}px;left:${r.left - m}px;width:${r.width + m * 2}px;height:${r.height + m * 2}px`;
    // Cartão vai na metade da tela oposta ao destaque
    cartao.dataset.lugar = r.top + r.height / 2 > window.innerHeight / 2 ? 'cima' : 'baixo';
  }

  function mostrar() {
    const p = passos[i];
    if (p.antes) p.antes();
    const ultimo = i === passos.length - 1;
    cartao.innerHTML = `
      <p class="tut-conta">${i + 1} de ${passos.length}</p>
      <h3>${p.titulo}</h3>
      <p>${p.texto}</p>
      <div class="tut-botoes">
        ${ultimo ? '' : '<button class="botao-fantasma" data-t="pular">Pular</button>'}
        ${i > 0 ? '<button class="botao-fantasma" data-t="voltar">Voltar</button>' : ''}
        <button class="botao-principal" data-t="seguir">${ultimo ? 'Começar a jogar' : 'Próximo'}</button>
      </div>`;
    // Anima o cartão entrando e rola a tela suavemente até o destaque
    cartao.classList.remove('tut-entra');
    void cartao.offsetWidth;
    cartao.classList.add('tut-entra');
    const el = p.alvo ? document.querySelector(p.alvo) : null;
    rolarSuave(el);
    cartao.querySelector('[data-t="seguir"]').focus();
  }

  // Rolagem suave feita "na mão": a cada quadro move um pouco a tela e
  // reposiciona o destaque junto, para tudo andar sem tranco.
  let animacao = 0;
  function rolarSuave(el) {
    cancelAnimationFrame(animacao);
    if (!el) { posicionar(); return; }
    const r = el.getBoundingClientRect();
    const topoFixo = 64;   // altura do cabeçalho
    const baseFixa = 70;   // altura das abas
    const util = window.innerHeight - topoFixo - baseFixa;
    const destino = Math.max(0, Math.min(
      document.documentElement.scrollHeight - window.innerHeight,
      window.scrollY + r.top - topoFixo - Math.max(8, (util - r.height) / 2)
    ));
    const inicio = window.scrollY;
    const dist = destino - inicio;
    if (Math.abs(dist) < 2) { posicionar(); return; }
    const duracao = Math.min(600, 250 + Math.abs(dist) / 4);
    const t0 = performance.now();
    const suave = (t) => 1 - Math.pow(1 - t, 3);
    const passo = (agora) => {
      const t = Math.min(1, (agora - t0) / duracao);
      window.scrollTo(0, inicio + dist * suave(t));
      posicionar();
      if (t < 1) animacao = requestAnimationFrame(passo);
    };
    animacao = requestAnimationFrame(passo);
  }

  cartao.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.t === 'pular') return fechar();
    if (b.dataset.t === 'voltar') { i--; return mostrar(); }
    if (b.dataset.t === 'seguir') {
      if (i === passos.length - 1) return fechar();
      i++; mostrar();
    }
  });
  window.addEventListener('resize', posicionar);
  mostrar();
}
