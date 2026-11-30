# Neptune Launcher

A Minecraft launcher for Windows with Neptune, Modrinth and CurseForge built in. Make an instance, add mods and press
Play. Download it from [neptunemc.com](https://neptunemc.com/#/download).

## Building

You need Windows and Node.js 22.

```
npm ci
npm test
npm run dist
```

`npm run dist` type-checks, builds the interface and packages `release/Neptune-Launcher-Setup.exe`. While working on
it, `npm run dev` builds the interface and starts the app.

## Releases

GitHub Actions builds the releases (`.github/workflows/launcher.yml` in this repository). Push a tag such as
`launcher-v0.3.2` and the workflow builds the app, signs it, and publishes `Neptune-Launcher-Setup.exe` as a GitHub
release. The website's Download page offers the newest release automatically.

## Licence

The code is under the [MIT licence](LICENSE): you can use, change and share it, as long as you keep the copyright
notice and licence with it.

**The Neptune name and logo aren't covered by that licence.** If you publish your own version, give it a different name
and logo so nobody mistakes it for the official Neptune Launcher.

The background photo, "Crystal clear turquoise water under a bright blue sky" by
[Marc Snailum](https://unsplash.com/@snailumm) on
[Unsplash](https://unsplash.com/photos/crystal-clear-turquoise-water-under-a-bright-blue-sky-4Mv0cHVZ4PA), is used
under the Unsplash License.

## Code signing

Releases are signed through SignPath Foundation's free programme for open-source projects. See the
[code signing policy](CODE_SIGNING.md).
