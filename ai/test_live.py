import base64
import cv2
import json
import unittest
from pathlib import Path
from plate_fast import Reader
import numpy as np


class LiveTests(unittest.TestCase):
    def test_project(self):
        root = Path(__file__).resolve().parents[1]
        scene = json.loads((root/"plate_live.npj").read_text())["scene_array"][0]
        graph = json.loads(scene["data"])
        names = {node["id"]:node["model"]["name"] for node in graph["nodes"]}
        edges = {(names[e["out_id"]], names[e["in_id"]]) for e in graph["connections"]}
        self.assertEqual(edges, {("WebCam","PythonScript"),("PythonScript","Debug"),
                                 ("PythonScript","Delay"),("Delay","ButtonRun"),("ButtonRun","WebCam")})
        code = next(n["model"]["data"]["python_code"] for n in graph["nodes"]
                    if n["model"]["name"] == "PythonScript")
        compile(code,"live","exec")
        self.assertIn(repr((root/"cira"/"live.js").read_text(encoding="utf8")),code)

    def test_real_models(self):
        reader = Reader()
        ok, data = cv2.imencode(".jpg", np.zeros((480,640,3),np.uint8))
        self.assertTrue(ok)
        item = dict(width=640,height=480,jpeg=base64.b64encode(data).decode())
        self.assertEqual(reader.process(item)["plates"],[])
        with self.assertRaises(ValueError):
            reader.process(dict(item, height=320))
        self.assertEqual(reader.predict(np.zeros((480,640,3),np.uint8)),[])
        probs = reader.ocr.run(None, {"input": np.zeros((1,64,128,3),np.uint8)})[0]
        self.assertEqual(probs.shape,(1,9,len(reader.alphabet)))
        with self.assertRaises(ValueError):
            reader.process(dict(width=640,height=480,bgr=""))
