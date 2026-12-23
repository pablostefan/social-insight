/** Limites do LinkedIn segundo a documentação do Zernio. O que não der para medir vira aviso. */
import { isOffice, type MediaKind } from "./media";

export type Measured = { width?: number | null; height?: number | null };

const IMAGE = { min: [552, 276], max: [8192, 8192] } as const;
const VIDEO = { min: [256, 144], max: [4096, 2304], ratio: 2.4 } as const;

function checkDimensions(name: string, kind: "image" | "video", { width, height }: Measured): string[] {
  if (!width || !height) return [`Não deu para conferir as dimensões de ${name}.`];
  const { min, max } = kind === "image" ? IMAGE : VIDEO;
  if (width < min[0] || height < min[1] || width > max[0] || height > max[1])
    throw new RangeError(`${name} tem ${width}x${height}; o aceito vai de ${min.join("x")} a ${max.join("x")}.`);
  if (kind === "video" && (width / height > VIDEO.ratio || height / width > VIDEO.ratio))
    throw new RangeError(`${name} tem ${width}x${height}; a proporção aceita vai de 1:2,4 a 2,4:1.`);
  return [];
}

export function checkMeasures(name: string, kind: MediaKind, type: string, measured: Measured): string[] {
  if (kind === "image") return checkDimensions(name, kind, measured);
  if (kind === "document") {
    const unread = isOffice(type) ? " O conteúdo de Word e PowerPoint também não é conferido." : "";
    return [`Não conferimos o limite de 300 páginas de ${name}.${unread}`];
  }
  const timing = "duração (3 s a 10 min no perfil, 30 min na Page) nem quadros por segundo (10 a 60)";
  return [...checkDimensions(name, kind, measured), `Não conferimos ${timing} de ${name}.`];
}

export const COVER_WARNING = "Se o LinkedIn recusar a capa, o vídeo sai com a automática, sem aviso.";
