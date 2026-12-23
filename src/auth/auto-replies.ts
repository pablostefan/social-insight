/** Antes de revogar a escrita de comentários: o que responde sozinho no Zernio precisa parar. */
import type { Connections } from "../connections";
import { ZernioEngagement } from "../zernio/engagement";

/** O nome que `criar_resposta_automatica` dá; as feitas no painel do Zernio não são nossas. */
export const AUTOMATION_PREFIX = "Social Insight ";

const UNSURE = `<p><strong>Atenção:</strong> não consegui conferir as respostas automáticas. Se alguma estiver
ligada, ela continua comentando sozinha: pause no painel do Zernio.</p>`;

async function pause(connections: DurableObjectStub<Connections>): Promise<number> {
  const token = await connections.accessToken();
  if (!token) throw new Error("sem token");
  const zernio = new ZernioEngagement(token, () => connections.reserveRead());
  const accounts = new Set((await zernio.linkedInAccounts()).map((a) => a.id));
  const ours = (await zernio.automations()).filter(
    (a) => a.status === "active" && a.name?.startsWith(AUTOMATION_PREFIX) && accounts.has(a.trigger.accountId ?? ""),
  );
  for (const { id } of ours) await zernio.setAutomation(id, "pause");
  return ours.length;
}

/** Devolve o aviso para a tela. Falhar aqui não impede de revogar o acesso. */
export async function pauseAutoReplies(connections: DurableObjectStub<Connections>): Promise<string> {
  try {
    if (!(await connections.commentsEnabled())) return "";
    const count = await pause(connections);
    if (!count) return "";
    return `<p>Pausei ${count} resposta(s) automática(s), que comentavam sozinhas. Para religar, volte a
"Ler e responder" e peça para religar.</p>`;
  } catch (error) {
    console.error("pausar respostas automáticas", (error as Error).message);
    return UNSURE;
  }
}
