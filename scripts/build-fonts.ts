#!/usr/bin/env bun
/**
 * build-fonts — Gowun Dodum 의 굵기 단을 굽고 **사이트가 쓰는 글자로** 서브셋해 자체 호스팅한다.
 *
 * 왜 필요한가.
 *   `DESIGN_CONCEPT.md` §5 는 h2·h3 에 `Gowun Dodum 700` 을 규정하는데 **그 웨이트가 없다.**
 *   배포본은 400 한 종이고 업스트림에도 다른 굵기가 없다(소스가 단일 마스터 하나다).
 *   그래서 화면의 굵은 글자는 전부 **브라우저 합성**이었고, `font-synthesis` 선언이 0건이라
 *   막을 것도 없었다. 합성 볼드는 `getComputedStyle` 의 `font-weight` 가 700 으로 같게 나오므로
 *   **어떤 자동 검사도 못 본다** — 눈으로만 보이는 종류의 결함이다(`verify-tokens` 와 같은 자리).
 *
 *   OFL 에 Reserved Font Name 선언이 없어 개작이 열려 있다. 굽는 것이 유일한 길이다.
 *
 * 왜 자체 호스팅인가 — 서브셋을 우리가 정할 수 있어서다.
 *   구글은 글자 빈도 구간으로 미리 쪼갠 서브셋을 주는데, 자체 호스팅이면 **빌드된 지면이 실제로
 *   쓰는 글자만** 한 벌로 굽는다. 400 한 벌만 봐도 그쪽이 더 싸다(글 한 편 111.7KB → 전 사이트
 *   85.2KB, 한 번 받고 영구 캐시). 근거는 `UI_CONSISTENCY_AUDIT.md` §7-7.
 *
 * 순서가 규약이다 — **`astro build` 뒤에 온다.**
 *   글자 수집이 `dist/**\/*.html` 을 입력으로 받기 때문이다. `dist/` 가 없으면 여기서 끝낸다.
 *   빌드는 이 스크립트에 의존하지 않으므로(폰트 파일이 없어도 46쪽이 그대로 나온다) 순환이 없다.
 *
 * 코드블록 보조 서체 「Code Grid」도 여기서 굽는다 — `scripts/lib/fonts/code_grid.py`.
 *   구글 JetBrains Mono 에 상자 선·화살표·한글이 없어 그 글자가 고정폭이 아닌 본문 서체로
 *   떨어지고, 그래서 코드블록의 도식이 한 줄도 안 맞았다. 라틴 밖 글자를 칸에 맞춰 다시 앉힌
 *   보조 서체를 `<pre>` 안에 실제로 나온 글자로만 서브셋한다. 근거는 그 파일 머리주석.
 *
 * 굽는 함정 셋과 그 자가검사는 `scripts/lib/fonts/bake.py` 에 있다 — 셋째(stroke 전 winding
 * 정규화)가 **조용히 지나가는** 종류라 면적으로 잡는다. 이 진입점은 규약만 진다.
 *
 * 예비 서체의 크기도 여기서 맞춘다 — `scripts/lib/fonts/fallback.py` (KAN-060 S6).
 *   진짜 서체가 오기 전에 그리는 시스템 글꼴을 진짜 서체의 폭과 높이에 맞춘 `@font-face` 를 `fonts.css` 의
 *   따로 표시한 칸에 쓰고, 입력과 결과를 `scripts/fonts-fallback.json` 에 남긴다. 값은 담은 글자로 재므로
 *   글자를 모은 뒤에 온다. 계산식은 그 파일 머리주석.
 *
 * 사용:
 *   bun run build && bun run fonts:build
 *   bun scripts/build-fonts.ts --check    # 굽지 않고 준비 상태만 본다
 *
 * 문제가 있으면 종료코드 1.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURE_CHARS } from "./lib/layout/selftest.ts";
import {
  FACES, FALLBACK_FACES, FALLBACK_SYSTEMS, SOURCES, faceId, fileOfFace, originalFaces, servedFiles, type ServedFile,
} from "./lib/fonts/faces.ts";
import { collectByFace, type Cmaps } from "./lib/fonts/collect.ts";

const ROOT = process.cwd();
const args = new Set(process.argv.slice(2));
const CHECK_ONLY = args.has("--check");
/** 글자를 면마다 모으기만 하고 굽지 않는다 — 모은 목록을 견줄 때 쓴다. */
const COLLECT_ONLY = args.has("--collect-only");

