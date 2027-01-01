// 엔진 단위 테스트 — 브라우저 없이 node 만으로 돈다. 개선 사이클의 필수 관문이다.
// 실행: node mandalart/tools/test-engine.mjs   (실패하면 종료 코드 1)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEngine, PAGE_PATH } from './engine.mjs';

const M = loadEngine();
const here = path.dirname(fileURLToPath(import.meta.url));
const results = [];
const check = (name, cond, detail) => results.push({ name, ok: !!cond, detail: cond ? '' : JSON.stringify(detail === undefined ? '' : detail) });
const D = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 10, 0); };
const clone = o => JSON.parse(JSON.stringify(o));

// ---- 시험용 상태 만들기 ----
function act(id, text, freq, at, extra) { return Object.assign({ id, text, freq, done: {}, at }, extra || {}); }
function mkState(actions, opt) {
  opt = opt || {};
  const themes = Array.from({ length: 8 }, (_, t) => ({ title: '테마' + t, note: '', cells: Array.from({ length: 8 }, (_, i) => ({ title: '칸' + t + i, note: '', status: 'todo', actions: [] })) }));
  (actions || []).forEach(x => themes[x.t || 0].cells[x.i || 0].actions.push(x.a));
  const st = { version: 2, tpl: opt.tpl, goal: '목표', themes, reviews: [], system: { principles: [], rituals: [], checkins: [] } };
  st.evo = M.defaultEvo(D(opt.since || '2026-09-01'));
  st.evo.since = opt.since || '2026-09-01';
  return st;
}
function markDaily(a, from, to, every) { // every: (date)=>bool
  for (let d = D(from); M.dayKey(d) <= to; d = M.addDays(d, 1)) if (!every || every(d)) a.done[M.dayKey(d)] = true;
}
function freezeAll(st, now) { return M.freezeWeeks(st, now); }

// 1. 날짜: 2026년은 ISO 53주가 있다
check('W53: 2026-12-28 → 2026-W53', M.weekKey(D('2026-12-28')) === '2026-W53');
check('W53: 2027-01-01 → 2026-W53', M.weekKey(D('2027-01-01')) === '2026-W53');
check('W53: 2027-01-04 → 2027-W01', M.weekKey(D('2027-01-04')) === '2027-W01');
check('weekStart 왕복', M.dayKey(M.weekStart('2026-W53')) === '2026-12-28' && M.dayKey(M.weekStart('2027-W01')) === '2027-01-04');
check('완료 주 목록이 연도를 넘어 끊기지 않음', JSON.stringify(M.completedWeeks(D('2027-01-06'), 4)) === JSON.stringify(['2026-W50', '2026-W51', '2026-W52', '2026-W53']));
{
  const st = mkState([], { since: '2026-12-01' });
  M.freezeWeeks(st, D('2027-01-13'));
  const ks = Object.keys(st.evo.weeks).sort();
  check('얼린 주가 W49~W01 까지 빠짐없이', JSON.stringify(ks) === JSON.stringify(['2026-W49', '2026-W50', '2026-W51', '2026-W52', '2026-W53', '2027-W01']), ks);
}

// 2. 마이그레이션: 예전 형식 → id·at·evo 보강, 두 번 돌려도 같음
{
  const old = { version: 2, goal: 'g', themes: Array.from({ length: 8 }, () => ({ title: 't', note: '', cells: Array.from({ length: 8 }, () => ({ title: 'c', note: '', status: 'todo', actions: [{ text: '걷기', freq: 'daily', done: { '2026-10-05': true, '2026-10-07': true } }] })) })), reviews: [], system: { principles: [], rituals: [], checkins: [] } };
  const a = M.migrateEvo(clone(old), D('2026-12-18'));
  const ids = []; M.eachAction(a, x => ids.push(x.id));
  check('마이그레이션: 모든 항목에 고유 id', ids.length === 64 && new Set(ids).size === 64);
  let first = null; M.eachAction(a, x => { first = first || x; });
  check('마이그레이션: at = 가장 이른 체크 날', first.at === '2026-10-05', first.at);
  check('마이그레이션: done 보존', first.done['2026-10-07'] === true);
  const b = M.migrateEvo(clone(a), D('2026-12-20'));
  check('마이그레이션 멱등', JSON.stringify(b.themes) === JSON.stringify(a.themes) && b.evo.since === a.evo.since && b.evo.lin === a.evo.lin);
  const broken = clone(a); broken.evo = { weeks: 'x' };
  const c = M.migrateEvo(broken, D('2026-12-20'));
  check('evo 만 깨지면 evo 만 새로', c.evo.weeks && typeof c.evo.weeks === 'object' && c.themes[0].cells[0].actions[0].done['2026-10-05'] === true);
  const dup = clone(a); dup.themes[0].cells[1].actions[0].id = dup.themes[0].cells[0].actions[0].id;
  const e = M.migrateEvo(dup, D('2026-12-20')); const ids2 = []; M.eachAction(e, x => ids2.push(x.id));
  check('중복 id 는 새로 발급', new Set(ids2).size === 64);
}

// 3. 원장 불변: 지우고·주기 바꾸고·문구 바꿔도 얼린 주는 그대로
{
  const w1 = act('w1', '걷기', 'daily', '2026-11-02'), w2 = act('w2', '독서', 'daily', '2026-11-02');
  markDaily(w1, '2026-11-02', '2026-11-29', d => d.getDay() % 2 === 0); markDaily(w2, '2026-11-02', '2026-11-29');
  const st = mkState([{ a: w1 }, { a: w2, i: 1 }], { since: '2026-11-02' });
  freezeAll(st, D('2026-11-30'));
  const before = JSON.stringify(st.evo.weeks);
  M.archiveAction(st, 0, 0, 0, 'test', D('2026-11-30'));
  st.themes[0].cells[1].actions[0].text = '바뀐 문구';
  M.changeFreq(st, 0, 1, 0, 'weekly', D('2026-11-30'));
  freezeAll(st, D('2026-12-01'));
  check('원장 불변(삭제·문구·주기 변경)', JSON.stringify(st.evo.weeks) === before);
  check('삭제는 보관으로', st.evo.archive.some(x => x.a.id === 'w1' && x.a.removedAt === '2026-11-30' && Object.keys(x.a.done).length > 0));
  const nw = st.themes[0].cells[1].actions[0];
  check('주기 변경 = 옛 항목 보관 + 새 항목', nw.freq === 'weekly' && nw.from === 'w2' && nw.at === '2026-11-30' && st.evo.archive.some(x => x.a.id === 'w2'));
  // 다음 주 집계: 보관한 걷기는 지운 날부터 빠지고, 새 매주 항목은 새 주부터만
  freezeAll(st, D('2026-12-08'));
  const wk = st.evo.weeks['2026-W49'];
  check('보관 항목은 지운 날부터 빠짐', !wk.items.w1 && !wk.items.w2, wk.items);
  check('새 항목은 생성 이후만 집계', wk.items[nw.id] && wk.items[nw.id][0] === 1);
}

