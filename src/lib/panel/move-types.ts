/** Kako je klijent pristao na promenu termina (cuva se uz premestanje). */
export const AGREED_VIA = ['phone', 'in_person', 'message'] as const;
export type AgreedVia = (typeof AGREED_VIA)[number];

export const AGREED_VIA_LABELS: Record<AgreedVia, string> = {
  phone: 'telefonom',
  in_person: 'lično',
  message: 'porukom',
};

export function isAgreedVia(value: unknown): value is AgreedVia {
  return typeof value === 'string' && (AGREED_VIA as readonly string[]).includes(value);
}
