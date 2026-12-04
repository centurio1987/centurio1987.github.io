// 시리즈 헬퍼 — PostNav(이전화/다음화) · SeriesPanel(편 목록) · SeriesEpisodes(대담의 카드 격자)의 단일 소스
import type { CollectionEntry } from "astro:content";

type Post = CollectionEntry<"posts">;

/** 같은 시리즈 글을 order(없으면 pubDate) 오름차순으로 반환 */
export function getSeriesPosts(current: Post, allPosts: Post[]): Post[] {
  if (!current.data.series) return [];
  return allPosts
    .filter((p) => p.data.series === current.data.series)
    .sort(
      (a, b) =>
        (a.data.order ?? Number.MAX_SAFE_INTEGER) -
          (b.data.order ?? Number.MAX_SAFE_INTEGER) ||
        a.data.pubDate.getTime() - b.data.pubDate.getTime(),
    );
}

/** 에피소드 번호 (order 우선, 없으면 시리즈 내 위치) */
export function episodeNumber(post: Post, seriesPosts: Post[]): number {
  if (post.data.order != null) return post.data.order;
  return seriesPosts.findIndex((p) => p.id === post.id) + 1;
}

/**
 * 편 목록에 적을 짧은 제목.
 *
 * 제목이 `<시리즈 이름> N편 — ` 으로 시작하면 그 앞부분을 뗀다. 편 목록에서는 시리즈 이름이 판 위
 * 테이프에, 편 번호가 줄 맨 앞에 이미 있어서 같은 말이 세 번 나온다. **글자를 줄이는 함수가
 * 아니다** — 이 꼴이 아니면 제목을 그대로 돌려준다(`OSI 7계층, 외우지 말고…` 처럼 시리즈 이름과
 * 비슷하게 시작하는 제목을 건드리지 않으려고 `series` 값과 정확히 견준다).
 */
export function episodeTitle(post: Post): string {
  const { title, series } = post.data;
  if (!series || !title.startsWith(`${series} `)) return title;
  const m = /^\d+편 — (.+)$/.exec(title.slice(series.length + 1));
  return m ? m[1] : title;
}

export interface SeriesShelf {
  name: string;
  /** 편 순서 */
  episodes: Post[];
  /** 가장 최근에 올라온 편의 날짜 */
  latest: Date;
}

/**
 * 소개할 수 있는 시리즈 — 발행된 글이 2편 이상인 것. 최근에 글이 올라온 시리즈가 앞이다.
 *
 * 홈의 시리즈 서가 · `/series/` · 글 꼬리의 「다른 시리즈의 글」이 이 함수 하나를 쓴다. 목록을 따로
 * 관리하지 않으므로 어떤 시리즈든 두 번째 편이 올라오는 빌드에서 저절로 나타난다.
 */
export function getSeriesShelf(allPosts: Post[]): SeriesShelf[] {
  const heads = new Map<string, Post>();
  for (const p of allPosts) {
    if (p.data.series && !heads.has(p.data.series)) heads.set(p.data.series, p);
  }
  return [...heads]
    .map(([name, head]) => {
      const episodes = getSeriesPosts(head, allPosts);
      return {
        name,
        episodes,
        latest: new Date(Math.max(...episodes.map((p) => p.data.pubDate.getTime()))),
      };
    })
    .filter((s) => s.episodes.length >= 2)
    .sort((a, b) => b.latest.getTime() - a.latest.getTime() || a.name.localeCompare(b.name, "ko"));
}

export interface SeriesBadge {
  /** 시리즈 이름 */
  name: string;
  /** 이 글의 회차 */
  n: number;
  /** 시리즈 전체 편수. **모르면 null** — 라벨에서 `??` 로 표시한다. */
  total: number | null;
}

/**
 * 글 목록 아이템에 붙는 시리즈 라벨 정보 (KAN-054).
 *
 * `allPosts` 는 반드시 **컬렉션 전체**를 넘긴다 — 카테고리 페이지나 필터로 걸러진
 * 부분집합을 넘기면 전체 편수가 목록에 따라 달라져 "04 / 06" 이 거짓말을 한다.
 *
 * 총 편수는 **발행된 글 수**로 세므로, 발행분이 1편뿐이면 "단편 시리즈"인지
 * "연재 시작"인지 구분할 수 없다. 그때는 `01 / 01`(완결처럼 보임) 대신 total 을
 * null 로 돌려 `??` 로 표시한다. 발행분이 2편 이상이면 실제 편수를 쓴다.
 */
export function getSeriesBadge(
  post: Post,
  allPosts: Post[],
): SeriesBadge | null {
  const name = post.data.series;
  if (!name) return null;
  const seriesPosts = getSeriesPosts(post, allPosts);
  if (seriesPosts.length === 0) return null;
  return {
    name,
    n: episodeNumber(post, seriesPosts),
    total: seriesPosts.length >= 2 ? seriesPosts.length : null,
  };
}

export interface PrevNext {
  prev: Post | null;
  next: Post | null;
  /** true면 시리즈 내 순서 기준, false면 전체 글 발행일 기준 */
  inSeries: boolean;
}

/** 이전화/다음화 — 시리즈 글은 시리즈 순서, 그 외는 발행일 기준 */
export function getPrevNext(current: Post, allPosts: Post[]): PrevNext {
  const seriesPosts = getSeriesPosts(current, allPosts);
  if (seriesPosts.length > 1) {
    const i = seriesPosts.findIndex((p) => p.id === current.id);
    return {
      prev: i > 0 ? seriesPosts[i - 1] : null,
      next: i >= 0 && i < seriesPosts.length - 1 ? seriesPosts[i + 1] : null,
      inSeries: true,
    };
  }
  const sorted = [...allPosts].sort(
    (a, b) =>
      a.data.pubDate.getTime() - b.data.pubDate.getTime() ||
      a.id.localeCompare(b.id),
  );
  const i = sorted.findIndex((p) => p.id === current.id);
  return {
    prev: i > 0 ? sorted[i - 1] : null,
    next: i >= 0 && i < sorted.length - 1 ? sorted[i + 1] : null,
    inSeries: false,
  };
}
