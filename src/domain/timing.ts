/** Organiza as linhas agrupadas do Zernio (horário em UTC) no horário de Brasília. */

export type SlotRow = { dayOfWeek: number; hour: number; postCount: number; metrics: Record<string, number | null> };
export type AgeRow = { postAge: string; postCount: number; metrics: Record<string, number | null> };

/** Abaixo disto a conclusão é fraca. */
export const FEW_POSTS = 10;
const DAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
/** Brasília é UTC-3 o ano todo desde 2019. */
const OFFSET = -3;

/** O Zernio numera de 1 (segunda) a 7 (domingo); o resto por 7 põe o domingo no 0. */
export function toBrasilia({ dayOfWeek, hour, postCount, metrics }: SlotRow) {
  const shifted = (dayOfWeek * 24 + hour + OFFSET + 168) % 168;
  return { dia: DAYS[Math.floor(shifted / 24)], hora: shifted % 24, posts: postCount, metricas: metrics };
}

export const sampleWarning = (posts: number) =>
  posts < FEW_POSTS ? `Só ${posts} posts no período: a conclusão é fraca.` : null;
