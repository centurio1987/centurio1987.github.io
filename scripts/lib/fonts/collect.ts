/**
 * 글자를 **서체 면마다** 모은다 — 「그 면으로 실제로 그리는 글자」(KAN-060 S2).
 *
 * 왜 면마다인가.
 *   전에는 사이트 전체 글자 한 벌을 모든 굵기에 담았다(Gowun Dodum 세 굵기 합 302KB). 그런데 700 으로
 *   그리는 글자는 제목 몇 줄뿐이라, 굵기마다 그리는 글자만 담으면 같은 화면에 242KB 다. 구글에서
 *   받던 Jua · Gaegu 도 같다 — 사이트 전체 글자(1,258자)를 담으면 Jua 187KB 인데, Jua 로 실제로 그리는
 *   글자(352자)만 담으면 78KB 다(카드 KAN-060 「정할 것」 2, 승인 2026-12-06).
 *
 * 어떻게 정하나 — 브라우저가 하는 순서 그대로.
 *   빌드된 지면을 모두 두 화면으로 연다. 글자 덩어리마다 계산된 `font-family` 목록과 `font-weight` 를
 *   읽고, 글자 하나마다 목록을 앞에서부터 본다. 그 이름의 면들 가운데 굵기 맞춤(`matchWeight`)으로
 *   하나를 고르고, 그 면의 **원본** 글자 표에 글자가 있으면 그 면이 그린다. 없으면 다음 이름으로 간다.
 *   어느 면에도 없으면 시스템 글꼴이 그린다 — 그 수는 따로 낸다.
 *
 * 구글에서 받던 면은 원본 글자 표에 더해 **구글이 보내던 글자 범위**(`google-ranges.json`) 안이어야 그린다.
 * 범위 밖 글자는 브라우저가 그 면을 건너뛰었다. 그리고 「시각화가 있는 지면에만 있는 면」(`scope: "viz"`)은
 * 그 지면에서만 굵기 맞춤 후보에 든다 — 지면마다 시각화가 있는지 함께 읽는 까닭이다.
 *
 * 지면을 열어도 안 보이는 글자가 넷 있다. 각각 따로 담는다.
 *   ① 마우스를 올릴 때만 생기는 글(글 지도의 제목 · 키워드) — 글 제목과 시리즈 이름은 Jua 에,
 *      태그는 Gowun Dodum 400 에 담는다(글 지도의 키워드 이름표가 본문 서체를 물려받는다).
 *   ② 시뮬이 누른 뒤에야 그리는 라벨 — 번들 JS 의 글자 **전부**를 Gowun Dodum 세 굵기에 담고, 라틴 밖
 *      글자는 JetBrains Mono · Space Mono 의 보내는 면에도 담는다(KAN-080 의 `collectGlyphs` 가 하던 일이다.
 *      그때 `깜`·`멉`·`옴`·`킴` 이 그렇게 빠졌다). **「지면에 안 나온 글자만」으로 줄이면 틀린다** — 시뮬은
 *      누르면 굵기를 바꾸고(`fontWeight: active ? …`), 지면에서는 코드블록(Code Grid)에만 나온 글자가 시뮬
 *      로그에서는 `--font-code` 로 그려진다. 줄였을 때 `냄`·`뜀`·`○` 가 그렇게 빠졌다(2026-12-07).
 *      전부 담아도 늘어나는 글자는 Gowun 500 이 227자, 나머지 면은 11~57자다.
 *   ③ 숫자 · 기호처럼 값이 바뀌는 글자 — 각 면에 ASCII 출력 문자(0x21~0x7E)를 늘 담는다. 역할표가 허용한
 *      굵기는 그리는 글자가 0 이어도 이것만 담아 보낸다(Gaegu 400 — 아래 `roleFace`).
 *   ④ `layout:verify` 의 깨끗한 자가검사 픽스처 글자 — Gowun Dodum 400 에 담는다. 안 담으면 빠진 글자
 *      검사가 픽스처에서 잡음을 내고, 그러면 「게이트 고장」과 「사이트 결함」이 섞인다(칸 서체의 `FIXTURE_CHARS` 와 같다).
 *
 * 면이 맡는 범위에 드는데 원본에 없는 글자는 `absent` 로 따로 낸다(KAN-060 S5). 브라우저는 그 면을 받아 보고
 * 나서 다음 이름으로 넘어가는데, 다시 구워도 안 바뀌는 원본의 성질이라 빠진 글자 검사가 실패로 세지 않는다.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import yaml from "js-yaml";
import type { Browser } from "playwright";
import { CODE_GRID, FACES, faceId, inGoogleRange, matchWeight, parseFamilies, type SourceId } from "./faces.ts";
import { requiredFaces } from "../../../src/lib/typeRoles.ts";
import { PAGE_FREEZE, PAGE_SETTLE, VIEWPORTS, routesFromDist, serveDist, type Viewport } from "./pages.ts";
import { FIXTURE_TEXT } from "../layout/selftest.ts";

/**
 * 지면 안에서 돈다 — `${font-family}|${font-weight}` 마다 나온 글자를 모은다. `root` 가 있으면 그 요소 아래만 본다.
 * `layout:verify` 의 빠진 글자 검사(S5)도 이것으로 모은다 — 무엇을 「지면의 글자」로 보는지가 굽기와 검사에서
 * 갈리면, 굽기는 안 담고 검사는 찾는 글자가 생겨 깨끗한 지면이 실패한다(또는 그 반대로 조용히 통과한다).
 */
