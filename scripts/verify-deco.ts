#!/usr/bin/env bun
/**
 * verify-deco — 데코가 **글자를 덮거나 조작을 먹는지** 실제 렌더에서 잡는다.
 *
 * 왜 필요한가: 데코는 전부 `pointer-events:none` + `aria-hidden` 이라 빌드도 타입도
 * 접근성 검사도 통과한다. 깨지는 방식이 둘 다 **기하**다 —
 *   ① 부품 상자가 글자 위에 얹힌다(DECO_KIT §5 규칙 3)
 *   ② 부품이 링크·입력·드래그 표면의 포인터를 가로챈다(§5 규칙 9)
 * 둘 다 "발행 전 눈으로 봐라"로 두 번 놓쳤다. KAN-058 에서 ②는 지도 팬이 테이프 띠에서
 * 죽는 것으로(1차), ①은 후보 패널 클립이 `기간 범위` 라벨을 덮는 것으로(2차) 터졌고,
 * 스크린샷을 보면서도 ①을 못 봤다. 그래서 판정을 기계로 옮긴다 — `verify-viz` 와 같은 이유.
 *
 * 무엇을 보나:
 *   ① **겹침 전수 대조** — 보이는 데코 상자 × **실제 글자 런** 상자.
 *      요소 상자로 재면 안 된다: 폭 100% 인 `<p>` 는 글씨가 왼쪽에서 끝나도 오른쪽 끝까지
 *      상자를 차지해서, 그 위 빈 자리에 붙은 테이프가 거짓 양성으로 잡힌다(실제로 잡혔다).
 *      `Range.getClientRects()` 는 줄바꿈된 글자 런마다 상자를 주므로 잉크가 있는 자리만 본다.
 *   ② **도달 가능성** — 지정한 컨트롤이 자기 좌표에서 `elementFromPoint` 로 자기 자신을
 *      돌려주는지. 이건 pointer-events 와 z 순서를 그대로 따르므로 실제 이벤트 라우팅과 같다.
 *   ③ **가로 오버플로** — 여백 밖으로 나간 부품이 스크롤바를 만드는지.
 *
 * 폭마다·상태마다 본다. 데코가 사는 여백은 **폭에 따라 사라지는 값**이라 한 폭만 봐선
 * 모른다(글 지도 후보 패널의 빈 구간은 1280px 546 → 390px 32px 로 줄어든다).
 *
 * 사용:
 *   bun run deco:verify                              # 전 지면 (dist/ 를 스스로 띄운다)
 *   bun run deco:verify /graph                       # 한 지면만
 *   bun run deco:verify --base http://localhost:4323 # 이미 띄운 dev 서버로
 *
 * `verify-viz` 와 같은 이유로 **떠 있는 서버에 알아서 붙지 않는다** — 4321 은 같은 레포의
 * 다른 워크트리가 잡고 있기 쉽고, 그러면 남의 코드를 검사해 이 브랜치의 판정으로 보고한다.
 */
import { existsSync, readdirSync } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import type { Browser, Page } from "playwright";

const ROOT = process.cwd();

/** 검사할 지면과, 그 지면에서 반드시 눌려야 하는 컨트롤. */
interface Target {
  route: string;
  /** 데코가 사는 영역. 이 안의 글자와만 대조한다(본문 전체를 훑으면 느리고 뜻도 없다). 쉼표로 여럿. */
  scope: string;
  /** `elementFromPoint` 로 자기 자신이 나와야 하는 것들(선택자마다 첫 요소) */
  controls: string[];
  /**
   * 데코가 **상자에 닿으면 안 되는** 조작 요소들(선택자에 맞는 전부).
   *
   * 글자 대조만으로는 칩의 글 수를 못 본다 — `::after` 로 그려서 글자 노드가 없다. 클립이 「전략」
   * 칩의 숫자를 덮은 채로 이 게이트가 통과했던 이유다(KAN-087).
   */
  clear?: string[];
  /** 지면 고유의 추가 상태 — 클릭해서 열고 다시 검사한다 */
  toggles?: { click: string; label: string }[];
}

