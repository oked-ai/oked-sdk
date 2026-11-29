import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { classify, describeFields } from "@oked/sdk";
import {
  SHELL_TOOL_NAMES,
  argvToShell,
  classifyCommand,
  collectCommands,
  displayCommand,
  formatReport,
  nextStep,
  redactSecrets,
  scan,
  ScanUsageError,
  type CommandRow,
  type ScanReport,
} from "../src/index.js";

const require = createRequire(import.meta.url);
const fixtureHome = fileURLToPath(new URL("./fixtures/home", import.meta.url));
const pkgRoot = fileURLToPath(new URL("..", import.meta.url));
const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const NOW = new Date("2026-10-31T00:00:00.000Z");

const SECRET = "sk-abcdefghijklmnopqrstuvwxyz123456";

function sorted(commands: string[]): string[] {
  return [...commands].sort();
}

describe("redaction", () => {
  it("redacts token shapes and keeps the rest of the command", () => {
    const command = [
      `curl -X POST https://example.com/hook -H "Authorization: Bearer ${SECRET}" -d hi`,
      "ghp_abcdefghijklmnopqrstuvwxyz0123456789",
      "github_pat_11AAAAAAA0123456789abcdef",
      "AKIAIOSFODNN7EXAMPLE",
      "https://user:p@ssw0rd@example.com/x",
      "API_KEY=supersecret",
      "--token s3cr3t",
    ].join(" ");
    const redacted = redactSecrets(command);
    assert.equal(redacted.includes(SECRET), false);
    assert.equal(redacted.includes("ghp_abcdefghijklmnopqrstuvwxyz0123456789"), false);
    assert.equal(redacted.includes("github_pat_11AAAAAAA0123456789abcdef"), false);
    assert.equal(redacted.includes("AKIAIOSFODNN7EXAMPLE"), false);
    assert.equal(redacted.includes("p@ssw0rd"), false);
    assert.equal(redacted.includes("supersecret"), false);
    assert.equal(redacted.includes("s3cr3t"), false);
    assert.match(redacted, /Bearer \[redacted\]/);
    assert.match(redacted, /https:\/\/example\.com\/hook/);
    assert.match(redacted, /https:\/\/\[redacted\]@example\.com\/x/);
    assert.equal(redacted.includes("@ssw0rd"), false);
    assert.match(redacted, /API_KEY=\[redacted\]/);
  });

  it("does not redact a git object id", () => {
    const sha = "0123456789abcdef0123456789abcdef01234567";
    assert.equal(redactSecrets(`git checkout ${sha}`), `git checkout ${sha}`);
  });

  it("replaces the home directory and truncates after redaction", () => {
    const home = "/Users/ada";
    const shown = displayCommand(`rm -rf ${home}/secrets && echo ${"x".repeat(200)}`, home);
    assert.equal(shown.startsWith("rm -rf ~/secrets"), true);
    assert.equal(shown.includes("/Users/ada"), false);
    assert.equal(shown.endsWith("..."), true);
    assert.equal(shown.length, 120);
  });

  it("joins Codex argv so a bash -lc script stays one command", () => {
    assert.equal(
      argvToShell(["bash", "-lc", "curl -X POST https://example.com/hook -d hi"]),
      "bash -lc 'curl -X POST https://example.com/hook -d hi'",
    );
    assert.equal(argvToShell(["rm", "-rf", "/var/data"]), "rm -rf /var/data");
  });
});

