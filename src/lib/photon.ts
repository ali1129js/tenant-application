import { z } from "zod";
import type { AddressParts } from "../form/address";
import type { Lang } from "../i18n/lang";

/**
 * Photon geocoder by Komoot (https://photon.komoot.io), built on OpenStreetMap data. Free, no key.
 * A public fair-use service: requests are debounced, start at 3 characters and ask for 5 results.
 */
export const PHOTON_ENDPOINT = "https://photon.komoot.io/api/";
export const MIN_QUERY_LENGTH = 3;
export const SUGGESTION_LIMIT = 5;
export const DEBOUNCE_MS = 400;

/** One suggestion: the text shown in the list and the address parts it can fill. */
export interface AddressSuggestion {
  id: string;
  label: string;
  parts: AddressParts;
}

const text = z.string().optional().catch(undefined);

/** Only the properties we use. Anything else in the answer is ignored. */
const FeatureSchema = z.object({
  properties: z
    .object({
      name: text,
      street: text,
      housenumber: text,
      postcode: text,
      city: text,
      town: text,
      village: text,
      district: text,
      countrycode: text,
      type: text,
    })
    .catch({}),
});

const ResponseSchema = z.object({ features: z.array(z.unknown()).catch([]) });

function clean(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * The request URL. It carries only the typed text (`q`), the result limit and the language,
 * nothing else from the form.
 */
export function photonUrl(query: string, lang: Lang): string {
  const url = new URL(PHOTON_ENDPOINT);
  url.searchParams.set("q", query);
  url.searchParams.set("limit", String(SUGGESTION_LIMIT));
  url.searchParams.set("lang", lang);
  return url.toString();
}

/** Turn a Photon answer into suggestions. An unexpected shape gives an empty list, never an error. */
export function parsePhotonResponse(json: unknown): AddressSuggestion[] {
  const parsed = ResponseSchema.safeParse(json);
  if (!parsed.success) return [];
  const suggestions: AddressSuggestion[] = [];
  const seen = new Set<string>();
  for (const raw of parsed.data.features) {
    const feature = FeatureSchema.safeParse(raw);
    if (!feature.success) continue;
    const p = feature.data.properties;
    if (p.countrycode !== undefined && p.countrycode.toUpperCase() !== "DE") continue;
    // A house, a street or a named building carries its street in `street`. Stations, shops and
    // other points of interest carry their own name, so they are not offered as a home address.
    // Without a `street`, only a result that is itself a street lends its name.
    const street = clean(p.street) ?? (p.type === "street" ? clean(p.name) : undefined);
    if (street === undefined) continue;
    const houseNumber = clean(p.housenumber);
    const postalCode = clean(p.postcode);
    const city = clean(p.city) ?? clean(p.town) ?? clean(p.village) ?? clean(p.district);
    const line = [street, houseNumber].filter(Boolean).join(" ");
    const place = [postalCode, city].filter(Boolean).join(" ");
    const label = [line, place].filter(Boolean).join(", ");
    if (seen.has(label)) continue;
    seen.add(label);
    const parts: AddressParts = { street };
    if (houseNumber !== undefined) parts.houseNumber = houseNumber;
    if (postalCode !== undefined) parts.postalCode = postalCode;
    if (city !== undefined) parts.city = city;
    suggestions.push({ id: `suggestion-${suggestions.length}`, label, parts });
    if (suggestions.length === SUGGESTION_LIMIT) break;
  }
  return suggestions;
}

/**
 * Ask Photon for suggestions. Throws on a network error, an HTTP error or an abort; the caller
 * treats every failure the same way: no suggestions, and typing by hand still works.
 */
export async function fetchAddressSuggestions(
  query: string,
  lang: Lang,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<AddressSuggestion[]> {
  const response = await fetchImpl(photonUrl(query, lang), {
    signal,
    headers: { Accept: "application/json" },
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error(`Photon answered ${response.status}`);
  return parsePhotonResponse(await response.json());
}
