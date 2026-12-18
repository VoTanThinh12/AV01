"""Refresh PythonScript in the current CiRA project, preserving the graph."""
import json
from pathlib import Path

source_dir = Path(__file__).resolve().parent
path = source_dir.parent / "plate_live.npj"
project = json.loads(path.read_text(encoding="utf8"))
scene = project["scene_array"][0]
graph = json.loads(scene["data"])
script, = [node["model"] for node in graph["nodes"] if node["model"]["name"] == "PythonScript"]
python = (source_dir / "cira_fast.py").read_text(encoding="utf8")
javascript = (source_dir / "live.js").read_text(encoding="utf8")
code = python.replace("__LIVE_SOURCE__", repr(javascript))
compile(code, "PythonScript", "exec")
script["data"]["python_code"] = code
scene["data"] = json.dumps(graph)
temp = path.with_suffix(".npj.tmp")
temp.write_text(json.dumps(project, indent=2), encoding="utf8")
temp.replace(path)
