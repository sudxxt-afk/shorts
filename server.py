#!/usr/bin/env python3
"""Shorts Залипалки — локальный сервер со стабильным ffmpeg-экспортом.

Запуск одной командой:  python3 server.py   (или ./start.sh)
Открыть:                http://localhost:8000

Как работает экспорт (стабильно, без привязки к реальному времени):
  1. FFmpeg декодирует и кадрирует видео, браузер присылает только зону эффекта
     и одно изображение текста. Для баннеров и прозрачности приходят полные кадры.
  2. Сервер пишет кадры в ffmpeg через pipe: H.264 — аппаратный h264_vaapi
     (Intel), если реально работает, иначе libx264 preset fast; профиль
     high/max — CRF 18/17 (VAAPI: CQP с тем же QP).
  3. Звук: исходник по триммингу + синтезированный звук залипалки (WAV из
     браузера) миксуются ffmpeg в AAC.
Каждый кадр гарантированно попадает в файл: сколько бы ни считался кадр,
дырки в видео не будет. Никаких зависимостей, только Python stdlib + ffmpeg.
Слушает только 127.0.0.1 — снаружи недоступен.
"""
import base64
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from datetime import datetime
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, unquote, urlparse

ROOT = Path(__file__).resolve().parent
EXPORTS = ROOT / "exports"
LOGS = ROOT / "logs"
LOG_LOCK = threading.Lock()
LOG_JOURNAL_MAX = 1024 * 1024  # ротация журналов: 1 МБ x 3 файла
LOG_KEEP_EXPORTS = 50          # отдельных логов экспорта
LOG_KEEP_RENDER = 20           # сессионных рендер-логов
HOST = "127.0.0.1"
PORT = int(os.environ.get("PORT", "8000"))

SESSIONS = {}
SESSIONS_LOCK = threading.Lock()
ENCODER_CACHE = None  # 'h264_vaapi' | 'libx264' | None (нет ffmpeg)


def ffmpeg_path():
    return shutil.which("ffmpeg")


def probe_encoder():
    """Проверяем аппаратный VAAPI реальным энкодом в ПОЛНОМ размере
    1080×1920 с теми же параметрами, что экспорт, и проверяем, что файл
    декодируется и кадров ровно столько, сколько писали. Раньше проба была
    256×256: на части Intel-драйверов она проходит, а реальный экспорт
    даёт битое видео. Не прошла полная проба — честный libx264."""
    global ENCODER_CACHE
    if ENCODER_CACHE is not None:
        return ENCODER_CACHE
    ff = ffmpeg_path()
    if not ff:
        ENCODER_CACHE = ""
        return ENCODER_CACHE
    enc = "libx264"
    if Path("/dev/dri/renderD128").exists():
        tmp = None
        try:
            with tempfile.NamedTemporaryFile(suffix=".mp4", delete=False) as f:
                tmp = f.name
            r = subprocess.run(
                [ff, "-hide_banner", "-loglevel", "error", "-y",
                 "-vaapi_device", "/dev/dri/renderD128",
                 "-f", "lavfi", "-i", "testsrc2=size=1080x1920:rate=30:duration=1",
                 "-vf", "format=nv12,hwupload",
                 "-r", "30", "-frames:v", "30", "-an",
                 "-c:v", "h264_vaapi", "-profile:v", "high",
                 "-b:v", "8000000", "-maxrate", "8000000", "-bufsize", "16000000",
                 "-g", "60", tmp],
                capture_output=True, timeout=60)
            if r.returncode == 0 and count_video_frames(tmp) == 30:
                # и полное декодирование без ошибок
                d = subprocess.run([ff, "-v", "error", "-i", tmp, "-f", "null", "-"],
                                   capture_output=True, timeout=60)
                if d.returncode == 0 and not d.stderr.strip():
                    enc = "h264_vaapi"
        except Exception:
            pass
        finally:
            if tmp:
                try:
                    os.unlink(tmp)
                except OSError:
                    pass
    ENCODER_CACHE = enc
    return enc


def count_video_frames(path):
    ffprobe = shutil.which("ffprobe")
    if not ffprobe or not path:
        return -1
    try:
        r = subprocess.run(
            [ffprobe, "-v", "error", "-select_streams", "v:0", "-count_packets",
             "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", str(path)],
            capture_output=True, text=True, timeout=120)
        return int(r.stdout.strip().split(",")[0])
    except Exception:
        return -1



def probe_media(path):
    """Длительность/кадры/битрейт готового файла для валидации."""
    ffprobe = shutil.which("ffprobe")
    if not ffprobe or not path:
        return None
    try:
        r = subprocess.run(
            [ffprobe, "-v", "error", "-show_entries",
             "format=duration,size,bit_rate:stream=codec_type,duration,nb_frames,avg_frame_rate",
             "-of", "json", str(path)],
            capture_output=True, text=True, timeout=120)
        data = json.loads(r.stdout or "{}")
        fmt = data.get("format") or {}
        streams = data.get("streams") or []
        video = next((x for x in streams if x.get("codec_type") == "video"), {})
        audio = next((x for x in streams if x.get("codec_type") == "audio"), {})
        def num(v):
            try: return float(v)
            except (TypeError, ValueError): return None
        return {
            "duration": num(fmt.get("duration")),
            "video_duration": num(video.get("duration")),
            "audio_duration": num(audio.get("duration")),
            "frames": int(video["nb_frames"]) if str(video.get("nb_frames", "")).isdigit() else count_video_frames(path),
            "bit_rate": num(fmt.get("bit_rate")),
            "size": int(fmt["size"]) if str(fmt.get("size", "")).isdigit() else None,
        }
    except Exception:
        return None

