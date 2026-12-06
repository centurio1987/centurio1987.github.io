/**
 * 시각화 패키지가 본문에 넣는 구글 글꼴 `@import` 를 빌드에서 걷어 낸다 (KAN-060).
 *
 * 왜 필요한가.
 *   `@centurio1987/bbangto-ui-visualization` 의 `VisualizationStyleGuideProvider` 는 렌더할 때마다
 *   `<style>@import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700…')</style>`
 *   를 본문에 넣는다. 사이트의 글꼴을 전부 직접 보내도 시각화가 있는 지면(글 16편 · 디자인 지면 둘)은
 *   이 줄 때문에 구글에 CSS 1.2KB 와 글꼴 32KB 를 더 받으러 갔다. 이 요청은 HTML 안에 있어서 빌드도
 *   타입도 초록이고, `bun run fonts:measure` 의 「바깥 글꼴 요청」으로만 보인다.
 *   그 `@import` 가 주던 면(JetBrains Mono 700)은 `src/styles/fonts-viz.css` 가 대신 준다 — VizFigure 가
 *   들여와서 시각화가 있는 지면에만 실린다.
 *
 * 패키지를 고치지 않고 여기서 걷는 이유: 패키지는 다른 저장소이고 다른 소비처가 있다. 패키지 쪽에서
 * 끄는 길(설정값으로 `@import` 를 빼는 것)이 생기면 이 파일을 지운다.
 *
 * **조용히 빗나가지 않게 한다.** 패키지가 바뀌어 정규식이 안 맞으면 걷어 내기는 아무 일도 안 하고
 * 끝나고, 구글 요청이 말없이 돌아온다. 그래서 바꾼 뒤에도 그 모듈에 구글 글꼴 주소가 남아 있으면
 * 빌드를 실패시킨다. 패키지가 바깥 모듈(external)로 빠지면 변환 훅이 아예 안 불리므로 이 플러그인이
 * 스스로 패키지를 묶고(`configEnvironment`), 묶기가 풀려도 빌드를 실패시킨다(`buildEnd`).
 */
const PKG_NAME = "@centurio1987/bbangto-ui-visualization";
const PKG = /\/node_modules\/@centurio1987\/bbangto-ui-visualization\/dist\/index\.js$/;
// 둘 다 `scripts/render-viz.ts` 도 쓴다 — 그쪽은 패키지를 Vite 없이 바로 렌더해서 이 플러그인을 안 거친다.
// 정의가 두 벌이면 패키지가 바뀌었을 때 한쪽만 고쳐진다.
export const IMPORT = /@import url\('https:\/\/fonts\.googleapis\.com\/[^']*'\);/g;
export const GOOGLE = /fonts\.(googleapis|gstatic)\.com/;

export function stripVizGoogleFonts() {
  const seen = new Set();      // 패키지를 변환한 환경
  const figure = new Set();    // VizFigure 를 들인 환경 — 여기서 패키지를 못 봤으면 묶기가 풀린 것이다
  return {
    name: "strip-viz-google-fonts",
    enforce: "pre",
    // 패키지를 묶는다(noExternal). astro.config 의 `vite.environments.prerender` 로는 안 된다 — Astro 7 이
    // 빌드 때 그 환경 설정을 자기 것으로 갈아 끼운다(astro/dist/core/build/vite-build-config.js). 훅으로
    // 넣으면 Vite 가 환경마다 깊게 합쳐 준다. 정적 지면은 `prerender`, 개발 서버는 `ssr` 이 그린다.
    configEnvironment(name, options) {
      if ((name === "prerender" || name === "ssr") && options.resolve?.noExternal !== true) {
        return { resolve: { noExternal: [PKG_NAME] } };
      }
    },
    transform(code, id) {
      const path = id.split("?")[0];
      const env = this.environment?.name ?? "?";
      if (path.endsWith("/src/components/viz/VizFigure.tsx")) figure.add(env);
      if (!PKG.test(path)) return null;
      seen.add(env);
      const out = code.replace(IMPORT, "");
      if (GOOGLE.test(out)) {
        this.error(
          "시각화 패키지에 구글 글꼴 주소가 남았다 — 패키지가 바뀌어 걷어 내기 정규식이 안 맞는다. " +
            "고치는 법: src/lib/vite-strip-viz-google-fonts.mjs 의 IMPORT 를 패키지의 지금 모양에 맞춘다.",
        );
      }
      return out === code ? null : { code: out, map: null };
    },
    buildEnd() {
      // VizFigure 를 들인 환경에서 패키지를 한 번도 못 봤으면 묶기(noExternal)가 풀린 것이다 —
      // 그러면 걷어 내기가 안 돌고 구글 요청이 말없이 돌아온다. 경고는 로그에 묻히므로 실패시킨다.
      const env = this.environment?.name ?? "?";
      if (figure.has(env) && !seen.has(env)) {
        this.error(
          `시각화 패키지가 「${env}」 환경에서 변환을 안 거쳤다 — 구글 글꼴 @import 가 지면에 남는다. ` +
            `고치는 법: 이 파일의 configEnvironment 가 「${env}」 환경에 noExternal 을 넣는지 본다.`,
        );
      }
    },
  };
}
