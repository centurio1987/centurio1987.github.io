/**
 * tocFloat.ts — 플로팅 목차 레일(PostToc)의 "토글" 동작 (KAN-050).
 *
 * 펼침의 주 경로는 CSS 다 — :hover 와 :focus-within 이 마우스·키보드를 모두 덮으므로
 * 이 파일이 없어도 데스크톱에서는 완전히 동작한다. 여기서 보태는 건 **hover 가 없는
 * 입력**(터치·펜) 하나뿐이다:
 *   - 접힌 상태의 첫 탭은 점프하지 않고 펼치기만 한다(눈금만 보고 어디로 갈지 고를 수
 *     없으니 첫 탭에 이동하면 반드시 오폭이 난다). 두 번째 탭부터 평소처럼 앵커 이동.
 *   - 바깥 탭 · Esc 로 닫는다.
 *
 * 여기에 하나 더 있다: 펼침이 **끝난 뒤** 지금 읽는 절을 레일 안으로 끌어온다. 접힘은
 * 눈금만이라 대개 넘치지 않지만 펼치면 항목 높이가 두 배가 돼 넘치기 때문이다.
 * 폭 트랜지션이 끝난 뒤에 재야 한다 — 시작 시점엔 아직 안 넘쳐서 계산이 no-op 이 된다.
 *
 * 좁은 화면(880px 미만)에서는 같은 목록이 `popover` 판으로 열린다(PostToc 머리 주석). 여닫기는
 * 브라우저가 하고 여기서는 셋만 보탠다 (KAN-087):
 *   - 아래로 읽는 동안 「목차」 탭을 비켜 주고, 위로 올리면 다시 보인다.
 *   - 항목을 누르면 판을 닫는다(이동은 앵커가 한다).
 *   - 판을 열면 지금 읽는 절이 보이는 자리까지 목록을 내린다.
 *
 * 계약은 tocSpy.ts 와 같다 — 멱등, astro:page-load 재바인딩, 예외 시 조용히 물러남.
 */

import { revealActive } from "./tocSpy";

const OPEN_CLASS = "is-open";
const AWAY_CLASS = "is-away";
/** 이만큼 한 방향으로 움직여야 탭이 숨거나 나온다. 손가락을 대고만 있어도 1~2px 은 흔들린다. */
const AWAY_STEP = 12;
/** PostToc.astro 의 880px 과 같은 값 — 한쪽만 바꾸면 눈금 레일에 판의 규칙이 걸린다. */
const NARROW = "(max-width: 879.98px)";

let rail: HTMLElement | null = null;
let panel: HTMLElement | null = null;
let tab: HTMLElement | null = null;
/** 탭이 마지막으로 숨거나 나온 자리. 여기서부터 움직인 거리를 잰다. */
let anchorY = 0;
let bound = false;
let listenerBound = false;

/** hover 가 없는 입력에서만 "첫 탭 = 펼치기" 규칙을 쓴다. */
function isCoarse(): boolean {
  return window.matchMedia("(hover: none)").matches;
}

function close(): void {
  rail?.classList.remove(OPEN_CLASS);
}

/** reduced-motion 이면 폭 전환이 없어 transitionend 가 영영 안 온다 — 그 경우엔
 *  다음 프레임에 이미 최종 레이아웃이라 여기서 끝난다. 전환이 있는 경우엔 아직
 *  넘치지 않아 조용히 no-op 이 되고, transitionend 가 마저 처리한다. */
function scheduleReveal(): void {
  requestAnimationFrame(revealActive);
}

/** 좁은 화면에서는 판이다 — 첫 탭을 삼키는 규칙은 눈금만 보이는 레일에만 쓴다. */
function isSheet(): boolean {
  return window.matchMedia(NARROW).matches;
}

/** `:popover-open` 은 `popover` 를 모르는 브라우저에서 선택자 오류를 낸다. */
function isSheetOpen(): boolean {
  return !!rail && typeof rail.hidePopover === "function" && rail.matches(":popover-open");
}

