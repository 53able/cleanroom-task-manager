"""Tempo edit of the build video (see demo/edit/design-memo.md for the box table).

Every shot is normalised to 1920x1080: the footage sits in a 1504x940 area at the top
(cropped to the part of the board that matters, so text stays legible) and a caption
band (HTML rendered by the browser, so Japanese uses the system font) sits below it.
Cards are full-frame HTML renders. Scenes are joined with short cross-fades.

Run from the repo root: python3 demo/edit/build.py   (needs ffmpeg and agent-browser)
"""
import json
import os
import subprocess
import urllib.parse

ROOT = os.getcwd()
OUT = "out/edit"
IMG = f"{OUT}/img"
CLIP = f"{OUT}/clips"
FINAL = "out/vikunja-cleanroom-tempo.mp4"
FPS = 30
BG = "0x0f1218"
AREA_W, AREA_H, AREA_X = 1504, 940, 208  # 16:10 footage area above the caption band
XFADE = 0.35
os.makedirs(IMG, exist_ok=True)
os.makedirs(CLIP, exist_ok=True)

B1 = "out/board-01-harness-spec-plan.project/capture.mp4"
B2 = "out/board-02-implement.project/capture.mp4"
B3 = "out/board-03-review-release.project/capture.mp4"
APP = "out/app-demo.project/capture.mp4"  # raw app footage; markers are drawn below from events.json
APP_EVENTS = json.load(open("out/app-demo.project/events.json"))
# The recorder's burned-in markers stay ~1.2 s after a click and end up on the next screen.
# Ours lead up to the action and end right after it, before the UI changes.
MARK = {"click": (0.45, 0.10), "type": (0.15, 0.40)}  # seconds before / after the event
MARK_COLOR, MARK_PAD, MARK_T = "0xF5C518", 5, 4

# Crop boxes (x, y, w, h) on the 1440x900 board, all 16:10 so they scale into the footage area.
# The 5th value lists edges where the crop cuts through content; those edges fade into the background.
FULL = (0, 0, 1440, 900, "")      # whole board (1440 -> 1504 is about native size, so it stays legible)
TASKS = (20, 186, 752, 470, "")    # task list: shows tasks ticking off
ACTIVITY = (768, 404, 656, 410, "b")  # activity log: newest event on top

# Scenes: list of shots. Shots inside a scene are hard-cut; scenes are cross-faded.
# shot = (source, start, end, speed, crop, chip, tone, caption, skill, sub) | ("card", kind, seconds)
SCENES = [
    [("card", "open", 8.0)],
    [("card", "premise", 15.0)],
    [(B1, 146, 182, 4, FULL, "仕様・計画", "", "書く前に質問し、受け入れ条件25件の仕様と11個のタスクにする",
      "spec-interviewer", "強調が plan-and-decompose（計画）へ移り、作業ログに「spec.md 完成: AC25件」、左に T1〜T11 が出る")],
    [(B2, 0, 1098, 110, TASKS, "実装", "", "2体のエージェントが server と web を並列に実装",
      "task-executor-handoff", "T1〜T6 が server、T7〜T10 が web。2体が並行して埋める。T11 は結合後")],
    [
        (APP, 1.5, 6.9, 1.2, None, "動作確認", "ok", "新規登録して、ログインする", "", "黄色の枠が、いま操作している箇所"),
        (APP, 8.2, 14.0, 1.2, None, "動作確認", "ok", "プロジェクトを作り、タスクを3件追加する", "", "タスクは Enter で続けて追加できる"),
        (APP, 14.0, 20.4, 1.0, None, "動作確認", "ok", "タスク #2 の期限・優先度・ラベル・列を編集して保存する",
         "", "編集は右の詳細パネルで行い、「保存」でまとめて送る"),
        (APP, 20.4, 24.9, 0.85, None, "動作確認", "ok", "タスク #3 を完了にすると、カンバンの Done 列へ移る", "", "完了の印と Done 列は連動している"),
    ],
    [(B3, 0, 340, 45, ACTIVITY, "レビュー", "", "書いた本人ではなく、実装の会話を知らない別のレビュアーが見る",
      "adversarial-review-gate", "画面は作業ログ（実際の時:分）。最上段が最新：「2人の独立レビュアーで並列レビュー中」")],
    [("card", "turn", 18.0)],
    [(B3, 336, 850, 62, ACTIVITY, "修正", "", "server と web の指摘を修正し、指摘ごとにテストを足す",
      "task-executor-handoff", "ログに、レビュー結果（00:29）と server・web の修正（00:33・00:36）が積まれる")],
    [
        (B3, 850, 1185, 60, ACTIVITY, "再レビュー", "", "直ったかどうかを、別の目がもう一度確かめる",
         "adversarial-review-gate", "ログに「修正1回目完了（80 tests）」と、リリース前確認の下書きが出る"),
        (B3, 1185, 1240, 14, ACTIVITY, "再レビュー", "ok", "再レビューで APPROVE",
         "adversarial-review-gate", "「00:43 再レビュー APPROVE」の行。その上に振り返り（00:44）が積まれる"),
    ],
    [("card", "end", 10.0)],
]


def sh(*args):
    subprocess.run(list(args), check=True)


def render_png(params: dict, w: int, h: int, path: str):
    # A distinct query string forces a real page load (a hash-only change would not re-run the script).
    query = urllib.parse.urlencode({"v": os.path.basename(path)})
    url = "file://" + os.path.join(ROOT, "demo/edit/overlay.html") + "?" + query + "#" + urllib.parse.urlencode(params)
    sh("agent-browser", "--session", "overlay", "set", "viewport", str(w), str(h))
    sh("agent-browser", "--session", "overlay", "open", url)
    sh("agent-browser", "--session", "overlay", "wait", "300")
    sh("agent-browser", "--session", "overlay", "screenshot", path)


