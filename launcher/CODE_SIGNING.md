# Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by
[SignPath Foundation](https://signpath.org).

> **Status:** applied for. Until SignPath Foundation approves the project, releases are published unsigned.

## What gets signed

Only builds that GitHub Actions makes from the source in this repository are signed. That means the
`.github/workflows/launcher.yml` workflow, started by a `launcher-v*` tag. It signs two files: the app itself
(`Neptune Launcher.exe`) and its installer (`Neptune-Launcher-Setup.exe`). Nothing built on someone's own computer is
ever signed.

## Team roles

- Committers and reviewers: [emerythemodder](https://github.com/emerythemodder)
- Approvers: [emerythemodder](https://github.com/emerythemodder)

An approver checks and approves every signing request in SignPath by hand before a release is published.

## Privacy

This program will not transfer any information to other networked systems unless specifically requested by the user
or the person installing or operating it.

It only goes online for things you start:

- **Signing in:** Microsoft and Xbox Live, to sign in and check that you own Minecraft: Java Edition.
- **Playing:** Mojang, for the game, its libraries and assets. Fabric, Quilt, Forge, NeoForge and OptiFine, for the
  loader you pick.
- **Browsing and installing:** Modrinth, CurseForge and neptunemc.com, when you browse, install or update mods,
  modpacks, resource packs and shaders.
- **Skins:** mc-heads.net, for player heads.
- **New versions:** GitHub, to look for newer versions of the launcher and Neptune projects.

## Reporting a problem

Open an issue at [github.com/emerythemodder/NeptuneMods/issues](https://github.com/emerythemodder/NeptuneMods/issues).

## Turning signing on (for maintainers)

Do this after SignPath Foundation approves the project. The names below match the workflow; if you pick others, change
them in `.github/workflows/launcher.yml` as well.

1. In SignPath, create a project `neptune-launcher` that trusts GitHub as its build system. Add a signing policy
   `release-signing` that needs manual approval.
2. Add two artifact configurations:

   `unpacked` signs the app inside the unpacked folder:

   ```xml
   <artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
     <zip-file>
       <pe-file path="Neptune Launcher.exe">
         <authenticode-sign />
       </pe-file>
     </zip-file>
   </artifact-configuration>
   ```

   `installer` signs the installer:

   ```xml
   <artifact-configuration xmlns="http://signpath.io/artifact-configuration/v1">
     <zip-file>
       <pe-file path="Neptune-Launcher-Setup.exe">
         <authenticode-sign />
       </pe-file>
     </zip-file>
   </artifact-configuration>
   ```

3. In GitHub, open **Settings → Secrets and variables → Actions**. Add a secret `SIGNPATH_API_TOKEN` (a CI user's API
   token from SignPath) and a variable `SIGNPATH_ORGANIZATION_ID`. Keep the token in GitHub Secrets only, never in the
   code or a chat.
4. Push a tag such as `launcher-v0.3.2`. The workflow waits while you approve both signing requests in SignPath, then
   publishes the signed installer.