const TARGETS: Target[] = [
  {
    route: "/graph",
    scope: ".graph-page",
    controls: [
      ".cmd-input",
      ".graph-help-btn",
      ".gauge-track",
      ".gauge-handle",
      ".gauge-clear",
      ".cand-chip",
      '.graph-zoom button[aria-label="확대"]',
    ],
    toggles: [{ click: ".graph-help-btn", label: "도움말 열림" }],
  },
  {
    route: "/posts",
    scope: ".wrap",
    controls: [".pf .chip", ".post-item a", ".label-link", ".feed-link"],
    clear: [".pf .chip", ".label-link", ".feed-link"],
  },
  {
    route: "/",
    scope: ".hero, .recent, .home-shelf",
    controls: [".btn-filled", ".post-row", ".view-all", ".shelf-card"],
    clear: [".btn-filled", ".view-all"],
  },
];

const WIDTHS = [1280, 769, 768, 480, 390];

function parseArgs(argv: string[]) {
  const a = { routes: [] as string[], base: process.env.BASE ?? "" };
  for (let i = 2; i < argv.length; i++) {
    const v = argv[i];
    if (v === "--base") a.base = argv[++i] ?? "";
    else if (!v.startsWith("--")) a.routes.push(v.startsWith("/") ? v : `/${v}`);
  }
  return a;
}

async function freePort(): Promise<number> {
  const net = await import("node:net");
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => (port ? resolve(port) : reject(new Error("빈 포트를 못 잡았다"))));
    });
  });
}

async function waitForServer(base: string, timeoutMs = 60_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(base, { signal: AbortSignal.timeout(2000) });
      if (r.ok || r.status === 404) return true;
    } catch {
      /* 아직 안 떴다 */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

/**
 * 브라우저 안에서 도는 검사기. `page.evaluate` 로 넘기므로 클로저를 쓰지 않는다.
 *
 * 겹침 허용 오차를 2px 둔다 — 글리프 힌팅과 소수점 반올림 여유이고, 이보다 작게 겹치는
 * 것은 눈에 "덮었다"로 안 보인다(verify-viz 의 TOLERANCE 와 같은 취지).
 */
function inspect(scopeSel: string, controls: string[], clear: string[]) {
  const TOL = 2;
  // **전부 본다.** 예전에는 첫 영역만 잡아서, 홈은 `.hero, .recent` 라고 적어 놓고 최근 글의
  // 테이프와 도장을 한 번도 안 봤다(KAN-087).
  const found = [...document.querySelectorAll(scopeSel)];
  const roots = found.length ? found : [document.body];

  const decos = roots
    .flatMap((r) => [...r.querySelectorAll(".deco-layer > *")])
    .map((e) => ({
      name: (e.getAttribute("class") || e.tagName).toString().trim(),
      b: e.getBoundingClientRect(),
    }))
    .filter((d) => d.b.width > 0 && d.b.height > 0);

  // 실제 글자 런. 요소 상자가 아니라 Range 로 재는 이유는 파일 머리 주석 참고.
  const runs: { t: string; b: DOMRect }[] = [];
  const texts: Node[] = [];
  for (const r of roots) {
    const walk = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) texts.push(n);
  }
  for (const n of texts) {
    if (!n.nodeValue || !n.nodeValue.trim()) continue;
    const p = n.parentElement;
    // svg 안은 지도·도식이라 제외(그쪽 겹침은 verify-viz 가 본다).
    if (!p || p.closest("svg") || p.closest(".deco-layer")) continue;
    const cs = getComputedStyle(p);
    if (cs.visibility === "hidden" || cs.display === "none") continue;
    const rg = document.createRange();
    rg.selectNodeContents(n);
    for (const r of Array.from(rg.getClientRects()))
      if (r.width > 0 && r.height > 0) runs.push({ t: n.nodeValue.trim().slice(0, 18), b: r });
  }

  const over = (a: DOMRect, b: DOMRect) =>
    a.left < b.right - TOL && a.right > b.left + TOL &&
    a.top < b.bottom - TOL && a.bottom > b.top + TOL;

  const overlaps: string[] = [];
  for (const d of decos)
    for (const t of runs) if (over(d.b, t.b)) overlaps.push(`${d.name} × "${t.t}"`);

  // 조작 요소의 상자 — 글자 노드가 없는 부분(`::after` 의 글 수)까지 본다.
  for (const sel of clear)
    for (const el of document.querySelectorAll(sel)) {
      const b = el.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) continue;
      for (const d of decos)
        if (over(d.b, b)) overlaps.push(`${d.name} × ${sel} 「${(el.textContent ?? "").trim().slice(0, 12)}」 상자`);
    }

  const blocked: string[] = [];
  /** 이 상태에서 하나라도 맞은 선택자. 한 번도 안 맞은 것은 이름이 바뀐 것이라 main 이 실패로 낸다. */
  const matched = [...controls, ...clear].filter((s) => document.querySelector(s));
  for (const sel of controls) {
    const el = document.querySelector(sel);
    if (!el) continue; // 지면 상태에 따라 없을 수 있다(빈 목록 등) — 모든 상태에서 없으면 실패다
    let b = el.getBoundingClientRect();
    if (b.width === 0 || b.height === 0) continue;
    // `elementFromPoint` 는 **뷰포트** 좌표라 화면 밖이면 null 을 준다. 스크롤해서
    // 안 보이는 것을 "가로채였다"로 읽으면 거짓 양성이 난다(도움말을 열면 지도가
    // 밀려 줌 버튼이 접히는 게 그 경우였다). 그래서 재기 전에 끌어올린다.
    const inView = b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth;
    if (!inView) {
      // `behavior:"instant"` 가 **필수**다 — global.css 가 `scroll-behavior: smooth` 를
      // 켜 두어서 기본값으로 부르면 스크롤이 애니메이션되고, 바로 다음 줄의 rect 가
      // 아직 옛 자리라 그대로 화면 밖 → null → 거짓 "가로챔"이 된다.
      el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      b = el.getBoundingClientRect();
    }
    const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    if (!top || !(el.contains(top) || el === top))
      blocked.push(`${sel} ← ${top ? top.tagName + "." + (top.getAttribute("class") || "") : "null"}`);
  }

  return {
    decoCount: decos.length,
    runCount: runs.length,
    overlaps,
    blocked,
    matched,
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  };
}

