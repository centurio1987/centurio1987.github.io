# React 시뮬레이션 작성 규약 (Astro MDX)

ORDER가 요구한 "React simulation을 통한 설명"을 안전하게 넣는 방법. 이 규약은 실제 빌드/hydration로 검증됐다.
**이 가이드는 `react-sim` 스킬이 소유한다**(이전 위치: `tech-deepdive`). 집필(tech-deepdive)은 "어디에 어떤 시뮬이
필요한지"만 명세하고, 실제 `.tsx` 작성·타입검증은 `react-sim`(sonnet 서브에이전트)이 맡는다.

## 핵심 규칙 (반드시)

1. **co-located `.tsx` 컴포넌트로 작성하고 MDX에서 import 한다.**
   - 위치: `src/components/posts/<slug>/<Name>.tsx` (글마다 자기 폴더 = 공용 라이브러리 아님 = 글 단위 자급식).
   - MDX 상단에서 `import <Name> from "../../components/posts/<slug>/<Name>";` 후 본문에 `<Name client:visible />`.
   - ❌ **MDX 본문에 `export function Sim(){}` 식으로 인라인 정의하면 `client:*`가 hydration 되지 않는다**
     (Astro는 import된 프레임워크 컴포넌트만 island로 만든다). 반드시 별도 파일 + import.
2. **외부 라이브러리 금지.** React만 사용하고 스타일은 inline `style={{…}}`. (차트/애니메이션 라이브러리 도입 금지.)
3. **브라우저 API 가드.** `window`/`document`/`localStorage` 등은 SSR에서 없다 → `useEffect` 안에서만 접근하거나
   `typeof window !== "undefined"` 가드. 최초 렌더는 서버에서 돈다는 걸 잊지 말 것.
4. **빌드 안전 + 조기 타입검증.** JSX 문법 오류 1건이 **사이트 전체 빌드**를 깬다. 작성 직후 **`tsc --noEmit`(또는
   `astro check`)로 타입을 먼저 검증**하고, 최종적으로 `bun run build` 통과를 확인한다. 닫는 태그·중괄호 짝·`className`(React는 `class` 아님) 점검.
5. **접근성·절제.** 조작 요소는 실제 `<button>`/`<input>`(키보드 가능). 과한 모션 금지.
6. **시각 값은 토큰을 쓴다 — `var(--x)` 문자열로.** 색만이 아니라 **글자 축 넷(서체·크기·굵기·행간·자간)과
   간격·radius·선 굵기**가 전부 대상이다. inline `style={{…}}` 에서도 CSS 커스텀 프로퍼티가 그대로 먹는다
   (`tokens.css` 는 `global.css:1` ← `BaseLayout.astro:2` 로 **전 페이지에 있다**). 토큰 밖 값이 필요하면
   **근거를 문서에 적고 그 위치를 남긴다** — 적을 데가 없으면 그 값은 안 쓴다.

   **글자 축이 이 규칙에 늦게 들어왔다(KAN-080).** 오랫동안 토큰이 크기 축에만 있어서 굵기·행간·자간은
   잴 자가 없었고, 이 가이드의 템플릿이 `fontWeight: 600` 을 들고 있던 탓에 **시뮬 68자리가 그 값을 복사**했다.
   지금은 셋 다 토큰이 있다 — 굵기 `--font-weight-{regular,medium,bold}`(400/500/700) ·
   행간 `--font-leading-{flat,title,sub,ui,read,talk}` · 자간 `--font-track-{tight,label,wide,deco}`(전부 `em`).
   시뮬 본문의 기본값은 **행간 `--font-leading-ui`**, 강조는 **`--font-weight-bold`** 다(`600` 은 없는 단이다).

   **코드 글자는 `var(--font-code)` 다 — raw `"monospace"` 를 쓰지 마라.** 그것은 OS 기본 고정폭이라
   기기마다 다른 서체가 나오고, **같은 글 안에서 마크다운 코드블록과 시뮬 코드가 다른 얼굴이 된다**
   (실측: 시뮬 13파일 35자리가 그 상태였다).

   ```tsx
   const PASS   = "var(--cat-planning, #3E6B4F)";  // 좋은 예 — posts/tauri-2/PermissionGate.tsx:57
   const REJECT = "#A84B4B";                       // 나쁜 예 — 값이 --cat-strategy 와 같은데 리터럴로 적었다
   ```

   > 옛 규칙은 "색은 `tokens.css` 팔레트와 **조화**"였다. "조화"는 판정할 수 없어서 규칙이 아니었고,
   > 그 아래에서 만들어진 `src/components/posts/**` 의 토큰 준수율이 **3.6%** 였다(KAN-069 전수 진단).
   > 지금은 `bun run tokens:verify` 가 이 규칙을 기계로 문다 — 눈으로 세지 않는다.

   **공용 팔레트 모듈을 만들지 마라.** 1번의 자급식 원칙("글마다 자기 폴더 = 공용 라이브러리 아님")이
   그대로 살아 있다. 공용 층은 이미 CSS 커스텀 프로퍼티다.
