#!/usr/bin/env python3
"""Phonon Test Bench — a local web UI for the Phonon 40M text-to-speech models.

Stdlib only. Serves the static UI and shells out to the `ptts` CLI
(https://github.com/gradium-ai/xn-ptts) for voice listing and synthesis.
Everything stays on 127.0.0.1; generated WAVs are saved under ./outputs/.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import shlex
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse
import wave
import webbrowser
from array import array
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STATIC_DIR = ROOT / "static"
OUTPUTS_DIR = ROOT / "outputs"

APP_NAME = "Phonon Test Bench"
DEFAULT_PORT = 8788
MAX_TEXT_CHARS = 3000
GENERATE_TIMEOUT_S = 300
MAX_HISTORY = 40

# Gated repos: pinned commits let `ptts` reuse the local cache without a token.
# Override with PHONON_MODEL_EN / PHONON_MODEL_HI if you prefer another checkpoint.
MODELS = {
    "en": {
        "repo": "gradium/phonon-40m-en",
        "label": "phonon-40m-en",
        "name": "English",
        "default_ref": "hf://gradium/phonon-40m-en@7f272ab628805f627d4551034d9b7be3555723e9",
    },
    "hi": {
        "repo": "gradium/phonon-40m-hi",
        "label": "phonon-40m-hi",
        "name": "Hindi",
        "default_ref": "hf://gradium/phonon-40m-hi@bca09534eb973fcacf087f67cab8e8400eba7451",
    },
}

DEFAULT_TEMPERATURE = 0.3
DEFAULT_SEED = "4242424242424242"
DEFAULT_REWRITES = "default"
QUANT = "q8"

ALLOWED_REWRITES = {"default", "all", "none"}

ANSI_RE = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
GEN_RE = re.compile(
    r"generated ([\d.]+)s in ([\d.]+)s \(RTF=([\d.]+), first chunk (\d+)ms\)"
)
RSS_RE = re.compile(r"peak RSS: ([\d.]+) MB")
SAFE_FILE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*\.wav$")


def model_ref(lang: str) -> str:
    env_key = f"PHONON_MODEL_{lang.upper()}"
    return os.environ.get(env_key) or MODELS[lang]["default_ref"]


def find_ptts() -> str | None:
    found = shutil.which("ptts")
    if found:
        return found
    candidates = [
        "/opt/homebrew/bin/ptts",
        "/usr/local/bin/ptts",
        str(Path.home() / ".local/bin/ptts"),
        str(Path.home() / "bin/ptts"),
    ]
    for cand in candidates:
        if os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    return None


PTTS = find_ptts()


class ApiError(Exception):
    def __init__(self, message: str, status: int = 400, log: str | None = None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.log = log


class Cancelled(Exception):
    pass


def clean_log(text: str) -> str:
    text = ANSI_RE.sub("", text or "")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    return "\n".join(line.rstrip() for line in text.splitlines() if line.strip())


def slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return slug or "voice"


def hf_hub_dir() -> Path:
    hf_home = os.environ.get("HF_HOME")
    base = Path(hf_home).expanduser() if hf_home else Path.home() / ".cache" / "huggingface"
    return base / "hub"


def model_cached(lang: str) -> bool:
    repo_dir = hf_hub_dir() / ("models--" + MODELS[lang]["repo"].replace("/", "--"))
    snapshots = repo_dir / "snapshots"
    if not snapshots.is_dir():
        return False
    return any(snap.glob("model.q8.gguf") for snap in snapshots.iterdir() if snap.is_dir())


# --------------------------------------------------------------------------- #
# Voice catalog (ptts --list-voices)
# --------------------------------------------------------------------------- #

_VOICE_LOCK = threading.Lock()
_VOICE_CACHE: dict = {"ts": 0.0, "voices": None, "error": None}


def _parse_voices(stdout: str) -> dict[str, list[dict]]:
    grouped: dict[str, list[dict]] = {"en": [], "hi": []}
    for line in (stdout or "").splitlines():
        parts = line.split("\t")
        if len(parts) < 3:
            continue
        name = parts[0].strip()
        lang = parts[1].strip()
        voice_id = parts[2].strip()
        desc = parts[3].strip() if len(parts) > 3 else ""
        if not name or lang not in grouped:
            continue
        grouped[lang].append({"name": name, "lang": lang, "id": voice_id, "description": desc})
    return grouped


def get_voices(refresh: bool = False) -> tuple[dict[str, list[dict]] | None, str | None]:
    with _VOICE_LOCK:
        now = time.time()
        fresh = _VOICE_CACHE["voices"] is not None and (now - _VOICE_CACHE["ts"]) < 3600
        if fresh and not refresh:
            return _VOICE_CACHE["voices"], None
        if not PTTS:
            return _VOICE_CACHE["voices"], "ptts binary not found"
        try:
            completed = subprocess.run(
                [PTTS, "--list-voices"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=45,
                cwd=str(ROOT),
            )
            if completed.returncode != 0:
                raise RuntimeError(
                    clean_log(completed.stderr)[-400:] or f"exit code {completed.returncode}"
                )
            parsed = _parse_voices(completed.stdout)
            if not parsed["en"] and not parsed["hi"]:
                raise RuntimeError("voice catalog was empty")
            _VOICE_CACHE.update(ts=now, voices=parsed, error=None)
            return parsed, None
        except Exception as exc:  # noqa: BLE001 - keep stale cache if present
            message = f"Could not load the voice catalog: {exc}"
            _VOICE_CACHE["error"] = message
            if _VOICE_CACHE["voices"] is not None:
                return _VOICE_CACHE["voices"], message
            return None, message


# --------------------------------------------------------------------------- #
# WAV helpers
# --------------------------------------------------------------------------- #


def wav_info_and_peaks(path: Path, buckets: int = 560) -> tuple[float, list[float]]:
    with wave.open(str(path), "rb") as wf:
        channels = wf.getnchannels()
        width = wf.getsampwidth()
        rate = wf.getframerate()
        frames = wf.getnframes()
        raw = wf.readframes(frames)
    duration = frames / float(rate) if rate else 0.0
    peaks: list[float] = [0.0] * buckets
    if width == 2 and raw:
        samples = array("h")
        samples.frombytes(raw)
        if sys.byteorder != "little":
            samples.byteswap()
        if channels > 1:
            samples = samples[::channels]
        total = len(samples)
        if total:
            peak = 0.0
            for i in range(buckets):
                start = int(i * total / buckets)
                end = max(start + 1, int((i + 1) * total / buckets))
                chunk = samples[start:end]
                if chunk:
                    value = max(abs(min(chunk)), abs(max(chunk))) / 32768.0
                    if value > peak:
                        peak = value
            norm = peak if peak > 0 else 1.0
            for i in range(buckets):
                start = int(i * total / buckets)
                end = max(start + 1, int((i + 1) * total / buckets))
                chunk = samples[start:end]
                if chunk:
                    value = max(abs(min(chunk)), abs(max(chunk))) / 32768.0
                    peaks[i] = round(value / norm, 3)
    return duration, peaks


# --------------------------------------------------------------------------- #
# Generation
# --------------------------------------------------------------------------- #

GEN_LOCK = threading.Lock()
_RUN: dict = {"proc": None, "cancelled": False}


def _opt_float(payload: dict, key: str, lo: float, hi: float, label: str) -> float | None:
    raw = payload.get(key)
    if raw is None or raw == "":
        return None
    try:
        value = float(raw)
    except (TypeError, ValueError):
        raise ApiError(f"{label} must be a number.") from None
    if not math.isfinite(value) or value < lo or value > hi:
        raise ApiError(f"{label} must be between {lo:g} and {hi:g}.")
    return value


def _opt_int(payload: dict, key: str, lo: int, hi: int, label: str) -> int | None:
    raw = payload.get(key)
    if raw is None or raw == "":
        return None
    try:
        if isinstance(raw, float) and not raw.is_integer():
            raise ValueError
        value = int(str(raw).strip())
    except (TypeError, ValueError):
        raise ApiError(f"{label} must be a whole number.") from None
    if value < lo or value > hi:
        raise ApiError(f"{label} must be between {lo} and {hi}.")
    return value


def _resolve_voice(lang: str, raw_voice: str) -> str | None:
    voice = (raw_voice or "").strip()
    if not voice or voice.lower() == "default":
        return None
    voices, error = get_voices()
    if not voices:
        raise ApiError(error or "Voice catalog is unavailable; use the default voice.", 502)
    for item in voices.get(lang, []):
        if item["name"].lower() == voice.lower() or item["id"] == voice:
            return item["name"]
    raise ApiError(f"Unknown {MODELS[lang]['name']} voice: {voice}")


def _unique_stem(lang: str, voice: str | None) -> str:
    stamp = datetime.now().strftime("%y%m%d-%H%M%S")
    base = f"phonon-{stamp}-{lang}-{slugify(voice or 'default')}"
    stem, n = base, 2
    while (OUTPUTS_DIR / f"{stem}.wav").exists() or (OUTPUTS_DIR / f"{stem}.meta.json").exists():
        stem = f"{base}-{n}"
        n += 1
    return stem


def generate(payload: dict) -> dict:
    if not PTTS:
        raise ApiError("The `ptts` binary was not found on PATH or in /opt/homebrew/bin.", 503)

    lang = str(payload.get("lang") or "").strip().lower()
    if lang not in MODELS:
        raise ApiError("Choose a model: en (English) or hi (Hindi).")

    text = str(payload.get("text") or "").strip()
    if not text:
        raise ApiError("Add some text to synthesize.")
    if len(text) > MAX_TEXT_CHARS:
        raise ApiError(f"Text is too long ({len(text)} characters; the limit is {MAX_TEXT_CHARS:,}).")

    voice = _resolve_voice(lang, str(payload.get("voice") or ""))

    delta = _opt_float(payload, "duration_delta", -1.0, 1.0, "Pace (duration_delta)")
    temperature = _opt_float(payload, "temperature", 0.0, 2.0, "Temperature")
    cfg_coef = _opt_float(payload, "cfg_coef", 0.0, 5.0, "CFG coefficient")
    threads = _opt_int(payload, "threads", 1, 64, "CPU threads")

    rewrites = str(payload.get("rewrites") or DEFAULT_REWRITES).strip().lower()
    if rewrites not in ALLOWED_REWRITES:
        raise ApiError("Text rewrites must be default, all, or none.")

    raw_seed = str(payload.get("seed") if payload.get("seed") is not None else DEFAULT_SEED).strip()
    if not raw_seed.isdigit():
        raise ApiError("Seed must be a whole, non-negative number.")
    seed_int = int(raw_seed)
    if seed_int >= 2**64:
        raise ApiError("Seed must be smaller than 2^64.")
    seed = str(seed_int)

    if temperature is None:
        temperature = DEFAULT_TEMPERATURE
    if delta is None:
        delta = 0.0

    OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)
    stem = _unique_stem(lang, voice)
    out_path = OUTPUTS_DIR / f"{stem}.wav"
    meta_path = OUTPUTS_DIR / f"{stem}.meta.json"

    cmd: list[str] = [
        PTTS,
        "--model",
        model_ref(lang),
        "--lang",
        lang,
        "--quant",
        QUANT,
        "-o",
        str(out_path),
    ]
    if voice:
        cmd += ["--voice", voice]
    if abs(delta) > 1e-9:
        cmd += ["--condition", f"duration_delta={delta:g}"]
    if abs(temperature - DEFAULT_TEMPERATURE) > 1e-9:
        cmd += ["--temperature", f"{temperature:g}"]
    if seed != DEFAULT_SEED:
        cmd += ["--seed", seed]
    if cfg_coef is not None:
        cmd += ["--cfg-coef", f"{cfg_coef:g}"]
    if threads is not None:
        cmd += ["--threads", str(threads)]
    if rewrites != DEFAULT_REWRITES:
        cmd += ["--rewrites", rewrites]
    cmd.append(text)

    preview = shlex.join(["ptts"] + cmd[1:])

    started = time.monotonic()
    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
        cwd=str(ROOT),
    )
    _RUN["proc"] = proc
    _RUN["cancelled"] = False
    cancelled = False
    try:
        try:
            stdout, stderr = proc.communicate(timeout=GENERATE_TIMEOUT_S)
        except subprocess.TimeoutExpired:
            proc.kill()
            stdout, stderr = proc.communicate()
            cancelled = _RUN["cancelled"]
            if cancelled:
                raise Cancelled() from None
            raise ApiError(
                f"Generation timed out after {GENERATE_TIMEOUT_S} seconds.", 504, clean_log(stderr)
            ) from None
        elapsed = time.monotonic() - started
        cancelled = _RUN["cancelled"]
    finally:
        _RUN["proc"] = None

    log = clean_log("\n".join(part for part in (stderr, stdout) if part))

    if proc.returncode != 0 or not out_path.is_file():
        for leftover in (out_path, meta_path):
            try:
                leftover.unlink()
            except OSError:
                pass
        if cancelled:
            raise Cancelled()
        raise ApiError(
            f"ptts could not generate audio (exit code {proc.returncode}).", 500, log or None
        )

    duration, peaks = wav_info_and_peaks(out_path)
    size_bytes = out_path.stat().st_size

    gen_match = GEN_RE.search(log)
    rss_match = RSS_RE.search(log)
    gen_s = float(gen_match.group(2)) if gen_match else round(elapsed, 3)
    rtf = float(gen_match.group(3)) if gen_match else round(gen_s / duration, 4) if duration else None
    first_chunk_ms = int(gen_match.group(4)) if gen_match else None
    peak_rss_mb = float(rss_match.group(1)) if rss_match else None

    meta = {
        "id": stem,
        "file": out_path.name,
        "created": datetime.now().isoformat(timespec="seconds"),
        "created_label": datetime.now().strftime("%b %d, %H:%M"),
        "lang": lang,
        "model": MODELS[lang]["label"],
        "text": text,
        "voice": voice or "default",
        "settings": {
            "duration_delta": round(delta, 3),
            "temperature": round(temperature, 3),
            "seed": seed,
            "cfg_coef": cfg_coef,
            "threads": threads,
            "rewrites": rewrites,
            "quant": QUANT,
        },
        "stats": {
            "duration_s": round(duration, 3),
            "gen_s": round(gen_s, 3),
            "wall_s": round(elapsed, 3),
            "rtf": rtf,
            "first_chunk_ms": first_chunk_ms,
            "peak_rss_mb": peak_rss_mb,
            "size_bytes": size_bytes,
        },
        "command": preview,
        "log": log,
        "peaks": peaks,
    }
    meta_path.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    return meta


# --------------------------------------------------------------------------- #
# History
# --------------------------------------------------------------------------- #


def load_history() -> list[dict]:
    items: list[dict] = []
    if not OUTPUTS_DIR.is_dir():
        return items
    for meta_file in OUTPUTS_DIR.glob("*.meta.json"):
        try:
            meta = json.loads(meta_file.read_text(encoding="utf-8"))
            wav = OUTPUTS_DIR / str(meta.get("file", ""))
            if SAFE_FILE_RE.match(wav.name) and wav.is_file():
                items.append(meta)
        except Exception:  # noqa: BLE001 - skip broken sidecars
            continue
    items.sort(key=lambda m: str(m.get("created", "")), reverse=True)
    return items[:MAX_HISTORY]


def safe_output_path(name: str) -> Path:
    if not isinstance(name, str) or not SAFE_FILE_RE.match(name):
        raise ApiError("Invalid file name.", 400)
    path = (OUTPUTS_DIR / name).resolve()
    if path.parent != OUTPUTS_DIR.resolve() or not path.is_file():
        raise ApiError("File not found.", 404)
    return path


def delete_take(name: str) -> str:
    path = safe_output_path(name)
    stem = path.stem
    meta_path = OUTPUTS_DIR / f"{stem}.meta.json"
    try:
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        paired = meta.get("file")
        if isinstance(paired, str) and SAFE_FILE_RE.match(paired):
            paired_path = (OUTPUTS_DIR / paired).resolve()
            if paired_path.parent == OUTPUTS_DIR.resolve():
                try:
                    paired_path.unlink()
                except FileNotFoundError:
                    pass
            if paired != path.name:
                # A meta sidecar pointed at a different wav; the requested one is still removed below.
                pass
    except FileNotFoundError:
        pass
    except Exception:  # noqa: BLE001
        pass
    try:
        meta_path.unlink()
    except FileNotFoundError:
        pass
    target = path if path.exists() else None
    if target is not None:
        target.unlink()
    return stem


# --------------------------------------------------------------------------- #
# HTTP handler
# --------------------------------------------------------------------------- #


def _json_bytes(obj) -> bytes:
    return json.dumps(obj, ensure_ascii=False).encode("utf-8")


class Handler(BaseHTTPRequestHandler):
    server_version = "PhononBench/1.0"

    def log_message(self, fmt: str, *args) -> None:  # noqa: A003
        sys.stderr.write("[%s] %s\n" % (time.strftime("%H:%M:%S"), fmt % args))

    # ---- helpers ---------------------------------------------------------- #

    def send_json(self, obj, status: int = 200) -> None:
        body = _json_bytes(obj)
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def read_json(self) -> dict:
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length > 100_000:
            raise ApiError("Request body is too large.", 413)
        raw = self.rfile.read(length) if length else b"{}"
        try:
            data = json.loads(raw.decode("utf-8"))
        except Exception:
            raise ApiError("Request body must be valid JSON.", 400) from None
        if not isinstance(data, dict):
            raise ApiError("Request body must be a JSON object.", 400)
        return data

    def serve_file(self, path: Path, content_type: str, download_name: str | None = None,
                   head_only: bool = False) -> None:
        try:
            data = path.read_bytes()
        except OSError:
            self.send_json({"ok": False, "error": "File not found."}, 404)
            return
        total = len(data)
        start, end = 0, total - 1
        status = 200
        range_header = self.headers.get("Range")
        if range_header and total > 0:
            match = re.match(r"bytes=(\d*)-(\d*)$", range_header.strip())
            if match:
                first, last = match.group(1), match.group(2)
                if first == "" and last == "":
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{total}")
                    self.end_headers()
                    return
                if first == "":
                    suffix = int(last)
                    start = max(0, total - suffix)
                    end = total - 1
                else:
                    start = int(first)
                    end = int(last) if last else total - 1
                if start >= total or end < start:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{total}")
                    self.end_headers()
                    return
                end = min(end, total - 1)
                status = 206
        chunk = data[start : end + 1] if total else b""
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(len(chunk)))
        self.send_header("Cache-Control", "no-store")
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{total}")
        if download_name:
            quoted = urllib.parse.quote(download_name)
            self.send_header("Content-Disposition", f"attachment; filename*=UTF-8''{quoted}")
        self.end_headers()
        if head_only:
            return
        try:
            self.wfile.write(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass

    # ---- routes ----------------------------------------------------------- #

    def do_HEAD(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/audio/"):
            name = urllib.parse.unquote(parsed.path[len("/audio/"):])
            try:
                path = safe_output_path(name)
            except ApiError as err:
                self.send_json({"ok": False, "error": err.message}, err.status)
                return
            self.serve_file(path, "audio/wav", head_only=True)
            return
        self.send_response(200)
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if path == "/" or path == "/index.html":
            self.serve_file(STATIC_DIR / "index.html", "text/html; charset=utf-8")
            return

        if path.startswith("/static/"):
            rel = urllib.parse.unquote(path[len("/static/"):])
            target = (STATIC_DIR / rel).resolve()
            static_root = STATIC_DIR.resolve()
            if target.parent != static_root and static_root not in target.parents:
                self.send_json({"ok": False, "error": "Not found."}, 404)
                return
            if not target.is_file():
                self.send_json({"ok": False, "error": "Not found."}, 404)
                return
            ext = target.suffix.lower()
            ctype = {
                ".html": "text/html; charset=utf-8",
                ".css": "text/css; charset=utf-8",
                ".js": "text/javascript; charset=utf-8",
                ".svg": "image/svg+xml",
                ".png": "image/png",
                ".json": "application/json; charset=utf-8",
                ".ico": "image/x-icon",
            }.get(ext, "application/octet-stream")
            self.serve_file(target, ctype)
            return

        if path == "/favicon.ico":
            self.serve_file(STATIC_DIR / "favicon.svg", "image/svg+xml")
            return

        if path.startswith("/audio/"):
            name = urllib.parse.unquote(path[len("/audio/"):])
            try:
                audio_path = safe_output_path(name)
            except ApiError as err:
                self.send_json({"ok": False, "error": err.message}, err.status)
                return
            download_name = audio_path.name if query.get("download") else None
            self.serve_file(audio_path, "audio/wav", download_name=download_name)
            return

        if path == "/api/status":
            version = None
            if PTTS:
                try:
                    out = subprocess.run(
                        [PTTS, "--version"], capture_output=True, text=True, timeout=10
                    ).stdout.strip()
                    version = out or None
                except Exception:  # noqa: BLE001
                    version = None
            voices, _ = get_voices()
            self.send_json(
                {
                    "ok": True,
                    "app": APP_NAME,
                    "ptts": PTTS,
                    "version": version,
                    "outputs_dir": str(OUTPUTS_DIR),
                    "models": {
                        lang: {
                            "label": MODELS[lang]["label"],
                            "repo": MODELS[lang]["repo"],
                            "cached": model_cached(lang),
                            "ref": model_ref(lang),
                        }
                        for lang in ("en", "hi")
                    },
                    "voice_counts": {
                        lang: len(voices.get(lang, [])) if voices else 0 for lang in ("en", "hi")
                    },
                }
            )
            return

        if path == "/api/voices":
            refresh = bool(query.get("refresh"))
            voices, error = get_voices(refresh=refresh)
            self.send_json(
                {
                    "ok": voices is not None,
                    "error": error,
                    "voices": voices or {"en": [], "hi": []},
                }
            )
            return

        if path == "/api/history":
            self.send_json({"ok": True, "items": load_history()})
            return

        self.send_json({"ok": False, "error": "Not found."}, 404)

    def do_POST(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/generate":
            if not GEN_LOCK.acquire(blocking=False):
                self.send_json(
                    {"ok": False, "error": "A generation is already running. Wait for it or cancel it."},
                    409,
                )
                return
            try:
                payload = self.read_json()
                meta = generate(payload)
                self.send_json({"ok": True, "item": meta})
            except Cancelled:
                self.send_json({"ok": False, "cancelled": True, "error": "Generation cancelled."})
            except ApiError as err:
                body = {"ok": False, "error": err.message}
                if err.log:
                    body["log"] = err.log
                self.send_json(body, err.status)
            except Exception as exc:  # noqa: BLE001
                self.send_json({"ok": False, "error": f"Unexpected server error: {exc}"}, 500)
            finally:
                GEN_LOCK.release()
            return

        if path == "/api/cancel":
            proc = _RUN.get("proc")
            cancelled = False
            if proc is not None and proc.poll() is None:
                _RUN["cancelled"] = True
                try:
                    proc.terminate()
                except OSError:
                    pass
                cancelled = True
            self.send_json({"ok": True, "cancelled": cancelled})
            return

        if path == "/api/delete":
            try:
                payload = self.read_json()
                stem = delete_take(str(payload.get("file") or ""))
                self.send_json({"ok": True, "deleted": stem})
            except ApiError as err:
                self.send_json({"ok": False, "error": err.message}, err.status)
            return

        if path == "/api/reveal":
            try:
                payload = self.read_json()
                name = payload.get("file")
                if name:
                    target = safe_output_path(str(name))
                    args = ["open", "-R", str(target)]
                    message = "Revealed in Finder."
                else:
                    OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)
                    args = ["open", str(OUTPUTS_DIR)]
                    message = "Opened outputs folder."
                if sys.platform != "darwin":
                    self.send_json({"ok": False, "error": "Reveal is only available on macOS."})
                    return
                result = subprocess.run(args, capture_output=True, text=True)
                if result.returncode != 0:
                    raise ApiError(result.stderr.strip() or "Could not open Finder.", 500)
                self.send_json({"ok": True, "message": message})
            except ApiError as err:
                self.send_json({"ok": False, "error": err.message}, err.status)
            return

        self.send_json({"ok": False, "error": "Not found."}, 404)


class BenchServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main() -> int:
    parser = argparse.ArgumentParser(description=f"{APP_NAME} — local UI for Phonon TTS")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help=f"Port to listen on (default {DEFAULT_PORT})")
    parser.add_argument("--host", default="127.0.0.1", help="Host to bind (default 127.0.0.1)")
    parser.add_argument("--no-browser", action="store_true", help="Do not open the browser automatically")
    args = parser.parse_args()

    OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)

    httpd = None
    port = args.port
    for candidate in range(args.port, args.port + 21):
        try:
            httpd = BenchServer((args.host, candidate), Handler)
            port = candidate
            break
        except OSError:
            continue
    if httpd is None:
        print(f"Could not find a free port between {args.port} and {args.port + 20}.", file=sys.stderr)
        return 1

    url = f"http://{args.host}:{port}"
    print(f"{APP_NAME}")
    print(f"  {url}")
    print(f"  outputs: {OUTPUTS_DIR}")
    if not PTTS:
        print("  warning: `ptts` was not found — install it with: brew install gradium-ai/tap/ptts")
    else:
        print(f"  runtime: {PTTS}")
    print("  Press Ctrl+C to stop.\n", flush=True)

    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping.")
    finally:
        proc = _RUN.get("proc")
        if proc is not None and proc.poll() is None:
            proc.terminate()
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
