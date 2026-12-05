#!/usr/bin/env python3
"""檢查 data/ 底下的 JSON 是否格式正確、每日情報是否齊全。部署前自動執行。"""
import json, pathlib, sys

root = pathlib.Path(__file__).resolve().parent.parent / "data"
errors = []

def load(p):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception as e:
        errors.append(f"{p.relative_to(root.parent)}：JSON 格式錯誤（{e}）")
        return None

for p in sorted(root.rglob("*.json")):
    load(p)

idx = load(root / "news" / "index.json") or {"issues": []}
cats = {"台積電", "CPO", "供應鏈", "公司"}
for d in idx.get("issues", []):
    p = root / "news" / f"{d}.json"
    if not p.exists():
        errors.append(f"news/index.json 列了 {d}，但找不到 data/news/{d}.json")
        continue
    is_ = load(p)
    if not is_:
        continue
    for k in ("issue", "date", "headline", "items", "implications", "next"):
        if k not in is_:
            errors.append(f"data/news/{d}.json 缺少欄位 {k}")
    for i, it in enumerate(is_.get("items", [])):
        if it.get("category") not in cats:
            errors.append(f"data/news/{d}.json 第 {i+1} 則 category 必須是 {sorted(cats)}")

src = load(root / "sources.json") or {}
for s in load(root / "sites.json") or []:
    for sid in s.get("sources", []):
        if sid not in src:
            errors.append(f"sites.json「{s.get('name')}」引用不存在的來源 {sid}")

if errors:
    print("\n".join(errors)); sys.exit(1)
print(f"資料檢查通過：{len(idx.get('issues', []))} 期情報。")
