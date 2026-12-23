import { describe, expect, it, vi } from "vitest";
import { handle, type Deps } from "../../supabase/functions/submit-enquiry/handler";

const enquiry = { id: "1", name: "Bilal", phone: "0300-1112223", language: "en" };
const post = (body: unknown) =>
  new Request("https://x.invalid", { method: "POST", body: JSON.stringify(body) });
function deps(over: Partial<Deps> = {}, success = true) {
  return {
    secret: "s",
    fetch: vi.fn(async () => Response.json({ success })) as unknown as Deps["fetch"],
    insert: vi.fn<Deps["insert"]>(async () => ({ status: 201, error: null })),
    ...over,
  };
}

describe("submit-enquiry", () => {
  it("asks Cloudflare, then saves", async () => {
    const d = deps();
    expect((await handle(post({ token: "t", enquiry }), d)).status).toBe(201);
    const [url, init] = vi.mocked(d.fetch).mock.calls[0]!;
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(String(init!.body)).toBe("secret=s&response=t");
    expect(d.insert).toHaveBeenCalledWith(enquiry);
  });
  it("never takes the status, admin note or date from the visitor", async () => {
    const d = deps();
    const extra = { status: "booked", admin_note: "x", created_at: "2020-01-01" };
    await handle(post({ token: "t", enquiry: { ...enquiry, ...extra } }), d);
    expect(d.insert).toHaveBeenCalledWith(enquiry);
  });
  it.each([
    ["no captcha answer", { enquiry }, 403],
    ["an oversized answer", { token: "x".repeat(2049), enquiry }, 403],
    ["no enquiry", { token: "t" }, 400],
    ["an empty body", null, 400],
  ])("refuses %s without asking Cloudflare", async (_, body, status) => {
    const d = deps();
    expect((await handle(post(body), d)).status).toBe(status);
    expect(d.fetch).not.toHaveBeenCalled();
    expect(d.insert).not.toHaveBeenCalled();
  });
  it("saves nothing when Cloudflare refuses", async () => {
    const d = deps({}, false);
    expect((await handle(post({ token: "t", enquiry }), d)).status).toBe(403);
    expect(d.insert).not.toHaveBeenCalled();
  });
  it("saves nothing when Cloudflare can't be reached or the key is missing", async () => {
    const down = deps({ fetch: vi.fn(async () => Promise.reject(new Error("down"))) as never });
    expect((await handle(post({ token: "t", enquiry }), down)).status).toBe(503);
    expect(down.insert).not.toHaveBeenCalled();
    const noKey = deps({ secret: undefined });
    expect((await handle(post({ token: "t", enquiry }), noKey)).status).toBe(500);
    expect(noKey.insert).not.toHaveBeenCalled();
  });
  it("passes the database's refusal on, so a repeat is recognised as already saved", async () => {
    const error = { code: "23505", message: 'violates unique constraint "enquiries_pkey"' };
    const res = await handle(
      post({ token: "t", enquiry }),
      deps({ insert: async () => ({ status: 409, error }) }),
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual(error);
  });
});