def sanitize_filename(name, fallback="shorts.mp4"):
    name = Path(str(name or "")).name
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', " ", name)
    name = re.sub(r"\s+", "-", name).strip(".-")
    if not name.lower().endswith(".mp4"):
        name = (name or "shorts") + ".mp4"
    return name[:140] or fallback


def unique_path(directory, filename):
    p = directory / filename
    n = 2
    while p.exists():
        p = directory / f"{p.stem} ({n}){p.suffix}"
        n += 1
    return p


def _now():
    return datetime.now().astimezone()


def _stamp(dt=None):
    return (dt or _now()).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3] + " " + (dt or _now()).strftime("%z")


def _file_stamp(dt=None):
    return (dt or _now()).strftime("%Y%m%d-%H%M%S")


def _safe_log_part(value, fallback="video", limit=48):
    text = Path(str(value or "")).stem or fallback
    text = re.sub(r"[^0-9A-Za-zА-Яа-яЁё._-]+", "-", text).strip("-._")
    return (text or fallback)[:limit]


def rotate_journal(path):
    """Журнал не растёт бесконечно: 1 МБ, затем .1/.2/.3, старше удаляем."""
    try:
        if not path.exists() or path.stat().st_size < LOG_JOURNAL_MAX:
            return
        for i in (2, 1):
            src = Path(str(path) + f".{i}")
            dst = Path(str(path) + f".{i + 1}")
            if src.exists():
                src.replace(dst)
        path.replace(Path(str(path) + ".1"))
    except OSError:
        pass


def prune_logs(pattern, keep):
    try:
        files = sorted(LOGS.glob(pattern), key=lambda x: x.stat().st_mtime, reverse=True)
        for old in files[keep:]:
            try:
                old.unlink()
            except OSError:
                pass
    except OSError:
        pass


def append_journal(name, line):
    try:
        LOGS.mkdir(exist_ok=True)
        path = LOGS / name
        with LOG_LOCK:
            rotate_journal(path)
            with open(path, "a", encoding="utf-8") as f:
                f.write(line.rstrip() + "\n")
    except OSError:
        pass


def log_url(path):
    return "/logs/" + quote(path.name) if path else None


def write_standalone_export_log(payload):
    """Лог браузерного движка, присланный клиентом (сервер доступен, но
    экспорт шёл не через ffmpeg), и ошибок старта сессии."""
    LOGS.mkdir(exist_ok=True)
    source = _safe_log_part(payload.get("sourceName") or payload.get("filename"))
    path = unique_path(LOGS, f"export-{_file_stamp()}-{source}-{uuid.uuid4().hex[:8]}.log")
    text = str(payload.get("text") or "")[:512 * 1024]
    if not text.strip():
        text = "\n".join([
            "Shorts Залипалки — лог экспорта",
            f"Время: {_stamp()}",
            f"Исходный файл: {payload.get('sourceName') or '?'}",
            f"Движок: {payload.get('engine') or '?'}",
            f"Статус: {payload.get('status') or '?'}",
            f"Ошибка: {payload.get('error') or '—'}",
        ])
    path.write_text(text.rstrip() + "\n", encoding="utf-8")
    status = str(payload.get("status") or "done")
    append_journal("export.log",
                   f"[{_stamp()}] {status} engine={payload.get('engine') or '?'} "
                   f"source={payload.get('sourceName') or '?'} log={path.name}")
    prune_logs("export-*.log", LOG_KEEP_EXPORTS)
    return {"logFile": path.name, "logUrl": log_url(path), "logsDir": str(LOGS)}


def probe_has_audio(path):
    ffprobe = shutil.which("ffprobe")
    if not ffprobe or not path:
        return False
    try:
        r = subprocess.run(
            [ffprobe, "-v", "error", "-select_streams", "a",
             "-show_entries", "stream=index", "-of", "csv=p=0", str(path)],
            capture_output=True, text=True, timeout=30)
        return bool(r.stdout.strip())
    except Exception:
        return False


