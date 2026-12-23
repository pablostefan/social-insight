/** Nomes legíveis de fusos e idiomas. Puro: o deslocamento vem do `Intl`. */

export const TIME_ZONES: [id: string, name: string][] = [
  ["America/Noronha", "Fernando de Noronha"],
  ["America/Sao_Paulo", "São Paulo"],
  ["America/Manaus", "Manaus"],
  ["America/Rio_Branco", "Rio Branco"],
  ["America/Argentina/Buenos_Aires", "Buenos Aires"],
  ["America/Santiago", "Santiago"],
  ["America/Bogota", "Bogotá"],
  ["America/Mexico_City", "Cidade do México"],
  ["America/New_York", "Nova York"],
  ["America/Chicago", "Chicago"],
  ["America/Denver", "Denver"],
  ["America/Los_Angeles", "Los Angeles"],
  ["Atlantic/Azores", "Açores"],
  ["UTC", "UTC"],
  ["Europe/Lisbon", "Lisboa"],
  ["Europe/London", "Londres"],
  ["Europe/Madrid", "Madri"],
  ["Europe/Paris", "Paris"],
  ["Europe/Berlin", "Berlim"],
  ["Africa/Luanda", "Luanda"],
  ["Africa/Maputo", "Maputo"],
  ["Asia/Dubai", "Dubai"],
  ["Asia/Kolkata", "Índia"],
  ["Asia/Shanghai", "Xangai"],
  ["Asia/Tokyo", "Tóquio"],
  ["Australia/Sydney", "Sydney"],
];

export const LANGUAGES: [code: string, name: string][] = [
  ["pt-BR", "Português (Brasil)"],
  ["pt-PT", "Português (Portugal)"],
  ["en-US", "Inglês (Estados Unidos)"],
  ["en-GB", "Inglês (Reino Unido)"],
  ["es-ES", "Espanhol (Espanha)"],
  ["es-419", "Espanhol (América Latina)"],
  ["fr-FR", "Francês"],
  ["de-DE", "Alemão"],
  ["it-IT", "Italiano"],
];

/** "GMT-3", "GMT+5:30" ou "GMT", no instante dado (o horário de verão muda o valor). */
export function offsetName(zone: string, at: number): string {
  const format = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" });
  const name = format.formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  return name.replace(/[+-]0$/, "");
}

export function offsetMinutes(zone: string, at: number): number {
  const [, sign, hours = "0", minutes = "0"] = /([+-])(\d+)(?::(\d+))?/.exec(offsetName(zone, at)) ?? [];
  return (sign === "-" ? -1 : 1) * (Number(hours) * 60 + Number(minutes));
}

export const zoneName = (zone: string) =>
  TIME_ZONES.find(([id]) => id === zone)?.[1] ?? zone.split("/").at(-1)?.replaceAll("_", " ") ?? zone;

export const zoneLabel = (zone: string, at: number) => `${zoneName(zone)} (${offsetName(zone, at)})`;