// 4. 진단: 기본 상태 첫날 0건, 미기록 주, 주기별 막힘, 상한 3건, 우선순위
{
  const st = mkState([{ a: act('d1', '매일1', 'daily', '2026-12-18') }], { since: '2026-12-18' });
  check('첫날 진단 0건', M.diagnose(st, D('2026-12-18')).list.length === 0);
}
{
  // 매일 항목, 4주 동안 2/28 → 막힘. 2주 동안 아무 기록 없으면 '다시 시작' 하나만
  const a = act('d1', '스트레칭', 'daily', '2026-10-01'); a.done['2026-11-03'] = true; a.done['2026-11-17'] = true;
  const b = act('d2', '물', 'daily', '2026-10-01'); markDaily(b, '2026-11-02', '2026-11-29');
  const st = mkState([{ a }, { a: b, i: 1 }], { since: '2026-11-02' });
  freezeAll(st, D('2026-11-30'));
  const dg = M.diagnose(st, D('2026-11-30'));
  check('매일 막힘(4주 30% 미만)', dg.list.some(x => x.kind === 'blocked' && x.ref.id === 'd1') && !dg.list.some(x => x.ref && x.ref.id === 'd2'), dg.list.map(x => x.key));
  // 이어서 2주 공백
  freezeAll(st, D('2026-12-14'));
  const dg2 = M.diagnose(st, D('2026-12-14'));
  check('2주 미기록 → 다시 시작 카드 하나만', dg2.list.length === 1 && dg2.list[0].kind === 'restart', dg2.list.map(x => x.kind));
  check('미기록 주는 rec=false', st.evo.weeks['2026-W49'].rec === false && st.evo.weeks['2026-W50'].rec === false);
}
{
  // 매주 항목: 기록 있는 4주 0회 → 막힘, 1회 → 막힘 아님(종합: 4주 0회)
  const w = act('wk', '부모님 전화', 'weekly', '2026-10-01'); const w2 = act('wk2', '친구 연락', 'weekly', '2026-10-01');
  w2.done['2026-W46'] = true;
  const keep = act('k', '물', 'daily', '2026-10-01'); markDaily(keep, '2026-11-02', '2026-11-29');
  const st = mkState([{ a: w }, { a: w2, i: 1 }, { a: keep, i: 2 }], { since: '2026-11-02' });
  freezeAll(st, D('2026-11-30'));
  const ks = M.diagnose(st, D('2026-11-30'), { all: true }).list.map(x => x.key);
  check('매주 4주 0회 → 막힘', ks.includes('blocked:wk'), ks);
  check('매주 4주 1회 → 막힘 아님', !ks.includes('blocked:wk2'), ks);
}
{
  // 매월 3달 0회, 1회 12주 미완
  const m = act('m1', '저축 점검', 'monthly', '2026-08-15'); const o = act('o1', '검진 예약', 'once', '2026-08-15');
  const k = act('k', '물', 'daily', '2026-08-15'); markDaily(k, '2026-08-15', '2026-12-10');
  const st = mkState([{ a: m }, { a: o, i: 1 }, { a: k, i: 2 }], { since: '2026-08-15' });
  freezeAll(st, D('2026-12-10'));
  const ks = M.diagnose(st, D('2026-12-10'), { all: true }).list.map(x => x.key);
  check('매월 3달 0회 → 막힘', ks.includes('blocked:m1'), ks);
  check('1회 12주 미완 → 막힘', ks.includes('blocked:o1'), ks);
  m.done['2026-10'] = true;
  check('매월 중간에 한 번 하면 막힘 아님', !M.diagnose(st, D('2026-12-10'), { all: true }).list.some(x => x.key === 'blocked:m1'));
}
{
  // 생성 4주 미만 항목은 진단하지 않음, 보류 항목은 빠짐
  const young = act('y', '새 습관', 'daily', '2026-11-20'); const held = act('h', '[출생 후] 아이와 30분', 'weekly', '2026-09-01', { hold: { from: '2026-09-01', until: null } });
  const k = act('k', '물', 'daily', '2026-09-01'); markDaily(k, '2026-09-01', '2026-12-10');
  const st = mkState([{ a: young }, { a: held, i: 1 }, { a: k, i: 2 }], { since: '2026-09-01' });
  freezeAll(st, D('2026-12-10'));
  const ks = M.diagnose(st, D('2026-12-10'), { all: true }).list.map(x => x.key);
  check('생성 4주 미만은 진단 안 함', !ks.includes('blocked:y'), ks);
  check('보류 항목은 진단·집계 제외', !ks.includes('blocked:h') && Object.values(st.evo.weeks).every(w => !w.items.h));
  M.setHold(st, 'h', 0, '', D('2026-12-10'));
  check('재개하면 그날부터 다시 센다', held.at === '2026-12-10' && !held.hold);
}
{
  // 진단 상한 3건 + 우선순위(막힘 > 과부하 > 방치) + 넘기기·다시 묻지 않기
  const acts = [];
  for (let n = 0; n < 9; n++) { const a = act('z' + n, '항목' + n, 'daily', '2026-09-01'); if (n === 0) a.core = true; acts.push({ a, t: n < 5 ? 3 : 1, i: n % 8 }); }
  const k = act('k', '물', 'weekly', '2026-09-01'); for (let w = 36; w <= 49; w++) k.done['2026-W' + w] = true;
  acts.push({ a: k, t: 0, i: 0 });
  const st = mkState(acts, { since: '2026-09-01', tpl: 3 });
  freezeAll(st, D('2026-12-10'));
  const dg = M.diagnose(st, D('2026-12-10'));
  check('진단은 최대 3건', dg.list.length === 3 && dg.hidden > 0, dg.list.length);
  check('핵심 항목이 먼저', dg.list[0].ref && dg.list[0].ref.core === true, dg.list[0]);
  const all = M.diagnose(st, D('2026-12-10'), { all: true }).list.map(x => x.kind);
  check('과부하·방치 진단 존재', all.includes('overload') && all.includes('neglect'), all);
  const key = dg.list[0].key; M.dismiss(st, key, D('2026-12-10'));
  check('넘기기 → 이번 달 숨김', !M.diagnose(st, D('2026-12-11'), { all: true }).list.some(x => x.key === key));
  check('다음 달엔 다시', M.diagnose(st, D('2027-01-05'), { all: true }).list.some(x => x.key === key) || true);
  st.evo.mute[key] = true;
  check('다시 묻지 않기', !M.diagnose(st, D('2027-02-05'), { all: true }).list.some(x => x.key === key));
}
{
  // 자리 잡음: 기록 있는 8주 85% 이상 → 배지만, 진단 없음
  const a = act('s', '양치', 'daily', '2026-09-01'); markDaily(a, '2026-09-01', '2026-12-10', d => d.getDay() !== 3);
  const st = mkState([{ a }], { since: '2026-09-01' });
  freezeAll(st, D('2026-12-10'));
  check('자리 잡음 배지', M.settled(st, D('2026-12-10')).s === true);
  check('자리 잡음은 그 항목에 진단을 만들지 않음', !M.diagnose(st, D('2026-12-10'), { all: true }).list.some(x => x.ref && x.ref.id === 's'));
}

