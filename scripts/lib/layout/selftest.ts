/**
 * 자가검사 — 고장을 일부러 넣어 **축마다 자기 사유로** 무는지 본다.
 *
 * 이 게이트는 측정이 0건이면 통과한다. 그런데 선택자가 빗나가거나 측정 함수가 조용히 빈
 * 배열을 돌려주면 그것도 0건이다 — 죽은 게이트와 깨끗한 사이트가 화면에서 같은 모양이 된다.
 * 그래서 매 실행 첫머리에 실제 지면 하나를 열고 `main` 을 픽스처로 갈아 끼운 뒤, 깨끗한 상태
 * (잡음 0 이어야 한다)와 고장들을 차례로 돌린다. 진짜 글을 쓰지 않는 이유는 글이 고쳐지거나
 * 도식이 사라져도 이 검사가 안 흔들려야 하기 때문이다. 지면 하나를 빌리는 것은 사이트의 실제
 * CSS·서체 배관 위에서 재야 칸 판정이 의미가 있어서다.
 */

/** 열이 맞는 도식. 한글은 두 칸으로 센다(터미널·편집기와 같다). */
const DIAGRAM = [
  "클라이언트          backend",
  "    │                  │",
  "    │ ① 권한 확인      │",
  "    │─────────────────>│",
  "    │                  │",
];

/** `fonts:build` 가 칸 서체에 늘 담는 글자 — 안 담으면 사이트 글이 바뀌는 것만으로
 *  깨끗한 픽스처가 칸을 벗어나 자가검사가 잡음으로 실패한다. */
export const FIXTURE_CHARS = [...new Set(DIAGRAM.join(""))].join("");

const preHtml =(lines: string[], cls = "astro-code github-light code-diagram", style = "overflow-x: auto; white-space: pre;") =>
  `<pre class="${cls}" style="${style}" tabindex="0"><code>` +
  lines.map((l) => `<span class="line"><span>${l}</span></span>`).join("\n") +
  `</code></pre>`;

/** 물면 안 되는 자리 — 대비·낱말·키보드 축이 이것들을 물면 잡음이다(각 축 모듈의 「빼는 것」). */
const ALLOWED = [
  // 일부러 한 글자씩 채우는 칸
  `<div style="width:80px;word-break:break-all">암호문조각암호문조각암호문조각</div>`,
  // 낱말이 칸보다 길어 어떻게 해도 한 줄에 안 들어가는 자리
  `<div style="width:64px;word-break:keep-all;overflow-wrap:break-word">칸보다훨씬긴낱말하나</div>`,
  // 키보드로 들어갈 수 있는 가로 스크롤 칸
  `<div style="width:240px;overflow-x:auto" role="region" aria-label="표" tabindex="0"><div style="width:900px">넓은 표</div></div>`,
].join("");

export const FIXTURE_CLEAN =
  `<article class="prose" style="color:#20264a;background:#fff"><p>layout 자가검사 픽스처</p>` +
  `${ALLOWED}${preHtml(DIAGRAM)}</article>`;

/** 깨끗한 픽스처의 글자 — `fonts:build` 가 본문 서체(Gowun Dodum 400)에 늘 담는다. 이유는 `FIXTURE_CHARS` 와 같다. */
export const FIXTURE_TEXT = [...new Set(FIXTURE_CLEAN.replace(/<[^>]+>/g, ""))].join("");

export type Fault = { name: string; html: string; css?: string; viewport?: "mobile"; expect: "overflow" | "grid" | "font" | "unwrapped" | "jog" | "contrast" | "words" | "keyboard" | "glyphs" };

export const FAULTS: Fault[] = [
  {
    name: "칸 서체를 빼고 --font-code 로 되돌린다 (KAN-080 이 만든 모양)",
    html: FIXTURE_CLEAN,
    css: "pre.astro-code code { font-family: var(--font-code) !important; }",
    expect: "grid",
  },
  {
    name: "도식에서 code-diagram 을 떼고 pre-wrap 으로 둔다 (변환기가 빠진 모양)",
    html: `<article class="prose">${preHtml(DIAGRAM, "astro-code github-light", "overflow-x: auto; white-space: pre-wrap;")}</article>`,
    expect: "unwrapped",
  },
  {
    name: "세로선 하나를 한 칸 민다 (원문 오타)",
    html: `<article class="prose">${preHtml(DIAGRAM.map((l, i) => (i === 2 ? l.replace(/ │$/, "  │") : l)))}</article>`,
    expect: "jog",
  },
  {
    name: "min-width 없는 flex 자식에 긴 도식을 넣는다 (QA.astro 가 그랬다)",
    html:
      `<div style="display:flex;gap:8px"><span style="flex:none;width:38px"></span><div>` +
      preHtml(["│" + "─".repeat(160) + "│"]) +
      `</div></div>`,
    viewport: "mobile",
    expect: "overflow",
  },
  {
    name: "선언한 서체 파일이 없다 (새 서체를 굽고 빌드를 안 다시 돌린 모양)",
    html: `<article class="prose"><p style="font-family:'Layout Gate Fault'">가</p></article>`,
    css: "@font-face { font-family: 'Layout Gate Fault'; src: url('/fonts/__layout-gate-missing__.woff2') format('woff2'); }",
    expect: "font",
  },
  {
    name: "글자를 바탕에 묻히는 회색으로 쓴다 (옛 --ink-3 이 크림 바탕에서 4.01:1 이었다)",
    html: `<article class="prose"><p style="color:#6f7390;background:#f3eee4">날짜와 설명</p></article>`,
    expect: "contrast",
  },
  {
    name: "글자에 투명도를 걸어 흐리게 한다 (시리즈 테이프의 SER. 가 그랬다)",
    html: `<article class="prose"><p style="color:#745208;background:#f0dca8"><span style="opacity:.5">흐린 머리말</span></p></article>`,
    expect: "contrast",
  },
  {
    name: "낱말 단위 줄바꿈이 빠진다 (body 에 keep-all 이 없던 모양)",
    html: `<article class="prose"><p style="word-break:normal;width:150px">줄바꿈규칙이 빠지면 한국어낱말이 아무데서나 갈라집니다</p></article>`,
    viewport: "mobile",
    expect: "words",
  },
  {
    name: "넓은 표를 tabindex 없이 스크롤 칸에 넣는다 (rehype-wrap-tables 가 그랬다)",
    html: `<article class="prose"><div class="table-wrap" style="width:240px;overflow-x:auto"><table style="width:900px"><tbody><tr><td>하나</td><td>둘</td></tr></tbody></table></div></article>`,
    viewport: "mobile",
    expect: "keyboard",
  },
];