export const pageCharsScript = (root: string | null = null) => `(() => {
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"]);
  const acc = {};
  const scope = document.querySelector("[data-bbangto-viz-style-guide]") ? "viz" : "site";
  const top = ${JSON.stringify(root)} ? document.querySelector(${JSON.stringify(root)}) : document.body;
  if (!top) return {};
  const add = (cs, text) => {
    if (!text) return;
    const k = scope + "\\u0001" + cs.fontFamily + "|" + cs.fontWeight;
    const s = (acc[k] ??= new Set());
    for (const ch of text) s.add(ch);
  };
  const w = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) {
    const p = n.parentElement;
    if (!p || SKIP.has(p.tagName)) continue;
    add(getComputedStyle(p), n.nodeValue);
  }
  // 의사 요소의 content 문자열 — 따옴표 안만 담는다(counter() 는 숫자라 ASCII 로 덮인다).
  for (const el of top.querySelectorAll("*")) {
    for (const ps of ["::before", "::after"]) {
      const cs = getComputedStyle(el, ps);
      const c = cs.content;
      if (!c || c === "none" || c === "normal") continue;
      add(cs, [...c.matchAll(/"((?:[^"\\\\]|\\\\.)*)"/g)].map((m) => m[1].replace(/\\\\(.)/g, "$1")).join(""));
    }
  }
  for (const el of top.querySelectorAll("input, textarea")) add(getComputedStyle(el), (el.placeholder || "") + (el.value || ""));
  return Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, [...v].join("")]));
})()`;

export type Cmaps = Record<SourceId, Set<number>>;
export interface Collected {
  byFace: Record<string, string>;        // 면 id → 글자(정렬)
  absent: Record<string, string>;        // 면 id → 그 면이 맡는 범위인데 원본에 없어 다음 서체로 넘어가는 글자
  system: Record<string, string>;        // 스택(머리 이름) → 어느 면에도 없어 시스템 글꼴이 그리는 글자
  pages: number;                         // 연 경우 수(지면 × 화면)
  failed: string[];                      // 못 연 지면
  grid: string;                          // Code Grid 가 그리는 글자 — `code-glyphs.txt` 에 합친다
  extras: { titles: number; tags: number; runtime: number };
}

const ASCII = Array.from({ length: 0x7e - 0x21 + 1 }, (_, i) => String.fromCodePoint(0x21 + i)).join("");

/** 글 제목 · 시리즈 이름 · 태그. 머리말을 `js-yaml` 로 읽는다. */
function contentStrings(root: string): { titles: string; tags: string } {
  const dir = join(root, "src/content/posts");
  let titles = "", tags = "";
  for (const f of readdirSync(dir)) {
    if (!/\.mdx?$/.test(f)) continue;
    const m = readFileSync(join(dir, f), "utf-8").match(/^---\n([\s\S]*?)\n---/);
    if (!m) continue;
    const fm = (yaml.load(m[1]) ?? {}) as Record<string, unknown>;
    titles += `${fm.title ?? ""}${fm.series ?? ""}`;
    if (Array.isArray(fm.tags)) tags += fm.tags.join("");
  }
  return { titles, tags };
}