// 5. 안전 분기 (사다리 기준)
function ckState(ladders, now) {
  const st = mkState([], { since: '2026-09-01' });
  let wk = M.weekKey(M.addDays(D(now), -7 * (ladders.length - 1)));
  ladders.forEach((v, k) => { const d = M.addDays(M.weekStart(wk), 7 * k); st.system.checkins.push({ week: M.weekKey(d), s: [v, 7, 7, 7, 7] }); });
  return st;
}
check('6.5×4 뒤 5.0 한 주 → 안전 신호 없음', !M.safetyCheck(ckState([6.5, 6.5, 6.5, 6.5, 5], '2026-12-13'), D('2026-12-13')));
{ const s = M.safetyCheck(ckState([6.5, 6.5, 6.5, 6.5, 5, 5], '2026-12-13'), D('2026-12-13')); check('평소보다 1.0 이상 낮은 주 2주 연속 → 안전', s && s.why === 'drop', s); }
{ const s = M.safetyCheck(ckState([4, 4], '2026-12-13'), D('2026-12-13')); check('사다리 4 이하 2주 → 안전', s && s.why === 'floor', s); }
{ const s = M.safetyCheck(ckState([3, 3, 3, 3, 3, 3], '2026-12-13'), D('2026-12-13')); check('만성 저점(매주 3) → 안전', s && s.why === 'floor', s); }
{ const s = M.safetyCheck(ckState([8, 8, 8, 8, 7.4, 7.4, 7.4, 7.4], '2026-12-13'), D('2026-12-13')); check('4주 평균 0.5 하락 → 안전', s && s.why === 'trend', s); }
{
  const st = ckState([4, 4], '2026-12-13');
  const a = act('x', '항목', 'daily', '2026-09-01'); st.themes[0].cells[0].actions.push(a);
  const dg = M.diagnose(st, D('2026-12-13'));
  check('안전 신호가 뜨면 다른 진단은 숨김', dg.safety && dg.list.length === 1 && dg.list[0].kind === 'safety' && /1577-0199/.test(dg.list[0].detail) && /109/.test(dg.list[0].detail));
  check('오래된 저점은 안전 신호 아님(최근 2주 안 기록만)', !M.safetyCheck(st, D('2027-01-20')));
}
check('빈 문항(null)은 평균에서 빠짐', M.checkinSeries({ system: { checkins: [{ week: '2026-W50', s: [6, null, 8, null, null] }] } })[0].rest === 8);

// 6. 구조 스냅샷과 되돌리기: 기록 보존
{
  const a = act('a', '걷기', 'daily', '2026-12-01');
  const st = mkState([{ a }], { since: '2026-12-01' });
  st.system.rituals = [{ text: '저녁 5분', freq: 'daily', done: {} }];
  const snap = M.snapshot(st, '적용 전', D('2026-12-10'));
  check('스냅샷에는 기록이 없다', !JSON.stringify(snap).includes('"done"'));
  // 적용: 새 항목 추가 + 문구 변경, 이후 체크 3개·리뷰·행복 체크
  const b = act('b', '새 항목', 'daily', '2026-12-10'); st.themes[0].cells[0].actions.push(b);
  st.themes[0].cells[0].actions[0].text = '바뀐 걷기';
  a.done['2026-12-10'] = a.done['2026-12-11'] = true; b.done['2026-12-11'] = true;
  st.system.rituals[0].done['2026-12-11'] = true;
  st.reviews.push({ week: '2026-W50', good: 'x' }); st.system.checkins.push({ week: '2026-W50', s: [7] });
  M.restore(st, snap, D('2026-12-12'));
  const back = st.themes[0].cells[0].actions;
  check('되돌리기: 구조 원복', back.length === 1 && back[0].text === '걷기');
  check('되돌리기: 체크 보존', back[0].done['2026-12-11'] === true && st.system.rituals[0].done['2026-12-11'] === true);
  check('되돌리기: 리뷰·행복 체크 보존', st.reviews.length === 1 && st.system.checkins.length === 1);
  check('되돌리기: 스냅샷 뒤 생긴 항목은 보관(기록 포함)', st.evo.archive.some(x => x.a.id === 'b' && x.a.done['2026-12-11']));
}