describe("classifyCommand uses the hook classifier", () => {
  const samples = ["ls", "npm test", "rm -rf /var/data", "git push --force origin main", "vercel --prod", "git commit -m wip"];

  for (const host of ["claude-code", "codex"] as const) {
    for (const command of samples) {
      it(`${host} ${command}`, () => {
        const options = host === "claude-code" ? { sandboxEnforced: false as const } : undefined;
        const got = classifyCommand(host, command);
        assert.equal(got.tier, classify("Bash", { command }, options));
        assert.equal(got.category, describeFields("Bash", { command }, options ?? {})?.Kind);
      });
    }
  }

  it("pauses npm test on Claude Code and not on Codex", () => {
    assert.equal(classifyCommand("claude-code", "npm test").tier, "review");
    assert.equal(classifyCommand("claude-code", "npm test").routine, true);
    assert.equal(classifyCommand("codex", "npm test").tier, "safe");
    assert.equal(classifyCommand("codex", "npm test").routine, false);
  });

  it("labels a production deploy and does not treat rm as routine", () => {
    assert.equal(classifyCommand("claude-code", "vercel --prod").category, "deploy");
    assert.equal(classifyCommand("claude-code", "vercel --prod").tier, "high_stakes");
    assert.equal(classifyCommand("claude-code", "vercel --prod").routine, false);
    assert.equal(classifyCommand("codex", "fly deploy").category, "deploy");
    assert.equal(classifyCommand("codex", "netlify deploy --prod").category, "deploy");
    assert.equal(classifyCommand("claude-code", "rm -rf /var/data").routine, false);
  });
});

