"""从力流模型仓库的 web/ 目录取数据，生成这个展示网页用的文件。

用法：python3 更新数据.py 力流模型仓库的路径
只取公开展示需要的字段；完整工作台里去掉了只有本机才能用的部分。
"""
import json, re, sys
from pathlib import Path

src, out = Path(sys.argv[1]) / "web", Path(__file__).parent
read = lambda f: json.loads((src / "data" / f).read_text("utf-8"))


def write(name, value):
    p = out / name
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(f"{name}  {p.stat().st_size / 1000:.0f} KB")


def total(t, w):      # 和工作台的综合分同一个算法
    m, c, a = t["mech"], t["cont"], t["form"]
    v = .75 * (w["mech"] * m + w["cont"] * c + w["form"] * a) / sum(w.values()) + .25 * min(m, c, a)
    return v if t["ok"] else v - .04 - .12 * t["violation"]


def slim(t):
    return {"paths": t["paths"], "hot": [q[:3] for q in t["hot"]], "ok": t["ok"], "violation": t["violation"], "radius": t["radius"],
            "strands": t["strands"], "length": t["length"], "stiffness": round(t["detail"]["stiffness"], 1), "merit": t.get("merit")}


SHOW = {"straight": "直线铺放", "streamline": "应力流线", "fixed": "固定权重搜索", "caio": "CAIO", "agent_balanced": "智能体"}

assert "return t.ok ? v : v - .04 - .12 * t.violation" in (src / "app.js").read_text("utf-8"), "工作台的综合分公式变了，上面的 total 要跟着改"

parts = []
for c in read("index.json"):
    d = read(c["file"])
    w = d["runs"]["balanced"]["weights"]
    for k in SHOW:
        d["methods"][k]["merit"] = round(total(d["methods"][k], w), 3)
    g = d["grid"]
    parts.append({"id": d["id"], "name": d["name"], "description": d["description"], "bounds": d["bounds"], "outline": d["outline"], "holes": d["holes"],
                  "supports": d["supports"], "loads": d["loads"], "grid": {k: g[k] for k in ("x0", "y0", "h", "nx", "ny", "top", "stress")},
                  "min_radius": d["process"]["min_radius"], "methods": {k: slim(d["methods"][k]) for k in SHOW}})
    if d["id"] == "lug":
        q = d["runs"]["balanced"]["log"][1]
        base = d["trials"][q["base"]]
        example = {"part": "lug", "where": q["where"], "problem": q["problem"], "severity": q["severity"], "reason": q["reason"], "chosen": q["chosen"], "base": slim(base) | {"merit": q["before"]["merit"]},
                   "options": [slim(d["trials"][o["trial"]]) | {"action": o["action"], "merit": o["merit"], "violation": o["V"]} for o in q["options"]]}
write("data/parts.json", {"names": SHOW, "parts": parts, "example": example})

e = read("evolution.json")
x = e["exam"]
keep = ("evolved", "caio", "straight")
rows = {}
for r in x["rows"]:
    if r["method"] in keep:
        rows.setdefault(r["part"], {})[r["method"]] = {k: r[k] for k in ("merit", "ok", "stiffness", "strands", "length")}
write("data/exam.json", {
    "summary": {k: {"mean": v["mean"], "ok": v["ok"], "of": v["of"]} for k, v in x["summary"].items()},
    "together": x["together"],
    "earlier": [{"paper": p["paper"], "summary": {k: {"mean": v["mean"], "ok": v["ok"], "of": v["of"]} for k, v in p["summary"].items()}} for p in e["earlier"]],
    "parts": [p | {"rows": rows[p["id"]]} for p in x["parts"]]})
write("data/exam-paths.json", {f'{p["id"]}/{m}': x["draw"][f'{p["id"]}/{m}']["paths"] for p in x["parts"] for m in keep})

# ---- 完整工作台：只留“方案”和“打印后迭代”两页，去掉本机运行、大模型接入和升级过程
wb = out / "workbench"
for c in read("index.json"):
    for f in (c["file"], "loop_" + c["file"]):
        write(f"workbench/data/{f}", read(f))
write("workbench/data/index.json", read("index.json"))


def cut(s, a, b, new=""):
    i, j = s.index(a), s.index(b, s.index(a))
    return s[:i] + new + s[j:]


