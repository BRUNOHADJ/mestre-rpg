// =====================================================================
// Lê os campos preenchíveis de um PDF (nome, valor, posição na página).
// Usa a biblioteca pdf-lib (arquivo vendor/pdf-lib.min.js).
// Este arquivo não sabe nada de D&D: só transforma o PDF numa lista.
// =====================================================================

export async function lerCamposDoPdf(bytes, PDFLib) {
  const pdf = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });

  // Descobre em qual página está cada "widget" (a caixinha visível do campo)
  const paginaDoWidget = new Map();
  pdf.getPages().forEach((pagina, i) => {
    const anotacoes = pagina.node.Annots();
    if (!anotacoes) return;
    for (let k = 0; k < anotacoes.size(); k++) {
      const ref = anotacoes.get(k);
      paginaDoWidget.set(String(ref), i);
    }
  });

  const campos = [];
  for (const campo of pdf.getForm().getFields()) {
    const nome = campo.getName();
    const widgets = campo.acroField.getWidgets();
    if (!widgets.length) continue;
    const ret = widgets[0].getRectangle();

    // Acha a página: pelos "filhos" do campo ou pelo próprio campo
    const kids = campo.acroField.Kids();
    const ref = kids ? String(kids.get(0)) : String(campo.ref);
    const pagina = paginaDoWidget.has(ref) ? paginaDoWidget.get(ref) : -1;

    // Obs.: usamos instanceof (e não o nome da classe), porque a versão
    // "minificada" da biblioteca troca os nomes das classes.
    let item = { nome, pagina, x: ret.x, y: ret.y };
    if (campo instanceof PDFLib.PDFTextField) {
      item.tipo = 'texto';
      item.valor = campo.getText() || '';
    } else if (campo instanceof PDFLib.PDFCheckBox) {
      item.tipo = 'caixa';
      item.marcado = campo.isChecked();
    } else {
      item.tipo = 'outro';
    }
    campos.push(item);
  }
  return campos;
}
