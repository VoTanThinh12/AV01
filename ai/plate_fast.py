"""Local ONNX inference for the CiRA webcam project."""
import base64
import json
import uuid
from urllib.request import Request, urlopen
from pathlib import Path
from time import perf_counter
from http.server import ThreadingHTTPServer

import cv2
import numpy as np
import onnxruntime as ort
import yaml

from ocr_service import make_handler

ROOT = Path(__file__).resolve().parent


class Reader:
    def __init__(self):
        options = ort.SessionOptions()
        options.intra_op_num_threads = 3
        options.add_session_config_entry("session.intra_op.allow_spinning", "0")

        def load(filename):
            return ort.InferenceSession(str(ROOT / filename), options, providers=["CPUExecutionProvider"])

        self.detector = load("plate8n.onnx")
        self.pending = None
        self.last_seen = 0
        self.hits = 0
        self.delivered = False
        self.event = None
        self.ocr = load("cct_s_v1_vn.onnx")
        config = yaml.safe_load((ROOT / "cct_s_v1_vn_plate_config.yaml").read_text())
        self.alphabet = config["alphabet"]

    def predict(self, frame):
        height, width = frame.shape[:2]
        scale = 640 / max(width, height)
        w, h = round(width * scale), round(height * scale)
        x, y = (640 - w) // 2, (640 - h) // 2
        canvas = np.full((640, 640, 3), 114, np.uint8)
        canvas[y:y+h, x:x+w] = cv2.resize(frame, (w, h))
        blob = cv2.dnn.blobFromImage(canvas, 1/255, swapRB=True)
        rows = self.detector.run(None, {"images": blob})[0][0].T
        rows = rows[rows[:,4] >= .25]
        boxes = rows[:,:4].copy()
        boxes[:,:2] -= boxes[:,2:4] / 2
        indices = cv2.dnn.NMSBoxes(boxes.tolist(),rows[:,4].tolist(),.25,.45)
        plates = []
        for index in indices:
            left, top, bw, bh = boxes[index]
            right, bottom = left+bw, top+bh
            score = rows[index,4]
            x1 = max(0, round((left-x)/scale))
            x2 = min(width, round((right-x)/scale))
            y1 = max(0, round((top-y)/scale))
            y2 = min(height, round((bottom-y)/scale))
            if x2-x1 < 20 or y2-y1 < 8:
                continue
            crop = cv2.resize(frame[y1:y2, x1:x2], (128, 64))
            rgb = cv2.cvtColor(crop, cv2.COLOR_BGR2RGB)
            probs = self.ocr.run(None, {"input": rgb[None]})[0][0]
            chars = "".join(self.alphabet[i] for i in probs.argmax(axis=1)).rstrip("_")
            confidence = float(probs.max(axis=1)[:len(chars)].min()) if chars else 0
            valid = 7 <= len(chars) <= 9 and "_" not in chars and confidence >= .65
            plates.append(dict(box=[x1,y1,x2,y2], text=chars if valid else "",
                               score=round(float(score),3), confidence=round(confidence,3)))
            if len(plates) == 4:
                break
        return plates

    def observe(self, plates):
        now = perf_counter()
        if now - self.last_seen > 1.5:
            self.delivered = False
            self.hits = 0
            self.event = None
        if not plates:
            self.hits = 0
            return
        self.last_seen = now
        if self.delivered:
            return
        text = plates[0]["text"] if len(plates) == 1 else ""
        if text != self.pending:
            self.hits = 0
            self.event = None
        self.pending = text
        self.hits += 1
        if self.hits < (3 if text else 8):
            return
        if self.event is None:
            self.event = dict(id=str(uuid.uuid4()), plate=text, camera="USB-01")
        request = Request("http://127.0.0.1:1881/scan", json.dumps(self.event).encode(),
                          {"Content-Type":"application/json"})
        try:
            with urlopen(request, timeout=.4) as response:
                self.delivered = response.status == 202
        except OSError:
            print("Node-RED offline", flush=True)

    def process(self, item):
        start = perf_counter()
        w, h = item["width"], item["height"]
        if type(w) is not int or type(h) is not int or not (32 <= w <= 640 and 32 <= h <= 640):
            raise ValueError("Invalid dimensions")
        if "jpeg" in item:
            data = base64.b64decode(item["jpeg"], validate=True)
            if not data.startswith(b"\xff\xd8"):
                raise ValueError("Invalid JPEG")
            frame = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
            if frame is None or frame.shape[:2] != (h, w):
                raise ValueError("Unexpected JPEG dimensions")
        else:
            data = base64.b64decode(item["bgr"], validate=True)
            frame = np.frombuffer(data, np.uint8).reshape(h,w,3)
        plates = self.predict(frame)
        ms = round((perf_counter()-start)*1000)
        self.observe(plates)
        print(f"ONNX {ms} ms, plates={len(plates)}", flush=True)
        return dict(plates=plates, ms=ms)


if __name__ == "__main__":
    reader = Reader()
    with ThreadingHTTPServer(("127.0.0.1", 8768), make_handler(reader.process)) as server:
        print("CiRA ONNX ready on 127.0.0.1:8768", flush=True)
        server.serve_forever()
