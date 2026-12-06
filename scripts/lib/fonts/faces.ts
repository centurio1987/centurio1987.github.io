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
 * `Gowun Dodum 400 · 500 · 700 · Code Grid 400`, 그리고 **시각화가 있는 지면에서만** JetBrains Mono 700
 * (시각화 패키지가 본문에 `@import` 로 넣었다). 면을 빼거나 더하면 굵기 맞춤이 달라져 화면이 바뀐다.
 *
 * 구글에서 받던 면은 **구글이 보내던 글자 범위 안에서만** 글자를 그린다(`google-ranges.json`). 원본에
 * 있어도 범위 밖 글자는 브라우저가 그 면을 건너뛰고 다음 이름으로 그렸기 때문이다.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import googleRanges from "./google-ranges.json" with { type: "json" };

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
  /** `viz` 면 시각화가 있는 지면에서만 있는 면이다 — `@font-face` 가 `fonts-viz.css` 로 가고 시각화 부품만 들여온다. */
  scope?: "viz";
}

/**
 * JetBrains Mono 700 은 시각화가 있는 지면에만 있었다. 시각화 패키지의 `VisualizationStyleGuideProvider` 가
 * 구글 `@import`(400;500;700)를 본문에 넣었고, 사이트 CSS 는 400;500 만 불렀다. 그래서 `<strong><code>` 같은
 * 600 이상 요청이 시각화 지면에서는 진짜 700 으로, 다른 지면에서는 500 을 브라우저가 굵게 흉내 낸 모양으로
 * 그려졌다(2026-12-07 조사: 앞쪽 13지면 · 뒤쪽 11지면). KAN-060 은 이 차이를 **그대로 두고** 검토서
 * 판단 항목으로 올린다. 모든 지면에 700 을 주기로 하면 `scope` 를 지운다.
 */
const JBM_700_VIZ_ONLY = "viz" as const;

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
  { family: "JetBrains Mono", weight: 700, source: "jbm", scope: JBM_700_VIZ_ONLY },
  { family: "Gowun Dodum", weight: 400, source: "gowun", exclude: GOWUN_KEEP_AS_IS },
  { family: "Gowun Dodum", weight: 500, source: "gowun", exclude: GOWUN_KEEP_AS_IS },
  { family: "Gowun Dodum", weight: 700, source: "gowun", exclude: GOWUN_KEEP_AS_IS },
];

/**
 * 보내는 파일. 정적 면은 면 하나 = 파일 하나다. **JetBrains Mono 만 가변 글꼴 파일 하나**다 — 구글이
 * 그렇게 보냈다. 측정 브라우저(Chrome 149)로 받으면 사이트의 `wght@400;500` 과 시각화의 `@import`
 * (`400;500;700`)가 **같은 파일 하나**를 가리키고, 그 파일의 굵기 축은 400~800 이다(위쪽 변화는 원본
 * 그대로). 그래서 파일은 하나이고, `@font-face` 규칙만 사이트(400 · 500)와 시각화 지면(700)으로 나뉜다.
 *
 * 굵기마다 고정 파일로 뽑으면 500 에서 윤곽 좌표가 정수로 반올림돼 글자 가장자리 픽셀이 달라졌다
 * (2026-12-07, VPN 3편 인라인 코드 93픽셀이 32단계 넘게 차이). 축을 400~500 으로 좁혀도 달랐다 —
 * 축 위 좌표를 다시 계산하면서 반올림이 갈린다. 옛 사용자 에이전트(Chrome 131)는 축 400~500 짜리를
 * 따로 받았다 — 구글은 브라우저마다 다른 파일을 보내므로, 맞추는 기준은 측정 브라우저가 받은 파일이다.
 */
