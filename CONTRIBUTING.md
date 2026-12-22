# Contributing

Issues and pull requests are welcome.

## One rule that always holds

**Never read, list or watch chat logs.** Not to count usage, not to find a session, not to debug.
The extension gets its numbers only from the plan limit answers of Claude and Codex.
A change that touches chat or session history will not be merged.

Also:

1. A sign-in token is only read and only sent to its own service. It is never stored, logged or put in an error message.
2. Tests never need a real Claude or Codex sign-in. CI has none and must never need one.

## Build and test

You need Node.js 24.

1. `npm ci`
2. `npm run check` checks the types.
3. `npm test` runs the unit tests.
4. `npm run package` builds the `.vsix`.
5. `npm run check:vsix` makes sure the `.vsix` holds only the expected files. A new file that should ship must be added to `.vscodeignore` and to `scripts/check-vsix.js`.
6. `npm run test:integration` downloads a copy of VS Code and tests the packaged extension in it, as on a computer with neither Claude nor Codex. Run step 4 first. On Linux without a screen, use `xvfb-run -a npm run test:integration`. It stops with a message if Codex is installed in a system folder. Set `VSCODE_VERSION` to test another version, such as `1.90.0`.

`npm run smoke` runs the built extension against your own Claude and Codex and prints percentages and reset times. It is for your computer only, not for CI.

## How a release happens

1. Raise the version: `npm version 0.3.0 --no-git-tag-version`.
2. Add a `## [0.3.0] - date` section to `CHANGELOG.md`. It becomes the release notes.
3. Merge to `main`.

The Release workflow does the rest. If the tag for that version does not exist, it runs all of CI on Windows, macOS and Linux, then creates the tag and a GitHub Release with the `.vsix` and its SHA256 file. A merge that does not change the version releases nothing.

If the run fails, fix the cause and push again, or use "Re-run failed jobs".

## Publishing to the stores (maintainer)

Both stores are off until you switch them on. Both use trusted publishing, so no lasting token is kept in the repository.

First, on GitHub: under Settings, Environments, create an environment named `publish`. Under "Deployment branches and tags", allow only `main`.

### VS Code Marketplace

1. Sign in at https://marketplace.visualstudio.com/manage and create the publisher `almasumdev` if it does not exist yet.
2. Open the publisher, choose "Trusted Publishing" and create a policy. Repository owner `almasumdev`, repository `claude-codex-usage`, workflow `release.yml`, environment `publish`.
3. On GitHub, under Settings, Secrets and variables, Actions, Variables, add `PUBLISH_VS_MARKETPLACE` with the value `true`.

### Open VSX

The first publish needs a token. After that the token is deleted.

1. Create an Eclipse account at https://accounts.eclipse.org with your GitHub user name in it.
2. Sign in at https://open-vsx.org with GitHub. Under Settings, connect your Eclipse account and sign the Publisher Agreement.
3. Under Settings, Access Tokens, create a token.
4. Create the namespace once: `npx ovsx create-namespace almasumdev -p <token>`.
5. Ask for ownership of the namespace: open an issue at https://github.com/EclipseFdn/open-vsx.org/issues/new/choose. Trusted publishing needs an owner.
6. On GitHub, add the token as the secret `OVSX_PAT` in the `publish` environment, and add the variable `PUBLISH_OPEN_VSX` with the value `true`.
7. Publish the first version (see below).
8. Once you own the namespace: at https://open-vsx.org/user-settings/trusted-publishers, register GitHub Actions with owner `almasumdev`, repository `claude-codex-usage`, workflow `release.yml`, environment `publish`.
9. Delete the `OVSX_PAT` secret and revoke the token.

### Publishing a release that already exists

In GitHub, open Actions, Release, "Run workflow", keep the branch `main` and enter the tag, such as `v0.2.0`. It publishes the `.vsix` from that release without building it again. A version a store already has is skipped.
