// =====================================================================
// Guarda as fichas no próprio navegador (localStorage).
// Assim, se você fechar a página, a ficha continua lá.
// Mais pra frente (etapa 2b) isso vai para um servidor, para o PC do
// mestre e os celulares verem a mesma ficha.
// =====================================================================

const CHAVE = 'mestre-rpg:fichas:v1';

export function carregar() {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE));
    if (salvo && Array.isArray(salvo.lista)) return salvo;
  } catch (e) { /* sem armazenamento disponível: segue sem salvar */ }
  return { ativa: null, lista: [] };
}

export function salvar(estado) {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(estado));
    return true;
  } catch (e) {
    return false;
  }
}

export function novoId() {
  return 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
