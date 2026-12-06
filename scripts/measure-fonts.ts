#!/usr/bin/env bun
/**
 * measure-fonts — 글꼴을 바꾸기 전과 뒤를 **같은 자로** 잰다 (KAN-060).
 *
 * 왜 필요한가.
 *   글꼴을 바꾸는 일은 빌드도 타입도 모든 게이트도 초록인 채로 세 가지를 조용히 바꿀 수 있다.
 *   ① 받는 바이트 — 늘었는지 줄었는지는 화면에 안 보인다.
 *   ② 글꼴이 다 온 뒤의 화면 — 원본이 구글이 보내던 것과 한 글자라도 다르면 줄 바꿈이 갈린다.
 *      눈으로는 2px 차이를 못 본다.
 *   ③ 느린 회선의 첫 화면 — 밀림(CLS)과 첫 글자 · 가장 큰 요소 시각은 개발 머신의 빠른 회선에서는
 *      아예 안 생긴다.
 *   셋 다 "전보다"로만 말할 수 있는 값이라 **바꾸기 전 빌드를 따로 두고 같은 도구로 견줘야** 한다.
 *   견주는 쪽이 매번 다른 방법으로 재면 「줄었다」가 도구 차이인지 사이트 차이인지 못 가른다.
 *
 * 무엇을 재나 — 셋. 모두 `.fonts-build/measure/` 에 결과 파일을 남긴다(커밋 안 함).
 *   ① 전송(net)        — 지면 전부 × 데스크톱 · 모바일. 캐시 없이 열어 글꼴 파일 수 · 바이트,
 *                        바깥 글꼴 요청 수(구글 CSS 포함), 구글 CSS 바이트. 회선 제한은 안 건다.
 *   ② 글자 상자(boxes) — 같은 지면들에서 **글꼴이 다 온 뒤** 글자 덩어리(텍스트 노드)마다 줄 상자의
 *                        위치 · 크기. 같은 지면을 600ms 간격으로 두 번 재서 스스로 움직이는 덩어리
 *                        (시뮬 타이머 등)는 대조에서 뺀다 — 그 수는 결과에 남긴다.
 *   ③ 첫 화면(perf)    — 글 네 편 × 두 화면의 FCP · LCP · CLS. 느린 3G(지연 400ms · 64KB/s)와
 *                        CPU 4배(KAN-059 · KAN-087 과 같은 조건). 기준과 지금을 **번갈아** N번 재고
 *                        가운데 값을 쓴다 — 한쪽을 몰아 재면 그사이 머신 사정이 한쪽에만 실린다.
 *
 * 기준 빌드. `--base <커밋>` 이면 그 커밋을 `git archive` 로 꺼내 따로 빌드해 둔다
 * (`.fonts-build/measure/base-<sha>/`). `node_modules` 는 하드링크 사본이다 — 심링크로는 vite 가
 * 실제 경로를 붙여 빌드가 깨진다(`compare-render.ts` 의 `makeCopy` 와 같은 이유). 기준의 전송 ·
 * 글자 상자 결과는 그 자리에 캐시한다(재는 방법이 바뀌면 `MEASURE_VERSION` 을 올려 버린다).
 *
 * 사용:
 *   bun run build && bun run fonts:measure -- --base <커밋>    # 기준과 견준다
 *   bun run fonts:measure -- --base <커밋> --check             # 끝난 기준(KAN-060)을 판정한다
 *   bun run fonts:measure                                       # 지금 빌드만 잰다
 *   bun run fonts:measure -- --only net,boxes --routes /,/series/
 *   bun run fonts:measure -- --base dist                        # 같은 빌드를 두 번 — 잡음을 본다
 *   bun run fonts:measure -- --self-test                        # 대조와 셈이 무는지 본다
 *
 * **판정은 마지막 줄과 종료코드 둘 다로 한다.** 재기에 실패했거나(지면을 못 열었다 · 글꼴이 다 오지
 * 않았다) `--check` 의 끝난 기준을 못 넘으면 종료코드 1.
 */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Browser, BrowserContext } from "playwright";
import { PAGE_FREEZE, PAGE_SETTLE, VIEWPORTS, routeKey, routesFromDist, serveDist, type Viewport } from "./lib/fonts/pages.ts";

