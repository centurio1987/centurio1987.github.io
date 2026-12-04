/**
 * 축 ⑤ 낱말 — 줄 끝에서 한글 낱말이 **가운데가 갈리는가**.
 *
 * 브라우저 기본값은 한글을 아무 글자에서나 끊는다. 「빵관 토니」가 「빵관 토 / 니」로 갈려도
 * 넘치지 않으니 축 ①은 통과하고, 글자도 다 보이니 아무도 안 지적한다. 2026-12 에 37개 지면에서
 * 데스크톱 3,360곳, 모바일 6,610곳이 그렇게 갈려 있었다(KAN-087). `body` 의
 * `word-break: keep-all` 한 줄이 막는데, 그 한 줄이 빠지거나 부품이 되돌려도 화면이 조금
 * 어수선해질 뿐이라 검사가 없으면 조용히 돌아온다.
 *
 * 판정: 한글이 두 글자 이상 이어진 조각의 사각형이 두 줄에 걸치면 갈린 것이다. 빼는 것은 넷이다.
 * - `<pre>` 와 SVG — 줄바꿈 규칙이 다르다.
 * - `word-break: break-all` 을 일부러 준 칸 — 해시·암호문을 한 글자씩 채우는 시뮬레이션이다.
 * - `white-space: nowrap` 인 칸 — 줄이 바뀔 수 없다. 말줄임표로 잘린 글자가 기울어진 테이프 위에
 *   있으면 잘린 쪽과 남은 쪽의 높이가 달라 두 줄처럼 재인다(글 목록의 시리즈 테이프).
 * - 낱말이 칸보다 길어서 어떻게 해도 한 줄에 안 들어가는 경우 — 끊는 것이 넘치는 것보다 낫다.
 *
 * 이 함수는 `page.evaluate` 로 브라우저 안에서 돈다 — 바깥 식별자를 쓰지 않는다.
 */
export type WordbreakResult = { broken: { word: string; at: string; line: string }[] };

export function measureWordbreak(root: string | null): WordbreakResult {
  const out: WordbreakResult = { broken: [] };
  const base = root ? document.querySelector(root)! : document.body;
  const walk = document.createTreeWalker(base, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const describe = (el: Element) => {
    const one = (e: Element) => {
      const cls = (e.getAttribute("class") ?? "").trim().split(/\s+/)[0];
      return e.tagName.toLowerCase() + (cls ? "." + cls : "");
    };
    return el.parentElement ? `${one(el)} ← ${one(el.parentElement)}` : one(el);
  };
  /** 글이 줄을 바꾸는 칸의 안쪽 폭. 인라인 조상은 자기 폭이 없으므로 건너뛴다. */
  const columnWidth = (el: Element) => {
    let p: Element | null = el;
    while (p && getComputedStyle(p).display === "inline") p = p.parentElement;
    if (!p) return Infinity;
    const cs = getComputedStyle(p);
    return p.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  };
  for (let t = walk.nextNode() as Text | null; t; t = walk.nextNode() as Text | null) {
    const el = t.parentElement;
    if (!el || el.closest("script,style,svg,pre,noscript")) continue;
    const s = t.textContent ?? "";
    for (const m of s.matchAll(/[가-힣]{2,}/g)) {
      range.setStart(t, m.index);
      range.setEnd(t, m.index + m[0].length);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0);
      if (new Set(rects.map((r) => Math.round(r.top))).size < 2) continue;
      const cs = getComputedStyle(el);
      if (cs.wordBreak === "break-all" || cs.whiteSpace === "nowrap") continue;
      // 1px 은 소수점 아래 반올림 몫이다.
      if (rects.reduce((w, r) => w + r.width, 0) > columnWidth(el) + 1) continue;
      const around = s.slice(Math.max(0, m.index - 10), m.index + m[0].length + 10).replace(/\s+/g, " ").trim();
      out.broken.push({ word: m[0], at: describe(el), line: around });
    }
  }
  return out;
}
