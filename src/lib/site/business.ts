/** Vrsta salona: tip za schema.org i naziv delatnosti u naslovima za pretragu. */
export const BUSINESS_TYPES = [
  { value: 'HairSalon', label: 'Frizerski salon' },
  { value: 'DaySpa', label: 'Salon za masažu' },
  { value: 'NailSalon', label: 'Salon za manikir i pedikir' },
] as const;

export type SiteSchemaType = (typeof BUSINESS_TYPES)[number]['value'];

export function parseBusinessType(raw: unknown): SiteSchemaType | null {
  return BUSINESS_TYPES.find((t) => t.value === raw)?.value ?? null;
}

export function businessLabel(type: SiteSchemaType): string {
  return BUSINESS_TYPES.find((t) => t.value === type)?.label ?? BUSINESS_TYPES[0].label;
}
