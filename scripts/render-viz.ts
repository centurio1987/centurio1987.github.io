#!/usr/bin/env bun
/**
 * render-viz — bbangto-ui-visualization 컴포넌트를 래스터(webp)로 굽는다.
 *
 * 본문에 "실제 이미지 파일"이 필요한 자리에서 쓴다. 글 표지(링크 미리보기)는 여기가 아니라
 * `bun run covers:build` 다.
 * 본문 인라인 다이어그램은 래스터가 필요 없다(그건 apply-viz가 SSR 인라인 SVG로 처리).
 *
 * 파이프라인: React 컴포넌트 → react-dom/server(renderToStaticMarkup)
 *   → contract shim(src/styles/viz.css) + 원본 서체를 가리키는 HTML 문서
 *   → Playwright(chromium) 스크린샷(PNG) → cwebp/sharp 로 webp.
 *
 * 사용:
 *   bun scripts/render-viz.ts --spec '<viz-json>' --out public/images/<slug>/<name>.webp [--force]
 *
 * 사전 요건(발행 시점 로컬): playwright chromium + cwebp(libwebp) 또는 sharp + `.fonts-build/` 의 원본 서체
 *   (`bun run build && bun run fonts:build` 가 받는다).
 *   CI(astro build)는 커밋된 webp만 소비하므로 이 스크립트를 실행하지 않는다.
 */
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  VisualizationStyleGuideProvider,
  ProcessSteps,
  Comparison,
  Flowchart,
  Statistics,
  PosterEditorial,
} from "@centurio1987/bbangto-ui-visualization";
import PosterHero from "../src/lib/viz/PosterHero";
import { blogVizStyleGuide } from "../src/lib/viz/blogVizStyleGuide";
import { parseVizSpec, type VizSpec } from "../src/lib/viz/schema";
import { defaultViewBox, a11yText, extraProps, pixelSize } from "../src/lib/viz/layout";
import { IMPORT as VIZ_GOOGLE_IMPORT, GOOGLE as GOOGLE_FONT_HOST } from "../src/lib/vite-strip-viz-google-fonts.mjs";
import { missingOriginals, originalFaces, originalFaceCss, ORIGINALS_HOW_TO, WORK_DIR } from "./lib/fonts/faces";

const ROOT = process.cwd();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const KIND: Record<VizSpec["kind"], any> = {
  ProcessSteps,
  Comparison,
  Flowchart,
  Statistics,
  PosterEditorial,
  PosterHero,
};

/**
 * 래스터라이저의 서체 — **자르지 않은 원본이다** (KAN-060 S4).
 *
 * 지면은 서체를 직접 보내고, 그 파일은 **지면에 나온 글자만** 담는다. 여기서 그 파일을 쓰면 아직 어느 지면에도
 * 없는 글자(새 그림에만 있는 낱말)가 시스템 글꼴로 떨어지고, 그림은 굽고 나면 굳어서 **되돌릴 방법이 없다.**
 * 그래서 원본(`.fonts-build/`)을 쓴다. 면의 집합과 `unicode-range` 는 지면과 같다 — `originalFaceCss` 가
 * 지면이 쓰는 표(`faces.ts`)에서 그대로 만든다(KAN-080 S7 이 고친 「지면과 래스터의 서체 집합이 갈린다」를
 * 다시 열지 않으려고 한 표만 쓴다). 시각화 지면에만 있는 JetBrains Mono 700 까지 담는다(`viz: true`).
 *
 * 문서는 가짜 출처(`ORIGIN`)로 연다. `setContent` 로 띄운 문서는 출처가 `about:blank` 라 파일을 못 받는다.
 * 그 출처의 요청은 `page.route` 가 받아 문서와 원본 파일을 내주고, **그 밖의 요청은 전부 막고 실패로 낸다**
 * — 바깥 글꼴로 그려지면 화면으로는 비슷해 보여서 요청을 세는 수밖에 없다.
 */