const ROOT = process.cwd();
const WORK = join(ROOT, ".fonts-build", "measure");
const argv = process.argv.slice(2);
const flag = (n: string) => argv.includes(n);
const opt = (n: string) => (argv.indexOf(n) >= 0 ? argv[argv.indexOf(n) + 1] : undefined);

/** 재는 방법을 바꾸면 올린다 — 캐시한 기준 결과가 다른 자로 잰 값이 되지 않게. */
const MEASURE_VERSION = 1;
const PERF_ROUTES = ["/posts/vpn-anatomy-3/", "/posts/container-anatomy-1/", "/posts/orca-dev-env/", "/posts/webrtc-1/"];
/** 끝난 기준의 「첫 방문 글꼴 바이트」를 보는 지면. */
const BYTE_ROUTES = ["/", "/posts/", "/posts/vpn-anatomy-3/", "/series/"];
const SLOW = { latency: 400, throughput: 64_000, cpu: 4 };
const GOOGLE = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

const failures: string[] = [];
const notes: string[] = [];
const log = (s: string) => console.error(`[${new Date().toTimeString().slice(0, 8)}] ${s}`);
const sh = (cmd: string, args: string[], cwd = ROOT) => spawnSync(cmd, args, { cwd, encoding: "utf-8", maxBuffer: 1 << 28 });

/* ───────────────────────────── 기준 빌드 ───────────────────────────── */