/**
 * 자가검사 — 검사기가 잡아야 하는 것을 일부러 만들어 넣고 정말 잡는지 본다. 조용히 죽은 검사기는
 * "겹침 0"으로 통과한다.
 */
async function selfTest(browser: Browser): Promise<string[]> {
  const html = (deco: string) => `<!doctype html><body style="margin:0">
    <div class="a" style="position:relative;height:60px"><p style="margin:0">첫 영역 글자</p></div>
    <div class="b" style="position:relative;height:200px">
      <p style="margin:0;width:120px">둘째 영역 글자</p>
      <button class="chip" style="position:absolute;left:200px;top:100px;width:80px;height:32px;text-align:left">칩</button>
      <span class="deco-layer" style="position:absolute;${deco}"><i style="display:block;width:20px;height:20px"></i></span>
    </div></body>`;
  const CASES: { name: string; deco: string; overlaps: number; blocked: number; matched: number }[] = [
    { name: "깨끗한 화면", deco: "left:400px;top:150px", overlaps: 0, blocked: 0, matched: 1 },
    { name: "둘째 영역의 글자를 덮은 데코", deco: "left:10px;top:0", overlaps: 1, blocked: 0, matched: 1 },
    { name: "칩의 글자 없는 끝을 덮은 데코", deco: "left:262px;top:106px;pointer-events:none", overlaps: 1, blocked: 0, matched: 1 },
    { name: "칩의 누름을 가로챈 데코", deco: "left:230px;top:106px", overlaps: 1, blocked: 1, matched: 1 },
  ];
  const out: string[] = [];
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  for (const c of CASES) {
    await page.setContent(html(c.deco));
    const r = await page.evaluate(
      `(${inspect.toString()})(".a, .b", [".chip", ".gone"], [".chip"])`,
    ) as ReturnType<typeof inspect>;
    const got = [r.overlaps.length, r.blocked.length, new Set(r.matched).size];
    if (got.join() !== [c.overlaps, c.blocked, c.matched].join())
      out.push(`${c.name} — 겹침·가로챔·맞은 선택자가 ${c.overlaps}·${c.blocked}·${c.matched} 여야 하는데 ${got.join("·")}`);
  }
  await page.close();
  console.log(`${out.length ? "FAIL " : "  ok "}  자가검사 ${CASES.length}건`);
  return out;
}

