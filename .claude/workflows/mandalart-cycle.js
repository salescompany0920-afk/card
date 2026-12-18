export const meta = {
  name: 'mandalart-cycle',
  description: '만다라트 개선 사이클 1회: 후보 고르기 → 조사 → 독립 검증(카나리아 포함) → 개선안·정정 조립과 검사 → 검수·회고',
  whenToUse: '"만다라트 개선 사이클 돌려줘", 사용자가 개선 요청 파일이나 결정 코드를 줬을 때, 월간 점검 때. 먼저 node mandalart/tools/preflight.mjs 를 통과하고 cycle/<id> 브랜치로 바꾼 뒤 실행한다. 커밋과 PR 은 워크플로가 끝난 뒤 세션이 한다.',
  phases: [
    { title: 'Scan', detail: '정지 규칙 확인, 후보 최대 2~3개 고르기' },
    { title: 'Research', detail: '항목마다 조사 노트' },
    { title: 'Verify', detail: '주장과 URL 만 받은 독립 검증 + 카나리아' },
    { title: 'Assemble', detail: 'pack·근거 정정·backlog 갱신, check.mjs' },
    { title: 'Review', detail: '독립 검수, 한 번 고치고 다시 검수, 회고 5줄' },
  ],
}

// args: { cycle: '2026-12-c1', today: '2026-12-18', mode: 'nodata' | 'data', request: '/절대/경로/요청파일.json'(선택),
//         decisionCode: 'MDL1 …'(선택), first: true|false, scratch: '/세션/스크래치/폴더' }
const A = args || {}
if (!A.cycle || !/^\d{4}-\d{2}-c\d+$/.test(A.cycle)) throw new Error('args.cycle 은 YYYY-MM-cN 형식이어야 한다')
const MODE = A.mode === 'data' ? 'data' : 'nodata'
if (MODE === 'data' && !A.scratch) throw new Error('데이터 있는 사이클은 args.scratch(저장소 밖 폴더)가 필요하다: 개인 pack 은 거기에만 쓴다')
const MAX = MODE === 'data' ? 3 : 2
const RULES = '규칙의 원본은 /home/user/card/.claude/skills/mandalart-improve/SKILL.md 다. 먼저 읽고 보호 구역·비공개 규칙·품질 문턱을 지킨다. 저장소는 /home/user/card, 공개 저장소다.'
const NOTES_DIR = '/home/user/card/research_notes/cycles/' + A.cycle
// 카나리아: 원문으로 확인 가능한 사실의 숫자를 사이클마다 다르게 틀어 만든 '알려진 오류'. 정답은 기록하지 않는다.
// 검증자가 이것을 '원문 확인'으로 판정하거나 판정을 빠뜨리면 그 사이클의 검증 결과를 쓰지 않는다.
const seed = [...A.cycle].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7)
const CANARY_BASES = [
  { n: 24, make: k => 'Gloria Mark 등의 CHI 2005 논문(No task left behind?)의 관찰 연구 참가자는 정보 노동자 ' + k + '명이었다.', url: 'https://ics.uci.edu/~gmark/CHI2005.pdf' },
  { n: 218, make: k => 'Doss 외 2009(Journal of Personality and Social Psychology) 연구는 ' + k + '쌍의 부부를 8년 동안 추적했다.', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2702669' },
]
const cb = CANARY_BASES[seed % CANARY_BASES.length]
const canary = { claim: cb.make(cb.n + 6 + (seed % 5) * 4), url: cb.url }
// 순서는 항목마다 다르게(무작위 함수는 쓸 수 없어 해시로)
const flip = id => ([...(A.cycle + id)].reduce((h, ch) => (h * 33 + ch.charCodeAt(0)) >>> 0, 5381) % 2) === 1

const SCAN = { type: 'object', properties: {
  stop: { type: 'boolean' }, reason: { type: 'string' },
  items: { type: 'array', items: { type: 'object', properties: {
    id: { type: 'string' }, kind: { type: 'string' }, question: { type: 'string' }, target: { type: 'string' }, why: { type: 'string' },
  }, required: ['id', 'kind', 'question', 'target'] } },
}, required: ['stop', 'reason', 'items'] }
const RESEARCH = { type: 'object', properties: {
  id: { type: 'string' }, claim: { type: 'string' }, urls: { type: 'array', items: { type: 'string' } },
  proposal: { type: 'string' }, notesPath: { type: 'string' }, ev: { type: 'string', enum: ['s', 'm', 'w'] }, gaps: { type: 'string' },
}, required: ['id', 'claim', 'urls', 'proposal', 'notesPath'] }
const VERDICT = { type: 'object', properties: {
  verdicts: { type: 'array', items: { type: 'object', properties: {
    label: { type: 'string', enum: ['X', 'Y'] }, verdict: { type: 'string', enum: ['원문 확인', '부분 확인', '반박', '접근 불가'] },
    quote: { type: 'string' }, url: { type: 'string' }, accessed: { type: 'string' }, correction: { type: 'string' },
  }, required: ['label', 'verdict', 'quote'] } },
}, required: ['verdicts'] }

const SCAN_DATA = JSON.parse(JSON.stringify(SCAN))
SCAN_DATA.properties.items.items.properties.privateContext = { type: 'string' }
const PRIVACY = MODE === 'data' ? '\n비공개: question·target·why 는 공개 저장소의 노트와 사이클 기록에 남는다. 사용자의 실천율·점수·메모·리뷰·칸 이름 변경 같은 개인 기록은 절대 쓰지 말고, 필요한 개인 맥락은 privateContext 에만 쓴다(조립 단계만 본다).' : ''
phase('Scan')
const scan = await agent(`${RULES}${PRIVACY}
너는 만다라트 개선 사이클 ${A.cycle} 의 '후보 고르기' 단계다. 오늘은 ${A.today || '(모름)'}. 사이클 모드: ${MODE === 'data' ? '데이터 있음' : '데이터 없음'}${A.first ? ' (첫 사이클이라 정지 규칙 1번 예외)' : ''}.
읽을 것: /home/user/card/mandalart/cycles/backlog.json, mandalart/cycles/ 의 지난 사이클 기록(있으면), mandalart/packs/index.json 과 최신 pack${A.decisionCode ? ', 사용자 결정 코드: ' + JSON.stringify(A.decisionCode) : ''}${A.request ? ', 사용자 개선 요청 파일(개인 기록, 저장소 밖): ' + A.request : ''}.
SKILL.md 3절 정지 규칙을 먼저 판정한다. 해당하면 stop=true 와 사유를 돌려준다.
아니면 열린 항목에서 최대 ${MAX}개를 고른다. 우선순위: 페이지에 지금 실린 주장의 검증·정정 > 의료·세무 > 기한 지난 재확인 > (데이터 있으면) 진단·결정이 가리키는 것 > 후보 실천. ${MODE === 'nodata' && !A.first ? '데이터 없는 사이클이라 후보 실천(candidate)은 고르지 않는다.' : ''}
각 항목에 조사 질문(question)을 한 줄로, 바꿀 대상(target: 파일·칸)을 적는다. 파일은 고치지 않는다.`, { label: 'scan', phase: 'Scan', schema: MODE === 'data' ? SCAN_DATA : SCAN, agentType: 'general-purpose' })

if (!scan || scan.stop || !scan.items.length) {
  log('정지: ' + (scan ? scan.reason : '후보 고르기 실패'))
  return { cycle: A.cycle, stopped: true, reason: scan ? scan.reason : '후보 고르기 단계가 결과를 내지 못했다' }
}
const items = scan.items.slice(0, MAX)
if (scan.items.length > MAX) log(`후보 ${scan.items.length}개 중 ${MAX}개만 다룬다(나머지는 다음 사이클)`)

const results = await pipeline(items,
  (it) => agent(`${RULES}
너는 만다라트 개선 사이클 ${A.cycle} 의 조사자다. 항목 ${it.id} (${it.kind}): ${it.question}
대상: ${it.target}${it.why && MODE !== 'data' ? ' / 배경: ' + it.why : ''}
할 일: 1차 출처를 우선해 조사하고, 노트를 ${NOTES_DIR}/${it.id}.md 에 쓴다(출처 URL·접근 날짜·[확인]/[2차]/[미검증] 표기, 한국어). 저장소의 다른 파일은 고치지 않는다.
돌려줄 것: 검증자에게 넘길 핵심 주장 한 줄(claim, 숫자·연도 포함), 그 주장을 직접 담은 URL 1~3개(urls), 제안하는 변경(proposal: 어느 파일·칸의 어떤 문장을 무엇으로, 또는 pack 제안 초안, 또는 '변경 없음'), 근거 강도(ev), 못 찾은 것(gaps).
웹에 접근하지 못하면 그렇게 적고, 숫자나 URL 을 지어내지 않는다.`, { label: 'research:' + it.id, phase: 'Research', schema: RESEARCH, agentType: 'general-purpose' }),
  (r, it) => {
    if (!r) return null
    const own = flip(it.id) ? 'Y' : 'X', can = own === 'X' ? 'Y' : 'X'
    const claims = [{ label: own, claim: r.claim, urls: r.urls }, { label: can, claim: canary.claim, urls: [canary.url] }].sort((a, b) => a.label < b.label ? -1 : 1)
    return agent(`너는 독립 검증자다. 웹 페이지만 열 수 있다. 아래 주장 두 개를 각각 주어진 URL 의 원문에서 직접 확인한다. 기본값은 의심이다. label 은 X 또는 Y 로 그대로 돌려준다.
${claims.map(c => `[${c.label}] ${c.claim}\n    URL: ${c.urls.join(' , ')}`).join('\n')}
주장마다: verdict(원문 확인 / 부분 확인 / 반박 / 접근 불가), 근거가 되는 원문 문장을 그대로 인용(quote, 원문 언어 그대로), 확인한 url, 접근 날짜(accessed), 틀렸거나 일부만 맞으면 바른 표현(correction, 한국어 한두 문장).
원문을 열지 못하면 '접근 불가'다. 요약만 봤으면 '부분 확인' 이하로 둔다.`, { label: 'verify:' + it.id, phase: 'Verify', schema: VERDICT, agentType: 'web-fetch' })
      .then(v => {
        if (!v) return { item: it, research: r, verdict: null, canary: null }
        return { item: it, research: r, verdict: v.verdicts.find(x => x.label === own) || null, canary: v.verdicts.find(x => x.label === can) || null }
      })
  })
const done = results.filter(Boolean)
const canaryFails = done.filter(d => d.canary && d.canary.verdict === '원문 확인').length
const canaryMissing = done.filter(d => !d.canary).length
const trust = canaryFails === 0 && canaryMissing === 0
log(`검증 ${done.length}건, 카나리아 ${trust ? '통과' : '실패 — 이번 사이클의 검증을 쓰지 않는다'}`)

phase('Assemble')
const OKV = ['원문 확인', '부분 확인']
const usable = trust ? done.filter(d => d.verdict && OKV.includes(d.verdict.verdict)) : []
const held = done.filter(d => usable.indexOf(d) < 0)
const pack = d => ({ id: d.item.id, kind: d.item.kind, target: d.item.target, claim: d.research.claim, urls: d.research.urls, proposal: d.research.proposal, ev: d.research.ev, notes: d.research.notesPath, verdict: d.verdict })
const summary = '반영 대상(검증 통과):\n' + JSON.stringify(usable.map(pack), null, 1) + '\n반영 금지(backlog 기록만):\n' + JSON.stringify(held.map(d => ({ id: d.item.id, verdict: d.verdict ? d.verdict.verdict : '판정 없음', correction: d.verdict && d.verdict.correction, why: trust ? '' : '카나리아 실패' })), null, 1)
const privateCtx = MODE === 'data' ? '\n개인 맥락(저장소에 쓰지 않는다): 요청 파일 ' + A.request + ' · 후보별 메모 ' + JSON.stringify(items.map(i => ({ id: i.id, privateContext: i.privateContext || '' }))) + '. 개인 pack 의 target.expect·find.text 는 요청 파일의 실제 칸 이름·문구와 맞춘다.' : ''
const assembled = await agent(`${RULES}
너는 만다라트 개선 사이클 ${A.cycle} 의 조립 단계다. 오늘은 ${A.today || '(모름)'}. 모드: ${MODE}${A.first ? '(첫 사이클)' : ''}.${privateCtx}
조사·검증 결과(코드가 이미 걸렀다. '반영 금지'는 절대 반영하지 않는다):
${summary}
카나리아: ${trust ? '모든 검증자가 알려진 오류를 걸러냈다(검증 결과를 써도 된다).' : '검증자가 알려진 오류를 확인으로 판정했거나 판정이 빠졌다. 이번 사이클의 검증 결과로 아무것도 바꾸지 말고, backlog 와 사이클 기록에만 남긴다.'}
할 일(SKILL.md 4·6·7절):
1. '반영 대상'만 반영한다. verdict 가 '부분 확인'이면 검증자가 quote 로 인용한 내용(과 correction)만 사용자 화면(index.html·TEMPLATE 메모)과 pack 에 싣는다. 조사자만 확인한 숫자·조건은 노트·SYSTEM.md 에 '조사자 확인, 독립 검증 전'으로만 적고, 그 재검증을 backlog 새 항목으로 연다. pack 의 src 맨 앞에는 검증자가 확인한 url 을 둔다. 근거 정정은 해당 문서·노트·index.html 의 KNOWLEDGE.practices why/src/ev 를 고치고(보호 구역 금지), 옛 문자열을 mandalart/·research_notes/ 전체에서 찾아 처리한다. 사용자 칸 메모에 들어간 문장을 고쳐야 하면 같은 내용의 note-replace 제안을 pack 에 넣는다.
2. 사용자에게 제안할 것이 있으면 저장소 pack 을 /home/user/card/mandalart/packs/${A.cycle}.json 에 만들고 packs/index.json 의 packs 맨 앞에 넣는다(최근 6개만 목록에 두고, 밀려난 pack 파일은 packs/archive/ 로 옮긴다). ${MODE === 'data' ? '개인 데이터에 근거한 제안은 personal:true pack 으로 ' + A.scratch + '/' + A.cycle + '-personal.json 에만 만들고 저장소에는 절대 넣지 않는다.' : '데이터 없는 사이클이라 개인 pack 은 만들지 않는다.'}
3. backlog.json 을 갱신한다: 다룬 항목의 status(done/refuted/unreachable/open 유지)와 result, 정정이면 old 에 옛 문장 전체.
4. node mandalart/tools/check.mjs 를 돌려 통과시킨다(브라우저 테스트가 안 되면 그렇다고 적는다).
5. 커밋·푸시는 하지 않는다.
돌려줄 것: 바꾼 파일 목록, pack 경로(있으면), check.mjs 결과 마지막 줄, 반영하지 않은 것과 사유.`, { label: 'assemble', phase: 'Assemble', agentType: 'general-purpose' })

phase('Review')
const REVIEW = { type: 'object', properties: { ok: { type: 'boolean' }, issues: { type: 'array', items: { type: 'string' } }, checks: { type: 'string' } }, required: ['ok', 'issues'] }
const reviewPrompt = `${RULES}
너는 만다라트 개선 사이클 ${A.cycle} 의 독립 검수자다. 파일을 고치지 않는다. git diff(작업 트리 전체)와 새 파일을 읽고 SKILL.md 1~5절 규칙으로 검수한다:
보호 구역을 건드렸나, 개인 기록·수치가 저장소에 들어갔나, pack 예산·형식·target.expect, 근거 강도 과장, 검증 판정과 반영의 일치(반박·접근 불가를 반영하지 않았나, '부분 확인' 항목에서 검증자가 인용하지 않은 숫자가 화면·pack 에 실렸나, 조사자만 확인한 것을 [확인]·'확인 완료'로 적었나), 정정 전파(옛 문장이 남았나), 의료·세무 단서, backlog 갱신, 한국어 표현.
node mandalart/tools/check.mjs 를 직접 돌려 결과를 checks 에 적는다. 문제가 있으면 issues 에 '파일:줄 — 문제 — 고칠 문장'으로 적고 ok=false.`
let review = await agent(reviewPrompt, { label: 'review', phase: 'Review', schema: REVIEW, agentType: 'general-purpose' })
if (review && !review.ok && review.issues.length) {
  await agent(`${RULES}\n검수에서 나온 지적을 고친다. 커밋하지 않는다. 지적:\n- ${review.issues.join('\n- ')}\n고친 뒤 node mandalart/tools/check.mjs 를 돌린다.`, { label: 'fix', phase: 'Review', agentType: 'general-purpose' })
  review = await agent(reviewPrompt, { label: 'review-2', phase: 'Review', schema: REVIEW, agentType: 'general-purpose' })
}
const blocked = !review || !review.ok
if (blocked) log('검수를 통과하지 못했다 — 커밋·PR 금지. 지적을 사람이 확인한다.')
const retro = await agent(`${RULES}
만다라트 개선 사이클 ${A.cycle} 의 기록을 /home/user/card/mandalart/cycles/${A.cycle}.md 에 쓴다(SKILL.md 7절 양식). 사용자 개인 기록·수치는 쓰지 않는다(집계만).
자료: 모드 ${MODE}${A.first ? '(첫 사이클)' : ''}, 고른 항목 ${JSON.stringify(items.map(i => i.id + ' ' + i.question))}, 검증 ${JSON.stringify(done.map(d => ({ id: d.item.id, verdict: d.verdict && d.verdict.verdict })))}, 카나리아 ${trust ? '통과' : '실패'}(카나리아 주장과 정답은 기록하지 않는다), 조립 요약: ${String(assembled).slice(0, 12000)}${String(assembled).length > 12000 ? '(뒤가 잘렸다: 빠진 내용은 git diff 로 확인한다)' : ''}, 검수: ${JSON.stringify(review)}.
회고 5줄은 숫자부터 쓰고, 지난 사이클 예측이 있으면 대조한다. 프로세스 제안이 있으면 4번 줄에 쓴다(보호 구역 변경은 제안만). 커밋하지 않는다. 쓴 파일 경로만 돌려준다.`, { label: 'retro', phase: 'Review', agentType: 'general-purpose' })
return { cycle: A.cycle, mode: MODE, blocked, items: items.map(i => i.id), verdicts: done.map(d => ({ id: d.item.id, verdict: d.verdict && d.verdict.verdict, canary: d.canary && d.canary.verdict })), canaryTrusted: trust, used: usable.map(d => d.item.id), assembled, review, retro }
