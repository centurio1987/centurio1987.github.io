import { visit } from "unist-util-visit";

/** 헤딩 안의 글자만 잇는다(앵커·코드스팬 안까지). JSX 는 글자를 안 남기므로 건너뛴다. */
function textOf(node) {
  if (node.type === "text") return node.value;
  return (node.children ?? []).map(textOf).join("");
}

/**
 * 본문 표를 가로로 스크롤되는 상자(`.table-wrap`)로 감싼다.
 *
 * 상자에 `tabindex="0"` 과 이름을 붙이는 이유는 키보드다. 표는 `white-space: nowrap` 이라 좁은
 * 화면에서 옆으로 밀어야 하는데, 초점이 안 가는 상자는 마우스·터치 말고는 밀 방법이 없다.
 * 37개 지면에서 25칸이 그랬다(KAN-087, `bun run layout:verify` 의 키보드 축). 이름이 없으면 화면
 * 낭독기가 「영역」으로만 읽으므로 **바로 앞 소제목**에서 이름을 가져온다. 한 소제목 아래에 표가
 * 여럿이면 번호를 붙여 가른다.
 */
export function rehypeWrapTables() {
  return (tree) => {
    let heading = "";
    const used = new Map();
    visit(tree, "element", (node, index, parent) => {
      if (/^h[1-6]$/.test(node.tagName)) {
        heading = textOf(node).replace(/\s+/g, " ").trim();
        return;
      }
      if (node.tagName === "table" && parent && index !== null) {
        const base = heading ? `${heading} 표` : "표";
        const n = (used.get(base) ?? 0) + 1;
        used.set(base, n);
        parent.children[index] = {
          type: "element",
          tagName: "div",
          properties: {
            className: ["table-wrap"],
            role: "region",
            tabIndex: 0,
            ariaLabel: n > 1 ? `${base} ${n}` : base,
          },
          children: [node],
        };
      }
    });
  };
}
