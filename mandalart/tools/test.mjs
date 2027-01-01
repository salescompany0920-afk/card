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
  const multi = await page.evaluate(() => [...document.querySelectorAll('#sugg-list .why')].map(w => [...w.querySelectorAll('a')].map(a => a.textContent + '|' + a.href.slice(0, 8) + '|' + a.rel)).filter(l => l.length > 1));
  check('[suggest] 출처가 둘 이상인 제안은 링크를 따로 건다', multi.length >= 2 && multi.every(l => l.every((x, k) => x.startsWith('출처' + (k + 1) + '|https://') && x.includes('noopener'))), multi.slice(0, 2));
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

// ---- 새해 설계 · 오늘의 지혜 ----
suites.newyear = async browser => {
  const NOW = '2027-01-02T09:00:00';
  for (const w of [320, 390, 1280]) {
    const { ctx, page, errors } = await newPage(browser, { width: w, height: 800, now: NOW });
    check(`[newyear ${w}] 1월에 새해 설계 안내가 보임`, await page.isVisible('#yearbar') && (await page.textContent('#yearbar-text')).includes('2027'));
    check(`[newyear ${w}] 안내가 있어도 가로 넘침 없음`, await overflow(page) === 0, await overflow(page));
    await page.click('#year-go');
    check(`[newyear ${w}] 지금 하기 → 리뷰 탭의 설계 카드`, await page.isVisible('#year-card') && (await page.textContent('#year-card h2')).includes('2027 새해 설계'));
    check(`[newyear ${w}] 설계 화면 가로 넘침 없음`, await overflow(page) === 0, await overflow(page));
    check(`[newyear ${w}] 지금 하기 뒤 포커스가 설계 제목으로 가고 제목이 상단 막대에 가리지 않음`, await page.evaluate(() => { const h = document.querySelector('#year-card h2'), r = h.getBoundingClientRect(), top = document.elementFromPoint(r.left + 8, r.top + r.height / 2); return document.activeElement === h && !!top && (top === h || h.contains(top)); }));
    await page.fill('#yr-keep', 'https://example.com/' + 'a'.repeat(40));
    check(`[newyear ${w}] 빈칸 없는 긴 글을 넣어도 가로 넘침 없음`, await overflow(page) === 0, await overflow(page));
    check(`[newyear ${w}] 오류 없음`, errors.length === 0, errors);
    await ctx.close();
  }
  const before = await templateState(browser);
  const { ctx, page, errors } = await newPage(browser, { state: before, now: NOW });
  await page.click('.tab[data-view=review]');
  check('[newyear] 리뷰 탭에서는 안내 막대를 숨김', !(await page.isVisible('#yearbar')));
  await page.fill('#yr-word', '   '); await page.click('#year-card >> text=새해 설계 저장');
  check('[newyear] 빈칸뿐이면 저장하지 않음', (await page.textContent('#toast')).includes('한 줄 이상') && (await stored(page)).year['2027'] === undefined);
  check('[newyear] 빠질 날 기본값은 주 1번', await page.inputValue('#yr-skip') === '1', await page.inputValue('#yr-skip'));
  await page.fill('#yr-keep', '아침 운동'); await page.fill('#yr-drop', '야식'); await page.fill('#yr-learn', '일찍 자면 다음 날이 쉽다');
  await page.fill('#yr-word', '덜 하고, 끝까지 한다');
  const chips = page.locator('#year-card .chip');
  check('[newyear] 집중 테마 후보 8개', await chips.count() === 8, await chips.count());
  await chips.nth(0).click();
  check('[newyear] 테마를 골라도 포커스가 그 단추에 남음', await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('chip') && document.activeElement.textContent === '건강'));
  await chips.nth(2).click(); await chips.nth(5).click();
  check('[newyear] 고른 뒤에도 적어 둔 글이 남음', await page.inputValue('#yr-word') === '덜 하고, 끝까지 한다' && await page.inputValue('#yr-keep') === '아침 운동');
  await page.locator('#year-card .chip').nth(6).click();
  check('[newyear] 집중 테마는 3개까지', await page.locator('#year-card .chip.on').count() === 3 && (await page.textContent('#toast')).includes('3개까지'), await page.locator('#year-card .chip.on').count());
  await page.fill('#yr-goal-0', '7시간 수면이 기본이 된다');
  await page.fill('#yr-first', '평일 아침 양치 뒤 스쿼트 10개');
  await page.fill('#yr-joy', '좋아하는 음악을 튼다'); await page.selectOption('#yr-skip', '2'); await page.fill('#yr-tell', '테스트친구');
  // 쓰다 만 내용은 새로고침해도 남는다(이 기기에만, 저장하면 지운다)
  await page.reload(); await page.waitForTimeout(150); await page.click('.tab[data-view=review]');
  check('[newyear] 쓰다 만 설계는 새로고침해도 남음', await page.inputValue('#yr-word') === '덜 하고, 끝까지 한다' && await page.inputValue('#yr-goal-0') === '7시간 수면이 기본이 된다' && await page.inputValue('#yr-skip') === '2' && await page.locator('#year-card .chip.on').count() === 3, await page.inputValue('#yr-word'));
  check('[newyear] 쓰다 만 설계는 만다라트 데이터에 들어가지 않음', (await stored(page)).year['2027'] === undefined);
  await page.click('#year-card >> text=새해 설계 저장');
  const st = await stored(page);
  const yp = st.year && st.year['2027'];
  check('[newyear] 저장: 날짜·문장·집중 테마·목표·첫 행동', !!yp && yp.at === '2027-01-02' && yp.word === '덜 하고, 끝까지 한다' && JSON.stringify(yp.focus) === '[0,2,5]' && yp.goals[0] === '7시간 수면이 기본이 된다' && yp.first.includes('스쿼트') && yp.back.drop === '야식', JSON.stringify(yp));
  check('[newyear] 저장: 좋은 점·빠질 날·알릴 사람', yp.joy === '좋아하는 음악을 튼다' && yp.skip === 2 && yp.tell === '테스트친구', JSON.stringify(yp));
  check('[newyear] 저장: 고른 테마의 이름도 함께', yp.names && yp.names[0] === '건강' && Object.keys(yp.names).join() === '0,2,5', JSON.stringify(yp.names));
  check('[newyear] 저장하면 쓰다 만 내용은 지움', await page.evaluate(k => localStorage.getItem(k + '.yeardraft'), KEY) === null);
  check('[newyear] 변경 기록에는 설계 문장·이름이 들어가지 않음', !/덜 하고|테스트친구|아침 운동|스쿼트|야식/.test(JSON.stringify(st.evo.log)) && st.evo.log.some(l => l.kind === 'year' || /새해 설계/.test(JSON.stringify(l))), JSON.stringify(st.evo.log).slice(0, 300));
  check('[newyear] 저장 뒤 포커스는 설계 제목', await page.evaluate(() => document.activeElement === document.querySelector('#year-card h2')));
  check('[newyear] 올해 설계면 오늘 실천에 보인다고 안내', (await page.textContent('#toast')).includes('오늘 실천 탭 맨 위에 보인다'));
  check('[newyear] 요약에 빠질 날과 알릴 사람', (await page.textContent('#year-card dl')).includes('주 2번까지는') && (await page.textContent('#year-card dl')).includes('테스트친구'));
  check('[newyear] 저장해도 칸·항목 구조는 그대로', JSON.stringify(st.themes) === JSON.stringify(before.themes) && st.goal === before.goal);
  check('[newyear] 저장은 되돌리기 지점을 만들지 않음(기록이라서)', await page.evaluate(k => localStorage.getItem(k + '.snaps'), KEY) === null);
  check('[newyear] 저장 뒤 요약 보기로 바뀜', await page.locator('#year-card dl').count() === 1 && (await page.textContent('#year-card')).includes('덜 하고, 끝까지 한다') && await page.locator('#yr-word').count() === 0);
  check('[newyear] 리뷰 목록에 올해 집중 표시 3개', await page.locator('#prog-list .focus').count() === 3, await page.locator('#prog-list .focus').count());
  await page.click('.tab[data-view=today]');
  check('[newyear] 저장 뒤 안내 막대 사라짐', !(await page.isVisible('#yearbar')));
  check('[newyear] 오늘 실천 맨 위에 올해의 한 문장', await page.isVisible('#today-now') && (await page.textContent('#today-now .now-year')).includes('덜 하고, 끝까지 한다') && (await page.textContent('#today-now .now-year')).includes('건강'));
  await page.reload(); await page.waitForTimeout(150);
  check('[newyear] 새로고침 뒤에도 유지', (await stored(page)).year['2027'].word === '덜 하고, 끝까지 한다');
  await page.click('.tab[data-view=review]');
  await page.click('#yr-edit');
  check('[newyear] 고치기: 포커스는 첫 칸', await page.evaluate(() => document.activeElement && document.activeElement.id === 'yr-keep'));
  await page.fill('#yr-word', '취소할 문장'); await page.click('#year-card >> text=취소');
  check('[newyear] 취소: 저장본 그대로, 쓰던 내용은 버림, 포커스는 고치기', (await stored(page)).year['2027'].word === '덜 하고, 끝까지 한다' && (await page.textContent('#year-card dl')).includes('덜 하고, 끝까지 한다') && await page.evaluate(k => localStorage.getItem(k + '.yeardraft'), KEY) === null && await page.evaluate(() => document.activeElement && document.activeElement.id === 'yr-edit'));
  await page.click('#yr-edit');
  check('[newyear] 고치기: 저장한 값이 채워짐', await page.inputValue('#yr-word') === '덜 하고, 끝까지 한다' && await page.locator('#year-card .chip.on').count() === 3 && await page.inputValue('#yr-skip') === '2' && await page.inputValue('#yr-tell') === '테스트친구');
  // 고치는 동안 다른 창이 저장하면: 알리고, 저장할 때 한 번 묻는다
  await page.fill('#yr-joy', '쓰던 중');
  const p2 = await ctx.newPage(); await p2.goto(PAGE); await p2.waitForTimeout(150);
  await p2.click('.tab[data-view=review]'); await p2.click('#yr-edit'); await p2.fill('#yr-word', '둘째 창에서 고침'); await p2.click('#year-card >> text=새해 설계 저장'); await p2.waitForTimeout(100); await p2.close();
  await page.waitForTimeout(250);
  check('[newyear] 다른 창에서 저장하면 쓰던 화면에 알림', await page.locator('#yr-moved').count() === 1 && await page.inputValue('#yr-word') === '덜 하고, 끝까지 한다', await page.locator('#yr-moved').count());
  await page.fill('#yr-word', '<img src=x onerror=alert(1)>');
  await page.click('#year-card >> text=새해 설계 저장');
  check('[newyear] 다른 창 저장본을 덮어쓰기 전에 묻는다', page.__msgs.some(m => m.includes('다른 창에서')), page.__msgs);
  check('[newyear] 입력은 글자로만 표시(스크립트 실행 없음)', await page.locator('#year-card img').count() === 0 && (await page.textContent('#year-card')).includes('<img src=x') && page.__msgs.every(m => m !== '1'));
  // 백업·가져오기 왕복
  const raw = JSON.stringify(await stored(page));
  const f = tmpFile('year-backup.json', raw);
  await page.evaluate(k => localStorage.removeItem(k), KEY); await page.reload(); await page.waitForTimeout(150);
  check('[newyear] 초기화하면 설계 없음', (await stored(page)) === null && await page.isVisible('#yearbar'));
  await page.setInputFiles('#file-import', f); await page.waitForTimeout(250);
  check('[newyear] 백업을 가져오면 설계가 돌아옴', ((await stored(page)).year['2027'] || {}).first === '평일 아침 양치 뒤 스쿼트 10개');
  await page.click('.tab[data-view=review]'); await page.click('#yr-edit');
  check('[newyear] 가져온 설계를 고치면 가져온 내용이 채워짐(빈 폼이 아님)', await page.inputValue('#yr-first') === '평일 아침 양치 뒤 스쿼트 10개' && await page.inputValue('#yr-word') === (await stored(page)).year['2027'].word && await page.locator('#yr-moved').count() === 0, await page.inputValue('#yr-first'));
  await page.click('#year-card >> text=취소');
  check('[newyear] 오류 없음', errors.length === 0, errors);
  await ctx.close();

  // 매달 1일: 다시 시작 안내 · 깨진 값은 버리고 나머지는 지킴
  const base = await templateState(browser);
  base.year = { '2027': { at: '2027-01-02', word: '다시', back: {}, focus: [1, 1, 99], goals: { 1: 'x' }, first: 'f' }, 'zzzz': { at: '2027-01-02' }, '2026': 'broken' };
  const daily0 = base.themes[0].cells[0].actions[0];
  ['2027-01-05', '2027-01-06', '2027-01-20'].forEach(k => { daily0.done[k] = true; });
  const b = await newPage(browser, { state: base, now: '2027-02-01T08:00:00' });
  await b.page.click('.tab[data-view=today]');
  check('[newyear] 매달 1일에 다시 시작 안내', await b.page.locator('#today-now .now-restart').count() === 1);
  check('[newyear] 다시 시작 안내는 지난달 기록부터 보여 줌', (await b.page.textContent('#today-now .now-restart')).includes('지난달에 체크한 날은 3일'));
  check('[newyear] 체크 전에는 돌아온 날 문구 없음', !(await b.page.isVisible('#now-comeback')));
  check('[newyear] 읽지 못해 버린 설계가 있으면 원본을 백업', await b.page.evaluate(k => Object.keys(localStorage).some(x => x.indexOf(k + '.bak-') === 0), KEY));
  const yOf = n => b.page.evaluate(i => document.querySelectorAll('.todo input')[i].getBoundingClientRect().top, n);
  const y1 = await yOf(1);
  await b.page.check('.todo input >> nth=0');
  check('[newyear] 돌아온 날 문구가 떠도 체크 목록이 밀리지 않음', Math.abs((await yOf(1)) - y1) < 1, [y1, await yOf(1)]);
  const st2b = await stored(b.page);
  check('[newyear] 깨진 해는 버리고 데이터는 유지', Object.keys(st2b.year).join() === '2027' && JSON.stringify(st2b.year['2027'].focus) === '[1]' && st2b.themes.length === 8, Object.keys(st2b.year || {}));
  check('[newyear] 쉬다가 오늘 체크하면 돌아온 날 문구', await b.page.isVisible('#now-comeback') && (await b.page.textContent('#now-comeback')).includes('11일 쉬고') && (await b.page.textContent('#toast')).includes('11일 쉬고'), await b.page.textContent('#now-comeback'));
  check('[newyear] 깨진 값이 있어도 복구 모드로 가지 않음', !(await b.page.isVisible('#recovery')) && b.errors.length === 0, b.errors);
  await b.ctx.close();
  const late = await newPage(browser, { state: base, now: '2027-12-20T08:00:00' });
  await late.page.click('.tab[data-view=review]');
  check('[newyear] 12월 15일 뒤: 다음 해 설계 화면 + 올해 설계는 목록에 전부', (await late.page.textContent('#year-card h2')).includes('2028 새해 설계') && (await late.page.textContent('#year-card')).includes('다른 해의 설계 1건') && await late.page.locator('#yr-word').count() === 1 && (await late.page.textContent('#yr-past')).includes('첫 2주에 할 가장 작은 행동'));
  await late.page.evaluate(() => { document.getElementById('yr-past').open = true; }); await late.page.click('#yr-edit-cur');
  check('[newyear] 연말까지 올해 설계를 고칠 수 있음', (await late.page.textContent('#year-card h2')).includes('2027 새해 설계') && await late.page.inputValue('#yr-word') === '다시');
  await late.page.click('#year-card >> text=취소');
  check('[newyear] 취소하면 다음 해 설계 화면으로', (await late.page.textContent('#year-card h2')).includes('2028 새해 설계'));
  check('[newyear] 취소 뒤 포커스가 사라지지 않음(설계 제목으로)', await late.page.evaluate(() => document.activeElement === document.querySelector('#year-card h2')));
  await late.page.fill('#yr-word', '내년 문장'); await late.page.click('#year-card >> text=새해 설계 저장');
  check('[newyear] 다음 해 설계를 저장하면 1월 1일부터 보인다고 안내', (await late.page.textContent('#toast')).includes('1월 1일부터') && (await stored(late.page)).year['2028'].word === '내년 문장');
  await late.page.click('.tab[data-view=today]');
  check('[newyear] 연말까지는 올해 문장이 그대로 보임', (await late.page.textContent('#today-now .now-year')).includes('다시') && !(await late.page.textContent('#today-now .now-year')).includes('내년 문장'));
  await late.ctx.close();
  const c = await newPage(browser, { state: base, now: '2027-02-02T08:00:00' });
  await c.page.click('.tab[data-view=today]');
  check('[newyear] 1일이 아니면 다시 시작 안내 없음', await c.page.locator('#today-now .now-restart').count() === 0);
  check('[newyear] 2월에 설계가 있으면 안내 막대 없음', !(await c.page.isVisible('#yearbar')));
  await c.ctx.close();
  // 3월 이후·설계 없음: 막대 없음. '일주일 뒤에' 는 7일 동안 숨김
  const d = await newPage(browser, { now: '2027-03-05T08:00:00' });
  check('[newyear] 3월에는 안내 막대 없음', !(await d.page.isVisible('#yearbar')));
  await d.ctx.close();
  const e = await newPage(browser, { now: '2026-12-20T08:00:00' });
  check('[newyear] 12월 15일 뒤에는 다음 해 설계를 권함', await e.page.isVisible('#yearbar') && (await e.page.textContent('#yearbar-text')).includes('2027'));
  await e.page.click('#year-later');
  check('[newyear] 일주일 뒤에 → 숨김', !(await e.page.isVisible('#yearbar')));
  await e.page.reload(); await e.page.waitForTimeout(150);
  check('[newyear] 새로고침해도 숨김', !(await e.page.isVisible('#yearbar')));
  const snooze = async (nowStr, later) => { const x = await newPage(browser, { now: nowStr }); await x.page.evaluate(([k, v]) => localStorage.setItem(k + '.prefs', JSON.stringify({ yearLater: v })), [KEY, later]); await x.page.reload(); await x.page.waitForTimeout(150); const vis = await x.page.isVisible('#yearbar'); await x.ctx.close(); return vis; };
  check('[newyear] 미룬 지 6일째는 숨김, 7일째는 다시 보임', !(await snooze('2026-12-26T08:00:00', '2026-12-27')) && await snooze('2026-12-27T08:00:00', '2026-12-27'));
  check('[newyear] 틀린 날짜·먼 날짜로는 영영 숨지 않음', await snooze('2026-12-26T08:00:00', 'zzzz') && await snooze('2026-12-26T08:00:00', '2099-01-01'));
  check('[newyear] 미루기는 만다라트 데이터를 건드리지 않음', (await stored(e.page)) === null);
  await e.ctx.close();
  // 쓰는 중에 12월 15일이 돼도 쓰던 화면에 머문다. 안내 막대로 넘어가면 다음 해 폼이고, 쓰던 내용은 이어 쓸 수 있다
  const m = await newPage(browser, { now: '2026-12-14T23:50:00' });
  await m.page.click('.tab[data-view=review]');
  await m.page.fill('#yr-word', '자정 전에 쓰던 문장');
  await m.page.evaluate(() => { window.__MDL_NOW = '2026-12-15T00:01:00'; window.dispatchEvent(new Event('focus')); }); await m.page.waitForTimeout(150);
  check('[newyear] 쓰는 중에 날짜가 넘어가도 쓰던 해의 화면에 머묾', (await m.page.textContent('#year-card h2')).includes('2026 새해 설계') && await m.page.inputValue('#yr-word') === '자정 전에 쓰던 문장', await m.page.textContent('#year-card h2'));
  await m.page.click('.tab[data-view=today]'); await m.page.click('#year-go');
  check('[newyear] 안내 막대의 지금 하기는 권하는 해의 폼으로 감', (await m.page.textContent('#year-card h2')).includes('2027 새해 설계') && await m.page.inputValue('#yr-word') === '' && await m.page.locator('#yr-resume-cur').count() === 1, await m.page.textContent('#year-card h2'));
  await m.page.click('#yr-resume-cur');
  check('[newyear] 이어서 쓰기: 쓰던 문장이 돌아옴', (await m.page.textContent('#year-card h2')).includes('2026 새해 설계') && await m.page.inputValue('#yr-word') === '자정 전에 쓰던 문장');
  await m.ctx.close();
  // 올해 설계를 고치다 지금 하기로 넘어가면 다음 해에 저장된다(올해 설계를 덮어쓰지 않는다)
  const s26 = await templateState(browser);
  s26.year = { '2026': { at: '2026-01-03', word: '올해 문장', back: {}, focus: [0], goals: {}, first: 'f' } };
  const yg = await newPage(browser, { state: s26, now: '2026-12-20T08:00:00' });
  await yg.page.click('.tab[data-view=review]');
  await yg.page.evaluate(() => { document.getElementById('yr-past').open = true; }); await yg.page.click('#yr-edit-cur');
  await yg.page.click('.tab[data-view=today]'); await yg.page.click('#year-go');
  check('[newyear] 올해 설계를 고치다 지금 하기를 누르면 다음 해 폼', (await yg.page.textContent('#year-card h2')).includes('2027 새해 설계'), await yg.page.textContent('#year-card h2'));
  await yg.page.fill('#yr-word', '내년 문장'); await yg.page.click('#year-card >> text=새해 설계 저장');
  const gy = (await stored(yg.page)).year;
  check('[newyear] 다음 해에 저장되고 올해 설계는 그대로', gy['2027'].word === '내년 문장' && gy['2026'].word === '올해 문장' && yg.page.__msgs.length === 0, gy);
  await yg.ctx.close();
  // 12월 31일 자정: 고치던 올해 설계는 닫고, 치던 글이 새해 설계로 들어가지 않게 입력을 끊고 알린다
  const ny = await newPage(browser, { state: s26, now: '2026-12-31T23:58:00' });
  await ny.page.click('.tab[data-view=review]');
  await ny.page.evaluate(() => { document.getElementById('yr-past').open = true; }); await ny.page.click('#yr-edit-cur');
  await ny.page.fill('#yr-word', '자정 직전');
  await ny.page.evaluate(() => { window.__MDL_NOW = '2027-01-01T00:01:00'; window.dispatchEvent(new Event('focus')); }); await ny.page.waitForTimeout(150);
  check('[newyear] 해가 바뀌면 새해 폼으로 넘어가고 입력을 끊음', (await ny.page.textContent('#year-card h2')).includes('2027 새해 설계') && await ny.page.inputValue('#yr-word') === '' && await ny.page.evaluate(() => document.activeElement === document.querySelector('#year-card h2')) && (await ny.page.textContent('#toast')).includes('날짜가 바뀌어'), await ny.page.textContent('#toast'));
  check('[newyear] 해가 바뀌어도 저장된 지난 설계는 그대로', (await stored(ny.page)).year['2026'].word === '올해 문장');
  await ny.ctx.close();
  // 두 창: 아직 손대지 않은 창은 다른 창의 초안을 따라가고, 쓰는 중인 창에는 한 번 알린다
  const tw = await newPage(browser, { now: NOW });
  const B = await tw.ctx.newPage(); await B.goto(PAGE); await B.waitForTimeout(150);
  await tw.page.click('.tab[data-view=review]'); await tw.page.fill('#yr-word', 'A가 쓴 문장'); await B.waitForTimeout(250);
  check('[newyear] 손대지 않은 창은 다른 창의 초안을 따라감', await B.inputValue('#yr-word') === 'A가 쓴 문장', await B.inputValue('#yr-word'));
  await B.click('.tab[data-view=review]'); await B.fill('#yr-first', 'B가 더한 줄'); await tw.page.waitForTimeout(250);
  const dr2 = await B.evaluate(k => JSON.parse(localStorage.getItem(k + '.yeardraft') || '{}'), KEY);
  check('[newyear] 두 창에서 이어 써도 먼저 쓴 내용이 지워지지 않음', !!dr2['2027'] && dr2['2027'].plan.word === 'A가 쓴 문장' && dr2['2027'].plan.first === 'B가 더한 줄', dr2);
  check('[newyear] 쓰는 중인 창에는 다른 창도 쓰고 있다고 알림', (await tw.page.textContent('#toast')).includes('다른 창에서도'), await tw.page.textContent('#toast'));
  // 초기화하면 쓰다 만 설계도 지운다. 내용이 빈 초안은 없는 것으로 본다
  await B.close();
  await tw.page.evaluate(() => document.getElementById('btn-reset').click()); await tw.page.waitForTimeout(250);
  check('[newyear] 초기화하면 쓰다 만 설계도 지움', await tw.page.evaluate(k => localStorage.getItem(k + '.yeardraft'), KEY) === null && await tw.page.inputValue('#yr-word') === '' && await tw.page.inputValue('#yr-first') === '');
  await tw.ctx.close();
  const ed = await newPage(browser, { now: '2026-12-20T08:00:00' });
  await ed.page.evaluate(k => localStorage.setItem(k + '.yeardraft', JSON.stringify({ '2026': { plan: { word: '   ', back: { keep: '' }, focus: [], skip: 2 }, base: 'null' }, '2020': { plan: { word: '옛 초안' }, base: 'null' } })), KEY);
  await ed.page.reload(); await ed.page.waitForTimeout(150); await ed.page.click('.tab[data-view=review]');
  check('[newyear] 내용이 빈 초안은 이어 쓰기 안내를 띄우지 않음', await ed.page.locator('#yr-resume-cur').count() === 0);
  await ed.page.fill('#yr-word', '새로 쓰는 문장');
  check('[newyear] 쓰는 김에 지난 해의 초안은 치움', await ed.page.evaluate(k => Object.keys(JSON.parse(localStorage.getItem(k + '.yeardraft') || '{}')).join(), KEY) === '2027', await ed.page.evaluate(k => localStorage.getItem(k + '.yeardraft'), KEY));
  await ed.page.fill('#yr-word', '');
  check('[newyear] 다 지우면 초안도 지움', await ed.page.evaluate(k => localStorage.getItem(k + '.yeardraft'), KEY) === null);
  await ed.ctx.close();
  // 테마 이름이 길거나 끝에 빈칸이 있어도 "지금 자리" 안내가 잘못 뜨지 않고, 다음에 열 때 백업도 만들지 않는다
  const sn = await templateState(browser);
  sn.themes[0].title = '이름이 아주 긴 테마 '.repeat(4); sn.themes[1].title = '끝에 빈칸 ';
  const nm = await newPage(browser, { state: sn, now: NOW });
  await nm.page.click('.tab[data-view=review]');
  await nm.page.click('#year-card .chip >> nth=0'); await nm.page.click('#year-card .chip >> nth=1'); await nm.page.fill('#yr-word', '이름 검사'); await nm.page.click('#year-card >> text=새해 설계 저장');
  check('[newyear] 이름이 길거나 끝에 빈칸이 있어도 지금 자리 안내가 잘못 뜨지 않음', !(await nm.page.textContent('#year-card dl')).includes('지금 자리'), await nm.page.textContent('#year-card dl'));
  await nm.page.reload(); await nm.page.waitForTimeout(150);
  check('[newyear] 그런 이름으로 저장해도 다음에 열 때 백업을 만들지 않음', !(await nm.page.evaluate(k => Object.keys(localStorage).some(x => x.indexOf(k + '.bak-') === 0), KEY)) && nm.errors.length === 0, nm.errors);
  await nm.ctx.close();
  // 복구 모드: 막대를 띄우지 않고, 저장하지 않고, 원본을 건드리지 않는다
  const RAWBAD = '{"themes": broken';
  const r = await newPage(browser, { raw: RAWBAD, now: NOW });
  check('[newyear] 복구 모드에서는 안내 막대 없음', await r.page.isVisible('#recovery') && !(await r.page.isVisible('#yearbar')));
  await r.page.click('.tab[data-view=review]'); await r.page.fill('#yr-word', '복구 모드 문장'); await r.page.click('#year-card >> text=새해 설계 저장');
  check('[newyear] 복구 모드에서는 저장하지 않고 원본 그대로', (await r.page.textContent('#toast')).includes('복구 모드') && await r.page.evaluate(k => localStorage.getItem(k), KEY) === RAWBAD);
  await r.ctx.close();
  // 근거 등급 표시
  const g = await newPage(browser, { now: NOW });
  await g.page.click('.tab[data-view=review]');
  const badge = await g.page.evaluate(() => { const x = document.querySelector('#year-card .evid .ev'); if(!x) return null; const c = getComputedStyle(x); return [c.fontWeight, c.backgroundColor]; });
  check('[newyear] 근거 등급 표시에 모양이 입혀짐', !!badge && +badge[0] >= 700 && badge[1] !== 'rgba(0, 0, 0, 0)', badge);
  await g.ctx.close();
};