class Session:
    def __init__(self, cfg):
        self.id = uuid.uuid4().hex
        language = str(cfg.get("videoLanguage") or "")
        self.video_language = language if re.fullmatch("[a-z]{3}", language) else ""
        self.fps = 60 if int(cfg.get("fps", 30)) == 60 else 30
        bitrate_cap = 25_000_000 if self.fps == 60 else 16_000_000
        self.bitrate = max(1_000_000, min(bitrate_cap, int(cfg.get("bitrate", 8_000_000))))
        self.profile = cfg.get("profile") if cfg.get("profile") in ("standard", "high", "max") else "standard"
        self.crf = {"high": 18, "max": 17}.get(self.profile)
        self.frame_format = cfg.get("frameFormat") if cfg.get("frameFormat") in ("bgra", "rgba", "jpeg") else "jpeg"
        self.width = max(2, int(cfg.get("width", 1080)))
        self.height = max(2, int(cfg.get("height", 1920)))
        self.frame_size = self.width * self.height * 4 if self.frame_format in ("bgra", "rgba") else None
        self.layout = cfg.get("layout")
        self.fx_height = 0
        if self.layout:
            self.fx_height = int(self.layout["fxHeight"])
            if ((self.width, self.height) != (1080, 1920) or self.fx_height % 2
                    or not 0 <= self.fx_height <= 1152):
                raise ValueError("неверный размер зоны")
            self.frame_size = self.width * self.fx_height * 4
        self.cancelled = False
        self.source_stats = cfg.get("sourceStats") or {}
        self.total_frames = max(1, int(cfg.get("totalFrames", 1)))
        self.duration = max(0.05, float(cfg.get("duration", self.total_frames / self.fps)))
        self.trim_start = max(0.0, float(cfg.get("trimStart", 0)))
        self.want_source_audio = bool(cfg.get("wantSourceAudio", True))
        self.filename = sanitize_filename(cfg.get("filename"))
        self.tmp = Path(tempfile.mkdtemp(prefix="shorts-export-"))
        self.source_path = None
        self.fx_path = None
        self.proc = None
        self.frames_written = 0
        self.output_path = None
        self.encoder = "libx264" if cfg.get("software") and ffmpeg_path() else probe_encoder()
        self.lock = threading.Lock()
        self.done = False
        # --- лог экспорта: отдельный файл на экспорт + общий журнал ---
        self.source_name = str(cfg.get("sourceName") or cfg.get("filename") or "?")
        self.engine = str(cfg.get("engine") or "ffmpeg")
        self.started_at = _now()
        self.started_mono = time.monotonic()
        self.render_stats = cfg.get("renderStats") or {}
        self.client_log = []
        self.log_error = ""
        self.log_finalized = False
        LOGS.mkdir(exist_ok=True)
        self.log_path = unique_path(
            LOGS,
            f"export-{_file_stamp(self.started_at)}-{_safe_log_part(self.source_name)}-{self.id[:8]}.log")
        self._write_log_header()

    def _write_log_header(self):
        lines = [
            "Shorts Залипалки — лог экспорта",
            f"Начало: {_stamp(self.started_at)}",
            f"Сессия: {self.id}",
            f"Исходный файл: {self.source_name}",
            f"Результат: {self.filename}",
            f"Движок: {self.engine}",
            f"Энкодер: {self.encoder or 'нет ffmpeg'}",
            f"Разрешение: {self.width}x{self.height}",
            f"FPS: {self.fps}",
            f"Битрейт задан: {self.bitrate} бит/с ({self.bitrate / 1e6:.1f} Мбит/с)",
            f"Профиль: {self.profile}" + (f" (CRF/QP {self.crf})" if self.crf else ""),
            f"Формат кадров от браузера: {self.frame_format}",
            f"Длительность ролика: {self.duration:.3f} сек",
            f"Кадры ожидаемые: {self.total_frames}",
            f"Тримминг, начало: {self.trim_start:.3f} сек",
            f"Звук исходника: {'да' if self.want_source_audio else 'нет'}",
            "",
            "События:",
        ]
        try:
            self.log_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
        except OSError:
            pass
        self.log_event("сессия экспорта создана")

    def log_event(self, message):
        try:
            with LOG_LOCK:
                with open(self.log_path, "a", encoding="utf-8") as f:
                    f.write(f"[{_stamp()}] {message}\n")
        except OSError:
            pass

    def log_info(self):
        return {"logFile": self.log_path.name, "logUrl": log_url(self.log_path),
                "logsDir": str(LOGS)}

    def finalize_log(self, status, error="", info=None):
        """Итог в отдельный лог + одна строка в общий журнал export.log.
        Идемпотентно: повторный cancel после ошибки лог не дублирует."""
        if self.log_finalized:
            return self.log_info()
        self.log_finalized = True
        elapsed = max(0.001, time.monotonic() - self.started_mono)
        stats = self.source_stats or {}
        render = self.render_stats or {}
        size = None
        if info and info.get("size"):
            size = info["size"]
        elif self.output_path and self.output_path.exists():
            try:
                size = self.output_path.stat().st_size
            except OSError:
                size = None
        actual_frames = info.get("frames") if info else None
        lines = [
            "",
            "Итог:",
            f"Статус: {status}",
            f"Конец: {_stamp()}",
            f"Время экспорта: {elapsed:.2f} сек",
            f"Скорость экспорта: {self.duration / elapsed:.2f}x "
            f"({self.frames_written / elapsed:.1f} кадров/сек)",
            f"Кадры ожидаемые/получено сервером/в файле: "
            f"{self.total_frames}/{self.frames_written}/"
            f"{actual_frames if actual_frames is not None else '?'}",
            f"Длительность файла: "
            f"{info['duration']:.3f} сек" if info and info.get("duration") is not None
            else "Длительность файла: ?",
            f"Размер файла: {size} байт" + (f" ({size / 1048576:.2f} МБ)" if size else ""),
            f"Битрейт файла: "
            f"{info['bit_rate'] / 1e6:.2f} Мбит/с" if info and info.get("bit_rate")
            else "Битрейт файла: ?",
            f"Дубли декодера: {stats.get('duplicates', '?')}",
            f"Повторы декодера: {stats.get('retries', '?')}",
            f"Пропуски декодера: {stats.get('missing', '?')}",
            f"Повторы последнего кадра на EOF: {stats.get('eofRepeats', '?')}",
            f"Макс. ошибка таймстампа декодера: {stats.get('maxTimestampError', '?')} сек",
        ]
        if render:
            lines.append("")
            lines.append("Рендер (клиент):")
            for key in sorted(render):
                lines.append(f"  {key}: {render[key]}")
        if self.client_log:
            lines.append("")
            lines.append("Лог клиента:")
            lines.extend("  " + str(x)[:500] for x in self.client_log[-300:])
        if error or self.log_error:
            lines.append("")
            lines.append(f"Ошибка: {error or self.log_error}")
        tail = self.log_tail()
        if tail:
            lines.append("")
            lines.append("Хвост лога ffmpeg:")
            lines.extend("  " + x for x in tail.splitlines()[-30:])
        try:
            with LOG_LOCK:
                with open(self.log_path, "a", encoding="utf-8") as f:
                    f.write("\n".join(lines) + "\n")
        except OSError:
            pass
        append_journal(
            "export.log",
            f"[{_stamp()}] {status} engine={self.engine} encoder={self.encoder or '-'} "
            f"source={self.source_name} file={self.filename} fps={self.fps} "
            f"frames={self.frames_written}/{self.total_frames} "
            f"duration={self.duration:.2f}s elapsed={elapsed:.2f}s "
            f"size={size if size is not None else '-'} log={self.log_path.name}"
            + (f" error={error or self.log_error}" if (error or self.log_error) else ""))
        prune_logs("export-*.log", LOG_KEEP_EXPORTS)
        return self.log_info()

    def log_tail(self, limit=1500):
        try:
            data = (self.tmp / "ffmpeg.log").read_bytes()[-limit:]
            return data.decode("utf-8", "replace").strip()
        except Exception:
            return ""

    def native_inputs(self):
        """Декодируем исходник один раз. До кодирования видео остаётся в YUV."""
        cfg = self.layout
        w, h = self.width, self.height - self.fx_height
        def even(n):
            return 2 * round(n / 2)
        sw, sh = int(cfg["sourceW"]), int(cfg["sourceH"])
        if not (1 <= sw <= 16384 and 1 <= sh <= 16384):
            raise ValueError("неизвестный размер исходника")
        fit = max if cfg.get("fill") else min
        scale = fit(w / sw, h / sh) * float(cfg["zoom"]) / 100
        dw, dh = even(sw * scale), even(sh * scale)
        if min(dw, dh) < 2 or max(dw, dh) > 8192 or dw * dh > 16000000:
            raise ValueError("для этого масштаба нужен режим совместимости")
        x = even((w - dw) / 2 + int(cfg["x"]))
        y = even((h - dh) / 2 + int(cfg["y"]))
        color = str(cfg.get("color", ""))
        if not re.fullmatch("#[0-9a-fA-F]{6}", color):
            color = "#000000"
        cmd = ["-filter_complex_threads", "3", "-ss", f"{self.trim_start:.6f}",
               "-threads", "3", "-i", str(self.source_path)]
        # Не растягиваем повреждённый или слишком короткий исходник до конца ролика.
        clock = (f"[0:v:0]fps=fps={self.fps}:start_time=0:round=near,"
                 f"tpad=stop_mode=clone:stop_duration=0.25,trim=end_frame={self.total_frames},"
                 "setpts=PTS-STARTPTS,setsar=1")
        main = f"scale={dw}:{dh}:flags=bicubic:out_color_matrix=bt709:out_range=tv,format=yuv420p"
        if x <= 0 and y <= 0 and x+dw >= w and y+dh >= h:
            graph = f"{clock},{main},crop={w}:{h}:{-x}:{-y}[top]"
        else:
            if cfg.get("bg") == "blur":
                # Маленький фон, как в предпросмотре. Не размываем Full HD покадрово.
                k = max(w / sw, h / sh) * 1.18
                cw, ch = max(2,even(w/k)), max(2,even(h/k))
                bg = (f"crop={cw}:{ch},scale=144:{max(2,even(144*h/w))}:flags=area:"
                      "out_color_matrix=bt709:out_range=tv,format=yuv420p,"
                      f"eq=contrast=0.62:brightness=-0.16:saturation=0.78,scale={w}:{h}:flags=bilinear")
            else:
                bg = f"scale={w}:{h}:flags=neighbor,format=yuv420p,drawbox=c=0x{color[1:]}:t=fill"
            graph = (f"{clock},split[base][fg];[base]{bg}[back];[fg]{main}[face];"
                     f"[back][face]overlay=x={x}:y={y}:shortest=1[top]")
        tail = "[top]"
        if self.fx_height:
            cmd += ["-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{w}x{self.fx_height}",
                    "-framerate", str(self.fps), "-i", "pipe:0"]
            graph += (";[1:v]scale=in_range=full:out_range=tv:out_color_matrix=bt709,"
                      "format=yuv420p[fx];[top][fx]vstack=inputs=2:shortest=1[stack]")
            tail = "[stack]"
        if cfg.get("labels"):
            cmd += ["-i", str(self.tmp / "labels.png")]
            index = 2 if self.fx_height else 1
            graph += f";{tail}[{index}:v]overlay=repeatlast=1[labels]"
            tail = "[labels]"
        fmt = "format=nv12,hwupload" if self.encoder == "h264_vaapi" else "format=yuv420p"
        graph += f";{tail}setsar=1,{fmt}[video]"
        return cmd + ["-filter_complex", graph, "-map", "[video]"]

    def read_batch(self, stream, length, first):
        if not self.frame_size or length <= 0 or length % self.frame_size:
            raise ValueError("неверная длина пакета кадров")
        count = length // self.frame_size
        if first != self.frames_written or count > 4 or first + count > self.total_frames:
            raise ValueError("нарушен порядок кадров")
        if not hasattr(self, "_frame_buffer"):
            self._frame_buffer = bytearray(self.frame_size)
        for _ in range(count):
            if stream.readinto(self._frame_buffer) != self.frame_size:
                raise ValueError("передача кадра прервана")
            self.write_frame(self._frame_buffer)

    def begin(self):
        # Этап 1: только видео из кадров браузера. Звук залипалки известен
        # только после рендера всех кадров, поэтому звук подмешиваем на
        # этапе 2 в finish() копированием видео без перекодирования.
        ff = ffmpeg_path()
        if not ff or not self.encoder:
            raise RuntimeError("ffmpeg не найден. Установи ffmpeg и перезапусти сервер.")
        EXPORTS.mkdir(exist_ok=True)
        self.output_path = unique_path(EXPORTS, self.filename)
        self.video_tmp = self.tmp / "video-only.mp4"
        cmd = [ff, "-hide_banner", "-loglevel", "error", "-y"]
        if self.encoder == "h264_vaapi":
            cmd += ["-vaapi_device", "/dev/dri/renderD128"]
        if self.layout:
            if not self.fx_height:
                cmd += ["-nostdin", "-progress", str(self.tmp / "progress.txt")]
            cmd += self.native_inputs()
            self.log_event(f"FFmpeg собирает исходник, высота передаваемой зоны: {self.fx_height}")
        elif self.frame_format in ("bgra", "rgba"):
            # raw BGRA/RGBA одним потоком: никакого промежуточного JPEG и
            # 1800 HTTP-запросов на минуту видео; в YUV конвертирует ffmpeg
            cmd += ["-f", "rawvideo", "-pix_fmt", self.frame_format,
                    "-s", f"{self.width}x{self.height}",
                    "-framerate", str(self.fps), "-i", "pipe:0"]
        else:
            cmd += ["-f", "image2pipe", "-framerate", str(self.fps), "-i", "pipe:0"]
        # кадры из браузера — full-range BT.709; честно переводим в limited
        # BT.709 и тегируем, иначе плееры показывают вымытую/битую картинку
        vf = "scale=in_range=full:in_color_matrix=bt709:out_range=limited:out_color_matrix=bt709,format=nv12,hwupload" \
            if self.encoder == "h264_vaapi" else \
            "scale=in_range=full:in_color_matrix=bt709:out_range=limited:out_color_matrix=bt709,format=yuv420p"
        if not self.layout:
            cmd += ["-vf", vf]
        cmd += ["-color_range", "tv", "-colorspace", "bt709",
                "-color_trc", "bt709", "-color_primaries", "bt709",
                "-fps_mode", "cfr", "-r", str(self.fps),
                "-video_track_timescale", "90000",
                "-frames:v", str(self.total_frames), "-an"]
        if self.encoder == "h264_vaapi":
            if self.crf:
                cmd += ["-c:v", "h264_vaapi", "-profile:v", "high",
                        "-rc_mode", "CQP", "-qp", str(self.crf)]
            else:
                # явный CBR: в auto-режиме часть Intel-драйверов игнорирует
                # maxrate и пишет с огромным битрейтом
                cmd += ["-c:v", "h264_vaapi", "-profile:v", "high", "-rc_mode", "CBR",
                        "-b:v", str(self.bitrate), "-maxrate", str(self.bitrate),
                        "-bufsize", str(self.bitrate * 2)]
        else:
            cmd += ["-c:v", "libx264", "-preset", "veryfast" if self.profile == "standard" else "fast", "-profile:v", "high"]
            if self.crf:
                cmd += ["-crf", str(self.crf),
                        "-maxrate", str(self.bitrate), "-bufsize", str(self.bitrate * 2)]
            else:
                cmd += ["-b:v", str(self.bitrate), "-maxrate", str(self.bitrate),
                        "-bufsize", str(self.bitrate * 2)]
        cmd += ["-g", str(self.fps * 2), str(self.video_tmp)]
        with open(self.tmp / "ffmpeg.log", "wb") as log:
            self.proc = subprocess.Popen(cmd, stdin=subprocess.PIPE,
                                         stdout=subprocess.DEVNULL, stderr=log)
        self.log_event(f"ffmpeg запущен: энкодер {self.encoder}, кадров ждём {self.total_frames}")

    def mux_audio(self):
        ff = ffmpeg_path()
        dur = f"{self.duration:.3f}"
        cmd = [ff, "-hide_banner", "-loglevel", "error", "-y",
               "-i", str(self.video_tmp)]
        audio_inputs = []
        idx = 1
        has_source_audio = (self.want_source_audio and self.source_path
                            and probe_has_audio(self.source_path))
        if has_source_audio:
            cmd += ["-ss", f"{self.trim_start:.3f}", "-t", dur, "-i", str(self.source_path)]
            audio_inputs.append((idx, "source")); idx += 1
        if self.fx_path:
            cmd += ["-i", str(self.fx_path)]
            audio_inputs.append((idx, "fx")); idx += 1
        if not audio_inputs:
            cmd += ["-f", "lavfi", "-t", dur,
                    "-i", "anullsrc=channel_layout=stereo:sample_rate=48000"]
            audio_inputs.append((idx, "silence"))
        filters, labels = [], []
        for i, (inp, kind) in enumerate(audio_inputs):
            vol = ",volume=0.92" if kind == "source" else ""
            filters.append(f"[{inp}:a]aresample=48000{vol},apad,atrim=0:{dur},asetpts=PTS-STARTPTS[a{i}]")
            labels.append(f"[a{i}]")
        if len(labels) > 1:
            filters.append("".join(labels) +
                           f"amix=inputs={len(labels)}:duration=first:dropout_transition=0,atrim=0:{dur}[a]")
        else:
            filters.append(f"{labels[0]}anull[a]")
        cmd += ["-filter_complex", ";".join(filters),
                "-map", "0:v", "-map", "[a]",
                "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                "-ar", "48000", "-ac", "2", "-t", dur,
                "-avoid_negative_ts", "make_zero",
                "-movflags", "+faststart"]
        if self.video_language:
            cmd += ["-metadata:s:v:0", f"language={self.video_language}",
                    "-metadata:s:a:0", f"language={self.video_language}"]
        cmd.append(str(self.output_path))
        self.log_event("подмешиваю звук (AAC)")
        with open(self.tmp / "ffmpeg-mux.log", "wb") as log:
            r = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=log, timeout=600)
        if r.returncode != 0:
            tail = ""
            try:
                tail = (self.tmp / "ffmpeg-mux.log").read_bytes()[-1500:].decode("utf-8", "replace")
            except Exception:
                pass
            raise RuntimeError("ffmpeg не подмешал звук. " + tail.strip())

    def write_frame(self, data):
        if self.cancelled:
            raise RuntimeError("экспорт отменён")
        if self.frame_size and len(data) != self.frame_size:
            raise RuntimeError(
                f"raw-кадр {len(data)} байт вместо {self.frame_size}")
        if not self.proc or self.proc.poll() is not None:
            raise RuntimeError("ffmpeg завершился раньше времени. " + self.log_tail())
        try:
            self.proc.stdin.write(data)
            self.proc.stdin.flush()
        except (BrokenPipeError, OSError) as e:
            raise RuntimeError("ffmpeg оборвал приём кадров: " + self.log_tail()) from e
        self.frames_written += 1

    def finish(self):
        if not self.proc:
            raise RuntimeError("экспорт не был начат")
        direct = self.layout and not self.fx_height
        if not direct and self.frames_written != self.total_frames:
            self.cancel()
            raise RuntimeError(
                f"кадров получено {self.frames_written} из {self.total_frames}, файл не собран")
        try:
            self.proc.stdin.close()
        except Exception:
            pass
        rc = self.proc.wait(timeout=600)
        if rc == 0:
            self.mux_audio()
        if rc != 0 or not self.output_path.exists() or self.output_path.stat().st_size == 0:
            tail = self.log_tail()
            self.finalize_log("error", error="ffmpeg не собрал файл. " + tail)
            self.cleanup()
            raise RuntimeError("ffmpeg не собрал файл. " + tail)
        # не отдаём битое: кадров в файле должно быть ровно столько, сколько
        # рендерили; расхождение = энкодер/мукс сломался, честная ошибка
        info = probe_media(self.output_path)
        got = info["frames"] if info else count_video_frames(self.output_path)
        if direct:
            self.frames_written = got if got >= 0 else self.total_frames
        expect_dur = self.total_frames / self.fps
        problems = []
        if got != -1 and got != self.total_frames:
            problems.append(f"кадров {got} из {self.total_frames}")
        if info and info["duration"] is not None:
            if abs(info["duration"] - expect_dur) > max(0.6, expect_dur * 0.02):
                problems.append(
                    f"длительность {info['duration']:.2f} сек вместо {expect_dur:.2f}")
        bitrate_limit = (60_000_000 if self.crf else (self.bitrate + 192_000) * 1.35)
        if info and info["bit_rate"] and info["bit_rate"] > bitrate_limit:
            problems.append(
                f"битрейт {info['bit_rate'] / 1e6:.1f} Мбит/с при заданных "
                f"{self.bitrate / 1e6:.0f}")
        if problems:
            tail = self.log_tail()
            self.finalize_log("error", info=info, error=(
                "готовый файл битый: " + "; ".join(problems) +
                f" (энкодер {self.encoder}). " + tail))
            try:
                self.output_path.unlink(missing_ok=True)
            except OSError:
                pass
            self.cleanup()
            raise RuntimeError(
                "готовый файл битый: " + "; ".join(problems) +
                f" (энкодер {self.encoder}). " + tail)
        self.done = True
        log_info = self.finalize_log("done", info=info)
        result = {
            "ok": True,
            "file": self.output_path.name,
            "size": self.output_path.stat().st_size,
            "encoder": self.encoder,
            "frames": self.frames_written,
            "fps": self.fps,
            "duration": info["duration"] if info else expect_dur,
            "bitRate": info["bit_rate"] if info else None,
            "profile": self.profile,
            "frameFormat": self.frame_format,
            "sourceStats": self.source_stats,
            "download": "/exports/" + quote(self.output_path.name),
            **log_info,
        }
        self.cleanup(keep_output=True)
        return result

    def cancel(self, error=""):
        self.cancelled = True
        if error:
            self.log_error = error
        if not self.done:
            self.finalize_log("error" if (error or self.log_error) else "cancelled",
                              error=error or self.log_error)
        if self.proc and self.proc.poll() is None:
            try:
                self.proc.kill()
                self.proc.wait(timeout=10)
            except Exception:
                pass
        if self.proc and self.proc.stdin:
            try:
                self.proc.stdin.close()
            except OSError:
                pass
        if self.output_path and not self.done:
            try:
                self.output_path.unlink(missing_ok=True)
            except Exception:
                pass
        self.cleanup()

    def cleanup(self, keep_output=False):
        shutil.rmtree(self.tmp, ignore_errors=True)


MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
    ".mp4": "video/mp4", ".webm": "video/webm",
    ".md": "text/markdown; charset=utf-8",
    ".log": "text/plain; charset=utf-8",
}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "ShortsLocal/1.0"

    def log_message(self, fmt, *args):
        pass  # не шумим в консоль на каждый кадр

    # ---------- helpers ----------
    def send_json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def read_body(self, limit=512 * 1024 * 1024):
        length = int(self.headers.get("Content-Length") or 0)
        if length > limit:
            raise ValueError("слишком большой запрос")
        return self.rfile.read(length) if length else b""

    def stream_body_to_file(self, path, limit=8 * 1024 * 1024 * 1024):
        length = int(self.headers.get("Content-Length") or 0)
        if length > limit:
            raise ValueError("файл слишком большой")
        left = length
        with open(path, "wb") as f:
            while left > 0:
                chunk = self.rfile.read(min(1024 * 1024, left))
                if not chunk:
                    break
                f.write(chunk)
                left -= len(chunk)
        return length - left

    def _ws_send(self, opcode, payload):
        if isinstance(payload, str):
            payload = payload.encode()
        header = bytearray([0x80 | opcode])
        n = len(payload)
        if n < 126:
            header.append(n)
        elif n < 65536:
            header.append(126)
            header += n.to_bytes(2, "big")
        else:
            header.append(127)
            header += n.to_bytes(8, "big")
        self.wfile.write(bytes(header) + payload)
        self.wfile.flush()

    def _read_exact(self, n):
        data = bytearray()
        while len(data) < n:
            chunk = self.rfile.read(n - len(data))
            if not chunk:
                raise ConnectionError("WebSocket закрылся")
            data.extend(chunk)
        return bytes(data)

    def handle_frames_ws(self, sess):
        """Raw-кадры одним WebSocket-соединением с подтверждением каждого
        кадра: клиент держит окно в 2 кадра, память не растёт."""
        key = self.headers.get("Sec-WebSocket-Key")
        if not key:
            self.send_json({"ok": False, "error": "нужен WebSocket"}, 400)
            return
        accept = base64.b64encode(hashlib.sha1(
            (key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
        self.send_response(101)
        self.send_header("Upgrade", "websocket")
        self.send_header("Connection", "Upgrade")
        self.send_header("Sec-WebSocket-Accept", accept)
        self.end_headers()
        self.close_connection = True
        message = bytearray()
        try:
            while True:
                head = self._read_exact(2)
                fin = bool(head[0] & 0x80)
                opcode = head[0] & 0x0f
                masked = bool(head[1] & 0x80)
                length = head[1] & 0x7f
                if length == 126:
                    length = int.from_bytes(self._read_exact(2), "big")
                elif length == 127:
                    length = int.from_bytes(self._read_exact(8), "big")
                mask = self._read_exact(4) if masked else b""
                payload = bytearray(self._read_exact(length)) if length else bytearray()
                if masked and length:
                    # XOR через большие числа (C), а не побайтный цикл:
                    # кадр 8,3 МБ побайтно стоил секунды на слабом CPU
                    mask_rep = (mask * (length // 4 + 1))[:length]
                    payload = bytearray(
                        (int.from_bytes(payload, "little") ^
                         int.from_bytes(mask_rep, "little")).to_bytes(length, "little"))
                if opcode == 8:  # close
                    break
                if opcode == 9:  # ping -> pong
                    self._ws_send(10, bytes(payload))
                    continue
                if opcode in (0, 2):
                    message.extend(payload)
                    if fin:
                        sess.write_frame(bytes(message))
                        message.clear()
                        self._ws_send(1, json.dumps(
                            {"ok": True, "frames": sess.frames_written}))
        except Exception as e:
            sess.log_error = str(e)
            sess.log_event("ошибка потока кадров: " + str(e))
            try:
                self._ws_send(1, json.dumps(
                    {"ok": False, "error": str(e), **sess.log_info()}))
            except Exception:
                pass

    def get_session(self, sid):
        with SESSIONS_LOCK:
            return SESSIONS.get(sid)

    def drop_session(self, sid):
        with SESSIONS_LOCK:
            SESSIONS.pop(sid, None)

    # ---------- GET ----------
    def do_GET(self):
        path = unquote(urlparse(self.path).path)
        if path == "/api/health":
            enc = probe_encoder()
            self.send_json({
                "ok": bool(enc),
                "ffmpeg": bool(ffmpeg_path()),
                "nativeCompose": 1,
                "encoder": enc or None,
                "exportsDir": str(EXPORTS),
                "logsDir": str(LOGS),
            })
            return
        m = re.match(r"^/api/export/([0-9a-f]{32})/frames-ws$", path)
        if m:
            sess = self.get_session(m.group(1))
            if not sess:
                self.send_json({"ok": False, "error": "сессия экспорта не найдена"}, 404)
                return
            self.handle_frames_ws(sess)
            return
        if path.startswith("/logs/"):
            name = Path(path).name
            target = LOGS / name
            if not re.fullmatch(r"[0-9A-Za-zА-Яа-яЁё._-]+\.log(\.[123])?", name) \
                    or not target.is_file():
                self.send_json({"ok": False, "error": "лог не найден"}, 404)
                return
            self.send_file(target)
            return
        if path == "/":
            path = "/index.html"
        # статика только из папки сайта, exports — только готовые mp4
        if path.startswith("/exports/"):
            name = Path(path).name
            target = EXPORTS / name
            if not name.lower().endswith(".mp4") or not target.is_file():
                self.send_json({"ok": False, "error": "файл не найден"}, 404)
                return
            self.send_file(target, download=True)
            return
        target = (ROOT / path.lstrip("/")).resolve()
        if ROOT not in target.parents and target != ROOT:
            self.send_json({"ok": False, "error": "запрещено"}, 403)
            return
        if not target.is_file() or ".git" in target.parts or "logs" in target.parts:
            self.send_json({"ok": False, "error": "не найдено"}, 404)
            return
        self.send_file(target)

    def send_file(self, target, download=False):
        size = target.stat().st_size
        self.send_response(200)
        ctype = MIME.get(target.suffix.lower(), "application/octet-stream")
        if ".log" in target.name:
            ctype = "text/plain; charset=utf-8"
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(size))
        self.send_header("Cache-Control", "no-store")
        if download:
            self.send_header("Content-Disposition",
                             "attachment; filename*=UTF-8''" + quote(target.name))
        self.end_headers()
        with open(target, "rb") as f:
            shutil.copyfileobj(f, self.wfile, 1024 * 256)

    # ---------- POST ----------
    def do_POST(self):
        path = unquote(urlparse(self.path).path)
        sess = None
        try:
            if path == "/api/log/export":
                payload = json.loads(self.read_body(1024 * 1024) or b"{}")
                info = write_standalone_export_log(payload if isinstance(payload, dict) else {})
                self.send_json({"ok": True, **info})
                return
            if path == "/api/render-log":
                payload = json.loads(self.read_body(1024 * 1024) or b"{}")
                if not isinstance(payload, dict):
                    payload = {}
                session = re.sub(r"[^0-9A-Za-z_-]", "", str(payload.get("session") or ""))[:64] \
                    or uuid.uuid4().hex[:12]
                lines = payload.get("lines") or []
                if not isinstance(lines, list):
                    lines = [str(lines)]
                lines = [str(x)[:1000] for x in lines[:1000]]
                LOGS.mkdir(exist_ok=True)
                target = LOGS / f"render-{session}.log"
                with LOG_LOCK:
                    rotate_journal(target)
                    with open(target, "a", encoding="utf-8") as f:
                        for line in lines:
                            f.write(line.rstrip() + "\n")
                for line in lines:
                    append_journal("render.log", f"[{session}] {line}")
                prune_logs("render-2*.log", LOG_KEEP_RENDER)
                prune_logs("render-*.log", LOG_KEEP_RENDER + 1)  # + общий render.log
                self.send_json({"ok": True, "logFile": target.name,
                                "logUrl": log_url(target), "logsDir": str(LOGS)})
                return
            if path == "/api/export/start":
                cfg = json.loads(self.read_body(1024 * 1024) or b"{}")
                sess = Session(cfg)
                if not sess.encoder:
                    info = sess.finalize_log(
                        "error", error="ffmpeg не найден. Установи ffmpeg и перезапусти сервер.")
                    sess.cleanup()
                    self.send_json({"ok": False, **info,
                                    "error": "ffmpeg не найден. Установи ffmpeg и перезапусти сервер."}, 500)
                    return
                with SESSIONS_LOCK:
                    SESSIONS[sess.id] = sess
                self.send_json({"ok": True, "id": sess.id, "encoder": sess.encoder,
                                **sess.log_info()})
                return

            m = re.match(r"^/api/export/([0-9a-f]{32})/(source|labels|fxaudio|begin|progress|frame|batch|finish|cancel)$", path)
            if not m:
                self.send_json({"ok": False, "error": "неизвестный запрос"}, 404)
                return
            sess = self.get_session(m.group(1))
            action = m.group(2)
            if not sess:
                self.read_body(64 * 1024 * 1024)
                self.send_json({"ok": False, "error": "сессия экспорта не найдена"}, 404)
                return

            with sess.lock:
                if action == "source":
                    ext = Path(self.headers.get("X-Filename", "source.mp4")).suffix.lower()
                    if ext not in (".mp4", ".webm", ".mov", ".mkv", ".avi", ".m4v"):
                        ext = ".mp4"
                    sess.source_path = sess.tmp / ("source" + ext)
                    got = self.stream_body_to_file(sess.source_path)
                    sess.log_event(f"исходник получен сервером: {got} байт")
                    self.send_json({"ok": True})
                elif action == "labels":
                    self.stream_body_to_file(sess.tmp / "labels.png", limit=16 * 1024 * 1024)
                    self.send_json({"ok": True})
                elif action == "progress":
                    self.read_body(1024)
                    progress = sess.tmp / "progress.txt"
                    text = progress.read_text() if progress.exists() else ""
                    frames = re.findall(r"^frame=\s*(\d+)", text, re.MULTILINE)
                    self.send_json({"ok": True, "done": sess.proc.poll() is not None,
                                    "frames": int(frames[-1]) if frames else 0})
                elif action == "fxaudio":
                    sess.fx_path = sess.tmp / "fx.wav"
                    got = self.stream_body_to_file(sess.fx_path, limit=512 * 1024 * 1024)
                    sess.log_event(f"звук залипалки получен: {got} байт WAV")
                    self.send_json({"ok": True})
                elif action == "begin":
                    self.read_body(1024 * 1024)
                    sess.begin()
                    self.send_json({"ok": True, "encoder": sess.encoder})
                elif action == "batch":
                    sess.read_batch(self.rfile, int(self.headers.get("Content-Length", 0)),
                                    int(self.headers.get("X-First-Frame", -1)))
                    self.send_json({"ok": True, "frames": sess.frames_written})
                elif action == "frame":
                    data = self.read_body(16 * 1024 * 1024)
                    sess.write_frame(data)
                    self.send_json({"ok": True, "frames": sess.frames_written})
                elif action == "finish":
                    raw = self.read_body(1024 * 1024)
                    try:
                        payload = json.loads(raw or b"{}")
                        if isinstance(payload, dict):
                            if payload.get("sourceStats"):
                                sess.source_stats = payload["sourceStats"]
                            if isinstance(payload.get("renderStats"), dict):
                                sess.render_stats = payload["renderStats"]
                            if isinstance(payload.get("clientLog"), list):
                                sess.client_log = payload["clientLog"]
                    except Exception:
                        pass
                    result = sess.finish()
                    self.drop_session(sess.id)
                    self.send_json(result)
                elif action == "cancel":
                    raw = self.read_body(1024 * 1024)
                    payload = {}
                    try:
                        payload = json.loads(raw or b"{}") or {}
                    except Exception:
                        payload = {}
                    if isinstance(payload, dict):
                        if payload.get("sourceStats"):
                            sess.source_stats = payload["sourceStats"]
                        if isinstance(payload.get("renderStats"), dict):
                            sess.render_stats = payload["renderStats"]
                        if isinstance(payload.get("clientLog"), list):
                            sess.client_log = payload["clientLog"]
                    sess.cancel(error=str(payload.get("error") or "") if isinstance(payload, dict) else "")
                    info = sess.log_info()
                    self.drop_session(sess.id)
                    self.send_json({"ok": True, **info})
        except Exception as e:
            info = {}
            if sess is not None:
                try:
                    info = sess.finalize_log("error", error=str(e))
                except Exception:
                    info = sess.log_info()
            self.send_json({"ok": False, "error": str(e), **info}, 500)


def main():
    EXPORTS.mkdir(exist_ok=True)
    LOGS.mkdir(exist_ok=True)
    enc = probe_encoder()
    if not ffmpeg_path():
        print("⚠ ffmpeg не найден: сайт откроется, но ffmpeg-экспорт недоступен.")
        print("  Установи ffmpeg (Fedora: sudo dnf install ffmpeg) и перезапусти.")
    else:
        print(f"ffmpeg: энкодер {enc}" +
              (" (аппаратный, видеокарта)" if enc == "h264_vaapi" else " (программный)"))
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"🎬 Shorts Залипалки: http://localhost:{PORT}")
    print(f"   Готовые ролики сервера: {EXPORTS}")
    print(f"   Логи экспорта и рендера: {LOGS}")
    print("   Остановка: Ctrl+C")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nОстановлено.")


if __name__ == "__main__":
    main()
