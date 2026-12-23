/**
 * Único acesso ao LinkedIn: lê para onde um `lnkd.in` aponta. Não segue o redirecionamento
 * nem abre a página, e o host é fixo, para o texto do usuário não escolher o que o servidor busca.
 */

const SHORT = /https:\/\/lnkd\.in\/[\w/-]{1,60}/;
const TARGETS = new Set(["linkedin.com", "www.linkedin.com"]);

export async function expandShortLink(text: string): Promise<string> {
  const short = SHORT.exec(text)?.[0];
  if (!short) return text;
  try {
    const response = await fetch(short, { redirect: "manual", signal: AbortSignal.timeout(5000) });
    await response.body?.cancel();
    const target = new URL(response.headers.get("Location") ?? "");
    if (target.protocol === "https:" && TARGETS.has(target.hostname)) return target.origin + target.pathname;
    console.error("lnkd.in", "destino recusado", target.hostname);
  } catch (error) {
    // sem resposta ou sem redirecionamento; só o nome do erro, nunca o link
    console.error("lnkd.in", (error as Error).name);
  }
  return text;
}
