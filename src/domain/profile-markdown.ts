/** O perfil em Markdown, para a pessoa guardar ou usar onde o servidor não chega. Função pura. */
import { type Example, TEXT_TYPES, type TextType } from "./examples";
import type { Profile } from "./profile";

const TYPE_NAME: Record<TextType, string> = {
  post: "Posts",
  comentario: "Comentários",
  resposta: "Respostas",
  mensagem: "Mensagens",
  outro: "Outros textos",
};
const ORIGIN_NAME = {
  escrito_pela_pessoa: "escrito pela pessoa",
  aprovado_sem_mudanca: "rascunho aprovado sem mudança",
  aprovado_depois_de_corrigir: "rascunho aprovado depois de corrigir",
};

const section = (title: string, body: string | null) => (body ? `## ${title}\n\n${body}` : null);
const bullets = (items: string[]) => (items.length ? items.map((item) => `- ${item}`).join("\n") : null);
const quote = (text: string) => text.replace(/^/gm, "> ").replace(/^> $/gm, ">");

function describe({ situacao, origem, motivo, data, texto }: Example): string {
  const how = situacao === "recusado" ? `Recusado: ${motivo}` : `Aprovado: ${origem ? ORIGIN_NAME[origem] : ""}`;
  return `${how}${data ? ` (${data})` : ""}\n\n${quote(texto)}`;
}

/** Sem data de geração: duas cópias do mesmo perfil saem iguais e dá para comparar. */
export function profileMarkdown(profile: Profile): string {
  const examples = TEXT_TYPES.map((tipo) => {
    const mine = profile.exemplos.filter((example) => example.tipo === tipo);
    return section(`Exemplos: ${TYPE_NAME[tipo]}`, mine.map(describe).join("\n\n") || null);
  });
  const rules = profile.regras.map(({ texto, data }) => (data ? `${texto} (${data})` : texto));
  return `${[
    "# Perfil de escrita",
    "Cópia do perfil guardado no Social Insight. Para mudar, mude o perfil e exporte de novo.",
    section("Sobre", profile.sobre),
    section("Público", profile.publico),
    section("Objetivo", profile.objetivo),
    section("Temas", bullets(profile.temas)),
    section("Evitar", bullets(profile.evitar)),
    section("Regras", bullets(rules)),
    ...examples,
  ]
    .filter(Boolean)
    .join("\n\n")}\n`;
}