describe("fixture transcripts", () => {
  it("reads Bash calls and Codex shell calls, and skips everything else", async () => {
    const collected = await collectCommands({
      root: fixtureHome,
      explicitRoot: true,
      sinceMs: null,
      nowMs: NOW.getTime(),
    });
    const claude = sorted(collected.commands.filter((command) => command.host === "claude-code").map((command) => command.command));
    const codex = sorted(collected.commands.filter((command) => command.host === "codex").map((command) => command.command));
    assert.deepEqual(claude, sorted([
      "ls",
      "rm -rf /var/data",
      "git push --force origin main",
      `curl -X POST https://example.com/hook -H "Authorization: Bearer ${SECRET}" -d hi`,
      'git commit -m "wip"',
      "npm test",
      "rm -rf /etc/old",
      "vercel --prod",
      "git push --force origin other",
    ]));
    assert.deepEqual(codex, sorted([
      "git status",
      "git status",
      "rm -rf /var/data",
      "bash -lc 'curl -X POST https://example.com/hook -d hi'",
      "npm test",
      "vercel --prod",
      "git commit -m wip",
    ]));
    assert.equal(collected.commands.some((command) => command.command === "rm -rf /"), false);
    assert.equal(collected.hosts["claude-code"].files, 2);
    assert.equal(collected.hosts.codex.files, 2);
    assert.equal(collected.badLines, 1);
  });

  it("drops commands older than --since and keeps undated ones", async () => {
    const report = await scan({
      root: fixtureHome,
      explicitRoot: true,
      home: fixtureHome,
      sinceDays: 7,
      now: NOW,
    });
    assert.equal(report.commands.some((command) => command.command.includes("/etc/old")), false);
    assert.equal(report.commands.some((command) => command.command === "vercel --prod" && command.host === "claude-code"), true);
    assert.equal(report.sinceDays, 7);
  });

  it("matches classify() for every fixture command and redacts secrets in the report", async () => {
    const report = await scan({
      root: fixtureHome,
      explicitRoot: true,
      home: fixtureHome,
      now: NOW,
    });
    const collected = await collectCommands({
      root: fixtureHome,
      explicitRoot: true,
      sinceMs: null,
      nowMs: NOW.getTime(),
    });
    assert.equal(report.commands.length, collected.commands.length);
    assert.equal(report.localOnly, true);
    assert.equal(report.network, false);
    assert.equal(report.telemetry, false);
    for (const raw of collected.commands) {
      const classified = classifyCommand(raw.host, raw.command);
      const row = report.commands.find(
        (command) => command.host === raw.host && command.command === displayCommand(raw.command, fixtureHome) && command.tier === classified.tier,
      );
      assert.ok(row, raw.command);
      assert.equal(row.category, classified.category);
      assert.equal(row.paused, classified.tier === "review" || classified.tier === "high_stakes");
    }
    const blob = JSON.stringify(report);
    assert.equal(blob.includes(SECRET), false);
    assert.equal(blob.includes("\u2014"), false);
    assert.equal(blob.includes("backendUrl"), false);
    assert.equal(blob.includes("OKED_BACKEND_URL"), false);
    const claudeTest = report.commands.find((command) => command.host === "claude-code" && command.command === "npm test");
    const codexTest = report.commands.find((command) => command.host === "codex" && command.command === "npm test");
    assert.equal(claudeTest?.paused, true);
    assert.equal(codexTest?.paused, false);
    assert.equal(report.totals.paused, report.totals.byTier.review + report.totals.byTier.high_stakes);
    assert.equal(report.next, nextStep({ claude: true, codex: true }));

    const text = formatReport(report);
    assert.match(text, /Local only\. This scan does not use the network and does not send telemetry\./);
    assert.match(text, /Would have paused/);
    assert.match(text, /High-stakes \(always asks\)/);
    assert.match(text, /Worth a look \(asks\)/);
    assert.match(text, /Runs, logged/);
    assert.match(text, /7 high-stakes: 3 rm -rf \/ file delete, 2 force-pushes, 2 prod deploys/);
    assert.match(text, /3 worth a look: 2 curl POST\/PUT\/DELETE, 1 test runner/);
    assert.match(text, /7 high-stakes commands would have waited for your yes, including 3 rm -rf \/ file delete, 2 force-pushes and 2 prod deploys\. 2 worth a look would also have waited\./);
    assert.match(text, /1 routine command \(test runners, scripts\) would also ask under Claude Code's default sandbox setting\./);
    assert.match(text, /allowUnsandboxedCommands to false/);
    assert.match(text, /Get a yes\/no in Telegram before your agent runs them:\n {2}npm install -g @oked\/claude-code @oked\/codex && oked init && oked-codex init\nhttps:\/\/oked\.ai\n/);
    assert.equal(text.includes("Next:"), false);
    assert.equal(text.includes(SECRET), false);
    assert.equal(text.includes("\u2014"), false);
    assert.equal(text.includes("oked.ai?"), false);
    assert.equal(text.includes("utm_"), false);
    assert.equal(text.includes("high_stakes"), false);
    assert.equal(text.includes("file_delete"), false);
    assert.equal(text.includes("unknown_bash"), false);
    assert.equal(text.includes("OKed iPhone app (https://apps.apple.com/app/oked/id6824192679)"), true);
    assert.match(text, /https:\/\/oked\.ai\/dashboard/);
    assert.equal(text.includes("Tiers come from"), false);
    assert.equal(text.includes("not containing child processes"), false);
    assert.equal(text.includes("Codex hook"), false);
    assert.equal(report.notes.some((note) => note.startsWith("Tiers come from")), true);
    assert.equal(report.notes.some((note) => note.includes("Bash sandbox")), true);
    assert.equal(report.notes.some((note) => note.includes("Codex hook")), true);
    assert.equal(report.notes.at(-1)?.includes("OKed iPhone app (https://apps.apple.com/app/oked/id6824192679)"), true);
    const vercel = report.commands.find((command) => command.host === "claude-code" && command.command === "vercel --prod");
    assert.equal(vercel?.category, "deploy");
    assert.equal(vercel?.tier, "high_stakes");
    assert.equal(vercel?.tierLabel, "High-stakes (always asks)");
    assert.equal(vercel?.categoryLabel, "prod deploy");
    assert.equal(vercel?.routine, false);
    assert.equal(claudeTest?.category, "npm_test");
    assert.equal(claudeTest?.routine, true);

    const verbose = formatReport(report, { verbose: true });
    assert.match(verbose, /Tiers come from @oked\/sdk classify\(\), the same function the hooks call\. Custom rules are not applied\./);
    assert.match(verbose, /A command would have paused when the tier is review or high_stakes\. warning and safe would have run\./);
    assert.match(verbose, /Claude Code is classified with the Bash sandbox not containing child processes/);
    assert.match(verbose, /Codex is classified the way the Codex hook classifies commands/);
    assert.match(verbose, /7 high-stakes commands would have waited for your yes, including 3 rm -rf \/ file delete, 2 force-pushes and 2 prod deploys\. 2 worth a look would also have waited\./);
    assert.equal(verbose.split("OKed iPhone app (https://apps.apple.com/app/oked/id6824192679)").length - 1, 1);
    assert.equal(verbose.split("Tiers come from").length - 1, 1);
  });

  it("accepts a projects directory or a sessions directory as --path", async () => {
    const projects = join(fixtureHome, ".claude", "projects");
    const sessions = join(fixtureHome, ".codex", "sessions");
    const claudeOnly = await scan({ root: projects, explicitRoot: true, home: fixtureHome, now: NOW });
    assert.equal(claudeOnly.hosts["claude-code"].commands, 9);
    assert.equal(claudeOnly.hosts.codex.present, false);
    assert.equal(claudeOnly.next, "npm install -g @oked/claude-code && oked init");
    assert.match(formatReport(claudeOnly), / {2}npm install -g @oked\/claude-code && oked init\nhttps:\/\/oked\.ai\n/);
    assert.equal(formatReport(claudeOnly).includes("@oked/codex"), false);
    const codexOnly = await scan({ root: sessions, explicitRoot: true, home: fixtureHome, now: NOW });
    assert.equal(codexOnly.hosts.codex.commands, 7);
    assert.equal(codexOnly.hosts["claude-code"].present, false);
    assert.equal(codexOnly.next, "npm install -g @oked/codex && oked-codex init");
    assert.match(formatReport(codexOnly), / {2}npm install -g @oked\/codex && oked-codex init\nhttps:\/\/oked\.ai\n/);
    assert.equal(formatReport(codexOnly).includes("@oked/claude-code"), false);
  });

  it("matches the sample printed in the README", async () => {
    const readme = readFileSync(join(pkgRoot, "README.md"), "utf8");
    const marker = readme.indexOf("<!-- fixture-report -->");
    assert.ok(marker > 0);
    const open = readme.indexOf("```\n", marker);
    const close = readme.indexOf("\n```", open + 4);
    const sample = readme.slice(open + 4, close + 1);
    const report = await scan({ root: fixtureHome, explicitRoot: true, home: fixtureHome, now: NOW });
    assert.equal(sample, formatReport(report));
  });

  it("matches the empty sample printed in the README", async () => {
    const readme = readFileSync(join(pkgRoot, "README.md"), "utf8");
    const marker = readme.indexOf("<!-- empty-report -->");
    assert.ok(marker > 0);
    const open = readme.indexOf("```\n", marker);
    const close = readme.indexOf("\n```", open + 4);
    const sample = readme.slice(open + 4, close + 1);
    const root = mkdtempSync(join(tmpdir(), "oked-scan-empty-readme-"));
    const report = await scan({ root, explicitRoot: false, home: root, now: NOW });
    assert.equal(sample, formatReport(report));
  });
});

describe("install command follows parsed Codex sessions", () => {
  const claudeInstall = "npm install -g @oked/claude-code && oked init";
  const claudeLine = `${JSON.stringify({
    type: "assistant",
    timestamp: "2026-10-30T12:00:00.000Z",
    message: {
      role: "assistant",
      content: [{ type: "tool_use", id: "toolu_ls", name: "Bash", input: { command: "ls" } }],
    },
  })}\n`;

  function withClaude(root: string): void {
    const dir = join(root, ".claude", "projects", "-tmp-demo");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "11111111-1111-1111-1111-111111111111.jsonl"), claudeLine);
  }

  function scanned(root: string) {
    return scan({ root, explicitRoot: false, home: root, now: NOW });
  }

  it("uses the Claude Code install when the Codex sessions directory is missing", async () => {
    const root = mkdtempSync(join(tmpdir(), "oked-scan-no-codex-"));
    withClaude(root);
    const report = await scanned(root);
    assert.equal(report.hosts["claude-code"].commands, 1);
    assert.equal(report.hosts.codex.present, false);
    assert.equal(report.hosts.codex.files, 0);
    assert.equal(report.hosts.codex.commands, 0);
    assert.equal(report.next, claudeInstall);
    const text = formatReport(report);
    assert.match(text, /no sessions at ~\/\.codex\/sessions/);
    assert.match(text, / {2}npm install -g @oked\/claude-code && oked init\n/);
    assert.equal(text.includes("@oked/codex"), false);
    assert.equal(text.includes("oked-codex init"), false);
  });

  it("uses the Claude Code install when the Codex sessions directory is empty", async () => {
    const root = mkdtempSync(join(tmpdir(), "oked-scan-empty-codex-"));
    withClaude(root);
    mkdirSync(join(root, ".codex", "sessions"), { recursive: true });
    const report = await scanned(root);
    assert.equal(report.hosts.codex.present, true);
    assert.equal(report.hosts.codex.files, 0);
    assert.equal(report.hosts.codex.commands, 0);
    assert.equal(report.next, claudeInstall);
    const text = formatReport(report);
    assert.match(text, /no session files in ~\/\.codex\/sessions/);
    assert.match(text, / {2}npm install -g @oked\/claude-code && oked init\n/);
    assert.equal(text.includes("@oked/codex"), false);
    assert.equal(text.includes("oked-codex init"), false);
  });

  it("uses the Claude Code install when the Codex sessions directory has only non-rollout files", async () => {
    const root = mkdtempSync(join(tmpdir(), "oked-scan-history-codex-"));
    withClaude(root);
    const dir = join(root, ".codex", "sessions", "2026", "10", "30");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "history.jsonl"),
      `${JSON.stringify({
        timestamp: "2026-10-30T12:00:00.000Z",
        type: "response_item",
        payload: {
          type: "function_call",
          name: "shell_command",
          arguments: JSON.stringify({ command: "rm -rf /" }),
          call_id: "call_should_ignore",
        },
      })}\n`,
    );
    writeFileSync(join(dir, "notes.txt"), "not a session\n");
    const report = await scanned(root);
    assert.equal(report.hosts.codex.present, true);
    assert.equal(report.hosts.codex.files, 0);
    assert.equal(report.hosts.codex.commands, 0);
    assert.equal(report.commands.some((command) => command.command.includes("rm -rf")), false);
    assert.equal(report.next, claudeInstall);
    const text = formatReport(report);
    assert.match(text, /no session files in ~\/\.codex\/sessions/);
    assert.equal(text.includes("oked-codex init"), false);
    assert.equal(text.includes("@oked/codex"), false);
  });
});

