<img src="extension/icons/128.png" alt="" width="72">

# Raw Manga Translator

A Chrome extension that translates raw comics (Chinese, Japanese, Korean, English) into English, or another language you pick, right on the page.

<p align="center">
  <img src=".github/assets/page.png" alt="Sample comic page with Chinese dialogue translated into English inside the speech bubbles" width="560">
</p>

| Step | Where it runs |
|---|---|
| Find speech bubbles and read the text (OCR) | On your device, small models (~46 MB) |
| Translate | On your device, Chrome's built-in translator (download each language pack once) |
| Chinese to Vietnamese | On your device, CVDICT + Sino-Vietnamese readings + a dictionary you import; no pack needed |
| AI translation (optional) | On OpenRouter, with your own API key. Only the text is sent, never the image. Free models are used by default |

## Install

**Ready-made:** download the zip file from the repository's latest release and unzip it, then follow steps 2 to 4 with the `raw-manga-translator` folder. To update, unzip over the same folder and reload the extension, so Chrome keeps your settings.

**From source:**

1. Run `npm install`, then `npm run setup` (downloads fixed versions of the models and dictionaries, checks their SHA-256 and builds `extension/assets` and `extension/vendor`).
2. Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select the `extension` folder (or the unzipped one).
3. Open the extension's Settings, check the **Target language** (English by default) and click **Download** for each language you read.
4. Optional, for AI: paste an [OpenRouter](https://openrouter.ai/settings/keys) key in Settings and click **Save**.

## Use

Click the extension icon and choose **Translate this page**, or press Alt+Shift+T. Images are translated as you scroll to them. Turn on **Always translate this site** to skip this step next time.

Each image has a small bar in its top right corner:

| On the image | What it does |
|---|---|
| Label | Says where the translation comes from: **Machine translated** (Chrome), **Dictionary translated** or **Translated by AI** |
| **Retry** | Loads the image again, then reads and translates it from scratch. Your edits and AI lines are kept |
| **Hide** / **Show** | Hides the translation of this image so you can see the original, and brings it back |
| **AI translate page** | Translates the whole image with one AI request. Hidden when AI has already translated the image, or will do it by itself |

Click a translated line to edit it, translate just that line again, or add a name that should always be translated the same way.

## AI translation

- **One image:** click **AI translate page**. Lines appear one by one as the AI finishes them.
- **One line:** click the line, then **AI translate**.
- **Every image you scroll to:** turn on **Translate with AI** in the popup. It uses one request per image and pauses after 30 images on a page, or if a request fails; press **Retry** to go on.

In readers that show one page at a time, going back to an earlier page shows its translation at once and does not ask the AI again. This covers the last 40 images and lasts until the site loads a new page in the tab or you turn translation off.

Results are also saved, so reopening a page later costs nothing more for the lines that were translated. Your edits are used on every site; AI lines only on the site they came from, so a page that tricks the AI cannot affect others.

**Model:** the default, *Any free model (automatic)*, uses a free model that answers quickly. Settings lists the other free and paid models. **Let the AI think first** is off by default; it is slower but may be more accurate.

**Limits:** the popup and Settings show how many free requests are left today and whether your key has a spending limit. Set the limit itself on [OpenRouter](https://openrouter.ai/settings/keys).

**If it is slow:** press F12 on the comic page, open the Console tab and type `Raw Manga AI` in the filter box. The log shows which model was asked, whether it is queued, thinking or writing, each finished line, and why a request failed. It never contains your API key.

## How It Works

```mermaid
flowchart TD
    A["An image is on screen or about to scroll into view"] --> B{"Read before?"}
    B -- "No" --> C["Find the speech bubbles"]
    C --> D["Split each bubble into lines or columns and read them"]
    D --> E["Work out the language"]
    B -- "Yes" --> F{"Line edited or AI-translated before?"}
    E --> F
    F -- "Yes" --> G["Use the saved translation"]
    F -- "No, Chinese to Vietnamese" --> H["Built-in dictionary"]
    F -- "No, other languages" --> I["Chrome's offline translator"]
    G --> J["Cover the original text and draw the translation"]
    H --> J
    I --> J
    J --> K{"AI asked for?"}
    K -- "Clicked, or Translate with AI is on" --> L["Send the text of the whole image to OpenRouter"]
    L --> M["Replace each line as it arrives and save it"]
    K -- "No" --> N["Done, nothing was sent to an AI"]
```

1. **Pick the images.** The extension looks for images and canvases large enough to be comic pages. It works on at most two at a time, nearest to the screen first, and leaves pages far below until you scroll towards them.
2. **Find the bubbles.** A small model marks the speech bubbles and the text in them. Long webtoon strips are cut into overlapping tiles first, so no bubble is lost at a cut.
3. **Read the text.** Each bubble is split into columns (vertical text) or lines (horizontal text), leaving out the bubble outline and furigana. A second model reads them, several ways when it is unsure, and the most confident reading wins. Common mistakes, such as a missing ー or っ, are then repaired.
4. **Translate.** For each line, the first of these that applies is used:
   1. your own edit, or an AI translation saved on the same site;
   2. the built-in dictionary, for Chinese to Vietnamese;
   3. Chrome's offline translator, with your names filled in.
5. **Draw.** The original lettering is covered with the colour of the bubble, and the translation is fitted into the bubble at about the original size. The image itself is never changed, which is why **Hide** can bring the original back at once.
6. **Ask AI, only if you want it.** All lines of the image go out in one request, with their positions and your names, so the AI can follow the conversation across bubbles. The answer is streamed, and each line replaces the machine translation as soon as it is complete.

**What is saved:** text read from images, machine translations, AI translations and your edits are kept in the browser on your device. An image is recognised by its content, so it is not read again even if its address changes. **Retry** ignores what was read and machine-translated before, but keeps AI lines and your edits.

**What leaves your device:**

- **The text of a page, only when you use AI.** It goes to OpenRouter, together with any saved names that appear in it, and OpenRouter passes it on to the provider of the model. Providers, especially of free models, may keep the text or use it for training. Their policies and your [OpenRouter privacy settings](https://openrouter.ai/settings/privacy) decide that, so do not use AI on text you want to keep private.
- **Requests without any page text, once you have saved an OpenRouter key or use the AI part of Settings.** The extension asks OpenRouter for its public model list, and for the limits of your key.

Otherwise nothing goes to OpenRouter. Images are downloaded from the comic site as usual and never sent anywhere. Your key is kept in the browser on your device, not encrypted, and is only sent to OpenRouter.

| Part | Job |
|---|---|
| `content.js` | Finds images on the page, draws translations and the buttons on each image |
| `sw.js` | Passes messages between the page and the translator, and keeps the API key away from the page |
| `offscreen.js` | Reads and translates in the background: `lib/ocr.js`, `lib/translate.js`, `lib/ai.js` |
| `popup.html`, `options.html` | The popup and the Settings page |

## Screenshots

Taken on the sample comic page in `test/`. The translations and limits shown are simulated.

| Popup | Edit a line | Settings |
|---|---|---|
| <img src=".github/assets/popup.png" alt="Popup to turn translation on, pick the languages, turn on AI and see what is left of the AI limits" width="220"> | <img src=".github/assets/edit.png" alt="Box for editing a translation, translating again and adding a name" width="300"> | <img src=".github/assets/options.png" alt="Settings page with language packs, names, dictionary, AI and the limits of the API key" width="300"> |

## Tests

- `npm test`: dictionary, text handling, OCR clean-up, AI requests and limits.
- `node test/server.mjs`, then `node test/e2e.mjs` in another terminal: runs the extension in a real Chrome with a temporary profile. Chrome's language packs and the AI API are simulated.
- `node test/paging.mjs`: goes forward and back in readers that show one page at a time, in a real Chrome, and checks that nothing is translated twice.
- `node test/security.mjs`: checks in a real Chrome that a page cannot borrow your cookies, reach the translator directly, read the API key or go past the limit on automatic AI translation.
- `node test/real.mjs /test/out/page.webp ja en`: translates a real image with Chrome's real language pack (put the image in `test/out`, which is not committed).

## Releases

Every pull request and every merge into `main` runs the unit tests and checks the libraries for known vulnerabilities. If both pass on `main`, the extension is built with its models and dictionaries and published as a tagged release (`.github/workflows/release.yml`). The version is the first two numbers in `package.json` plus the number of the run, for example `v0.1.7`. The release writes it into `package.json`, `package-lock.json` and `extension/manifest.json` and commits that to `main`, so run `git pull` before your next change. For a bigger update, change the first two numbers in `package.json`.

The same run, and another one on the 1st of every month that makes no release, looks for newer versions of the models, dictionaries and libraries. If there are any, it shows a warning and opens an issue that asks you to check and update them; the release is still built, with the current versions. Close the issue to skip those versions. You can also run `npm run updates` yourself. The versions are in `scripts/files.mjs` and `package.json`.

To make the same folder yourself, run `npm run setup`, then `npm run pack`; it appears in `dist`. To run the browser tests on it, set `EXTENSION` to its full path.

## Licence

The code is under the [MIT licence](LICENSE). The models, dictionaries and onnxruntime-web keep their own licences, listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). In particular, `assets/zh.json` is under CC BY-SA 4.0, so a version of it that you pass on must stay under that licence. Every release contains all licence texts.