/** 번들 JS 의 글자 — 고유 글자만, 공백과 제어 문자는 뺀다. */
function runtimeStrings(dist: string): string {
  let s = "";
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".js")) s += readFileSync(p, "utf-8");
    }
  };
  walk(dist);
  return [...new Set(s)].filter((c) => c.codePointAt(0)! > 0x20).join("");
}

export async function collectByFace(browser: Browser, root: string, cmaps: Cmaps, log: (s: string) => void): Promise<Collected> {
  const dist = join(root, "dist");
  const routes = routesFromDist(dist);
  const srv = await serveDist(dist);
  const stacks = new Map<string, Set<string>>();   // `${viz|site}\u0001${font-family}|${weight}` → 글자
  const failed: string[] = [];
  const jobs = routes.flatMap((r) => (Object.keys(VIEWPORTS) as Viewport[]).map((vp) => ({ r, vp })));
  let next = 0, done = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const { r, vp } = jobs[next++];
      const ctx = await browser.newContext({ viewport: VIEWPORTS[vp], reducedMotion: "reduce" });
      const page = await ctx.newPage();
      try {
        await page.goto(srv.base + r, { waitUntil: "load", timeout: 60_000 });
        await page.evaluate(PAGE_FREEZE);
        await page.evaluate(PAGE_SETTLE);
        const got = (await page.evaluate(pageCharsScript())) as Record<string, string>;
        for (const [k, v] of Object.entries(got)) {
          const s = stacks.get(k) ?? new Set<string>();
          for (const ch of v) s.add(ch);
          stacks.set(k, s);
        }
      } catch (e) {
        failed.push(`${r}@${vp}: ${String((e as Error).message ?? e).split("\n")[0]}`);
      } finally {
        await ctx.close();
      }
      if (++done % 25 === 0 || done === jobs.length) log(`글자 모으기 ${done}/${jobs.length}`);
    }
  };
  try {
    await Promise.all(Array.from({ length: 4 }, worker));
  } finally {
    await srv.close();
  }

  // 지면 종류(시각화 있음/없음)마다 가족 → 있는 굵기.
  const familyWeights = (viz: boolean) => {
    const m = new Map<string, number[]>();
    for (const f of FACES) if (!f.scope || (f.scope === "viz" && viz)) m.set(f.family, [...(m.get(f.family) ?? []), f.weight]);
    return m;
  };
  const byFamilyOf = { viz: familyWeights(true), site: familyWeights(false) };
  const faceOf = new Map(FACES.map((f) => [faceId(f), f]));
  const covers = (id: string, ch: string) => {
    const f = faceOf.get(id)!;
    const cp = ch.codePointAt(0)!;
    return !f.exclude?.includes(ch) && cmaps[f.source].has(cp) && inGoogleRange(id, cp);
  };
  // 코드 칸 서체가 그리는 글자 — `code_grid.py` 가 두 원본에서 담는 라틴 밖 글자다.
  const gridCovers = (ch: string) => ch.codePointAt(0)! > 0x7f && (cmaps.jbm.has(ch.codePointAt(0)!) || cmaps.gowun.has(ch.codePointAt(0)!));

  const byFace = new Map<string, Set<string>>(FACES.map((f) => [faceId(f), new Set<string>()]));
  const grid = new Set<string>();
  // 면이 맡는 범위(구글 범위 · exclude)에는 드는데 원본 글자 표에 없는 글자. 브라우저도 그 면을 받아 보고 나서
  // 다음 이름으로 넘어간다. 다시 구워도 안 바뀌므로 빠진 글자 검사(layout:verify)는 이것을 실패로 세지 않는다.
  const absent = new Map<string, Set<string>>();
  const markAbsent = (id: string, ch: string) => (absent.get(id) ?? absent.set(id, new Set()).get(id)!).add(ch);
  const inRange = (id: string, ch: string) => !faceOf.get(id)!.exclude?.includes(ch) && inGoogleRange(id, ch.codePointAt(0)!);
  const system = new Map<string, Set<string>>();
  const resolve = (scope: "viz" | "site", familyCss: string, weight: number, ch: string) => {
    if (ch.codePointAt(0)! < 0x20) return;           // 줄바꿈 · 탭은 글자가 아니다
    const fams = parseFamilies(familyCss);
    for (const fam of fams) {
      if (fam === CODE_GRID) {
        if (gridCovers(ch)) { grid.add(ch); return; }
        if (ch.codePointAt(0)! > 0x7f) markAbsent(`${CODE_GRID}@400`, ch);
        continue;
      }
      const ws = byFamilyOf[scope].get(fam);
      if (!ws) continue;                               // 시스템 이름(sans-serif 등) — 끝까지 가면 시스템이 그린다
      const id = `${fam}@${matchWeight(ws, weight)}`;
      if (covers(id, ch)) { byFace.get(id)!.add(ch); return; }
      if (inRange(id, ch)) markAbsent(id, ch);
    }
    const head = fams[0] ?? "?";
    (system.get(head) ?? system.set(head, new Set()).get(head)!).add(ch);
  };
  for (const [k, chars] of stacks) {
    const [scope, rest] = k.split("\u0001") as ["viz" | "site", string];
    const [fam, w] = [rest.slice(0, rest.lastIndexOf("|")), Number(rest.slice(rest.lastIndexOf("|") + 1))];
    for (const ch of chars) resolve(scope, fam, w, ch);
  }

  // 지면을 열어도 안 보이는 글자(머리주석 ①②③).
  const { titles, tags } = contentStrings(root);
  const runtime = runtimeStrings(dist);
  const addTo = (id: string, text: string) => { for (const ch of text) if (covers(id, ch)) byFace.get(id)!.add(ch); };
  addTo("Jua@400", titles);
  addTo("Gowun Dodum@400", tags);
  // `layout:verify` 의 깨끗한 픽스처 글자 — 지면에 없는 글자라 안 담으면 빠진 글자 검사가 픽스처에서 잡음을 낸다.
  addTo("Gowun Dodum@400", FIXTURE_TEXT);
  for (const w of [400, 500, 700]) addTo(`Gowun Dodum@${w}`, runtime);
  const beyondAscii = [...runtime].filter((ch) => ch.codePointAt(0)! > 0x7e).join("");
  const allowed = requiredFaces();
  for (const f of FACES) {
    // 역할표(src/lib/typeRoles.ts)가 허용한 굵기는 지면에 그리는 글자가 없어도 보낸다 — 카드 목표가
    // 「서체와 굵기는 지금 그대로」이고, `type:verify` 가 허용한 굵기마다 면이 실재하는지 본다.
    // 지금 이 경우는 Gaegu 400 하나다(꾸밈 부품이 전부 700 을 쓴다). 쓰지 않는 면은 브라우저가 안 받으므로
    // 지면의 글꼴 바이트는 늘지 않는다. 역할표 밖의 면(시각화 지면의 JetBrains Mono 700)은 그리는 글자가
    // 없으면 보내지 않는다.
    const roleFace = !f.scope && allowed.get(f.family)?.has(f.weight);
    if (!byFace.get(faceId(f))!.size && !roleFace) continue;  // 보내지 않는 면에는 안 담는다
    if (f.family === "JetBrains Mono" || f.family === "Space Mono") addTo(faceId(f), beyondAscii);
    addTo(faceId(f), ASCII);
  }

  const sorted = (s: Set<string>) => [...s].sort().join("");
  return {
    byFace: Object.fromEntries([...byFace].map(([k, v]) => [k, sorted(v)])),
    absent: Object.fromEntries([...absent].map(([k, v]) => [k, sorted(v)])),
    system: Object.fromEntries([...system].map(([k, v]) => [k, sorted(v)])),
    grid: sorted(grid),
    pages: jobs.length,
    failed,
    extras: { titles: [...new Set(titles)].length, tags: [...new Set(tags)].length, runtime: [...runtime].length },
  };
}
