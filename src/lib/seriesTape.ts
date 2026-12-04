/**
 * 시리즈 테이프(`components/series/SeriesTape.astro`)의 폭과 말.
 *
 * 폭 계산이 부품 밖에 있는 이유 — 글 목록은 테이프가 덮는 띠에서 제목을 비켜 줘야 해서
 * 부품과 **같은 폭**을 알아야 한다(`PostList` 의 `--tape-w`). 두 벌로 적으면 한쪽만 고쳐져
 * 제목이 테이프 밑으로 들어간다.
 */

// 테이프는 한 줄짜리라 폭이 시리즈 이름 길이를 그대로 따라간다. 그래서 ① 이름이 길면 글자를
// 단계적으로 줄이고 ② 그래도 넘치면 상한에서 말줄임한다. 이렇게 구한 폭을 CSS 상한(--tape-w)으로
// **강제**해, 제목이 비켜준 자리를 테이프가 절대 넘지 못하게 만든다 — 아래 추정이 빗나가도
// 침범이 일어나지 않는다.
const WIDE_CHAR = /[ᄀ-ᇿ㄰-㆏가-힯　-〿一-鿿！-｠]/;
const NAME_CAP_PX = 150; // 이름이 차지할 수 있는 최대 폭
const INK_BLOCK_PX = 72; // 회차 잉크 블록(숫자 + /총편 + 좌우 패딩)

/** 한글·CJK 는 1em, 그 외는 0.6em 로 보고 letter-spacing(.1em)까지 더한 근사 폭 */
function nameEm(s: string): number {
  let em = 0;
  for (const ch of s) em += (WIDE_CHAR.test(ch) ? 1 : 0.6) + 0.1;
  return em;
}

export interface TapeMetrics {
  fontPx: number;
  nameW: number;
  tapeW: number;
}

export function tapeMetrics(name: string): TapeMetrics {
  const em = nameEm(name);
  // 길수록 작게 — 상한에서 잘려나가는 글자를 줄인다
  const fontPx = em <= 9 ? 12 : em <= 12 ? 11 : em <= 15 ? 10 : 9;
  const nameW = Math.min(Math.ceil(em * fontPx * 1.12), NAME_CAP_PX);
  //            이름 + "SER." + gap 9 + 좌우 padding 32 + 잉크 블록
  const tapeW = nameW + Math.ceil(4 * 0.7 * fontPx) + 9 + 32 + INK_BLOCK_PX;
  return { fontPx, nameW, tapeW };
}

/** 두 자리로 채운 편수. 총 편수를 모르면 `??` — 회차 표시가 통째로 빠지지 않게 한다. */
export const pad2 = (n: number | null): string => (n == null ? "??" : String(n).padStart(2, "0"));

/** 화면 낭독기가 읽을 말. `03/07` 은 소리로 읽으면 날짜나 분수가 된다. 편 번호가 없으면 시리즈 소개다. */
export function tapeLabel(name: string, n: number | undefined, total: number | null): string {
  if (n == null) return `시리즈 ${name}, 모두 ${total}편`;
  return `시리즈 ${name}, ${total == null ? `${n}편 (총 편수 미정)` : `${total}편 중 ${n}편`}`;
}
