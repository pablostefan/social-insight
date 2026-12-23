/** Reduzir o acesso: nada continua escrevendo sozinho, nem na versão anterior. */
import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { connect, enable } from "./client";
import { publishing } from "./fake-zernio-publish";
import { call, form, PABLO, stubOf, webLogin } from "./harness";

beforeEach(async () => {
  await runInDurableObject(stubOf(PABLO), (_, state) => state.storage.deleteAll());
  publishing.reset();
});

const automation = (id: string, name: string) => ({
  id,
  name,
  status: "active",
  version: "1",
  trigger: { accountId: "conta-1" },
});

describe("reduzir o acesso com resposta automática ligada", () => {
  it.each([
    ["/conexoes/permissoes", { comentarios: "ler" }],
    ["/conexoes/zernio/desconectar", {}],
  ])("%s pausa as ligadas daqui antes de revogar e avisa", async (path, choice) => {
    await enable({ comentarios: "on" });
    await connect();
    publishing.automations = [automation("a1", "Social Insight 123"), automation("a2", "Feita no painel")];
    const { session, csrf } = await webLogin();
    const html = await (await call(path, form({ csrf, ...choice }, session))).text();
    expect(html).toContain("1 resposta(s) automática(s)");
    expect(publishing.automations.map((a) => a.status)).toEqual(["paused", "active"]);
  });
});

describe("volta para a versão anterior", () => {
  it("só comentários não grava a marca antiga, que também pedia publicação", async () => {
    await enable({ comentarios: "on" });
    await runInDurableObject(stubOf(PABLO), async (_, state) => {
      expect(await state.storage.get("zernio:comments")).toBeUndefined();
    });
    expect((await stubOf(PABLO).wantedAccess()).comentarios).toBe("escrever");
  });
});
