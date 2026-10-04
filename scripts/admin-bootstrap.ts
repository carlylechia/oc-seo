/**
 * Create or repair the superadmin's login.
 *
 * Usage:
 *   npm run admin:bootstrap
 *   npm run admin:bootstrap -- --stdin        # password piped in, for CI
 *
 * ## Why this is a command and not an environment variable
 *
 * The obvious alternative — `SUPERADMIN_PASSWORD` next to
 * `SUPERADMIN_EMAIL` — was considered and rejected, for one decisive reason:
 * **the app would have to be able to read the plaintext.** A password in a
 * config file has to be usable as a password, so every code path, crash dump,
 * support bundle and `/api/debug`-shaped mistake that leaks process env would
 * hand over a superadmin login rather than a useless hash. A scrypt hash in
 * env would be marginally better and still wrong, for a sharper reason:
 * **write access to the environment would then be password-reset capability**,
 * which is strictly more power than holding the password. There is no version
 * of "the password is in the environment" that is not a standing credential.
 *
 * What this gives instead is the capability the env password was for —
 * bootstrap the superadmin and rotate its password without a database GUI —
 * with no standing secret anywhere:
 *
 * - The password is typed at the terminal (or piped), hashed immediately by
 *   Better Auth's own `hashPassword`, and never written to a file, an env var
 *   or a log. The only copy is the scrypt hash in `Account.password`.
 * - The hash is produced by the same function Better Auth verifies with, so
 *   there is one hasher and one cost factor. A second hasher would silently
 *   produce passwords the login route rejects.
 * - Rotation is running this command again. No redeploy, no stale window where
 *   two passwords are both live.
 * - `SUPERADMIN_EMAIL` is still the single source of truth for *who* the
 *   superadmin is. This command refuses to run without it, because creating a
 *   credential for an account that holds no role is a password with no purpose.
 *
 * ## What it will not do
 *
 * - It will not create the account if `SUPERADMIN_EMAIL` names an address that
 *   has never signed up, unless `--create` is passed. Without that flag, a typo
 *   in the env var fails loudly instead of silently provisioning a login for an
 *   address nobody will ever use.
 * - It does not touch the `isAdmin` flag. That is `npm run admin:set`, or the
 *   superadmin's own console — a separate power on purpose.
 */

import { generateRandomString, hashPassword } from "better-auth/crypto";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { prisma } from "../src/lib/db";
import { SUPERADMIN_ENV, superadminEmail } from "../src/lib/auth/admin";
import { DEFAULT_PLAN, planEntitlement } from "../src/lib/pricing";

/**
 * Minimum length, matching Better Auth's own sign-up policy. Enforced here so a
 * password this command writes is not one the product would have accepted.
 */
const MIN_PASSWORD_LENGTH = 12;

function usage(): never {
  console.error(
    "Usage: npm run admin:bootstrap -- [--stdin] [--create] [--email <address>]",
  );
  console.error(
    `  Reads ${SUPERADMIN_ENV} for the superadmin address. The password is`,
  );
  console.error("  prompted for and never stored in a file or an env var.");
  process.exit(1);
}

/**
 * Read the password without echoing it.
 *
 * `--stdin` reads the first line, for a CI job or a piped secret. Otherwise the
 * terminal is muted while typing. A password typed visibly into a shared screen
 * or a recorded terminal session is a password in a log, which is the thing
 * this command exists to avoid.
 */
async function readPassword(useStdin: boolean): Promise<string> {
  if (useStdin) {
    const rl = createInterface({ input: stdin, output: stdout });
    try {
      const line = await rl.question("");
      // Trim only the trailing newline a pipe adds. Leading and internal
      // whitespace can be deliberate in a passphrase.
      return line.replace(/\r?\n$/, "");
    } finally {
      rl.close();
    }
  }

  const rl = createInterface({ input: stdin, output: stdout, terminal: true });
  const muted = new WritableStream({
    write(chunk) {
      // Swallow echo. Nothing is written back to the terminal.
      void chunk;
    },
  });
  (rl as unknown as { output: NodeJS.WritableStream }).output = muted as unknown as NodeJS.WritableStream;
  try {
    const answer = await rl.question("New password: ");
    return answer;
  } finally {
    rl.close();
  }
}

