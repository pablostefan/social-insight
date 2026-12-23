/** Organiza as linhas agrupadas do Zernio (horário em UTC) no fuso escolhido. */
import { offsetMinutes } from "./zones";

export type SlotRow = { dayOfWeek: number; hour: number; postCount: number; metrics: Record<string, number | null> };
export type AgeRow = { postAge: string; postCount: number; metrics: Record<string, number | null> };

/** Abaixo disto a conclusão é fraca. */
export const FEW_POSTS = 10;
const DAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const WEEK = 168 * 60;

/**
 * O Zernio numera de 1 (segunda) a 7 (domingo); o resto por 7 põe o domingo no 0.
 * Usa o deslocamento de hoje: em fuso com horário de verão, posts antigos podem diferir em 1 h.
 */
export function toZone({ dayOfWeek, hour, postCount, metrics }: SlotRow, zone: string, now: number) {
  const shifted = (dayOfWeek * 24 * 60 + hour * 60 + offsetMinutes(zone, now) + WEEK) % WEEK;
  const minutes = shifted % 60;
  return {
    dia: DAYS[Math.floor(shifted / 1440)],
    hora: Math.floor((shifted % 1440) / 60),
    ...(minutes && { minuto: minutes }),
    posts: postCount,
    metricas: metrics,
  };
}

export const sampleWarning = (posts: number) =>
  posts < FEW_POSTS ? `Só ${posts} posts no período: a conclusão é fraca.` : null;