function prepareBase(rev: string): { dist: string; dir: string; sha: string } {
  if (rev === "dist") return { dist: join(ROOT, "dist"), dir: join(WORK, "same-dist"), sha: "dist" };
  const got = sh("git", ["rev-parse", "--verify", `${rev}^{commit}`]);
  if (got.status !== 0) throw new Error(`기준 커밋 «${rev}» 를 못 찾았다`);
  const sha = got.stdout.trim();
  const dir = join(WORK, `base-${sha.slice(0, 12)}`);
  const dist = join(dir, "dist");
  if (existsSync(join(dir, "built.json")) && existsSync(join(dist, "index.html"))) return { dist, dir, sha };
  log(`기준 빌드를 만든다 — ${sha.slice(0, 12)} (git archive → node_modules 하드링크 → astro build)`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const ar = sh("bash", ["-c", `git archive ${sha} | tar -x -C "${dir}"`]);
  if (ar.status !== 0) throw new Error(`git archive 실패: ${ar.stderr}`);
  const nm = sh("rsync", ["-a", `--link-dest=${ROOT}/node_modules/`, `${ROOT}/node_modules/`, `${dir}/node_modules/`]);
  if (nm.status !== 0) throw new Error(`node_modules 사본 실패: ${nm.stderr}`);
  const b = sh("bunx", ["--bun", "astro", "build"], dir);
  if (b.status !== 0) throw new Error(`기준 빌드 실패 (exit ${b.status})\n${(b.stderr || b.stdout).slice(-2000)}`);
  writeFileSync(join(dir, "built.json"), JSON.stringify({ sha, builtAt: new Date().toISOString() }, null, 2));
  log("기준 빌드 완료");
  return { dist, dir, sha };
}

function currentLabel(): string {
  const sha = sh("git", ["rev-parse", "HEAD"]).stdout.trim().slice(0, 12);
  const dirty = sh("git", ["status", "--porcelain", "--", "src", "public", "astro.config.mjs"]).stdout.trim() !== "";
  return dirty ? `${sha}-dirty` : sha;
}

/* ───────────────────────────── 지면 하나 ───────────────────────────── */

type Net = { fontFiles: number; fontBytes: number; external: number; googleCssBytes: number; files: Record<string, number> };
type Boxes = { nodes: string[]; noise: number[]; loading: number; hash: string };
type PageResult = { net?: Net; boxes?: Boxes; error?: string };

/** 글자 덩어리마다 「앞 24자 \t 줄 상자들」. 줄 상자는 문서 좌표(스크롤 더함), 0.01px 로 자른다. */
const PAGE_BOXES = `(() => {
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"]);
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => n.parentElement && !SKIP.has(n.parentElement.tagName) && n.nodeValue.trim() ? 1 : 3,
  });
  const r = document.createRange(), sx = scrollX, sy = scrollY, out = [];
  const k = (v) => Math.round(v * 100) / 100;
  for (let n; (n = w.nextNode());) {
    r.selectNodeContents(n);
    const rects = [];
    for (const q of r.getClientRects()) if (q.width > 0 && q.height > 0) rects.push([k(q.x + sx), k(q.y + sy), k(q.width), k(q.height)].join(","));
    if (rects.length) out.push(n.nodeValue.trim().replace(/\\s+/g, " ").slice(0, 24) + "\\t" + rects.join(" "));
  }
  return out;
})()`;

function summarizeNet(reqs: Map<string, { url: string; type: string }>, sizes: Map<string, number>, base: string): Net {
  const net: Net = { fontFiles: 0, fontBytes: 0, external: 0, googleCssBytes: 0, files: {} };
  for (const [id, q] of reqs) {
    if (q.url.startsWith("data:")) continue;
    const bytes = sizes.get(id) ?? 0;
    const outside = !q.url.startsWith(base);
    if (GOOGLE.test(q.url) || (q.type === "Font" && outside)) net.external++;
    if (q.url.startsWith("https://fonts.googleapis.com/")) net.googleCssBytes += bytes;
    if (q.type !== "Font") continue;
    net.fontFiles++;
    net.fontBytes += bytes;
    const key = GOOGLE.test(q.url) ? "구글 " + q.url.replace(/^https:\/\/fonts\.gstatic\.com\/s\//, "") : "자체 " + q.url.slice(base.length);
    net.files[key] = (net.files[key] ?? 0) + bytes;
  }
  return net;
}

async function measurePage(ctx: BrowserContext, base: string, route: string, want: { net: boolean; boxes: boolean }, inject?: string): Promise<PageResult> {
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const reqs = new Map<string, { url: string; type: string }>(), sizes = new Map<string, number>();
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  cdp.on("Network.requestWillBeSent", (e: any) => reqs.set(e.requestId, { url: e.request.url, type: e.type ?? "" }));
  cdp.on("Network.loadingFinished", (e: any) => sizes.set(e.requestId, e.encodedDataLength));
  const out: PageResult = {};
  try {
    await page.goto(base + route, { waitUntil: "networkidle", timeout: 120_000 });
    if (inject) await page.addStyleTag({ content: inject });
    // 전송은 스크롤 전에 센다 — 첫 방문에서 화면을 안 움직인 사람이 받는 양이다.
    await page.evaluate(`Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 15000))])`);
    await page.waitForTimeout(300);
    if (want.net) out.net = summarizeNet(reqs, sizes, base);
    if (want.boxes) {
      await page.evaluate(PAGE_FREEZE);
      const loading = (await page.evaluate(PAGE_SETTLE)) as number;
      const a = (await page.evaluate(PAGE_BOXES)) as string[];
      await page.waitForTimeout(600);
      const b = (await page.evaluate(PAGE_BOXES)) as string[];
      const noise = a.length === b.length ? a.flatMap((x, i) => (x === b[i] ? [] : [i])) : [];
      if (a.length !== b.length) out.error = `같은 지면을 두 번 쟀더니 글자 덩어리 수가 다르다(${a.length} → ${b.length})`;
      const hash = createHash("sha1").update(a.filter((_, i) => !noise.includes(i)).join("\n")).digest("hex").slice(0, 16);
      out.boxes = { nodes: a, noise, loading, hash };
    }
  } catch (e) {
    out.error = String((e as Error).message ?? e).split("\n")[0];
  } finally {
    await page.close().catch(() => {});
  }
  return out;
}

type Sweep = Record<string, PageResult>; // 키: `${route}@${vp}`

async function sweep(browser: Browser, base: string, routes: string[], want: { net: boolean; boxes: boolean }, label: string): Promise<Sweep> {
  const jobs = routes.flatMap((r) => (Object.keys(VIEWPORTS) as Viewport[]).map((vp) => ({ r, vp })));
  const res: Sweep = {};
  let next = 0, done = 0;
  const conc = Number(opt("--concurrency") ?? 4);
  const worker = async () => {
    while (next < jobs.length) {
      const { r, vp } = jobs[next++];
      const ctx = await browser.newContext({ viewport: VIEWPORTS[vp], reducedMotion: "reduce" });
      res[`${r}@${vp}`] = await measurePage(ctx, base, r, want);
      await ctx.close();
      if (++done % 20 === 0 || done === jobs.length) log(`${label}: ${done}/${jobs.length}`);
    }
  };
  await Promise.all(Array.from({ length: conc }, worker));
  return res;
}

/* ───────────────────────────── 첫 화면 ───────────────────────────── */

type PerfRun = { fcp: number; lcp: number; cls: number; lcpEl: string; shifts: { v: number; who: string }[] };

const PERF_INIT = () => {
  const w = window as any;
  w.__lcp = []; w.__cls = 0; w.__shifts = [];
  const who = (n: any) => !n ? "?" : n.nodeType === 1 ? `${n.tagName.toLowerCase()}.${String(n.className?.baseVal ?? n.className ?? "").split(" ")[0]}` : `#text «${String(n.textContent).trim().slice(0, 16)}»`;
  new PerformanceObserver((l) => { for (const e of l.getEntries() as any[]) w.__lcp.push([e.startTime, `${who(e.element)} ${String(e.url || "").split("/").pop()}`.trim()]); })
    .observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver((l) => {
    for (const e of l.getEntries() as any[]) {
      if (e.hadRecentInput) continue;
      w.__cls += e.value;
      w.__shifts.push({ v: e.value, who: (e.sources ?? []).map((s: any) => who(s.node)).slice(0, 3).join(" + ") });
    }
  }).observe({ type: "layout-shift", buffered: true });
};

async function perfRun(browser: Browser, url: string, vp: Viewport): Promise<PerfRun> {
  const ctx = await browser.newContext({ viewport: VIEWPORTS[vp] });
  try {
    const page = await ctx.newPage();
    await page.addInitScript(PERF_INIT);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: SLOW.latency, downloadThroughput: SLOW.throughput, uploadThroughput: SLOW.throughput });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: SLOW.cpu });
    await page.goto(url, { waitUntil: "load", timeout: 180_000 });
    await page.waitForTimeout(4000);
    const v = (await page.evaluate(`({ l: window.__lcp, c: window.__cls, s: window.__shifts,
      f: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? -1 })`)) as any;
    const last = v.l.at(-1) ?? [-1, "?"];
    return { fcp: Math.round(v.f), lcp: Math.round(last[0]), cls: Math.round(v.c * 10000) / 10000, lcpEl: last[1], shifts: v.s.sort((a: any, b: any) => b.v - a.v).slice(0, 5) };
  } finally {
    await ctx.close();
  }
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
type PerfCase = { runs: PerfRun[]; fcp: number; lcp: number; cls: number };
type Perf = Record<string, PerfCase>;

