import http.client
import json
import threading
import unittest
from http.server import ThreadingHTTPServer

from ocr_service import CIRA_ORIGIN, make_handler


class ServiceTests(unittest.TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(lambda frame: frame))
        self.worker = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.worker.start()
        self.client = http.client.HTTPConnection("127.0.0.1", self.server.server_port)

    def tearDown(self):
        self.client.close()
        self.server.shutdown()
        self.server.server_close()
        self.worker.join()

    def test_cira_can_submit_json(self):
        self.client.request("POST", "/ocr", '{"crops":[]}',
                            {"Origin": CIRA_ORIGIN, "Content-Type": "application/json"})
        response = self.client.getresponse()
        self.assertEqual(response.status, 200)
        self.assertEqual(response.getheader("Access-Control-Allow-Origin"), CIRA_ORIGIN)
        self.assertEqual(json.loads(response.read()), {"texts": []})

    def test_other_origins_cannot_submit(self):
        self.client.request("POST", "/ocr", '{"crops":[]}',
                            {"Origin": "https://example.org", "Content-Type": "application/json"})
        self.assertEqual(self.client.getresponse().status, 403)

