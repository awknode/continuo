/**
 * ui-adversary.cjs — adversarial UI audit for local HTML surfaces.
 *
 * Catches the failure classes that DOM smoke tests miss but a human eye sees
 * instantly. Every finding is measured, never inferred.
 *
 *   node ui-adversary.cjs <file.html> [--states .demo] [--shots DIR] [--json]
 *
 * Exit code 1 if any HARD finding is present.
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require(process.env.PW || 'playwright');

const FILE = process.argv[2];
if (!FILE) { console.error('usage: ui-adversary.cjs <file.html>'); process.exit(2); }
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const STATE_SEL = arg('--states', '.demo');
const SHOTS = arg('--shots', null);
const AS_JSON = process.argv.includes('--json');
const WIDTHS = (arg('--widths', '1180,900,640')).split(',').map(Number);

const PROBE = () => {
  const F = [];
  const add = (sev, code, msg, el) => F.push({ sev, code, msg, el: el || '' });
  const R = e => e.getBoundingClientRect();
  const vis = e => { const r = R(e); const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05; };
  const name = e => e.id ? '#' + e.id : (e.className && typeof e.className === 'string'
    ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : e.tagName.toLowerCase());

  // ---- 1. CLIPPING: visible text cut off by a scrolling/hidden ancestor
  document.querySelectorAll('*').forEach(e => {
    if (!vis(e) || !e.textContent.trim() || e.children.length > 3) return;
    let p = e.parentElement;
    while (p && p !== document.body) {
      const ps = getComputedStyle(p);
      if (/auto|scroll|hidden/.test(ps.overflowY + ps.overflowX)) {
        const a = R(e), b = R(p);
        const cutY = a.bottom > b.bottom + 1.5 && a.top < b.bottom - 1;
        const cutX = a.right > b.right + 1.5 && a.left < b.right - 1;
        if (cutY || cutX) add('HARD', 'clipped',
          `text cut off by ${name(p)} (${Math.round(cutY ? a.bottom - b.bottom : a.right - b.right)}px)`, name(e));
        break;
      }
      p = p.parentElement;
    }
  });

  // ---- 2. OVERLAP: two visible leaf texts sharing pixels
  const leaves = [...document.querySelectorAll('*')].filter(e =>
    vis(e) && e.children.length === 0 && e.textContent.trim().length > 1);
  for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) {
    const a = R(leaves[i]), b = R(leaves[j]);
    if (leaves[i].contains(leaves[j]) || leaves[j].contains(leaves[i])) continue;
    const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (ox > 3 && oy > 3) add('HARD', 'overlap',
      `"${leaves[i].textContent.trim().slice(0, 18)}" overlaps "${leaves[j].textContent.trim().slice(0, 18)}"`, name(leaves[i]));
  }

  // ---- 3. RAGGED NUMERIC COLUMNS: monospace values in one panel not right-aligned
  const panels = new Map();
  document.querySelectorAll('*').forEach(e => {
    if (!vis(e) || e.children.length) return;
    if (!/mono/i.test(getComputedStyle(e).fontFamily)) return;
    if (!/^[\d.,%\s×x-]+$/.test(e.textContent.trim())) return;
    // only compare values that sit in the same repeated row structure (a real column)
    const row = e.closest('[class*=row]'); if (!row) return;
    const col = row.parentElement; const k = name(col);
    (panels.get(k) || panels.set(k, []).get(k)).push(Math.round(R(e).right));
  });
  panels.forEach((rights, k) => {
    if (rights.length < 2) return;
    const u = [...new Set(rights)];
    if (u.length > 1 && Math.max(...u) - Math.min(...u) > 4)
      add('SOFT', 'ragged-numbers', `numeric right edges differ by ${Math.max(...u) - Math.min(...u)}px in ${k}`, k);
  });

  // ---- 4. COLOR-ONLY STATE: aria-pressed / active styling with no non-colour cue
  document.querySelectorAll('[aria-pressed=true]').forEach(e => {
    const on = getComputedStyle(e);
    const off = [...document.querySelectorAll('[aria-pressed=false]')]
      .find(o => o.tagName === e.tagName && o.className === e.className);
    if (!off) return;
    const o = getComputedStyle(off);
    const sameBox = on.borderWidth === o.borderWidth && on.fontWeight === o.fontWeight &&
                    on.textDecorationLine === o.textDecorationLine && on.boxShadow === o.boxShadow;
    if (sameBox) add('SOFT', 'colour-only', 'selected state differs only by colour', name(e));
  });

  // ---- 5. LOW CONTRAST on small text
  const lum = c => { const [r, g, b] = c.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number)
      .map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
    return .2126 * r + .7152 * g + .0722 * b; };
  const bgOf = e => { let p = e; while (p) { const c = getComputedStyle(p).backgroundColor;
      if (c && !/rgba?\(0, 0, 0, 0\)|transparent/.test(c)) return c; p = p.parentElement; } return 'rgb(20,22,24)'; };
  leaves.forEach(e => {
    const s = getComputedStyle(e), size = parseFloat(s.fontSize);
    try {
      const L1 = lum(s.color), L2 = lum(bgOf(e));
      const ratio = (Math.max(L1, L2) + .05) / (Math.min(L1, L2) + .05);
      const need = size >= 18 || (size >= 14 && +s.fontWeight >= 700) ? 3 : 4.5;
      if (ratio < need - 0.6) add('SOFT', 'contrast',
        `contrast ${ratio.toFixed(2)}:1 at ${size}px (needs ${need})`, `${name(e)} "${e.textContent.trim().slice(0, 16)}"`);
    } catch (_) {}
  });

  // ---- 6. TINY HIT TARGETS on interactive elements
  document.querySelectorAll('button,[role=button],a,select,input[type=range]').forEach(e => {
    if (!vis(e) || e.disabled) return;
    const r = R(e);
    if (e.type === 'range' && r.height >= 14) return;   // slider: full box is grabbable
    if (r.height < 16 || r.width < 16) add('SOFT', 'hit-target',
      `${Math.round(r.width)}×${Math.round(r.height)}px interactive target`, name(e));
  });

  // ---- 7. ORPHANS: absolutely-positioned visible nodes with no text and no background
  document.querySelectorAll('*').forEach(e => {
    if (!vis(e) || e.textContent.trim() || e.children.length) return;
    const s = getComputedStyle(e);
    if (s.position !== 'absolute') return;
    const empty = /rgba?\(0, 0, 0, 0\)|transparent/.test(s.backgroundColor) &&
      s.backgroundImage === 'none' && s.borderStyle === 'none' && !s.content.replace(/["']/g, '').trim();
    if (empty) add('SOFT', 'orphan', 'absolutely positioned element renders nothing', name(e));
  });

  // ---- 8. DENSITY: median interactive row height (tool-grade is 18–30px)
  const rows = [...document.querySelectorAll('button,.row,[class*=row],li')]
    .filter(vis).map(e => R(e).height).filter(h => h > 8 && h < 80).sort((a, b) => a - b);
  const med = rows.length ? rows[Math.floor(rows.length / 2)] : 0;

  // ---- 9. DISABLED-LOOKING-ENABLED: low opacity but still clickable
  document.querySelectorAll('button,select,input').forEach(e => {
    if (!vis(e) || e.disabled) return;
    if (+getComputedStyle(e).opacity < 0.5)
      add('SOFT', 'fake-disabled', 'looks disabled but is interactive', name(e));
  });
  // and the reverse: disabled but full opacity
  document.querySelectorAll('[disabled]').forEach(e => {
    if (!vis(e)) return;
    const o = +getComputedStyle(e).opacity;
    if (o > 0.85) add('SOFT', 'fake-enabled', 'disabled but renders at full strength', name(e));
  });

  return { findings: F, medianRow: Math.round(med),
           hOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
};

(async () => {
  const browser = await chromium.launch(
    process.env.CHROME_EXE ? { executablePath: process.env.CHROME_EXE } : {});
  const url = 'file:///' + path.resolve(FILE).replace(/\\/g, '/');
  const all = [];
  let jsErrors = [];

  for (const w of WIDTHS) {
    const page = await browser.newPage({ viewport: { width: w, height: 880 }, deviceScaleFactor: 1 });
    page.on('pageerror', e => jsErrors.push(`${w}px: ${e}`));
    page.on('console', m => { if (m.type() === 'error') jsErrors.push(`${w}px console: ${m.text()}`); });
    await page.goto(url);
    await page.waitForTimeout(250);

    const states = await page.$$(`${STATE_SEL} button`);
    const labels = states.length ? await Promise.all(states.map(s => s.textContent())) : ['default'];

    for (let i = 0; i < Math.max(1, states.length); i++) {
      if (states.length) { await states[i].click(); await page.waitForTimeout(160); }
      const r = await page.evaluate(PROBE);
      if (r.hOverflow) r.findings.push({ sev: 'HARD', code: 'h-overflow', msg: 'page scrolls horizontally', el: '' });
      if (r.medianRow > 34) r.findings.push({ sev: 'SOFT', code: 'density',
        msg: `median interactive row ${r.medianRow}px (tool-grade ≤ 30)`, el: '' });
      all.push({ width: w, state: (labels[i] || 'default').trim(), ...r });
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `${w}-${(labels[i] || 'x').trim().replace(/\W+/g, '_')}.png`), fullPage: true }); }
    }
    await page.close();
  }
  await browser.close();

  // dedupe: same code+el across states is one finding
  const seen = new Map();
  all.forEach(run => run.findings.forEach(f => {
    const k = `${f.sev}|${f.code}|${f.el}|${f.msg}`;
    if (!seen.has(k)) seen.set(k, { ...f, where: [] });
    seen.get(k).where.push(`${run.width}/${run.state}`);
  }));
  const findings = [...seen.values()];
  const hard = findings.filter(f => f.sev === 'HARD');

  if (AS_JSON) { console.log(JSON.stringify({ findings, jsErrors, runs: all.map(r => ({ w: r.width, s: r.state, med: r.medianRow })) }, null, 1)); }
  else {
    console.log(`\n  ADVERSARIAL PASS — ${path.basename(FILE)}`);
    console.log(`  ${all.length} renders (${WIDTHS.join(', ')} px × ${all.length / WIDTHS.length} states)\n`);
    if (jsErrors.length) { console.log('  JS ERRORS'); jsErrors.forEach(e => console.log('   ! ' + e)); console.log(''); }
    if (!findings.length) console.log('  no findings\n');
    ['HARD', 'SOFT'].forEach(sev => {
      const g = findings.filter(f => f.sev === sev);
      if (!g.length) return;
      console.log(`  ${sev} (${g.length})`);
      g.slice(0, 40).forEach(f => console.log(`   ${sev === 'HARD' ? '✗' : '·'} [${f.code}] ${f.el} — ${f.msg}  (${f.where.length}×)`));
      if (g.length > 40) console.log(`   … ${g.length - 40} more`);
      console.log('');
    });
    console.log(`  median interactive row: ${all.map(r => r.medianRow).sort((a,b)=>a-b)[Math.floor(all.length/2)]}px\n`);
  }
  process.exit(hard.length || jsErrors.length ? 1 : 0);
})();
