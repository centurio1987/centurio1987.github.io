---
name: ship-post
description: >
  발행된 글을 **최종 재검증하고 블로그 레포에 commit&push**하는 마무리 스킬. ① `bun run build`로
  회귀 없이 빌드되는지 확인하고 링크/이미지(잔존 figure·깨진 경로)/frontmatter 스키마를 재검증한 뒤,
  ② 공유 가드 스크립트(`scripts/git-commit-push.sh`)를 직접 호출해 발행물(과 관련 컴포넌트·이미지) 경로만 commit&push 한다.
  "/ship-post <파일>", "이 글 배포까지 끝내줘", "빌드 확인하고 푸시해줘" 같은 표현에 반응한다.
  파이프라인 **맨 마지막 단계**로, 자동 모드에서는 push까지 완전 자동(가드 스크립트는 항상 적용).
argument-hint: <발행된 글 경로 (src/content/posts/*.mdx)>
---

# ship-post 스킬

발행 파이프라인의 **마지막 단계**다. `publish-post`가 글을 `src/content/posts/`로 정식 편입한 뒤, 이 스킬이
**최종 빌드 재검증 → 블로그 레포 commit&push**로 배포를 끝낸다(GitHub Pages는 `main` push 시 자동 배포).

git 처리는 **이 스킬을 도는 세션이 직접** 공유 가드 스크립트(`scripts/git-commit-push.sh`)를 호출한다(서브에이전트에 위임하지 않는다).
빌드·검증은 이 스킬(또는 오케스트레이터/ship-finalizer)이 하고 git만 위탁한다.

## 워크플로우 상의 위치

```
… → post-finalize → publish-post (src/content/posts/로 편입) → [ship-post: build 재검증 → 가드 스크립트로 commit&push]
```

## 입력 / 출력 계약

- **입력**: 발행된 글 경로(`src/content/posts/<slug>.mdx`) + slug. (publish-post가 넘긴다.)
- **출력**: `bun run build` 통과 확인 + 블로그 레포 commit & (자동 모드) push 결과. 실패 시 원인 보고(자동 롤백 없음).

## 동작 순서

### 1. 최종 재검증
- **미처리 마커 하드 게이트**: `bun scripts/check-post-markers.ts` 실행 → 발행 글에 `[[[…]]]`·```viz```·```figure```·`<<meme:` 잔존이 있으면 **종료코드 1**. 실패면 **push로 넘어가지 않고** 처리(구조형은 make-image, 밈은 meme-inserter, 레거시는 viz로 대체/제거) 후 재검증. (CI `main.yml`도 동일 가드를 build 전에 돌린다.)
- **강조 렌더링 하드 게이트**: `bun scripts/check-emphasis.ts` 실행 → 강조가 닫히지 않아 별표째 화면에 나오는 자리가 있으면 **종료코드 1**. 한국어는 조사가 닫는 `**` 에 곧바로 붙어 `**창(window)**이` 가 강조로 성립하지 않는데, **빌드도 타입도 초록이라 이 게이트 말고는 잡히지 않는다.** (CI `main.yml` 도 build 전에 같은 가드를 돌린다.)
- **인용 문단 하드 게이트**: `bun scripts/check-quote-blocks.ts` 실행 → 인용 한 문단에 「둘째」·「셋째」가 이어 붙어 있으면 **종료코드 1**. 「읽기 전 약속 N」 프리앰블이 벽 하나로 읽히던 결함이고(vpn-anatomy-6 이 564자 한 문단으로 나갔다), 마크다운 문법은 멀쩡해서 빌드·타입·강조 게이트가 전부 초록이다. 고치는 법은 표지 앞에 `>` 만 있는 빈 줄 하나 — **글자는 안 바꾼다.** 300자 넘는 한 문단 인용은 보고만 하므로 사람이 판단한다. (CI `main.yml` 도 build 전에 같은 가드를 돌린다.)
- **글 표지 만들기**: `bun run covers:build` 실행 → 낡았거나 없는 표지(`public/images/<slug>/hero.webp`)를 찍는다. 2편째부터는 시리즈 글을 저절로 찾지만, **시리즈의 첫 편이나 시리즈가 아닌 글은 `bun run covers:build <slug>` 로 이름을 적어야** 생긴다. 제목이 세 줄을 넘으면 멈추고 머리말 `coverTitle` 을 적으라고 알린다. **새 편을 올리면 앞 편들의 표지도 함께 바뀐다** — 표지에 총 편수(`03/07`)가 있어서다. 바뀐 그림을 전부 커밋 경로에 넣는다. 표지는 자르지 않은 원본 서체(`.fonts-build/`, 커밋 안 함)로 그린다 — 원본이 없으면 그리지 않고 멈추므로 `bun run build && bun run fonts:build` 를 먼저 한 번 돈다(KAN-060).
- **표지 하드 게이트**: `bun run covers:build --check` 실행 → 시리즈 이름 · 편 · 총 편수 · 제목 · 저자가 지금 글과 다른 표지가 있으면 **종료코드 1**. 표지는 링크 미리보기와 RSS 에만 나와서 사이트를 열어 봐도 안 보인다.
- **`bun run build`** 실행 → 회귀 없이 통과하는지 확인(JSX/MDX 오류 1건이 전체 빌드를 깬다). 실패면 멈추고 원인 보고.
- **데코 전수 하드 게이트**: `bun run deco:verify` 실행 → 글 상세 전수에서 **인용 하나라도 두들 하트가 없거나 코드블록 하나라도 테이프가 없으면 종료코드 1**. 데코는 예외 없이 붙는 게 규칙이라(유저 지시) 「붙은 것과 안 붙은 것」이 갈리면 그건 절제가 아니라 고장이다. 어댑터가 안 걸리는 경로(순수 `.md`, 낡은 콘텐츠 캐시)도 여기서 잡힌다 — 빌드·타입·강조 게이트는 전부 초록이다. 브라우저를 띄우므로 CI 가 아니라 이 단계에서 돈다.
- **레이아웃 하드 게이트**: `bun run layout:verify` 실행 → 전 지면을 데스크톱 1440·모바일 390 으로 열어 **지면이 뷰포트를 넘거나, 코드블록 글자가 고정폭 칸을 벗어나거나, 상자 선 도식이 접히거나 세로선이 한 칸 꺾였거나, 글자 대비가 4.5:1 에 못 미치거나, 한글 낱말이 줄 끝에서 갈렸거나, 가로로 스크롤되는 칸에 키보드로 못 들어가거나, 글자가 그 서체 파일에 없으면 종료코드 1**. `talk-crdt-room-optimization` 이 모바일 지면 779px · 도식 전부 어긋난 채 빌드·타입·토큰·폭 게이트를 다 통과했던 자리다. 「칸을 벗어난 글자」나 「서체 파일에 없는 글자」면 `bun run fonts:build && bun run build` 뒤 다시 돌린다 — 서체 파일은 지면에 나온 글자만 담아서 새 글은 거의 늘 여기 걸린다(KAN-060). 다시 구운 `public/fonts/` 와 `scripts/fonts-coverage.json` 을 커밋 경로에 넣는다. 브라우저를 띄우므로 CI 가 아니라 이 단계에서 돈다.
- **빌드 뒤 `bun scripts/check-emphasis.ts --dist`** → 렌더된 HTML 을 직접 훑는 정본 검증. 소스 모드가 놓친 것이 여기서 잡힌다.
- **링크/이미지 재검증**:
  - 참조 이미지 경로가 실제로 존재하는지, co-located `.tsx` import 경로가 발행 위치 기준으로 맞는지.
  - 참조 이미지 경로(`/images/<slug>/…`)가 `public/images/<slug>/`에 실제로 존재하는지.
  - co-located `.tsx` import 경로가 발행 위치 기준으로 맞는지.
- **frontmatter 재검증**: `src/content.config.ts` 스키마와 호환되는지(`title`/`pubDate`/`category` 필수, `category`는 `src/lib/categories.ts` enum), `draft: true` 잔존이 없는지.
- 하나라도 실패하면 **push로 넘어가지 않고** 보고한다.

### 2. commit & push (**직접 한다**)
**`scripts/git-commit-push.sh` 를 Bash 로 직접 호출한다.** `git add -A`·`git commit` 을 손으로 치지 않는다 — 가드가 그 스크립트에 있다. 인자:
> **위임하지 않는다 — 이 자리를 부르는 세션이 직접 친다.** 한때 haiku 서브에이전트
> (`git-shipper`)에 위임했는데, 「스크립트만 호출하라」가 그 정의에 적혀 있었는데도 위임 프롬프트를
> 해석한 에이전트가 **공유 가드 스크립트를 고쳐서 푸시한** 실측 사고가 있었다. 적어 두는 것으로는
> 안 막힌다. **스크립트가 비0으로 끝나면 스크립트를 고치지 말고** 출력을 그대로 보고하고 멈춘다.

- `--repo <블로그 레포 경로>` · `--branch main` · `--message "post: <slug> 발행"`
- `--` 뒤에 **이번 글 관련 경로만**: `src/content/posts/<slug>.mdx`, `src/components/posts/<slug>/`, `public/images/<slug>/`, 그리고 표지가 바뀐 같은 시리즈 글의 `public/images/<다른 편>/hero.webp`. **전체 add 금지**.
- 가드(브랜치 일치·secret·대용량·`pull --rebase`·`--force` 금지)는 스크립트가 적용. 자동 모드면 실제 push까지.
- 스크립트가 비0으로 끝나면 멈추고 원인(브랜치 불일치/secret/충돌 등)을 보고(자동 롤백 안 함).

### 3. 종료 보고
빌드 결과, 재검증 통과/실패 항목, commit 해시·push 결과(또는 실패 원인), 배포 URL 안내(`/posts/<slug>`).

## 멱등성
- 이미 같은 내용이 커밋돼 staged 변경이 없으면 git 스크립트가 "nothing to commit"으로 무해하게 끝난다(중복 커밋 방지).
- 재실행해도 빌드·검증을 다시 돌릴 뿐 새 부작용이 없어야 한다.

## 참조 파일
- `scripts/git-commit-push.sh` — 공유 git 가드(이 스킬이 직접 호출). research 단계와 **동일 스크립트 재사용**(repo만 다름).

## 주의
- **검증 실패 시 push 금지.** 빌드/링크/frontmatter 중 하나라도 깨지면 배포하지 않고 보고한다.
- git은 **항상 가드 스크립트 경유**(직접 `git add -A`·`--force` 금지). push 두 지점(blog-research/블로그) 동일 정책.
- 자동 모드는 push까지 자동이지만 가드는 항상 적용된다 — secret/대용량/브랜치 안전장치는 우회하지 않는다.
