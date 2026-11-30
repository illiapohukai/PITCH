#!/usr/bin/env node
/*
 * Focus Mode+ Pitch · PDF export (raster pages, no vector effects).
 *
 *   node tools/export-pdf.js [out.pdf] [--scale=2] [--quality=93]
 *     default: review/pdf/focus-mode-pitch-fallback.pdf, pages at 2x (3840 x 2160), JPEG quality 93
 *
 * Why raster: Chrome's own „Als PDF speichern" turns CSS glows (filter: drop-shadow, blurred
 * box-shadows), blend modes and the Core canvases into separate soft-masked image patches. Many
 * viewers (iOS/macOS Preview, Files, WhatsApp, Acrobat) draw those patches as visible glowing
 * squares and seams. This tool instead renders every page of ?mode=pdf in Chromium exactly as the
 * stage shows it, takes one screenshot per page and writes a PDF that contains nothing but one
 * full-bleed image per page, plus a clickable link over the pilot QR code on the last page.
 *
 * Pages: the 15 settled states listed by the scenes' pdfBeats (see README section 7). Preview
 * JPEGs of the pages come from tools/review.js (review/pdf/page-N.jpg). No network, no packages.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve, ROOT } = require('./serve');

const args = process.argv.slice(2);
const opt = (name, def) => { const a = args.find(x => x.startsWith('--' + name + '=')); return a ? Number(a.split('=')[1]) : def; };
const OUT = path.resolve(args.find(a => !a.startsWith('--')) || path.join(ROOT, 'review', 'pdf', 'focus-mode-pitch-fallback.pdf'));
const SCALE = opt('scale', 2);
const QUALITY = opt('quality', 93);
const PAGE_W = 1440, PAGE_H = 810; // pt: 1920 x 1080 CSS px at 96 dpi, 16:9

/* ------------------------------------------------------------ minimal PDF writer (JPEG pages) */
function jpegSize(buf) {
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xFF) { i++; continue; }
    const m = buf[i + 1];
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7), comps: buf[i + 9] };
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  throw new Error('not a JPEG');
}

function pdfText(s) { // UTF-16BE hex string with BOM, safe for any character
  let hex = 'FEFF';
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if (c > 0xFFFF) { const v = c - 0x10000; hex += (0xD800 + (v >> 10)).toString(16).padStart(4, '0') + (0xDC00 + (v & 0x3FF)).toString(16).padStart(4, '0'); }
    else hex += c.toString(16).padStart(4, '0');
  }
  return '<' + hex.toUpperCase() + '>';
}

function pdfDate(d) {
  const p = n => String(n).padStart(2, '0');
  return '(D:' + d.getUTCFullYear() + p(d.getUTCMonth() + 1) + p(d.getUTCDate()) + p(d.getUTCHours()) + p(d.getUTCMinutes()) + p(d.getUTCSeconds()) + 'Z)';
}

