#!/usr/bin/env node
/*
 * Focus Mode+ Pitch · PDF fallback export (headless Chromium print of ?mode=pdf).
 *
 *   node tools/export-pdf.js [out.pdf]    # default: review/pdf/focus-mode-pitch-fallback.pdf
 *
 * Same result as Chrome → Print → „Als PDF speichern" with no margins and background graphics:
 * seven 16:9 pages (1920 x 1080 CSS px), one settled representative state per scene.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve, ROOT } = require('./serve');

(async () => {
  const out = path.resolve(process.argv[2] || path.join(ROOT, 'review', 'pdf', 'focus-mode-pitch-fallback.pdf'));
  const srv = await serve(4900 + Math.floor(Math.random() * 90));
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(srv.base + 'index.html?mode=pdf', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__pitchReady === true && document.documentElement.classList.contains('pdf-ready'));
    await page.waitForTimeout(800);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await page.pdf({ path: out, preferCSSPageSize: true, printBackground: true });
    if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
    const pages = (fs.readFileSync(out, 'latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    console.log('PDF written: ' + path.relative(process.cwd(), out) + ' · ' + pages + ' pages · ' + Math.round(fs.statSync(out).size / 1024) + ' KB');
  } finally {
    await browser.close();
    srv.server.close();
  }
})().catch(e => { console.error(e); process.exit(2); });
