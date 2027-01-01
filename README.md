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

1. Run `npm install`, then `npm run setup` (downloads the models and dictionaries and builds `extension/assets` and `extension/vendor`).
2. Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select the `extension` folder.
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
- **Every image you scroll to:** turn on **Translate with AI** in the popup. It uses one request per image and pauses if a request fails; press **Retry** to go on.

Results are saved, so reopening a page costs nothing more.

**Model:** the default, *Any free model (automatic)*, uses a free model that answers quickly. Settings lists the other free and paid models. **Let the AI think first** is off by default; it is slower but may be more accurate.

**Limits:** the popup and Settings show how many free requests are left today and whether your key has a spending limit. Set the limit itself on [OpenRouter](https://openrouter.ai/settings/keys).

**If it is slow:** press F12 on the comic page, open the Console tab and type `Raw Manga AI` in the filter box. The log shows which model was asked, whether it is queued, thinking or writing, each finished line, and why a request failed. It never contains your API key.

## Screenshots

Taken on the sample comic page in `test/`. The translations and limits shown are simulated.

| Popup | Edit a line | Settings |
|---|---|---|
| <img src=".github/assets/popup.png" alt="Popup to turn translation on, pick the languages, turn on AI and see what is left of the AI limits" width="220"> | <img src=".github/assets/edit.png" alt="Box for editing a translation, translating again and adding a name" width="300"> | <img src=".github/assets/options.png" alt="Settings page with language packs, names, dictionary, AI and the limits of the API key" width="300"> |

## Tests

- `npm test`: dictionary, text handling, OCR clean-up, AI requests and limits.
- `node test/server.mjs`, then `node test/e2e.mjs` in another terminal: runs the extension in a real Chrome with a temporary profile. Chrome's language packs and the AI API are simulated.
- `node test/real.mjs /test/out/page.webp ja en`: translates a real image with Chrome's real language pack (put the image in `test/out`, which is not committed).

## Data licences

PP-OCRv5 and comic-text-and-bubble-detector: Apache-2.0. CVDICT (Phong Phan): CC BY-SA 4.0 with shortened meanings, so `assets/zh.json` is also CC BY-SA 4.0. Unihan: Unicode License. onnxruntime-web: MIT.
