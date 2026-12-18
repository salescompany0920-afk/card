// 만다라트 페이지 회귀 테스트. 실행: node mandalart/tools/test.mjs  (일부만: node mandalart/tools/test.mjs evo)
// 페이지를 고친 뒤에는 반드시 전부 통과해야 커밋한다. 실패하면 종료 코드 1.
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

import http from 'node:http';
const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..', '..');
const KEY = 'mandalart.v2';
// 저장소를 로컬 http 로 띄운다(개선안 fetch 가 실제로 돈다). 개선안 응답은 테스트가 page.route 로 바꿔 끼운다.
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.js': 'text/javascript' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const f = path.resolve(ROOT, '.' + u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const PAGE = 'http://127.0.0.1:' + server.address().port + '/mandalart/index.html?test=1';

async function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_MODULE, 'playwright', '/opt/node-tools/node_modules/playwright/index.mjs'].filter(Boolean);
  for (const c of candidates) { try { return await import(c); } catch (e) { /* 다음 후보 */ } }
  throw new Error('playwright 모듈을 찾지 못했다. PLAYWRIGHT_MODULE 환경 변수로 경로를 지정한다.');
}
const { chromium } = await loadPlaywright();
const only = process.argv.slice(2);
const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail: cond ? '' : (detail === undefined ? '' : (typeof detail === 'string' ? detail : JSON.stringify(detail))) });
}
const overflow = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const stored = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mdl-test-'));
function tmpFile(name, obj) { const p = path.join(tmp, name); fs.writeFileSync(p, typeof obj === 'string' ? obj : JSON.stringify(obj)); return p; }

// ---- 날짜 도우미 (페이지와 같은 규칙) ----
const pad = n => (n < 10 ? '0' : '') + n;
const dayKey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const monthKey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1);
function weekKey(d) {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = x.getUTCDay() || 7; x.setUTCDate(x.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(x.getUTCFullYear(), 0, 1));
  return x.getUTCFullYear() + '-W' + pad(Math.ceil((((x - y0) / 86400000) + 1) / 7));
}
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const mondayOf = d => addDays(d, -((d.getDay() + 6) % 7));

async function newPage(browser, { width = 1280, height = 900, scheme = 'light', state = null, now = null, packs = null, raw = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme });
  if (now) await ctx.addInitScript(t => { window.__MDL_NOW = t; }, now);
  // 기본은 '저장소 개선안 없음'(실제 packs/ 에 무엇이 있든 테스트가 흔들리지 않게)
  await ctx.route('**/mandalart/packs/**', route => {
    const name = route.request().url().split('/packs/')[1];
    if (!packs) return route.fulfill({ status: 200, contentType: 'application/json', body: name.startsWith('index.json') ? '{"packs":[]}' : '{}' });
    if (name.startsWith('index.json')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ packs: Object.keys(packs) }) });
    const body = packs[name.split('?')[0]];
    return body ? route.fulfill({ status: 200, contentType: 'application/json', body: typeof body === 'string' ? body : JSON.stringify(body) }) : route.fulfill({ status: 404, body: '' });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.__msgs = [];
  page.on('dialog', d => { page.__msgs.push(d.message()); d.accept().catch(() => {}); });
  await page.goto(PAGE);
  if (state || raw !== null) { await page.evaluate(([k, s]) => localStorage.setItem(k, s), [KEY, raw !== null ? raw : JSON.stringify(state)]); await page.reload(); }
  await page.waitForTimeout(150);
  return { ctx, page, errors };
}
// 기본 템플릿 상태를 얻는다(페이지가 저장한 것을 그대로 읽는다).
async function templateState(browser) {
  const { ctx, page } = await newPage(browser);
  await page.click('.tab[data-view=today]');
  await page.check('.todo input >> nth=0'); await page.uncheck('.todo input >> nth=0');
  const s = await stored(page); await ctx.close(); return s;
}

const suites = {};