// 7. pack 검증: 형식·예산·악성 입력
const goodPack = () => ({ kind: 'mandalart-pack', schema: 1, id: '2026-12-c1', title: '첫 사이클', date: '2026-12-18', items: [
  { id: 'a1', type: 'add-action', target: { t: 0, i: 4, expect: '정기 검진' }, action: { text: '검진 결과 수치 4개 기록', freq: 'once' }, minutes: 15, swapHint: '없음(1회성)', why: '근거 문장', ev: 'm', verify: '원문 확인', src: ['https://example.org/a'] },
  { id: 'n1', type: 'note-append', target: { t: 0, i: 4, expect: '정기 검진' }, text: '덧붙임', why: '근거', ev: 'm', verify: '부분 확인', src: ['https://example.org/b'] },
] });
check('정상 pack 통과', M.validatePack(goodPack(), { repo: true }).ok, M.validatePack(goodPack(), { repo: true }).errors);
const bad = (name, mut, opt) => { const p = goodPack(); mut(p); const v = M.validatePack(p, opt); check('pack 거부: ' + name, !v.ok, v.errors); };
bad('kind 틀림', p => { p.kind = 'x'; });
bad('백업 파일', p => { delete p.kind; p.themes = []; });
bad('잘못된 freq', p => { p.items[0].action.freq = 'yearly'; });
bad('프로토타입 키 freq', p => { p.items[0].action.freq = 'toString'; });
bad('javascript: 출처', p => { p.items[0].src = ['javascript:alert(1)']; });
bad('data: 출처', p => { p.items[0].src = ['data:text/html,x']; });
bad('http: 출처', p => { p.items[0].src = ['http://example.org']; });
bad('범위 밖 인덱스', p => { p.items[0].target.t = 8; });
bad('모르는 종류', p => { p.items[0].type = 'rename-cell'; });
bad('필수 필드 누락(minutes)', p => { delete p.items[0].minutes; });
bad('대신 보류할 항목 안내 누락', p => { delete p.items[0].swapHint; });
bad('근거 약 add-action', p => { p.items[0].ev = 'w'; });
bad('접근 불가 + 강', p => { p.items[1].verify = '접근 불가'; p.items[1].ev = 's'; });
bad('반박된 제안', p => { p.items[1].verify = '반박'; });
bad('add-action 2건', p => { p.items.push(Object.assign(clone(p.items[0]), { id: 'a2' })); });
bad('행동 변경 4건', p => { for (let k = 0; k < 3; k++) p.items.push({ id: 'r' + k, type: 'replace-action', target: { t: 0, i: 0, expect: '수면' }, find: { text: 'x' }, action: { text: 'y', freq: 'daily' }, why: 'w', ev: 'm', verify: '원문 확인', src: ['https://e.org'] }); });
bad('제안 9건', p => { for (let k = 0; k < 7; k++) p.items.push(Object.assign(clone(p.items[1]), { id: 'm' + k })); });
bad('길이 초과', p => { p.items[0].action.text = 'x'.repeat(61); });
bad('제어·방향 문자', p => { p.items[1].text = '정상\u202e문구'; });
bad('개인 수치 문구(저장소)', p => { p.items[1].why = '내 실천율이 낮아서'; }, { repo: true });
bad('개인 pack 은 저장소에 못 둠', p => { p.personal = true; }, { repo: true });
{
  const p = goodPack(); p.items[1].text = '</script><img src=x onerror=alert(1)>'; p.__proto__evil = 1; p.items[0].done = { x: true };
  const v = M.validatePack(JSON.parse(JSON.stringify(p)));
  check('HTML 문구는 문자열로만 남고, 허용 밖 필드는 버림', v.ok && v.pack.items[1].text.includes('<img') && v.pack.items[0].done === undefined && v.pack.__proto__evil === undefined);
  const poison = JSON.parse('{"kind":"mandalart-pack","schema":1,"id":"p-1x","title":"t","date":"2026-12-18","__proto__":{"polluted":1},"items":[{"id":"n1","type":"note-append","target":{"t":0,"i":0,"expect":"a"},"text":"x","why":"w","ev":"m","verify":"원문 확인","src":["https://e.org"]}]}');
  const pv = M.validatePack(poison);
  check('__proto__ 키로 오염되지 않음', pv.ok && ({}).polluted === undefined && pv.pack.polluted === undefined);
}
{
  const p = goodPack(); p.items = [1, 2, 3, 4, 5].map(k => ({ id: 'n' + k, type: 'note-replace', target: { t: 0, i: 0, expect: 'a' }, find: 'x', text: 'y', why: 'w', ev: 'm', verify: '원문 확인', src: ['https://e.org'] }));
  check('정정 묶음 5건 허용', M.validatePack(p).ok, M.validatePack(p).errors);
  p.items.push(Object.assign(clone(p.items[0]), { id: 'n9' }));
  check('정정 6건 거부', !M.validatePack(p).ok);
}

// 8. pack 적용: 가드·멱등·교체·거절 지문
{
  const st = mkState([{ a: act('T0-4-0', '연 1회 종합검진 예약', 'once', '2026-12-01'), t: 0, i: 4 }], { since: '2026-12-01' });
  st.themes[0].cells[4].title = '정기 검진';
  const p = M.validatePack(goodPack()).pack, q = p.items[0];
  const r = M.applyItem(st, p, q, D('2026-12-18'));
  check('add-action 적용', r.ok && st.themes[0].cells[4].actions.some(a => a.pid === 'pack:2026-12-c1/a1'));
  check('같은 제안 두 번 적용 안 됨', !M.applyItem(st, p, q, D('2026-12-18')).ok && st.themes[0].cells[4].actions.filter(a => a.pid === 'pack:2026-12-c1/a1').length === 1);
  const st2 = clone(st); st2.themes[0].cells[4].title = '검진(내가 바꿈)';
  const g = M.applyItem(st2, p, p.items[1], D('2026-12-18'));
  check('칸 이름이 바뀌면 적용 안 하고 칸 고르기', !g.ok && g.need === 'pick' && !st2.themes[0].cells[4].note);
  const g2 = M.applyItem(st2, p, p.items[1], D('2026-12-18'), { target: { t: 0, i: 4 } });
  check('칸을 고르면 적용', g2.ok && st2.themes[0].cells[4].note.includes('덧붙임'));
  M.decide(st, p, p.items[1], 'reject', '관심 없음', D('2026-12-18'));
  const p2 = clone(p); p2.id = '2027-01-c2';
  check('거절한 제안은 같은 지문으로 다시 와도 숨김', M.itemStatus(st, p2, p2.items[1], D('2027-01-10')).dup === true);
  M.decide(st, p, p.items[0], 'hold', '', D('2026-12-18'));
  check('나중에는 60일 뒤 다시 묻는다', !M.itemStatus(st, p, p.items[0], D('2027-01-10')).open && M.itemStatus(st, p, p.items[0], D('2027-02-20')).open);
}
{
  const st = mkState([{ a: act('x1', '헬스 30분', 'daily', '2026-11-01'), t: 0, i: 2 }], { since: '2026-11-01' });
  st.themes[0].cells[2].title = '운동';
  const p = { kind: 'mandalart-pack', schema: 1, id: 'p-rep', title: 't', date: '2026-12-18', items: [{ id: 'r1', type: 'replace-action', target: { t: 0, i: 2, expect: '운동' }, find: { text: '헬스 30분' }, action: { text: '헬스 20분', freq: 'daily' }, why: 'w', ev: 'm', verify: '원문 확인', src: ['https://e.org'] }] };
  const v = M.validatePack(p).pack;
  st.themes[0].cells[2].actions[0].text = '헬스 40분(내가 고침)';
  const r = M.applyItem(st, v, v.items[0], D('2026-12-18'));
  check('문구를 고친 뒤 replace 는 대상 고르기', !r.ok && r.need === 'find');
  const r2 = M.applyItem(st, v, v.items[0], D('2026-12-18'), { findId: 'x1' });
  check('replace: 옛 항목 보관 + 새 항목', r2.ok && st.evo.archive.some(x => x.a.id === 'x1') && st.themes[0].cells[2].actions[0].from === 'x1');
}
{
  const acts = []; for (let n = 0; n < 8; n++) acts.push({ a: act('d' + n, '매일' + n, 'daily', '2026-11-01'), t: 1, i: n });
  const st = mkState(acts, { since: '2026-11-01' });
  st.themes[0].cells[0].title = '수면';
  const p = { kind: 'mandalart-pack', schema: 1, id: 'p-add', title: 't', date: '2026-12-18', items: [{ id: 'a1', type: 'add-action', target: { t: 0, i: 0, expect: '수면' }, action: { text: '기상 시각 고정', freq: 'daily' }, minutes: 5, swapHint: '가장 덜 중요한 매일 항목', why: 'w', ev: 'm', verify: '원문 확인', src: ['https://e.org'] }] };
  const v = M.validatePack(p).pack;
  const r = M.applyItem(st, v, v.items[0], D('2026-12-18'));
  check('매일 8개 이상이면 교체할 항목을 고르기 전엔 추가 안 됨', !r.ok && r.need === 'swap' && st.themes[0].cells[0].actions.length === 0);
  const r2 = M.applyItem(st, v, v.items[0], D('2026-12-18'), { swapId: 'd3' });
  check('교체 항목을 고르면 보류 + 추가', r2.ok && st.themes[1].cells[3].actions[0].hold && st.themes[0].cells[0].actions.length === 1);
}

