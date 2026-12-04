/**
 * 축 ④ 대비 · ⑥ 키보드 — 글자가 바탕에서 **읽히는가**, 가로로 스크롤되는 칸에 **키보드로
 * 들어갈 수 있는가**.
 *
 * 둘 다 눈으로는 잘 안 보이는 결함이다. 크림 바탕의 회색 글자 4.01:1 은 개발자 화면에서는 멀쩡하고,
 * 넘친 표는 마우스로 밀면 움직인다. 2026-12 에 37개 지면을 쟀더니 대비 미달이 1,030곳,
 * 키보드로 못 들어가는 표가 25곳이었다(KAN-087). 그동안 빌드·타입·토큰·폭 게이트는 전부 초록이었다.
 * 토큰 게이트는 「이 값이 토큰인가」만 보고 **토큰끼리 겹쳤을 때 읽히는지**는 안 본다.
 *
 * 계산은 접근성 검사 도구 axe-core 가 한다. 반투명 색과 여러 겹 바탕을 합쳐 실제 색을 구하는
 * 코드를 직접 쓰면 그 코드를 또 검증해야 한다. 켜는 규칙은 둘뿐이다 —
 * `color-contrast`(보통 글자 4.5:1, 24px 이상이거나 굵은 18.66px 이상이면 3:1)와
 * `scrollable-region-focusable`.
 *
 * **axe 가 「확인 필요」로 내는 자리는 통과로 세지 않고 따로 센다**(`unsure`). 대부분이 SVG 그림의
 * 글자다 — 도형 위에 얹혀 있어 바탕색을 하나로 못 정한다. 그라데이션 위의 글자와 한 글자짜리
 * 기호도 여기로 온다. 그 수는 게이트가 매번 알리고 `--show-unsure` 가 목록을 낸다.
 *
 * 안 보는 것: 포인터를 올리거나 눌렀을 때의 색, 하이드레이션 뒤에 바뀌는 시뮬레이션의 상태.
 *
 * `measureContrast` 는 `page.evaluate` 로 브라우저 안에서 돈다 — 바깥 식별자를 쓰지 않는다.
 * 부르기 전에 `AXE_PATH` 의 스크립트를 지면에 넣어야 한다(게이트가 `addScriptTag` 로 넣는다).
 */
import { createRequire } from "node:module";

export const AXE_PATH = createRequire(import.meta.url).resolve("axe-core/axe.min.js");

export type ContrastHit = { fg: string; bg: string; ratio: number; need: string; text: string; at: string };
export type ContrastResult = {
  low: ContrastHit[];
  unsure: { text: string; at: string; why: string }[];
  stuck: string[];
};

export async function measureContrast(root: string | null): Promise<ContrastResult> {
  const axe = (window as unknown as { axe: any }).axe;
  // 손글씨 두들 마크(「ㅇㅇ」「ㄱㄱ」)는 글자 모양의 그림이다 — 뜻은 `aria-label` 이 나르고 색은 필기구의
  // 색이다(`DoodleMark.astro`). 크레용 말풍선 위의 크레용 글씨라 글자 기준을 대면 그림 자체를 버려야 한다.
  const scope = { include: [root ? [root] : ["html"]], exclude: [[".dmark"]] };
  const r = await axe.run(scope, {
    runOnly: { type: "rule", values: ["color-contrast", "scrollable-region-focusable"] },
    resultTypes: ["violations", "incomplete"],
  });
  const out: ContrastResult = { low: [], unsure: [], stuck: [] };
  const at = (n: any) => [n.target].flat(3).join(" ");
  const text = (n: any) =>
    (document.querySelector([n.target].flat(3)[0])?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 24);
  for (const v of r.violations) {
    for (const n of v.nodes) {
      if (v.id === "scrollable-region-focusable") {
        out.stuck.push(at(n));
        continue;
      }
      const d = n.any[0]?.data ?? {};
      out.low.push({ fg: d.fgColor, bg: d.bgColor, ratio: d.contrastRatio, need: d.expectedContrastRatio, text: text(n), at: at(n) });
    }
  }
  for (const v of r.incomplete) {
    if (v.id !== "color-contrast") continue;
    for (const n of v.nodes) out.unsure.push({ text: text(n), at: at(n), why: n.any[0]?.data?.messageKey ?? "알 수 없음" });
  }
  return out;
}