suites.wisdom = async browser => {
  const NOW = '2027-01-02T09:00:00';
  const { ctx, page, errors } = await newPage(browser, { width: 360, height: 800, now: NOW });
  await page.click('.tab[data-view=today]');
  const n = await page.evaluate(() => document.querySelectorAll('#wisdom-card .wislist li').length);
  check('[wisdom] 지혜 구절이 실려 있음', n >= 20, n);
  check('[wisdom] 오늘 실천 맨 위에 한 구절', await page.isVisible('#today-now .now-wis') && (await page.textContent('#today-now .wis-ko')).length > 8);
  check('[wisdom] 모바일 가로 넘침 없음', await overflow(page) === 0, await overflow(page));
  const first = await page.textContent('#today-now .wis-ko');
  await page.reload(); await page.waitForTimeout(150); await page.click('.tab[data-view=today]');
  check('[wisdom] 같은 날에는 같은 구절', await page.textContent('#today-now .wis-ko') === first);
  await page.click('#today-now >> text=다른 구절');
  check('[wisdom] 다른 구절 버튼', await page.textContent('#today-now .wis-ko') !== first);
  const links = await page.evaluate(() => [...document.querySelectorAll('#wisdom-card .wislist a, #today-now .now-wis a')].map(a => [a.href, a.rel, a.target]));
  check('[wisdom] 출처 링크는 https·noopener·새 창', links.length >= n && links.every(l => l[0].startsWith('https://') && l[1].includes('noopener') && l[2] === '_blank'), links.filter(l => !l[0].startsWith('https://')).slice(0, 3));
  const todoBefore = await page.locator('#today-cards .todo').count();
  const stBefore = JSON.stringify(await stored(page));
  await page.click('#today-now >> text=숨기기');
  check('[wisdom] 숨기기 → 구절 카드 사라짐', await page.locator('#today-now .now-wis').count() === 0);
  check('[wisdom] 숨겨도 할 일·데이터는 그대로', await page.locator('#today-cards .todo').count() === todoBefore && JSON.stringify(await stored(page)) === stBefore);
  await page.reload(); await page.waitForTimeout(150); await page.click('.tab[data-view=today]');
  check('[wisdom] 새로고침해도 숨김 유지', await page.locator('#today-now .now-wis').count() === 0);
  await page.click('.tab[data-view=system]');
  check('[wisdom] 시스템 탭 가로 넘침 없음', await overflow(page) === 0, await overflow(page));
  await page.click('#wisdom-card >> text=오늘 실천 탭에 다시 보이기');
  await page.click('.tab[data-view=today]');
  check('[wisdom] 시스템 탭에서 다시 켬', await page.locator('#today-now .now-wis').count() === 1);
  const next = await newPage(browser, { now: '2027-01-03T09:00:00' });
  await next.page.click('.tab[data-view=today]');
  check('[wisdom] 다음 날에는 다음 구절', await next.page.textContent('#today-now .wis-ko') !== first);
  await next.ctx.close();
  // 모든 구절을 가장 좁은 화면에서 넘겨 본다(날마다 다른 구절이 뜨므로)
  const s3 = await newPage(browser, { width: 320, height: 700, now: '2027-01-02T08:00:00' });
  await s3.page.click('.tab[data-view=today]');
  let worst = 0; const seen = new Set();
  for (let k = 0; k < n; k++) { worst = Math.max(worst, await overflow(s3.page)); seen.add(await s3.page.textContent('#today-now .wis-ko')); await s3.page.click('#today-now >> text=다른 구절'); }
  check('[wisdom] 320px 에서 모든 구절이 넘치지 않음', worst === 0 && seen.size === n, [worst, seen.size, n]);
  check('[wisdom] 다른 구절을 눌러도 포커스가 그 단추에 남음', await s3.page.evaluate(() => !!document.activeElement && document.activeElement.textContent === '다른 구절'));
  await s3.page.click('.tab[data-view=system]');
  check('[wisdom] 하루 한 구절의 근거 목록', await s3.page.locator('#wisdom-card .evid li').count() >= 1 && await overflow(s3.page) === 0);
  await s3.ctx.close();
  check('[wisdom] 오류 없음', errors.length === 0, errors);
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