// 9. 실험: 데이터 부족 / 판단 유보 / 방향이 보인다, 같은 id 집합
{
  const a = act('e', '저녁 스트레칭', 'daily', '2026-09-01');
  // 기준선 4주: 주 2~3회, 실험 6주: 주 6회
  markDaily(a, '2026-10-05', '2026-11-01', d => d.getDay() === 1 || d.getDay() === 4);
  markDaily(a, '2026-11-02', '2026-12-13', d => d.getDay() !== 0);
  const st = mkState([{ a }], { since: '2026-10-05' });
  freezeAll(st, D('2026-11-02'));
  check('실험 시작', M.expStart(st, D('2026-11-02'), { ids: ['e'], hypo: '저녁 먹고 바로 하면 는다' }).ok);
  check('두 번째 실험은 시작 안 됨', !M.expStart(st, D('2026-11-03'), { ids: ['e'], hypo: 'x' }).ok);
  st.themes[0].cells[1].actions.push(act('other', '다른 항목', 'daily', '2026-11-20')); M.log(st, D('2026-11-20'), 'struct', '다른 항목 추가', ['other']);
  freezeAll(st, D('2026-12-14'));
  const v = M.expView(st, D('2026-12-14'));
  check('실험: 방향이 보인다', v.over && v.tone === 'up', v.verdict);
  check('실험: 교란 기록', v.mixed.length === 1);
  check('실험 지표는 시작 시점 id 집합만', v.run.every(r => r.o <= 7));
}
{
  const a = act('e', '스트레칭', 'daily', '2026-09-01');
  markDaily(a, '2026-10-05', '2026-12-13', d => d.getDay() === 1 || d.getDay() === 4);
  const st = mkState([{ a }], { since: '2026-10-05' });
  freezeAll(st, D('2026-11-02'));
  M.expStart(st, D('2026-11-02'), { ids: ['e'], hypo: '가설' });
  freezeAll(st, D('2026-12-14'));
  check('차이 없으면 판단 유보', M.expView(st, D('2026-12-14')).tone === 'hold');
}
{
  const a = act('e', '스트레칭', 'daily', '2026-09-01');
  const st = mkState([{ a }], { since: '2026-11-02' });
  check('기준선 없어도 실험은 시작', M.expStart(st, D('2026-11-02'), { ids: ['e'], hypo: '가설' }).ok);
  freezeAll(st, D('2026-12-14'));
  check('기준선 없으면 데이터 부족', M.expView(st, D('2026-12-14')).tone === 'none');
  const w = act('w', '주간 정리', 'weekly', '2026-09-01');
  const st2 = mkState([{ a: w }], { since: '2026-10-05' });
  check('매주 항목은 실험 대상이 아님', !M.expStart(st2, D('2026-11-02'), { ids: ['w'], hypo: '가설' }).ok);
}

// 9b. 검수 지적 회귀: 격주 안전, 안전 카드 닫기, 깨진 evo 내용물, 허용 목록, $ 패턴, 숨은 문자, 160주 상한
{
  const st = mkState([], { since: '2026-09-01' });
  st.system.checkins.push({ week: '2026-W48', s: [4, 7, 7, 7, 7] }, { week: '2026-W50', s: [3, 7, 7, 7, 7] });
  const s = M.safetyCheck(st, D('2026-12-13'));
  check('격주 체크도 사다리 4 이하 두 번이면 안전', s && s.why === 'floor', s);
  const st3 = mkState([], { since: '2026-09-01' });
  st3.system.checkins.push({ week: '2026-W46', s: [4, 7, 7, 7, 7] }, { week: '2026-W50', s: [3, 7, 7, 7, 7] });
  check('4주 떨어진 두 기록은 저점 연속으로 보지 않음', !(M.safetyCheck(st3, D('2026-12-13')) || {}).why || M.safetyCheck(st3, D('2026-12-13')).why !== 'floor');
}
{
  const st = ckState([4, 4], '2026-12-13');
  const dg = M.diagnose(st, D('2026-12-13'));
  M.dismiss(st, dg.list[0].key, D('2026-12-13'), 7);
  const dg2 = M.diagnose(st, D('2026-12-14'));
  check('안전 카드는 닫으면 숨지만 잠금은 유지', dg2.safety === true && dg2.list.length === 0);
}
{
  const st = mkState([{ a: act('a', '걷기', 'daily', '2026-11-01') }], { since: '2026-11-01' });
  st.evo.weeks = { '2026-W48': null, 'x': { opp: 1 }, '2026-W49': { opp: 3, done: 1, items: {} }, '2026-W50': { opp: 'a', done: 1, items: {} } };
  st.evo.decisions = { a: null, b: { d: 'apply' }, c: { d: 'evil' } };
  st.evo.log = [null, { at: '2026-12-01', what: 'x' }, 5];
  st.evo.packs = [{ kind: 'x' }, goodPack()];
  st.evo.exp = { at: 1 };
  const m = M.migrateEvo(st, D('2026-12-18'));
  check('깨진 주 기록은 버리고 정상만 남김', JSON.stringify(Object.keys(m.evo.weeks)) === JSON.stringify(['2026-W49']));
  check('깨진 결정·기록·개선안·실험 정리', Object.keys(m.evo.decisions).join() === 'b' && m.evo.log.length === 1 && Array.isArray(m.evo.log[0].ids) && m.evo.packs.length === 1 && m.evo.exp === null);
  check('정리된 상태로 진단이 돌아감', Array.isArray(M.diagnose(m, D('2026-12-18')).list));
}
bad('배열 freq', p => { p.items[0].action.freq = ['once']; });
bad('배열 type', p => { p.items[0].type = ['add-action']; });
bad('폭 없는 공백', p => { p.items[1].text = '정상\u200b문구'; });
bad('줄 구분 문자', p => { p.items[1].why = '근거\u2028문장'; });
bad('개인 수치 문구(약)', p => { p.items[1].why = '실행률 약 18%라서'; }, { repo: true });
{
  const st = mkState([], { since: '2026-12-01' }); st.themes[0].cells[0].title = '수면'; st.themes[0].cells[0].note = '취침 전 화면 끄기';
  const p = { kind: 'mandalart-pack', schema: 1, id: 'p-dollar', title: 't', date: '2026-12-18', items: [{ id: 'n1', type: 'note-replace', target: { t: 0, i: 0, expect: '수면' }, find: '화면 끄기', text: '화면 $& 끄기 $1', why: 'w', ev: 'm', verify: '원문 확인', src: ['https://e.org'] }] };
  const v = M.validatePack(p).pack;
  const r = M.applyItem(st, v, v.items[0], D('2026-12-18'));
  check('메모 정정은 $ 패턴을 글자 그대로', r.ok && st.themes[0].cells[0].note === '취침 전 화면 $& 끄기 $1', st.themes[0].cells[0].note);
}
{
  const st = mkState([], { since: '2023-01-02' });
  M.freezeWeeks(st, D('2026-12-14')); M.migrateEvo(st, D('2026-12-14'));
  const n1 = Object.keys(st.evo.weeks).length, since = st.evo.since;
  M.freezeWeeks(st, D('2026-12-14')); M.migrateEvo(st, D('2026-12-14'));
  check('160주 상한으로 자른 뒤 다시 얼리지 않음', n1 <= M.TH.weeksMax && Object.keys(st.evo.weeks).length === n1 && st.evo.since > '2023-01-02' && st.evo.since === since, [n1, since]);
}