describe("missing directories", () => {
  it("reports an empty home without throwing", async () => {
    const root = mkdtempSync(join(tmpdir(), "oked-scan-empty-"));
    const report = await scan({ root, explicitRoot: false, home: root, now: NOW });
    assert.equal(report.hosts["claude-code"].present, false);
    assert.equal(report.hosts.codex.present, false);
    assert.equal(report.totals.commands, 0);
    assert.equal(report.next, "npm install -g @oked/claude-code && oked init");
    const text = formatReport(report);
    assert.match(text, /no transcripts at ~\/\.claude\/projects/);
    assert.match(text, /no sessions at ~\/\.codex\/sessions/);
    assert.match(text, /No Claude Code or Codex history was found at the paths checked\./);
    assert.match(text, /Pass --path <dir> to read a different directory\./);
    assert.match(text, /Get a yes\/no in Telegram before your agent runs a risky command:\n {2}npm install -g @oked\/claude-code && oked init\nhttps:\/\/oked\.ai\n/);
    assert.equal(text.includes("No risky commands found"), false);
    assert.equal(text.includes("Would have paused"), false);
    assert.equal(text.includes("Top risky commands"), false);
    assert.equal(text.includes("OKed would have paused"), false);
    assert.equal(text.includes("including"), false);
    assert.equal(text.includes("Tiers come from"), false);
    assert.equal(text.includes("OKed iPhone app (https://apps.apple.com/app/oked/id6824192679)"), true);
    const verbose = formatReport(report, { verbose: true });
    assert.match(verbose, /Tiers come from @oked\/sdk classify\(\)/);
    assert.equal(verbose.includes("No risky commands found"), false);
    assert.match(verbose, /No Claude Code or Codex history was found/);
  });

  it("rejects a --path that does not exist", async () => {
    await assert.rejects(
      () => scan({ root: join(tmpdir(), "oked-scan-missing", "nope"), explicitRoot: true }),
      ScanUsageError,
    );
  });
});