async function perfAll(browser: Browser, sides: { name: string; base: string }[], routes: string[], runs: number): Promise<Record<string, Perf>> {
  const out: Record<string, Perf> = Object.fromEntries(sides.map((s) => [s.name, {}]));
  const cases = routes.flatMap((r) => (Object.keys(VIEWPORTS) as Viewport[]).map((vp) => ({ r, vp })));
  const total = runs * cases.length * sides.length;
  let n = 0;
  for (let i = 0; i < runs; i++) {
    for (const { r, vp } of cases) {
      const order = i % 2 ? [...sides].reverse() : sides; // 번갈아 — 앞에 서는 쪽을 매번 바꾼다
      for (const s of order) {
        const key = `${r}@${vp}`;
        const run = await perfRun(browser, s.base + r, vp).catch((e) => {
          failures.push(`첫 화면 재기 실패 — ${s.name} ${key}: ${String(e.message ?? e).split("\n")[0]}`);
          return null;
        });
        (out[s.name][key] ??= { runs: [], fcp: 0, lcp: 0, cls: 0 });
        if (run) out[s.name][key].runs.push(run);
        if (++n % 8 === 0 || n === total) log(`첫 화면: ${n}/${total}`);
      }
    }
  }
  for (const side of Object.values(out)) for (const c of Object.values(side)) {
    c.fcp = median(c.runs.map((x) => x.fcp));
    c.lcp = median(c.runs.map((x) => x.lcp));
    c.cls = median(c.runs.map((x) => x.cls));
  }
  return out;
}