export interface ServedRule { weight: number; scope?: "viz" }
export interface ServedFile {
  name: string;                         // public/fonts/<name>.woff2
  family: string;
  source: SourceId;
  rules: ServedRule[];                  // 이 파일을 가리키는 `@font-face` — 굵기와 어느 CSS 에 실리는가
  axis?: [number, number, number];      // 가변 파일의 wght 축 (최소, 기본, 최대)
}
const VARIABLE_FILES: ServedFile[] = [
  {
    name: "jetbrains-mono", family: "JetBrains Mono", source: "jbm", axis: [400, 400, 800],
    rules: [{ weight: 400 }, { weight: 500 }, { weight: 700, scope: JBM_700_VIZ_ONLY }],
  },
];
const fileName = (f: { family: string; weight: number }) => `${f.family.toLowerCase().replace(/ /g, "-")}-${f.weight}`;
/** Gowun Dodum(본문 서체, `bake.py` 가 따로 굽는다)을 뺀 나머지 면이 보내는 파일 전부. */
export function servedFiles(): ServedFile[] {
  const variable = new Set(VARIABLE_FILES.map((v) => v.family));
  const statics = FACES.filter((f) => f.family !== "Gowun Dodum" && !variable.has(f.family)).map((f) => ({
    name: fileName(f), family: f.family, source: f.source, rules: [{ weight: f.weight, ...(f.scope ? { scope: f.scope } : {}) }],
  }));
  return [...statics, ...VARIABLE_FILES];
}
/** 면이 쓰는 파일 — 그 굵기 · 범위(scope)의 규칙을 가진 파일. */
export const fileOfFace = (f: Face) =>
  servedFiles().find((s) => s.family === f.family && s.rules.some((r) => r.weight === f.weight && r.scope === f.scope));

/** 코드블록 보조 서체. `code_grid.py` 가 JetBrains Mono 와 Gowun Dodum 원본에서 따로 굽는다 —
 *  담는 글자는 `<pre>` 안의 라틴 밖 글자이고, 어느 원본에도 없으면 못 담는다. */
export const CODE_GRID = "Code Grid";

export const faceId = (f: { family: string; weight: number }) => `${f.family}@${f.weight}`;

/** 면 id → 구글이 보내던 글자 범위. 표에 없는 면(Gowun Dodum)은 범위 제한이 없다. */
const RANGES = new Map<string, [number, number][]>(
  Object.entries((googleRanges as { ranges: Record<string, string> }).ranges).map(([id, spec]) => [
    id,
    spec.split(",").map((part) => {
      const [a, b = a] = part.replace("U+", "").split("-");
      return [parseInt(a, 16), parseInt(b, 16)] as [number, number];
    }),
  ]),
);
export const inGoogleRange = (id: string, cp: number) => {
  const r = RANGES.get(id);
  return !r || r.some(([a, b]) => cp >= a && cp <= b);
};
export const hasGoogleRange = (id: string) => RANGES.has(id);

/** 받아 온 원본과 구운 중간물이 사는 곳(레포 뿌리 기준, `.gitignore` 대상). `build-fonts.ts` 가 채운다. */
export const WORK_DIR = ".fonts-build";

/** `bake.py` 의 `SUBFAMILY` 와 같은 이름 — 구운 Gowun Dodum 전체 파일이 `GowunDodum-<이름>.ttf` 로 남는다. */
const BAKED_GOWUN: Record<number, string> = { 500: "GowunDodum-Medium.ttf", 700: "GowunDodum-Bold.ttf" };

/**
 * 자르지 않은 원본 면 — 그림을 만드는 도구(표지 화면 · `render-viz.ts`)가 쓴다(KAN-060 S4).
 *
 * 왜 사이트 파일이 아닌가. 사이트 파일은 **지면에 나온 글자만** 담는다. 표지 제목(`coverTitle`)과
 * 그림의 라벨은 지면에 안 나올 수 있어서, 사이트 파일로 그리면 그 글자만 다음 이름(시스템 글꼴)으로
 * 떨어진다. 그림은 한 번 만들면 그대로 남으므로 나중에 알아도 고칠 수 없다.
 *
 * **어느 글자를 어느 면이 그리는지는 사이트와 같게 둔다** — 구글이 보내던 범위와 `exclude`(Gowun 의
 * 공백)를 `unicode-range` 로 건다. 안 걸면 원본에는 있고 사이트 면에는 없는 글자(예: Space Mono 의 ← →)를
 * 그림에서만 다른 얼굴이 그린다.
 *
 * Gowun Dodum 500 · 700 의 「원본」은 `bake.py` 가 Regular 에서 구운 전체 파일이다(업스트림에 그 굵기가 없다).
 * Code Grid 는 코드블록 전용이라 그림 도구가 안 쓴다. 시각화 지면에만 있는 면(`scope: "viz"`)은
 * `viz` 를 켤 때만 든다 — 시각화 그림은 시각화 지면과 같은 면을 써야 한다.
 */
