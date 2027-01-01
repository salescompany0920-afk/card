# mandalart/ — 개인 만다라트 페이지와 자기개선 사이클

- 규칙의 원본은 `.claude/skills/mandalart-improve/SKILL.md` 다. 이 폴더를 고치기 전에 그 문서의 "보호 구역"과 "비공개 규칙"을 읽는다.
- 지도: `index.html`(페이지, 맨 위 `mdl-engine` 스크립트가 순수 계산 엔진) · `tools/`(검사·테스트) · `packs/`(저장소 개선안) · `cycles/`(후보 목록 backlog.json 과 사이클 기록) · `GUIDE.md`·`SYSTEM.md`·`LIFE.md`(근거 문서).
- 페이지를 고쳤으면 `node mandalart/tools/check.mjs` 가 전부 통과해야 커밋한다. 브라우저 테스트를 못 돌렸으면 통과가 아니라 "미실행"으로 보고한다.
- 메인 반영은 사이클 브랜치와 PR 로만 한다. PR 본문 첫머리에 한국어 3줄 요약을 쓴다.
- 같은 출처의 `/open` 페이지는 innerHTML 과 URL 매개변수를 쓴다. 그 페이지를 고칠 때는 만다라트 데이터(localStorage)가 읽힐 수 없는지 함께 점검한다.
