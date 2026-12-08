import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createWorker } from 'tesseract.js';
import english from '@tesseract.js-data/eng';

const base = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
export const maxPdfBytes = 12 * 1024 * 1024;

export function openPdf(bytes) {
  if (!bytes.length || bytes.length > maxPdfBytes || !Buffer.from(bytes.subarray(0, 1024)).includes('%PDF-')) {
    throw new Error('Choose a PDF file up to 12 MB.');
  }
  return getDocument({ data: Uint8Array.from(bytes), isEvalSupported: false,
    standardFontDataUrl: join(base, 'standard_fonts') + '/', wasmUrl: join(base, 'wasm') + '/',
    cMapUrl: join(base, 'cmaps') + '/', cMapPacked: true, useSystemFonts: true, maxImageSize: 24_000_000 });
}

export function englishWorker() {
  return createWorker('eng', 1, { langPath: english.langPath, cacheMethod: 'none', errorHandler: () => {} });
}

export async function extractPages(bytes, selectedPage) {
  const task = openPdf(bytes);
  let ocr;
  try {
    const pdf = await task.promise;
    if (selectedPage !== null && (!Number.isInteger(selectedPage) || selectedPage < 1 || selectedPage > pdf.numPages)) {
      throw new Error(`Choose a page from 1 to ${pdf.numPages}.`);
    }
    if (pdf.numPages > 12 && selectedPage === null) throw new Error('For a PDF over 12 pages, enter a specific page to summarize.');
    const pages = [];
    let characters = 0;
    for (let n = selectedPage ?? 1; n <= (selectedPage ?? pdf.numPages); n++) {
      const page = await pdf.getPage(n);
      const { items } = await page.getTextContent();
      let text = items.filter(item => typeof item.str === 'string').map(item => item.str + (item.hasEOL ? '\n' : ' ')).join('').trim();
      const scanned = !/[\p{L}]{2}/u.test(text);
      if (scanned) {
        ocr ??= await englishWorker();
        const native = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(2.5, 2300 / Math.max(native.width, native.height)) });
        const canvas = createCanvas(Math.max(1, Math.ceil(viewport.width)), Math.max(1, Math.ceil(viewport.height)));
        await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
        text = (await ocr.recognize(canvas.toBuffer('image/png'))).data.text.trim();
      }
      characters += text.length;
      if (characters > 180_000) throw new Error('This PDF has too much text. Enter a specific page to summarize.');
      pages.push({ page: n, text, scanned });
      page.cleanup();
    }
    return pages;
  } finally {
    try { if (ocr) await ocr.terminate(); } finally { await task.destroy(); }
  }
}
