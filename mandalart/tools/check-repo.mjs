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

// 1. 개인 기록 유출
const tracked = git('ls-files', '-z').split('\0').filter(Boolean);
const gi = fs.existsSync(path.join(ROOT, '.gitignore')) ? fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8') : '';
['mandalart-*.json', '*.request.json', 'mandalart/private/'].forEach(p => { if (!gi.split('\n').includes(p)) fails.push('.gitignore 에 "' + p + '" 가 없다'); });
for (const f of tracked) {
  if (/(^|\/)mandalart-[^/]*\.json$/.test(f) || /\.request\.json$/.test(f) || f.startsWith('mandalart/private/')) { fails.push('개인 기록 파일 이름이 추적된다: ' + f); continue; }
  if (!f.endsWith('.json')) continue;
  let j; try { j = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch (e) { continue; }
  if (!j || typeof j !== 'object') continue;
  if (j.kind === 'mandalart-request') fails.push('개선 요청 파일(개인 기록)이 추적된다: ' + f);
  if (j.kind === 'mandalart-pack' && j.personal === true) fails.push('개인 pack 이 추적된다: ' + f);
  if (Array.isArray(j.themes) && ((Array.isArray(j.reviews) && j.reviews.length) || (j.system && Array.isArray(j.system.checkins) && j.system.checkins.length) || (j.evo && j.evo.decisions && Object.keys(j.evo.decisions).length))) fails.push('사용 기록이 든 만다라트 백업이 추적된다: ' + f);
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

// 3. 병합된 pack 은 고치지 않는다, 4. 보호 구역 변경은 경고
const baseHas = tryGit('rev-parse', '--verify', '--quiet', BASE) !== null;
if (baseHas) {
  const basePacks = (tryGit('ls-tree', '--name-only', BASE, 'mandalart/packs/') || '').split('\n').filter(f => f.endsWith('.json') && !f.endsWith('index.json'));
  basePacks.forEach(f => { const a = tryGit('show', BASE + ':' + f); const p = path.join(ROOT, f); if (a !== null && (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== a)) fails.push('메인에 병합된 pack 을 고쳤거나 지웠다(정정은 새 pack 으로): ' + f); });
  const prot = t => { const m = /<!-- PROTECTED:START[\s\S]*?PROTECTED:END -->/.exec(t || ''); return m ? m[0] : ''; };
  const sk = '.claude/skills/mandalart-improve/SKILL.md', baseSk = tryGit('show', BASE + ':' + sk);
  if (baseSk !== null && prot(baseSk) !== prot(fs.readFileSync(path.join(ROOT, sk), 'utf8'))) warns.push('SKILL.md 보호 구역이 ' + BASE + ' 와 다르다 — 사용자 승인이 있었는지 PR 본문에 적는다');
  const toolDiff = (tryGit('diff', '--name-only', BASE, '--', 'mandalart/tools/', '.claude/workflows/') || '').trim();
  if (toolDiff) warns.push('검사 도구·워크플로가 ' + BASE + ' 와 다르다(보호 구역): ' + toolDiff.split('\n').join(', '));
} else warns.push(BASE + ' 를 찾지 못해 병합된 pack·보호 구역 비교를 건너뛰었다');

warns.forEach(w => console.log('WARN', w));
fails.forEach(f => console.log('FAIL', f));
console.log(fails.length ? `저장소 검사 실패 ${fails.length}건` : '저장소 검사 통과');
process.exit(fails.length ? 1 : 0);
