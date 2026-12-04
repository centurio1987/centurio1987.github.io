// 연관 글 랭킹: 본문 링크 + frontmatter(series/tags/category) 시그널.
import type { CollectionEntry } from "astro:content";
import { outgoingLinks } from "./graph";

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

export function getRelatedPosts(
  current: CollectionEntry<"posts">,
  allPosts: CollectionEntry<"posts">[],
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

    return { post: p, score, reasons, linkCount };
  });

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