/** 작업 자리. 받아 온 원본과 구운 중간물이 여기 산다 — `.gitignore` 대상이다. */
const WORK = join(ROOT, ".fonts-build");
const VENV = join(WORK, "venv");
const PY = join(VENV, "bin", "python");
const SRC_TTF = join(WORK, SOURCES.gowun.file);
const OUT_DIR = join(ROOT, "public/fonts");

/**
 * 원본은 업스트림에서 받는다(Gowun Dodum 만 7.2MB 라 레포에 안 넣는다). 주소와 **sha256** 은
 * `scripts/lib/fonts/faces.ts` 의 `SOURCES` 한 표에 있다 — 값이 어긋나면 업스트림이 바뀐 것이므로
 * **먼저 무엇이 바뀌었는지 보고** 그 표를 고친다.
 */

/** 코드블록 보조 서체의 라틴 칸 원본. 변수 서체 한 벌에서 400 을 인스턴스로 뽑는다. */
const JBM_TTF = join(WORK, SOURCES.jbm.file);
const CODE_OUT = join(OUT_DIR, "code-grid-400.woff2");

/** 파이썬 의존. 굽기는 `skia-pathops`, 서브셋·woff2 는 `fonttools[woff]` 다. */
const PY_DEPS = ["fonttools[woff]==4.64.0", "skia-pathops==0.9.2"];

/** 구울 단. 400 은 원본을 서브셋만 하고, 500·700 은 아웃라인을 확장해 만든다. */
const WEIGHTS = [400, 500, 700] as const;
const outFor = (w: number) => join(OUT_DIR, `gowun-dodum-${w}.woff2`);

const failures: string[] = [];
const notes: string[] = [];

const sh = (cmd: string, argv: string[]) =>
  execFileSync(cmd, argv, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] }).toString();

// ── ① 파이썬 환경. 없으면 만들고, 있으면 그대로 쓴다(멱등).
function ensureVenv(): boolean {
  if (!existsSync(PY)) {
    mkdirSync(WORK, { recursive: true });
    try {
      sh("python3", ["-m", "venv", VENV]);
    } catch (e) {
      failures.push(`파이썬 가상환경을 못 만들었다 — python3 -m venv 가 필요하다: ${String(e).slice(0, 120)}`);
      return false;
    }
  }
  try {
    sh(PY, ["-c", "import fontTools, pathops, brotli"]);
    notes.push("파이썬 의존: 이미 서 있다");
  } catch {
    try {
      sh(join(VENV, "bin", "pip"), ["install", "--quiet", ...PY_DEPS]);
      notes.push(`파이썬 의존을 설치했다 — ${PY_DEPS.join(" · ")}`);
    } catch (e) {
      failures.push(`파이썬 의존 설치 실패(네트워크가 필요하다) — ${PY_DEPS.join(" · ")}: ${String(e).slice(0, 160)}`);
      return false;
    }
  }
  return true;
}

// ── ② 원본. 받아서 지문을 대조한다.
function fetchPinned(file: string, url: string, sha: string, label: string): boolean {
  if (!existsSync(file)) {
    try {
      sh("curl", ["-sSL", "-o", file, url]);
    } catch (e) {
      failures.push(`${label} 원본을 못 받았다 — ${url}: ${String(e).slice(0, 120)}`);
      return false;
    }
  }
  const got = createHash("sha256").update(readFileSync(file)).digest("hex");
  if (got !== sha) {
    failures.push(
      `${label} 원본의 sha256 이 다르다 — 박아 둔 값 ${sha.slice(0, 16)}… , 받은 값 ${got.slice(0, 16)}… . ` +
      `업스트림이 바뀐 것이므로 무엇이 바뀌었는지 먼저 보고 상수를 고친다.`,
    );
    return false;
  }
  notes.push(`${label} 원본 — ${(statSync(file).size / 1024).toFixed(0)} KB (sha256 대조 통과)`);
  return true;
}