def card_clip(kind: str, seconds: float, path: str) -> float:
    png = f"{IMG}/card-{kind}.png"
    render_png({"kind": kind}, 1920, 1080, png)
    sh("ffmpeg", "-v", "error", "-y", "-loop", "1", "-t", str(seconds), "-i", png,
       "-vf", f"scale=1920:1080,fps={FPS},format=yuv420p", "-c:v", "libx264", "-crf", "16", "-preset", "fast", path)
    return seconds


def markers(src, start, end, speed) -> str:
    """drawbox filters (in scaled footage coordinates, shot-local time) for events inside the shot."""
    if src != APP:
        return ""
    evs = [e for e in APP_EVENTS if e["kind"] in MARK and e.get("rect") and start <= e["tMs"] / 1000 < end]
    out = []
    for k, e in enumerate(evs):
        t = e["tMs"] / 1000
        pre, post = MARK[e["kind"]]
        a, b = max(t - pre, start), min(t + post, end)
        if k + 1 < len(evs):  # never overlap the next marker
            nt = evs[k + 1]["tMs"] / 1000
            b = min(b, nt - MARK[evs[k + 1]["kind"]][0])
        if b <= a:
            continue
        r = e["rect"]
        x, y = round(r["x"] * AREA_W) - MARK_PAD, round(r["y"] * AREA_H) - MARK_PAD
        w, h = round(r["w"] * AREA_W) + 2 * MARK_PAD, round(r["h"] * AREA_H) + 2 * MARK_PAD
        la, lb = (a - start) / speed, (b - start) / speed
        out.append(f",drawbox=x={x}:y={y}:w={w}:h={h}:color={MARK_COLOR}:t={MARK_T}:enable='between(t,{la:.3f},{lb:.3f})'")
    return "".join(out)


def shot_clip(i: int, src, start, end, speed, crop, chip, tone, caption, skill, sub, path: str) -> float:
    band = f"{IMG}/band-{i:02d}.png"
    render_png({"kind": "band", "chip": chip, "tone": tone, "text": caption, "skill": skill, "sub": sub}, 1920, 140, band)
    crop_f = f"crop={crop[2]}:{crop[3]}:{crop[0]}:{crop[1]}," if crop else ""
    edges = crop[4] if crop else ""
    # Background-coloured ramps (alpha 0 -> 255) laid over the edges the crop cuts through.
    fades, chain, last = [], "", "a"
    if "r" in edges:
        fades.append((f"color=c={BG}:s=240x{AREA_H}:r={FPS},format=rgba,geq=r=15:g=18:b=24:a='255*X/W'", AREA_X + AREA_W - 240, 0))
    if "b" in edges:
        fades.append((f"color=c={BG}:s={AREA_W}x160:r={FPS},format=rgba,geq=r=15:g=18:b=24:a='255*Y/H'", AREA_X, AREA_H - 160))
    for k, (src_f, x, y) in enumerate(fades):
        chain += f";{src_f}[f{k}];[{last}][f{k}]overlay={x}:{y}:shortest=1[e{k}]"
        last = f"e{k}"
    vf = (
        f"[0:v]trim=start={start}:end={end},setpts=(PTS-STARTPTS)/{speed},fps={FPS},"
        f"{crop_f}scale={AREA_W}:{AREA_H}:flags=lanczos,setsar=1{markers(src, start, end, speed)}[v];"
        f"color=c={BG}:s=1920x1080:r={FPS}[bg];"
        f"[bg][v]overlay={AREA_X}:0:shortest=1[a]{chain};[{last}][1:v]overlay=0:{AREA_H}[o];[o]format=yuv420p[out]"
    )
    sh("ffmpeg", "-v", "error", "-y", "-i", src, "-i", band, "-filter_complex", vf, "-map", "[out]",
       "-c:v", "libx264", "-crf", "16", "-preset", "fast", path)
    return (end - start) / speed


scene_files, scene_durs, n = [], [], 0
for s_i, scene in enumerate(SCENES):
    parts = []
    for shot in scene:
        n += 1
        path = f"{CLIP}/{n:02d}.mp4"
        dur = card_clip(shot[1], shot[2], path) if shot[0] == "card" else shot_clip(n, *shot, path)
        parts.append((path, dur))
        print(f"scene {s_i} shot {n:02d} {dur:5.2f}s")
    if len(parts) == 1:
        scene_files.append(parts[0][0])
        scene_durs.append(parts[0][1])
    else:  # hard cuts inside a scene
        lst = f"{CLIP}/scene-{s_i}.txt"
        open(lst, "w").write("".join(f"file '{os.path.abspath(p)}'\n" for p, _ in parts))
        path = f"{CLIP}/scene-{s_i}.mp4"
        sh("ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", path)
        scene_files.append(path)
        scene_durs.append(sum(d for _, d in parts))
subprocess.run(["agent-browser", "--session", "overlay", "close"], capture_output=True)

# Cross-fade scenes.
inputs, chain, acc = [], [], scene_durs[0]
for f in scene_files:
    inputs += ["-i", f]
prev = "0:v"
for k in range(1, len(scene_files)):
    label = f"x{k}"
    chain.append(f"[{prev}][{k}:v]xfade=transition=fade:duration={XFADE}:offset={acc - XFADE:.3f}[{label}]")
    acc += scene_durs[k] - XFADE
    prev = label
sh("ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", ";".join(chain), "-map", f"[{prev}]",
   "-c:v", "libx264", "-crf", "20", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", FINAL)
print(f"total {acc:.1f}s -> {FINAL}")
