/** Datas em `AAAA-MM-DD`, sempre em UTC, como o Zernio conta os dias. */

const DAY = 86_400_000;

function parse(date: string): number {
  const time = Date.parse(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== date)
    throw new RangeError(`Data inválida: ${date}. Use AAAA-MM-DD.`);
  return time;
}

/** Todos os dias do período, incluindo as duas pontas. */
export function daysBetween(from: string, to: string, maxDays: number): string[] {
  const start = parse(from);
  const count = (parse(to) - start) / DAY + 1;
  if (count < 1) throw new RangeError("A data final vem antes da inicial.");
  if (count > maxDays) throw new RangeError(`O período passa do limite de ${maxDays} dias.`);
  return Array.from({ length: count }, (_, i) => new Date(start + i * DAY).toISOString().slice(0, 10));
}

export const previousDay = (date: string) => new Date(parse(date) - DAY).toISOString().slice(0, 10);

/** Saldo do dia em relação à véspera; sem um dos dois números, `null`. */
export function dailyChange(day: string, byDay: Map<string | null, number | null | undefined>): number | null {
  const today = byDay.get(day);
  const before = byDay.get(previousDay(day));
  return typeof today === "number" && typeof before === "number" ? today - before : null;
}