function ensureSource(): boolean {
  let ok = true;
  for (const [id, src] of Object.entries(SOURCES)) ok = fetchPinned(join(WORK, src.file), src.url, src.sha256, id) && ok;
  return ok;
}

// ── ②-1 면마다 그리는 글자(KAN-060 S2). 지면을 브라우저로 열어 모은다 — 방법은 `lib/fonts/collect.ts`.
const GLYPH_DIR = join(WORK, "glyphs");
const glyphFileFor = (id: string) => join(GLYPH_DIR, `${id.replace(/ /g, "-").replace("@", "-")}.txt`);
let gridSeen = "";   // 지면을 열어 보니 Code Grid 가 그리는 글자 — ④ 가 `<pre>` 에서 모은 것과 합친다
let absentByFace: Record<string, string> = {};   // 면이 맡는 범위인데 원본에 없는 글자 — 담은 글자 표에 함께 적는다

async function collectFaces(): Promise<Record<string, string> | null> {
  if (!existsSync(join(ROOT, "dist", "index.html"))) {
    failures.push("dist/ 가 없다 — 글자 모으기가 빌드된 지면을 연다. `bun run build` 를 먼저 돌려라.");
    return null;
  }
  const paths = Object.fromEntries(Object.entries(SOURCES).map(([id, s]) => [id, join(WORK, s.file)]));
  const raw = JSON.parse(sh(PY, [join(ROOT, "scripts/lib/fonts/cmap.py"), JSON.stringify(paths)]).trim().split("\n").at(-1)!);
  const cmaps = Object.fromEntries(Object.entries(raw).map(([id, cps]) => [id, new Set(cps as number[])])) as Cmaps;
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  const t0 = Date.now();
  try {
    const got = await collectByFace(browser, ROOT, cmaps, (m) => console.error(`  … ${m}`));
    for (const f of got.failed) failures.push(`글자 모으기 — 지면을 못 열었다: ${f}`);
    mkdirSync(GLYPH_DIR, { recursive: true });
    for (const [id, chars] of Object.entries(got.byFace)) writeFileSync(glyphFileFor(id), chars, "utf-8");
    writeFileSync(join(GLYPH_DIR, "system.json"), JSON.stringify(got.system, null, 1), "utf-8");
    writeFileSync(join(GLYPH_DIR, "code-grid-seen.txt"), got.grid, "utf-8");
    gridSeen = got.grid;
    absentByFace = got.absent;
    writeFileSync(join(GLYPH_DIR, "absent.json"), JSON.stringify(got.absent, null, 1), "utf-8");
    const count = (s: string) => [...s].length;
    notes.push(
      `면마다 글자 — 지면 ${got.pages / 2} × 두 화면 · ${((Date.now() - t0) / 1000).toFixed(0)}s · ` +
      FACES.map((f) => `${f.family} ${f.weight} ${count(got.byFace[faceId(f)])}자`).join(" · "),
    );
    notes.push(
      `면에 없어 시스템 글꼴이 그리는 글자 — ` +
      (Object.entries(got.system).map(([k, v]) => `${k} 스택 ${count(v)}자`).join(" · ") || "없음") +
      ` (목록 .fonts-build/glyphs/system.json)`,
    );
    notes.push(`지면 밖에서 더한 글자 — 제목·시리즈 ${got.extras.titles}자 · 태그 ${got.extras.tags}자 · 번들 JS 글자 ${got.extras.runtime}자`);
    notes.push(
      `면이 맡는 범위인데 원본에 없는 글자 — ` +
      (Object.entries(got.absent).map(([k, v]) => `${k} ${count(v)}자`).join(" · ") || "없음") +
      ` (목록 .fonts-build/glyphs/absent.json)`,
    );
    return got.byFace;
  } finally {
    await browser.close();
  }
}

