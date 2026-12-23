/** Quem vê um post de Page: público segmentado e restrição por país. Regras puras. */

const FIELDS = {
  paises: "countries",
  locais: "geoLocations",
  setores: "industries",
  funcoes: "jobFunctions",
  senioridades: "seniorities",
  tamanho_empresa: "staffCountRanges",
  graus: "degrees",
  areas_estudo: "fieldsOfStudy",
  escolas: "organizations",
} as const;

export const STAFF_RANGES = [
  "SIZE_1",
  "SIZE_2_TO_10",
  "SIZE_11_TO_50",
  "SIZE_51_TO_200",
  "SIZE_201_TO_500",
  "SIZE_501_TO_1000",
  "SIZE_1001_TO_5000",
  "SIZE_5001_TO_10000",
  "SIZE_10001_OR_MORE",
] as const;
export const MAX_COUNTRIES = 25;

export type AudienceInput = Partial<Record<keyof typeof FIELDS, string[]>> & {
  /** Idioma da interface do LinkedIn, como pt-BR. */
  idiomas?: string[];
};
export type Audience = Record<string, string[] | { language: string; country: string }[]>;
export type Visibility = { audience?: Audience; geoRestriction?: { countries: string[] } };

export function countryCodes(codes: string[]): string[] {
  const clean = codes.map((c) => c.trim().toUpperCase());
  if (!clean.length || clean.length > MAX_COUNTRIES || clean.some((c) => !/^[A-Z]{2}$/.test(c)))
    throw new RangeError(`Países: de 1 a ${MAX_COUNTRIES} códigos de duas letras, como BR ou PT.`);
  return clean;
}

/** Id do LinkedIn: número ou URN. Texto livre poderia falsear a prévia. */
function linkedInIds(name: string, values: string[]): string[] {
  const clean = values.map((v) => v.trim());
  if (name !== "tamanho_empresa" && clean.some((v) => !/^(urn:li:[a-zA-Z]+:)?\d{1,20}$/.test(v)))
    throw new RangeError(`Público, ${name}: use ids ou URNs do LinkedIn, não nomes.`);
  return clean;
}

function locale(value: string) {
  const [, language, country] = /^([a-z]{2})[-_]([A-Z]{2})$/.exec(value.trim()) ?? [];
  if (!language || !country) throw new RangeError(`Idioma "${value}": use o formato pt-BR.`);
  return { language, country };
}

export function buildAudience({ idiomas, ...input }: AudienceInput): Audience {
  const audience: Audience = {};
  for (const [name, values] of Object.entries(input) as [keyof typeof FIELDS, string[]][])
    if (values?.length) audience[FIELDS[name]] = name === "paises" ? countryCodes(values) : linkedInIds(name, values);
  if (idiomas?.length) audience.interfaceLocales = idiomas.map(locale);
  if (!Object.keys(audience).length) throw new RangeError("O público está vazio.");
  return audience;
}

const NAMES: Record<string, string> = { interfaceLocales: "idiomas" };
for (const [name, key] of Object.entries(FIELDS)) NAMES[key] = name.replace("_", " ");

const shown = (value: string | { language: string; country: string }) =>
  typeof value === "string" ? value : `${value.language}-${value.country}`;

export function describeVisibility({ audience, geoRestriction }: Visibility): string[] {
  const facets = Object.entries(audience ?? {}).map(([key, v]) => `${NAMES[key]}: ${v.map(shown).join(", ")}`);
  return [
    facets.length ? `Público segmentado (${facets.join("; ")})` : "",
    geoRestriction ? `Só seguidores destes países veem: ${geoRestriction.countries.join(", ")}` : "",
  ].filter(Boolean);
}

export const AUDIENCE_WARNING = "O LinkedIn recusa público abaixo de 300 pessoas; não dá para medir antes.";
export const GEO_WARNING = "A restrição por país exige mais de 300 seguidores no público; não dá para medir antes.";
