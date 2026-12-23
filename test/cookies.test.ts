import { describe, expect, it } from "vitest";
import { withLocalCookies } from "../src/auth/local-cookies";

const SET = "__Host-si-login=abc; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600";

async function run(publicUrl: string, url: string, cookie: string) {
  let received: string | null = null;
  const response = await withLocalCookies(new Request(url, { headers: { Cookie: cookie } }), publicUrl, async (r) => {
    received = r.headers.get("Cookie");
    return new Response(null, { headers: { "Set-Cookie": SET } });
  });
  return { received, set: response.headers.getSetCookie() };
}

describe("cookies no computador", () => {
  it("em http://localhost, tira Secure e __Host- (o Safari recusa) e devolve o nome ao ler", async () => {
    const result = await run("http://localhost:8788", "http://localhost:8788/callback", "local-si-login=abc; x=1");
    expect(result.set).toEqual(["local-si-login=abc; Path=/; HttpOnly; SameSite=Lax; Max-Age=600"]);
    expect(result.received).toBe("__Host-si-login=abc; x=1");
  });

  it("em produção não muda nada", async () => {
    for (const [publicUrl, url] of [
      ["https://si.example.workers.dev", "https://si.example.workers.dev/callback"],
      ["https://si.example.workers.dev", "http://localhost:8788/callback"],
      ["http://localhost:8788", "https://si.example.workers.dev/callback"],
    ]) {
      const result = await run(publicUrl ?? "", url ?? "", "local-si-login=abc");
      expect(result.set).toEqual([SET]);
      expect(result.received).toBe("local-si-login=abc");
    }
  });
});
