/**
 * 사이트가 보내는 서체 면(family × weight)의 표 — 글자 모으기 · 자르기 · 빠진 글자 검사가 함께 읽는다.
 *
 * 왜 표 하나인가.
 *   「어느 면이 있는가」를 세 도구가 각자 들면, 한쪽에만 면이 더해졌을 때 그 면으로 그린 글자를
 *   모으는 쪽과 자르는 쪽이 어긋난다. 그 어긋남은 「글자가 시스템 글꼴로 떨어진다」로만 나타나고
 *   빌드 · 타입 · 게이트가 모두 초록이다.
 *
 * 원본은 `google/fonts` 저장소에서 받고 **sha256 을 박는다** — `main` 은 움직이는 표적이라 안 박으면
 * 어느 날 다른 아웃라인을 자르고도 조용히 지나간다(`build-fonts.ts` 의 Gowun Dodum 과 같은 규약).
 * 값이 어긋나면 업스트림이 바뀐 것이므로 무엇이 바뀌었는지 먼저 보고 고친다.
 *
 * 면의 목록은 **KAN-060 시작 때 사이트가 부르던 면 그대로**다 — 구글 CSS 의
 * `Jua · Space Mono 400;700 · Gaegu 400;700 · JetBrains Mono 400;500` 과 자체 호스팅
 * `Gowun Dodum 400 · 500 · 700 · Code Grid 400`. 면을 빼거나 더하면 굵기 맞춤이 달라져 화면이 바뀐다.
 */
export interface Source { file: string; url: string; sha256: string }

const GF = "https://raw.githubusercontent.com/google/fonts/main/ofl";
export const SOURCES = {
  jua: { file: "Jua-Regular.ttf", url: `${GF}/jua/Jua-Regular.ttf`, sha256: "769677aef240bfc3b9965f2b50748075bff885e6c6992fc591a3fb268279f898" },
  gaegu400: { file: "Gaegu-Regular.ttf", url: `${GF}/gaegu/Gaegu-Regular.ttf`, sha256: "aa52c98336f7c62e2896fc8b12b56a75d5b476d88a2f104b0980f4f7ce0adfc3" },
  gaegu700: { file: "Gaegu-Bold.ttf", url: `${GF}/gaegu/Gaegu-Bold.ttf`, sha256: "cc38a4af9506a45254d1ce07c589ec473d9e5f0be319e5a77b17c214903f8c1c" },
  spaceMono400: { file: "SpaceMono-Regular.ttf", url: `${GF}/spacemono/SpaceMono-Regular.ttf`, sha256: "95837e182baeeada83368f7748db28357f0a1b75c6b84ff7065b5edf933c8e18" },
  spaceMono700: { file: "SpaceMono-Bold.ttf", url: `${GF}/spacemono/SpaceMono-Bold.ttf`, sha256: "405e73d41afb7e5906efce206a326af5c956f38e255f35421c260e861e599c59" },
  jbm: { file: "JetBrainsMono[wght].ttf", url: `${GF}/jetbrainsmono/JetBrainsMono%5Bwght%5D.ttf`, sha256: "48715a42ec242c21e9f02692891e147d022299a52e48d5e413e1a942193ffeda" },
  gowun: { file: "GowunDodum-Regular.ttf", url: `${GF}/gowundodum/GowunDodum-Regular.ttf`, sha256: "a6e457933227483a11758fd0947bc74422a106d46f0bf057fdaa5af94a30067d" },
} satisfies Record<string, Source>;
export type SourceId = keyof typeof SOURCES;

export interface Face {
  family: string;
  weight: number;
  source: SourceId;
  /** 원본이 가진 글자 가운데 이 면에 **담지 않는** 글자. 지금 화면을 그대로 두려고 뺀다 — 이유는 아래 표. */
  exclude?: string;
}

/**
 * Gowun Dodum 은 KAN-080 부터 공백(U+0020)을 안 담았다(글자 수집이 코드포인트 32 이하를 버렸다).
 * 그래서 본문의 띄어쓰기는 스택 다음 이름(`sans-serif`, 시스템 글꼴)이 그린다. 공백을 담으면 단어
 * 사이가 달라져 「글꼴이 다 온 뒤의 화면이 같다」가 깨지므로, KAN-060 은 이 상태를 **그대로 두고**
 * 검토서에 판단 항목으로 올린다. 고치기로 하면 이 줄을 지우고 다시 자른다.
 */
const GOWUN_KEEP_AS_IS = " ";

export const FACES: Face[] = [
  { family: "Jua", weight: 400, source: "jua" },
  { family: "Gaegu", weight: 400, source: "gaegu400" },
  { family: "Gaegu", weight: 700, source: "gaegu700" },
  { family: "Space Mono", weight: 400, source: "spaceMono400" },
  { family: "Space Mono", weight: 700, source: "spaceMono700" },
  { family: "JetBrains Mono", weight: 400, source: "jbm" },
  { family: "JetBrains Mono", weight: 500, source: "jbm" },
  { family: "Gowun Dodum", weight: 400, source: "gowun", exclude: GOWUN_KEEP_AS_IS },
  { family: "Gowun Dodum", weight: 500, source: "gowun", exclude: GOWUN_KEEP_AS_IS },
  { family: "Gowun Dodum", weight: 700, source: "gowun", exclude: GOWUN_KEEP_AS_IS },
];

/** 코드블록 보조 서체. `code_grid.py` 가 JetBrains Mono 와 Gowun Dodum 원본에서 따로 굽는다 —
 *  담는 글자는 `<pre>` 안의 라틴 밖 글자이고, 어느 원본에도 없으면 못 담는다. */
export const CODE_GRID = "Code Grid";

export const faceId = (f: { family: string; weight: number }) => `${f.family}@${f.weight}`;

/**
 * CSS 의 굵기 맞춤(CSS Fonts 4 §5.2). 같은 이름의 면들 가운데 원하는 굵기에 맞는 하나를 고른다.
 * 400~500 은 위로 500 까지 → 아래로 → 500 위로, 400 아래는 아래로 → 위로, 500 위는 위로 → 아래로.
 */
export function matchWeight(available: number[], want: number): number {
  const a = [...available].sort((x, y) => x - y);
  if (a.includes(want)) return want;
  const up = (lo: number, hi = 1000) => a.filter((x) => x > lo && x <= hi);
  const down = (hi: number) => a.filter((x) => x < hi).reverse();
  if (want >= 400 && want <= 500) return up(want, 500)[0] ?? down(want)[0] ?? up(500)[0];
  if (want < 400) return down(want)[0] ?? up(want)[0];
  return up(want)[0] ?? down(want)[0];
}

/** `"Gowun Dodum", sans-serif` → `["Gowun Dodum", "sans-serif"]`. */
export const parseFamilies = (css: string) => css.split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
