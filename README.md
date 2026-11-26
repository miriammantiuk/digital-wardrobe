# Wardrobe – your digital closet

Photograph your clothes, shoes and bags. The AI recognizes every item, even when several are in one photo. Then the app suggests outfits for the weather, the occasion and the place, and it learns from your 👍 and 👎.

- **Works like a real app on your phone:** it's a Progressive Web App, so it installs from the browser and needs no app store.
- **Your data stays with you:** photos, outfits and ratings are stored only on your device.
- **Live weather:** by city or current location, for today, tomorrow or the day after, from [Open-Meteo](https://open-meteo.com). It's free and needs no account.
- **AI of your choice:** Claude (Anthropic), Google Gemini (free tier) or OpenRouter (many models, including open source).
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

## Alternative: private repo + Netlify (free)

Keep the repository private and let Netlify host the app:

1. Create a free account at [netlify.com](https://www.netlify.com) and sign in with GitHub.
2. Click **Add new site → Import an existing project → GitHub** and pick the private `wardrobe` repository. Allow Netlify access to it when asked.
3. Leave the build command empty, set the publish directory to `.` (already set in `netlify.toml`), and click **Deploy**.
4. Your app is live at `https://SOMETHING.netlify.app`. You can rename it under **Site configuration → Change site name**.

Every push to `main` redeploys the app automatically.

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
2. In `sw.js`, bump the line `const VERSION = "wardrobe-v1";`, e.g. to `v2`.
3. Phones pick up the new version the next time the app is opened, at the latest on the second launch.

## Files

| File | Contents |
|---|---|
| `index.html` | Layout and design |
| `app.js` | Logic: storage, AI, weather, ratings, sharing, backup |
| `sw.js` | Offline start and installability |
| `manifest.webmanifest` | App name, colors, icons |
| `netlify.toml` | Netlify hosting settings |
| `icon-*.png`, `apple-touch-icon.png` | App icons |

## Test locally

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000` in your browser. On a phone, camera and location only work over `https`, so use the GitHub Pages address there.

## Privacy, in short

- Photos you add are sent to the AI provider you choose, so it can recognize the items. Nothing else is sent.
- Your city or location is sent to Open-Meteo for the forecast.
- There is no server, no account and no tracking. The app is just static files on GitHub Pages.
