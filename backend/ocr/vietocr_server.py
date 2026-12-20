"""Local free OCR for Vietnamese handwriting (VietOCR).

Runs a tiny JSON/HTTP service so the Node backend can reuse one loaded model.
No API key, no cloud quota.
"""

import base64
import io
import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from PIL import Image
from vietocr.tool.config import Cfg
from vietocr.tool.predictor import Predictor

PORT = int(os.environ.get("VIETOCR_PORT", "5010"))
LOCK = threading.Lock()

print("Loading VietOCR model...", flush=True)
CONFIG = Cfg.load_config_from_name("vgg_transformer")
CONFIG["device"] = "cpu"
CONFIG["predictor"]["beamsearch"] = False
PREDICTOR = Predictor(CONFIG)
print("VietOCR ready on port %s" % PORT, flush=True)


def is_blank(image):
    """Skip empty cells quickly; avoids running the model on ~150 blank boxes."""
    grey = image.convert("L").resize((32, 32))
    pixels = list(grey.getdata())
    dark = sum(1 for value in pixels if value < 150)
    return (dark / max(1, len(pixels))) < 0.012


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def _send(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self._send(200, {"ok": True, "engine": "vietocr", "device": "cpu"})
            return
        self._send(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/ocr-cells":
            self._send(404, {"error": "not found"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length) or b"{}")
            image = Image.open(io.BytesIO(base64.b64decode(payload["image"]))).convert("RGB")
            results = []
            for cell in payload.get("cells", []):
                box = (
                    max(0, int(cell["left"])),
                    max(0, int(cell["top"])),
                    min(image.width, int(cell["right"])),
                    min(image.height, int(cell["bottom"])),
                )
                if box[2] <= box[0] or box[3] <= box[1]:
                    results.append({"id": cell.get("id", ""), "text": ""})
                    continue
                crop = image.crop(box)
                if is_blank(crop):
                    text = ""
                else:
                    with LOCK:
                        text = PREDICTOR.predict(crop)
                results.append({"id": cell.get("id", ""), "text": str(text or "").strip()})
            self._send(200, {"results": results})
        except Exception as error:  # keep the service alive on a bad request
            self._send(500, {"error": str(error)})


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    server.serve_forever()