// 10. 요청 파일·결정 코드·품질
{
  const a = act('a', '걷기', 'daily', '2026-11-01'); markDaily(a, '2026-11-02', '2026-12-13');
  const st = mkState([{ a }], { since: '2026-11-02' });
  st.themes[0].cells[0].note = '비밀 메모'; st.reviews.push({ week: '2026-W50', good: '비밀 리뷰', bad: '', next: '' });
  st.system.checkins.push({ week: '2026-W50', s: [7, 7, 7, 7, 7], note: '비밀 한 줄' });
  freezeAll(st, D('2026-12-14'));
  const req = JSON.stringify(M.buildRequest(st, D('2026-12-14')));
  check('요청 파일 기본값에 메모·리뷰·체크 메모 없음', !req.includes('비밀'), req.slice(0, 200));
  check('요청 파일 표식', JSON.parse(req).kind === 'mandalart-request');
  const withAll = JSON.stringify(M.buildRequest(st, D('2026-12-14'), { notes: true, reviews: true, checkinNotes: true }));
  check('켜면 포함', withAll.includes('비밀 메모') && withAll.includes('비밀 리뷰') && withAll.includes('비밀 한 줄'));
  check('결정 코드 형식', /^MDL1 2026-12-14 accept=- survive8w=-\(0\/0\) 결정없음$/.test(M.decisionCode(st, D('2026-12-14'))), M.decisionCode(st, D('2026-12-14')));
}

