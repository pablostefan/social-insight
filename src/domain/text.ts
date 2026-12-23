/** Conferência de textos que vão para o LinkedIn. */

/** Controles e marcas de direção fariam o formulário mostrar algo diferente do que será publicado. */
const UNSAFE = /[\p{Bidi_Control}\u2028\u2029]|(?![\n\t])\p{Cc}/u;

export function checkLength(text: string, max: number, what: string): string {
  const clean = text.replace(/\r\n?/g, "\n").trim();
  if (UNSAFE.test(clean)) throw new RangeError(`${what} tem caracteres de controle invisíveis. Apague-os.`);
  if (clean.length === 0) throw new RangeError(`${what} não pode ficar vazio.`);
  if (clean.length > max)
    throw new RangeError(`${what} excede o limite de ${max} caracteres do LinkedIn (${clean.length}).`);
  return clean;
}

/**
 * Texto de terceiros (ou antigo) citado na prévia: uma linha só, sem controles e sem o separador
 * de campos, para não se passar por outro campo da aprovação.
 */
export const quoted = (text: string, max: number) =>
  text
    .replace(/[\p{Bidi_Control}\p{Cc}\u2028\u2029]+/gu, " ")
    .replaceAll("|", "¦")
    .replaceAll('"', "'")
    .slice(0, max);