describe("shell tool names stay aligned with the Codex hook", () => {
  it("includes every name in packages/codex/src/map.ts", () => {
    const mapSrc = readFileSync(fileURLToPath(new URL("../../codex/src/map.ts", import.meta.url)), "utf8");
    const start = mapSrc.indexOf("const SHELL_NAMES");
    const end = mapSrc.indexOf("]);", start);
    const names = [...mapSrc.slice(start, end).matchAll(/"([^"]+)"/g)].map((match) => match[1]);
    assert.ok(names.length >= 5);
    for (const name of names) assert.equal(SHELL_TOOL_NAMES.has(name), true, name);
    assert.equal(SHELL_TOOL_NAMES.has("Bash"), true);
  });
});

describe("package wiring", () => {
  it("is lockstep with @oked/sdk and listed for publish", () => {
    const scanPkg = JSON.parse(readFileSync(join(pkgRoot, "package.json"), "utf8")) as {
      version: string;
      dependencies: Record<string, string>;
    };
    const sdkPkg = JSON.parse(readFileSync(join(repoRoot, "packages/sdk/package.json"), "utf8")) as { version: string };
    assert.equal(scanPkg.version, sdkPkg.version);
    assert.equal(scanPkg.dependencies["@oked/sdk"], sdkPkg.version);
    const publish = readFileSync(join(repoRoot, ".github/workflows/publish.yml"), "utf8");
    assert.match(publish, /\n\s+- scan\n/);
    const releasing = readFileSync(join(repoRoot, "RELEASING.md"), "utf8");
    assert.match(releasing, /`scan`/);
    const hosts = readFileSync(join(repoRoot, "docs/hosts.md"), "utf8");
    assert.match(hosts, /@oked\/scan/);
    const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
    assert.match(readme, /@oked\/scan/);
    const changelog = readFileSync(join(repoRoot, "CHANGELOG.md"), "utf8");
    assert.match(changelog, /@oked\/scan/);
  });
});

