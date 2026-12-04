#!/usr/bin/env node
// 고도화 기획(PLAN.md)의 완료 기준을 재는 스크립트입니다. 빌드한 사이트를 띄운 뒤 돌립니다.
//   bunx astro preview --port 4417
//   node design-concept/upgrade-2026-12/measure.mjs http://localhost:4417 dist
// 아무 파일도 고치지 않고 결과만 출력합니다.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(path.join(process.cwd(), "package.json"));
const { chromium } = require("playwright");
const [base = "http://localhost:4417", dist = "dist"] = process.argv.slice(2);
// axe-core(접근성 검사 도구)는 이 저장소의 의존이 아니라서 경로를 따로 받습니다.
const AXE = process.env.AXE_PATH ??
  path.join(process.env.HOME, "bbangto-ui/node_modules/.pnpm/axe-core@4.12.1/node_modules/axe-core/axe.min.js");
const axe = fs.existsSync(AXE) ? fs.readFileSync(AXE, "utf8") : null;
const posts = fs.readdirSync(path.join(dist, "posts"), { withFileTypes: true })
  .filter((d) => d.isDirectory()).map((d) => `/posts/${d.name}/`);
const pages = ["/", "/posts/", "/graph/", "/categories/skills/", "/404.html", ...posts];
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

const probe = () => {
  const first = [...(document.querySelector(".prose")?.querySelectorAll("p") ?? [])]
    .find((e) => e.innerText.trim().length > 20 && !e.querySelector("img") && !e.closest("figure"));
  let broken = 0;
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t; (t = walk.nextNode()); ) {
    if (t.parentElement.closest("script,style,svg,pre")) continue;
    for (const m of t.textContent.matchAll(/[가-힣]{2,}/g)) {
      const r = document.createRange();
      r.setStart(t, m.index); r.setEnd(t, m.index + m[0].length);
      // 기울어진 테이프에서는 같은 줄의 조각도 높이가 0.2px 씩 다르다. 반 글자 넘게 벌어져야 줄이 바뀐 것이다.
      const q = [...r.getClientRects()];
      if (q.some((c) => Math.abs(c.top - q[0].top) > q[0].height / 2)) broken++;
    }
  }
  const toc = [...document.querySelectorAll(".post-toc, .toc-tab")]
    .some((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden");
  return {
    first: first ? Math.round(first.getBoundingClientRect().top + scrollY) : null,
    broken, toc, over: document.documentElement.scrollWidth - innerWidth,
  };
};

const browser = await chromium.launch();
for (const [name, width, height] of [["데스크톱", 1440, 900], ["모바일", 390, 844]]) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
  const firsts = [], overflow = [];
  let broken = 0, toc = 0, contrast = 0, keyboard = 0;
  for (const url of pages) {
    const page = await ctx.newPage();
    await page.goto(base + url, { waitUntil: "load" });
    await page.waitForTimeout(150);
    const r = await page.evaluate(probe);
    if (r.first != null) firsts.push(r.first);
    if (url.startsWith("/posts/") && url !== "/posts/" && r.toc) toc++;
    if (r.over > 0) overflow.push(`${url} +${r.over}px`);
    broken += r.broken;
    if (axe && name === "데스크톱") {
      await page.addScriptTag({ content: axe });
      const v = await page.evaluate(async () =>
        (await axe.run(document, { runOnly: ["color-contrast", "scrollable-region-focusable"] }))
          .violations.map((x) => [x.id, x.nodes.length]));
      for (const [id, n] of v) id === "color-contrast" ? (contrast += n) : (keyboard += n);
    }
    await page.close();
  }
  console.log(`\n[${name} ${width}×${height}] 지면 ${pages.length}곳 · 글 ${posts.length}편`);
  console.log(`  첫 문단 위치 중앙값 ${median(firsts)}px · 첫 화면 밖 ${firsts.filter((v) => v > height).length}/${firsts.length}편`);
  console.log(`  목차가 보이는 글 ${toc}/${posts.length}편`);
  console.log(`  줄 끝에서 갈린 낱말 ${broken}곳`);
  console.log(`  가로로 넘친 지면 ${overflow.length ? overflow.join(", ") : "없음"}`);
  if (name === "데스크톱")
    console.log(axe ? `  대비 미달 ${contrast}곳 · 키보드로 못 들어가는 스크롤 영역 ${keyboard}곳`
                    : "  대비: 확인 안 함(axe-core 를 못 찾았습니다. AXE_PATH 로 알려 주세요)");
  await ctx.close();
}
await browser.close();
