// 저장소의 개선안(pack)을 페이지와 같은 검증기로 검사한다.
// 실행: node mandalart/tools/validate-pack.mjs [파일...]   (인자가 없으면 mandalart/packs/ 전체, 저장소 규칙으로)
//       node mandalart/tools/validate-pack.mjs --personal <파일>   (채팅으로 보낼 개인 pack: 저장소 규칙 대신 페이지 규칙)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEngine, PAGE_PATH } from './engine.mjs';

const M = loadEngine();
const here = path.dirname(fileURLToPath(import.meta.url));
const PACKS = path.resolve(here, '..', 'packs');
const args = process.argv.slice(2);
const personal = args.includes('--personal');
const files = args.filter(a => !a.startsWith('--'));
const errs = [];

// 템플릿 칸 이름(테마×칸 64개): 일반 pack 의 target.expect 가 이것과 같아야 한다
function templateTitles() {
  const html = fs.readFileSync(PAGE_PATH, 'utf8');
  const a = html.indexOf('const TEMPLATE = {'), b = html.indexOf('reviews: []', a);
  const titles = [...html.slice(a, b).matchAll(/C\('((?:[^'\\]|\\.)*)'/g)].map(m => m[1]);
  if (titles.length !== 64) throw new Error('템플릿 칸 이름을 64개 찾지 못했다: ' + titles.length);
  return titles;
}
const TITLES = templateTitles();

function checkPack(file, repo) {
  let p;
  try { const txt = fs.readFileSync(file, 'utf8'); if (txt.length > 65536) { errs.push(file + ': 64KB 초과'); return null; } p = JSON.parse(txt); }
  catch (e) { errs.push(file + ': JSON 아님 (' + e.message + ')'); return null; }
  const v = M.validatePack(p, { repo });
  v.errors.forEach(e => errs.push(path.basename(file) + ': ' + e));
  if (!v.ok) return null;
  if (repo && path.basename(file) !== v.pack.id + '.json') errs.push(path.basename(file) + ': 파일 이름은 "<id>.json" 이어야 한다 (' + v.pack.id + ')');
  if (repo) v.pack.items.forEach(q => { const want = TITLES[q.target.t * 8 + q.target.i]; if (q.target.expect !== want) errs.push(path.basename(file) + ' ' + q.id + ': target.expect "' + q.target.expect + '" ≠ 템플릿 칸 "' + want + '"'); });
  return v.pack;
}

if (files.length) files.forEach(f => checkPack(f, !personal));
else {
  const idxPath = path.join(PACKS, 'index.json');
  const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
  const listed = Array.isArray(idx.packs) ? idx.packs : [];
  const onDisk = fs.readdirSync(PACKS).filter(f => f.endsWith('.json') && f !== 'index.json');
  listed.forEach(f => { if (!onDisk.includes(f)) errs.push('index.json 이 없는 파일을 가리킨다: ' + f); });
  onDisk.forEach(f => { if (!listed.includes(f)) errs.push('index.json 에 빠진 pack: ' + f); });
  if (new Set(listed).size !== listed.length) errs.push('index.json 에 중복');
  const ids = new Set();
  onDisk.forEach(f => { const p = checkPack(path.join(PACKS, f), true); if (p) { if (ids.has(p.id)) errs.push('pack id 중복: ' + p.id); ids.add(p.id); } });
  // 오래된 pack 은 packs/archive/ 로 옮긴다: 페이지는 읽지 않지만 같은 규칙으로 검사하고 id 는 겹치면 안 된다
  const ARCH = path.join(PACKS, 'archive');
  if (fs.existsSync(ARCH)) fs.readdirSync(ARCH).filter(f => f.endsWith('.json')).forEach(f => { const p = checkPack(path.join(ARCH, f), true); if (p) { if (ids.has(p.id)) errs.push('pack id 중복(archive 포함): ' + p.id); ids.add(p.id); } });
  listed.forEach(f => { if (typeof f !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,60}\.json$/.test(f)) errs.push('index.json 항목은 packs/ 바로 아래 파일 이름만: ' + f); });
  if (listed.length > 6) errs.push('index.json 에는 최근 6개까지만 둔다(페이지가 6개까지만 읽는다). 오래된 것은 packs/archive/ 로 옮긴다');
}
errs.forEach(e => console.log('FAIL', e));
console.log(errs.length ? `pack 검사 실패 ${errs.length}건` : 'pack 검사 통과');
process.exit(errs.length ? 1 : 0);
