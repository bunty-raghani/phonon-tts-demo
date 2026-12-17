# Phonon Test Bench

A local listening bench for the **Phonon 40M** text-to-speech models in **English** and **Hindi**.

| Model | Language | Link | Weights used | License |
|---|---|---|---|---|
| Phonon 40M English | English (`en`) | [gradium/phonon-40m-en](https://huggingface.co/gradium/phonon-40m-en) | `model.q8.gguf` (74.6 MB, 8-bit) | CC BY-NC 4.0 |
| Phonon 40M Hindi | Hindi (`hi`) | [gradium/phonon-40m-hi](https://huggingface.co/gradium/phonon-40m-hi) | `model.q8.gguf` (74.6 MB, 8-bit) | CC BY-NC 4.0 |

The app is a zero-dependency web UI wrapped around the local [`ptts`](https://github.com/gradium-ai/xn-ptts)
CLI: type text, pick a voice, turn the knobs, generate, listen right in the page, then download the
WAV or replay and compare takes from the history. Everything runs on your own computer — no cloud,
no accounts, no telemetry, no `pip install` for the UI itself.

> Phonon is made by [Gradium](https://gradium.ai/phonon). The runtime is MIT OR Apache-2.0; both
> 40M model weights and voices are **CC BY-NC 4.0** (non-commercial use only).

---

## Quick start (already set up)

**macOS:** double-click **`PhononTestBench.command`** in this folder.

**Any terminal:**

```bash
./run.sh                 # or: python3 server.py
```

Your browser opens automatically at <http://127.0.0.1:8788>. Press **Ctrl+C** in the terminal to
stop the server. If port 8788 is taken, the server tries the next 20 ports and prints the one it
picked.

Useful flags:

```bash
python3 server.py --port 9000      # prefer another port
python3 server.py --no-browser     # don't open a browser tab
python3 server.py --host 0.0.0.0   # expose on the LAN (no auth — trusted networks only)
```

---

## Setup from scratch

Everything below is what you need on a fresh machine.

### 1. Clone the repository

```bash
git clone https://github.com/bunty-raghani/phonon-tts-demo.git
cd phonon-tts-demo
```

Repository: <https://github.com/bunty-raghani/phonon-tts-demo>

### 2. Install Python and the `ptts` runtime

- **Python 3.9+** is required to run the local server (standard library only — nothing to `pip install`).
- **`ptts` 0.9.0+** does the actual speech synthesis. There is no PyTorch, no Rust toolchain and no
  Node.js build step.

Recommended install (macOS / Linux, prebuilt binary from Gradium's Homebrew tap):

```bash
brew install gradium-ai/tap/ptts
ptts --version
```

Other ways to install `ptts`:

- **Prebuilt archive** for macOS (Apple silicon / Intel), Linux (x86_64 / ARM64) and Windows x64:
  see [xn-ptts GitHub Releases](https://github.com/gradium-ai/xn-ptts/releases), extract, and put
  `ptts` on your `PATH`.
- **Python package** (contains the same Rust runtime, only needs `numpy`):
  `pip install ptts` — then the UI's auto-detection finds it via the Python environment's `bin`
  folder, or keep using `uvx ptts …` for command-line checks.

If the UI can't find `ptts`, the top-right status pill turns red. The server also looks in
`/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin` and `~/bin`.

### 3. Get access to the two models on Hugging Face (one time)

Both 40M repos are **gated** on Hugging Face (auto-approved). You need a free Hugging Face account
and a read token for the **first** download:

1. Sign in and open each model page, then click **Agree and access repository**:
   - <https://huggingface.co/gradium/phonon-40m-en> — English
   - <https://huggingface.co/gradium/phonon-40m-hi> — Hindi
2. Create a read token at <https://huggingface.co/settings/tokens> (a classic **Read** token, or a
   fine-grained token with "Read access to contents of all public gated repos you can access").
3. Make it available to `ptts`:

   ```bash
   export HF_TOKEN=hf_xxxxxxxxxxxxxxxxx          # simplest: set for this shell
   ```

   or save it once with the Hugging Face CLI:

   ```bash
   pip install -U "huggingface_hub[cli]"         # if `hf` is not installed yet
   hf auth login
   ```

On the first generation the UI downloads only what it needs for each language — the q8 GGUF weights,
the built-in default voice and config/tokenizer files, about **72 MiB per model** — into
`~/.cache/huggingface/hub/`. Catalog voices (~256 KB each) are fetched only when you select them.
The app pins the current model commits, so after the first download the cached files load without a
token on later runs. If you clear the cache, you'll need the token again.

> Want to check the CLI by hand before opening the UI? With `HF_TOKEN` set:
>
> ```bash
> ptts --model hf://gradium/phonon-40m-en@7f272ab628805f627d4551034d9b7be3555723e9 \
>   --lang en --quant q8 "Hello from Phonon." -o hello.wav
> ```

### 4. Run the app

```bash
./run.sh
# or: python3 server.py
```

Open <http://127.0.0.1:8788> if the browser did not open by itself. Type something, pick a voice
and press **Generate audio** (or **⌘↵** / **Ctrl+Enter**).

---

## What you can do

- **Switch models** with the English / हिन्दी toggle at the top. The whole bench recolours
  (cobalt for English, marigold for Hindi), and the sample texts and voice list follow.
- **Write or paste text** up to 3,000 characters, import a `.txt` / `.md` file, or drag-drop one
  onto the text box. Preset chips load examples that exercise numbers, currency, dates, phone
  numbers, punctuation and longer paragraphs.
- **Script mismatch hint:** if you type Devanagari with the English model selected (or Latin text
  with the Hindi model), a hint appears with a one-click switch.
- **Pick a voice:** the built-in default voice, or one of the **42 English** / **6 Hindi** catalog
  voices with descriptions. Search filters by name or style. Only the voice you actually use is
  downloaded (~256 KB each, cached in `~/.cache/huggingface/hub`).
- **Tune the take:**
  - **Pace** — `--condition duration_delta=…` from faster (`-0.5`) to slower (`+0.5`); `0` is natural.
  - **Temperature** — `--temperature` 0–1 (default `0.30`); lower is steadier, higher is livelier.
  - **Seed** — `--seed`; same text + voice + settings + seed gives the same take. The dice rolls a new one.
  - **More knobs** — optional `--cfg-coef` (classifier-free guidance, `1.0` disables), optional
    `--threads` (CPU threads, blank = all cores), and `--rewrites` (`default`, `all`, or `none`
    for how numbers, symbols, times and addresses are spelled out).
- **Generate** with the button or **⌘↵ / Ctrl+Enter**. A live timer runs while `ptts` works; **Esc**
  or **Cancel** stops a generation cleanly (no leftover files).
- **Listen in the deck:** oscilloscope-style waveform, play/pause, click-to-seek and a seek slider.
  The generated WAV is also saved automatically to `outputs/` and offered as **Download WAV**.
- **Show in Finder / Open outputs folder** reveals the saved file or folder on macOS.
- **Command & runner log** shows the exact `ptts` command (with a Copy button) and the full runner
  output, including RTF, first-chunk latency and peak RAM.
- **Takes** lists everything you generated, newest first: click play to load a take into the deck,
  download it, **reuse** its text + voice + settings, or delete it (removes both the WAV and its
  metadata sidecar). The current take is tinted in its model's colour.
- **Persistence:** text, selected voice per language, settings and the last model are saved in
  `localStorage`, so reloading the tab restores your bench.

## UI control → `ptts` equivalent

| UI control | CLI equivalent |
|---|---|
| English / हिन्दी toggle | `--model hf://gradium/phonon-40m-en@…` or `…-hi@…` |
| Text box | positional `TEXT` argument |
| Voice list | `--voice NAME` (omitted for the checkpoint's built-in voice) |
| Pace | `--condition duration_delta=-0.30` (only passed when non-zero) |
| Temperature | `--temperature 0.35` (only passed when not `0.3`) |
| Seed | `--seed 123…` (only passed when not the default) |
| CFG coefficient | `--cfg-coef 1.5` (only when filled) |
| CPU threads | `--threads 4` (only when filled) |
| Text rewrites | `--rewrites all` (only when not `default`) |
| Model language | `--lang en` or `--lang hi` |
| Weight format | `--quant q8` (fixed: 8-bit GGUF, 71 MiB, CPU) |
| Output file | `-o outputs/phonon-<timestamp>-<lang>-<voice>.wav` |

## Voices

Built-in default voices need no download. Catalog voices come from
[`gradium/phonon-voices`](https://huggingface.co/gradium/phonon-voices) and are fetched on demand.

- **Hindi (6):** Neha (soft, gentle), Priya (bright, welcoming), Shreya (breathy, reassuring),
  Siddharth (warm, resonant), Aditya (deep, steady), Rahul (soft, trustworthy).
- **English (42):** a mix of everyday and character voices — Zoey, Juniper, Everly, Harper, Hadley,
  Delia, Easton, Micah, Trevor, Russell, Preston, Miles, Sterling, Marlowe, Brooklyn, Maeve, Freya,
  Pippa, Elodie-Rose, Imogen, Lottie, Alfie, Hugh, Edwin, Spencer, Toby, Teddy, Bryony, Reuben,
  Tilly, plus character voices such as Captain Silas Blackwater, Morwenna of the Deep,
  Old Mortlake, Azgorath, Fennick the Young Elf, The Thing Under the Stairs, Vyrmathrax the Ancient,
  Grub the Ogre, Master Aldric, The Snow Queen, Sir Bramwell and Fairy Godmother.

Voice descriptions live right in the list — that's the closest thing to an "emotion" control.
Phonon has **no emotion tags, SSML or non-verbal tags**; character comes from voice choice, wording
and punctuation, pacing (`duration_delta`), and subtle take-to-take variation from the
seed/temperature.

## Models, gating and offline use

Both 40M repos are **gated** on Hugging Face, so the server uses pinned commit IDs:

```
hf://gradium/phonon-40m-en@7f272ab628805f627d4551034d9b7be3555723e9   →  https://huggingface.co/gradium/phonon-40m-en
hf://gradium/phonon-40m-hi@bca09534eb973fcacf087f67cab8e8400eba7451   →  https://huggingface.co/gradium/phonon-40m-hi
```

With a pinned revision, `ptts` loads cached files without needing a token on each run. Each model
takes ~72 MiB in `~/.cache/huggingface/hub/` (q8 weights + default voice + config/tokenizer only;
the full repos contain more weight formats and total ~258 MB each). If you clear the cache, the
first download needs your Hugging Face terms accepted and `HF_TOKEN` / `hf auth login`.

To point the bench at other checkpoints, set environment variables before starting the server:

```bash
PHONON_MODEL_EN="hf://gradium/phonon-40m-en" PHONON_MODEL_HI="hf://gradium/phonon-40m-hi" ./run.sh
```

The UI's language toggle stays `en` / `hi`; the checkpoint IDs are what change. Unpinned gated IDs
ask the Hub for the current revision, so they need a token every run.

## Requirements

- **macOS / Linux / Windows** with **Python 3.9+** (the server uses only the standard library).
- **`ptts` 0.9.0+** on `PATH`, or in `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`, `~/bin`
  (`brew install gradium-ai/tap/ptts`, ~26 MB, no Python/PyTorch/Rust runtime needed).
- A **Hugging Face account and token** for the first download of the two gated models; accepted
  terms on both model pages (see [Setup from scratch](#setup-from-scratch)).
- A browser with modern CSS/JS (Chrome, Safari, Firefox, Edge).

## Project layout

```
server.py                 stdlib HTTP server + API + ptts runner
static/index.html         page markup
static/style.css          instrument-panel theme + responsive layout
static/app.js             UI state, playback, waveform, history
static/favicon.svg        icon
outputs/                  generated WAVs + .meta.json sidecars (history, peaks, logs) — git-ignored
run.sh                    launcher (terminal)
PhononTestBench.command   double-click launcher (macOS)
README.md                 this file
.gitignore                keeps outputs, caches, OS files and secrets out of Git
```

## API (used by the UI, handy for scripting)

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/status` | `ptts` version/path, model cache status |
| `GET` | `/api/voices[?refresh=1]` | Catalog voices grouped by language |
| `GET` | `/api/history` | Up to 40 latest takes with metadata and waveform peaks |
| `POST` | `/api/generate` | `{lang, text, voice?, duration_delta?, temperature?, seed?, cfg_coef?, threads?, rewrites?}` |
| `POST` | `/api/cancel` | Stop the running generation (partial files are removed) |
| `POST` | `/api/delete` | `{file}` — delete a take and its WAV |
| `POST` | `/api/reveal` | `{file?}` — reveal a take or the outputs folder in Finder |
| `GET` | `/audio/<file>` | Serve a WAV with Range support (`?download=1` attaches a filename) |

Example:

```bash
curl -s http://127.0.0.1:8788/api/generate \
  -H 'Content-Type: application/json' \
  -d '{"lang":"en","text":"Hello from Phonon.","voice":"Easton","duration_delta":-0.2}' \
  | python3 -m json.tool
```

## Good to know

- **Speed:** q8 runs on the CPU in a fraction of real time (typically 10–20× faster than real time
  on an Apple-silicon laptop) and uses ~200–300 MB RAM per generation. No GPU required.
- **Storage:** each take is saved as `outputs/<name>.wav` plus `outputs/<name>.meta.json` (text,
  settings, stats, command, log, waveform peaks). Delete unneeded takes from the Takes list.
  Nothing ever overwrites an existing file. `outputs/` is git-ignored and never committed.
- **First run after reboot** may take a moment while `ptts` verifies the cached model on the Hub.
  Pinned commit IDs load from cache without a token.
- **`ptts` not found?** The status pill turns red. Install it with
  `brew install gradium-ai/tap/ptts`, then restart the server.
- **Voice catalog offline?** The list falls back to the built-in default voice; everything else
  still works from cache.
- **Ports:** default `8788`, auto-increments if busy. `--no-browser` disables auto-opening the tab.
- **Licences:** model weights and voices are **CC BY-NC 4.0** (non-commercial). The `ptts` runtime
  is MIT OR Apache-2.0.
