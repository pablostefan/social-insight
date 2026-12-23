/** O arquivo que a pessoa baixa: o conteúdo dela, sem identificadores internos de envio. */
import type { Decisions } from "./comparison";
import type { Correction } from "./corrections";
import type { Draft } from "./drafts";
import type { Experiment } from "./experiment";
import type { Media } from "./media";
import { describeOptions } from "./options";
import type { SavedPost } from "./posts";
import type { Preferences } from "./preferences";
import type { Profile } from "./profile";

const iso = (time: number | undefined) => (time === undefined ? null : new Date(time).toISOString());

type Stored = {
  posts: SavedPost[];
  drafts: Draft[];
  uploads: Pick<Media, "name" | "type" | "size">[];
  preferencias: Preferences;
  perfil: Profile;
  correcoes: Correction[];
  decisoes: Decisions;
  testes: Experiment[];
};

export const exportOf = ({ posts, drafts, uploads, preferencias, perfil, correcoes, decisoes, testes }: Stored) => ({
  preferencias,
  perfil,
  correcoes,
  decisoes,
  testes,
  posts: posts.map((p) => ({
    urn: p.urn,
    publicadoEm: iso(p.publishedTime) ?? p.publishedAt ?? null,
    apelido: p.nickname ?? null,
    texto: p.text ?? null,
    origem: p.origin ?? null,
    ficha: p.traits ?? null,
  })),
  rascunhos: drafts.map((d) => ({
    texto: d.preview,
    primeiroComentario: d.commentPreview ?? null,
    situacao: d.status,
    conta: d.accountName,
    pagina: d.organizationUrn ?? null,
    destinos: d.destinations?.map(({ name }) => name) ?? null,
    opcoes: describeOptions(d),
    link: d.postUrl ?? null,
    agendadoPara: iso(d.scheduledFor),
    arquivos: (d.media ?? []).map((m) => ({ nome: m.name, textoAlternativo: m.altText ?? null })),
    tituloDocumento: d.documentTitle ?? null,
    enquete: d.poll ? { pergunta: d.poll.question, opcoes: d.poll.options } : null,
    repostDe: d.reshareUrl ?? null,
    ficha: d.traits ?? null,
  })),
  arquivosEnviados: uploads.map(({ name, type, size }) => ({ nome: name, tipo: type, tamanho: size })),
});
