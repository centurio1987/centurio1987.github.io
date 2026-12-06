/**
 * ⑦ 빠진 글자 — 그 글자를 맡은 서체 파일에 글자가 있는가 (KAN-060 S5).
 *
 * 왜 필요한가.
 *   서체 파일은 지면에 나온 글자만 담는다(`bun run fonts:build`). 새 글을 쓰고 굽기를 안 돌리면 새 글자는
 *   파일에 없고, 브라우저는 그 글자만 다음 서체로 조용히 그린다 — 제목의 Jua 한 글자가 본문 서체로 나오는
 *   식이다. 빌드도 타입도 다른 게이트도 초록이다. 글자 게이트(`type:verify`) 3층은 `unicode-range` 로
 *   덮개를 보는데, 지면의 `@font-face` 는 범위를 안 적어서 모든 글자를 「덮는다」고 답한다.
 *
 * 어떻게 정하나 — 굽기(`scripts/lib/fonts/collect.ts`)와 같은 순서다.
 *   글자마다 스택을 앞에서부터 본다. 그 이름의 면들 가운데 굵기 맞춤(`matchWeight`)으로 하나를 고르고,
 *   그 면이 맡는 범위(구글 범위 · `exclude`, 칸 서체는 라틴 밖)에 글자가 들면
 *     ① 파일에 있으면 통과 ② `absent`(원본에 없어 브라우저도 넘어간다)면 다음 이름으로 ③ 둘 다 아니면 빠진 글자.
 *   범위 밖이면 다음 이름으로 간다. 시스템 이름(`sans-serif` 등)까지 가면 이 축이 볼 것이 아니다.
 *   「시각화 지면에만 있는 면」(`scope: "viz"`)은 그 지면에서만 굵기 맞춤 후보에 든다 — 다른 지면에는
 *   그 `@font-face` 가 안 실린다.
 *
 * 판정만 돌려준다. 글자는 `pageCharsScript`(굽기와 같은 수집기)로 지면에서 모으고, 담은 글자 표는
 * `scripts/fonts-coverage.json` 이다. 규약(실패 · 고치는 법 · 종료코드)은 `verify-layout.ts` 가 진다.
 */
import { CODE_GRID, FACES, faceId, inGoogleRange, matchWeight, parseFamilies } from "../fonts/faces.ts";

export type CoverageFace = { file: string; scope?: string; chars: string; absent?: string };
export type Coverage = { faces: Record<string, CoverageFace> };
export type GlyphMiss = { face: string; char: string; stack: string };

const faceOf = new Map(FACES.map((f) => [faceId(f), f]));

/** 면이 맡는 범위에 글자가 드는가. 칸 서체는 라틴 밖만 맡는다(`code_grid.py` 가 담는 글자). */
export function inFaceRange(id: string, ch: string): boolean {
  const cp = ch.codePointAt(0)!;
  if (id.startsWith(`${CODE_GRID}@`)) return cp > 0x7f;
  return !faceOf.get(id)?.exclude?.includes(ch) && inGoogleRange(id, cp);
}

/** 파일마다 든 글자 — 가변 파일 하나를 굵기 여럿이 나눠 쓰면 그 합이 파일에 든다. */
export function fileChars(cov: Coverage): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const e of Object.values(cov.faces)) {
    const s = out.get(e.file) ?? new Set<string>();
    for (const ch of e.chars) s.add(ch);
    out.set(e.file, s);
  }
  return out;
}

/**
 * `got` 은 `pageCharsScript` 가 낸 것 — `${scope}\u0001${font-family}|${font-weight}` → 글자.
 * `missing` 은 빠진 글자(면 · 글자마다 하나), `absent` 는 원본에 없어 다음 서체가 그린 글자(`면 글자` 꼴).
 */
export function judgeGlyphs(got: Record<string, string>, cov: Coverage): { missing: GlyphMiss[]; absent: string[] } {
  const files = fileChars(cov);
  const weightsOf = (scope: string) => {
    const m = new Map<string, number[]>();
    for (const [id, e] of Object.entries(cov.faces)) {
      if (e.scope && e.scope !== scope) continue;
      const at = id.lastIndexOf("@");
      m.set(id.slice(0, at), [...(m.get(id.slice(0, at)) ?? []), Number(id.slice(at + 1))]);
    }
    return m;
  };
  const byScope = { viz: weightsOf("viz"), site: weightsOf("site") };
  const missing = new Map<string, GlyphMiss>();
  const absent = new Set<string>();
  for (const [k, chars] of Object.entries(got)) {
    const [scope, rest] = k.split("\u0001");
    const familyCss = rest.slice(0, rest.lastIndexOf("|"));
    const weight = Number(rest.slice(rest.lastIndexOf("|") + 1)) || 400;
    const stack = parseFamilies(familyCss);
    const weights = scope === "viz" ? byScope.viz : byScope.site;
    for (const ch of new Set(chars)) {
      if (ch.codePointAt(0)! <= 0x20) continue;         // 공백 · 줄바꿈은 글자가 아니다
      for (const name of stack) {
        const ws = weights.get(name);
        if (!ws) continue;                               // 보내지 않는 이름 — 시스템 글꼴 쪽이다
        const id = `${name}@${matchWeight(ws, weight)}`;
        if (!inFaceRange(id, ch)) continue;
        const e = cov.faces[id];
        if (files.get(e.file)?.has(ch)) break;
        if (e.absent?.includes(ch)) {
          absent.add(`${id} ${ch}`);
          continue;
        }
        missing.set(`${id}\u0001${ch}`, { face: id, char: ch, stack: familyCss });
        break;
      }
    }
  }
  return { missing: [...missing.values()], absent: [...absent] };
}

/**
 * 자가검사 고장에 쓸 글자 — Jua 가 맡는 범위인데 파일에도 `absent` 에도 없는 첫 한글.
 * 글자를 박아 두지 않는 이유: 그 글자가 언젠가 글 제목에 쓰여 파일에 담기면 고장이 안 물리고,
 * 그러면 「게이트가 죽었다」로 읽힌다.
 */
export function faultChar(cov: Coverage, id = "Jua@400"): string | null {
  const e = cov.faces[id];
  if (!e) return null;
  const have = fileChars(cov).get(e.file) ?? new Set<string>();
  for (let cp = 0xac00; cp <= 0xd7a3; cp++) {
    const ch = String.fromCodePoint(cp);
    if (inFaceRange(id, ch) && !have.has(ch) && !e.absent?.includes(ch)) return ch;
  }
  return null;
}
