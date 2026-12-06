/**
 * 빌드된 지면을 브라우저로 여는 공통 부분 — `fonts:measure` 와 `fonts:build` 의 글자 모으기가 함께 쓴다.
 *
 * 왜 한 곳인가.
 *   둘 다 "지면을 모두 두 화면으로 열고, 글꼴이 다 온 뒤에 잰다"를 한다. 이 부분이 두 벌이면
 *   한쪽만 고쳐지고(예: 기다리는 조건), 그러면 **재는 도구와 글자를 모으는 도구가 서로 다른
 *   화면을 본다** — 모은 글자로 자른 파일을 재는 도구가 "글자 상자가 같다"고 통과시켜도, 그 같음이
 *   같은 화면에서 나온 것인지 알 수 없게 된다.
 *
 * 서버는 `astro preview` 가 아니라 `node:http` 다 — `compare-render.ts` 의 `serve()` 와 같은 이유
 * (`--port` 를 무시하고 `[::1]` 에 붙는다, KAN-072). 기준 빌드와 지금 빌드를 **동시에** 띄워
 * 번갈아 재야 하므로 포트를 이쪽이 정해야 한다.
 */
import { createServer, type Server } from "node:http";
import { createReadStream, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

export const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
} as const;
export type Viewport = keyof typeof VIEWPORTS;

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp",
  ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".woff": "font/woff",
  ".ttf": "font/ttf", ".xml": "application/xml", ".txt": "text/plain; charset=utf-8",
};

/** `dist` 하나를 빈 포트로 띄운다. 404 는 사이트의 `404.html` 로 답한다(GitHub Pages 와 같다). */
export async function serveDist(dist: string): Promise<{ base: string; close: () => Promise<void> }> {
  const server: Server = createServer((req, res) => {
    let p = decodeURIComponent((req.url ?? "/").split("?")[0]);
    if (p.endsWith("/")) p += "index.html";
    for (const cand of [join(dist, p), join(dist, p + ".html"), join(dist, p, "index.html")]) {
      try {
        if (statSync(cand).isFile()) {
          const ext = cand.slice(cand.lastIndexOf("."));
          res.writeHead(200, { "content-type": MIME[ext] ?? "application/octet-stream" });
          createReadStream(cand).pipe(res);
          return;
        }
      } catch { /* 다음 후보 */ }
    }
    res.writeHead(404, { "content-type": MIME[".html"] });
    try { createReadStream(join(dist, "404.html")).pipe(res); } catch { res.end("404"); }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return { base: `http://127.0.0.1:${port}`, close: () => new Promise<void>((r) => server.close(() => r())) };
}

/**
 * `dist` 의 모든 지면. `verify-layout.ts` 의 `routesFromDist` 와 같은 규칙이다
 * (`404.html` 은 Astro 가 폴더가 아니라 파일로 낸다). `design/` 아래 카탈로그도 넣는다 — 사람이
 * 찾아오는 지면은 아니지만 같은 `BaseLayout` 으로 글꼴을 부르므로, 빼면 「바깥 글꼴 요청 0건」을
 * 그만큼 덜 본다. 2026-12-06 에 쟀을 때 50개다(KAN-060 카드의 「지면 50개」).
 */
export function routesFromDist(dist: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (dir === dist && e.name === "404.html") out.push("/404.html");
      else if (e.name === "index.html") {
        const rel = relative(dist, dir).split(sep).join("/");
        out.push(rel ? `/${rel}/` : "/");
      }
    }
  };
  walk(dist);
  return out.sort();
}

/**
 * 시간에 끌려다니는 것을 굳힌다 — `compare-render.ts` 의 `PAGE_FREEZE` 와 같다.
 * 움직임은 컨텍스트의 `reducedMotion: "reduce"` 로도 끄지만(사이트가 그 신호를 따른다),
 * 무한 키프레임(푸터 저자 라인업)은 그것만으로 안 멈춘다.
 */
export const PAGE_FREEZE = `(() => {
  const s = document.createElement("style");
  s.textContent = "*,*::before,*::after{animation-duration:0s !important;animation-delay:0s !important;" +
    "animation-iteration-count:1 !important;transition-duration:0s !important;transition-delay:0s !important;" +
    "caret-color:transparent !important}";
  document.head.appendChild(s);
})()`;

/**
 * 아일랜드를 화면에 넣어 수화시키고, 글꼴과 그림이 다 올 때까지 기다린다.
 * 돌려주는 값은 **아직 오는 중인 글꼴 수**다 — 0 이 아니면 그 지면의 값은 "글꼴이 다 온 뒤"가 아니다.
 * 기다림마다 상한을 건다. 상한이 없으면 바깥 글꼴이 안 올 때 멈추고, 멈춤은 실패로 안 보인다.
 */
export const PAGE_SETTLE = `(async () => {
  for (const el of document.querySelectorAll("astro-island")) el.scrollIntoView({ block: "center" });
  window.scrollTo(0, 0);
  const pending = () => [...document.querySelectorAll("astro-island[ssr]")].filter((e) => e.getAttribute("client") !== "media");
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline && pending().length) await new Promise((r) => setTimeout(r, 100));
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 15000))]);
  const imgs = [...document.images].filter((i) => !i.complete);
  await Promise.all(imgs.map((i) => new Promise((r) => {
    const done = () => r(null);
    i.addEventListener("load", done, { once: true });
    i.addEventListener("error", done, { once: true });
    setTimeout(done, 4000);
  })));
  window.scrollTo(0, 0);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  let loading = 0;
  document.fonts.forEach((f) => { if (f.status === "loading") loading++; });
  return loading;
})()`;

/** 길에서 파일 이름을 만든다 — `/posts/a/` → `posts_a`, `/` → `home`. */
export const routeKey = (route: string) => route.replace(/^\/|\/$/g, "").replace(/[/.]/g, "_") || "home";
