/**
 * Is the signed-in account an admin? Asks the database function is_admin and tells three answers apart:
 * - "admin":  the database answered true.
 * - "denied": the database answered false – a genuine refusal ("No admin access").
 * - "error":  no answer could be had (network, server error, unexpected reply). Access stays unverified:
 *             the admin is NOT shown, and the person is NOT signed out; the screen offers Try again.
 *
 * Only an explicit `true` grants access. A short connection blip is ridden out by asking again a couple of
 * times before reporting "error"; a refusal is never retried.
 */
export type AdminAccess = "admin" | "denied" | "error";

type RpcResult = { data: unknown; error: unknown };

/** The waits before each attempt: ask now, then after 1 s, then after 3 s. */
export const ACCESS_RETRY_DELAYS_MS = [0, 1000, 3000] as const;

export async function checkAdminAccess(
  ask: () => PromiseLike<RpcResult>,
  opts: { delays?: readonly number[]; sleep?: (ms: number) => Promise<void>; cancelled?: () => boolean } = {},
): Promise<AdminAccess | null> {
  const delays = opts.delays ?? ACCESS_RETRY_DELAYS_MS;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (const wait of delays) {
    if (wait > 0) await sleep(wait);
    if (opts.cancelled?.()) return null;
    let res: RpcResult;
    try {
      res = await ask();
    } catch (e) {
      res = { data: null, error: e };
    }
    if (opts.cancelled?.()) return null;
    if (!res.error && res.data === true) return "admin";
    if (!res.error && res.data === false) return "denied";
    // An error or an unexpected reply: not a refusal, and certainly not access. Ask again, then give up.
  }
  return "error";
}
