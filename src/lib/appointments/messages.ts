/** Poruke klijentu za greske iz validate.ts (parseGuestBooking / parseClientBooking). */
export const BOOKING_ERRORS: Record<string, string> = {
  invalid_body: 'Zahtev nije ispravan. Osvežite stranicu i pokušajte ponovo.',
  invalid_id: 'Izaberite lokaciju, uslugu i radnika ponovo.',
  invalid_start: 'Izaberite termin.',
  consent_required: 'Potrebna je saglasnost sa politikom privatnosti.',
  invalid_name: 'Unesite ime i prezime (do 100 karaktera).',
  invalid_phone: 'Broj telefona nije ispravan. Unesite ga npr. kao 064 123 4567.',
  invalid_email: 'Email adresa nije ispravna.',
  invalid_note: 'Napomena je predugačka (najviše 500 karaktera).',
};

export function bookingErrorMessage(code: string): string {
  return BOOKING_ERRORS[code] ?? 'Proverite podatke i pokušajte ponovo.';
}