/* ───────────────────────────── 대조 ───────────────────────────── */

type BoxDiff = { key: string; count: number; sample: string; nodeCount?: [number, number] };

function compareBoxes(a: Sweep, b: Sweep): { same: number; diffs: BoxDiff[]; noise: number; missing: string[] } {
  let same = 0, noise = 0;
  const diffs: BoxDiff[] = [], missing: string[] = [];
  for (const key of Object.keys(b)) {
    const x = a[key]?.boxes, y = b[key]?.boxes;
    if (!x || !y) { missing.push(key); continue; }
    const skip = new Set([...x.noise, ...y.noise]);
    noise += skip.size;
    if (x.nodes.length !== y.nodes.length) {
      const i = x.nodes.findIndex((v, j) => v !== y.nodes[j]);
      diffs.push({ key, count: Math.abs(x.nodes.length - y.nodes.length), nodeCount: [x.nodes.length, y.nodes.length], sample: `${x.nodes[i] ?? "(끝)"} → ${y.nodes[i] ?? "(끝)"}` });
      continue;
    }
    const at = x.nodes.flatMap((v, i) => (skip.has(i) || v === y.nodes[i] ? [] : [i]));
    if (!at.length) { same++; continue; }
    diffs.push({ key, count: at.length, sample: `${x.nodes[at[0]]} → ${y.nodes[at[0]].split("\t")[1]}` });
  }
  return { same, diffs, noise, missing };
}

/* ───────────────────────────── 보고 ───────────────────────────── */

const kb = (n: number) => `${(n / 1024).toFixed(1)}KB`;
const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - [...s].length));

function reportNet(cur: Sweep, base?: Sweep) {
  const keys = Object.keys(cur);
  const ext = (s: Sweep) => {
    const ks = Object.keys(s).filter((k) => s[k].net);
    return { pages: ks.filter((k) => s[k].net!.external > 0).length, total: ks.length, n: ks.reduce((t, k) => t + s[k].net!.external, 0) };
  };
  const e = ext(cur);
  console.log(`── 전송 (지면 ${keys.length / 2} × 두 화면 · 캐시 없음 · 회선 제한 없음)`);
  if (base) {
    const eb = ext(base);
    console.log(`   바깥 글꼴 요청: 기준 ${eb.pages}/${eb.total} 경우 · ${eb.n}건 → 지금 ${e.pages}/${e.total} 경우 · ${e.n}건`);
  } else console.log(`   바깥 글꼴 요청: ${e.pages}/${e.total} 경우 · ${e.n}건`);
  console.log("   첫 방문 글꼴 (파일 수 · 바이트, 구글 CSS 는 따로)");
  for (const r of BYTE_ROUTES) for (const vp of Object.keys(VIEWPORTS)) {
    const k = `${r}@${vp}`, c = cur[k]?.net, b = base?.[k]?.net;
    if (!c) continue;
    const fmt = (n: Net) => `${n.fontFiles}개 ${kb(n.fontBytes)}${n.googleCssBytes ? ` + CSS ${kb(n.googleCssBytes)}` : ""}`;
    console.log(`     ${pad(k, 34)} ${b ? `${fmt(b)} → ` : ""}${fmt(c)}`);
  }
}

function reportBoxes(cur: Sweep, base?: Sweep) {
  const ks = Object.keys(cur).filter((k) => cur[k].boxes);
  const loading = ks.filter((k) => cur[k].boxes!.loading > 0);
  const noisy = ks.reduce((t, k) => t + cur[k].boxes!.noise.length, 0);
  console.log(`── 글자 상자 (글꼴이 다 온 뒤 · ${ks.length} 경우)`);
  console.log(`   글자 덩어리 ${ks.reduce((t, k) => t + cur[k].boxes!.nodes.length, 0).toLocaleString()}개 · 스스로 움직여 뺀 덩어리 ${noisy}개`);
  for (const k of loading) failures.push(`글꼴이 다 오지 않은 채 쟀다 — ${k} (오는 중 ${cur[k].boxes!.loading}개)`);
  if (!base) return;
  const c = compareBoxes(base, cur);
  console.log(`   기준과 대조: 같음 ${c.same} · 다름 ${c.diffs.length} · 못 견줌 ${c.missing.length} (흔들려서 뺀 덩어리 ${c.noise})`);
  for (const d of c.diffs.slice(0, 12)) console.log(`     ${d.key} — ${d.nodeCount ? `덩어리 수 ${d.nodeCount[0]} → ${d.nodeCount[1]}` : `${d.count}곳`}. 예: ${d.sample}`);
  if (c.diffs.length > 12) console.log(`     … 외 ${c.diffs.length - 12} 경우 (결과 파일)`);
  return c;
}

