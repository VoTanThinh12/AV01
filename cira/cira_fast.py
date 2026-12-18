import json
import sys
import types
from js import Function, performance

session = sys.modules.setdefault("_plate_live", types.ModuleType("_plate_live"))
try:
    if not hasattr(session, "live") or session.live.closed:
        session.live = Function.new(__LIVE_SOURCE__)()
        session.previous = 0
    live = session.live
    live.last = performance.now()
    plates = json.loads(live.result)
    payload.text = " | ".join(p["text"] for p in plates if p["text"])
    payload.fresh = live.seq != session.previous and bool(plates)
    session.previous = live.seq
    payload.fps = live.fps
    payload.inference_ms = live.ms
    payload.plate_error = live.error
    frame = payload.image
    if frame is not None:
        height, width = frame.shape[:2]
        factor = 320 / max(width, height)
        out = cv2.resize(frame, (round(width*factor), round(height*factor)))
        for plate in plates:
            x,y,r,b = [round(i/2) for i in plate["box"]]
            cv2.rectangle(out, (x,y), (r,b), (65,230,95), 2)
            cv2.putText(out, plate["text"] or "?", (x,max(y-5,15)), 0, .5, (65,230,95), 1)
        payload.image = out
except Exception as error:
    payload.plate_error = str(error)
