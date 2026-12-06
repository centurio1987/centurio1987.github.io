// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

import mdx from "@astrojs/mdx";
import react from "@astrojs/react";
import { unified } from "@astrojs/markdown-remark";

import { rehypeWrapTables } from "./src/lib/rehype-wrap-tables.mjs";
import { rehypeInternalLinks } from "./src/lib/rehype-internal-links.mjs";
import { shikiDiagramBlocks } from "./src/lib/shiki-diagram-blocks.mjs";
import { codeTheme } from "./src/lib/shiki-theme.mjs";
import { stripVizGoogleFonts } from "./src/lib/vite-strip-viz-google-fonts.mjs";

// https://astro.build/config
export default defineConfig({
  site: "https://centurio1987.github.io",
  // /design/* 는 디자인 시스템 쇼케이스(독자용 콘텐츠가 아님)라 사이트맵에서 뺀다.
  // 페이지 자체도 noindex 로 나간다(BaseLayout 의 noindex prop).
  integrations: [
    sitemap({ filter: (page) => !new URL(page).pathname.startsWith("/design/") }),
    mdx(),
    react(),
  ],
  // ClientRouter(View Transitions)를 쓰면 prefetch 가 암묵적으로 켜지는데, 그 기본값에
  // 기대지 않고 여기 명시해 고정한다(KAN-055). hover 를 기본으로 두는 이유는 마우스
  // 사용자에게 200ms~2초의 선행 시간을 주기 때문이다 — tap(mousedown/touchstart)은
  // 클릭 직전 100ms 남짓이라 이득이 훨씬 작다. 터치 기기는 hover 가 없어 혜택이 0이므로,
  // 의도가 가장 확실한 이전화/다음화 링크에만 data-astro-prefetch="viewport" 를 달아
  // 화면에 들어온 시점에 미리 받아둔다(PostNav.astro). 목록 전체에 viewport 를 걸지 않는
  // 것은 글 24편 × 약 40KB 를 모바일 데이터로 긁어오는 비용이 이득보다 크기 때문이다.
  prefetch: {
    prefetchAll: true,
    defaultStrategy: "hover",
  },
  // 시각화 패키지가 본문에 넣는 구글 글꼴 @import 를 걷어 낸다(KAN-060) — 근거는 그 파일 머리주석.
  vite: {
    plugins: [stripVizGoogleFonts()],
  },
  markdown: {
    // Astro 7의 기본 마크다운 파이프라인은 Sätteri지만, 이 블로그는 remark/rehype
    // 플러그인(rehypeWrapTables)에 의존하므로 unified() 프로세서를 명시해 유지한다.
    // 플러그인은 unified()에 직접 넘긴다 — 최상위 rehypePlugins는 deprecated.
    processor: unified({ rehypePlugins: [rehypeWrapTables, rehypeInternalLinks] }),
    shikiConfig: {
      // github-light 에서 네 색만 토큰으로 바꾼 테마 — 근거는 그 파일 머리주석.
      theme: codeTheme,
      wrap: true,
      // 도식(상자 선·화살표가 든 블록)만 줄바꿈을 끈다 — 근거는 변환기 머리주석.
      transformers: [shikiDiagramBlocks],
    },
  },
});