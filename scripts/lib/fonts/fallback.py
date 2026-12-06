"""예비 서체의 크기를 진짜 서체에 맞추는 값을 계산한다 (KAN-060 S6).

왜 필요한가.
  서체는 `font-display: swap` 이라 파일이 오기 전에는 시스템 글꼴로 먼저 그린다. 그런데 한글 한 글자의 폭이
  Jua 0.81em · Gaegu 0.82em · Gowun Dodum 0.91em 인데 시스템 한글 글꼴은 1em(WenQuanYi Zen Hei) · 0.92em
  (Noto Sans CJK KR)이라, 먼저 그린 제목이 넓어서 한 줄이 더 생기고 진짜 서체가 오면 다시 줄어든다. 그만큼
  아래 내용이 위아래로 밀린다(VPN 3편 모바일 CLS 0.26, KAN-087 S20). 빌드도 타입도 게이트도 초록이고, 개발
  머신의 빠른 회선에서는 파일이 바로 와서 아예 안 보인다.

어떻게 맞추나.
  진짜 서체마다 시스템 서체를 `local()` 로 부르는 예비 이름(`<서체> Fallback <시스템>`)을 만들고, 서체 토큰에서
  진짜 서체 바로 뒤에 둔다. 면은 공백(U+0020) · 라틴 넷(대문자 · 소문자 · 숫자 · 문장부호) · 한글 음절
  (U+AC00–D7A3)로 나눈다. 한 값으로 줄이면 한글은 맞아도 라틴이 19% 좁아진다. 공백 · 라틴은 Arial 과 폭이 같은 서체 하나가, 한글은
  시스템 글꼴마다 따로 맡는다(어느 시스템이 어느 면을 맡는지는 `faces.ts` 의 `FALLBACK_SYSTEMS`).

  ① 폭  `size-adjust = Σ 진짜 폭 / Σ 시스템 폭` — 그 면 범위에서 진짜 서체가 지면에 그리는 글자
        (`fonts-coverage.json` 의 `chars`)를 다 더해 견준다. 제목 글자 빈도로 가중해도 0.1% 안에서 같았다
        (Jua 0.8106 대 0.8116) — 그래서 글 내용에 덜 흔들리는 단순 합을 쓴다.
  ② 높이 `ascent-override = 진짜 ascent / size-adjust` (descent · line-gap 도 같다). 덮어쓴 값에도
        `size-adjust` 가 곱해지기 때문이다 — 크롬에서 size-adjust 50% · ascent-override 100% 인 면의 줄
        높이가 글자 크기의 절반이었다(S6 실험). 진짜 서체의 지표는 크롬이 고르는 쪽을 쓴다 — `USE_TYPO_METRICS`
        비트가 있으면 OS/2 typo, 없으면 hhea.
  ③ 범위 각 면의 범위에서 진짜 면의 `exclude`(구글 범위가 빼는 글자)와 `absent`(원본에 없는 글자)를 뺀다.
        **빼지 않으면 글꼴이 다 온 뒤의 화면이 바뀐다** — 진짜 서체에 없는 글자는 다 온 뒤에도 다음 이름으로
        넘어가는데, 그 다음 이름이 크기를 바꾼 예비 서체가 되기 때문이다. Gowun Dodum 은 파일에 공백이 없어서
        (exclude " ") 공백 면을 아예 안 만든다.

시스템 서체의 폭은 이 머신에 그 파일이 있을 때만 잴 수 있다. 없으면 지난번에 잰 값(`scripts/fonts-fallback.json`
의 `systems`)을 그대로 쓰고 그렇다고 알린다. 아이폰 · 맥 · 윈도의 한글 시스템 글꼴은 이 머신에 없어 확인 안 함이다.

입력: 명령줄 첫 인자 JSON — {faces:[{family, src, chars, skip}], systems:[{id, parts, local, full_name, file, index}], stored}
출력: 마지막 줄 JSON — {systems, rules, failures, notes}
"""
import json
import sys

from fontTools.ttLib import TTFont

PARTS = [
    ("space", [(0x20, 0x20)]),
    # 라틴은 넷으로 나눈다 — 진짜 서체와 Arial 계열의 폭 비율이 글자 종류마다 크게 달라서다(Jua 대문자 0.897 ·
    # 소문자 0.981 · 숫자 1.035 · 문장부호 1.099). 한 값(0.997)으로 맞추면 제목에 많은 대문자 낱말이 10% 넓어져,
    # VPN 3편 모바일 제목이 글꼴 전후로 3줄 → 2줄이 됐다(S6 1차).
    ("upper", [(0x41, 0x5A)]),
    ("lower", [(0x61, 0x7A)]),
    ("digit", [(0x30, 0x39)]),
    ("punct", [(0x21, 0x2F), (0x3A, 0x40), (0x5B, 0x60), (0x7B, 0x7E)]),
    ("hangul", [(0xAC00, 0xD7A3)]),
]


def in_part(cp, spans):
    return any(a <= cp <= b for a, b in spans)


