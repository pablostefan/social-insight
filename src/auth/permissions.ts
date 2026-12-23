/** Os níveis escolhidos em /conexoes e o que o consentimento diz sobre eles. */
import { type Access, type Level, scopeFor } from "../zernio/oauth";

const LEVELS: Record<string, Level> = { ler: "ler", on: "escrever" };
const levelOf = (value: unknown): Level => LEVELS[String(value)] ?? "off";

export const chosenAccess = (form: FormData): Access => ({
  publicacao: levelOf(form.get("publicacao")),
  comentarios: levelOf(form.get("comentarios")),
});

const POSTS: Record<Level, string> = {
  off: "",
  ler: "consultar o estado dos posts",
  escrever: "publicar, agendar, editar e apagar posts, com texto e arquivos",
};
const COMMENTS: Record<Level, string> = {
  off: "",
  ler: "ler comentários",
  escrever: "ler, responder, curtir e apagar comentários e ligar respostas automáticas",
};
const APPROVAL = `Cada publicação, edição, comentário ou exclusão pede a sua aprovação num formulário ou, se o servidor
permitir, pelo chat quando o programa não mostra o formulário. Nos dois casos o servidor depende de o programa mostrar
a prévia de verdade: autorize só programas em que você confia.`;

export function consentText(access: Access): string {
  const can = [POSTS[access.publicacao], COMMENTS[access.comentarios]].filter(Boolean);
  if (!can.length)
    return `<p>O app consulta o Zernio com as permissões <code>${scopeFor(access)}</code> (ver contas conectadas e
métricas), sem publicar nada. Se você ativar a publicação depois, este app também poderá pedir para publicar,
sempre com a sua aprovação.</p>`;
  const writes = access.publicacao === "escrever" || access.comentarios === "escrever";
  return `<p>O app poderá ler métricas e também ${can.join("; ")}.
${writes ? APPROVAL : ""}
Permissões no Zernio: <code>${scopeFor(access)}</code>.</p>`;
}
