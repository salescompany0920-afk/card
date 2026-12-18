// index.html 안의 <script id="mdl-engine"> 를 꺼내 노드에서 실행한다. 페이지와 똑같은 코드를 쓴다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
export const PAGE_PATH = path.resolve(here, '..', 'index.html');
export function loadEngine(file = PAGE_PATH) {
  const html = fs.readFileSync(file, 'utf8');
  const m = /<script id="mdl-engine">([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error('index.html 에서 mdl-engine 스크립트를 찾지 못했다');
  const win = {};
  new Function('window', m[1])(win);
  if (!win.MDL) throw new Error('엔진이 MDL 을 내보내지 않았다');
  return win.MDL;
}