function reportPerf(perf: Record<string, Perf>) {
  const names = Object.keys(perf);
  console.log(`── 첫 화면 (느린 3G ${SLOW.latency}ms · ${SLOW.throughput / 1000}KB/s · CPU ${SLOW.cpu}배 · ${names.join("/")} 번갈아 · 가운데 값)`);
  for (const key of Object.keys(perf[names[0]])) {
    const cells = names.map((n) => { const c = perf[n][key]; return c ? `FCP ${c.fcp} · LCP ${c.lcp} · CLS ${c.cls.toFixed(3)}` : "-"; });
    console.log(`   ${pad(key, 34)} ${cells.join("  →  ")}`);
  }
}

/* ───────────────────────────── 끝난 기준 (KAN-060) ───────────────────────────── */

function checkCriteria(cur: Sweep, base: Sweep, perf?: Record<string, Perf>): string[] {
  const lines: string[] = [];
  const say = (ok: boolean, s: string) => { lines.push(`${ok ? "✓" : "✗"} ${s}`); if (!ok) failures.push(`끝난 기준 — ${s}`); };
  const ext = Object.entries(cur).filter(([, v]) => (v.net?.external ?? 0) > 0).map(([k]) => k);
  say(ext.length === 0, `바깥 글꼴 요청 0건 (걸린 경우 ${ext.length}${ext.length ? `: ${ext.slice(0, 3).join(", ")}` : ""})`);
  const byteKeys = BYTE_ROUTES.flatMap((r) => Object.keys(VIEWPORTS).map((vp) => `${r}@${vp}`));
  const unmeasured = byteKeys.filter((k) => !cur[k]?.net || !base[k]?.net);
  const fat = byteKeys.filter((k) => !unmeasured.includes(k) && cur[k].net!.fontBytes >= base[k].net!.fontBytes);
  say(fat.length === 0 && unmeasured.length === 0,
    `첫 방문 글꼴 바이트가 기준보다 적다 (안 줄은 경우 ${fat.length}${fat.length ? `: ${fat.join(", ")}` : ""}` +
    `${unmeasured.length ? ` · 안 잰 경우 ${unmeasured.length}: ${unmeasured.join(", ")}` : ""})`);
  const c = compareBoxes(base, cur);
  say(c.diffs.length === 0 && c.missing.length === 0, `글꼴이 다 온 뒤 글자 상자가 같다 (다름 ${c.diffs.length} · 못 견줌 ${c.missing.length})`);
  if (perf && perf.base && perf.current) {
    const ks = Object.keys(perf.current);
    const shaky = ks.filter((k) => perf.current[k].cls >= 0.1);
    say(shaky.length === 0, `화면 밀림 0.1 아래 (넘은 경우 ${shaky.length}${shaky.length ? `: ${shaky.join(", ")}` : ""})`);
    // 차이(Δ)를 함께 적는다 — 같은 소스를 두 번 빌드해 번갈아 재도 FCP 12ms · LCP 80ms 까지 갈렸다
    // (2026-12-06, 기준 45a87f4). 엄격 비교는 카드의 기준 그대로 두고, 그 차이가 잡음 폭 안인지는 사람이 본다.
    const d = (k: string, m: "fcp" | "lcp") => perf.current[k][m] - perf.base[k][m];
    const slow = ks.filter((k) => d(k, "fcp") > 0 || d(k, "lcp") > 0);
    say(slow.length === 0, `FCP · LCP 가 기준보다 늦지 않다 (늦은 경우 ${slow.length}` +
      `${slow.length ? `: ${slow.map((k) => `${k} ΔFCP ${d(k, "fcp")} · ΔLCP ${d(k, "lcp")}ms`).join(", ")}` : ""})`);
  } else lines.push("- 첫 화면 기준은 안 봄 (--only 로 perf 를 뺐다)");
  return lines;
}