// ── ③ 태그를 걷어 내는 정규식 — 코드블록 글자 모으기가 쓴다.
//    (본문 서체 글자를 HTML · 번들 JS 에서 모으던 `collectGlyphs` 는 KAN-060 에서 면마다 모으는
//    `collectFaces` 로 바뀌었다. 번들 JS 문자열은 그쪽이 그대로 담는다.)
const TAG = /<(script|style)[\s\S]*?<\/\1>|<[^>]+>/g;
const ENTITY = /&(#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);/g;

// ── ④ 코드블록이 쓰는 글자. `<pre>` 안만 모은다 — 보조 서체는 거기서만 쓰인다.
const PRE = /<pre\b[^>]*>([\s\S]*?)<\/pre>/g;

function collectCodeGlyphs(): string | null {
  const chars = new Set<string>();
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".html")) {
        for (const m of readFileSync(p, "utf-8").matchAll(PRE)) {
          for (const ch of m[1].replace(TAG, "").replace(ENTITY, " ")) if (ch.codePointAt(0)! > 0x7f) chars.add(ch);
        }
      }
    }
  };
  walk(join(ROOT, "dist"));
  // `layout:verify` 자가검사 픽스처의 글자는 늘 담는다 — 글이 바뀌어 그 글자가 빠지면
  // 깨끗한 픽스처가 칸을 벗어나 게이트가 잡음으로 실패한다.
  for (const ch of FIXTURE_CHARS) if (ch.codePointAt(0)! > 0x7f) chars.add(ch);
  // 지면을 열어 Code Grid 로 그린다고 확인한 글자도 담는다 — `<pre>` 정규식이 못 보는 자리
  // (의사 요소 · 시뮬이 그린 코드 칸)가 있으면 여기서 들어온다.
  const fromPages = [...gridSeen].filter((ch) => !chars.has(ch));
  for (const ch of fromPages) chars.add(ch);
  const file = join(WORK, "code-glyphs.txt");
  writeFileSync(file, [...chars].sort().join(""), "utf-8");
  const hangul = [...chars].filter((c) => c >= "가" && c <= "힣").length;
  notes.push(`코드블록 글자 — 라틴 밖 고유 ${chars.size}자(완성형 한글 ${hangul}) · 지면을 열어서만 찾은 글자 ${fromPages.length}자${fromPages.length ? ` ${fromPages.join("")}` : ""}`);
  return file;
}

// ── ⑤ 구글에서 받던 면을 직접 보낸다(KAN-060 S3). Gowun Dodum 밖의 면 — 원본을 그 면의 글자로 자른다.
//    파일 · `@font-face` · 담은 글자 표(`scripts/fonts-coverage.json`)를 한 번에 쓴다. 셋이 따로 움직이면
//    `@font-face` 가 없는 파일을 가리키거나, 빠진 글자 검사가 실제 파일과 다른 표를 읽는다.
const COVERAGE = join(ROOT, "scripts/fonts-coverage.json");
const FONTS_CSS = join(ROOT, "src/styles/fonts.css");
// 시각화가 있는 지면에만 있던 면(`scope: "viz"`)의 `@font-face`. 시각화 부품(VizFigure)이 들여와서
// 그 지면의 CSS 에만 실린다 — 패키지가 넣던 구글 `@import` 자리를 대신한다.
const FONTS_VIZ_CSS = join(ROOT, "src/styles/fonts-viz.css");
const CSS_START = "/* ── 여기부터 `bun run fonts:build` 가 쓴다. 손으로 고치지 않는다 (KAN-060) — 면 표는 scripts/lib/fonts/faces.ts ── */";
const CSS_END = "/* ── fonts:build 가 쓰는 칸 끝 ── */";

/** 파일 하나가 담을 글자 — 그 파일이 맡은 굵기들의 글자를 합친다(가변 파일은 굵기 여럿을 맡는다). */
const charsOfFile = (sf: ServedFile, byFace: Record<string, string>) =>
  [...new Set(sf.rules.flatMap((r) => [...(byFace[`${sf.family}@${r.weight}`] ?? "")]))].sort().join("");