suites.layout = async browser => {
  for (const [w, h] of [[390, 844], [768, 1024], [1280, 900]]) for (const scheme of ['light', 'dark']) {
    const { ctx, page, errors } = await newPage(browser, { width: w, height: h, scheme });
    const tag = `${w}/${scheme}`;
    check(`[layout ${tag}] 81칸`, await page.locator('.cell').count() === 81);
    check(`[layout ${tag}] 핵심 목표 문장`, (await page.textContent('#goal-text')).includes('손주'));
    check(`[layout ${tag}] 소망 타일 5개`, await page.locator('#wishes .wish').count() === 5);
    const tabs = await page.$$eval('.tab', els => els.map(e => e.dataset.view));
    for (const v of tabs) {
      await page.click(`.tab[data-view=${v}]`); await page.waitForTimeout(60);
      check(`[layout ${tag}] ${v} 탭 가로 넘침 없음`, await overflow(page) === 0, await overflow(page));
    }
    check(`[layout ${tag}] 콘솔 오류 없음`, errors.length === 0, errors);
    await ctx.close();
  }
};

suites.edit = async browser => {
  for (const w of [390, 1280]) {
    const { ctx, page, errors } = await newPage(browser, { width: w });
    if (w < 720) await page.click('.block.focused .cell.theme[data-t="0"]');
    await page.click('.cell[data-t="0"][data-i="0"]'); await page.waitForTimeout(350);
    const inp = page.locator('#p-body input[type=text] >> nth=0');
    await inp.click(); await page.keyboard.type('가나다');
    check(`[edit ${w}] 제목 입력 중 포커스 유지`, await page.evaluate(() => document.activeElement && document.activeElement.tagName === 'INPUT'));
    check(`[edit ${w}] 편집창 열림 시 inert 해제`, await page.evaluate(() => !document.getElementById('panel').inert));
    await page.fill('#p-body .addrow input', '테스트 실천 항목'); await page.click('#p-body .addrow button');
    await page.click('#p-close'); await page.waitForTimeout(350);
    check(`[edit ${w}] 닫은 뒤 inert + 포커스 복귀`, await page.evaluate(() => document.getElementById('panel').inert && document.activeElement.classList.contains('cell')));
    await page.click('.tab[data-view=today]');
    check(`[edit ${w}] 오늘 실천에 새 항목`, await page.locator('.todo .tx', { hasText: '테스트 실천 항목' }).count() === 1);
    const cb = page.locator('.todo li', { hasText: '테스트 실천 항목' }).locator('input');
    await cb.check(); await page.reload(); await page.click('.tab[data-view=today]');
    check(`[edit ${w}] 체크가 새로고침 뒤 유지`, await page.locator('.todo li', { hasText: '테스트 실천 항목' }).locator('input').isChecked());
    check(`[edit ${w}] 연속 일수 표시`, await page.locator('.todo li', { hasText: '테스트 실천 항목' }).locator('.streak').count() === 1);
    await page.click('#menu summary'); await page.keyboard.press('Escape');
    check(`[edit ${w}] Escape로 메뉴 닫힘`, await page.evaluate(() => !document.getElementById('menu').open));
    if (w < 720) {
      await page.click('#menu summary');
      check(`[edit ${w}] 메뉴가 화면 안`, await page.evaluate(() => document.querySelector('.menu-list').getBoundingClientRect().left >= 0));
      await page.keyboard.press('Escape');
    }
    check(`[edit ${w}] 오류 없음`, errors.length === 0, errors);
    await ctx.close();
  }
};

