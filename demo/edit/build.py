"""Tempo edit of the build video, following demo/edit/design-memo.md (box table).

Builds out/edit/rough.mp4 (raw captures cut / sped / frozen, no text) and
out/edit/events.json + scenarios/tempo-cut.json for the recorder's file source,
which adds the window frame, captions, titles and click markers in one render.
Run from the repo root: python3 demo/edit/build.py
"""
import json
import os
import subprocess

FPS = 30
W, H = 1440, 900
OUT = "out/edit"
os.makedirs(OUT, exist_ok=True)

SRC = {
    "b1": "out/board-01-harness-spec-plan.project/capture.mp4",
    "b2": "out/board-02-implement.project/capture.mp4",
    "app": "out/app-demo.project/capture.mp4",
    "b3": "out/board-03-review-release.project/capture.mp4",
}

# Box table: (box, source, start s, end s, speed | None for freeze, freeze seconds, caption, title)
CUTS = [
    ("起", "b1", 1.0, None, None, 2.5, "「Vikunja を作って」から始める", "依頼は1行だけ"),
    ("承1", "b1", 0.0, 213.0, 36, None, "書く前に質問し、受け入れ条件25件の仕様にする", None),
    ("承2", "b2", 0.0, 1098.0, 130, None, "2体のエージェントが server と web を並列に実装", None),
    # 承3: captions come from the app's own events. Repetitive input (register, 3 task adds) runs faster.
    ("承3a", "app", 1.5, 8.0, 2.5, None, None, None),
    ("承3b", "app", 8.0, 14.1, 2.0, None, None, None),
    ("承3c", "app", 14.1, 30.3, 1.4, None, None, None),
    ("承4", "b3", 0.0, 330.0, 110, None, "書いた本人ではなく、記憶を持たないレビュアーが見る", None),
    ("転", "b3", 336.0, None, None, 4.5, "51件目以降が消える／保存のたびに期限が書き換わる", "差し戻し"),
    ("結1", "b3", 336.0, 832.0, 124, None, "指摘を再現するテストを書いてから直す", None),
    ("結2", "b3", 832.0, 1240.0, 100, None, "別の目がもう一度確かめて APPROVE", None),
    ("結3", "app", 30.2, None, None, 3.0, "仕様25件・80 tests・レビュー2回", "Vikunja クローン"),
]

inputs, filters, labels = [], [], []
events, titles = [], []
t = 0.0  # output timeline (seconds)
for i, (box, src, start, end, speed, freeze, caption, title) in enumerate(CUTS):
    inputs += ["-i", SRC[src]]
    norm = f"scale={W}:{H},setsar=1,fps={FPS}"
    if freeze is not None:
        n = int(freeze * FPS)
        dim = ",eq=brightness=-0.25:saturation=0.6" if title else ""
        f = f"[{i}:v]trim=start={start}:duration=0.1,setpts=PTS-STARTPTS,{norm},trim=end_frame=1,loop=loop={n - 1}:size=1:start=0,setpts=N/{FPS}/TB{dim}[v{i}]"
        dur = freeze
    else:
        dur = (end - start) / speed
        f = f"[{i}:v]trim=start={start}:end={end},setpts=(PTS-STARTPTS)/{speed},{norm}[v{i}]"
    filters.append(f)
    labels.append(f"[v{i}]")
    if caption:
        events.append({"tMs": int((t + 0.15) * 1000), "kind": "mark", "caption": caption})
    if title:
        titles.append({"text": title, "startMs": int(t * 1000), "endMs": int((t + min(dur, 2.2)) * 1000)})
    if src == "app" and freeze is None:
        # Re-map the app recording's click/type events (markers, zoom, captions) onto the cut.
        app = json.load(open("out/app-demo.project/events.json"))
        for e in app if isinstance(app, list) else app["events"]:
            if not (start <= e["tMs"] / 1000 <= end):
                continue
            e2 = dict(e)
            e2["tMs"] = int((t + (e["tMs"] / 1000 - start) / speed) * 1000)
            e2.pop("redact", None)
            if e2["kind"] == "navigate":
                e2["kind"] = "mark"
                e2.pop("point", None)
            events.append(e2)
    print(f"{box:4} {t:6.1f}s +{dur:5.1f}s  {caption or ''}")
    t += dur

filters.append("".join(labels) + f"concat=n={len(CUTS)}:v=1:a=0[out]")
subprocess.run(
    ["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", ";".join(filters), "-map", "[out]",
     "-c:v", "libx264", "-crf", "18", "-preset", "fast", "-pix_fmt", "yuv420p", f"{OUT}/rough.mp4"],
    check=True,
)
events.sort(key=lambda e: e["tMs"])
json.dump(events, open(f"{OUT}/events.json", "w"), ensure_ascii=False, indent=1)
scenario = {
    "name": "tempo-cut",
    "source": {"type": "file", "path": f"{OUT}/rough.mp4", "events": f"{OUT}/events.json"},
    "edit": {
        "zoom": {"depth": 1, "leadMs": 300, "holdMs": 900},
        "captionFontSize": 34,
        "titleFontSize": 72,
        "titles": titles,
    },
    "output": {"path": "out/vikunja-cleanroom-tempo.mp4", "quality": "good"},
}
json.dump(scenario, open("scenarios/tempo-cut.json", "w"), ensure_ascii=False, indent=2)
print(f"total {t:.1f}s, events {len(events)}, titles {len(titles)}")
