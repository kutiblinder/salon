# Javni sajt salona (korak 6)

Isti izgled za sve salone. Tenant iz `Host` headera, nikad iz URL parametra.

## Stranice

- `/` početna: velika slika (prva iz galerije), naslov, usluge sa cenama, objekti sa današnjim radnim vremenom,
  mapom i telefonom, uvodni tekst i još dve slike
- `/o-nama` + tim (`staff`)
- `/cenovnik` iz `location_services` (tabovi ako ima više objekata; cene svih objekata su u HTML-u).
  Stavka vodi na zakazivanje te usluge
- `/galerija` (`/api/media/:id`)
- `/kontakt` svi aktivni objekti (adresa, telefon, radno vreme)
- `/zakazivanje` čarobnjak (objekat, usluga, radnik, kalendar, slot, podaci).
  Izbor objekta samo ako salon ima više objekata sa cenom; jedan se bira sam.
  Vreme je uvek u zoni objekta (`locations.timezone`), ne u zoni uređaja klijenta.
  Kalendar ne nudi prošle dane, dane bez smene i dane bez slobodnog slota.
  Posle izbora dana i vremena stranica sama dolazi do sledećeg koraka. Ako termin neko zauzme u međuvremenu,
  slobodna vremena se osvežavaju uz poruku.
- `/prijava`, `/registracija`, `/nalog` (istorija + „Zakaži isto“ + otkaz uz potvrdu + izmena imena i telefona)
- `/privatnost`

## Pravila

- Salon u statusu `draft`: sajt se vidi (pregled), zakazivanje i `GET /api/availability` su zabranjeni.
- Salon u statusu `inactive`: sajt je ugašen (`Sajt nije dostupan.`), nema prijave, panela ni
  zakazivanja. Admin na platformi može ponovo da ga objavi.
- Gost (bez naloga): ime, prezime, telefon i email. Ako salon ima `guest_confirm_email`, termin je
  `pending` dok gost ne potvrdi linkom (1 sat); inače odmah `confirmed` + email sa otkazom.
  Ulogovani klijent: ime i telefon sa naloga, odmah `confirmed`, `client_user_id`.
- Limit: 10 ispravno popunjenih `POST /api/appointments` po IP-u na sat (`docs/zakazivanje.md`).

## Izgled

- Isti raspored za sve salone. Razlikuju se logo, boja, slike i tekstovi.
- Sve nijanse (pozadina, linije, tekst) izvode se iz `organizations.theme.primaryColor` u `src/app/globals.css`
  (`.site`, klase `site-*`). Tekst na boji salona je beo ili crn, po kontrastu. Svetla boja se za linkove zatamni
  (`readableOnWhite`).
- Fontovi Marcellus (naslovi) i Figtree (tekst) preko `next/font`: preuzmu se pri build-u i serviraju sa našeg domena,
  pa posetilac ne šalje ništa Google-u. Zato `next build` traži internet.
- Na telefonu je traka „Pozovi“ / „Zakaži termin“ uvek na dnu. Salon sa više telefona umesto poziva ima „Kontakt“.
- Slike: `/api/media/:id?size=s|m|og|icon`. Manja verzija se napravi pri prvom zahtevu i ostaje na disku pored
  originala (`src/lib/media.ts`); brisanje slike briše i njih.

### Napomene i izmene radnog vremena

- Tamna traka na vrhu početne i zakazivanja (`_components/announcements.tsx`): prvo napomene salona, pa posebno radno
  vreme za narednih 30 dana („Sutra: radimo 09:00–14:00 · Doček Nove godine“). Bez unosa trake nema.
- Isti unos za sve objekte je jedan red; ako važi samo za neke, piše za koje.
- „Danas …“ na kartici objekta uzima posebno radno vreme ispred redovnog. Kontakt ima i spisak najavljenih izmena.
- Google dobija iste podatke kroz `specialOpeningHoursSpecification` (zatvoreno je `00:00–00:00`).
- Unos: panel ili admin, stranica „Radno vreme“ (`docs/panel.md`).

## Google (SEO)

- Kod: `src/lib/site/seo.ts` (naslovi, opisi, schema.org), `src/app/sitemap.ts`, `src/app/robots.ts`.
- Naslov početne: „Naslov za Google“ iz admina; ako je prazan, naslov sa početne kad sadrži ime salona
  („Frizer Zemun — Atelje Kosić“); inače „Naziv · Frizerski salon, Grad“. Opis isto: polje iz admina ili tekst sa početne.
  Ostale stranice: „Cenovnik · Atelje Kosić, Zemun“, sa opisom iz stvarnih cena i adresa.
- **Canonical, sitemap i schema.org koriste jednu glavnu adresu**: prvi provereni domen salona, inače poddomen.
  Tako poddomen i sopstveni domen nisu dva ista sajta u pretrazi.
- Schema.org tip iz `theme.schemaType` (`HairSalon` / `DaySpa` / `NailSalon`; u adminu „Vrsta salona“). Svaki objekat je
  zaseban lokal sa adresom, telefonom, radnim vremenom i rasponom cena; salon sa više objekata je organizacija iznad njih.
- Ne indeksiraju se: nacrt i ugašen salon, prijava, registracija, nalog, stranica termina, panel i admin.
  To radi `noindex`, ne `robots.txt`: stranicu zabranjenu u `robots.txt` Google ne čita, pa ne vidi ni `noindex`.
- Posle objave na pravom domenu: dodati sajt u Google Search Console, poslati `/sitemap.xml` i otvoriti Google Business
  profil za svaki objekat. Bez tog profila salon se ne pojavljuje na mapi, kakav god da je sajt.

## Lokalno: sopstveni domen po salonu

Svaki salon se otvara na svom hostu (i na `.localhost` slug-u):

1. `npm run db:seed` (upisuje `ateljekosic.rs`, `zenmasaza.rs`, `bellanails.rs`)
2. `npm run hosts:dev` (PowerShell **kao Administrator**) — `127.0.0.1` u hosts fajl
3. `npm run dev` (`allowedDevOrigins` u `next.config.ts` da JS radi na tim domenima), pa:
   - http://ateljekosic.rs:3000 — Atelje Kosić (frizer; i atelje.localhost:3000)
   - http://zenmasaza.rs:3000 — Zen Masaža (i zen.localhost:3000)
   - http://bellanails.rs:3000 — Bella Nails (i bella.localhost:3000)
   - http://localhost:3000/admin — platforma

## Email

Vidi `docs/poruke.md`. SMS nije u ovom koraku
(treba nalog kod provajdera, npr. Infobip).