const ORIGIN = "http://render-viz.local";
const FONT_PATH = "/fonts/";

function fontFaces(): string {
  const missing = missingOriginals(ROOT, { viz: true });
  if (missing.length) {
    throw new Error(
      `원본 서체가 없다 — ${missing.join(", ")}. ${ORIGINALS_HOW_TO}. ` +
        "사이트 파일이나 구글로 조용히 넘어가지 않는다: 지면에 없는 글자가 시스템 글꼴로 굳는다.",
    );
  }
  return [
    originalFaceCss((file) => `${ORIGIN}${FONT_PATH}${encodeURIComponent(file)}`, { viz: true }),
    // 굵기 합성을 끈다 — 지면과 같은 규약이다(global.css 의 html 규칙). 기울기는 남긴다.
    "html{font-synthesis:style}",
  ].join("\n");
}

/** viz 컴포넌트 트리 → 전체 HTML 문서(shim + 폰트 + 사이즈). */
async function buildHtml(spec: VizSpec): Promise<{ html: string; w: number; h: number }> {
  const { title, desc } = a11yText(spec);
  const vb = defaultViewBox(spec);
  const { w, h } = pixelSize(spec as VizSpec & { size?: { w: number; h: number } });

  const child = React.createElement(KIND[spec.kind], {
    accessible: "img",
    title,
    desc,
    viewBox: vb,
    width: "100%",
    height: "100%",
    ...extraProps(spec),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    data: spec.data as any,
  });
  const tree = React.createElement(VisualizationStyleGuideProvider, {
    styleGuide: blogVizStyleGuide,
    children: child,
  });
  // 패키지가 넣는 구글 `@import` 를 걷는다 — 지면은 빌드 플러그인이 걷는데 여기는 Vite 를 안 거친다.
  const markup = renderToStaticMarkup(tree).replace(VIZ_GOOGLE_IMPORT, "");
  if (GOOGLE_FONT_HOST.test(markup)) {
    throw new Error(
      "시각화 패키지 마크업에 구글 글꼴 주소가 남았다 — 패키지가 바뀌어 걷어 내기 정규식이 안 맞는다. " +
        "고치는 법: src/lib/vite-strip-viz-google-fonts.mjs 의 IMPORT 를 패키지의 지금 모양에 맞춘다.",
    );
  }

  // contract shim 을 파일에서 읽어 단일 소스 유지
  const shim = await readFile(join(ROOT, "src", "styles", "viz.css"), "utf8");

  const fonts = fontFaces();

  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<style>${fonts}
*{margin:0;padding:0;box-sizing:border-box}
html,body{background:transparent}
/* 높이는 **고정하지 않는다** — 폭만 맞추고 SVG 의 고유 비율을 따르게 둔다.
   일부 로컬 kind(Comparison·ProcessSteps)는 viewBox 높이를 콘텐츠에서 되뽑으므로,
   저작 viewBox 로 계산한 ${h}px 에 가두면 preserveAspectRatio 가 letterbox 를
   만들어 위아래에 빈 띠가 낀다. hero(PosterHero)는 viewBox 가 고정이라 결과가 같다. */
#capture{width:${w}px;overflow:hidden}
#capture svg{display:block;width:100%;height:auto}
${shim}
</style></head><body><div id="capture">${markup}</div></body></html>`;
  return { html, w, h };
}

/** PNG 버퍼 → webp 파일 (cwebp 우선, 없으면 sharp). */
async function pngToWebp(png: Buffer, out: string, quality = 82): Promise<void> {
  await mkdir(dirname(out), { recursive: true });
  // 1) cwebp CLI
  try {
    const tmp = join(tmpdir(), `viz-${process.pid}-${Date.now()}.png`);
    await writeFile(tmp, png);
    execFileSync("cwebp", ["-quiet", "-q", String(quality), tmp, "-o", out]);
    await unlink(tmp).catch(() => {});
    if (existsSync(out)) return;
  } catch {
    /* fall through to sharp */
  }
  // 2) sharp fallback
  try {
    const sharp = (await import("sharp")).default;
    await sharp(png).webp({ quality }).toFile(out);
    return;
  } catch (e) {
    throw new Error(
      `webp 변환 실패 — cwebp(libwebp) 또는 sharp 필요. cwebp 설치: brew install webp. (${(e as Error).message})`,
    );
  }
}

/** viz 스펙을 webp 로 래스터. 이미 있으면(force 아니면) skip. */
export async function rasterizeViz(
  spec: VizSpec,
  outPath: string,
  opts: { force?: boolean } = {},
): Promise<string> {
  if (!opts.force && existsSync(outPath)) return outPath;

  let chromium: typeof import("playwright").chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch {
    throw new Error(
      "playwright 미설치. 설치: `bun add -d playwright && bunx playwright install chromium`",
    );
  }

  const { html } = await buildHtml(spec);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 2 });
    const files = new Set(originalFaces({ viz: true }).map((f) => f.file));
    const stray: string[] = [];
    await page.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      if (u.origin === ORIGIN && u.pathname === "/") {
        return route.fulfill({ contentType: "text/html; charset=utf-8", body: html });
      }
      const file = u.origin === ORIGIN && u.pathname.startsWith(FONT_PATH)
        ? decodeURIComponent(u.pathname.slice(FONT_PATH.length)) : "";
      if (files.has(file)) {
        return route.fulfill({ contentType: "font/ttf", body: await readFile(join(ROOT, WORK_DIR, file)) });
      }
      stray.push(u.href);
      return route.abort();
    });
    await page.goto(`${ORIGIN}/`, { waitUntil: "networkidle" });
    const left = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((f) => f.status === "error").map((f) => `${f.family} ${f.weight}`);
    });
    if (stray.length || left.length) {
      throw new Error(
        "그림의 서체가 원본이 아니다 — " +
          [...stray.map((u) => `막은 요청 ${u}`), ...left.map((f) => `못 받은 면 ${f}`)].join(" · ") +
          ". 지면과 다른 글꼴로 굳으므로 굽지 않는다.",
      );
    }
    await page.waitForTimeout(150);
    const el = await page.$("#capture");
    if (!el) throw new Error("#capture 렌더 실패");
    const png = await el.screenshot({ type: "png" });
    await pngToWebp(Buffer.from(png), outPath);
    return outPath;
  } finally {
    await browser.close();
  }
}

// ---------- CLI ----------
function parseArgs(argv: string[]) {
  const a: { spec?: string; specFile?: string; out?: string; force: boolean } = { force: false };
  for (let i = 2; i < argv.length; i++) {
    const t = argv[i];
    if (t === "--force") a.force = true;
    else if (t === "--spec") a.spec = argv[++i];
    else if (t === "--spec-file") a.specFile = argv[++i];
    else if (t === "--out") a.out = argv[++i];
  }
  return a;
}

if (import.meta.main) {
  const args = parseArgs(process.argv);
  if (!args.out) {
    console.error("usage: bun scripts/render-viz.ts --spec '<json>' --out <path.webp> [--force]");
    process.exit(1);
  }
  if (!args.force && existsSync(args.out)) {
    console.log(`exists (skip, use --force): ${args.out}`);
    process.exit(0);
  }
  let raw = args.spec;
  if (!raw && args.specFile) raw = await readFile(args.specFile, "utf8");
  if (!raw) {
    console.error("missing --spec '<json>' or --spec-file <path>");
    process.exit(1);
  }
  let spec: VizSpec;
  try {
    spec = parseVizSpec(JSON.parse(raw), "render-viz spec");
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
  try {
    const outPath = await rasterizeViz(spec, args.out, { force: args.force });
    console.log(outPath);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(3);
  }
}
