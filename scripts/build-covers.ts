#!/usr/bin/env bun
/**
 * build-covers — 글 표지(`public/images/<slug>/hero.webp`)를 만들고, 낡은 표지를 찾아낸다.
 *
 * ── 왜 필요한가
 *   표지는 링크 미리보기와 RSS 에만 나와서 **사이트를 아무리 열어 봐도 안 보인다.** 그래서 27장이
 *   두 가지 스타일과 세 가지 크기로 갈린 것을 아무도 몰랐다(KAN-083). 게다가 표지에는 시리즈 이름과
 *   총 편수가 적혀 있어서, 새 편이 올라오면 **앞 편들의 표지가 저절로 틀려진다** — 빌드도 타입도
 *   초록이고 글 화면도 멀쩡하다.
 *
 * ── 무엇으로 그리나
 *   `src/pages/design/cover/[slug].astro` 를 개발 서버로 열어 2배로 찍는다(1200×676). 시리즈 · 편 ·
 *   저자는 글 머리말에 이미 있고, 새로 적는 것은 짧은 제목 `coverTitle` 하나다(줄바꿈은 `\n`).
 *   안 적으면 편 목록과 같은 짧은 제목을 쓴다.
 *
 * ── 낡았는지 어떻게 아나
 *   만들 때 표지에 들어간 값을 **그림 파일 안(EXIF)에 적어 둔다.** 옆에 목록 파일을 두면 그림만
 *   갈아 끼웠을 때 목록이 거짓말을 하는데, 그림 안에 있으면 떨어질 수가 없다.
 *
 * 사용:
 *   bun run covers:build                 낡았거나 없는 표지만 만든다
 *   bun run covers:build <slug> [...]    그 글의 표지를 만든다(시리즈가 아닌 글 · 초안도 된다)
 *   bun run covers:build --all           전부 다시 만든다
 *   bun run covers:build --check         만들지 않고 알리기만 한다. 손볼 것이 있으면 비0 으로 끝난다
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";
import { COVER, coverFacts, type CoverFacts } from "../src/lib/cover";

type Post = Parameters<typeof coverFacts>[0];

/** Bun 이 든 YAML 해석기. 이 저장소는 Bun 타입을 안 들여와서 쓰는 만큼만 적는다. */
const { YAML } = (globalThis as unknown as { Bun: { YAML: { parse(text: string): unknown } } }).Bun;

const ROOT = path.resolve(import.meta.dirname, "..");
const POSTS = path.join(ROOT, "src/content/posts");
const SIZE = { width: COVER.width * COVER.scale, height: COVER.height * COVER.scale };
const MAX_LINES = 3;

const coverPath = (slug: string) => path.join(ROOT, "public/images", slug, "hero.webp");

/** 글 머리말만 읽는다. Astro 밖이라 컬렉션을 못 부른다. */
function readPosts(): Post[] {
  return readdirSync(POSTS)
    .sort()
    .filter((f) => /\.mdx?$/.test(f))
    .map((f) => {
      const fm = /^---\n([\s\S]*?)\n---/.exec(readFileSync(path.join(POSTS, f), "utf8"));
      if (!fm) throw new Error(`${f} — 머리말이 없다`);
      const d = YAML.parse(fm[1]) as Record<string, unknown>;
      return {
        id: f.replace(/\.mdx?$/, ""),
        data: {
          ...d,
          pubDate: new Date(d.pubDate as string),
          draft: d.draft ?? false,
          template: d.template ?? "default",
          author: d.author ?? "ppangto",
        },
      } as unknown as Post;
    });
}

// ── 그림 안에 적는 값 ────────────────────────────────────────────────────────

const MARK = "cover:";

/** EXIF 문자열은 ASCII 라서 한글을 `\uXXXX` 로 적는다. */
const encode = (f: CoverFacts) =>
  MARK + JSON.stringify(f).replace(/[^\x20-\x7e]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));

function decode(exif: Buffer | undefined): CoverFacts | null {
  const m = exif && new RegExp(`${MARK}(\\{[^\\0]*\\})`).exec(exif.toString("latin1"));
  return m ? (JSON.parse(m[1]) as CoverFacts) : null;
}

async function toWebp(png: Buffer, facts: CoverFacts): Promise<Buffer> {
  return sharp(png).withExif({ IFD0: { ImageDescription: encode(facts) } }).webp({ quality: 86, effort: 6 }).toBuffer();
}

interface Stored {
  width: number;
  height: number;
  facts: CoverFacts | null;
}
async function readCover(input: string | Buffer): Promise<Stored> {
  const m = await sharp(input).metadata();
  return { width: m.width, height: m.height, facts: decode(m.exif) };
}

// ── 판정 ────────────────────────────────────────────────────────────────────

const FIELD: Record<keyof CoverFacts, string> = {
  series: "시리즈 이름",
  n: "편 번호",
  total: "총 편수",
  category: "카테고리",
  title: "제목",
  author: "저자",
};