/** 항목을 눌렀으면 판을 걷는다. 이동은 앵커가 하므로 막지 않는다. */
function onRailClick(e: Event): void {
  if (!(e.target instanceof Element) || !e.target.closest("a[data-slug]")) return;
  if (isSheetOpen()) rail!.hidePopover();
}

/** 판이 열리면 지금 읽는 절로 목록을 내린다. 레일의 `scheduleReveal` 과 같은 이유다. */
function onSheetToggle(e: Event): void {
  if ((e as ToggleEvent).newState === "open") scheduleReveal();
}

/** 아래로 가면 숨고 위로 가면 나온다. 맨 위에서는 늘 보인다(고무줄 스크롤의 음수 포함). */
function onScroll(): void {
  if (!tab) return;
  const y = window.scrollY;
  if (y <= 0) {
    tab.classList.remove(AWAY_CLASS);
    anchorY = 0;
    return;
  }
  const d = y - anchorY;
  if (Math.abs(d) < AWAY_STEP) return;
  tab.classList.toggle(AWAY_CLASS, d > 0);
  anchorY = y;
}

function onRailPointerDown(e: Event): void {
  if (!rail || !isCoarse() || isSheet()) return;
  if (rail.classList.contains(OPEN_CLASS)) return;
  // 접힌 채로 눌렀다 — 펼치기만 하고 앵커 이동은 삼킨다.
  e.preventDefault();
  rail.classList.add(OPEN_CLASS);
  scheduleReveal();
}

function onDocPointerDown(e: Event): void {
  if (!rail) return;
  const target = e.target;
  if (target instanceof Node && rail.contains(target)) return;
  close();
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.key === "Escape") close();
}

/** 펼침이 끝나면(= 패널 폭 전환 종료) 현재 절을 보이는 자리로 끌어온다. 접힐 때도
 *  불리지만 그땐 넘치지 않아 keepInView 가 조용히 물러난다. */
function onPanelTransitionEnd(e: TransitionEvent): void {
  if (e.propertyName !== "width" || e.target !== panel) return;
  revealActive();
}

function teardown(): void {
  if (bound) {
    rail?.removeEventListener("pointerdown", onRailPointerDown);
    rail?.removeEventListener("pointerenter", scheduleReveal);
    rail?.removeEventListener("focusin", scheduleReveal);
    rail?.removeEventListener("click", onRailClick);
    rail?.removeEventListener("toggle", onSheetToggle);
    window.removeEventListener("scroll", onScroll);
    panel?.removeEventListener("transitionend", onPanelTransitionEnd);
    document.removeEventListener("pointerdown", onDocPointerDown);
    document.removeEventListener("keydown", onKeyDown);
    bound = false;
  }
  rail = null;
  panel = null;
  tab = null;
}

export function initTocFloat(): void {
  try {
    teardown();

    // tocSpy 와 같은 이유로 재바인딩을 가장 먼저 건다 — 이 글에 목차가 없어도
    // 다음 글에는 있을 수 있다.
    if (!listenerBound) {
      document.addEventListener("astro:page-load", initTocFloat);
      listenerBound = true;
    }

    rail = document.querySelector<HTMLElement>(".post-toc");
    if (!rail) return;
    panel = rail.querySelector<HTMLElement>("[data-toc-scroll]");
    tab = document.querySelector<HTMLElement>(".toc-tab");
    anchorY = window.scrollY;

    rail.addEventListener("pointerdown", onRailPointerDown);
    rail.addEventListener("pointerenter", scheduleReveal, { passive: true });
    rail.addEventListener("focusin", scheduleReveal, { passive: true });
    rail.addEventListener("click", onRailClick);
    rail.addEventListener("toggle", onSheetToggle);
    window.addEventListener("scroll", onScroll, { passive: true });
    panel?.addEventListener("transitionend", onPanelTransitionEnd);
    document.addEventListener("pointerdown", onDocPointerDown, { passive: true });
    document.addEventListener("keydown", onKeyDown);
    bound = true;
  } catch {
    teardown(); // CSS hover 경로는 그대로 산다.
  }
}
