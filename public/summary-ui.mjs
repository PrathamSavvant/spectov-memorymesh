import { summarizePages } from './summary.mjs';

export function setupSummary(openView, reviewSource) {
  const form = document.querySelector('#summary-form');
  const result = document.querySelector('#summary-result');
  const status = document.querySelector('#summary-status');
  const source = document.querySelector('#summary-source');
  let sourceUrl, generation = 0;

  function reset() {
    generation++;
    if (sourceUrl?.startsWith('blob:')) URL.revokeObjectURL(sourceUrl);
    sourceUrl = null;
    result.replaceChildren();
    source.replaceChildren();
    status.textContent = '';
    reviewSource(null);
    form.querySelector('button').disabled = false;
  }
  form.addEventListener('input', reset);
  function display(pages, name, isPdf, originalUrl, sourceId) {
    const points = summarizePages(pages);
    result.replaceChildren();
    const title = document.createElement('h2');
    title.textContent = name;
    result.append(title);
    for (const point of points) {
      const row = document.createElement('article');
      const label = document.createElement('strong');
      label.textContent = point.label;
      const quote = document.createElement('p');
      quote.textContent = point.quote;
      const inspect = document.createElement('button');
      inspect.type = 'button';
      inspect.className = 'button secondary';
      inspect.textContent = isPdf ? `See page ${point.page}` : 'Show excerpt';
      inspect.addEventListener('click', () => {
        const page = pages.find(item => item.page === point.page);
        const passage = page.text.trim().replace(/\s+/g, ' ');
        const start = passage.indexOf(point.quote);
        const excerpt = document.createElement('p');
        const mark = document.createElement('mark');
        mark.textContent = point.quote;
        excerpt.append(passage.slice(Math.max(0, start - 140), start), mark, passage.slice(start + point.quote.length, start + point.quote.length + 140));
        source.replaceChildren(excerpt);
        if (originalUrl) {
          const link = document.createElement('a');
          link.href = isPdf ? originalUrl.split('#')[0] + '#page=' + point.page : originalUrl;
          link.target = '_blank'; link.rel = 'noopener noreferrer'; link.className = 'source-link';
          link.textContent = isPdf ? `Open original PDF · page ${point.page}` : 'Open original notice';
          source.append(link);
        }
      });
      row.append(label, quote, inspect);
      result.append(row);
    }
    status.textContent = pages.some(p => p.scanned) ? 'English OCR was used. Check dates and table rows against the original scan.' : 'Summary ready. Select an excerpt to check its source.';
    reviewSource({ pages, name, sourceId, sourceUrl: originalUrl?.startsWith('https:') ? originalUrl : '' });
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    reset();
    const run = generation;
    const file = form.elements.pdf.files[0];
    const text = form.elements.passage.value.trim();
    try {
      if (Boolean(file) === Boolean(text)) throw new Error('Choose one source: paste notice text or select a PDF.');
      if (!file) return display([{ page: 1, text }], 'Notice summary', false);
      if (file.size > 12 * 1024 * 1024) throw new Error('Choose a PDF file up to 12 MB.');
      form.querySelector('button').disabled = true;
      status.textContent = 'Reading PDF pages and recognizing scanned text…';
      const page = form.elements.page.value;
      const response = await fetch('/api/pdf' + (page ? '?page=' + encodeURIComponent(page) : ''), {
        method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: file,
      });
      const data = await response.json();
      if (run !== generation) return;
      if (!response.ok) throw new Error(data.error || 'The PDF could not be read.');
      sourceUrl = URL.createObjectURL(file);
      display(data.pages, file.name, true, sourceUrl, data.sourceId);
    } catch (error) {
      if (run === generation) status.textContent = error.message;
    } finally {
      if (run === generation) form.querySelector('button').disabled = false;
    }
  });
  return notice => {
    reset(); form.reset();
    form.elements.passage.value = notice.body;
    openView('summaries');
    display([{ page: 1, text: notice.body }], notice.title, false, notice.sourceUrl);
  };
}