/** 표지가 지금 글과 맞는가. 맞으면 null, 아니면 무엇이 다른지. */
function judge(now: CoverFacts, stored: Stored | null): string | null {
  if (!stored) return "표지가 없다";
  if (!stored.facts) return "이 도구로 만든 표지가 아니다";
  const old = stored.facts;
  const diff = (Object.keys(FIELD) as (keyof CoverFacts)[])
    .filter((k) => old[k] !== now[k])
    .map((k) => `${FIELD[k]} ${JSON.stringify(old[k] ?? null)} → ${JSON.stringify(now[k])}`);
  if (diff.length) return diff.join(" · ");
  if (stored.width !== SIZE.width || stored.height !== SIZE.height)
    return `크기가 ${stored.width}×${stored.height} 다(${SIZE.width}×${SIZE.height} 이어야 한다)`;
  return null;
}

/** 조용히 죽은 검사는 「낡은 표지 0장」으로 통과한다. 값을 하나씩 바꿔 넣고 정말 잡는지 본다. */
async function selfTest(): Promise<string[]> {
  const facts: CoverFacts = { series: "인증·인가 해부", n: 2, total: 4, category: "", title: "토큰과\n검증", author: "ppangto" };
  const png = await sharp({ create: { ...SIZE, channels: 3, background: "#fff" } }).png().toBuffer();
  const stored = await readCover(await toWebp(png, facts));
  const out: string[] = [];
  const expect = (name: string, got: string | null, want: boolean) => {
    if ((got !== null) !== want) out.push(`${name} — ${want ? "잡아야 하는데 통과했다" : `통과해야 하는데 잡았다: ${got}`}`);
  };
  expect("그대로인 표지", judge(facts, stored), false);
  const changed: CoverFacts = { series: "다른 이름", n: 3, total: 5, category: "daily", title: "토큰과 검증", author: "ppangtolab-prof" };
  for (const k of Object.keys(FIELD) as (keyof CoverFacts)[])
    expect(`${FIELD[k]}이(가) 바뀐 표지`, judge({ ...facts, [k]: changed[k] }, stored), true);
  expect("없는 표지", judge(facts, null), true);
  expect("값이 안 적힌 표지", judge(facts, { ...stored, facts: null }), true);
  expect("크기가 다른 표지", judge(facts, { ...stored, width: 2160 }), true);
  return out;
}

// ── 찍기 ────────────────────────────────────────────────────────────────────

async function freePort(): Promise<number> {
  return new Promise((ok, no) => {
    const s = createServer();
    s.once("error", no);
    s.listen(0, () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });
}

async function startDev(probe: string): Promise<{ base: string; stop: () => void }> {
  const port = await freePort();
  const base = `http://localhost:${port}`;
  // `--ignore-lock` — 쓰는 사람이 띄워 둔 개발 서버가 있어도 그 옆에 따로 선다.
  // `ASTRO_DEV_BACKGROUND` — Astro 7 은 AI 도구가 부르면 서버를 뒤로 보내고 자기는 끝난다. 그러면 여기서
  // 멈출 수가 없어 서버가 남고, 다음 실행이 「이미 떠 있다」로 막힌다. 이 값이 있으면 앞에서 돈다.
  const child: ChildProcess = spawn("bunx", ["astro", "dev", "--port", String(port), "--ignore-lock"], {
    cwd: ROOT,
    env: { ...process.env, ASTRO_DEV_BACKGROUND: "1" },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true, // bunx 가 띄운 astro 까지 한 번에 멈추려고 묶음으로 띄운다
  });
  let log = "";
  for (const s of [child.stdout!, child.stderr!]) s.on("data", (d) => (log = (log + d).slice(-2000)));
  const stop = () => {
    try {
      process.kill(-child.pid!);
    } catch {
      /* 이미 끝났다 */
    }
  };
  const until = Date.now() + 90_000;
  while (Date.now() < until) {
    if ((await fetch(base + probe).catch(() => null))?.ok) return { base, stop };
    await sleep(400);
  }
  stop();
  throw new Error(`개발 서버가 90초 안에 표지 화면을 안 열었다. 서버가 남긴 말:\n${log}`);
}

async function shoot(slugs: string[], factsOf: (slug: string) => CoverFacts): Promise<string[]> {
  const failures: string[] = [];
  const { base, stop } = await startDev(`/design/cover/${slugs[0]}/`);
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      // 판보다 넓게 연다 — 768px 이하면 테이프가 모바일 크기로 그려진다
      viewport: { width: 1024, height: 600 },
      deviceScaleFactor: COVER.scale,
    });
    for (const slug of slugs) {
      await page.goto(`${base}/design/cover/${slug}/`, { waitUntil: "networkidle" });
      const seen = await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map((i) => i.decode()));
        const title = document.querySelector(".title")!;
        const r = document.createRange();
        r.selectNodeContents(title);
        const rects = [...r.getClientRects()].filter((q) => q.width > 0);
        const fig = document.querySelector(".figure")!.getBoundingClientRect();
        const tape = document.querySelector(".st-text");
        return {
          // `document.fonts.check` 는 서체 선언이 통째로 안 왔을 때도 true 라서 받은 서체를 직접 센다
          jua: [...document.fonts].some((f) => f.family.includes("Jua") && f.status === "loaded"),
          lines: new Set(rects.map((q) => Math.round(q.top / 10))).size,
          right: Math.max(...rects.map((q) => q.right)),
          figLeft: fig.left,
          cut: !!tape && tape.scrollWidth > tape.clientWidth + 1,
        };
      });
      if (!seen.jua) {
        failures.push(`${slug} — 제목 서체(Jua)를 못 받았다. 인터넷 연결을 확인하고 다시 돌린다`);
        continue;
      }
      if (seen.lines > MAX_LINES || seen.right > seen.figLeft) {
        failures.push(
          `${slug} — 제목이 ${seen.lines}줄이고 저자 그림까지 ${Math.round(seen.figLeft - seen.right)}px 남는다. ` +
            `글 머리말에 ${MAX_LINES}줄 안의 짧은 제목을 적는다: coverTitle: "첫 줄\\n둘째 줄"`,
        );
        continue;
      }
      if (seen.cut) failures.push(`${slug} — 테이프에서 시리즈 이름이 잘린다(\`src/lib/seriesTape.ts\` 의 상한)`);
      // 개발 서버가 끼우는 도구 막대가 판 위에 걸친다
      await page.addStyleTag({ content: "astro-dev-toolbar{display:none!important}" });
      const png = await page.locator(".cover").screenshot({ animations: "disabled" });
      const webp = await toWebp(png, factsOf(slug));
      mkdirSync(path.dirname(coverPath(slug)), { recursive: true });
      writeFileSync(coverPath(slug), webp);
      console.log(`  + ${path.relative(ROOT, coverPath(slug))} (${Math.round(webp.length / 1024)}KB)`);
    }
  } finally {
    await browser.close();
    stop();
  }
  return failures;
}

