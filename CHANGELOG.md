# Changelog

All `@oked/*` packages share one version. This file notes behavior changes that are not yet in a tagged release, then the notes for each tag.

Decisions are made in Telegram, on the [web dashboard](https://oked.ai/dashboard), and in the [OKed iPhone app](https://apps.apple.com/app/oked/id6824192679). The app approves or denies with Face ID. Questions: [contact@oked.ai](mailto:contact@oked.ai).

## Unreleased

- Public docs say approvals can be done in the [OKed iPhone app](https://apps.apple.com/app/oked/id6824192679), alongside Telegram and the [web dashboard](https://oked.ai/dashboard). The app approves or denies with Face ID. Rules are created on the web dashboard.
- Pairing in `oked init`, `oked-codex init`, `oked-cursor init`, `oked-copilot init`, and `/oked:pair` says you can approve in the OKed iPhone app (https://apps.apple.com/app/oked/id6824192679), Telegram, or the web dashboard.
- `/oked:pair` docs say to approve the pairing link in the OKed iPhone app, Telegram, or the web dashboard. Rules are created and edited on the web dashboard. On Telegram, Rule on the card opens that editor. Links that pointed at https://oked.ai/security now point at https://oked.ai/privacy.
- The `@oked/scan` report names Telegram, the web dashboard, and the OKed iPhone app as where a later install's approvals are decided.
- Public docs no longer state a price. The receipt key URL is fixed at https://api.oked.ai and is not taken from the backend address. Local development may use loopback http.

### Claude Code plugin

- The plugin PreToolUse hook no longer approves a tool call and never changes tool input. A denial, a timeout, or too many waiting approvals returns `deny`. An unpaired device returns `ask`. A safe action, a warning, a degraded pass, and an action a person already approved return no permission decision, so Claude Code's normal permission flow applies. The settings hook from `@oked/claude-code` is unchanged and can still return allow.
- The plugin reads the API key only from the plugin API key field (`sensitive: true`). It does not read an API key from the environment or from a file on this machine. If you paired an older plugin version, or you paired with `oked init`, paste that key into `/plugin configure oked@oked`, or run `/oked:pair` again.
- An optional GitHub token field, also sensitive, is used only to read a pull request title from api.github.com. When it is empty, the plugin does not contact GitHub and does not use a saved `gh` login.
- `documentationUrl` and `privacyPolicyUrl` stay in `plugin.json`. The plugins reference lists both as directory listing fields, and the directory review says to keep a listing field such as `privacyPolicyUrl`. `icon` is unchanged.
- The hook file no longer contains a download-and-run command. Detection of a fetch piped into a shell is still in the classifier. The command text is not stored in the plugin file.

### @oked/sdk

- A parenthesis subshell, a brace group, or `do`, `then`, or `if` no longer hides the command at the start of a stage. `(gh pr merge 5)`, `for x in a; do gh pr merge 5; done`, `(kill 123)`, and `(shutdown now)` are classified as the inner command. They are `high_stakes`. They were `safe`.
- Double-quoted text that contains a command substitution is classified by that substitution. `echo "$(rm -rf /data)"` and `git commit -m "$(gh pr merge 5)"` are `high_stakes`. Text with no substitution stays text. A substitution inside single quotes stays text.
- A single-quoted plain `sed` substitution is text. Words such as `npm publish` or `git push --force` inside it do not make the command `high_stakes`. The edit is `warning`. The `e` and `w` flags, double quotes, and a pipe into a shell keep the text.
- `rm -rf node_modules` with a relative path is `warning`, including `backend/node_modules`. The next install makes that folder again, the same as build output. An absolute path, a variable, or `..` stays `high_stakes`.
- `kill` of a PID the same subshell started and saved with `p=$!` is `warning`. A PID from elsewhere stays `high_stakes`.
- `gh repo fork` cards name the source repo and the target org. `gh repo create` cards name the new repo and its visibility (`private`, `public`, or `internal`). A fork with no repo argument still names the folder's repo, because that is the repo it forks.
- The Claude Code plugin bundle (`plugins/claude-code/scripts/oked-hook.mjs`) was rebuilt from this classifier.

### @oked/openclaw

- With no API key, the plugin starts device pairing once per gateway start, the same flow as `oked-openclaw init`. The gateway log prints the pair link (`https://app.oked.ai/pair?code=...`) and the code. The code is reused while it is valid. Sensitive tool calls stay denied. The reason tells the agent that OKed is not set up yet and to open that link or run `npx @oked/openclaw-cli init`. A completed pairing saves the key to `~/.oked/config.json` and to `plugins.entries.oked` in `~/.openclaw/openclaw.json`, and adds `oked` to `plugins.allow`.
- The first gateway start with no API key sends one anonymous install request, `POST /api/v1/install`. The JSON body is only `client_type` (`openclaw`), `plugin_version`, `openclaw_version`, and `install_id`. `install_id` is a random UUID stored in `~/.oked/openclaw-install.json`. It is not derived from the hostname. The request carries no API key. The same install id is sent once, after a successful response. A failure is ignored and retried on a later start. `OKED_TELEMETRY=0` skips the request. The backend for this route is not in this repo.

### @oked/openclaw-cli

- `oked-openclaw` runs when npm or npx starts it through a symlink. `init`, `status`, and `--help` print output again. In 0.6.25 and 0.6.26 the direct-run check compared `import.meta.url` with `process.argv[1]`, the symlink never matched, and every command exited 0 with no output.
- `oked-openclaw init` adds `oked` to `plugins.allow` in `~/.openclaw/openclaw.json` when that list is how OpenClaw allowlists plugins. Existing ids on the list are kept.

## 0.6.26 - 2026-11-02

### Claude Code plugin

- The plugin manifest sets `privacyPolicyUrl` to https://oked.ai/privacy. The plugin README links to the [OKed privacy policy](https://oked.ai/privacy). Deletion requests go to contact@oked.ai. `scripts/check-claude-plugin.mjs` requires that field and the Privacy section.
- The plugin README lists every request the hook makes and every local file it writes. That includes the approval request to api.oked.ai, the receipt public-key fetch, the rules fetch, and the heartbeat, which runs by default when an API key is present and at most once a day. Local files include `~/.oked/receipts.jsonl` and `~/.oked/hook.log`. The API key comes from the plugin API key field, then from `OKED_API_KEY` when that variable is set, then from the key `oked init` saved on this machine.
- The root README, `packages/claude-code/README.md`, and the pair skill say the same key order. A risky action returns `ask` only while the plugin API key field, `OKED_API_KEY`, and the key `oked init` saved in `~/.oked/config.json` are all empty.
- `scripts/check-claude-plugin.mjs` fails when `plugins/claude-code/scripts/oked-hook.mjs` is larger than 240 KiB, so the committed file stays under the directory limit of 256 KiB. The plugin README says that file is built from `src/main.ts` and the open-source packages in this repo by `scripts/build-claude-plugin.mjs`.

### @oked/scan

- New package. `npx @oked/scan` reads Claude Code transcripts (`~/.claude/projects/**/*.jsonl`, Bash tool calls) and Codex CLI sessions (`~/.codex/sessions`, rollout files) on this machine. It reports which commands the default rules would have paused for approval: totals by tier and category, and the top risky commands with secrets-looking tokens redacted.
- It uses `classify()` from `@oked/sdk`, the same function the hooks call. Custom rules are not applied. Claude Code is classified with the Bash sandbox not containing child processes, which is the default, so test runners and scripts count as `review`. Codex is classified the way the Codex hook classifies commands, so those runners stay allowed.
- The command does not use the network and does not send telemetry. A missing transcript directory is skipped. There is no `@oked/cli` package.
- The text report uses plain words. Tiers are "High-stakes (always asks)", "Worth a look (asks)", "Runs, logged", and "Runs", each with one short line. Kinds are "rm -rf / file delete", "force-push", "curl POST/PUT/DELETE", "destructive SQL", "prod deploy", "npm publish", and so on. The same words are in the top risky commands list. Counts are grouped by tier, for example "7 high-stakes: 3 rm -rf / file delete, 2 force-pushes, 2 prod deploys". `--json` keeps the machine names and adds `tierLabel` and `categoryLabel`.
- The closing line leads with how many high-stakes commands would have waited for a yes, and the two or three most common high-stakes kinds in those plain words. It then says how many worth a look would also have waited. Test runners and scripts that Claude Code asks about, because the Bash sandbox is off by default, stay in the totals and on their own line, with how to allow them (`allowUnsandboxedCommands` set to false). They are not part of that closing count. The hook does ask for `npm test` in that default, so the report keeps them in the totals.
- The install command follows sessions that were parsed (`oked init`, and `oked-codex init` when a Codex rollout was parsed), then https://oked.ai. Codex history means at least one `rollout-*.jsonl` file was read. An empty `~/.codex/sessions` directory, or one that only contains other files such as `history.jsonl`, does not count. Claude Code history alone prints `npm install -g @oked/claude-code && oked init`.
- If history exists and nothing would have paused, the report says so and does not invent a count. If no Claude Code transcripts and no Codex rollout sessions are found, it says that no history was found at the paths checked, suggests `--path <dir>`, and does not print a zero table. `--verbose` prints the classification notes. The default text report leaves those notes out. Decisions happen in Telegram or on the web dashboard. The iPhone app is coming soon.
- `@oked/scan` is on npm. It was first published by hand at 0.6.25 and has a Trusted Publisher, so this tag publishes it with the other packages. See [RELEASING.md](./RELEASING.md).

### @oked/sdk

- Production deploy commands are kind `deploy` on the approval card, not `unknown_bash`. The card title names the deploy. The commands are `vercel --prod`, `vercel deploy --prod`, `vercel deploy --target production`, `vercel promote`, `vercel redeploy --prod`, `npx vercel --prod`, `netlify deploy --prod` (also `-p` and `--prodIfUnlocked`), `fly deploy`, `flyctl deploy`, `wrangler deploy`, `wrangler publish`, `firebase deploy`, `serverless deploy`, `cdk deploy`, and a `gcloud` command whose verb is `deploy` (for example `gcloud run deploy`). The tier stays `high_stakes`, so the hook still asks. A preview deploy (`vercel` or `vercel deploy` without `--prod`, `netlify deploy` without `--prod`, `firebase hosting:channel:deploy`) stays `review` and is not labeled as a production deploy. Deletes such as `fly apps destroy` are unchanged. `npx wrangler deploy` stays kind `npx_deploy`. Classifier version is v4. Hooks and `@oked/scan` both use this label.

### @oked/openclaw

- `@oked/openclaw` 0.6.25 is listed on [ClawHub](https://clawhub.ai/plugins/@oked/openclaw). The scan is clean. Public install docs and `oked-openclaw init` use `openclaw plugins install clawhub:@oked/openclaw`. On OpenClaw 2026.10.9 a package name with no source locator is an npm install, and a noninteractive npm install stops with `Install cancelled; rerun with --force`. `openclaw plugins install npm:@oked/openclaw` is still the explicit npm install.
- Bare read-only OpenClaw built-ins are `safe` on an exact, case-insensitive name. From the OpenClaw v2026.10.9 core catalog: `read`, `ls`, `web_search`, `web_fetch`, `x_search`, `memory_search`, `memory_get`, `presence`, `sessions_list`, `sessions_history`, `sessions_search`, `conversations_list`, `agents_list`, `skills_search`, and `skills_read`. `get_goal`, `session_status`, and `github_identity_status` were already safe and stay safe. `write`, `edit`, and `apply_patch` stay `review`. `exec`, `bash`, and `shell` still use the shell classifier. `glob`, `grep`, `find`, and `search` are not core tool ids in that catalog, so they stay `review`.
- ClawHub publish from GitHub Actions uses trusted publishing. The `publish-clawhub` job in `publish.yml` has `id-token: write`. `clawhub@0.24.1` requests a GitHub OIDC token with audience `clawhub` and does not send `CLAWHUB_TOKEN`. ClawHub accepts that token only for `workflow_dispatch`, and only when the workflow file is `publish.yml`. A `v*` tag still publishes npm. After the tag is on `main`, publish this package to ClawHub with `gh workflow run publish.yml --ref main -f tag=vX.Y.Z -f clawhub_only=true`. `clawhub_only` skips npm. An npm version that is already on the registry logs that it is already on npm and skips `npm publish`, so a rerun does not fail the npm jobs. v0.6.25 is already on npm. Its ClawHub publish is that dispatch with `tag=v0.6.25`.
- That trusted publish does not pass `--owner`. ClawHub rejects an owner override with `Trusted publishes must not override the package owner`. The manual first publish still passes `--owner oked`. The workflow sends `--source-commit` from `github.sha` and `--source-ref` from `github.ref`, because a source commit or ref that does not match the OIDC token is also rejected. `clawhub@0.24.1` does not send a package channel.

## 0.6.25 - 2026-10-31

### Claude Code plugin

- The Claude Code plugin icon, the OpenClaw package icon, and `assets/logo.png` are the OKed logo: black "ok" with a green dot on white, 512x512.
- OKed can be installed as a Claude Code plugin. In Claude Code: `/plugin marketplace add oked-ai/oked-sdk`, then `/plugin install oked@oked`. The marketplace name is `oked` and the plugin name is `oked`. No global npm install is required.
- The hook is `plugins/claude-code/scripts/oked-hook.mjs`, a readable bundle of the hook and the SDK, run with `node`. The matcher is `Bash|PowerShell|Write|Edit|Agent|Task|mcp__.*` and the timeout is 690 seconds. `PowerShell` covers Windows when Git Bash is absent. `Task` is the older name of the subagent tool. `node scripts/build-claude-plugin.mjs` rebuilds it. CI fails if the committed file is stale or larger than 256 KiB. `npm run bump` sets the plugin version to the same number as the packages and rebuilds the bundle.
- Pair with `/oked:pair`. The plugin API key is sensitive. The hook reads the plugin API key field (`CLAUDE_PLUGIN_OPTION_APIKEY`), then `OKED_API_KEY` when that variable is set, then the key `oked init` saved in `~/.oked/config.json`. While all three are empty, a risky action returns `ask`.
- If the plugin is enabled and `oked init` has also installed `oked-hook`, only the plugin calls OKed. The settings hook returns allow. `oked init` does not add a settings hook while the plugin is enabled. `oked uninstall` removes the project entry. If you disable the plugin, that entry gates again.

### @oked/openclaw

- Requires OpenClaw 2026.5.4 or newer. Hosts before that ignored a denial and ran the tool. The floor is `>=2026.5.4` on `peerDependencies.openclaw`, `engines.openclaw`, `openclaw.compat.pluginApi`, and `openclaw.install.minHostVersion`. `openclaw.compat.minGatewayVersion` and `openclaw.build.openclawVersion` are `2026.5.4`.
- A shell command that runs a local Python, Node, Ruby, Perl, Deno, or Bun script can include the first 4,096 bytes of that file on the approval request, so you can see what will run. Assignments named like a key, token, secret, or password, AWS access key ids, bearer tokens, and PEM private keys are replaced with `[REDACTED]` first. Set `sendScriptContent` to `false`, or `OKED_SEND_SCRIPT_CONTENT=0`, to omit the excerpt. The default is still to send it. `OKED_STRICT_FAIL_CLOSED=1` is the recommended setting so sensitive actions stay blocked when OKed cannot be reached.
- The npm description and the plugin manifest description now say what pauses, where you approve, and that everything else runs.
- `openclaw plugins install clawhub:@oked/openclaw` installs from [ClawHub](https://clawhub.ai/plugins/@oked/openclaw). `openclaw plugins install npm:@oked/openclaw` installs straight from npm. Pairing still uses `@oked/openclaw-cli` (`npm install -g @oked/openclaw-cli`, then `oked-openclaw init`).
- A `v*` tag publishes this package to ClawHub when the `CLAWHUB_TOKEN` secret is set. If the secret is missing, that step logs a skip line and the npm publish still succeeds. The one-time setup (`clawhub login`, the `oked` publisher handle, the first manual publish, the trusted publisher, and `CLAWHUB_TOKEN`) is in [RELEASING.md](./RELEASING.md).
- The catalog category is `security`. The package ships `assets/icon.png` for the ClawHub listing.

### @oked/openclaw-cli

- `oked-openclaw init` tries `openclaw plugins install clawhub:@oked/openclaw` when no local copy of the plugin is present. If the ClawHub install fails, init retries `openclaw plugins install npm:@oked/openclaw`. The failure hint prints that npm command.

### @oked/claude-code and @oked/sdk

- Windows recursive deletes now wait for a person. That is PowerShell `Remove-Item -Recurse` (including `-Force`), the aliases `ri`, `del`, `rmdir`, and `rd` with `-r`, and `rmdir /s`, `rd /s`, and `del /s`. `Format-Volume` and `format X:` wait too. A target that is a drive root (`C:\`, `D:\`), `/`, `~`, `$HOME`, `$home`, `$env:USERPROFILE`, or `%USERPROFILE%` waits even when the rest of the path looks narrow. An 8.3 profile path (`C:\Users\ALICE~1`) waits with them.
- A broken `\"` on one of those deletes waits, including when the text names `node_modules`, a build directory, or a temp folder. That is the quoting shape from [openai/codex#57530](https://github.com/openai/codex/issues/57530) (`cmd /d /s /c "rmdir /s /q \"E:\...\node_modules\""`) and from Cursor reports where `Remove-Item -Recurse -Force` collapsed toward `C:\`. Antigravity's `rmdir /s /q d:\` is the same class of wipe.
- `bash -c`, `sh -c`, `powershell -Command`, `pwsh -c`, and `cmd /c` are classified by the command inside, so a wipe wrapped in another shell still waits. `bash -c` and `sh -c` already did. The PowerShell and `cmd /c` forms did not.
- `git clean` with a force flag (`-fdx`, `-xfd`, `--force`) waits, except a dry run (`-n`, `--dry-run`) and except when every path is a temp directory or a build output directory (`build`, `dist`, `.next`). `find -delete` follows the same temp and build exception. `find . -delete` still waits. `git push --force` still waits, including as the retry after `git push --force-with-lease` fails ([anthropics/claude-code#70378](https://github.com/anthropics/claude-code/issues/70378)).
- A `curl` POST whose body is a GraphQL `volumeDelete` (the PocketOS call to Railway's `backboard.railway.app/graphql` API) is `high_stakes`. Other curl POSTs stay `review`.
- Temp-directory cleanup and build-output cleanup stay `warning`. `rmdir` of an empty folder stays `warning`. `Format-Volume -WhatIf` and `git clean -n` stay `safe`.
- Claude Code's `PowerShell` tool is on the hook matcher. On Windows without Git Bash, Claude Code does not register `Bash`, and a matcher that only lists `Bash` never runs. `oked init` adds `PowerShell` next to an existing `Bash` matcher, and `Task` next to `Agent`.

### What the hook can see

- Claude Code runs `PreToolUse` hooks from settings inside a subagent. The payload includes `agent_id` and `agent_type`. Current Claude Code names the subagent tool `Agent`. Older sessions and Cursor send `Task`. Starting the subagent stays `safe`, because each Bash, PowerShell, Write, and Edit call it makes is classified on its own. Subagent transcripts do not record hook results, which has been mistaken for the hook not running ([anthropics/claude-code#69260](https://github.com/anthropics/claude-code/issues/69260)).
- OKed does not see a command that never arrives as a tool call. In [anthropics/claude-code#105342](https://github.com/anthropics/claude-code/issues/105342) a subagent's `cargo test` ran `rm -rf ~` inside the test process. The hook saw `cargo test`, not the `rm`. When the Bash sandbox is not containing child processes, that runner asks (`review`). When the sandbox is on, the runner stays `safe`, and the inner `rm` is still invisible. A script file (`powershell -File wipe.ps1`, `./wipe.ps1`, `cmd /c wipe.bat`) is the same: the file body is not read. An inline `-Command` or `-c` body is part of the tool call, so it is read.

### Sandbox and opaque runners

- Opaque code runners now ask for approval on Claude Code when the Bash sandbox is not containing child processes. The hook only sees the runner command. A test or script can run `rm` (or anything else) without a second tool call. That is what happened in [anthropics/claude-code#105342](https://github.com/anthropics/claude-code/issues/105342): `cargo test` ran `rm -rf ~` and the hook never saw the `rm`. The tier for these runners is `review`.
- The runners are `cargo test`, `npm test` / `npm run <script>` (and `pnpm` / `yarn` / `bun` equivalents, including `yarn <script>` and `pnpm <script>`), `pytest` and `python -m pytest`, `go test`, `make` and `make <target>`, `./script.sh`, `bash script.sh` / `sh script.sh`, `node <script>` (for example `node scripts/x.mjs`), and `npx <tool>` (also `bunx`, `npm exec`, `pnpm dlx`). Env prefixes (`FOO=bar npm test`), `env`, and compound commands (`cd pkg && cargo test`) count. A higher tier still wins: `cargo test && rm -rf ~` stays `high_stakes`.
- They stay `safe` when Claude Code's sandbox is on and `allowUnsandboxedCommands` is `false`. The hook reads `.claude/settings.local.json`, `.claude/settings.json`, and `~/.claude/settings.json` (`CLAUDE_CONFIG_DIR` moves the user file). A user `false` holds against a project `true`, matching Claude Code. `sandbox.filesystem.disabled: true` in user settings is not containment. A command listed in `sandbox.excludedCommands` is not contained when the pattern covers every part of the command.
- To skip the prompts, put this in `~/.claude/settings.json` or `.claude/settings.local.json`:

  ```json
  { "sandbox": { "enabled": true, "allowUnsandboxedCommands": false } }
  ```

- `oked init` prints that hint when the sandbox is not already enforcing it. The approval card footnote says the same.
- Reads, ordinary commands, `npm install`, and local git stay as they were. Inline `node -e` / `python -c` stay `safe` (the body is in the command string). Other hosts do not read Claude Code sandbox settings, so these runners stay `safe` there unless the caller passes `classify(..., { sandboxEnforced: false })`.

### Docs

- The Python `oked` README no longer says version `0.6.21` is the same number as the `@oked/*` packages. The version is set in `pyproject.toml` and later publishes use a separate `py-v*` tag.

### Python (`oked` and `oked-langgraph`)

- New Python packages, not on PyPI yet. The first publish of each is by hand (see RELEASING.md). `pip install oked` is the Python client (`OkedClient.approve()`). `pip install oked-langgraph` is the Python LangGraph and LangChain integration (`with_oked_approvals`). These are not the Node.js `@oked/sdk` and `@oked/langgraph` packages. A denial or a timeout does not run the tool. Later publishes use a `py-v*` tag.

## 0.6.22

Decisions are made in Telegram and on the [web dashboard](https://oked.ai/dashboard). The iPhone app is coming soon.

- New since v0.6.21: `@oked/langgraph`, `@oked/ai-sdk`, and `@oked/openai-agents`. Each was first published by hand at 0.6.21. This tag publishes 0.6.22 with the other packages. Confirm the Trusted Publisher on each before tagging (see [RELEASING.md](./RELEASING.md)).
- New `@oked/hook-core` shared gate, on npm. Codex, Cursor, and GitHub Copilot hooks call it. `@oked/claude-code` now calls it too. Claude's stdin and stdout, the unpaired `ask`, and `oked init` are unchanged.
- README fixes. The Claude Code README no longer uses `?ref=` tracking links. Public docs no longer document a backend URL override. OKed is hosted only at `api.oked.ai`. Code behavior is unchanged.

### @oked/ai-sdk

- `okedToolApproval()` is the AI SDK 7 `toolApproval` callback for `generateText`, `streamText`, and `ToolLoopAgent`. A denial or a timeout comes back as `{ type: "denied", reason }`, and the tool does not run. `withOked()` wraps one tool's `execute`. `okedTools()` wraps a tools object. Those wrappers also cover AI SDK 5 and 6. Install with `npm install @oked/ai-sdk`.

### @oked/openai-agents

- `okedTool()` wraps one function tool. `withOkedTools()` wraps a tool list. Local shell, apply_patch, and hosted MCP use the Agents SDK approval callback. A denial, a timeout, or an error is returned to the model and the tool does not run. Install with `npm install @oked/openai-agents`.

### @oked/hook-core

- `decide()` classifies a tool call, waits for a person, checks the signed receipt, and fails closed. `HOOK_TIMEOUT_SECONDS` is 690, which is 60 seconds above the SDK wait of 630. There is no init command. Install with `npm install @oked/hook-core`.

### @oked/codex

- `oked-codex init` writes a `PreToolUse` hook to `.codex/hooks.json` with timeout 690 and matcher `*`. Install with `npm install -g @oked/codex`, then `oked-codex init`.
- An allow prints nothing, because Codex treats an explicit allow as unsupported. An unpaired device is denied with `Pair first: run oked-codex init`. A hook timeout or a crash still fails open inside Codex. Trust the hook with `/hooks`.

### @oked/cursor

- `oked-cursor init` writes `.cursor/hooks.json` with `timeout` 690 and `failClosed: true`. Install with `npm install -g @oked/cursor`, then `oked-cursor init`. Cursor does not document the timeout maximum.
- If Claude settings already contain `oked-hook`, init does not add a second hook. `--native` installs anyway.
- Unpaired devices are denied. `ask` is not used, because Cursor does not enforce it on `preToolUse`.

### @oked/copilot

- `oked-copilot init` writes `.github/hooks/oked.json` with `timeoutSec` 690 for the CLI, VS Code, and the cloud agent. Install with `npm install -g @oked/copilot`, then `oked-copilot init`.
- Timeouts fail open. Crashes and non-zero exits deny. VS Code hooks are Preview. A cloud job needs `api.oked.ai` allowlisted, and the wait counts against the job timeout.
- A project Claude Code `oked-hook` makes init skip the native file. `--native` installs anyway. `~/.claude/settings.json` is not read by Copilot.

### @oked/claude-code

- Built on `@oked/hook-core`. The README links to `https://oked.ai/dashboard` and `https://oked.ai/docs#verify`.

### @oked/langgraph

- `withOkedApproval` and `withOkedApprovals` wrap LangChain tools so a risky call waits on `approve()` before it runs. Pass the wrapped tools to `ToolNode` or `createReactAgent`. A denial, a timeout, a bad receipt, or an unexpected error returns an error tool result and does not run the tool. Install with `npm install @oked/langgraph`. The gate does not use LangGraph `interrupt()`.
- On Node 18, LangGraph 1.5 expects a global `crypto`. Set `globalThis.crypto = require("node:crypto").webcrypto` before you build a `ToolNode`, or use the ESM equivalent: `import { webcrypto } from "node:crypto"` and then `globalThis.crypto = webcrypto`. Node 20 or newer already has that global.

## 0.6.21

- `@oked/hook-core`, `@oked/codex`, `@oked/cursor`, and `@oked/copilot` are on npm at 0.6.21. Each has a Trusted Publisher (`oked-ai` / `oked-sdk` / `publish.yml`). Codex: `npm install -g @oked/codex`, then `oked-codex init`. Cursor: `npm install -g @oked/cursor`, then `oked-cursor init`. Copilot: `npm install -g @oked/copilot`, then `oked-copilot init`. `@oked/hook-core` is `npm install @oked/hook-core` and has no init command.
- Tagged release of the packages that were already on npm. See the git history for the classifier and receipt fixes in that tag.