function bakeServedFaces(byFace: Record<string, string>) {
  const files = servedFiles();
  const live = files.filter((sf) => charsOfFile(sf, byFace).length);
  // 그리는 글자가 0 인 파일은 보내지 않는다. 표에 없는 옛 파일(이름이 바뀐 것 포함)도 지운다 —
  // 남겨 두면 public/ 에 실려 배포되고, 어느 `@font-face` 도 안 가리키는 파일이 쌓인다.
  const keep = new Set([...WEIGHTS.map((w) => `gowun-dodum-${w}.woff2`), "code-grid-400.woff2", ...live.map((sf) => `${sf.name}.woff2`)]);
  for (const f of readdirSync(OUT_DIR)) if (f.endsWith(".woff2") && !keep.has(f)) {
    rmSync(join(OUT_DIR, f));
    notes.push(`${f} — 보내는 파일 표에 없어 지웠다`);
  }
  mkdirSync(GLYPH_DIR, { recursive: true });
  const jobs = live.map((sf) => {
    const glyphFile = join(GLYPH_DIR, `file-${sf.name}.txt`);
    writeFileSync(glyphFile, charsOfFile(sf, byFace), "utf-8");
    return {
      id: sf.name,
      src: join(WORK, SOURCES[sf.source].file),
      glyph_file: glyphFile,
      out: join(OUT_DIR, `${sf.name}.woff2`),
      ...(sf.axis ? { axis: sf.axis } : {}),
    };
  });
  try {
    const out = sh(PY, [join(ROOT, "scripts/lib/fonts/subset_faces.py"), JSON.stringify({ work: WORK, faces: jobs })]);
    const report = JSON.parse(out.trim().split("\n").at(-1)!);
    failures.push(...(report.failures ?? []));
    notes.push(`직접 보내는 파일 — ${(report.faces ?? []).map((r: { id: string; bytes: number; glyphs: number }) =>
      `${r.id} ${r.glyphs}자 ${(r.bytes / 1024).toFixed(1)}KB`).join(" · ")}`);
  } catch (e) {
    failures.push(`면 자르기가 죽었다 — ${String(e).slice(0, 400)}`);
  }

  // 규칙마다 하나씩 — 가변 파일 하나를 굵기 여럿이 가리킨다. 규칙이 그 굵기로 그리는 글자가 없으면 안 쓴다
  // (예: 시각화 지면에서 JetBrains Mono 700 으로 그리는 글자가 하나도 없게 되면 그 규칙은 빠진다).
  const faceCss = (scope?: string) => live.flatMap((sf) => sf.rules
    .filter((r) => r.scope === scope && (byFace[`${sf.family}@${r.weight}`] ?? "").length)
    .map((r) =>
      `@font-face {\n  font-family: "${sf.family}";\n  font-style: normal;\n  font-weight: ${r.weight};\n  font-display: swap;\n  src: url("/fonts/${sf.name}.woff2") format("woff2");\n}`,
    )).join("\n");
  const vizCss =
    `/* \`bun run fonts:build\` 가 쓴다. 손으로 고치지 않는다 (KAN-060) — 파일 표는 scripts/lib/fonts/faces.ts 의 scope: "viz".\n` +
    `   시각화가 있는 지면에만 있던 면이다. 시각화 부품이 들여와서 그 지면의 CSS 에만 실린다. */\n` +
    `${faceCss("viz")}\n`;
  if (!existsSync(FONTS_VIZ_CSS) || readFileSync(FONTS_VIZ_CSS, "utf-8") !== vizCss) writeFileSync(FONTS_VIZ_CSS, vizCss, "utf-8");
  writeCssBlock(CSS_START, CSS_END, faceCss(undefined));
}

/**
 * 담은 글자 표. `chars` 는 그 면으로 그리는 글자(파일 하나를 굵기 여럿이 나눠 쓰면 파일에는 그 합이 든다),
 * `absent` 는 그 면이 맡는 범위인데 원본에 없어 다음 서체로 넘어가는 글자다. 빠진 글자 검사(layout:verify)는
 * 파일에 없고 `absent` 에도 없는 글자만 실패로 센다 — 그런 글자는 다시 구우면 담긴다.
 */
