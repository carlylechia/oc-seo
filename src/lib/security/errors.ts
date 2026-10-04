import { SafeFetchError } from "@/lib/net/safe-fetch";
import { StrategyError } from "@/lib/intel/strategy-service";
import { OAuthError } from "@/lib/gsc/oauth";

/**
 * What an API error response may say.
 *
 * `error.message` is not a user message: Prisma failures name constraints
 * and columns, DNS failures name infrastructure, and both end up in front
 * of whoever triggered them. Only error classes whose messages are written
 * for display pass through — everything else becomes a generic sentence,
 * with the details going to the server log at the call site instead.
 *
 * The allowlist is deliberately small and structural (instanceof, not string
 * matching): each listed class constructs its message from fixed copy plus
 * caller-safe values, reviewed where it is thrown.
 */
export function toSafeErrorMessage(
  error: unknown,
  fallback = "Something went wrong. Try again.",
): string {
  if (error instanceof SafeFetchError) return error.message;
  if (error instanceof StrategyError) return error.message;
  if (error instanceof OAuthError) return error.message;
  return fallback;
}
