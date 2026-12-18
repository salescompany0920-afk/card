// 사이클 사전 점검. 하나라도 걸리면 아무 파일도 만들지 않고 종료 코드 1.
// 실행: node mandalart/tools/preflight.mjs [--first] [--base origin/main]
//   --first: 메인에 아직 mandalart/ 가 없는 첫 사이클(작업 브랜치 위에서 돈다)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.MDL_ROOT || path.resolve(here, '..', '..');   // 테스트가 임시 저장소를 가리킬 수 있다
const tryGit = (...a) => { try { return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { return null; } };
const first = process.argv.includes('--first');
const bi = process.argv.indexOf('--base'); const BASE = bi > 0 ? process.argv[bi + 1] : 'origin/main';
const fails = [], notes = [];

['mandalart/index.html', 'mandalart/cycles/backlog.json', 'mandalart/packs/index.json', '.claude/skills/mandalart-improve/SKILL.md'].forEach(f => { if (!fs.existsSync(path.join(ROOT, f))) fails.push('없음: ' + f); });
const st = tryGit('status', '--porcelain');
if (st === null) fails.push('git 저장소가 아니다');
else if (st.trim()) fails.push('작업 트리가 깨끗하지 않다(먼저 커밋하거나 치운다):\n' + st.trim());
tryGit('fetch', '-q', 'origin');
if (tryGit('rev-parse', '--verify', '--quiet', BASE) === null) fails.push(BASE + ' 를 찾지 못했다');
else {
  const has = (tryGit('ls-tree', '--name-only', BASE, 'mandalart/') || '').trim();
  if (!has && !first) fails.push(BASE + ' 에 mandalart/ 가 없다. 작업 브랜치를 먼저 메인에 병합한다(첫 사이클이면 --first).');
  const unmerged = (tryGit('branch', '-r', '--no-merged', BASE, '--list', 'origin/cycle/*') || '').split('\n').map(s => s.trim()).filter(Boolean);
  if (unmerged.length) fails.push('병합되지 않은 사이클 브랜치가 있다(지난 사이클을 먼저 끝낸다): ' + unmerged.join(', '));
  // 사이클은 메인에서 딴 브랜치에서 시작한다. 메인에 없는 커밋 위에서 돌면 다른 변경과 한 PR 에 섞인다
  const ahead = +((tryGit('rev-list', '--count', BASE + '..HEAD') || '0').trim()) || 0;
  if (ahead && !first) fails.push('현재 브랜치에 ' + BASE + ' 에 없는 커밋이 ' + ahead + '개 있다. 그 변경을 먼저 병합하거나, ' + BASE + ' 에서 새 브랜치를 딴다.');
  else if (ahead) notes.push('첫 사이클: ' + BASE + ' 에 없는 커밋 ' + ahead + '개 위에서 돈다. 사이클 기록과 PR 본문에 적는다.');
}
const prs = (() => { try { return JSON.parse(execFileSync('gh', ['api', 'repos/{owner}/{repo}/pulls?state=open&per_page=50'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); } catch (e) { return null; } })();
if (prs === null) notes.push('열린 PR 은 확인하지 못했다(gh api 사용 불가). 사이클 PR 이 열려 있지 않은지 직접 본다.');
else { const open = prs.filter(p => p.head && /^cycle\//.test(p.head.ref)); if (open.length) fails.push('열린 사이클 PR 이 있다: ' + open.map(p => '#' + p.number + ' ' + p.head.ref).join(', ')); }
// 다음 사이클 id 제안
const ym = new Date().toISOString().slice(0, 7);
const done = fs.existsSync(path.join(ROOT, 'mandalart/cycles')) ? fs.readdirSync(path.join(ROOT, 'mandalart/cycles')).filter(f => f.startsWith(ym + '-c') && f.endsWith('.md')).length : 0;
notes.push('다음 사이클 id: ' + ym + '-c' + (done + 1) + ' → git switch -c cycle/' + ym + '-c' + (done + 1));
notes.forEach(n => console.log('NOTE', n));
fails.forEach(f => console.log('FAIL', f));
console.log(fails.length ? '사전 점검 실패 — 사이클을 시작하지 않는다' : '사전 점검 통과');
process.exit(fails.length ? 1 : 0);