function writeCoverage(byFace: Record<string, string>) {
  const faces: Record<string, { file: string; bytes: number; scope?: string; chars: string; absent?: string }> = {};
  const absentOf = (id: string) => (absentByFace[id] ? { absent: absentByFace[id] } : {});
  for (const f of FACES) {
    const chars = byFace[faceId(f)] ?? "";
    const sf = f.family === "Gowun Dodum" ? { name: `gowun-dodum-${f.weight}` } : fileOfFace(f);
    const file = sf && join(OUT_DIR, `${sf.name}.woff2`);
    if (chars && file && existsSync(file)) faces[faceId(f)] = { file: `/fonts/${sf!.name}.woff2`, bytes: statSync(file).size, ...(f.scope ? { scope: f.scope } : {}), chars, ...absentOf(faceId(f)) };
  }
  const grid = join(WORK, "code-glyphs.txt");
  if (existsSync(grid) && existsSync(CODE_OUT)) {
    faces["Code Grid@400"] = { file: "/fonts/code-grid-400.woff2", bytes: statSync(CODE_OUT).size, chars: readFileSync(grid, "utf-8"), ...absentOf("Code Grid@400") };
  }
  const doc = {
    "//": "bun run fonts:build 가 쓴다. 면마다 담은 글자 — 빠진 글자 검사(layout:verify)가 읽는다. 손으로 고치지 않는다.",
    faces,
  };
  writeFileSync(COVERAGE, JSON.stringify(doc, null, 2) + "\n", "utf-8");
  notes.push(`담은 글자 표 — ${COVERAGE.replace(ROOT + "/", "")} (면 ${Object.keys(faces).length}개)`);
}

const FALLBACK_JSON = join(ROOT, "scripts/fonts-fallback.json");
const FB_START = "/* ── 예비 서체 — `bun run fonts:build` 가 쓴다. 손으로 고치지 않는다 (KAN-060 S6) — 계산식은 scripts/lib/fonts/fallback.py, 입력과 결과는 scripts/fonts-fallback.json ── */";
const FB_END = "/* ── 예비 서체 칸 끝 ── */";

/** `fonts.css` 의 표시한 칸을 갈아 끼운다. 칸이 없으면 끝에 붙인다. */
function writeCssBlock(start: string, end: string, body: string) {
  const block = `${start}\n${body}\n${end}`;
  const cur = readFileSync(FONTS_CSS, "utf-8");
  const at = cur.indexOf(start), stop = cur.indexOf(end);
  const next = at >= 0 && stop > at ? cur.slice(0, at) + block + cur.slice(stop + end.length) : `${cur.trimEnd()}\n\n${block}\n`;
  if (next !== cur) writeFileSync(FONTS_CSS, next, "utf-8");
}

/** fontconfig 로 시스템 서체 파일을 전체 이름으로 찾는다. 없거나(맥 · 윈도) fontconfig 가 없으면 null. */
function locateSystemFont(fullName: string): { file: string; index: number } | null {
  try {
    const out = sh("fc-list", ["-f", "%{file}|%{index}\n", `:fullname=${fullName}`]).trim().split("\n")[0];
    if (!out) return null;
    const [file, index] = out.split("|");
    return existsSync(file) ? { file, index: Number(index) || 0 } : null;
  } catch {
    return null;
  }
}

type FallbackPart = { part: string; range: string; chars: number; size_adjust: number; ascent: number; descent: number; line_gap: number };
type FallbackRule = { family: string; of: string; system: string; local: string[]; parts: FallbackPart[] };

/**
 * 예비 서체의 크기를 맞춘다. 빼는 글자는 그 서체 **모든 굵기**의 `exclude` 와 `absent` 다 — 진짜 서체에
 * 없는 글자는 다 온 뒤에도 다음 이름으로 넘어가므로, 예비 서체가 맡으면 다 온 뒤의 화면이 바뀐다.
 * 계산이 실패하면 `fonts.css` 의 예비 서체 칸을 건드리지 않는다(지난 값이 남는다).
 */
