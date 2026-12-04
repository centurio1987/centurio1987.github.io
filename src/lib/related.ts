// 연관 글 랭킹: 본문 링크 + frontmatter(series/tags/category) 시그널.
import type { CollectionEntry } from "astro:content";
import { outgoingLinks } from "./graph";
import { episodeNumber, getSeriesPosts } from "./seriesNav";

export interface RelatedReason {
  type: "series" | "tag" | "category" | "recent";
  label: string;
}

export interface RelatedItem {
  post: CollectionEntry<"posts">;
  score: number;
  reasons: RelatedReason[];
}

const TOP_N = 4;
const MIN_FILL = 3;

export interface RelatedOptions {
  /**
   * 다른 시리즈의 글만, 시리즈마다 한 편씩 고른다 (KAN-087).
   *
   * 시리즈 글의 꼬리에는 편 목록이 이미 있어서 같은 시리즈 글을 또 권하면 같은 말이 된다. 그렇다고
   * 같은 시리즈를 빼기만 하면 안 된다 — 시리즈 글 26편 가운데 17편은 이어진 다른 시리즈 글이 없어서
   * 「카테고리가 같은 최근 글」 네 편이 모든 글에 똑같이 붙었다.
   */
  otherSeries?: boolean;
}

const OTHER_N = 3;

export function getRelatedPosts(
  current: CollectionEntry<"posts">,
  allPosts: CollectionEntry<"posts">[],
  options: RelatedOptions = {},
): RelatedItem[] {
  const cur = current.data;
  const candidates = allPosts.filter((p) => p.id !== current.id);
  const linksFromCurrent = outgoingLinks(current);

  const scored = candidates.map((p) => {
    const d = p.data;
    // 방향은 안 따진다 — 어느 쪽이 걸었든 두 글은 이어져 있다.
    const linkCount =
      (linksFromCurrent.get(p.id) ?? 0) + (outgoingLinks(p).get(current.id) ?? 0);
    const sharedTags = d.tags.filter((t) => cur.tags.includes(t));
    const sameSeries = !!cur.series && d.series === cur.series;
    const adjacent =
      sameSeries &&
      cur.order != null &&
      d.order != null &&
      Math.abs(cur.order - d.order) === 1;

    const score =
      (sameSeries ? 3.0 : 0) +
      (adjacent ? 1.0 : 0) +
      0.4 * Math.min(linkCount, 5) +
      0.5 * Math.min(sharedTags.length, 3) +
      (d.category === cur.category ? 0.5 : 0);

    // 이유 칩: series → 공유 태그 최대 2 → (없을 때만) category
    const reasons: RelatedReason[] = [];
    if (sameSeries) reasons.push({ type: "series", label: cur.series! });
    for (const label of sharedTags.slice(0, 2))
      reasons.push({ type: "tag", label });
    if (reasons.length === 0 && d.category === cur.category)
      reasons.push({ type: "category", label: d.category });

    return { post: p, score, reasons, linkCount, sharedTags };
  });

  if (options.otherSeries) return pickOtherSeries(current, allPosts, scored);

  const picked = scored
    .filter((s) => s.score > 0)
    .sort(
      (x, y) =>
        y.score - x.score ||
        y.linkCount - x.linkCount ||
        y.post.data.pubDate.getTime() - x.post.data.pubDate.getTime() ||
        x.post.id.localeCompare(y.post.id),
    )
    .slice(0, TOP_N);

  // 최소 보장: 3개 미만이면 최신 글(같은 카테고리 우선)로 패딩
  if (picked.length < MIN_FILL) {
    const pickedIds = new Set(picked.map((s) => s.post.id));
    const fillers = scored
      .filter((s) => !pickedIds.has(s.post.id))
      .sort(
        (x, y) =>
          Number(y.post.data.category === cur.category) -
            Number(x.post.data.category === cur.category) ||
          y.post.data.pubDate.getTime() - x.post.data.pubDate.getTime() ||
          x.post.id.localeCompare(y.post.id),
      )
      .slice(0, MIN_FILL - picked.length)
      .map((s) => ({ ...s, reasons: [{ type: "recent", label: "최근 글" } as RelatedReason] }));
    picked.push(...fillers);
  }

  return picked.map(({ post, score, reasons }) => ({ post, score, reasons }));
}

type Scored = RelatedItem & { linkCount: number; sharedTags: string[] };

/**
 * 다른 시리즈마다 한 편. 링크나 태그로 이어진 글이 있으면 가장 많이 이어진 편, 없으면 1편이다.
 *
 * 이어진 시리즈가 앞이고, 남은 자리는 최근에 글이 올라온 시리즈부터 채운다. 이어진 곳이 없는 글이
 * 많아서 순서를 그대로 두면 한 시리즈의 모든 편이 같은 세 편을 권한다 — 편 번호만큼 시작 자리를
 * 옮겨서 편마다 다른 시리즈의 입구가 보이게 한다.
 */
function pickOtherSeries(
  current: CollectionEntry<"posts">,
  allPosts: CollectionEntry<"posts">[],
  scored: Scored[],
): RelatedItem[] {
  const names = [...new Set(allPosts.map((p) => p.data.series))].filter(
    (s): s is string => !!s && s !== current.data.series,
  );
  const linked: Scored[] = [];
  const rest: { first: Scored; latest: number }[] = [];
  for (const name of names) {
    const episodes = getSeriesPosts(allPosts.find((p) => p.data.series === name)!, allPosts);
    // 한 편뿐인 시리즈는 「시리즈」로 소개할 것이 아직 없다
    if (episodes.length < 2) continue;
    const rows = episodes.map((p) => scored.find((s) => s.post.id === p.id)!);
    const best = rows
      .filter((s) => s.linkCount > 0 || s.sharedTags.length > 0)
      .sort((x, y) => y.score - x.score || y.linkCount - x.linkCount)[0];
    if (best) linked.push(best);
    else rest.push({ first: rows[0], latest: Math.max(...episodes.map((p) => p.data.pubDate.getTime())) });
  }
  linked.sort((x, y) => y.score - x.score || x.post.id.localeCompare(y.post.id));
  rest.sort((x, y) => y.latest - x.latest || x.first.post.id.localeCompare(y.first.post.id));
  const shift = rest.length
    ? (episodeNumber(current, getSeriesPosts(current, allPosts)) - 1) % rest.length
    : 0;
  const filled = [...rest.slice(shift), ...rest.slice(0, shift)].map((r) => r.first);

  return [...linked, ...filled].slice(0, OTHER_N).map(({ post, score, sharedTags }) => ({
    post,
    score,
    reasons: [
      { type: "series", label: post.data.series! },
      ...sharedTags.slice(0, 2).map((label): RelatedReason => ({ type: "tag", label })),
    ],
  }));
}
