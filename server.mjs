import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { extname, resolve, sep } from 'node:path';
import { json, readBody } from './lib/http.mjs';
import { createCalendarApi } from './lib/calendar-api.mjs';

const root = fileURLToPath(new URL('./public/', import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json' };
const port = Number(process.env.PORT || 4173);
let readingPdf = false;
let timetableDemo;
const calendar = createCalendarApi({ port });

createServer(async (request, response) => {
  let url;
  try { url = new URL(request.url, 'http://localhost'); }
  catch { return json(response, 400, { error: 'Invalid request URL.' }); }
  if (url.pathname.startsWith('/api/calendar/')) return calendar.handle(request, response, url);
  const isDemo = url.pathname === '/api/timetable/demo';
  if (url.pathname === '/api/pdf' || url.pathname === '/api/timetable' || isDemo) {
    if (request.method !== (isDemo ? 'GET' : 'POST')) return json(response, 405, { error: 'Unsupported PDF request.' });
    if (!isDemo && request.headers['content-type'] !== 'application/pdf') return json(response, 415, { error: 'Choose a PDF file.' });
    if (isDemo && timetableDemo) return json(response, 200, timetableDemo);
    if (readingPdf) return json(response, 429, { error: 'Another PDF is being read. Try again shortly.' });
    readingPdf = true;
    try {
      const { extractPages, maxPdfBytes } = await import('./lib/pdf.mjs');
      const bytes = isDemo ? await readFile(new URL('./fixtures/allahabad-revised-2025.pdf', import.meta.url)) : await readBody(request, maxPdfBytes);
      const page = url.searchParams.has('page') ? Number(url.searchParams.get('page')) : null;
      if (url.pathname !== '/api/pdf') {
        const { readTimetable } = await import('./lib/timetable.mjs');
        const result = await readTimetable(bytes, isDemo ? 1 : page ?? 1);
        if (isDemo) timetableDemo = result;
        return json(response, 200, result);
      }
      const pages = await extractPages(bytes, page);
      return json(response, 200, { pages });
    } catch (error) {
      return json(response, 400, { error: error.name === 'PasswordException' ? 'Unlock the PDF before uploading it.' : error.message });
    } finally { readingPdf = false; }
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end('Method not allowed');
    return;
  }
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const target = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
    const type = types[extname(target)];
    if (!target.startsWith(`${root.replace(/[\\/]$/, '')}${sep}`) || !type) {
      response.writeHead(404).end('Not found');
      return;
    }
    const file = await readFile(target);
    response.writeHead(200, {
      'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'",
    }).end(request.method === 'HEAD' ? undefined : file);
  } catch {
    response.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`MemoryMesh → http://127.0.0.1:${port}`));
