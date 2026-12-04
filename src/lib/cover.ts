/**
 * 글 표지(`public/images/<slug>/hero.webp`)에 무엇을 적는가.
 *
 * 표지를 그리는 화면(`pages/design/cover/[slug].astro`)과 만드는 도구(`scripts/build-covers.ts`)가
 * 이 함수 하나를 쓴다. 도구의 `--check` 는 **지금 이 함수가 내는 값**과 그림에 적어 둔 값을 견주므로,
 * 둘이 각자 정하면 어긋난 표지가 「그대로다」로 통과한다.
 */
import type { CollectionEntry } from "astro:content";
import { episodeTitle, getSeriesBadge } from "./seriesNav";

type Post = CollectionEntry<"posts">;

/** 화면에 그리는 크기. 2배로 찍어 1200×676 이 된다. */
export const COVER = { width: 600, height: 338, scale: 2 } as const;

/** 표지에 들어가는 값 전부. 하나라도 바뀌면 표지를 다시 만든다. */
export interface CoverFacts {
  /** 시리즈 이름. 시리즈가 아니면 null — 그때는 카테고리 배지를 붙인다. */
  series: string | null;
  n: number | null;
  total: number | null;
  category: string;
  /** 줄바꿈을 품은 제목 */
  title: string;
  author: string;
}

/**
 * `allPosts` 는 **초안까지 전부** 넘긴다. 총 편수는 발행된 글로 세되 지금 만드는 글은 초안이어도
 * 센다 — 발행하기 전에 표지를 만드는 것이 보통이다.
 */
export function coverFacts(post: Post, allPosts: Post[]): CoverFacts {
  const badge = getSeriesBadge(post, allPosts.filter((p) => !p.data.draft || p.id === post.id));
  return {
    series: badge?.name ?? null,
    n: badge?.n ?? null,
    total: badge?.total ?? null,
    // 시리즈 표지에는 카테고리가 안 나온다. 카테고리만 바뀌었다고 다시 만들 일이 없게 비운다.
    category: badge ? "" : post.data.category,
    title: post.data.coverTitle ?? episodeTitle(post),
    author: post.data.author,
  };
}