async function main() {
  const flags = process.argv.slice(2);
  const useStdin = flags.includes("--stdin");
  const allowCreate = flags.includes("--create");
  const emailFlagIndex = flags.indexOf("--email");
  const emailFlag = emailFlagIndex === -1 ? null : flags[emailFlagIndex + 1];

  const unknown = flags.filter(
    (f) => !["--stdin", "--create"].includes(f) && f !== emailFlag && !f.startsWith("--email"),
  );
  if (unknown.length > 0) {
    console.error(`Unknown flag: ${unknown[0]}`);
    usage();
  }
  if (emailFlagIndex !== -1 && !emailFlag) usage();

  // An explicit --email is for the case where you are about to rotate
  // SUPERADMIN_EMAIL itself and need the new address provisioned in the same
  // breath. It does not change what the environment says.
  const address = (emailFlag ?? superadminEmail())?.trim().toLowerCase();
  if (!address) {
    console.error(`${SUPERADMIN_ENV} is not set.`);
    console.error(
      "This command provisions the login for the account that variable names.",
    );
    console.error("Set it, or pass --email <address> to provision one explicitly.");
    process.exit(1);
  }

  const existing = await prisma.user.findUnique({
    where: { email: address },
    select: { id: true, email: true, name: true, plan: true, emailVerified: true },
  });

  if (!existing && !allowCreate) {
    console.error(`No account for: ${address}`);
    console.error("Nothing was changed.");
    console.error(
      "If that address has genuinely never signed up, re-run with --create to",
    );
    console.error("provision it. Check the value of " + SUPERADMIN_ENV + " first —");
    console.error("a typo here would create a login nobody can use.");
    process.exit(1);
  }

  const password = await readPassword(useStdin);
  if (password.length < MIN_PASSWORD_LENGTH) {
    console.error(
      `Password too short: ${password.length} characters, minimum ${MIN_PASSWORD_LENGTH}.`,
    );
    process.exit(1);
  }
  if (useStdin) {
    // A prompt we cannot see is a prompt we cannot re-prompt. One shot.
    process.stdout.write("");
  }

  const hashed = await hashPassword(password);
  // Drop the plaintext as early as the hasher allows. It cannot be zeroed in
  // JS, but it should not outlive the hash by a request's worth of scope.
  void password;

  if (!existing) {
    // Id shapes copied from what the real sign-up route writes, because these
    // are not free choices: Better Auth looks the credential row up by
    // `accountId`, which it sets to the user's own id, and it generates both
    // with the same 32-character alphabet. Inventing different values here
    // produces an account that exists, cannot sign in, and gives no error.
    const userId = generateRandomString(32);

    const created = await prisma.user.create({
      data: {
        id: userId,
        email: address,
        // The full address as the display name, not the local part. A truncated
        // "techiacourses" reads as somebody's actual name, and every surface
        // that falls back to `name || email` would then show a fake name. An
        // honest placeholder is better than a plausible invention.
        name: address,
        // Verified because this path is the operator, on a console, for an
        // address they chose. It is the same claim signup makes after they
        // follow the emailed link, minus the link.
        emailVerified: true,
        ...planEntitlement(DEFAULT_PLAN),
        accounts: {
          create: {
            id: generateRandomString(32),
            accountId: userId,
            providerId: "credential",
            password: hashed,
          },
        },
      },
      select: { id: true, email: true, plan: true },
    });
    console.log(`Created ${created.email}`);
    console.log(`  plan: ${created.plan} — this address holds the admin role via ${SUPERADMIN_ENV}.`);
    return;
  }

  // The account exists. Upsert the credential row rather than create-and-fail:
  // an account can exist with no credential row (it signed up through a provider
  // we later removed) and re-running this command must converge either way.
  const credential = await prisma.account.findFirst({
    where: { userId: existing.id, providerId: "credential" },
    select: { id: true },
  });

  if (credential) {
    await prisma.account.update({
      where: { id: credential.id },
      data: { password: hashed },
    });
  } else {
    await prisma.account.create({
      data: {
        id: generateRandomString(32),
        accountId: existing.id,
        providerId: "credential",
        userId: existing.id,
        password: hashed,
      },
    });
  }

  console.log(`Rotated the password for ${existing.email}`);
  console.log(`  plan:          ${existing.plan}`);
  console.log(`  emailVerified: ${existing.emailVerified}`);
  console.log("  Every existing session for this account stays signed in — only the");
  console.log("  password changed. Revoke them from Prisma Studio if that is not what");
  console.log("  you want.");
}

main()
  .catch((error) => {
    console.error("admin:bootstrap failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
