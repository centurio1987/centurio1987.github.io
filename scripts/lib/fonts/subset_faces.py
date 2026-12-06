"""구글에서 받던 서체 면을 원본에서 직접 자른다 (KAN-060 S3).

입력: JSON {"work", "faces": [{"id", "src", "glyph_file", "out", "axis"?}, ...]}  (argv[1])
출력: 마지막 줄에 JSON {"faces": [{"id", "bytes", "glyphs"}], "failures": [...]}

**모양을 구글이 보내던 것과 같게 두는 것이 이 파일의 일이다.** 글꼴이 다 온 뒤의 화면이 전과 같아야
하므로(KAN-060 끝난 기준), 줄이는 것은 글자 수뿐이고 나머지는 원본 그대로 둔다.

- 레이아웃 기능을 **전부** 남긴다(`*`). Gowun Dodum 은 fontTools 기본 집합으로 자르지만(`bake.py`),
  구글은 원본의 기능을 그대로 보냈다 — 기본 집합에 없는 기능(예: `tnum`, `EspOverheadLab.tsx` 가
  `tabular-nums` 로 쓴다)을 지면이 쓰면 화면이 바뀐다.
- 힌팅을 남긴다. 구글은 윈도에 힌트가 든 파일을 보낸다 — 버리면 윈도에서 라틴이 흐려진다.
- 가변 서체(JetBrains Mono)는 **가변 글꼴 그대로** 두고 굵기 축만 구글이 보내던 범위로 좁힌다(`axis`).
  굵기마다 고정 파일로 뽑으면 윤곽 좌표가 정수로 반올림돼 화면이 바뀐다 — 근거는 `faces.ts` 의
  `ServedFile` 주석.
"""
import json
import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer


def keep_untouched_side(src: TTFont, inst: TTFont, lo: float, default: float, hi: float) -> None:
    """축을 좁혀도 **안 바뀐 쪽의 변화는 원본 그대로** 둔다 — 구글이 그렇게 보냈다.

    기본값이 원본과 같고 한쪽 끝도 원본과 같으면, 그쪽 영역의 정규화 좌표가 그대로라 변화 값을 다시 계산할
    이유가 없다. 그런데 instancer 는 모든 변화를 다시 펼친다(`optimize=False`) — 원본에서 추론하게 둔 점이
    정수로 박혀 렌더링 때 반올림이 갈린다. 실측(2026-12-07): 축 400~800 파일이 구글과 229자 중 189자만
    같았고, 위쪽 변화를 원본 그대로 두니 227자가 같았다. 축 400~500 파일은 위쪽 끝이 바뀌므로 다시
    계산한 값이 맞다(229자 모두 같음).
    """
    axis = next(a for a in src["fvar"].axes if a.axisTag == "wght")
    if default != axis.defaultValue:
        return
    keep = {"+": hi == axis.maxValue, "-": lo == axis.minValue}
    if not any(keep.values()):
        return
    side = lambda v: "+" if v.axes["wght"][1] > 0 else "-"  # noqa: E731 — 꼭짓점(peak)의 부호
    sv, iv = src["gvar"].variations, inst["gvar"].variations
    for name in list(iv.keys()):
        kept = [v for v in sv.get(name, []) if keep[side(v)]]
        rest = [v for v in iv[name] if not keep[side(v)]]
        iv[name] = kept + rest


def main() -> None:
    cfg = json.loads(sys.argv[1])
    report = {"faces": [], "failures": []}
    for f in cfg["faces"]:
        try:
            src = f["src"]
            if f.get("axis"):
                lo, default, hi = f["axis"]
                font = TTFont(src)
                # 저장 시각을 원본 그대로 둔다(`recalcTimestamp=False`). 기본값이면 `save` 가 `head.modified` 를
                # 지금 시각으로 바꿔서, 같은 글자로 다시 구워도 파일이 매번 달라졌다(KAN-060 S5 에서 찾았다).
                inst = instancer.instantiateVariableFont(
                    TTFont(src, recalcTimestamp=False), {"wght": (lo, default, hi)}, updateFontNames=False, optimize=False,
                )
                keep_untouched_side(font, inst, lo, default, hi)
                src = os.path.join(cfg["work"], f"{f['id']}.ttf")
                inst.save(src)
            subset.main([
                src,
                f"--text-file={f['glyph_file']}",
                "--flavor=woff2",
                "--layout-features=*",
                "--name-IDs=*",
                f"--output-file={f['out']}",
            ])
            out = TTFont(f["out"])
            report["faces"].append({"id": f["id"], "bytes": os.path.getsize(f["out"]), "glyphs": len(out.getBestCmap())})
        except Exception as e:  # noqa: BLE001 — 면 하나가 죽어도 나머지는 보고한다
            report["failures"].append(f"{f['id']}: {type(e).__name__}: {e}")
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()
