"""원본 서체들의 글자 표(cmap)를 JSON 으로 낸다 — `collect.ts` 가 「이 면이 이 글자를 그리는가」를 정할 때 읽는다.

입력: JSON {"<원본 id>": "<ttf 경로>", ...}  (argv[1])
출력: 마지막 줄에 JSON {"<원본 id>": [코드포인트, ...], ...}

왜 원본의 표인가. 지금 사이트가 보내는 파일(구글의 조각 · 우리가 자른 파일)의 표로 정하면, 그 파일에
아직 없는 글자는 영영 모이지 않는다 — 새 글에 나온 글자가 다음 굽기에서도 빠진다.
"""
import json
import sys

from fontTools.ttLib import TTFont


def main() -> None:
    cfg = json.loads(sys.argv[1])
    out = {}
    for sid, path in cfg.items():
        out[sid] = sorted(TTFont(path, lazy=True).getBestCmap().keys())
    print(json.dumps(out))


if __name__ == "__main__":
    main()