export interface OriginalFace { family: string; weight: number; file: string; range: string | null }
export function originalFaces(opts: { viz?: boolean } = {}): OriginalFace[] {
  return FACES.filter((f) => !f.scope || opts.viz).map((f) => ({
    family: f.family,
    weight: f.weight,
    file: f.source === "gowun" && BAKED_GOWUN[f.weight] ? BAKED_GOWUN[f.weight] : SOURCES[f.source].file,
    range: rangeOf(f),
  }));
}

/** 면이 그리는 글자 범위 — 구글 범위(있으면, 없으면 전체)에서 `exclude` 를 뺀다. 제한이 없으면 null. */
function rangeOf(f: Face): string | null {
  const base = RANGES.get(faceId(f));
  const cut = [...(f.exclude ?? "")].map((c) => c.codePointAt(0)!);
  if (!base && !cut.length) return null;
  let parts: [number, number][] = base ?? [[0, 0x10ffff]];
  for (const cp of cut) {
    parts = parts.flatMap(([a, b]): [number, number][] =>
      cp < a || cp > b ? [[a, b]] : ([[a, cp - 1], [cp + 1, b]] as [number, number][]).filter(([x, y]) => x <= y),
    );
  }
  const hex = (n: number) => n.toString(16).toUpperCase().padStart(4, "0");
  return parts.map(([a, b]) => (a === b ? `U+${hex(a)}` : `U+${hex(a)}-${hex(b)}`)).join(", ");
}

/**
 * 아직 없는 원본 파일 — 있으면 그림을 만들지 않는다. 받아 오는 것과 Gowun 500 · 700 을 굽는 것은
 * `bun run build && bun run fonts:build` 가 한다. **구글이나 사이트 파일로 조용히 넘어가지 않는다** —
 * 그러면 이 도구가 고치려는 「그림에서만 글자가 떨어진다」가 그대로 남는다.
 */
export function missingOriginals(root: string, opts: { viz?: boolean } = {}): string[] {
  return [...new Set(originalFaces(opts).map((f) => f.file))].filter((f) => !existsSync(join(root, WORK_DIR, f)));
}
export const ORIGINALS_HOW_TO = "`bun run build && bun run fonts:build` 를 먼저 돌린다(원본을 받고 Gowun Dodum 500 · 700 을 굽는다)";

/** 원본 면의 `@font-face` 규칙. `url` 은 원본 파일 이름 → 그 도구에서 닿는 주소. */
export function originalFaceCss(url: (file: string) => string, opts: { viz?: boolean; display?: string } = {}): string {
  return originalFaces(opts)
    .map((f) =>
      `@font-face{font-family:"${f.family}";font-style:normal;font-weight:${f.weight};` +
      `font-display:${opts.display ?? "block"};src:url("${url(f.file)}") format("truetype")` +
      `${f.range ? `;unicode-range:${f.range}` : ""}}`,
    )
    .join("\n");
}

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

