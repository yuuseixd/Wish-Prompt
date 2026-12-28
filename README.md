<p align="center">
  <img src="docs/comic.png" alt="Three-panel comic. One: someone shouts at the computer for a 10% off coupon in the cart and gets three wrong answers: a poem about coupons, ten carts and a deleted cart. Two: Wish Prompt asks if delivery is discounted too, and they pick products only. Three: they paste the prompt, it works, and they say: that's exactly it!">
</p>

<img src="build/icon.png" alt="" width="96">

# Wish Prompt

Wish Prompt turns your rough ideas into clear, ready-to-use prompts for AI coding agents, by asking smart questions first and using your project's context.

It is a Windows desktop app. You type or dictate what you want in your own words, answer a few questions, and copy a prompt that is ready to paste into your coding agent.

**[Download for Windows](https://github.com/yuuseixd/Wish-Prompt/releases/latest)**. It works with Claude and ChatGPT, and you choose which one in the app.

**Before you start, [update Claude Code or Codex](#keep-your-ai-up-to-date) to the latest version.** The app depends on them, and an old version may not work.

## See it in action

<a href="docs/wish-prompt.mp4"><img src="docs/preview.webp" alt="Silent preview: a rough request about missing cake photos is typed, a few questions are answered, and a clear prompt is copied." width="880"></a>

[Download the full video](docs/wish-prompt.mp4) (91 seconds, with sound). Luna Bakery is a fictional shop. The screens are real, with example answers, and the preview is sped up.

## How it works

1. **Choose a project folder, or pick Just Prompt.** With a project, the app reads it once and saves a summary in `.wish-prompt/CONTEXT.md`, which you can correct. With Just Prompt, there is no project: the app works only with what you write or say.
2. **Say what you want.** Write it however it comes to mind.
3. **Decide what is missing.** The app shows what it understood, then asks questions, lists its assumptions and suggests additions. Nothing is preselected, and nothing goes into the prompt without your answer.
4. **Copy the prompt.** Every part comes from your request, your answers or your project, if you opened one. Anything you left out stays out.

It also:

- works out whether you want code, an image, a video or a document, and brings in only the project details that fit. You can also pick code, image and video yourself, one or more
- asks its questions in the language you wrote your request in
- writes the prompt in English, Portuguese, Spanish, French, German or Italian, whatever language you write your request in
- attaches the project images that the prompt mentions
- warns you when the project has changed since it was analyzed
- lets you rename a project in the app, with a right-click, without touching its folder
- keeps a history of requests and versions, per project

The interface is in English.

## Requirements

- Windows 10 or 11, 64-bit
- One of these, or both, **always on the latest version**:
  - [Claude Code](https://code.claude.com/docs/en/setup) for Windows, with a Claude subscription or an Anthropic Console account
  - [Codex](https://developers.openai.com/codex/cli) for Windows, with a ChatGPT plan that includes it

### Keep your AI up to date

> [!IMPORTANT]
> Wish Prompt talks to Claude and ChatGPT through Claude Code and Codex. **An old version of either one is the most common reason for the app not to work.** Update before you install Wish Prompt, and again whenever something stops working.

Open PowerShell and run the commands for the AI you use:

| | Claude Code | Codex |
| --- | --- | --- |
| **See your version** | `claude --version` | `codex --version` |
| **Oldest version the app accepts** | 2.1.295 | 0.179.0 |
| **Update** | `claude update` | `codex update` |
| **Install, or repair if the update fails** | `irm https://claude.ai/install.ps1 \| iex` | `irm https://chatgpt.com/codex/install.ps1 \| iex` |

- Installed Claude Code with WinGet? Update it with `winget upgrade Anthropic.ClaudeCode`.
- Installed Codex with npm? Update it with `npm install -g @openai/codex@latest`.
- Installed Claude Code with npm? The app can't use that one. Install it with the command in the table.

After updating, go back to Wish Prompt and click **Check again**. If your version is too old, the app says which one you have, which one it needs and the command to run.

### Any model works

Wish Prompt isn't tied to one model. It uses the one you chose in Claude Code (Opus, Sonnet, Haiku, Fable) or in Codex (any model in its list), as long as your plan includes it. To change it, type `/model` in Claude Code or Codex. The next request already uses the new one. **Claude account** and **ChatGPT account** show the current one.

### If something goes wrong

The message on screen says what happened and what to do. When it has **Technical details**, **Copy details** copies the program, its version and what it answered, without your Windows user name, email or keys. Paste that into an [issue](https://github.com/yuuseixd/Wish-Prompt/issues) to ask for help.

## Install

1. Open the [latest release](https://github.com/yuuseixd/Wish-Prompt/releases/latest) and download `Wish-Prompt-Setup-<version>.exe`.
2. Run it. It installs for your user only and doesn't ask for administrator rights.

**Windows will probably warn you.** The installer isn't digitally signed yet, so Windows may say "Windows protected your PC". If you downloaded it from this repository, choose **More info**, then **Run anyway**. To check the file first, compare its SHA-256 with the one in the release notes:

```powershell
Get-FileHash .\Wish-Prompt-Setup-<version>.exe
```

If you'd rather not run an unsigned file, build it from source.

You can also install from the terminal, with the same command that [updates the app](#update-from-the-terminal).

## Updates

When a new version is published here, the app tells you. It asks GitHub for the latest version when it opens and about once an hour while it's in use, and shows a bar at the top with **Update now** and **Later**. Nothing is downloaded or installed until you choose **Update now**.

Then the app downloads the new installer, about 110 MB, while you keep working. It checks that the file was signed with the author's update key, which isn't stored on GitHub, and refuses any file that wasn't. Then it closes, installs the new version and opens again.

In-app updates start with version 0.19.0. If you have an older version, update once with one of the options below.

Your settings, projects and history are kept, because they live outside the program folder. When a version changes how they are saved, the app converts them by itself. What changed in each version is on the [Releases page](https://github.com/yuuseixd/Wish-Prompt/releases).

### Update from the terminal

Close Wish Prompt, open PowerShell and run:

```powershell
irm https://raw.githubusercontent.com/yuuseixd/Wish-Prompt/main/update.ps1 | iex
```

[`update.ps1`](update.ps1) compares your version with the latest release and stops if you already have it. Otherwise it downloads the installer from this repository, checks its SHA-256, installs it for your user and opens the app. If the app is open, it asks you to close it and changes nothing. It never asks for administrator rights.

This command runs a script from the internet, so read [the script](update.ps1) first if you want to know exactly what it does.

### Update with the installer

Download the new `Wish-Prompt-Setup-<version>.exe` from the [latest release](https://github.com/yuuseixd/Wish-Prompt/releases/latest) and run it with the app closed. It replaces the old version.

### Update from source

If you run the app from source, get the new code in the project folder:

```bash
git pull
npm install
npm run dev
```

## Run it from source

You need [Node.js](https://nodejs.org) 24 and [Git](https://git-scm.com). From the project folder:

```bash
npm install
npm run dev
```

To build the installer, which ends up in `dist/`:

```bash
npm run installer
```

## Voice input (optional)

Dictation shows the words as you speak and follows the AI you chose. With Claude, the audio goes to Anthropic through your Claude account. With ChatGPT, it goes to OpenAI through your ChatGPT account. The microphone stays off until you agree, and you can turn dictation off at any time, at the end of the **Speak language** list next to the microphone button.

- **Claude** listens in one language at a time. It starts with your Windows language, or English if that one isn't supported, and **Speak language** offers the [20 languages Claude Code supports](https://code.claude.com/docs/en/voice-dictation#change-the-dictation-language). The app remembers your choice. It needs a Claude subscription, not an API key.
- **ChatGPT** recognizes the language you speak, so the box shows **Automatic**. It uses the Codex voice conversation channel, which is experimental and may change. The app discards ChatGPT's spoken replies and stops any task it tries to start, so your words only become text.

## Your account and your data

- You sign in on Anthropic's or OpenAI's website. Claude Code keeps the Claude credential, and Codex keeps the ChatGPT one in Windows Credential Manager. The app never sees, stores or forwards your password, sign-in link or code.
- Your requests and the project excerpts needed to answer them are sent to the AI you chose, through your own account, and they use your plan's limits.
- `.env` files, keys and certificates are off limits. Claude Code is told not to read them. Codex has no access to your project at all: it can only ask the app for a file, and the app refuses those.
- The ChatGPT sign-in belongs to this app only. From your personal Codex settings it reads only the model name, and it changes nothing there.
- Requests, answers and history stay on your computer. The app has no server and collects no usage data. To look for updates, it asks GitHub for the latest version and sends nothing about you or your projects.

## Tests

```bash
npm run typecheck   # type checking
npm test            # unit tests
npm run test:ui     # opens the real app with Claude Code and Codex simulated
```

None of these commands call an AI or use your plan.

## Support

Wish Prompt is free. If it helps you, you can [buy me a coffee](https://buymeacoffee.com/yuuseixd).

## Credits

The built-in dictionary of terms draws on the public prompting guides from Anthropic and OpenAI, on Lauren Tan's [pstack](https://github.com/cursor/plugins/tree/main/pstack) and on Matt Pocock's [AI Coding Dictionary](https://github.com/mattpocock/dictionary-of-ai-coding).

## License

[MIT](LICENSE)

Wish Prompt is an independent project. It is not affiliated with or endorsed by Anthropic or OpenAI.
