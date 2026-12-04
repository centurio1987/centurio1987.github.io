/**
 * 글머리 저자 배너의 폭별 사본 — 굽는 쪽(`scripts/make-author-avatars.ts`)과 부르는 쪽
 * (`AiBanner.astro` 의 `srcset`, `PostLayout.astro` 의 preload)이 같은 표를 읽는다.
 *
 * 셋이 어긋나면 없는 파일을 미리 부르거나, 미리 부른 그림과 실제로 쓰는 그림이 달라 두 번 받는다.
 * 화면에는 아무 표시도 안 나고 느려지기만 한다.
 */

/** 1248 = 본문 폭 624px 의 2배. 800 = 1배 화면과 휴대폰(350px × 2배 = 700px). */
export const BANNER_WIDTHS = [800, 1248] as const;

/** 가장 큰 것이 원래 이름을 그대로 쓴다. */
export const bannerVariant = (src: string, w: (typeof BANNER_WIDTHS)[number]): string =>
  w === 1248 ? src : src.replace(/\.webp$/, `-${w}.webp`);

export const bannerSrcset = (src: string): string =>
  BANNER_WIDTHS.map((w) => `${bannerVariant(src, w)} ${w}w`).join(", ");

/** 본문 폭 — `--content-max`(720px)에서 양쪽 `--page-pad`(5vw, 20~48px)를 뺀 값. */
export const BANNER_SIZES = "(min-width: 720px) 624px, calc(100vw - 40px)";
