/**
 * 코드블록 색 — 구문 강조 도구 Shiki 의 `github-light` 에서 **네 색만** 사이트 토큰으로 바꾼다.
 *
 * 왜 필요한가. `github-light` 는 흰 바탕에서 고른 색이고 이 블로그의 코드블록은 크림 카드
 * (`--surface` #F8F3E8) 위에 앉는다. 바탕이 어두워진 만큼 대비가 모자라서 주석 4.35 · 빨강 4.13 ·
 * 초록 4.18 · 주황 3.15 로 네 색이 기준(4.5:1)에 못 미쳤다. 코드블록이 글마다 있어 미달이 600곳
 * 가까이 나왔다(KAN-087). 파랑 #005cc5 · 남색 #032f62 · 보라 #6f42c1 은 넘으므로 그대로 둔다.
 *
 * 테마 파일을 복사해 고치지 않는다. 복사본은 패키지가 문법 범위를 고쳐도 못 따라간다.
 * 색을 값이 아니라 `var()` 로 바꾸므로 토큰이 바뀌면 코드 색도 함께 바뀐다.
 *
 * `--cat-*` 는 원래 카테고리 배지 색이지만(DESIGN_CONCEPT.md §4) 여기서는 팔레트에 이미 있는 빨강과
 * 초록으로 쓴다. 코드 색을 위해 토큰을 새로 만들면 같은 색조의 빨강이 두 벌이 된다.
 */
import githubLight from "shiki/themes/github-light.mjs";

/** 키는 `github-light` 가 실제로 쓰는 소문자 hex 다. */
const REPLACE = {
  "#6a737d": "var(--ink-3)", // 주석
  "#d73a49": "var(--cat-strategy)", // 예약어
  "#22863a": "var(--cat-planning)", // 태그·속성 이름
  "#e36209": "var(--pop-ink)", // 매개변수
};

export const codeTheme = {
  ...githubLight,
  colorReplacements: { ...githubLight.colorReplacements, ...REPLACE },
};
