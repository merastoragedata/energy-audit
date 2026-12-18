// PDF and Excel of the report page on screen: the same fonts, colours and order as the page.
// The PDF is the page drawn as it is (A4 portrait, cut between blocks). The Excel file has the page's
// headings and tables as cells (numbers stay numbers) and its cards and graphs as the same pictures.
import { icon, toast } from './ui.js';

const safe = s => String(s).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Adds PDF and Excel buttons to the page header; el() gives the part of the page to export. */
export function addExport(main, { name, footer, el = () => main }) {
  const host = main.querySelector('.top .row') || main.querySelector('.top .sp');
  if (!host || main.querySelector('[data-pexp]')) return;
  const html = `<button class="btn sm" data-pexp="pdf" title="This page as a PDF (A4 portrait)">${icon('download')}<span>PDF</span></button><button class="btn sm" data-pexp="xls" title="This page as an Excel file">${icon('download')}<span>Excel</span></button>`;
  if (host.classList.contains('sp')) host.insertAdjacentHTML('afterend', `<div class="row pexp">${html}</div>`); else host.insertAdjacentHTML('beforeend', html);
  main.querySelectorAll('[data-pexp]').forEach(b => b.onclick = async () => {
    const kind = b.dataset.pexp, lab = b.innerHTML; b.disabled = true; b.innerHTML = '<span>Preparing…</span>';
    try { await exportPage(el(), kind, typeof name === 'function' ? name() : name, typeof footer === 'function' ? footer() : footer); }
    catch (err) { toast(`Could not prepare the ${kind === 'pdf' ? 'PDF' : 'Excel file'}: ${err.message}`, 'bad', 6000); }
    finally { b.disabled = false; b.innerHTML = lab; }
  });
}

export async function exportPage(el, kind, name, footer = '') {
  const { pagePDF, saveFile, inlineSvg } = await import('./pdf.js');
  const root = document.documentElement, motion = root.dataset.motion;
  root.dataset.motion = 'off'; document.body.classList.add('exporting');
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  try {
    if (kind === 'pdf') {
      const blob = await pagePDF(el, { title: name, footer, onclone: (d, clone, src) => inlineSvg(src, clone) });
      saveFile(blob, safe(name) + '.pdf');
    } else {
      // the sheet's cells are white, so its pictures are drawn in the light theme
      const th = root.dataset.theme; root.dataset.theme = 'light';
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      try { const { screenXLSX } = await import('./xlpages.js'); saveFile(await screenXLSX(el, name, footer), safe(name) + '.xlsx'); }
      finally { if (th == null) delete root.dataset.theme; else root.dataset.theme = th; }
    }
  } finally { document.body.classList.remove('exporting'); if (motion == null) delete root.dataset.motion; else root.dataset.motion = motion; }
}
