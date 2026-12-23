/** Baixar e apagar o que a pessoa guardou aqui. Só pela página: nenhum programa de IA apaga tudo. */
import type { Connections } from "../connections";
import { page } from "./http";

type Stub = DurableObjectStub<Connections>;

export async function downloadData(connections: Stub): Promise<Response> {
  const data = await connections.exportData();
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="social-insight-dados.json"',
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

const BACK = '<p><a href="/conexoes">Voltar</a></p>';

export async function eraseData(connections: Stub, confirmed: boolean, warning: string): Promise<Response> {
  if (!confirmed)
    return page("Nada foi apagado", `<p>Marque a caixa de confirmação para apagar.</p>${BACK}`, new Headers(), 400);
  const posts = await connections.eraseData();
  return page(
    "Dados apagados",
    `<p>Apagamos ${posts} post(s) salvo(s), as fichas, os rascunhos, o perfil de escrita, as correções, as decisões, os testes e as preferências deste servidor.</p>
<p>Nada mudou no LinkedIn nem no Zernio, e a conexão continua ativa.</p>${warning}${BACK}`,
  );
}