suites.review = async browser => {
  const { ctx, page, errors } = await newPage(browser);
  await page.click('.tab[data-view=review]');
  await page.fill('#rv-good', '좋았음'); await page.click('#rv-save');
  check('[review] 리뷰 저장', await page.locator('#rv-list li').count() === 1);
  await page.click('.tab[data-view=system]');
  await page.locator('#chk-form input[type=range]').nth(0).fill('9');
  await page.fill('#chk-note', '메모');
  await page.check('#rit-0');
  check('[review] 저장 전 체크 입력이 재렌더에도 유지', await page.inputValue('#chk-form input[type=range] >> nth=0') === '9' && await page.inputValue('#chk-note') === '메모');
  await page.click('#chk-form .btn'); await page.locator('#chk-form input[type=range]').nth(1).fill('2'); await page.click('#chk-form .btn');
  const s = await stored(page);
  check('[review] 같은 주 체크는 1건으로 갱신', s.system.checkins.length === 1 && s.system.checkins[0].s[0] === 9 && s.system.checkins[0].s[1] === 2, s.system.checkins);
  check('[review] 목표 카드에 최근 행복 점수', (await page.locator('#goal-stats .stat b').nth(2).textContent()) !== '–');
  await page.click('.tab[data-view=today]');
  check('[review] 분기·연간 리듬은 오늘 실천에 없음', await page.locator('.todo .tx', { hasText: 'Bull' }).count() === 0);
  check('[review] 오류 없음', errors.length === 0, errors);
  await ctx.close();
};

suites.importExport = async browser => {
  const base = await templateState(browser);
  const { ctx, page, errors } = await newPage(browser, { state: base });
  const before = JSON.stringify(await stored(page));
  const bad1 = JSON.parse(before); bad1.themes[0].cells[0].actions = [{}];
  await page.setInputFiles('#file-import', tmpFile('bad1.json', bad1)); await page.waitForTimeout(200);
  check('[import] 실천 항목이 깨진 파일 거부', JSON.stringify(await stored(page)) === before);
  const bad2 = JSON.parse(before); bad2.system.rituals[0].freq = 'toString';
  await page.setInputFiles('#file-import', tmpFile('bad2.json', bad2)); await page.waitForTimeout(200);
  check('[import] 프로토타입 키 주기 거부', JSON.stringify(await stored(page)) === before);
  await page.setInputFiles('#file-import', tmpFile('bad3.json', '{not json')); await page.waitForTimeout(200);
  check('[import] JSON 아님 거부', JSON.stringify(await stored(page)) === before);
  const good = JSON.parse(before); good.goal = '가져온 목표'; delete good.system;
  await page.setInputFiles('#file-import', tmpFile('good.json', good)); await page.waitForTimeout(200);
  const after = await stored(page);
  check('[import] 유효한 파일 적용 + system 보강', after.goal === '가져온 목표' && Array.isArray(after.system.rituals) && after.system.rituals.length > 0);
  check('[import] 81칸 유지', await page.locator('.cell').count() === 81);
  check('[import] 오류 없음', errors.length === 0, errors);
  await ctx.close();
  // 저장본의 system만 깨졌을 때 테마는 보존
  const broken = JSON.parse(before); broken.themes[0].cells[0].title = '내칸'; broken.system = { rituals: 'x' };
  const r = await newPage(browser, { state: broken });
  const kept = await r.page.evaluate(() => document.querySelector('.cell[data-t="0"][data-i="0"] .t').textContent);
  check('[import] system만 깨진 저장본은 테마 보존', kept === '내칸', kept);
  await r.ctx.close();
};

