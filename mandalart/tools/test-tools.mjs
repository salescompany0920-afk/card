// 검사 도구 자체의 테스트: 임시 git 저장소를 만들어 check-repo·preflight 가 막아야 할 것을 막는지 본다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const REAL = path.resolve(here, '..', '..');
const results = [];
const check = (n, c, d) => results.push({ n, ok: !!c, d: c ? '' : String(d || '') });
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const tool = (name, root, args) => spawnSync(process.execPath, [path.join(here, name), ...(args || [])], { env: Object.assign({}, process.env, { MDL_ROOT: root }), encoding: 'utf8' });

check('개인 기록 파일 이름은 무시된다', spawnSync('git', ['check-ignore', '-q', 'mandalart-20261218.json'], { cwd: REAL }).status === 0);
check('요청 파일 이름도 무시된다', spawnSync('git', ['check-ignore', '-q', 'x.request.json'], { cwd: REAL }).status === 0);
check('개인 pack·요청 변형 이름도 무시된다', ['a-personal.json', 'my-request.json', 'mandalart/private/x.md'].every(f => spawnSync('git', ['check-ignore', '-q', f], { cwd: REAL }).status === 0));

function fixture() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mdl-repo-'));
  git(d, 'init', '-q'); git(d, 'config', 'user.email', 't@t'); git(d, 'config', 'user.name', 't');
  for (const f of ['.gitignore', 'mandalart/cycles/backlog.json', 'mandalart/packs/index.json', 'mandalart/index.html', '.claude/skills/mandalart-improve/SKILL.md']) {
    fs.mkdirSync(path.join(d, path.dirname(f)), { recursive: true }); fs.copyFileSync(path.join(REAL, f), path.join(d, f));
  }
  git(d, 'add', '-A'); git(d, 'commit', '-qm', 'base'); git(d, 'branch', '-M', 'main');
  return d;
}
{
  const d = fixture();
  check('깨끗한 임시 저장소는 저장소 검사 통과', tool('check-repo.mjs', d, ['--base', 'main']).status === 0, tool('check-repo.mjs', d, ['--base', 'main']).stdout);
  fs.writeFileSync(path.join(d, 'mandalart/req.json'), JSON.stringify({ kind: 'mandalart-request', schema: 1 }));
  git(d, 'add', '-f', 'mandalart/req.json');
  const r = tool('check-repo.mjs', d, ['--base', 'main']);
  check('요청 파일이 추적되면 실패', r.status === 1 && r.stdout.includes('개선 요청 파일'), r.stdout);
  git(d, 'rm', '-q', '--cached', 'mandalart/req.json'); fs.unlinkSync(path.join(d, 'mandalart/req.json'));
  fs.writeFileSync(path.join(d, 'backup.json'), JSON.stringify({ version: 2, themes: [], reviews: [{ good: 'x' }] }));
  git(d, 'add', 'backup.json');
  check('사용 기록이 든 백업이 추적되면 실패', tool('check-repo.mjs', d, ['--base', 'main']).status === 1);
  git(d, 'rm', '-q', '--cached', 'backup.json'); fs.unlinkSync(path.join(d, 'backup.json'));
  // 정정한 옛 문장이 남아 있으면 실패
  const bl = JSON.parse(fs.readFileSync(path.join(d, 'mandalart/cycles/backlog.json'), 'utf8'));
  bl.items[0].status = 'done'; bl.items[0].old = ['아주 특이한 옛 문장 표식 12345'];
  fs.writeFileSync(path.join(d, 'mandalart/cycles/backlog.json'), JSON.stringify(bl));
  fs.writeFileSync(path.join(d, 'mandalart/NOTE.md'), '여기에 아주 특이한 옛 문장 표식 12345 이 남았다');
  git(d, 'add', '-A');
  const c = tool('check-repo.mjs', d, ['--base', 'main']);
  check('정정한 옛 문장이 남으면 실패', c.status === 1 && c.stdout.includes('옛 문장'), c.stdout);
  git(d, 'commit', '-qm', 'x');
  // 병합된 pack 을 고치면 실패
  fs.writeFileSync(path.join(d, 'mandalart/NOTE.md'), '정리됨');
  fs.writeFileSync(path.join(d, 'mandalart/packs/p-old.json'), '{"a":1}\n'); git(d, 'add', '-A'); git(d, 'commit', '-qm', 'pack'); git(d, 'branch', '-f', 'base2');
  fs.writeFileSync(path.join(d, 'mandalart/packs/p-old.json'), '{"a":2}\n'); git(d, 'add', '-A'); git(d, 'commit', '-qm', 'edit');
  const p = tool('check-repo.mjs', d, ['--base', 'base2']);
  check('병합된 pack 을 고치면 실패', p.status === 1 && p.stdout.includes('병합된 pack'), p.stdout);
  // 병합된 pack 을 그대로 archive 로 옮기는 것은 허용
  git(d, 'checkout', '-q', 'base2', '--', 'mandalart/packs/p-old.json');
  fs.mkdirSync(path.join(d, 'mandalart/packs/archive'), { recursive: true });
  git(d, 'mv', 'mandalart/packs/p-old.json', 'mandalart/packs/archive/p-old.json'); git(d, 'commit', '-qm', 'archive');
  const pa = tool('check-repo.mjs', d, ['--base', 'base2']);
  check('병합된 pack 을 그대로 archive 로 옮기면 통과', pa.status === 0, pa.stdout);
  // 추적 안 된 개인 파일도 잡는다(git add -A 한 번이면 올라가므로)
  fs.writeFileSync(path.join(d, 'mandalart/notes.json'), JSON.stringify({ version: 2, themes: [{ cells: [{ actions: [{ text: 'x', done: { '2026-12-01': true } }] }] }], reviews: [] }));
  const u = tool('check-repo.mjs', d, ['--base', 'base2']);
  check('추적 안 된 백업 파일(체크 기록만 있어도)도 실패', u.status === 1 && u.stdout.includes('추적 안 됨'), u.stdout);
  fs.unlinkSync(path.join(d, 'mandalart/notes.json'));
  // 보호 구역: SKILL.md 표시 구간을 고치면 실패, 사람 승인 변수로만 통과
  const skp = path.join(d, '.claude/skills/mandalart-improve/SKILL.md');
  const sk0 = fs.readFileSync(skp, 'utf8');
  fs.writeFileSync(skp, sk0.replace('PROTECTED:END', '추가 문장 PROTECTED:END'));
  const pz = tool('check-repo.mjs', d, ['--base', 'base2']);
  check('보호 구역을 고치면 실패', pz.status === 1 && pz.stdout.includes('보호 구역'), pz.stdout);
  const pz2 = spawnSync(process.execPath, [path.join(here, 'check-repo.mjs'), '--base', 'base2'], { env: Object.assign({}, process.env, { MDL_ROOT: d, MDL_PROTECTED_OK: '1' }), encoding: 'utf8' });
  check('사람 승인 변수가 있으면 경고로 통과', pz2.status === 0 && pz2.stdout.includes('WARN'), pz2.stdout);
  fs.writeFileSync(skp, sk0);
  // 사전 점검: 더러운 트리, 기준 브랜치에 mandalart/ 없음
  fs.writeFileSync(path.join(d, 'dirty.txt'), 'x');
  const f1 = tool('preflight.mjs', d, ['--base', 'main']);
  check('사전 점검: 더러운 작업 트리면 실패', f1.status === 1 && f1.stdout.includes('깨끗하지'), f1.stdout);
  fs.unlinkSync(path.join(d, 'dirty.txt'));
  git(d, 'checkout', '-q', '--orphan', 'empty'); git(d, 'rm', '-rqf', '.'); fs.writeFileSync(path.join(d, 'a.txt'), 'a'); git(d, 'add', 'a.txt'); git(d, 'commit', '-qm', 'empty'); git(d, 'checkout', '-q', 'main');
  const f2 = tool('preflight.mjs', d, ['--base', 'empty']);
  check('사전 점검: 기준 브랜치에 mandalart/ 없으면 실패', f2.status === 1 && f2.stdout.includes('mandalart/ 가 없다'), f2.stdout);
  const f3 = tool('preflight.mjs', d, ['--base', 'main']);
  check('사전 점검: 깨끗하면 통과', f3.status === 0, f3.stdout);
  git(d, 'checkout', '-q', '-b', 'side'); fs.writeFileSync(path.join(d, 'side.txt'), 's'); git(d, 'add', 'side.txt'); git(d, 'commit', '-qm', 'side');
  const f4 = tool('preflight.mjs', d, ['--base', 'main']);
  check('사전 점검: 메인에 없는 커밋 위에서는 실패', f4.status === 1 && f4.stdout.includes('없는 커밋'), f4.stdout);
  git(d, 'checkout', '-q', 'main');
  fs.rmSync(d, { recursive: true, force: true });
}
// 저장 워크플로 스크립트가 구문상 온전한지(meta 리터럴 포함)
{
  const src = fs.readFileSync(path.join(REAL, '.claude/workflows/mandalart-cycle.js'), 'utf8');
  const body = src.replace(/^export const meta = /m, 'const meta = ');
  let ok = true, err = '';
  try { new Function('args', 'agent', 'parallel', 'pipeline', 'phase', 'log', 'budget', '"use strict"; return (async () => {' + body + '\n})'); } catch (e) { ok = false; err = e.message; }
  check('저장 워크플로 구문', ok, err);
  check('워크플로 meta 의 단계 이름이 phase() 호출과 같음', ['Scan', 'Research', 'Verify', 'Assemble', 'Review'].every(t => src.includes("title: '" + t + "'") && (src.includes("phase('" + t + "')") || src.includes("phase: '" + t + "'"))));
}
const failed = results.filter(r => !r.ok);
failed.forEach(r => console.log('FAIL', r.n, r.d ? '→ ' + r.d.slice(0, 300) : ''));
console.log(`도구 ${results.length - failed.length}/${results.length} 통과`);
process.exit(failed.length ? 1 : 0);
