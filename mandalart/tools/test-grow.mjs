// 성장 탭(자기개선 루프) 브라우저 시나리오. test.mjs 가 불러 쓴다.
export default function ({ check, newPage, stored, templateState, tmpFile, overflow, KEY }) {
  const NOW = '2026-12-14T10:00:00';
  // 기본 템플릿을 '도입 10주 전'으로 돌리고 수면만 매일 체크한 상태
  async function agedState(browser, mutate) {
    const s = await templateState(browser);
    s.evo.since = '2026-10-05'; s.evo.weeks = {};
    s.themes.forEach(th => th.cells.forEach(c => c.actions.forEach(a => { a.at = '2026-09-01'; a.done = {}; })));
    const sleep = s.themes[0].cells[0].actions[0];
    for (let d = new Date(2026, 9, 5); d <= new Date(2026, 11, 13); d.setDate(d.getDate() + 1)) {
      const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); sleep.done[k] = true;
    }
    if (mutate) mutate(s);
    return s;
  }
  const PACK = (items, extra) => Object.assign({ kind: 'mandalart-pack', schema: 1, id: 'test-pack-1', title: '테스트 개선안', date: '2026-12-14', items }, extra || {});
  const NOTE = { id: 'n1', type: 'note-append', target: { t: 0, i: 4, expect: '정기 검진' }, text: '검진 결과지는 사진으로 남긴다.', why: '테스트 근거', ev: 'm', verify: '원문 확인', src: ['https://example.org/a'] };
  const ADD = { id: 'a1', type: 'add-action', target: { t: 0, i: 4, expect: '정기 검진' }, action: { text: '검진 수치 4개 기록', freq: 'once' }, minutes: 15, swapHint: '없음(1회성)', why: '테스트 근거', ev: 'm', verify: '원문 확인', src: ['https://example.org/b'] };
  return {
    growLayout: async browser => {
      for (const w of [320, 360, 390, 1280]) {
        const { ctx, page, errors } = await newPage(browser, { width: w, height: 800 });
        await page.click('.tab[data-view=grow]'); await page.waitForTimeout(120);
        check(`[grow ${w}] 가로 넘침 없음`, await overflow(page) === 0, await overflow(page));
        check(`[grow ${w}] 여섯 구역 렌더`, await page.evaluate(() => ['g-sum', 'g-diag', 'g-inbox', 'g-trend', 'g-exp', 'g-ask', 'g-hist'].every(id => document.getElementById(id).children.length > 0)));
        check(`[grow ${w}] 첫날은 진단 없이 안내`, (await page.textContent('#g-diag')).includes('기록 있는 주가'));
        if (w <= 390) {
          const ok = await page.evaluate(() => [...document.querySelectorAll('.tab')].every(t => { const r = t.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 0.5 && r.width > 40; }));
          check(`[grow ${w}] 하단 탭 5개가 화면 안`, ok);
        }
        for (const v of ['today', 'review', 'system']) { await page.click(`.tab[data-view=${v}]`); check(`[grow ${w}] ${v} 넘침 없음`, await overflow(page) === 0); }
        check(`[grow ${w}] 오류 없음`, errors.length === 0, errors);
        await ctx.close();
      }
    },
    diagFlow: async browser => {
      const s = await agedState(browser);
      const { ctx, page, errors } = await newPage(browser, { state: s, now: NOW });
      await page.click('.tab[data-view=grow]');
      const st = await stored(page);
      check('[diag] 끝난 주가 얼려짐', Object.keys(st.evo.weeks).length >= 9 && st.evo.weeks['2026-W49'].rec === true, Object.keys(st.evo.weeks));
      const items = await page.$$eval('#g-diag .diag', ds => ds.map(d => d.textContent));
      check('[diag] 진단은 3건 이하', items.length > 0 && items.length <= 3, items.length);
      const card = page.locator('#g-diag .diag', { hasText: '주 3회 근력 운동' });
      check('[diag] 핵심 매주 항목의 막힘이 보임', await card.count() === 1, items);
      await card.locator('button', { hasText: '언제 할지 안 정했다' }).click();
      await page.locator('#g-diag .diag', { hasText: '주 3회 근력 운동' }).locator('input.grow-in').fill('월수금 퇴근 직후 헬스장');
      await page.locator('#g-diag .diag', { hasText: '주 3회 근력 운동' }).locator('button', { hasText: '신호 붙이기' }).click();
      const after = await stored(page);
      const ex = after.themes[0].cells[2].actions[0];
      check('[diag] 실행 신호 저장', ex.cue === '월수금 퇴근 직후 헬스장', ex);
      check('[diag] 되돌리기 지점 생김', await page.evaluate(k => JSON.parse(localStorage.getItem(k + '.snaps') || '[]').length, KEY) === 1);
      await page.click('.tab[data-view=today]');
      check('[diag] 오늘 실천에 신호 표시', await page.locator('.todo .cue', { hasText: '월수금' }).count() === 1);
      check('[diag] 원장 불변(신호 붙여도 지난 주 그대로)', JSON.stringify(after.evo.weeks) === JSON.stringify(st.evo.weeks));
      check('[diag] 오류 없음', errors.length === 0, errors);
      await ctx.close();
    },
    inbox: async browser => {
      const { ctx, page, errors } = await newPage(browser, { packs: { 'p1.json': PACK([NOTE, ADD]) } });
      await page.click('.tab[data-view=grow]'); await page.waitForTimeout(300);
      check('[inbox] 저장소 개선안 2건', await page.locator('#g-inbox .pitem').count() === 2, await page.textContent('#g-inbox'));
      await page.locator('#g-inbox .pitem', { hasText: '메모 덧붙임' }).locator('button', { hasText: '적용' }).click();
      let st = await stored(page);
      check('[inbox] 메모 덧붙임 적용', st.themes[0].cells[4].note.includes('검진 결과지는 사진으로 남긴다. [개선안 test-pack-1]'));
      check('[inbox] 결정 기록', st.evo.decisions['test-pack-1/n1'] && st.evo.decisions['test-pack-1/n1'].d === 'apply');
      check('[inbox] 결정한 제안은 받은함에서 빠짐', await page.locator('#g-inbox .pitem').count() === 1);
      await page.locator('#g-inbox .pitem').locator('button', { hasText: '거절' }).click();
      await page.locator('#g-inbox .pitem').locator('button', { hasText: '지금 시기 아님' }).click();
      st = await stored(page);
      check('[inbox] 거절 이유 기록', st.evo.decisions['test-pack-1/a1'].d === 'reject' && st.evo.decisions['test-pack-1/a1'].why === '지금 시기 아님');
      // 체크 하나 하고 되돌리기 → 메모만 원복, 체크·결정은 남음
      await page.click('.tab[data-view=today]'); await page.check('.todo input >> nth=0');
      await page.click('.tab[data-view=grow]');
      await page.locator('#g-hist .snaps button', { hasText: '이 지점으로' }).first().click();
      st = await stored(page);
      check('[inbox] 되돌리기: 메모 원복', !st.themes[0].cells[4].note.includes('[개선안 test-pack-1]'));
      check('[inbox] 되돌리기: 결정·체크 보존', st.evo.decisions['test-pack-1/n1'] && Object.keys(st.themes[0].cells[0].actions[0].done).length === 1);
      check('[inbox] 결정 코드', (await page.evaluate(() => window.MDL.decisionCode(JSON.parse(localStorage.getItem('mandalart.v2')), new Date()))).includes('test-pack-1/a1=RT'));
      check('[inbox] 오류 없음', errors.length === 0, errors);
      await ctx.close();
    },
    packGuard: async browser => {
      // 칸 이름을 바꾸면 적용 대신 칸 고르기
      const s = await templateState(browser); s.themes[0].cells[4].title = '검진(내가 바꿈)';
      const { ctx, page, errors } = await newPage(browser, { state: s, packs: { 'p1.json': PACK([NOTE]) } });
      await page.click('.tab[data-view=grow]'); await page.waitForTimeout(300);
      await page.locator('#g-inbox .pitem button', { hasText: '적용' }).click();
      check('[guard] 칸이 바뀌었다는 안내', (await page.textContent('#g-inbox')).includes('칸 이름이'));
      check('[guard] 아직 바뀌지 않음', !(await stored(page)).themes[0].cells[4].note.includes('[개선안 test-pack-1]'));
      await page.locator('#g-inbox .pitem button', { hasText: '적용' }).click();
      check('[guard] 고른 칸에 적용', (await stored(page)).themes[0].cells[4].note.includes('[개선안 test-pack-1]'));
      // 악성 저장소 pack 은 거부되고 받은함에 오르지 않음
      await ctx.close();
      const bad = PACK([Object.assign({}, NOTE, { src: ['javascript:alert(1)'] })], { id: 'bad-pack' });
      const r = await newPage(browser, { packs: { 'bad.json': bad } });
      await r.page.click('.tab[data-view=grow]'); await r.page.waitForTimeout(300);
      check('[guard] 악성 저장소 pack 거부', await r.page.locator('#g-inbox .pitem').count() === 0 && (await r.page.textContent('#g-inbox')).includes('거부한 파일 1개'));
      check('[guard] 오류 없음', errors.length === 0 && r.errors.length === 0, errors.concat(r.errors));
      await r.ctx.close();
    },
    packImport: async browser => {
      const { ctx, page, errors } = await newPage(browser);
      await page.click('.tab[data-view=grow]');
      const before = JSON.stringify(await stored(page));
      await page.setInputFiles('#pack-import', tmpFile('evil.json', PACK([Object.assign({}, NOTE, { src: ['javascript:alert(1)'] })], { id: 'evil-1' })));
      await page.waitForTimeout(200);
      check('[import] javascript: 출처 pack 거부', (await page.textContent('#g-inbox')).includes('가져오지 않았다') && JSON.stringify(await stored(page)) === before);
      const xss = PACK([Object.assign({}, NOTE, { text: '<img src=x onerror="window.__pwned=1">경고' })], { id: 'xss-1', personal: true });
      await page.setInputFiles('#pack-import', tmpFile('xss.json', xss)); await page.waitForTimeout(250);
      check('[import] 개인 pack 받은함에 들어옴', await page.locator('#g-inbox .phead', { hasText: '개인(채팅)' }).count() === 1);
      await page.locator('#g-inbox .pitem button', { hasText: '적용' }).click(); await page.waitForTimeout(150);
      check('[import] HTML 은 글자로만, 실행 안 됨', await page.evaluate(() => window.__pwned === undefined) && (await stored(page)).themes[0].cells[4].note.includes('<img'));
      await page.click('.tab[data-view=board]'); await page.click('.cell[data-t="0"][data-i="4"]'); await page.waitForTimeout(300);
      check('[import] 편집창에서도 실행 안 됨', await page.evaluate(() => window.__pwned === undefined));
      await page.click('#p-close');
      // 서로 다른 입력에 넣으면 종류를 알려 주고 거절
      await page.setInputFiles('#file-import', tmpFile('pk.json', PACK([NOTE]))); await page.waitForTimeout(200);
      check('[import] 백업 가져오기에 pack 파일 → 안내', page.__msgs.some(m => m.includes('개선안 파일')));
      const backup = await stored(page);
      await page.click('.tab[data-view=grow]');
      await page.setInputFiles('#pack-import', tmpFile('bk.json', backup)); await page.waitForTimeout(200);
      check('[import] pack 가져오기에 백업 파일 → 안내', (await page.textContent('#g-inbox')).includes('백업 파일'));
      check('[import] 오류 없음', errors.length === 0, errors);
      await ctx.close();
    },
    safety: async browser => {
      const s = await agedState(browser, x => { x.system.checkins = [{ week: '2026-W49', date: '2026-12-06', s: [4, 5, 5, 5, 5], note: '' }, { week: '2026-W50', date: '2026-12-13', s: [3, 5, 5, 5, 5], note: '' }]; });
      const { ctx, page, errors } = await newPage(browser, { state: s, now: NOW, packs: { 'p1.json': PACK([ADD, NOTE]) } });
      await page.click('.tab[data-view=grow]'); await page.waitForTimeout(300);
      const diag = await page.textContent('#g-diag');
      check('[safety] 안전 카드만', await page.locator('#g-diag .diag').count() === 1 && diag.includes('1577-0199') && diag.includes('109'));
      check('[safety] 실천 추가 잠김', await page.locator('#g-inbox .pitem', { hasText: '+ 검진' }).locator('button', { hasText: '적용' }).isDisabled());
      check('[safety] 메모 정정은 가능', !(await page.locator('#g-inbox .pitem', { hasText: '메모 덧붙임' }).locator('button', { hasText: '적용' }).isDisabled()));
      check('[safety] 새 실험 잠김', (await page.textContent('#g-exp')).includes('잠겼다'));
      check('[safety] 탭에 표시', await page.evaluate(() => document.querySelector('.tab[data-view=grow]').classList.contains('alert')));
      await page.locator('#g-diag button', { hasText: '카드 닫기' }).click(); await page.waitForTimeout(200);
      check('[safety] 카드를 닫으면 숨지만 추가는 계속 잠김', await page.locator('#g-diag .diag').count() === 0 && await page.locator('#g-inbox .pitem', { hasText: '+ 검진' }).locator('button', { hasText: '적용' }).isDisabled());
      check('[safety] 오류 없음', errors.length === 0, errors);
      await ctx.close();
    },
    recovery: async browser => {
      const { ctx, page, errors } = await newPage(browser, { raw: '{"version":2, 깨진 JSON' });
      check('[recovery] 복구 안내', await page.isVisible('#recovery'));
      await page.click('.tab[data-view=today]'); await page.check('.todo input >> nth=0');
      check('[recovery] 원본을 덮어쓰지 않음', await page.evaluate(k => localStorage.getItem(k), KEY) === '{"version":2, 깨진 JSON');
      await page.click('#rec-new'); await page.waitForTimeout(100);
      const ok = await page.evaluate(k => { try { return JSON.parse(localStorage.getItem(k)).version === 2; } catch (e) { return false; } }, KEY);
      const bak = await page.evaluate(k => Object.keys(localStorage).some(x => x.startsWith(k + '.bak-')), KEY);
      check('[recovery] 새로 시작 + 원본 보관', ok && bak && !(await page.isVisible('#recovery')));
      check('[recovery] 오류 없음', errors.length === 0, errors);
      await ctx.close();
      // 복구 모드에서 JSON 백업 가져오기: 안내대로 하면 실제로 들어온다
      const r2 = await newPage(browser, { raw: '{"version":2, 깨진 JSON' });
      const good = await templateState(browser); good.goal = '백업에서 온 목표';
      await r2.page.setInputFiles('#file-import', tmpFile('rec-good.json', good)); await r2.page.waitForTimeout(250);
      const st2 = await stored(r2.page);
      const bak2 = await r2.page.evaluate(k => Object.keys(localStorage).some(x => x.startsWith(k + '.bak-')), KEY);
      check('[recovery] 복구 모드에서 백업 가져오기 동작', st2 && st2.goal === '백업에서 온 목표' && bak2 && !(await r2.page.isVisible('#recovery')), st2 && st2.goal);
      check('[recovery] 가져오기 오류 없음', r2.errors.length === 0, r2.errors);
      await r2.ctx.close();
    },
    twoTabs: async browser => {
      const { ctx, page: a, errors } = await newPage(browser);
      const b = await ctx.newPage(); await b.goto(a.url()); await b.waitForTimeout(150);
      await a.click('.cell[data-t="0"][data-i="5"]'); await a.waitForTimeout(300);
      await a.fill('#p-body .addrow input', '탭A에서 추가'); await a.click('#p-body .addrow button'); await a.click('#p-close');
      await b.waitForTimeout(200);
      await b.click('.tab[data-view=today]'); await b.check('.todo input >> nth=0');
      const st = await stored(b);
      const has = st.themes[0].cells[5].actions.some(x => x.text === '탭A에서 추가');
      check('[tabs] 다른 탭의 변경이 사라지지 않음', has, st.themes[0].cells[5].actions.map(x => x.text));
      check('[tabs] 오류 없음', errors.length === 0, errors);
      await ctx.close();
    },
    experiment: async browser => {
      const s = await agedState(browser);
      const { ctx, page, errors } = await newPage(browser, { state: s, now: NOW });
      await page.click('.tab[data-view=grow]');
      await page.selectOption('#exp-target', { label: '23:30 전 취침, 7시간 확보 · 건강' });
      await page.fill('#exp-hypo', '취침 알람을 23시에 맞추면 더 지킨다');
      await page.click('#g-exp button:has-text("실험 시작")');
      let st = await stored(page);
      check('[exp] 실험 시작 + 시작 전 구조 저장', st.evo.exp && st.evo.exp.ids.length === 1 && st.evo.exp.snap && st.evo.exp.snap.s.themes.length === 8);
      check('[exp] 진행 화면', (await page.textContent('#g-exp')).includes('진행 중') && await page.locator('#g-exp .exptbl tr.base').count() === 4);
      await page.click('#g-exp button:has-text("실험 중단")');
      st = await stored(page);
      check('[exp] 중단 기록', !st.evo.exp && st.evo.expDone.length === 1 && st.evo.expDone[0].decision === '중단');
      check('[exp] 오류 없음', errors.length === 0, errors);
      await ctx.close();
    },
    editorStruct: async browser => {
      const { ctx, page, errors } = await newPage(browser);
      await page.click('.cell[data-t="0"][data-i="1"]'); await page.waitForTimeout(300);   // 식사: 단백질 포함 아침 먹기
      await page.selectOption('#p-body .acts li >> nth=0 >> select', 'weekly');
      let st = await stored(page);
      const meal = st.themes[0].cells[1].actions[0];
      check('[editor] 주기 변경 = 새 항목 + 보관', meal.freq === 'weekly' && meal.from === 'T0-1-0' && st.evo.archive.some(x => x.a.id === 'T0-1-0'));
      await page.locator('#p-body .acts li.actmeta >> nth=0').locator('button', { hasText: '보류' }).click();
      st = await stored(page);
      check('[editor] 보류', !!st.themes[0].cells[1].actions[0].hold);
      await page.click('#p-close'); await page.click('.tab[data-view=today]');
      check('[editor] 보류 항목은 오늘 실천에서 빠짐', await page.locator('.todo .tx', { hasText: '단백질 포함 아침' }).count() === 0);
      await page.click('.tab[data-view=board]'); await page.click('.cell[data-t="0"][data-i="1"]'); await page.waitForTimeout(300);
      await page.click('#p-body .acts li >> nth=0 >> button.del');
      st = await stored(page);
      check('[editor] 삭제는 보관', st.themes[0].cells[1].actions.length === 0 && st.evo.archive.filter(x => x.a.text === '단백질 포함 아침 먹기').length === 2);
      check('[editor] 오류 없음', errors.length === 0, errors);
      await ctx.close();
    },
    checkinBlank: async browser => {
      const { ctx, page, errors } = await newPage(browser);
      await page.click('.tab[data-view=system]');
      check('[checkin] 처음엔 미입력', (await page.textContent('#chk-form .q output >> nth=0')) === '–');
      await page.click('#chk-form .btn');
      check('[checkin] 아무것도 안 고르면 저장 안 함', (await stored(page) || { system: { checkins: [] } }).system.checkins.length === 0);
      await page.locator('#chk-form input[type=range]').nth(0).fill('7'); await page.click('#chk-form .btn');
      const st = await stored(page);
      check('[checkin] 고른 문항만 저장', st.system.checkins[0].s[0] === 7 && st.system.checkins[0].s[1] === null, st.system.checkins[0]);
      check('[checkin] 목표 카드에 사다리', (await page.locator('#goal-stats .stat b').nth(2).textContent()) === '7');
      check('[checkin] 오류 없음', errors.length === 0, errors);
      await ctx.close();
    },
  };
}
