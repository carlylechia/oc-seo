/**
 * Run a project command against the production database, once.
 *
 * Usage:
 *   npm run admin:db -- admin:bootstrap -- --stdin --email you@example.com
 *   npm run admin:db -- plans:set -- someone@example.com agency
 *
 * ## Why this exists
 *
 * Every operator command reads `DATABASE_URL`, which means the same command runs
 * against your laptop's Postgres in development and production Postgres in a
 * deployed shell. Getting that wrong is not a small mistake: `plans:set` against
 * the wrong database looks like it worked, and `admin:bootstrap` against the
 * wrong one hands a production password to a local account.
 *
 * So the production target is named separately — `PROD_DATABASE_URL` — is never
 * set by accident, and is confirmed out loud before anything runs.
 *
 * ## What it deliberately does *not* do
 *
 * - **It does not persist anything.** `DATABASE_URL` is overridden for the
 *   child process only; your shell is untouched when it returns, so the next
 *   command is back on your local database by default. The safe direction.
 * - **It does not read `.env`.** It takes `PROD_DATABASE_URL` from the actual
 *   process environment. Reading a file would make it possible for a dev `.env`
 *   to quietly supply the production URL, which defeats the point.
 * - **It does not run migrations or `db:studio`.** Those are the deploy
 *   workflow's job, in order, after a backup. Hand-running them against
 *   production is the exact failure that caused the October incident, so those
 *   names are refused here with an explanation rather than quietly allowed.
 */

import { spawn, type ChildProcess } from "node:child_process";
import process from "node:process";

const PROD_ENV = "PROD_DATABASE_URL";

/**
 * Commands that must never be pointed at production by hand.
 *
 * Migrations apply schema changes and `db:studio` opens an editor that will
 * happily write to whatever it is connected to. The deploy workflow takes a
 * backup, then migrates, in that order — reordering or repeating those steps by
 * hand is how a deployment ends up running code that needs a table which does
 * not exist yet.
 */
const REFUSED = [
  {
    match: /^migrate$/,
    why: "The deploy workflow runs migrations after the deploy, with a backup taken first. Running one by hand skips both the backup and the ordering.",
  },
  {
    match: /^db:studio$/,
    why: "Prisma Studio writes to whatever it connects to. Against production it is an unguarded editor.",
  },
  {
    match: /^db:push$/,
    why: "`db:push` alters the live schema to match the schema file, with no migration record and no backup.",
  },
];

/** Show the host, never the credentials. */
function hostOf(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    const m = /@([^/:?]+)/.exec(url);
    return m?.[1] ?? null;
  }
}

async function confirmed(label: string): Promise<boolean> {
  // Non-interactive contexts (CI, a piped stdin) cannot answer a prompt, so they
  // must opt in explicitly. Anything else is asked.
  if (process.env.CI || !process.stdin.isTTY) {
    return process.env.CONFIRM_PROD === "1";
  }

  process.stderr.write(
    `\n  ${label}\n  This writes to the PRODUCTION database.\n\n  Type the host to continue: `,
  );

  return new Promise((resolve) => {
    let typed = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk: string) => {
      typed += chunk;
      if (!typed.includes("\n")) return;
      process.stdin.pause();
      process.stdin.removeAllListeners("data");
      resolve(typed.trim() === label);
    });
  });
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.length === 0) {
    console.error(
      "Usage: npm run admin:db -- <command> [-- <args>]",
    );
    console.error("Example:");
    console.error("  npm run admin:db -- admin:bootstrap -- --stdin --email you@example.com");
    console.error("  npm run admin:db -- plans:set -- someone@example.com agency");
    process.exit(1);
  }

  // npm passes a bare `--` through in some versions and swallows it in others,
  // so the first `--` is stripped wherever it lands rather than assumed.
  const dashdash = argv.indexOf("--");
  const commandArgs = dashdash === -1 ? argv : [...argv.slice(0, dashdash), ...argv.slice(dashdash + 1)];
  const command: string | undefined = commandArgs[0];
  const rest = commandArgs.slice(1);
  if (!command) {
    console.error("No command given.");
    process.exit(1);
  }

  for (const refused of REFUSED) {
    if (refused.match.test(command)) {
      console.error(`Refusing to run "${command}" against production.`);
      console.error(refused.why);
      process.exit(1);
    }
  }

  const prodUrl = process.env[PROD_ENV];
  if (!prodUrl) {
    console.error(`${PROD_ENV} is not set.`);
    console.error("");
    console.error("Set it in your shell — not in .env — so it cannot be picked up");
    console.error("by accident:");
    console.error("");
    console.error(`  export ${PROD_ENV}="postgresql://…"`);
    console.error("");
    console.error("The production value is in Vercel → Settings → Environment");
    console.error("Variables → DATABASE_URL (Production). Copy it, do not commit it.");
    process.exit(1);
  }

  const host = hostOf(prodUrl);
  if (!host) {
    console.error(`${PROD_ENV} is not a URL this can verify. Refusing to guess.`);
    process.exit(1);
  }

  if (!/vercel\.app|amazonaws\.com|neon\.tech|supabase\.com|azure|googleapis\.com|railway\.app|onrender\.com|fly\.io/i.test(host)) {
    // Not a fatal refusal — a self-hosted Postgres on a company box is a
    // legitimate target — but it is almost always a typo, a copy of a local
    // URL, or a pasted string with a credential in it. Say so.
    console.warn(`\n  Note: "${host}" is not a host this script recognises as a hosted database.`);
    console.warn("  If that is your production database, continue. If not, stop.\n");
  }

  void confirmed(host).then((ok) => {
    if (!ok) {
      console.error("\nNot confirmed. Nothing ran.");
      process.exit(1);
    }

    console.error(`\nRunning "${commandArgs.join(" ")}" against ${host}\n`);

    // The stdio array tuple and `stdio: "inherit"` produce overloads that
    // intersect to `never`, so the call is cast to the plain `ChildProcess`
    // shape. We only need `on("exit")` off the result, which every shape has.
    const child = spawn("npm", ["run", command, "--", ...rest], {
      stdio: ["inherit", "inherit", "inherit"],
      env: { ...process.env, DATABASE_URL: prodUrl },
    }) as ChildProcess;

    child.on("exit", (code: number | null, signal: NodeJS.Signals | null) => {
      process.exit(signal ? 1 : (code ?? 1));
    });
  });
}

main();