# Poruke (email)

Kod: `src/lib/email/`. Tabela: `email_outbox` (migracija `006`).

## Kako radi

1. Poruka se upisuje u `email_outbox` u istoj transakciji kao promena termina: ako upis termina
   propadne, nema ni poruke, a ako slanje propadne, termin ostaje.
2. Odmah posle odgovora korisniku aplikacija šalje poruke tog salona (`kickOutbox()`).
3. `npm run jobs:emails` pravi podsetnike, šalje sve što čeka i briše poruke starije od 90 dana.
   Lokalno se pokreće ručno; u produkciji cron (ulogom koja vidi sve salone, kao `jobs:expire-pending`).

Neuspelo slanje se ponavlja sa sve većim razmakom, najviše 5 puta. Dva posla ne uzimaju istu poruku.

## Bez podešenog emaila

Bez `RESEND_API_KEY` poruka dobija stanje `skipped` i **neće** biti poslata naknadno kad se ključ doda.
Vidi se u `/admin/poruke` (lokalno i sa linkom) i u konzoli servera. Za pravo slanje trebaju
`RESEND_API_KEY` i `EMAIL_FROM` (domen potvrđen kod Resend-a).

## Ko šta dobija

| Događaj | Klijent | Salon |
|---|---|---|
| Nov termin sa sajta | potvrda + link za otkaz | obaveštenje |
| Nov termin, salon traži potvrdu | zahtev za potvrdu (1 sat) | tek kad klijent potvrdi |
| Termin koji unese salon | potvrda (ako ima email) | ništa |
| Otkaže klijent | potvrda otkaza | obaveštenje (ako je termin bio potvrđen) |
| Otkaže salon | obaveštenje | ništa |
| Dan ranije | podsetnik + link za otkaz | ništa |

- Salon = email objekta (ako ga nema, vlasnici) i radnik kod kog je termin, ako ima nalog.
- Podsetnik ne dobijaju termini zakazani manje od 36 h unapred. Otkaz povlači poruke koje čekaju.
- Ime i napomena gosta ne idu u poruku klijentu: formu može da popuni bilo ko, za tuđ email.
- Linkovi vode na proveren custom domen salona, inače na poddomen.