/**
 * 예비 서체 — 진짜 서체가 오기 전에 그리는 시스템 글꼴의 크기를 진짜 서체에 맞춘다 (KAN-060 S6).
 *
 * 서체는 `font-display: swap` 이라 파일이 오기 전에는 시스템 글꼴로 먼저 그린다. 한글 한 글자의 폭이
 * 시스템 글꼴과 달라서(Jua 0.81em 대 WenQuanYi 1em) 먼저 그린 제목에 한 줄이 더 생기고, 진짜 서체가 오면
 * 줄어들면서 아래 내용이 밀린다. 계산식은 `fallback.py` 머리에 있고 값은 `fonts:build` 가 `fonts.css` 에 쓴다.
 *
 * `from` 은 지표를 잴 면이다 — 그 서체에서 지면에 그리는 글자가 가장 많은 굵기. Gowun Dodum 세 굵기는
 * 폭이 같다(구운 굵기는 아웃라인만 넓히고 폭을 그대로 둔다). Gaegu 400 은 그리는 글자가 없다.
 *
 * **진짜 서체가 스택의 첫 이름인 토큰에만** 예비 이름을 둔다(`tokens.css` — `type:verify` 가 본다).
 * 코드 스택(`--font-code` 등)의 Gowun Dodum 뒤에 두면 글꼴이 오기 전의 라틴이 고정폭 대신 비례폭 예비
 * 서체로 가서 칸이 흐트러진다.
 */
export const FALLBACK_FACES = [
  { family: "Jua", from: "Jua@400" },
  { family: "Gowun Dodum", from: "Gowun Dodum@400" },
  { family: "Gaegu", from: "Gaegu@700" },
] as const;

/**
 * 예비로 부를 시스템 서체 — **이 머신(리눅스)에 있어 폭을 잴 수 있는 것만** 둔다. `parts` 는 그 서체가 맡는
 * 면이다(공백 · 라틴 · 한글). 맡는 면이 서로 겹치지 않아서 스택 안의 순서는 결과를 바꾸지 않는다.
 *
 * - 공백 · 라틴은 Arial 계열 하나로 맡는다. Liberation Sans(이 머신 · 많은 리눅스)와 Arimo(크롬 OS)는 Arial 과
 *   글자 폭이 같게 만든 서체라, 이 머신에서 Liberation Sans 로 잰 값이 Arial 이 있는 맥 · 윈도 · 아이폰에도 맞는다.
 *   크롬이 지금 라틴을 그리는 글꼴도 Liberation Sans 다(S6 실험, `CSS.getPlatformFontsForNode`).
 * - 한글은 시스템 글꼴마다 폭이 달라(WenQuanYi 1em · Noto 0.92em) 따로 둔다. WenQuanYi Zen Hei 는 크롬이 이 머신에서
 *   한글을 그리는 글꼴이고, Noto Sans CJK KR 은 안드로이드와 많은 리눅스의 한글 시스템 글꼴이다. 아이폰 · 맥의
 *   Apple SD Gothic Neo 와 윈도의 맑은 고딕은 파일이 없어 확인 안 함이라 넣지 않았다 — 그 기기에서는 `local()` 이
 *   안 맞아 한글 예비 이름을 건너뛰고 지금처럼 그린다.
 *
 * `fullName` 은 이 머신에서 폭을 잴 파일을 찾는 이름이고, `local` 은 브라우저가 맞춰 보는 전체 이름과
 * PostScript 이름이다.
 */
export const FALLBACK_SYSTEMS = [
  { id: "Arial", fullName: "Liberation Sans", parts: ["space", "upper", "lower", "digit", "punct"], local: ["Arial", "ArialMT", "Liberation Sans", "LiberationSans", "Arimo"] },
  { id: "WQY", fullName: "WenQuanYi Zen Hei", parts: ["hangul"], local: ["WenQuanYi Zen Hei", "WenQuanYiZenHei"] },
  { id: "Noto", fullName: "Noto Sans CJK KR", parts: ["hangul"], local: ["Noto Sans CJK KR", "NotoSansCJKkr-Regular"] },
] as const;

export const fallbackFamily = (family: string, system: string) => `${family} Fallback ${system}`;
/** 진짜 서체 하나에 붙는 예비 이름들 — 스택에 이 순서로 진짜 서체 바로 뒤에 온다. */
export const fallbacksOf = (family: string): string[] =>
  FALLBACK_FACES.some((f) => f.family === family) ? FALLBACK_SYSTEMS.map((s) => fallbackFamily(family, s.id)) : [];