// ── 진입점 ──────────────────────────────────────────────────────────────────

async function main() {
  const argv = process.argv.slice(2);
  const check = argv.includes("--check");
  const all = argv.includes("--all");
  const named = argv.filter((a) => !a.startsWith("--")).map((a) => path.basename(a).replace(/\.mdx?$/, ""));

  const broken = await selfTest();
  if (broken.length) {
    console.error("✗ 표지 검사가 고장 났다 — 아래를 못 잡는다.");
    for (const b of broken) console.error(`  ${b}`);
    process.exit(1);
  }

  const posts = readPosts();
  const bySlug = new Map(posts.map((p) => [p.id, p]));
  const unknown = named.filter((s) => !bySlug.has(s));
  if (unknown.length) {
    console.error(`✗ 그런 글이 없다: ${unknown.join(", ")} (src/content/posts 의 파일 이름을 적는다)`);
    process.exit(2);
  }

  // 대상 — 발행된 글 가운데 2편 이상인 시리즈와, 이미 표지를 가진 글. 대담은 자기 배너를 쓴다.
  const live = posts.filter((p) => !p.data.draft && p.data.template !== "talk");
  const perSeries = new Map<string, number>();
  for (const p of live) if (p.data.series) perSeries.set(p.data.series, (perSeries.get(p.data.series) ?? 0) + 1);
  const targets = live.filter(
    (p) => existsSync(coverPath(p.id)) || (p.data.series && perSeries.get(p.data.series)! >= 2),
  );
  const factsOf = (slug: string) => coverFacts(bySlug.get(slug)!, posts);

  const stale: { slug: string; why: string }[] = [];
  for (const p of targets) {
    const why = judge(factsOf(p.id), existsSync(coverPath(p.id)) ? await readCover(coverPath(p.id)) : null);
    if (why) stale.push({ slug: p.id, why });
  }

  if (check) {
    const bare = live.filter((p) => !targets.includes(p)).map((p) => p.id);
    if (bare.length) console.log(`  · 표지 없이 기본 미리보기 그림을 쓰는 글 ${bare.length}편: ${bare.join(", ")}`);
    if (stale.length) {
      console.error(`\n✗ 다시 만들 표지 ${stale.length}장 (전체 ${targets.length}장)\n`);
      for (const s of stale) console.error(`  ${s.slug} — ${s.why}`);
      console.error("\n고치는 법: `bun run covers:build` 를 돌리고 바뀐 그림을 커밋한다.");
      process.exit(1);
    }
    console.log(`✓ 표지 ${targets.length}장이 지금 글과 맞는다 (${SIZE.width}×${SIZE.height})`);
    return;
  }

  const slugs = named.length ? named : all ? targets.map((p) => p.id) : stale.map((s) => s.slug);
  if (!slugs.length) {
    console.log(`✓ 다시 만들 표지가 없다 (전체 ${targets.length}장)`);
    return;
  }
  console.log(`표지 ${slugs.length}장을 만든다`);
  const failures = await shoot(slugs, factsOf);
  if (failures.length) {
    console.error(`\n✗ 못 만든 표지가 있다 (${failures.length}건)`);
    for (const f of failures) console.error(`  ${f}`);
    process.exit(1);
  }
  console.log("✓ 만들었다");
}

await main();