async function main() {
  const args = parseArgs(process.argv);
  const targets = args.routes.length
    ? TARGETS.filter((t) => args.routes.includes(t.route))
    : TARGETS;
  if (!targets.length) {
    console.error(`verify-deco: 검사할 지면이 없다. 알려진 지면: ${TARGETS.map((t) => t.route).join(" ")}`);
    process.exit(2);
  }

  let base = args.base;
  let server: ChildProcess | null = null;
  if (!base) {
    if (!existsSync(path.join(ROOT, "dist"))) {
      console.error("verify-deco: dist/ 가 없다. `bun run build` 를 먼저 돌려라.");
      process.exit(2);
    }
    const port = await freePort();
    base = `http://localhost:${port}`;
    console.log(`verify-deco: dist/ 를 ${base} 로 띄운다 (astro preview)…`);
    server = spawn("bunx", ["astro", "preview", "--port", String(port)], {
      cwd: ROOT,
      stdio: "ignore",
    });
    if (!(await waitForServer(base))) {
      server.kill();
      console.error("verify-deco: preview 서버가 안 떴다.");
      process.exit(2);
    }
  }
  console.log(`verify-deco: ${base} 검사\n`);

  const { chromium } = await import("playwright");
  const browser = await chromium.launch();

  interface Fail { where: string; kind: string; detail: string }
  const fails: Fail[] = [];
  let checks = 0;

  for (const f of await selfTest(browser)) fails.push({ where: "자가검사", kind: "게이트 고장", detail: f });

  const matched = new Map<Target, Set<string>>(targets.map((t) => [t, new Set()]));
  const run = async (page: Page, t: Target, where: string) => {
    const r = await page.evaluate(
      ({ scope, controls, clear }) => (window as any).__inspect(scope, controls, clear),
      { scope: t.scope, controls: t.controls, clear: t.clear ?? [] },
    );
    checks++;
    for (const s of r.matched) matched.get(t)!.add(s);
    for (const o of r.overlaps) fails.push({ where, kind: "글자 덮음(규칙 3)", detail: o });
    for (const b of r.blocked) fails.push({ where, kind: "조작 가로챔(규칙 9)", detail: b });
    if (r.overflowX) fails.push({ where, kind: "가로 오버플로", detail: "scrollWidth > clientWidth" });
    const bad = r.overlaps.length + r.blocked.length + (r.overflowX ? 1 : 0);
    console.log(
      `${bad ? "FAIL " : "  ok "}  ${where}  (데코 ${r.decoCount} × 글자런 ${r.runCount})`,
    );
  };

  for (const t of targets) {
    for (const W of WIDTHS) {
      const page = await browser.newPage({ viewport: { width: W, height: 1200 } });
      await page.addInitScript(`window.__inspect = ${inspect.toString()}`);
      await page.goto(base + t.route, { waitUntil: "networkidle" });
      // 아일랜드(지도 시뮬레이션 등)가 자리를 잡을 시간
      await page.waitForTimeout(1200);
      await run(page, t, `${t.route} @${W}`);
      for (const tg of t.toggles ?? []) {
        if (await page.locator(tg.click).count()) {
          await page.click(tg.click);
          await page.waitForTimeout(400);
          await run(page, t, `${t.route} @${W} ${tg.label}`);
          await page.click(tg.click);
          await page.waitForTimeout(200);
        }
      }
      await page.close();
    }
  }

  /* 어느 폭·상태에서도 안 맞은 선택자는 이름이 바뀐 것이다. 조용히 건너뛰면 그 요소는 다시는 검사되지
   * 않는다 — `.pf-chip` 이 `FilterChip` 으로 옮겨 가며 사라진 뒤로 필터 칩이 그랬다(KAN-087). */
  for (const t of targets)
    for (const sel of new Set([...t.controls, ...(t.clear ?? [])]))
      if (!matched.get(t)!.has(sel))
        fails.push({ where: t.route, kind: "죽은 선택자", detail: `${sel} — 어느 폭에서도 아무것도 안 잡는다` });

  /* ── 테이프 한 장 규칙 — 글 상세 전수 ────────────────────────────────────
   * `PostLayout` 은 인용·코드에 테이프를 **글마다 한 장씩만** 남긴다. 그런데 그
   * 규칙을 CSS 의 `~`(일반 형제)로 적었더니 **같은 부모 안에서만** 세어서,
   * `<li>` 안에 든 코드블록이 자기 부모의 첫 장이 되어 버렸다 — 아홉 편에서 43장이
   * 그렇게 샜고 vpn-anatomy-4 는 한 글에 13장이었다. 읽는 쪽에서는 규칙이 안 보이고
   * 테이프가 글 중간에 불쑥 다시 나타난다.
   *
   * **눈으로는 못 잡는다.** 겹치지도 넘치지도 않으므로 위 검사가 전부 초록이고,
   * 글 하나만 열어 봐서는 "원래 저기 한 장 있나 보다" 로 읽힌다. 세어야 잡힌다.
   * 그래서 폭·겹침이 아니라 **개수**를 재는 검사가 여기 하나 더 있다. */
  const postsDir = path.join(ROOT, "dist", "posts");
  if (existsSync(postsDir)) {
    const slugs = readdirSync(postsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    let over = 0;
    for (const slug of slugs) {
      await page.goto(`${base}/posts/${slug}/`, { waitUntil: "domcontentloaded" });
      const r = await page.evaluate(() => {
        /**
         * **원소재를 센다 — 감싼 것을 세면 안 된다.**
         *
         * 처음엔 `.marked-quote` 개수와 그 안의 보이는 데코 개수를 견줬는데, 그러면
         * 어댑터가 아예 안 걸린 인용은 `.marked-quote` 가 0 개라 **"인용 0개 · 하트
         * 0개 = 통과"** 가 된다. 실제로 그렇게 새어 나갔다: `.md` 세 편을 `.mdx` 로
         * 옮긴 뒤 낡은 콘텐츠 캐시(`node_modules/.astro/data-store.json`) 때문에
         * 그 글들만 옛 렌더가 나왔는데 게이트는 초록이었다.
         *
         * 그래서 `blockquote`·`pre` 를 세고 **그것이 패턴 안에 들어 있는지**를 본다.
         * 데코가 안 붙는 경로가 새로 생겨도 여기서 걸린다.
         */
        const tally = (raw: string, wrapper: string) => {
          /* **React 아일랜드 안은 세지 않는다.** 시뮬레이션 컴포넌트가 자기 UI 로
             그리는 `<pre>`(tauri-2 의 권한 JSON · auth-authz-3 의 PKCE 값)는
             마크다운 코드블록이 아니라 그 컴포넌트의 화면이다. MDX 의 `components`
             매핑은 애초에 거기까지 안 닿으므로, 세면 절대 못 고치는 실패가 된다. */
          const els = [...document.querySelectorAll(`.prose ${raw}`)].filter(
            (el) => !el.closest("astro-island"),
          );
          const decked = els.filter((el) => {
            const box = el.closest(wrapper);
            if (!box) return false;
            /* `.dl-mark` 로 **마크 층만** 집는다. 패턴에는 옵션 층(레터링 테이프·
               포스트잇)이 더 붙을 수 있어서, 아무 `.deco-layer` 나 집으면 마크가
               빠진 블록도 옵션 하나로 통과한다. */
            const l = box.querySelector(":scope > span.deco-layer.dl-mark");
            return !!l && getComputedStyle(l as HTMLElement).display !== "none";
          }).length;
          return { total: els.length, decked };
        };
        return {
          quote: tally("blockquote", ".marked-quote"),
          code: tally("pre", ".marked-code"),
        };
      });
      checks++;
      const bare = [
        r.quote.decked < r.quote.total
          ? `인용 ${r.quote.total}개 중 하트 ${r.quote.decked}개`
          : "",
        r.code.decked < r.code.total
          ? `코드 ${r.code.total}개 중 두번체크 ${r.code.decked}개`
          : "",
      ].filter(Boolean);
      if (bare.length) {
        over++;
        fails.push({
          where: `/posts/${slug}`,
          kind: "데코 빠진 반복 요소",
          detail: bare.join(" · "),
        });
      }
    }
    await page.close();
    /* 예전엔 "한 장까지"를 세던 자리다. 규칙이 뒤집혀서(PostLayout 의 데코 절)
       지금은 **하나라도 빠지면** 실패다 — 붙은 것과 안 붙은 것이 갈리는 게 결함이다. */
    console.log(`${over ? "FAIL " : "  ok "}  글 상세 ${slugs.length}편 · 인용·코드 데코 전수`);
  }

  await browser.close();
  if (server) server.kill();

  console.log(`\n지면 ${targets.length}개 × 폭 ${WIDTHS.length}개 + 글 상세 전수, 검사 ${checks}회.`);
  if (fails.length) {
    console.error(`\n✗ ${fails.length}건 — 데코가 글자를 덮거나 조작을 먹는다.\n`);
    for (const f of fails) console.error(`  [${f.where}] ${f.kind}: ${f.detail}`);
    console.error(
      "\n고치는 법: 부품을 **내용이 비어 있는 쪽**으로 옮기거나(DECO_KIT §5 규칙 3·8),\n" +
        "겹치는 자리면 hover={false}(규칙 9), 자리가 아예 없는 폭이면 접어라(규칙 6).",
    );
    process.exit(1);
  }
  console.log("✓ 겹침·가로챔·오버플로 없음");
}

await main();