suites.v3 = async browser => {
  const base = await templateState(browser);
  const old = JSON.parse(JSON.stringify(base)); delete old.tpl; old.themes[0].cells[0].title = '내가고친칸'; old.reviews = [{ date: '2026-01-01', week: '2026-W01', good: 'a', bad: 'b', next: 'c' }];
  const { ctx, page, errors } = await newPage(browser, { state: old });
  check('[v3] 예전 저장본에 배너 표시', await page.isVisible('#v3bar'));
  check('[v3] 적용 전에는 소망 타일 숨김', !(await page.isVisible('#wishes')));
  await page.click('#v3-apply'); await page.waitForTimeout(150);
  let s = await stored(page);
  check('[v3] 적용 후 tpl 3, 칸 교체, 리뷰 유지', s.tpl === 3 && s.themes[0].cells[0].title === '수면' && s.reviews.length === 1, { tpl: s.tpl, t: s.themes[0].cells[0].title });
  check('[v3] 적용 후 배너 숨김·타일 표시', !(await page.isVisible('#v3bar')) && await page.locator('#wishes .wish').count() === 5);
  await page.click('#menu summary'); await page.click('#btn-undo3'); await page.waitForTimeout(150);
  s = await stored(page);
  check('[v3] 되돌리기', s.themes[0].cells[0].title === '내가고친칸' && s.tpl === undefined);
  check('[v3] 오류 없음', errors.length === 0, errors);
  await ctx.close();
};

suites.suggestions = async browser => {
  const { ctx, page, errors } = await newPage(browser);
  await page.click('.tab[data-view=system]');
  const det = page.locator('#sugg-list details').nth(0);
  await det.locator('summary').click();
  const n0 = (await stored(page) || { themes: [] }).themes.length;
  const label = await det.locator('.sugg li .tx b').first().textContent();
  await det.locator('.add').first().click(); await page.waitForTimeout(80);
  const s = await stored(page);
  const hits = s.themes[0].cells.flatMap(c => c.actions).filter(a => a.text === label);
  check('[suggest] 제안 1건이 정확히 한 번 추가', hits.length === 1 && !!hits[0].pid, hits.length);
  check('[suggest] 추가 뒤 버튼 비활성', await det.locator('.add').first().isDisabled());
  check('[suggest] 열어 둔 테마가 유지', await det.evaluate(d => d.open));
  check('[suggest] 새 칸에 연결된 제안', await page.locator('#sugg-list .tx', { hasText: '출산·육아 팀' }).count() >= 1 && await page.locator('#sugg-list .tx', { hasText: '노후·연금' }).count() >= 1);
  check('[suggest] 오류 없음', errors.length === 0 && n0 >= 0, errors);
  await ctx.close();
};

suites.print = async browser => {
  const { ctx, page } = await newPage(browser, { width: 1123, height: 794, scheme: 'dark' });
  await page.click('.tab[data-view=today]');
  await page.emulateMedia({ media: 'print' });
  const r = await page.evaluate(() => ({ board: getComputedStyle(document.getElementById('view-board')).display, bg: getComputedStyle(document.querySelector('.cell:not(.theme):not(.core)')).backgroundColor, top: getComputedStyle(document.querySelector('.topbar')).display }));
  check('[print] 다른 탭에서도 보드만 인쇄', r.board === 'block' && r.top === 'none', r);
  check('[print] 다크 스킴에서도 흰 배경', r.bg === 'rgb(255, 255, 255)', r.bg);
  await ctx.close();
};

// ---- 실행 ----
const extra = path.join(here, 'test-grow.mjs');
if (fs.existsSync(extra)) { const m = await import(extra); Object.assign(suites, m.default({ check, newPage, stored, templateState, tmpFile, overflow, dayKey, monthKey, weekKey, addDays, mondayOf, KEY })); }

const browser = await chromium.launch();
const names = Object.keys(suites).filter(n => !only.length || only.includes(n));
for (const n of names) {
  try { await suites[n](browser); }
  catch (e) { check(`[${n}] 테스트 실행 중 예외`, false, String(e && e.stack || e).split('\n').slice(0, 4).join(' | ')); }
}
await browser.close();
server.close();
fs.rmSync(tmp, { recursive: true, force: true });
const failed = results.filter(r => !r.ok);
for (const r of failed) console.log('FAIL', r.name, r.detail ? '→ ' + r.detail : '');
console.log(`${results.length - failed.length}/${results.length} 통과` + (only.length ? ` (${names.join(', ')})` : ''));
process.exit(failed.length ? 1 : 0);
