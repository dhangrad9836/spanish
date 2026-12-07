# Fluidez

A static, offline-friendly Castilian Spanish trainer built for real conversations: family
dinners, phone calls, shops, the doctor, travel and small talk.

Everything is plain HTML, CSS and JavaScript — no build step and no backend — so it runs
directly on GitHub Pages. Progress is stored in your browser's `localStorage`.

## What's inside

- **Scenarios** — 17 real-life situations with 160+ Castilian phrases, translations and
  notes on how Spanish is actually used in Spain (vosotros, *vale*, *coger*, *el móvil*…).
- **Review** — spaced repetition (Leitner boxes) that schedules what you're about to forget,
  mixing Spanish → English and English → Spanish cards.
- **Listen** — hear a phrase in Spanish and pick the meaning; replay or slow it down.
- **Speak** — say the phrase into your microphone and get a word-by-word match score
  against what a native speaker would say, plus the model audio.
- **Verbs** — the 16 verbs you need most, conjugated in present, preterite, imperfect and
  future, with a fast drill.
- **Guide** — pronunciation for Castilian Spanish, the grammar that trips learners up,
  Spain vs. Latin America vocabulary, and family/in-law vocabulary.

## Run it locally

ES modules need a server, so open it over HTTP rather than double-clicking the file:

```bash
python -m http.server 8000
# then http://localhost:8000
```

or `bun x serve .` if you prefer.

## Publish it on GitHub Pages

The workflow in `.github/workflows/deploy.yml` publishes the repo root every time you push
to `main`.

1. Create an empty repository on GitHub, then from this folder:

   ```bash
   git init
   git add .
   git commit -m "Fluidez: Castilian Spanish trainer"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<repo-name>.git
   git push -u origin main
   ```

2. On GitHub, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. The **Deploy to GitHub Pages** workflow runs. When it finishes, the site is live at
   `https://<your-username>.github.io/<repo-name>/`.

All asset paths are relative and routing uses URL hashes, so the app works from a project
subpath without any configuration.

## Notes

- Microphone scoring uses the Web Speech API: Chrome or Edge on desktop/Android. If it is
  unavailable, the app still lets you listen, reveal the answer and self-check.
- Audio uses the Spanish voice installed on your device. If none is installed, the app says
  so in **Settings**; add one in your OS language settings.
- Progress lives in this browser only. **Settings → Reset progress** clears it.
