# Wardrobe – your digital closet

Photograph your clothes, shoes and bags. The AI recognizes every item, even when several are in one photo. Then the app suggests outfits for the weather, the occasion and the place, and it learns from your 👍 and 👎.

- **Works like a real app on your phone:** it's a Progressive Web App, so it installs from the browser and needs no app store.
- **Your data stays with you:** photos, outfits and ratings are stored only on your device.
- **Live weather:** by city or current location, for today, tomorrow or the day after, from [Open-Meteo](https://open-meteo.com). It's free and needs no account.
- **AI of your choice:** Claude (Anthropic), Google Gemini (free tier) or OpenRouter (many models, including open source).
- **Product photos:** turns a crumpled or rotated snapshot into a straight, wrinkle-free photo on white, like an online shop (the original is kept).
- **Try it on:** upload one full-body photo of yourself and see a look or a single piece on you (AI preview).
- **Learns your taste:** liked combinations and favorite pieces are favored, and disliked combinations never come back.
- **Share outfits:** send an outfit as an image collage via WhatsApp, Instagram and so on.
- **Extras:** backup and restore as a file, °C/km/h or °F/mph, and it works offline for browsing your closet.

## Publish on GitHub (one time, about 10 minutes)

1. Create a free account at [github.com](https://github.com).
2. Create a new repository, e.g. `wardrobe`, and set it to **Public**.
3. Click **Add file → Upload files**, drag in all files from this folder, then click **Commit changes**.
4. Go to **Settings → Pages**, choose branch `main` and folder `/ (root)`, then click **Save**.
5. After a minute or two the app is live at `https://YOUR-NAME.github.io/wardrobe/`

Send that link to your friends.

## Hosting on Netlify (with built-in AI, no API key)

The project has two parts:

| Folder | What it is |
|---|---|
| `public/` | The app itself (static files) |
| `netlify/functions/ai.mjs` | A small server function at `/api/ai` that calls Claude through **Netlify AI Gateway**, so phones need no API key |
| `netlify/functions/image.mjs` | `/api/image`: product photos and try-on with Google's Gemini image model through the AI Gateway |

**Deploy:** drag the **whole project folder** (the one containing `netlify.toml` and `package.json`) onto your project's **Deploys** page on Netlify. Netlify installs the dependency, builds the function and publishes `public/`. In the deploy log you should see two functions, `ai` and `image`. Use the drop zone on the **Deploys** page, not the agent prompt box (an agent run costs credits and may change files).

**Access code:** the function only answers requests that carry the access code stored in the Netlify environment variable `APP_ACCESS_CODE` (Project configuration → Environment variables). Without it, anyone who knows your address could use up your credits. Open the app once with `https://YOUR-SITE.netlify.app/#code=YOUR_CODE` on each device; the app remembers the code and removes it from the address bar. To lock everyone out, change the variable and redeploy.

**Costs:** AI Gateway usage is paid from your Netlify credits (Free plan: a monthly credit allowance; $1 of model usage = 180 credits). One photo scan or outfit request with Claude Sonnet is roughly 1 cent. To spend less, set the environment variable `AI_MODEL` to a cheaper Claude model. Product photos and try-on images cost noticeably more than text requests (a few cents each); `IMAGE_MODEL` overrides the image model. Check usage under **Team → Usage**.

You can still use your own API key instead (Claude, Gemini or OpenRouter) in the app's Settings.

## Install on your phone

- **iPhone:** open the link in **Safari**, tap the Share icon, then **Add to Home Screen**.
- **Android:** open the link in **Chrome**, tap the menu (⋮), then **Install app** or **Add to Home screen**.

The app then opens full screen from its own icon, like any other app.

## Set up the AI

Tap the gear icon at the top right of the app, pick a provider and paste your API key.

| Provider | Cost | Get a key |
|---|---|---|
| Claude (Anthropic) | pay per use, excellent photo recognition | [console.anthropic.com](https://console.anthropic.com/settings/keys) |
| Google Gemini | free tier with daily limits | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| OpenRouter | many models, some free (`:free`) | [openrouter.ai/keys](https://openrouter.ai/keys) |

If you leave the model field empty, the app uses a sensible default (for OpenRouter you need to enter one). Tap **Test connection** to check that everything works. Providers rename models from time to time, so if you get "Model not found", enter a current model name in Settings.

**Important:**
- Your key is stored only on your phone. It is never in the code and never on GitHub. Never upload a key to the repository.
- Everyone you share the app with enters their **own** key and uses their own quota. Don't hand out your key.
- On Gemini's free tier, Google may use your inputs to improve its models. Keep that in mind before uploading personal photos.
- In the Anthropic Console you can set a monthly spending limit, so there are no surprises.

## Data and backups

Everything is stored locally in the browser on each device. That means:
- Every person has their own closet.
- If you delete the app or clear the website data, your closet is gone. Make a backup now and then: *Settings → Download backup*.
- To switch phones, download a backup and restore it on the new device.

## Publishing updates

1. Change the files in the repository.
2. In `public/sw.js`, bump the line `const VERSION = "wardrobe-v1";`, e.g. to `v2`.
3. Phones pick up the new version the next time the app is opened, at the latest on the second launch.

## Files

| File | Contents |
|---|---|
| `public/index.html` | Layout and design (Atelier Archive) |
| `public/app.js` | Logic: storage, AI, weather, ratings, crop editor, sharing, backup |
| `public/sw.js` | Offline start and installability |
| `public/manifest.webmanifest` | App name, colors, icons |
| `public/icon-*.png`, `public/apple-touch-icon.png` | App icons |
| `netlify/functions/ai.mjs` | AI endpoint via Netlify AI Gateway |
| `netlify/functions/image.mjs` | Image endpoint (product photos, try-on) |
| `netlify.toml`, `package.json` | Netlify build settings and dependency |

## Test locally

```bash
cd public && python3 -m http.server 8000
```

(The `/api/ai` function only runs on Netlify or with `netlify dev`.)

Then open `http://localhost:8000` in your browser. On a phone, camera and location only work over `https`, so use the GitHub Pages address there.

## Privacy, in short

- Photos you add are sent to the AI provider you choose, so it can recognize the items. Nothing else is sent.
- Your city or location is sent to Open-Meteo for the forecast.
- There is no server, no account and no tracking. The app is just static files on GitHub Pages.