/* ───────────────────────────── 자가검사 ───────────────────────────── */

async function selfTest(browser: Browser, base: string, route: string): Promise<void> {
  const ctx = await browser.newContext({ viewport: VIEWPORTS.desktop, reducedMotion: "reduce" });
  const a = await measurePage(ctx, base, route, { net: false, boxes: true });
  const b = await measurePage(ctx, base, route, { net: false, boxes: true });
  const bent = await measurePage(ctx, base, route, { net: false, boxes: true }, "h1,h2,p{letter-spacing:0.01em !important}");
  const wrap = (x: PageResult) => ({ [`${route}@desktop`]: x });
  const same = compareBoxes(wrap(a), wrap(b));
  if (same.diffs.length) failures.push(`자가검사 — 같은 빌드를 두 번 쟀는데 글자 상자가 다르다: ${same.diffs[0].sample}`);
  const diff = compareBoxes(wrap(a), wrap(bent));
  if (!diff.diffs.length) failures.push("자가검사 — 글자 간격을 바꿨는데 글자 상자 대조가 못 잡았다");
  // 바깥 글꼴 셈: 가짜 구글 글꼴 요청 하나를 지면에 넣어 1건으로 세는지 본다(실제로 나가지 않게 가로챈다).
  await ctx.route("https://fonts.gstatic.com/**", (r) => r.fulfill({ status: 200, contentType: "font/woff2", body: Buffer.alloc(64) }));
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const reqs = new Map<string, { url: string; type: string }>(), sizes = new Map<string, number>();
  await cdp.send("Network.enable");
  cdp.on("Network.requestWillBeSent", (e: any) => reqs.set(e.requestId, { url: e.request.url, type: e.type ?? "" }));
  cdp.on("Network.loadingFinished", (e: any) => sizes.set(e.requestId, e.encodedDataLength));
  await page.goto(base + route, { waitUntil: "networkidle" });
  const before = summarizeNet(reqs, sizes, base).external;
  await page.evaluate(`new FontFace("SelfTest", "url(https://fonts.gstatic.com/s/selftest/x.woff2)").load().catch(() => {})`);
  await page.waitForTimeout(500);
  const after = summarizeNet(reqs, sizes, base).external;
  if (after !== before + 1) failures.push(`자가검사 — 바깥 글꼴 요청 하나를 넣었는데 셈이 ${before} → ${after} 다`);
  await ctx.close();
  notes.push(`자가검사 — 같은 빌드 두 번 다름 ${same.diffs.length} · 간격 고장 ${diff.diffs.length ? "잡음" : "못 잡음"} · 바깥 요청 셈 ${before}→${after}`);
}

/* ───────────────────────────── 실행 ───────────────────────────── */