function fitFallbacks(byFace: Record<string, string>) {
  const originals = new Map(originalFaces().map((f) => [`${f.family}@${f.weight}`, f.file]));
  const faces = FALLBACK_FACES.map((f) => ({
    family: f.family,
    src: join(WORK, originals.get(f.from)!),
    chars: byFace[f.from] ?? "",
    skip: [...new Set(FACES.filter((x) => x.family === f.family).flatMap((x) => [...(x.exclude ?? ""), ...(absentByFace[faceId(x)] ?? "")]))].join(""),
  }));
  const systems = FALLBACK_SYSTEMS.map((s) => {
    const at = locateSystemFont(s.fullName);
    return { id: s.id, parts: [...s.parts], local: [...s.local], full_name: s.fullName, ...(at ? { file: at.file, index: at.index } : {}) };
  });
  const stored = existsSync(FALLBACK_JSON) ? JSON.parse(readFileSync(FALLBACK_JSON, "utf-8")) : null;
  let report: { systems: Record<string, unknown>; rules: FallbackRule[]; failures: string[]; notes: string[] };
  try {
    const out = sh(PY, [join(ROOT, "scripts/lib/fonts/fallback.py"), JSON.stringify({ faces, systems, stored })]);
    report = JSON.parse(out.trim().split("\n").at(-1)!);
  } catch (e) {
    failures.push(`예비 서체 계산이 죽었다 — ${String(e).slice(0, 400)}`);
    return;
  }
  notes.push(...report.notes.map((n) => `예비 서체 ${n}`));
  if (report.failures.length) {
    failures.push(...report.failures);
    return;
  }
  const css = report.rules.flatMap((r) => r.parts.map((p) =>
    `@font-face {\n  font-family: "${r.family}";\n  src: ${r.local.map((n) => `local("${n}")`).join(", ")};\n` +
    `  unicode-range: ${p.range};\n  size-adjust: ${p.size_adjust}%;\n  ascent-override: ${p.ascent}%;\n` +
    `  descent-override: ${p.descent}%;\n  line-gap-override: ${p.line_gap}%;\n}`,
  )).join("\n");
  writeCssBlock(FB_START, FB_END, css);
  const doc = {
    "//": "bun run fonts:build 가 쓴다. 예비 서체의 입력(시스템 서체의 폭)과 결과 — 계산식은 scripts/lib/fonts/fallback.py. 손으로 고치지 않는다. 시스템 서체가 없는 머신에서는 여기 적힌 폭을 그대로 쓴다.",
    systems: report.systems,
    rules: report.rules,
  };
  const text = JSON.stringify(doc, null, 2) + "\n";
  if (!existsSync(FALLBACK_JSON) || readFileSync(FALLBACK_JSON, "utf-8") !== text) writeFileSync(FALLBACK_JSON, text, "utf-8");
}

/**
 * 보내는 서체 파일마다 라이선스 문구(이름 표 13번)가 있는지 본다. 원본 다섯 서체가 모두 OFL 이고, OFL 은
 * 사본마다 라이선스를 함께 두라고 한다. 서브셋 도구의 기본값이 이 줄을 버려서 Gowun Dodum 세 파일에
 * KAN-080 부터 빠져 있었는데, 화면도 빌드도 그대로라 아무것도 그것을 알려 주지 않았다(KAN-060 S7).
 */
function checkLicenses() {
  const files = readdirSync(OUT_DIR).filter((n) => n.endsWith(".woff2")).sort();
  const script =
    "import sys\nfrom fontTools.ttLib import TTFont\n" +
    "for p in sys.argv[1:]:\n    print(p, any(r.nameID == 13 for r in TTFont(p, lazy=True)['name'].names))";
  const out = sh(PY, ["-c", script, ...files.map((n) => join(OUT_DIR, n))]);
  const missing = out.trim().split("\n").filter((l) => l.endsWith(" False")).map((l) => l.split(" ")[0].replace(ROOT + "/", ""));
  if (missing.length) failures.push(`라이선스 문구(이름 표 13번)가 없는 서체 파일 — ${missing.join(" · ")}. 서브셋에 --name-IDs=* 를 넘겨라.`);
  else notes.push(`라이선스 문구 — 보내는 파일 ${files.length}개 모두 있음`);
}

// ── 실행.
mkdirSync(OUT_DIR, { recursive: true });
const ready = ensureVenv() && ensureSource();
const byFace = ready && !CHECK_ONLY ? await collectFaces() : null;

