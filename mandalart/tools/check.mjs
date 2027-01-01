// 사이클·페이지 변경의 필수 관문을 한 번에 돈다.
// 실행: node mandalart/tools/check.mjs            → 엔진 단위·pack·저장소 검사 + 브라우저 테스트
//       node mandalart/tools/check.mjs --no-browser → 브라우저 테스트를 '미실행'으로 보고(통과로 치지 않는다, 종료 코드 3)
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const run = (name, file, args) => {
  const r = spawnSync(process.execPath, [path.join(here, file), ...(args || [])], { encoding: 'utf8' }); const out = (r.stdout || '') + (r.stderr || ''); const last = out.trim().split('\n').slice(-1)[0];
  const m = /(\d+)\/(\d+) 통과/.exec(last); if (r.status === 0 && m && Number(m[2]) === 0) { console.log('FAIL ' + name + ' — 테스트가 0건 실행됐다(통과로 치지 않는다)'); return false; }
  console.log((r.status === 0 ? 'PASS ' : 'FAIL ') + name + ' — ' + last); if (r.status !== 0) console.log(out.split('\n').filter(l => /FAIL|Error/.test(l)).slice(0, 15).join('\n')); return r.status === 0; };
let ok = run('엔진 단위', 'test-engine.mjs') & run('pack', 'validate-pack.mjs') & run('저장소', 'check-repo.mjs') & run('검사 도구', 'test-tools.mjs');
let browser = null;
if (!process.argv.includes('--no-browser')) {
  let pw = true; try { await import(process.env.PLAYWRIGHT_MODULE || 'playwright'); } catch (e) { try { await import('/opt/node-tools/node_modules/playwright/index.mjs'); } catch (e2) { pw = false; } }
  browser = pw ? run('브라우저', 'test.mjs') : null;
}
if (browser === null) console.log('SKIP 브라우저 — 미실행(통과 아님). Playwright 가 있는 환경에서 node mandalart/tools/test.mjs 를 돌린다.');
const code = !ok ? 1 : browser === false ? 1 : browser === null ? 3 : 0;
console.log(code === 0 ? '전부 통과' : code === 3 ? '필수 검사는 통과, 브라우저 테스트 미실행' : '실패가 있다');
process.exit(code);