async function main() {
  const dist = join(ROOT, "dist");
  if (!existsSync(join(dist, "index.html"))) {
    console.error("fonts:measure: dist/ 가 없다.");
    console.error("고치는 법: `bun run build` 를 먼저 돌린다.");
    process.exit(2);
  }
  const only = new Set((opt("--only") ?? "net,boxes,perf").split(","));
  const runs = Number(opt("--runs") ?? 5);
  const baseRev = opt("--base");
  const label = opt("--label") ?? currentLabel();
  const routes = opt("--routes")?.split(",") ?? routesFromDist(dist);
  const perfRoutes = opt("--perf-routes")?.split(",") ?? PERF_ROUTES;
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  const cur = await serveDist(dist);
  let baseSrv: Awaited<ReturnType<typeof serveDist>> | null = null;

  try {
    if (flag("--self-test")) {
      await selfTest(browser, cur.base, routes.includes("/posts/vpn-anatomy-3/") ? "/posts/vpn-anatomy-3/" : routes[0]);
      return finish("자가검사");
    }
    const want = { net: only.has("net"), boxes: only.has("boxes") };
    log(`지금 빌드(${label}) — 지면 ${routes.length} × 두 화면`);
    const curSweep = want.net || want.boxes ? await sweep(browser, cur.base, routes, want, "지금") : {};

    let baseSweep: Sweep | undefined;
    let baseInfo: ReturnType<typeof prepareBase> | undefined;
    if (baseRev) {
      baseInfo = prepareBase(baseRev);
      baseSrv = await serveDist(baseInfo.dist);
      const cacheFile = join(baseInfo.dir, "measure.json");
      const cached = existsSync(cacheFile) && baseRev !== "dist" && !flag("--fresh-base") ? JSON.parse(readFileSync(cacheFile, "utf-8")) : null;
      const usable = cached && cached.version === MEASURE_VERSION && routes.every((r) => cached.sweep[`${r}@desktop`]);
      if (usable) {
        baseSweep = Object.fromEntries(Object.entries(cached.sweep as Sweep).filter(([k]) => routes.some((r) => k.startsWith(`${r}@`))));
        notes.push(`기준 전송 · 글자 상자는 캐시를 썼다 (${cached.measuredAt}) — 다시 재려면 --fresh-base`);
      } else if (want.net || want.boxes) {
        log(`기준 빌드(${baseInfo.sha.slice(0, 12)}) — 지면 ${routes.length} × 두 화면`);
        baseSweep = await sweep(browser, baseSrv.base, routes, { net: true, boxes: true }, "기준");
        if (baseRev !== "dist" && routes.length === routesFromDist(dist).length) {
          writeFileSync(cacheFile, JSON.stringify({ version: MEASURE_VERSION, measuredAt: new Date().toISOString(), sweep: baseSweep }));
        }
      }
    }

    let perf: Record<string, Perf> | undefined;
    if (only.has("perf")) {
      const sides = baseSrv ? [{ name: "base", base: baseSrv.base }, { name: "current", base: cur.base }] : [{ name: "current", base: cur.base }];
      log(`첫 화면 — 글 ${perfRoutes.length}편 × 두 화면 × ${sides.length}쪽 × ${runs}번`);
      perf = await perfAll(browser, sides, perfRoutes, runs);
    }

    for (const [k, v] of Object.entries(curSweep)) if (v.error) failures.push(`지금 ${k} — ${v.error}`);
    for (const [k, v] of Object.entries(baseSweep ?? {})) if (v.error) failures.push(`기준 ${k} — ${v.error}`);

    console.log(`fonts:measure — 지금 ${label}${baseInfo ? ` · 기준 ${baseInfo.sha.slice(0, 12)}` : ""}`);
    if (want.net) reportNet(curSweep, baseSweep);
    if (want.boxes) reportBoxes(curSweep, baseSweep);
    if (perf) reportPerf(perf);

    const outDir = join(WORK, label);
    mkdirSync(outDir, { recursive: true });
    const outFile = join(outDir, "result.json");
    writeFileSync(outFile, JSON.stringify({ version: MEASURE_VERSION, label, base: baseInfo?.sha, measuredAt: new Date().toISOString(),
      slow: SLOW, runs, routes, perfRoutes, sweep: curSweep, baseSweep, perf }, null, 1));
    notes.push(`결과 파일 ${resolve(outFile).slice(ROOT.length + 1)}`);

    if (flag("--check")) {
      if (!baseSweep) { failures.push("--check 는 --base 가 있어야 한다"); }
      else {
        console.log("── 끝난 기준 (KAN-060)");
        for (const l of checkCriteria(curSweep, baseSweep, perf)) console.log(`   ${l}`);
      }
    }
    finish(flag("--check") ? "끝난 기준" : "잼");
  } finally {
    await cur.close();
    await baseSrv?.close();
    await browser.close();
  }
}

function finish(what: string) {
  for (const n of notes) console.log(`  · ${n}`);
  if (failures.length) {
    for (const f of failures) console.error(`✗ ${f}`);
    console.error("고치는 법: 재기 실패는 그 지면을 `--routes` 로 따로 열어 본다. 끝난 기준 실패는 위 줄의 경우를 고친 뒤 다시 잰다.");
    console.error(`fonts:measure: ${what} — 실패 ${failures.length}건`);
    process.exit(1);
  }
  console.log(`fonts:measure: ${what} — 통과`);
}

main().catch((e) => {
  console.error(`fonts:measure: 멈췄다 — ${(e as Error).stack ?? e}`);
  process.exit(1);
});