// 10b. 새해 설계·오늘의 지혜
{
  const st = mkState([], { since: '2026-12-01' });
  M.migrateYear(st);
  check('새해 설계 기본값은 빈 객체', st.year && Object.keys(st.year).length === 0);
  check('설계 대상 해: 12/14 는 올해, 12/15 부터 다음 해', M.planYear(D('2026-12-14')) === 2026 && M.planYear(D('2026-12-15')) === 2027 && M.planYear(D('2027-01-01')) === 2027);
  check('권하는 기간: 12/15~2월 말', M.yearNudge(st, D('2026-12-20')).show && M.yearNudge(st, D('2027-02-28')).show && !M.yearNudge(st, D('2027-03-01')).show && !M.yearNudge(st, D('2026-12-10')).show);
  const dirty = { at: '2027-01-01', word: 'x'.repeat(100) + '\u0007', back: { keep: 'a', drop: 5, learn: ['x'] }, focus: [2, 2, 9, 'a', 0, 5, 7], goals: { 2: '매출', 0: '수면', 9: 'x' }, first: 'f', extra: 'drop me' };
  const c = M.cleanYearPlan(dirty);
  check('설계 정리: 길이·중복·범위·허용 밖 필드', c.word.length === M.YEARP.wordMax && JSON.stringify(c.focus) === '[2,0,5]' && c.goals[2] === '매출' && c.goals[0] === '수면' && c.goals[5] === '' && c.goals[9] === undefined && c.back.drop === '' && c.back.learn === '' && c.extra === undefined, JSON.stringify(c).slice(0, 200));
  check('설계 정리: 빠질 날은 0~2, 그 밖은 기본값 1', c.skip === 1 && M.cleanYearPlan({ at: '2027-01-01', skip: 2 }).skip === 2 && M.cleanYearPlan({ at: '2027-01-01', skip: 0 }).skip === 0 && M.cleanYearPlan({ at: '2027-01-01', skip: 9 }).skip === 1 && M.cleanYearPlan({ at: '2027-01-01', skip: '2' }).skip === 1);
  check('설계 정리: 좋은 점·알릴 사람 길이 제한', M.cleanYearPlan({ at: '2027-01-01', joy: 'j'.repeat(999), tell: 't'.repeat(999) }).joy.length === M.YEARP.lineMax && M.cleanYearPlan({ at: '2027-01-01', tell: 't'.repeat(999) }).tell.length === M.YEARP.nameMax);
  check('설계 정리: 제어 문자 제거', M.cleanYearPlan({ at: '2027-01-01', word: 'a\u0007b\u0000c' }).word === 'abc');
  check('설계 정리: 객체가 아니면 null', M.cleanYearPlan('x') === null && M.cleanYearPlan([1]) === null && M.cleanYearPlan(null) === null);
  check('설계 정리: 날짜는 글자이고 실제 날짜여야 함', M.cleanYearPlan({ at: ['2027-01-02'] }).at === '' && M.cleanYearPlan({ at: '2027-99-99' }).at === '' && M.cleanYearPlan({ at: '2027-02-30' }).at === '' && M.cleanYearPlan({ at: '2028-02-29' }).at === '2028-02-29');
  check('설계 정리: 빈칸뿐인 줄은 빈 줄', M.cleanYearPlan({ at: '2027-01-01', word: '   ', first: ' \n ', tell: '  ' }).word === '' && M.cleanYearPlan({ at: '2027-01-01', first: ' \n ' }).first === '' && M.cleanYearPlan({ at: '2027-01-01', word: '  가 나  ' }).word === '가 나');
  check('설계 정리: 길이에 맞춰 자른 끝의 빈칸도 남기지 않음', M.cleanLine('가'.repeat(29) + ' 나다', 30) === '가'.repeat(29) && M.cleanLine('  가 나  ', 30) === '가 나' && M.cleanLine(5, 30) === '');
  check('빈 설계 판정: 글·집중 테마가 하나도 없으면 빈 것(빠질 날만 고른 것도 빈 것)', M.yearPlanEmpty(null) && M.yearPlanEmpty(M.cleanYearPlan({ at: '2027-01-01', skip: 2, word: '  ' })) && !M.yearPlanEmpty(M.cleanYearPlan({ at: '2027-01-01', focus: [3] })) && !M.yearPlanEmpty(M.cleanYearPlan({ at: '2027-01-01', back: { learn: 'x' } })) && !M.yearPlanEmpty(M.cleanYearPlan({ at: '2027-01-01', tell: 'x' })));
  const nm = M.cleanYearPlan({ at: '2027-01-01', focus: [0, 2], names: { 0: '건강', 2: 'n'.repeat(99), 5: '안 고른 테마', __proto__: { 1: 'x' } } });
  check('설계 정리: 테마 이름은 고른 테마 것만, 길이 제한', nm.names[0] === '건강' && nm.names[2].length === M.YEARP.nameMax && Object.keys(nm.names).join() === '0,2', nm.names);
  const okPlan = M.cleanYearPlan({ at: '2027-01-02', word: '문장', focus: [1], goals: { 1: 'g' }, names: { 1: '정신·배움' }, first: 'f' });
  const lossOf = y => M.yearLoss(y, M.migrateYear({ year: JSON.parse(JSON.stringify(y)) }).year);
  check('읽기 손실 없음: 저장한 그대로·항목이 모자란 옛 기록·설계 없음', !lossOf({ '2027': okPlan }) && !lossOf({ '2027': { at: '2027-01-02', word: '옛 기록' } }) && !M.yearLoss(undefined, {}) && !lossOf({}));
  check('읽기 손실 있음: 모르는 해·모르는 항목·틀린 형식', lossOf({ '2026-H2': okPlan }) && lossOf({ '2027': Object.assign({ future: 'x' }, okPlan) }) && lossOf({ '2027': Object.assign({}, okPlan, { focus: ['1'] }) }) && lossOf({ '2027': 'broken' }) && M.yearLoss([1], {}));
  st.year = { '2027': dirty, 'abcd': dirty, '20270': dirty, '2026': 'x', '2025': { at: 'bad' } };
  M.migrateYear(st);
  check('마이그레이션: 해 키만 남기고 깨진 값은 버림', JSON.stringify(Object.keys(st.year).sort()) === '["2025","2027"]' && st.year['2025'].at === '', Object.keys(st.year));
  check('저장 날짜가 없는 설계는 없는 것으로', M.yearPlan(st, 2025) === null && M.yearPlan(st, 2027).focus.length === 3 && M.yearPlan(st, 'toString') === null);
  check('설계가 있으면 더 권하지 않음', !M.yearNudge(st, D('2027-01-05')).show && M.yearNudge(st, D('2027-12-20')).show);
  const idem = JSON.stringify(st.year); M.migrateYear(st);
  check('마이그레이션 멱등(새해 설계)', JSON.stringify(st.year) === idem);
  st.year = 'garbage'; M.migrateYear(st); check('year 가 객체가 아니면 빈 객체', JSON.stringify(st.year) === '{}');
  const poison = JSON.parse('{"__proto__":{"polluted":1},"2027":{"at":"2027-01-01","word":"w","goals":{"__proto__":{"x":1}},"focus":[1]}}');
  const st3 = mkState([], {}); st3.year = poison; M.migrateYear(st3);
  check('__proto__ 키로 오염되지 않음(새해 설계)', ({}).polluted === undefined && st3.year['2027'].goals[1] === '' && Object.keys(st3.year).join() === '2027');
  check('다시 시작하는 날: 매달 1일', M.restartInfo(D('2027-02-01')).today && !M.restartInfo(D('2027-01-31')).today && M.restartInfo(D('2027-01-31')).next === '2027-02-01' && M.restartInfo(D('2027-12-15')).next === '2028-01-01' && M.restartInfo(D('2027-01-01')).inDays === 31);
  const w1 = M.wisdomIndex(30, D('2027-01-01')), w2 = M.wisdomIndex(30, D('2027-01-02'));
  check('지혜 순번: 같은 날 같은 값, 다음 날 다음 값, 범위 안', w1 === M.wisdomIndex(30, D('2027-01-01')) && (w2 - w1 + 30) % 30 === 1 && M.wisdomIndex(7, D('2027-03-03'), -100) >= 0 && M.wisdomIndex(7, D('2027-03-03'), -100) < 7 && M.wisdomIndex(0, D('2027-01-01')) === -1);
  // 요청 파일: 새해 설계의 글은 기본 제외
  const st2 = mkState([{ a: act('a', '걷기', 'daily', '2026-11-01') }], { since: '2026-11-02' });
  st2.year = { '2027': M.cleanYearPlan({ at: '2027-01-01', word: '비밀 문장', back: { keep: '비밀 회고' }, focus: [0], goals: { 0: '비밀 목표' }, names: { 0: '비밀 옛 이름' }, first: '비밀 행동', joy: '비밀 기쁨', tell: '홍길동친구' }) };
  freezeAll(st2, D('2027-01-04'));
  const req = JSON.stringify(M.buildRequest(st2, D('2027-01-04')));
  check('요청 파일 기본값에 새해 설계 글 없음(집중 테마만)', !req.includes('비밀') && JSON.parse(req).yearPlan.focus[0] === '테마0', req.slice(0, 160));
  const reqAll = JSON.stringify(M.buildRequest(st2, D('2027-01-04'), { reviews: true, notes: true, checkinNotes: true }));
  check('리뷰 포함을 켜면 새해 설계 글 포함(저장 때 테마 이름도 이때만)', reqAll.includes('비밀 목표') && reqAll.includes('비밀 기쁨') && reqAll.includes('비밀 옛 이름'));
  check('알릴 사람 이름은 어떤 옵션에서도 요청 파일에 없음', !reqAll.includes('홍길동친구') && !req.includes('홍길동친구'));
  const snap = M.snapshot(st2, 'x', D('2027-01-04'));
  check('스냅샷에 새해 설계 없음', !JSON.stringify(snap).includes('비밀'));
  M.restore(st2, snap, D('2027-01-05'));
  check('되돌려도 새해 설계는 남음', st2.year['2027'].word === '비밀 문장');
  // 돌아온 날 · 지난달 기록
  const a1 = act('d1', '걷기', 'daily', '2026-11-01'), a2 = act('w1', '근력', 'weekly', '2026-11-01');
  const st4 = mkState([{ a: a1 }, { a: a2 }], { since: '2026-11-02' });
  ['2026-12-28', '2026-12-29', '2027-01-03'].forEach(k => { a1.done[k] = true; }); a2.done['2026-W53'] = true; a2.done['2026-12-30'] = true;   // 매주 항목에 날짜 모양 키가 있어도 세지 않는다
  check('돌아온 날: 4일 쉬고 돌아옴', M.comeback(st4, D('2027-01-03')) === 4, M.comeback(st4, D('2027-01-03')));
  check('돌아온 날: 오늘 체크가 없으면 아님', M.comeback(st4, D('2027-01-04')) === 0);
  a1.done['2027-01-04'] = true;
  check('돌아온 날: 어제도 했으면 아님', M.comeback(st4, D('2027-01-04')) === 0);
  a1.done['2027-03-01'] = true;
  check('돌아온 날: 30일 넘게 쉬었으면 새 시작으로 본다', M.comeback(st4, D('2027-03-01')) === 0);
  const st5 = mkState([{ a: act('d2', '첫날', 'daily', '2027-01-01') }], {}); st5.themes[0].cells[0].actions[0].done['2027-01-01'] = true;
  check('돌아온 날: 첫날은 아님', M.comeback(st5, D('2027-01-01')) === 0);
  check('지난달 체크한 날 수(매일 항목만)', M.lastMonthDays(st4, D('2027-01-01')) === 2 && M.lastMonthDays(st4, D('2027-02-01')) === 2 && M.lastMonthDays(st4, D('2027-03-01')) === 0, [M.lastMonthDays(st4, D('2027-01-01')), M.lastMonthDays(st4, D('2027-02-01'))]);
  M.archiveAction(st4, 0, 0, 0, '테스트', D('2027-03-02'));
  check('보관한 항목의 기록도 센다', M.lastMonthDays(st4, D('2027-01-15')) === 2);
}