if (ready && byFace && !COLLECT_ONLY) {
  const cfg = {
    src: SRC_TTF, work: WORK,
    weights: [...WEIGHTS],
    glyph_files: Object.fromEntries(WEIGHTS.map((w) => [String(w), glyphFileFor(`Gowun Dodum@${w}`)])),
    out: Object.fromEntries(WEIGHTS.map((w) => [String(w), outFor(w)])),
  };
  try {
    const out = sh(PY, [join(ROOT, "scripts/lib/fonts/bake.py"), JSON.stringify(cfg)]);
    const report = JSON.parse(out.trim().split("\n").at(-1)!);
    failures.push(...(report.failures ?? []));
    for (const w of report.weights ?? []) {
      const size = existsSync(outFor(w.weight)) ? (statSync(outFor(w.weight)).size / 1024).toFixed(1) : "?";
      notes.push(
        w.baked
          ? `${w.weight} — 구웠다: 글리프 ${w.glyphs}개 · 실패 ${w.failed} · ${w.seconds}s · ` +
            `면적 +${((w.area_gain ?? 0) * 100).toFixed(0)}%(속 빔 자가검사) · 서브셋 ${size} KB`
          : `${w.weight} — 원본을 서브셋만 했다: ${size} KB`,
      );
    }
  } catch (e) {
    failures.push(`굽기가 죽었다 — ${String(e).slice(0, 400)}`);
  }

  bakeServedFaces(byFace);

  const codeGlyphs = collectCodeGlyphs();
  if (codeGlyphs) {
    const codeCfg = { jbm: JBM_TTF, gowun: SRC_TTF, glyph_file: codeGlyphs, work: WORK, out: CODE_OUT };
    try {
      const out = sh(PY, [join(ROOT, "scripts/lib/fonts/code_grid.py"), JSON.stringify(codeCfg)]);
      const report = JSON.parse(out.trim().split("\n").at(-1)!);
      failures.push(...(report.failures ?? []));
      const g = report.glyphs ?? {};
      const size = existsSync(CODE_OUT) ? (statSync(CODE_OUT).size / 1024).toFixed(1) : "?";
      notes.push(
        `Code Grid 400 — 글자 ${g.total ?? 0}개(JetBrains Mono ${g.jbm ?? 0} · 본문 서체를 칸에 앉힘 ${g.gowun ?? 0}) · ${size} KB`,
      );
      if (g.missing) notes.push(`Code Grid 가 못 그리는 글자(두 원본 모두에 없다) — ${g.missing}`);
    } catch (e) {
      failures.push(`코드 칸 서체 굽기가 죽었다 — ${String(e).slice(0, 400)}`);
    }
  }
  writeCoverage(byFace);
  fitFallbacks(byFace);
  checkLicenses();
}

console.log(`빵토 서체 파이프라인 — 출력 ${OUT_DIR.replace(ROOT + "/", "")}`);
for (const n of notes) console.log(`  · ${n}`);

if (failures.length) {
  console.error("\n✗ 서체 굽기 실패.");
  for (const f of failures) console.error(`  ${f}`);
  console.error(
    "\n  고치는 법: dist/ 가 없으면 `bun run build` 를 먼저 돌려라. 면적 자가검사가 걸렸으면\n" +
    "  scripts/lib/fonts/bake.py 의 `outline()` 에서 stroke 전 winding 정규화가 빠진 것이다 —\n" +
    "  그 상태는 「실패 0」으로 끝나고 잉크 총량도 늘어서, 면적 말고는 아무것도 안 잡는다.\n" +
    "  sha256 이 어긋났으면 업스트림 원본이 바뀐 것이니 무엇이 바뀌었는지 먼저 보고 상수를 고친다.",
  );
  process.exit(1);
}
console.log(
  CHECK_ONLY ? "\n✓ 준비 상태 이상 없음(굽지 않았다)."
  : COLLECT_ONLY ? "\n✓ 면마다 글자를 모았다(굽지 않았다) — .fonts-build/glyphs/"
  : "\n✓ 본문 서체 3단 · 직접 보내는 면 · 코드 칸 서체를 구웠고 예비 서체의 크기를 맞췄다.",
);
