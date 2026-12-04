import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";
import { CATEGORY_SLUGS } from "./lib/categories";
import { AUTHOR_IDS, DEFAULT_AUTHOR } from "./lib/authors";

const posts = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/posts" }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    category: z.enum(CATEGORY_SLUGS),
    author: z.enum(AUTHOR_IDS).default(DEFAULT_AUTHOR),
    tags: z.array(z.string()).default([]),
    series: z.string().optional(),
    order: z.number().optional(),
    /**
     * 표지(링크 미리보기 그림)에 적을 짧은 제목. 줄바꿈은 `\n` 이고 세 줄까지다. 안 적으면 편 목록과
     * 같은 짧은 제목을 쓴다. 고치면 `bun run covers:build` 로 표지를 다시 만든다.
     */
    coverTitle: z.string().optional(),
    draft: z.boolean().default(false),
    /** 포스트 템플릿 — "talk"는 폭신 대담(인터뷰) 레이아웃 */
    template: z.enum(["default", "talk"]).default("default"),
  }),
});

export const collections = { posts };