7. **교육 목적 우선.** 시뮬은 "조작하며 관찰"이 핵심. 본문에서 *무엇을 만지고 무엇을 보라*고 안내한다.

## 입력 명세 (집필자 → react-sim)

집필 단계는 시뮬이 필요한 자리에 **무엇을 시뮬레이션할지** JSON/산문으로 명세한다(컴포넌트명, 조작 파라미터,
관찰 대상, 교육 목표). react-sim이 이를 받아 `.tsx`를 작성하고 MDX에 import 줄과 `<Name client:visible />`를 삽입한다.

## 언제 쓰나 (vs 정적 그림)

- **시뮬레이션**: 상태 변화·단계 진행·파라미터가 결과에 미치는 영향처럼 *움직여야* 이해되는 것.
- **정적 그림(`make-image` = viz 엔진) / 코드형 개념도**: 구조·관계처럼 한 장이면 충분한 것. 상호작용이 없으면 `client:*`도 불필요.

## 최소 예시 (그대로 빌드됨)

`src/components/posts/<slug>/WindowSim.tsx`:

```tsx
import { useState } from "react";

// TCP 수신 윈도우 크기가 전송량에 주는 영향을 슬라이더로 체험.
export default function WindowSim() {
  const [win, setWin] = useState(4); // 세그먼트 단위 윈도우
  const segments = Array.from({ length: 8 }, (_, i) => i < win);
  return (
    <figure style={{ margin: "1.5rem 0" }}>
      <label style={{ display: "block", marginBottom: "var(--space-8)", fontWeight: "var(--font-weight-bold)" }}>
        수신 윈도우: {win} 세그먼트
        <input
          type="range" min={1} max={8} value={win}
          onChange={(e) => setWin(Number(e.target.value))}
          style={{ display: "block", width: "100%", marginTop: 6 }}
        />
      </label>
      <div style={{ display: "flex", gap: 4 }}>
        {segments.map((inFlight, i) => (
          <div
            key={i}
            style={{
              flex: 1, height: 28, borderRadius: 4,
              border: "1px solid #b8b0a0",
              background: inFlight ? "#e8c97a" : "#f3efe6",
            }}
            aria-label={inFlight ? "전송 가능" : "대기"}
          />
        ))}
      </div>
      <figcaption style={{ fontSize: "var(--text-meta)", color: "var(--ink-2)", marginTop: "var(--space-8)" }}>
        노란 칸 = ACK 없이도 보낼 수 있는 세그먼트. 윈도우를 키우면 한 번에 더 많이 흐른다.
      </figcaption>
    </figure>
  );
}
```

MDX에서:

```mdx
import WindowSim from "../../components/posts/tcp-flow/WindowSim";

## 흐름 제어를 직접 만져보기

<WindowSim client:visible />

슬라이더로 윈도우를 키우며 노란 칸(in-flight 세그먼트)이 어떻게 늘어나는지 관찰하세요.
```

## 흔한 함정

- `class=` → React에선 `className=`. (인라인 style이면 회피 가능)
- 최초 렌더에서 `window` 접근 → SSR 크래시. `useEffect`로 미룬다.
- `client:load` 남발 → 모두 즉시 hydration. 본문 중간 시뮬은 `client:visible`이 적절.
- import 경로 오류: draft 위치(`draft/`) vs 발행 위치(`src/content/posts/`) 기준이 다르다. 발행 시 `publish-post`가 경로를 맞춘다.
- 가로로 스크롤되는 칸(`overflowX: "auto"`)에는 `role="region" tabIndex={0} aria-label="무슨 표인지"` 를 함께 준다. 없으면 모바일에서 키보드로 표를 밀 수 없고 `bun run layout:verify` 가 실패한다.
- 글자색은 바탕과 4.5:1 이상이어야 한다. 흐린 글자는 `var(--ink-3)` 까지만 쓰고 `opacity` 로 흐리게 하지 않는다. 채움색(`--pop`, `--accent-tint`)은 글자색으로 쓰지 않는다. 같은 검사가 잰다.
- 컴포넌트는 `export default` 권장(import 이름 자유). named export면 import도 named로 맞춘다.
