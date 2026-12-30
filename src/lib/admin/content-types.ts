import type { SiteSchemaType } from '../site/business';

export type ContentFieldType = 'text' | 'textarea';

export interface ContentField {
  page: string;
  key: string;
  label: string;
  hint?: string;
  type: ContentFieldType;
  maxLength: number;
}

/** Dozvoljeni kljucevi sajta. Korak 6 cita iste. */
export const CONTENT_LANGUAGE = 'sr-Latn';

export const CONTENT_FIELDS: readonly ContentField[] = [
  { page: 'home', key: 'hero_title', label: 'Naslov na početnoj', type: 'text', maxLength: 120 },
  { page: 'home', key: 'hero_subtitle', label: 'Podnaslov', type: 'text', maxLength: 200 },
  { page: 'home', key: 'intro', label: 'Uvodni tekst', type: 'textarea', maxLength: 2000 },
  { page: 'about', key: 'title', label: 'Naslov (O nama)', type: 'text', maxLength: 120 },
  { page: 'about', key: 'body', label: 'Tekst o salonu', type: 'textarea', maxLength: 8000 },
  {
    page: 'contact',
    key: 'note',
    label: 'Napomena na kontaktu',
    hint: 'Adresa i telefon objekta su na stranici lokacija, ovde samo dodatni tekst.',
    type: 'textarea',
    maxLength: 1000,
  },
  {
    page: 'seo',
    key: 'title',
    label: 'Naslov za Google',
    hint: 'Npr. „Frizer Zemun – Atelje Kosić“: šta radite, gde i kako se zovete. Prazno = naziv, vrsta salona i grad.',
    type: 'text',
    maxLength: 70,
  },
  {
    page: 'seo',
    key: 'description',
    label: 'Opis za Google',
    hint: 'Jedna ili dve rečenice ispod naslova u pretrazi. Prazno = podnaslov i uvodni tekst sa početne.',
    type: 'textarea',
    maxLength: 170,
  },
];

export function fieldId(field: Pick<ContentField, 'page' | 'key'>): string {
  return `${field.page}.${field.key}`;
}

export function findContentField(page: string, key: string): ContentField | undefined {
  return CONTENT_FIELDS.find((f) => f.page === page && f.key === key);
}

export type PublishStatus = 'draft' | 'published' | 'inactive';

export interface SalonSettings {
  id: string;
  name: string;
  slug: string;
  status: PublishStatus;
  primaryColor: string | null;
  schemaType: SiteSchemaType;
  logoMediaId: string | null;
  /** Gost mora da potvrdi termin email linkom (rok 1 sat). */
  guestConfirmEmail: boolean;
}

export interface ContentBundle {
  salon: SalonSettings;
  values: Record<string, string>;
}
