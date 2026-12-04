import { useMemo, useState } from "react";
import {
  computeIce,
  type IceInput,
  type CandidateType,
  type NatMapping,
  type NatFiltering,
} from "./iceModel";

// ICE/NAT 트래버설 랩 — 토글로 네트워크 조건을 바꾸면 host/srflx/relay 후보 수집과
// "성사될 법한 경로"가 어떻게 달라지는지 관찰한다.
//
// ⚠️ 교육용 개념 모델: 실제 브라우저 ICE(RFC 8445) 구현·연결성 점검을 재현하지 않는다.
//   적용 산식과 한계는 ./iceModel.ts 주석 참조.

// 시각 값은 토큰을 쓴다 (KAN-072-CPJCT1). fallback 은 tokens.css 값과 정확히 같다.
const INK = "var(--ink, #20264A)";
const INK_2 = "var(--ink-2, #4a4f6a)";
const BORDER = "var(--border, #d8d0be)";
const PANEL = "var(--surface-hi, #fffdf8)";
const IDLE = "var(--paper, #F3EEE4)"; // 수집 안 된 후보
const HAIR = "var(--stroke-hair, 1px)";
const BOLD = "var(--stroke-bold, 2px)";
const HOST = "var(--cat-skills, #3e6b6b)"; // host 후보 · 토글 켜짐
const SRFLX = "var(--cat-architecture, #4e6ca8)"; // 흐름/공인 매핑
const RELAY = "var(--cat-strategy, #a84b4b)"; // 릴레이(비용/지연) · 연결 실패
/** 켜짐 배경 — 기술 축 색의 옅은 단(배치6 유저 판정). 토큰을 안 늘리고 관계만 드러낸다. */
const ON_BG = "color-mix(in srgb, var(--cat-skills) 11%, var(--surface-hi))";

const typeColor: Record<CandidateType, string> = {
  host: HOST,
  srflx: SRFLX,
  relay: RELAY,
};

const typeLabel: Record<CandidateType, string> = {
  host: "host (사설 직결)",
  srflx: "srflx (STUN 공인 매핑)",
  relay: "relay (TURN 릴레이)",
};