def chrome_metrics(font):
    """크롬이 고르는 세로 지표(em 단위) — USE_TYPO_METRICS 비트가 있으면 OS/2 typo, 없으면 hhea."""
    upm = font["head"].unitsPerEm
    os2 = font["OS/2"]
    if os2.fsSelection & (1 << 7):
        a, d, g = os2.sTypoAscender, -os2.sTypoDescender, os2.sTypoLineGap
    else:
        hh = font["hhea"]
        a, d, g = hh.ascent, -hh.descent, hh.lineGap
    return a / upm, d / upm, g / upm


def advances(font):
    upm = font["head"].unitsPerEm
    cmap, hmtx = font.getBestCmap(), font["hmtx"]
    return lambda ch: (hmtx[cmap[ord(ch)]][0] / upm) if ord(ch) in cmap else None


def measure_system(sys_cfg):
    """시스템 서체의 공백 · 라틴 글자별 폭과 한글 음절 폭. 한글은 글자마다 같아야 한다(다르면 표를 글자별로 바꿔야 한다)."""
    font = TTFont(sys_cfg["file"], fontNumber=sys_cfg.get("index", 0), lazy=True)
    adv = advances(font)
    hangul = {adv(chr(cp)) for cp in range(0xAC00, 0xD7A4)} - {None}
    return {
        "full_name": font["name"].getDebugName(4),
        "space": adv(" "),
        "latin": {chr(cp): adv(chr(cp)) for cp in range(0x21, 0x7F) if adv(chr(cp)) is not None},
        "hangul": sorted(hangul),
    }


def ranges_css(spans, skip):
    """범위에서 skip 글자를 뺀 unicode-range 문자열."""
    cps = sorted(cp for a, b in spans for cp in range(a, b + 1) if chr(cp) not in skip)
    out, start, prev = [], None, None
    for cp in cps + [None]:
        if start is None:
            start = prev = cp
            continue
        if cp is not None and cp == prev + 1:
            prev = cp
            continue
        out.append(f"U+{start:X}" if start == prev else f"U+{start:X}-{prev:X}")
        start = prev = cp
    return ", ".join(out)


def pct(x):
    return round(x * 100, 1)


def main():
    cfg = json.loads(sys.argv[1])
    failures, notes = [], []
    stored = (cfg.get("stored") or {}).get("systems") or {}

    systems = {}
    for s in cfg["systems"]:
        if s.get("file"):
            m = measure_system(s)
            if m["full_name"] != s["full_name"]:
                failures.append(f"예비 시스템 서체 {s['id']} — {s['file']} 의 이름이 «{m['full_name']}» 다(«{s['full_name']}» 를 기대했다).")
                continue
            if "hangul" in s["parts"] and len(m["hangul"]) != 1:
                failures.append(f"예비 시스템 서체 {s['id']} 의 한글 폭이 글자마다 다르다({m['hangul'][:4]}…) — 한 값으로 못 맞춘다.")
                continue
            systems[s["id"]] = {
                "parts": s["parts"], "local": s["local"], "space": m["space"],
                "hangul": m["hangul"][0] if len(m["hangul"]) == 1 else None, "latin": m["latin"], "measured": True,
            }
        elif s["id"] in stored:
            systems[s["id"]] = {**stored[s["id"]], "parts": s["parts"], "local": s["local"], "measured": False}
            notes.append(f"{s['id']}({s['full_name']}) 가 이 머신에 없어 지난번에 잰 폭을 썼다")
        else:
            failures.append(f"예비 시스템 서체 {s['id']}({s['full_name']}) 가 이 머신에 없고 지난번에 잰 값도 없다.")

    rules = []
    for f in cfg["faces"]:
        font = TTFont(f["src"], lazy=True)
        real = advances(font)
        asc, desc, gap = chrome_metrics(font)
        skip = set(f.get("skip", ""))
        chars = [c for c in dict.fromkeys(f["chars"]) if c not in skip]
        for sid, sm in systems.items():
            parts = []
            for name, spans in PARTS:
                if name not in sm["parts"]:
                    continue
                mine = [c for c in chars if in_part(ord(c), spans) and real(c) is not None]
                if name == "space":
                    fb = lambda c: sm["space"]
                elif name == "hangul":
                    fb = lambda c: sm["hangul"]
                else:
                    fb = lambda c: sm["latin"].get(c)
                mine = [c for c in mine if fb(c)]
                if not mine:
                    continue
                ratio = sum(real(c) for c in mine) / sum(fb(c) for c in mine)
                parts.append({
                    "part": name,
                    "range": ranges_css(spans, skip),
                    "chars": len(mine),
                    "size_adjust": pct(ratio),
                    "ascent": pct(asc / ratio),
                    "descent": pct(desc / ratio),
                    "line_gap": pct(gap / ratio),
                })
            if parts:
                rules.append({"family": f"{f['family']} Fallback {sid}", "of": f["family"], "system": sid, "local": sm["local"], "parts": parts})
        notes.append(
            f"{f['family']} — 지표 ascent {asc:.3f} · descent {desc:.3f} · line-gap {gap:.3f} · "
            + " / ".join(f"{r['system']} " + " ".join(f"{p['part']} {p['size_adjust']}%" for p in r["parts"]) for r in rules if r["of"] == f["family"])
        )

    public = {k: {kk: vv for kk, vv in v.items() if kk != "measured"} for k, v in systems.items()}
    print(json.dumps({"systems": public, "rules": rules, "failures": failures, "notes": notes}, ensure_ascii=False))


if __name__ == "__main__":
    main()
