// 글↔글 연관 신호 중 본문 링크를 센다. 연관 글(related.ts)과 글 지도(/graph)가 함께 쓴다.
// 빌드할 때 본문에서 바로 계산한다 — 커밋해 두는 생성물이 없으므로 낡을 수 없고,
// 새 글은 아무 절차 없이 다음 빌드에 들어온다.
import type { CollectionEntry } from "astro:content";

// 마크다운 링크와 JSX href 만 본다. 앞머리를 안 묶으면 시뮬 컴포넌트의
// `import … from "../../components/posts/<slug>/…"` 까지 링크로 센다.
const POST_LINK = /(?:\]\(|href=["'])(?:https:\/\/centurio1987\.github\.io)?\/posts\/([\w-]+)/g;

/** 이 글의 본문이 링크로 가리키는 다른 글: slug → 링크 수 */
export function outgoingLinks(post: CollectionEntry<"posts">): Map<string, number> {
  const out = new Map<string, number>();
  for (const [, slug] of (post.body ?? "").matchAll(POST_LINK)) {
    if (slug === post.id) continue;
    out.set(slug, (out.get(slug) ?? 0) + 1);
  }
  return out;
}