export default function IceTraversalLab() {
  const [sameLan, setSameLan] = useState(false);
  const [udpBlocked, setUdpBlocked] = useState(false);
  const [stunReachable, setStunReachable] = useState(true);
  const [mapping, setMapping] = useState<NatMapping>("endpoint-independent");
  const [filtering, setFiltering] = useState<NatFiltering>("endpoint-independent");
  const [turn, setTurn] = useState<IceInput["turn"]>("udp");

  const input: IceInput = useMemo(
    () => ({ sameLan, udpBlocked, stunReachable, mapping, filtering, turn }),
    [sameLan, udpBlocked, stunReachable, mapping, filtering, turn],
  );
  const result = useMemo(() => computeIce(input), [input]);

  const toggleStyle = (on: boolean): React.CSSProperties => ({
    padding: "var(--space-8, 8px) var(--space-12, 12px)",
    border: on ? `${BOLD} solid ${HOST}` : `${HAIR} solid ${BORDER}`,
    borderRadius: "var(--radius-sm)",
    background: on ? ON_BG : PANEL,
    color: INK,
    cursor: "pointer",
    fontSize: "var(--text-meta)",
    textAlign: "left",
    lineHeight: "var(--font-leading-sub)",
  });

  return (
    <figure
      style={{
        margin: "2rem 0",
        padding: "var(--space-16)",
        border: `${HAIR} solid ${BORDER}`,
        borderRadius: "var(--radius-md)",
        background: PANEL,
      }}
    >
      <p style={{ margin: "0 0 var(--space-12, 12px)", fontWeight: "var(--font-weight-bold)", color: INK }}>
        네트워크 조건을 토글해 후보 수집과 경로 선택이 어떻게 달라지는지 보세요.
      </p>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(13rem, 1fr))",
          gap: "var(--space-8)",
          marginBottom: "var(--space-14)",
        }}
      >
        <button type="button" onClick={() => setSameLan((v) => !v)} aria-pressed={sameLan} style={toggleStyle(sameLan)}>
          같은 사설망(LAN)에 있다: <strong>{sameLan ? "예" : "아니오"}</strong>
        </button>
        <button
          type="button"
          onClick={() => setUdpBlocked((v) => !v)}
          aria-pressed={udpBlocked}
          style={toggleStyle(udpBlocked)}
        >
          경로의 UDP 차단: <strong>{udpBlocked ? "차단됨" : "허용"}</strong>
        </button>
        <button
          type="button"
          onClick={() => setStunReachable((v) => !v)}
          aria-pressed={stunReachable}
          style={toggleStyle(stunReachable)}
        >
          STUN 서버 도달: <strong>{stunReachable ? "가능" : "불가"}</strong>
        </button>
        <button
          type="button"
          onClick={() =>
            setMapping((m) => (m === "endpoint-independent" ? "address-dependent" : "endpoint-independent"))
          }
          aria-pressed={mapping === "address-dependent"}
          style={toggleStyle(mapping === "address-dependent")}
        >
          NAT 매핑: <strong>{mapping === "endpoint-independent" ? "endpoint-independent" : "address-dependent"}</strong>
        </button>
        <button
          type="button"
          onClick={() =>
            setFiltering((f) => (f === "endpoint-independent" ? "address-dependent" : "endpoint-independent"))
          }
          aria-pressed={filtering === "address-dependent"}
          style={toggleStyle(filtering === "address-dependent")}
        >
          NAT 필터링:{" "}
          <strong>{filtering === "endpoint-independent" ? "endpoint-independent" : "address-dependent"}</strong>
        </button>
        <button
          type="button"
          onClick={() =>
            setTurn((t) => (t === false ? "udp" : t === "udp" ? "tcp" : t === "tcp" ? "tls" : false))
          }
          aria-pressed={turn !== false}
          style={toggleStyle(turn !== false)}
        >
          TURN(릴레이): <strong>{turn === false ? "없음" : turn.toUpperCase()}</strong>
        </button>
      </div>

      <div style={{ display: "grid", gap: "var(--space-6)" }}>
        {result.candidates.map((c) => (
          <div
            key={c.type}
            style={{
              display: "grid",
              gridTemplateColumns: "minmax(11rem, 0.5fr) 1fr",
              gap: "var(--space-10)",
              alignItems: "start",
              padding: "var(--space-10, 10px) var(--space-12, 12px)",
              border: `${HAIR} solid ${BORDER}`,
              borderRadius: "var(--radius-sm)",
              background: c.gathered ? PANEL : IDLE,
              lineHeight: "var(--font-leading-ui)",
            }}
          >
            {/* 못 모은 후보는 바탕과 ○ 로 가른다. 칸 전체에 투명도를 걸면 글자가 2.62:1 까지 흐려진다 */}
            <strong style={{ color: c.gathered ? typeColor[c.type] : INK_2 }}>
              {c.gathered ? "●" : "○"} {typeLabel[c.type]}
            </strong>
            <span style={{ fontSize: "var(--text-meta)", color: INK_2 }}>{c.note}</span>
          </div>
        ))}
      </div>

      <div
        role="status"
        style={{
          marginTop: "var(--space-14)",
          padding: "var(--space-14)",
          border: `${HAIR} solid ${BORDER}`,
          borderRadius: "var(--radius-sm)",
          background: PANEL,
          lineHeight: "var(--font-leading-ui)",
        }}
      >
        <p style={{ margin: "0 0 var(--space-6, 6px)" }}>
          <strong>이 모델이 추정하는 경로:</strong>{" "}
          {result.selected === "none" ? (
            <strong style={{ color: RELAY }}>연결 실패</strong>
          ) : (
            <strong style={{ color: typeColor[result.selected] }}>{typeLabel[result.selected]}</strong>
          )}
        </p>
        <p style={{ margin: 0, fontSize: "var(--text-meta)" }}>{result.selectedReason}</p>
      </div>

      <figcaption style={{ fontSize: "var(--text-meta)", color: INK_2, marginTop: "var(--space-10)", lineHeight: "var(--font-leading-ui)" }}>
        교육용 개념 모델입니다(브라우저 실제 ICE 구현 재현 아님). 산식: host&gt;srflx&gt;relay의 type
        preference로 단순화하고, srflx 성사는 "UDP 허용 + 매핑 endpoint-independent + 필터링 비대상의존"일 때만
        통한다고 가정합니다. {result.caveat}
      </figcaption>
    </figure>
  );
}
