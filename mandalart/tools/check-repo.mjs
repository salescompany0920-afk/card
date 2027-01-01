// 저장소 검사: 개인 기록 유출, 정정의 재발, 병합된 pack 수정, backlog 형식, 보호 구역 변경 경고.
// 실행: node mandalart/tools/check-repo.mjs [--base origin/main]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.MDL_ROOT || path.resolve(here, '..', '..');   // 테스트가 임시 저장소를 가리킬 수 있다
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const tryGit = (...a) => { try { return git(...a); } catch (e) { return null; } };
const bi = process.argv.indexOf('--base'); const BASE = bi > 0 ? process.argv[bi + 1] : 'origin/main';
const fails = [], warns = [];

// 1. 개인 기록 유출: 추적 중인 파일과, 커밋하면 함께 들어갈 추적 안 된 파일(무시 목록 밖)을 모두 본다
const tracked = git('ls-files', '-z').split('\0').filter(Boolean);
const untracked = (tryGit('ls-files', '--others', '--exclude-standard', '-z') || '').split('\0').filter(Boolean);
const exposed = tracked.concat(untracked);
const gi = fs.existsSync(path.join(ROOT, '.gitignore')) ? fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8') : '';
['mandalart-*.json', '*.request.json', '*request*.json', '*-personal.json', 'mandalart/private/'].forEach(p => { if (!gi.split('\n').includes(p)) fails.push('.gitignore 에 "' + p + '" 가 없다'); });
const hasDone = j => { let n = 0; const walk = a => { if (a && a.done && typeof a.done === 'object') n += Object.keys(a.done).length; }; (j.themes || []).forEach(t => ((t && t.cells) || []).forEach(c => ((c && c.actions) || []).forEach(walk))); ((j.system && j.system.rituals) || []).forEach(walk); return n > 0; };
for (const f of exposed) {
  const where = untracked.includes(f) ? '(추적 안 됨, 커밋하면 올라감) ' : '';
  if (/(^|\/)mandalart-[^/]*\.json$/.test(f) || /request[^/]*\.json$/.test(f) || /-personal\.json$/.test(f) || f.startsWith('mandalart/private/')) { fails.push('개인 기록 파일 이름' + where + ': ' + f); continue; }
  if (!f.endsWith('.json')) continue;
  let j; try { j = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch (e) { continue; }
  if (!j || typeof j !== 'object') continue;
  if (j.kind === 'mandalart-request') fails.push('개선 요청 파일(개인 기록)' + where + ': ' + f);
  if (j.kind === 'mandalart-pack' && j.personal === true) fails.push('개인 pack' + where + ': ' + f);
  if (Array.isArray(j.themes) && ((Array.isArray(j.reviews) && j.reviews.length) || (j.system && Array.isArray(j.system.checkins) && j.system.checkins.length) || (j.evo && ((j.evo.decisions && Object.keys(j.evo.decisions).length) || (j.evo.weeks && Object.keys(j.evo.weeks).length))) || hasDone(j))) fails.push('사용 기록이 든 만다라트 백업' + where + ': ' + f);
}

// 2. backlog 형식과 정정 재발
const blPath = path.join(ROOT, 'mandalart/cycles/backlog.json');
let bl = null;
try { bl = JSON.parse(fs.readFileSync(blPath, 'utf8')); } catch (e) { fails.push('backlog.json 을 읽지 못했다: ' + e.message); }
if (bl) {
  const KINDS = ['fix', 'verify', 'refresh', 'candidate', 'tool'], ST = ['open', 'done', 'parked', 'refuted', 'unreachable'];
  const ids = new Set(); let open = 0;
  (bl.items || []).forEach(x => {
    if (!x.id || ids.has(x.id)) fails.push('backlog id 없음·중복: ' + x.id); ids.add(x.id);
    if (!KINDS.includes(x.kind)) fails.push('backlog ' + x.id + ' kind 틀림: ' + x.kind);
    if (!ST.includes(x.status)) fails.push('backlog ' + x.id + ' status 틀림: ' + x.status);
    if (!x.title || !x.why) fails.push('backlog ' + x.id + ' title·why 필수');
    if (x.status === 'open') open++;
    if (x.due && x.status === 'open' && x.due < new Date().toISOString().slice(0, 10)) warns.push('기한 지난 재확인: ' + x.id + ' ' + x.title);
  });
  if (open > 30) fails.push('열린 backlog 항목이 30개를 넘는다: ' + open);
  const scan = tracked.filter(f => (f.startsWith('mandalart/') || f.startsWith('research_notes/')) && !f.startsWith('mandalart/cycles/') && /\.(md|html|json)$/.test(f));
  (bl.items || []).filter(x => x.status === 'done' && Array.isArray(x.old)).forEach(x => x.old.forEach(s => {
    scan.forEach(f => { if (fs.readFileSync(path.join(ROOT, f), 'utf8').includes(s)) fails.push('정정한 옛 문장이 남아 있다(' + x.id + '): "' + s.slice(0, 40) + '" → ' + f); });
  }));
}

// 3. 병합된 pack 은 고치지 않는다(packs/archive/ 로 그대로 옮기는 것은 허용)
// 4. 보호 구역(SKILL.md 표시 구간·기존 검사 도구·워크플로)을 고치거나 지우면 실패. 사람이 승인했으면 MDL_PROTECTED_OK=1 로 돌린다
const HUMAN_OK = process.env.MDL_PROTECTED_OK === '1';
const protFail = m => (HUMAN_OK ? warns : fails).push(m + (HUMAN_OK ? ' (MDL_PROTECTED_OK=1: 사람 승인으로 통과, PR 본문에 적는다)' : ' — 사람 승인 없이 바꾸지 않는다'));
const baseHas = tryGit('rev-parse', '--verify', '--quiet', BASE) !== null;
if (baseHas) {
  const basePacks = (tryGit('ls-tree', '-r', '--name-only', BASE, 'mandalart/packs/') || '').split('\n').filter(f => f.endsWith('.json') && !f.endsWith('index.json'));
  basePacks.forEach(f => { const a = tryGit('show', BASE + ':' + f); if (a === null) return; const p = path.join(ROOT, f), moved = path.join(ROOT, 'mandalart/packs/archive', path.basename(f)); const same = q => fs.existsSync(q) && fs.readFileSync(q, 'utf8') === a; if (!same(p) && !same(moved)) fails.push('메인에 병합된 pack 을 고쳤거나 지웠다(정정은 새 pack 으로): ' + f); });
  const prot = t => { const m = /<!-- PROTECTED:START[\s\S]*?PROTECTED:END -->/.exec(t || ''); return m ? m[0] : ''; };
  const sk = '.claude/skills/mandalart-improve/SKILL.md', baseSk = tryGit('show', BASE + ':' + sk);
  const skNow = fs.existsSync(path.join(ROOT, sk)) ? fs.readFileSync(path.join(ROOT, sk), 'utf8') : null;
  if (baseSk !== null && (skNow === null || prot(baseSk) !== prot(skNow) || !prot(skNow))) protFail('SKILL.md 보호 구역이 ' + BASE + ' 와 다르다');
  const toolDiff = (tryGit('diff', '--name-only', '--diff-filter=MDR', BASE, '--', 'mandalart/tools/', '.claude/workflows/', '.claude/skills/mandalart-improve/') || '').trim().split('\n').filter(f => f && f !== sk);
  if (toolDiff.length) protFail('기존 검사 도구·워크플로를 고치거나 지웠다: ' + toolDiff.join(', '));
  const added = (tryGit('diff', '--name-only', '--diff-filter=A', BASE, '--', 'mandalart/tools/', '.claude/workflows/') || '').trim();
  if (added && baseSk !== null) warns.push('검사 도구·워크플로에 새 파일: ' + added.split('\n').join(', '));
} else warns.push(BASE + ' 를 찾지 못해 병합된 pack·보호 구역 비교를 건너뛰었다');

warns.forEach(w => console.log('WARN', w));
fails.forEach(f => console.log('FAIL', f));
console.log(fails.length ? `저장소 검사 실패 ${fails.length}건` : '저장소 검사 통과');
process.exit(fails.length ? 1 : 0);