function writePdf(file, pages, meta) {
  const chunks = [];
  const offsets = [];
  let size = 0;
  const push = b => { const buf = Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1'); chunks.push(buf); size += buf.length; };
  // Object numbers: 1 catalog, 2 pages, 3 info, then per page: page, contents, image.
  const n = pages.length;
  const pageObj = i => 4 + i * 3, contObj = i => 5 + i * 3, imgObj = i => 6 + i * 3;
  const total = 3 + n * 3;
  const obj = (num, body, stream) => {
    offsets[num] = size;
    push(num + ' 0 obj\n' + body + '\n');
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
    push('endobj\n');
  };
  push('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R /PageLayout /SinglePage /ViewerPreferences << /DisplayDocTitle true >> >>');
  obj(2, '<< /Type /Pages /Count ' + n + ' /Kids [' + pages.map((_, i) => pageObj(i) + ' 0 R').join(' ') + '] >>');
  obj(3, '<< /Title ' + pdfText(meta.title) + ' /Subject ' + pdfText(meta.subject) + ' /Producer ' + pdfText('Focus Mode+ Pitch · tools/export-pdf.js') + ' /CreationDate ' + pdfDate(new Date()) + ' >>');
  pages.forEach((pg, i) => {
    const info = jpegSize(pg.jpeg);
    const annots = (pg.links || []).map(l => {
      const x1 = l.x * PAGE_W / 1920, x2 = (l.x + l.w) * PAGE_W / 1920;
      const y1 = PAGE_H - (l.y + l.h) * PAGE_H / 1080, y2 = PAGE_H - l.y * PAGE_H / 1080;
      return '<< /Type /Annot /Subtype /Link /Rect [' + [x1, y1, x2, y2].map(v => v.toFixed(2)).join(' ') + '] /Border [0 0 0] /F 4 /A << /S /URI /URI (' + l.url.replace(/[()\\]/g, '\\$&') + ') >> >>';
    });
    obj(pageObj(i), '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PAGE_W + ' ' + PAGE_H + '] /Resources << /XObject << /P' + (i + 1) + ' ' + imgObj(i) + ' 0 R >> >> /Contents ' + contObj(i) + ' 0 R' + (annots.length ? ' /Annots [' + annots.join(' ') + ']' : '') + ' >>');
    const content = 'q ' + PAGE_W + ' 0 0 ' + PAGE_H + ' 0 0 cm /P' + (i + 1) + ' Do Q';
    obj(contObj(i), '<< /Length ' + content.length + ' >>', Buffer.from(content, 'latin1'));
    obj(imgObj(i), '<< /Type /XObject /Subtype /Image /Width ' + info.w + ' /Height ' + info.h + ' /ColorSpace /' + (info.comps === 1 ? 'DeviceGray' : 'DeviceRGB') + ' /BitsPerComponent 8 /Filter /DCTDecode /Interpolate true /Length ' + pg.jpeg.length + ' >>', pg.jpeg);
  });
  const xref = size;
  let x = 'xref\n0 ' + (total + 1) + '\n0000000000 65535 f \n';
  for (let k = 1; k <= total; k++) x += String(offsets[k]).padStart(10, '0') + ' 00000 n \n';
  push(x + 'trailer\n<< /Size ' + (total + 1) + ' /Root 1 0 R /Info 3 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
  fs.writeFileSync(file, Buffer.concat(chunks));
}

/* ------------------------------------------------------------ render */
(async () => {
  const srv = await serve(4900 + Math.floor(Math.random() * 90));
  const browser = await chromium.launch();
  const errors = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: SCALE });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('request', r => { if (!r.url().startsWith(srv.base) && !r.url().startsWith('data:')) errors.push('remote request ' + r.url()); });
    await page.goto(srv.base + 'index.html?mode=pdf', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__pitchReady === true && document.documentElement.classList.contains('pdf-ready'));
    await page.evaluate(() => document.documentElement.style.setProperty('--pdf-scale', '1'));
    await page.evaluate(() => Promise.all(Array.from(document.images).map(i => i.decode().catch(() => {}))));
    await page.waitForTimeout(900);

    const list = await page.evaluate(() => Array.from(document.querySelectorAll('.scene[data-pdf-page]')).map(s => {
      const r = s.getBoundingClientRect(), links = [];
      s.querySelectorAll('[data-href]').forEach(el => {
        const b = el.getBoundingClientRect(), url = el.getAttribute('data-href');
        if (url) links.push({ url: url, x: b.left - r.left, y: b.top - r.top, w: b.width, h: b.height });
      });
      return { id: s.id, n: Number(s.dataset.pdfPage), beat: s.dataset.pdfBeat, label: s.getAttribute('aria-label') || '', links: links };
    }));

    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    const pages = [];
    for (const p of list) {
      const el = page.locator('#' + p.id);
      const jpeg = await el.screenshot({ type: 'jpeg', quality: QUALITY, animations: 'disabled', caret: 'hide' });
      pages.push({ jpeg, links: p.links });
    }
    await context.close();

    writePdf(OUT, pages, { title: 'Focus Mode+ · Pitch', subject: 'Von der Planung in die Umsetzung · ' + pages.length + ' Seiten' });
    if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
    const kb = Math.round(fs.statSync(OUT).size / 1024);
    console.log('PDF written: ' + path.relative(process.cwd(), OUT) + ' · ' + pages.length + ' pages · ' + (1920 * SCALE) + ' x ' + (1080 * SCALE) + ' px each · ' + kb + ' KB');
    list.forEach(p => console.log('  ' + String(p.n).padStart(2) + '  ' + p.id.padEnd(22) + (p.beat || '').padEnd(10) + (p.links.length ? 'link → ' + p.links.map(l => l.url).join(', ') : '')));
  } finally {
    await browser.close();
    srv.server.close();
  }
})().catch(e => { console.error(e); process.exit(2); });