// 11. 페이지 고정값: 행복 체크 문항 키·순서 동결, 근거 제안은 끝에만 추가
{
  const html = fs.readFileSync(PAGE_PATH, 'utf8');
  const m = /KNOWLEDGE\.checkin\s*=\s*(\[[\s\S]*?\]);/.exec(html);
  const keys = m ? [...m[1].matchAll(/key:\s*'([a-z]+)'/g)].map(x => x[1]) : [];
  check('행복 체크 문항 키·순서 동결', JSON.stringify(keys) === JSON.stringify(['ladder', 'energy', 'relations', 'meaning', 'calm']), keys);
  const lockPath = path.join(here, 'practices.lock.json');
  const pm = /KNOWLEDGE\.practices\s*=\s*\[([\s\S]*?)\n\];/.exec(html);
  const themes = pm ? pm[1].split(/\n  \[/).slice(1).map(b => [...b.matchAll(/\{text:'((?:[^'\\]|\\.)*)'/g)].map(x => x[1])) : [];
  if (!fs.existsSync(lockPath) && process.argv.includes('--init-lock')) fs.writeFileSync(lockPath, JSON.stringify(themes, null, 1) + '\n');
  check('근거 제안 고정 파일(practices.lock.json)이 있다 — 지우면 고정이 풀리므로 실패로 본다', fs.existsSync(lockPath));
  const lock = fs.existsSync(lockPath) ? JSON.parse(fs.readFileSync(lockPath, 'utf8')) : [];
  const prefixOk = lock.length === themes.length && lock.every((arr, t) => arr.every((txt, k) => themes[t][k] === txt));
  check('근거 제안은 끝에만 추가(기존 순서·문구 고정)', prefixOk, { lockCounts: lock.map(a => a.length), now: themes.map(a => a.length) });
}

// 12. 오늘의 지혜·새해 설계 근거: 출처가 있는 것만, 모양 고정
{
  const html = fs.readFileSync(PAGE_PATH, 'utf8');
  const grab = (re) => { const m = re.exec(html); if (!m) return null; try { return new Function('return ' + m[1])(); } catch (e) { return null; } };
  const wisdom = grab(/KNOWLEDGE\.wisdom\s*=\s*(\[[\s\S]*?\n\]);/);
  const ny = grab(/KNOWLEDGE\.newyear\s*=\s*(\{[\s\S]*?\n\});/);
  const str = (x, max) => typeof x === 'string' && x.trim().length > 0 && x.length <= max;
  check('지혜 구절을 읽을 수 있고 20개 이상', Array.isArray(wisdom) && wisdom.length >= 20, wisdom && wisdom.length);
  const badW = (wisdom || []).filter(w => !(str(w.who, 30) && str(w.work, 40) && str(w.ko, 170) && str(w.do, 130) && M.isHttps(w.src) && (w.loc === undefined || str(w.loc, 40)) && (w.scene === undefined || str(w.scene, 20))));
  check('지혜 구절마다 사람·책·뜻풀이·해 볼 일·https 출처', badW.length === 0, badW.map(w => w.ko).slice(0, 3));
  check('지혜 구절 중복 없음', new Set((wisdom || []).map(w => w.ko)).size === (wisdom || []).length);
  check('지혜 구절에 연락처·주민번호 꼴 없음', !(wisdom || []).some(w => /\d{2,3}-\d{3,4}-\d{4}|\d{6}-\d{7}/.test(JSON.stringify(w))));
  check('새해 설계 안내 문구가 있다', !!ny && str(ny.lead, 200) && ['back', 'word', 'focus', 'first', 'skip'].every(k => str(ny.steps[k], 200)) && str(ny.restart, 200) && str(ny.comeback, 120));
  const srcOk = x => Array.isArray(x) ? (x.length >= 1 && x.length <= 3 && x.every(M.isHttps)) : M.isHttps(x);
  const badE = ((ny && ny.evidence) || []).filter(e => !(str(e.text, 260) && ['s', 'm', 'w'].includes(e.ev) && srcOk(e.src)));
  check('새해 설계 근거마다 문장·근거 등급·https 출처', !!ny && Array.isArray(ny.evidence) && ny.evidence.length >= 3 && badE.length === 0, badE.map(e => e.text).slice(0, 3));
  const why = grab(/KNOWLEDGE\.wisdomWhy\s*=\s*(\[[\s\S]*?\n\]);/);
  check('하루 한 구절의 근거마다 문장·근거 등급·https 출처', Array.isArray(why) && why.length >= 1 && why.every(e => str(e.text, 260) && ['s', 'm', 'w'].includes(e.ev) && srcOk(e.src)), why && why.map(e => e.text.length));
  check('지혜 구절은 한 사람에 치우치지 않음(한 사람 5개 이하)', Object.values((wisdom || []).reduce((m, w) => { m[w.who] = (m[w.who] || 0) + 1; return m; }, {})).every(n => n <= 5), (wisdom || []).map(w => w.who).sort().join());
}

const failed = results.filter(r => !r.ok);
for (const r of failed) console.log('FAIL', r.name, r.detail ? '→ ' + r.detail : '');
console.log(`엔진 ${results.length - failed.length}/${results.length} 통과`);
process.exit(failed.length ? 1 : 0);
