"""Локальная интеграционная проверка без браузера. python3 tests/export_ffmpeg.py"""
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


class Export(unittest.TestCase):
    def test_composition(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(server, "ENCODER_CACHE", "libx264"), \
                patch.object(server, "EXPORTS", Path(temp)), patch.object(server, "LOGS", Path(temp)):
            src = Path(temp) / "source.mp4"
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=2",
                            "-f", "lavfi", "-i", "sine=d=2", "-c:v", "libx264", "-c:a", "aac", str(src)], check=True)
            for i, (height, bg, fps) in enumerate([(576,"blur",30),(768,"color",60),(0,"black",30),(1920,"full",30)]):
                with self.subTest(bg=bg):
                    layout = dict(fxHeight=height, sourceW=640, sourceH=360, zoom=100,
                                  x=0, y=0, bg=bg, color="#1933aa", fill=bg=="black")
                    session = server.Session(dict(layout=None if bg=="full" else layout, fps=fps,
                                             duration=13/fps, totalFrames=13, trimStart=.3, frameFormat="rgba",
                                             videoLanguage="rus", filename=f"output{i}.mp4"))
                    session.source_path = src
                    try:
                        session.begin()
                        if height:
                            raw = bytes([245,15,20,255])*(1080*height)
                            with self.assertRaises(ValueError):
                                session.read_batch(io.BytesIO(raw),len(raw),1)
                            for first in range(0,13,4):
                                data=raw*min(4,13-first)
                                session.read_batch(io.BytesIO(data),len(data),first)
                        result=session.finish()
                        self.assertEqual(result["frames"],13)
                        probe = subprocess.check_output(["ffprobe","-v","error","-show_streams","-of","json",
                                                         str(session.output_path)])
                        v,a=json.loads(probe)["streams"]
                        self.assertEqual((v["width"],v["height"],v["nb_frames"],v["avg_frame_rate"]),
                                         (1080,1920,"13",f"{fps}/1"))
                        self.assertEqual(a["codec_name"],"aac")
                        self.assertEqual(v["tags"]["language"],"rus")
                        self.assertEqual(a["tags"]["language"],"rus")
                        subprocess.run(["ffmpeg","-v","error","-xerror","-i",str(session.output_path),
                                        "-f","null","-"],check=True)
                    finally:
                        if not session.done:
                            session.cancel()


if __name__ == "__main__":
    unittest.main()
