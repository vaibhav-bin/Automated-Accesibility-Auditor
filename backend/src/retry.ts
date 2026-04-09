/**
 * Generic retry utility with exponential backoff.
 * Retries the function on transient errors (503, 429, network) before giving up.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: { retries?: number; delays?: number[]; shouldRetry?: (err: any) => boolean } = {},
): Promise<T> {
  const { retries = 2, delays = [1000, 3000] } = opts;
  const shouldRetry =
    opts.shouldRetry ??
    ((err: any) => {
      const msg = String(err?.message || err).toLowerCase();
      return (
        msg.includes("503") ||
        msg.includes("429") ||
        msg.includes("service unavailable") ||
        msg.includes("high demand") ||
        msg.includes("quota") ||
        msg.includes("too many requests") ||
        msg.includes("econnreset") ||
        msg.includes("timeout")
      );
    });

  let lastError: any;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < retries && shouldRetry(err)) {
        const delay = delays[Math.min(attempt, delays.length - 1)] || 1000;
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}
