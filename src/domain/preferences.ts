/** Preferências da pessoa no servidor. Funções puras, sem rede nem MCP. */

export type Preferences = {
  fuso: string;
  idioma: string;
  tomDeEscrita: string | null;
};

export const DEFAULT_PREFERENCES: Preferences = {
  fuso: "America/Sao_Paulo",
  idioma: "pt-BR",
  tomDeEscrita: null,
};

export const MAX_TIMEZONE_LENGTH = 64;
export const MAX_LANGUAGE_LENGTH = 20;
export const MAX_TONE_LENGTH = 200;
const LANGUAGE_PATTERN = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/i;

export function isValidTimeZone(value: string): boolean {
  if (!value || value.length > MAX_TIMEZONE_LENGTH) return false;
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function isValidLanguage(value: string): boolean {
  return value.length >= 2 && value.length <= MAX_LANGUAGE_LENGTH && LANGUAGE_PATTERN.test(value);
}

function normalizeTone(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > MAX_TONE_LENGTH)
    throw new RangeError(`O tom de escrita deve ter no máximo ${MAX_TONE_LENGTH} caracteres.`);
  return trimmed;
}

export function mergePreferences(current: Partial<Preferences> | undefined, patch: Partial<Preferences>): Preferences {
  const next: Preferences = {
    fuso: current?.fuso ?? DEFAULT_PREFERENCES.fuso,
    idioma: current?.idioma ?? DEFAULT_PREFERENCES.idioma,
    tomDeEscrita: current?.tomDeEscrita ?? null,
  };
  if (patch.fuso !== undefined) {
    const fuso = patch.fuso.trim();
    if (!isValidTimeZone(fuso))
      throw new RangeError(`Fuso horário inválido: "${patch.fuso}". Use um nome IANA, como America/Sao_Paulo ou UTC.`);
    next.fuso = fuso;
  }
  if (patch.idioma !== undefined) {
    const idioma = patch.idioma.trim();
    if (!isValidLanguage(idioma))
      throw new RangeError(`Idioma inválido: "${patch.idioma}". Use um código como pt-BR ou en-US.`);
    next.idioma = idioma;
  }
  if (patch.tomDeEscrita !== undefined) next.tomDeEscrita = normalizeTone(patch.tomDeEscrita);
  return next;
}
