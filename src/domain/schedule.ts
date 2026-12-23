/** Regras puras do agendamento. O dono pensa no horário de Brasília. */

export const SCHEDULE_TIMEZONE = "America/Sao_Paulo";
/** Menos que isto e a aprovação poderia chegar depois da hora. */
export const MIN_LEAD_MS = 5 * 60_000;
export const MAX_LEAD_MS = 365 * 24 * 60 * 60_000;
/** Perto demais da hora, o Zernio pode já estar enviando: não dá para alterar nem cancelar com segurança. */
export const CHANGE_LOCK_MS = 2 * 60_000;

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2})?$/;
const WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

const parts = new Intl.DateTimeFormat("en-CA", {
  timeZone: SCHEDULE_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "AAAA-MM-DDTHH:MM" no fuso do agendamento. */
export function localTime(at: number): string {
  const get = Object.fromEntries(parts.formatToParts(at).map((p) => [p.type, p.value]));
  return `${get.year}-${get.month}-${get.day}T${get.hour}:${get.minute}`;
}

/** Acha o instante cujo relógio local é o pedido; o erro inicial é o próprio deslocamento do fuso. */
function fromLocal(value: string): number {
  const wanted = Date.parse(`${value.slice(0, 16)}Z`);
  let guess = wanted;
  for (let i = 0; i < 2; i++) guess += wanted - Date.parse(`${localTime(guess)}Z`);
  return localTime(guess) === value.slice(0, 16) ? guess : Number.NaN;
}

export function assertSchedulable(at: number, now: number): void {
  if (at - now < MIN_LEAD_MS)
    throw new RangeError("O horário precisa estar pelo menos 5 minutos no futuro (horário de Brasília).");
  if (at - now > MAX_LEAD_MS) throw new RangeError("O horário está a mais de um ano. Confira a data.");
}

/** Aceita horário de Brasília sem sufixo, ou ISO 8601 com `Z`/deslocamento. */
export function parseSchedule(input: string, now: number): number {
  const value = input.trim();
  const at = LOCAL.test(value) ? fromLocal(value) : WITH_OFFSET.test(value) ? Date.parse(value) : Number.NaN;
  // `Date.parse` aceita 31/02 rolando para março: conferimos o dia
  const day = value.slice(0, 10);
  if (Number.isNaN(at) || new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day)
    throw new RangeError("Horário inválido. Use AAAA-MM-DDTHH:MM (horário de Brasília).");
  assertSchedulable(at, now);
  return Math.floor(at / 60_000) * 60_000;
}

export function formatSchedule(at: number): string {
  const [date = "", time = ""] = localTime(at).split("T");
  return `${date.split("-").reverse().join("/")} às ${time} (horário de Brasília)`;
}