describe("source does not use a network module", () => {
  it("has no network import, no fetch call, no backend URL, and no em dash", () => {
    const files = walk(join(pkgRoot, "src")).concat(join(pkgRoot, "README.md"));
    const network = /(?:import|from|require\()\s*["'](?:node:)?(?:http|https|net|dns|tls|dgram)["']|from\s+["']undici["']|\bfetch\s*\(/;
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      assert.equal(network.test(text), false, file);
      assert.equal(text.includes("\u2014"), false, file);
      assert.equal(text.includes("backendUrl"), false, file);
      assert.equal(text.includes("OKED_BACKEND_URL"), false, file);
      const emails = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
      for (const email of emails) assert.equal(email, "contact@oked.ai", file);
      if (text.includes("iPhone")) {
        assert.equal(text.includes("https://apps.apple.com/app/oked/id6824192679"), true, file);
        assert.equal(text.includes("coming soon"), false, file);
      }
    }
  });
});

describe("cli", () => {
  const tsx = require.resolve("tsx/cli");
  const cli = join(pkgRoot, "src/cli.ts");

  function run(args: string[], env: NodeJS.ProcessEnv = {}): { status: number | null; stdout: string; stderr: string } {
    const result = spawnSync(process.execPath, [tsx, cli, ...args], {
      cwd: pkgRoot,
      encoding: "utf8",
      env: { ...process.env, ...env },
    });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  it("prints help", () => {
    const result = run(["--help"]);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /--since/);
    assert.match(result.stdout, /--path/);
    assert.match(result.stdout, /--json/);
    assert.match(result.stdout, /--verbose/);
    assert.match(result.stdout, /does not use the network/);
    assert.match(result.stdout, /https:\/\/oked\.ai/);
  });

  it("rejects a bad --since and a missing --path", () => {
    assert.equal(run(["--since", "nope"]).status, 1);
    assert.equal(run(["--path", join(tmpdir(), "oked-scan-cli-missing")]).status, 1);
  });

  it("prints JSON for the fixtures and stays quiet when the home has no transcripts", () => {
    const scanned = run(["--path", fixtureHome, "--json", "--since", "7"]);
    assert.equal(scanned.status, 0, scanned.stderr);
    const report = JSON.parse(scanned.stdout) as { network: boolean; commands: { command: string }[]; next: string };
    assert.equal(report.network, false);
    assert.equal(JSON.stringify(report).includes(SECRET), false);
    assert.match(report.next, /oked init/);

    const empty = mkdtempSync(join(tmpdir(), "oked-scan-home-"));
    const quiet = run([], { HOME: empty });
    assert.equal(quiet.status, 0, quiet.stderr);
    assert.match(quiet.stdout, /no transcripts/);
    assert.match(quiet.stdout, /No Claude Code or Codex history was found at the paths checked\./);
    assert.match(quiet.stdout, /Pass --path <dir>/);
    assert.match(quiet.stdout, / {2}npm install -g @oked\/claude-code && oked init\nhttps:\/\/oked\.ai\n/);
    assert.equal(quiet.stdout.includes("No risky commands found"), false);
    assert.equal(quiet.stdout.includes("Would have paused"), false);
    assert.equal(quiet.stdout.includes("OKed would have paused"), false);
    assert.equal(quiet.stdout.includes("Tiers come from"), false);
    assert.equal(quiet.stdout.includes("\u2014"), false);

    const shown = run(["--path", fixtureHome, "--verbose"]);
    assert.equal(shown.status, 0, shown.stderr);
    assert.match(shown.stdout, /Tiers come from @oked\/sdk classify\(\)/);
    assert.match(shown.stdout, /Bash sandbox/);
    assert.match(shown.stdout, /Codex is classified the way the Codex hook/);
    assert.match(shown.stdout, /7 high-stakes commands would have waited for your yes, including 3 rm -rf \/ file delete, 2 force-pushes and 2 prod deploys\. 2 worth a look would also have waited\./);
    const plain = run(["--path", fixtureHome]);
    assert.equal(plain.status, 0, plain.stderr);
    assert.equal(plain.stdout.includes("Tiers come from"), false);
    assert.equal(plain.stdout.includes("not containing child processes"), false);
    assert.match(plain.stdout, /7 high-stakes commands would have waited for your yes/);
    assert.match(plain.stdout, /1 routine command \(test runners, scripts\)/);
    const parsed = JSON.parse(run(["--path", fixtureHome, "--json"]).stdout) as {
      commands: { command: string; category: string; tier: string; tierLabel: string; routine: boolean }[];
    };
    const prod = parsed.commands.find((command) => command.command === "vercel --prod");
    assert.equal(prod?.category, "deploy");
    assert.equal(prod?.tier, "high_stakes");
    assert.equal(prod?.tierLabel, "High-stakes (always asks)");
    assert.equal(prod?.routine, false);

    const jsonVerbose = run(["--path", fixtureHome, "--json", "--verbose"]);
    assert.equal(jsonVerbose.status, 0, jsonVerbose.stderr);
    const verboseReport = JSON.parse(jsonVerbose.stdout) as { notes: string[]; next: string };
    assert.equal(verboseReport.notes.some((note) => note.startsWith("Tiers come from")), true);
    assert.equal(verboseReport.next, report.next);
    assert.equal(jsonVerbose.stdout.includes("Get a yes/no"), false);
  });
});

describe("closing call to action", () => {
  const decision = "Decisions happen in Telegram, on the web dashboard (https://oked.ai/dashboard), or in the OKed iPhone app (https://apps.apple.com/app/oked/id6824192679).";
  const classification = "Tiers come from @oked/sdk classify(), the same function the hooks call. Custom rules are not applied.";

  function row(category: string, tier: CommandRow["tier"] = "high_stakes", routine = false): CommandRow {
    return {
      host: "claude-code",
      tier,
      tierLabel: tier,
      category,
      categoryLabel: category,
      command: category,
      paused: tier === "review" || tier === "high_stakes",
      routine,
      timestamp: null,
    };
  }

  function reportFor(commands: CommandRow[], paused = commands.filter((command) => command.paused).length): ScanReport {
    return {
      version: "0.0.0",
      classifier: "v3",
      localOnly: true,
      network: false,
      telemetry: false,
      generatedAt: NOW.toISOString(),
      sinceDays: null,
      hosts: {
        "claude-code": { directory: "~/.claude/projects", present: true, files: 1, commands: commands.length },
        codex: { directory: "~/.codex/sessions", present: false, files: 0, commands: 0 },
      },
      totals: {
        commands: commands.length,
        paused,
        byTier: { safe: 0, warning: 0, review: 0, high_stakes: 0 },
        byCategory: {},
      },
      pausedByCategory: {},
      topRisky: [],
      commands,
      badLines: 0,
      unreadableFiles: 0,
      notes: [classification, decision],
      next: "npm install -g @oked/claude-code && oked init",
    };
  }

  function closing(commands: CommandRow[]): string {
    const text = formatReport(reportFor(commands));
    const line = text.split("\n").find((entry) => entry.includes("would have waited") || entry.startsWith("No risky"));
    assert.ok(line, text);
    return line;
  }

  it("names the most common high-stakes kinds and stops at three", () => {
    const commands = [
      ...Array.from({ length: 4 }, () => row("file_delete")),
      ...Array.from({ length: 3 }, () => row("git_force_push")),
      ...Array.from({ length: 2 }, () => row("deploy")),
      row("git_reset_hard"),
      row("unknown_bash"),
      row("npm_test", "review"),
    ];
    assert.equal(
      closing(commands),
      "11 high-stakes commands would have waited for your yes, including 4 rm -rf / file delete, 3 force-pushes and 2 prod deploys. 1 worth a look would also have waited.",
    );
  });

  it("groups destructive SQL and uses the singular when there is one", () => {
    assert.equal(
      closing([row("sql_drop"), row("sql_truncate"), row("sql_delete_all_rows")]),
      "3 high-stakes commands would have waited for your yes, including 3 destructive SQL.",
    );
    assert.equal(
      closing([row("git_force_push")]),
      "1 high-stakes command would have waited for your yes, including 1 force-push.",
    );
  });

  it("does not invent a category when only review commands paused", () => {
    assert.equal(
      closing([row("npm_test", "review"), row("http_post", "review")]),
      "2 worth a look would have waited for your yes.",
    );
  });

  it("does not name other commands in the high-stakes sentence", () => {
    assert.equal(
      closing([row("unknown_bash"), row("unknown_bash")]),
      "2 high-stakes commands would have waited for your yes.",
    );
  });

  it("breaks ties by the plain phrase", () => {
    assert.equal(
      closing([row("file_delete"), row("file_delete"), row("git_force_push"), row("git_force_push")]),
      "4 high-stakes commands would have waited for your yes, including 2 force-pushes and 2 rm -rf / file delete.",
    );
  });

  it("leaves routine commands out of the closing count", () => {
    const commands = [
      row("file_delete"),
      row("npm_test", "review", true),
      row("http_post", "review"),
    ];
    assert.equal(
      closing(commands),
      "1 high-stakes command would have waited for your yes, including 1 rm -rf / file delete. 1 worth a look would also have waited.",
    );
    const text = formatReport(reportFor(commands));
    assert.match(text, /1 routine command \(test runners, scripts\) would also ask under Claude Code's default sandbox setting\./);
    assert.match(text, /allowUnsandboxedCommands to false/);
    assert.match(text, /Would have paused/);
  });

  it("does not add a closing count when only routine commands would pause", () => {
    const text = formatReport(reportFor([row("npm_test", "review", true)]));
    assert.equal(text.includes("would have waited"), false);
    assert.equal(text.includes("OKed would have paused"), false);
    assert.match(text, /1 routine command \(test runners, scripts\) would also ask/);
  });

  it("keeps the honest line when history exists and nothing would pause", () => {
    const text = formatReport(reportFor([]));
    assert.match(text, /No risky commands found in this history, and OKed would pause things like rm -rf, force-push and prod deploys\./);
    assert.match(text, /Would have paused/);
    assert.match(text, /What would pause\n {2}\(none\)/);
    assert.match(text, /Top risky commands\n {2}\(none\)/);
    assert.equal(text.includes("No Claude Code or Codex history"), false);
  });

  it("hides classification notes unless verbose is set", () => {
    const report = reportFor([row("file_delete")]);
    const plain = formatReport(report);
    const verbose = formatReport(report, { verbose: true });
    assert.equal(plain.includes(classification), false);
    assert.match(verbose, /Tiers come from @oked\/sdk classify\(\)/);
    assert.equal(plain.split(decision).length - 1, 1);
    assert.equal(verbose.split(decision).length - 1, 1);
    assert.equal(verbose.includes("from your phone"), false);
    assert.equal(verbose.includes("push to your phone"), false);
  });
});

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(path));
    else if (/\.(ts|js|mjs|md)$/.test(entry.name)) out.push(path);
  }
  return out;
}