app = (src / "app.js").read_text("utf-8")
app = cut(app, "async function live() {", "// ---------------------------------------------------------------- 三个页面之间切换")
app = app.replace(").then(live).catch(", ").catch(").replace("'；live(); }", "' }").replace("e.message; live(); }", "e.message; }")
app = app.replace(", evolve: '自我升级'", "").replace("所有数值都来自仿真。", "所有数值都来自仿真，还没有实物试验。")
app = re.sub(r"\n  if \(S\.live\) \{[^\n]*", "", app)
app = re.sub(r"function story\(\) \{.*?\n\}\n", "function story() { $('#story').hidden = true; }\n", app, flags=re.S)
# 手机竖屏：图更满，散点图上放不下的名字改成编号，写在图下面
for a, b in ((" / u, (H - 76) / v)", None), ("(W - 60) * r + 100", "(W - EDGE()) * r + 100"), ("W < 500 ? 230 : 330", "W < 500 ? 170 : 330"),
             ("Math.min((W - 60) / u", "Math.min((W - EDGE()) / u"), ("let W = 0, H = 0, K = 1, dpr = 1;", "let W = 0, H = 0, K = 1, dpr = 1;\nconst EDGE = () => W < 500 ? 14 : 60;"),
             ("same.map(q => {\n", "same.map((q, no) => {\n"), ("right = x > w - 170;", "small = w < 500, right = !small && x > w - 170;"),
             ("Math.abs(u[0] - x) < 190", "Math.abs(u[0] - x) < (small ? 26 : 190)"), ("}, q.n + (q.t.ok ? '' : '（不合格）'))", "}, small ? no + 1 : q.n + (q.t.ok ? '' : '（不合格）'))"),
             ("    })));\n}\nfunction params()", "    })), h('ol', { id: 'names' }, same.map((q, no) => h('li', {}, h('b', {}, no + 1), q.n + (q.t.ok ? '' : '（不合格）')))));\n}\nfunction params()")):
    assert app.count(a) == 1, f"工作台源码变了，手机适配要跟着改：{a}"
    app = app if b is None else app.replace(a, b)
views = cut((src / "views.js").read_text("utf-8"), "// ---------------------------------------------------------------- 自我升级", "let W0 = innerWidth")
html = (src / "index.html").read_text("utf-8")
html = cut(html, '<section id="live"', '<main class="band"').replace('<section class="band" id="evolve" data-view="evolve" hidden></section>\n', "")
html = re.sub(r'<meta name="claude:search"[^>]*>\n', '<meta name="robots" content="noindex">\n', html)
html = html.replace('<link rel="stylesheet" href="style.css">', '<link rel="stylesheet" href="style.css">\n<link rel="stylesheet" href="mobile.css">')
for a, b in (('<link rel="stylesheet" href="mobile.css">', '<link rel="stylesheet" href="mobile.css">\n<link rel="stylesheet" href="../guide.css">'),      # 新手引导
             ('<nav id="views" aria-label="看哪一部分"></nav>', '<nav id="views" aria-label="看哪一部分"></nav>\n    <button class="g-again" type="button">使用说明</button>'),
             ('<script src="views.js"></script>', '<script src="views.js"></script>\n<script src="../guide.js"></script>\n<script src="guide-steps.js"></script>')):
    assert html.count(a) == 1, f"工作台页面变了，引导要跟着改：{a}"
    html = html.replace(a, b)
html = html.replace("<h1>力流工作台</h1>", '<h1><a href="../" style="color:inherit;text-decoration:none">← 力流工作台</a></h1>')
css = (src / "style.css").read_text("utf-8")
pair = re.compile(r"light-dark\((#\w+),\s*(#\w+)\)")   # 旧一点的手机浏览器不认识 light-dark()
root = re.search(r":root\{.*?\}", css, re.S).group(0)
dark = re.sub(r"color-scheme:[^;]*;", "", pair.sub(r"\2", root))
css = css.replace(root, pair.sub(r"\1", root) + "\n@media(prefers-color-scheme:dark){" + dark + "}")
assert not pair.search(css), "还有没转换的 light-dark()"
for n, t in (("app.js", app), ("views.js", views), ("index.html", html), ("style.css", css)):
    (wb / n).write_text(t, "utf-8")
