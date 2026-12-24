"""Lists the licence of every shipped dependency. Usage: python scripts/notices.py <app folder with node_modules> <hub python>"""
import collections
import json
import subprocess
import sys
from pathlib import Path

app, py = Path(sys.argv[1]), sys.argv[2]
lock = json.loads((app / "package-lock.json").read_text(encoding="utf-8"))["packages"]
npm = collections.defaultdict(set)
for path, p in lock.items():
    if not path or p.get("dev") or not (app / path / "package.json").exists():
        continue
    meta = json.loads((app / path / "package.json").read_text(encoding="utf-8"))
    lic = meta.get("license") or meta.get("licenses") or "not stated"
    if isinstance(lic, list): lic = " OR ".join(x.get("type", str(x)) if isinstance(x, dict) else str(x) for x in lic)
    if isinstance(lic, dict): lic = lic.get("type", "not stated")
    npm[lic].add(f"{path.split('node_modules/')[-1]} {meta.get('version', '')}")
code = r'''
import importlib.metadata as m, json, re, tomllib, pathlib
from packaging.requirements import Requirement
want=[Requirement(r) for r in tomllib.loads(pathlib.Path("hub/pyproject.toml").read_text())["project"]["dependencies"]]
seen={}
def visit(req):
    k=re.sub(r"[-_.]+","-",req.name).lower()
    try: d=m.distribution(req.name)
    except m.PackageNotFoundError: return
    if (k,tuple(req.extras)) in seen: return
    md=d.metadata
    lic=md.get("License-Expression") or next((c.split(" :: ")[-1] for c in md.get_all("Classifier") or [] if c.startswith("License ::") and c!="License :: OSI Approved"),None) or (md.get("License") or "not stated").split("\n")[0][:60]
    seen[(k,tuple(req.extras))]=(f"{md['Name']} {d.version}",lic)
    for r in d.requires or []:
        r=Requirement(r)
        if r.marker is None or any(r.marker.evaluate({"extra":e}) for e in (req.extras or [""])): visit(r)
for r in want: visit(r)
print(json.dumps(sorted(set(seen.values()))))
'''
hub = collections.defaultdict(set)
for name, lic in json.loads(subprocess.run([py, "-c", code], capture_output=True, text=True, check=True).stdout):
    hub[lic].add(name)
for title, groups in (("App packages (npm, without development tools)", npm), ("Hub packages (Python)", hub)):
    print(f"\n## {title}\n\n{sum(map(len, groups.values()))} packages.\n")
    for lic, names in sorted(groups.items(), key=lambda x: -len(x[1])):
        print(f"**{lic}** ({len(names)}): {', '.join(sorted(names, key=str.lower))}\n")
