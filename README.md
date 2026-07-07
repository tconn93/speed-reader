# SwiftRead — Professional Speed Reader

A browser-based RSVP (Rapid Serial Visual Presentation) speed reading application. Read faster by eliminating subvocalization and eye movement bottlenecks.

## Features

- **RSVP Display** — Words flash one at a time at a fixed focal point
- **ORP Highlighting** — Optimal Recognition Point character highlighted in red for faster word recognition
- **Adjustable Speed** — 50–1200 WPM with real-time adjustment
- **Adjustable Font Size** — 18–96px for comfortable reading
- **Multi-word Chunks** — Display 1–4 words at a time
- **Smart Pacing** — Longer words get proportionally more time
- **Keyboard Shortcuts** — Full control without touching the mouse
- **Dark & Light Mode** — Easy on the eyes
- **Persistent Settings** — Preferences saved to localStorage
- **Progress Tracking** — Word count, progress %, time remaining

## Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `Space` | Play / Pause |
| `←` `→` | Skip backward / forward 1 word |
| `↑` `↓` | Increase / decrease speed by 10 WPM |
| `R` | Reset to beginning |

## Usage

Open `index.html` in any modern browser, or serve with any static file server:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

## Structure

```
speed-reader/
├── index.html      # Main page
├── css/
│   └── style.css   # Styles (dark/light themes)
├── js/
│   └── app.js      # RSVP engine & UI logic
└── README.md
```
