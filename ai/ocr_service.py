"""HTTP handler for the CiRA CORE PLUS+ PythonScript node."""

import binascii
import json
import threading
from http.server import BaseHTTPRequestHandler

CIRA_ORIGIN = "https://core.cira-core.com"
MAX_BODY = 3 * 1024 * 1024


def make_handler(recognize):
    lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        timeout = 5

        def log_message(self, format, *args):
            pass

        def reply(self, status, body=None):
            encoded = json.dumps(body).encode() if body is not None else b""
            self.send_response(status)
            if self.headers.get("Origin") == CIRA_ORIGIN:
                self.send_header("Access-Control-Allow-Origin", CIRA_ORIGIN)
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(encoded)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if encoded:
                self.wfile.write(encoded)

        def do_OPTIONS(self):
            allowed = self.path == "/ocr" and self.headers.get("Origin") == CIRA_ORIGIN
            self.reply(204 if allowed else 403)

        def do_POST(self):
            if self.path != "/ocr" or self.headers.get("Origin") != CIRA_ORIGIN:
                try:
                    length = int(self.headers.get("Content-Length", "0"))
                    if 0 < length <= MAX_BODY:
                        self.rfile.read(length)
                except (TimeoutError, ValueError):
                    pass
                self.reply(403, {"error": "Origin or endpoint rejected"})
                return
            if self.headers.get_content_type() != "application/json":
                self.reply(415, {"error": "Expected application/json"})
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= MAX_BODY:
                    self.reply(413, {"error": "Invalid body size"})
                    return
                crops = json.loads(self.rfile.read(length))["crops"]
                if not isinstance(crops, list) or len(crops) > 8:
                    raise ValueError("Expected up to eight crops")
                with lock:
                    texts = [recognize(crop) for crop in crops]
            except (KeyError, TypeError, ValueError, binascii.Error):
                self.reply(400, {"error": "Invalid crop data"})
                return
            except Exception:
                self.reply(503, {"error": "OCR unavailable"})
                return
            self.reply(200, {"texts": texts})

    return Handler
