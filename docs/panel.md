# Panel vlasnika i zaposlenih (korak 4)

Panel je na domenu salona (`/panel`), samo za naloge tog salona koji imaju clanstvo
(vlasnik, menadzer, zaposleni). Admin platforme radi preko `/admin` (korak 5).

## Kako su izmene zasticene

- Izmene idu kroz **Server Actions** (`'use server'`), ne kroz posebne API rute: manje koda za
  forme, a Next sam odbija zahteve sa tudjeg domena (provera Origin/Host). Server Action je
  ipak javno dostupan POST, pa svaka akcija sama proverava sesiju i dozvole.
- `runPanelAction()` (`src/lib/panel/context.ts`): sesija sa ovog domena, clanstva i pravila
  ucitana iznova, sve u jednoj transakciji salona (`withTenant`) sa audit logom.
  `PanelError` vraca poruku korisniku i ponistava transakciju.
- Dozvola se proverava nad objektom **ucitanim iz baze** (`ctx.require(permission, {locationId, staffId})`),
  nikad nad ID-jem iz forme. Zaposleni sa `own_only` vidi i menja samo svoje termine.
- Logika panela bez Next-a je u `src/lib/panel/` (`core.ts`, `appointments.ts`, `move.ts`,
  `calendar.ts`, `clients.ts`, `schedule.ts`, `time-off.ts`, `staff.ts`; testovi: `*.dbtest.ts`).

## Termini (`/panel/termini`)

- **Kalendar** (podrazumevano): dan po satima, kolona po radniku, sa smenom, odsustvima i trenutnim
  vremenom. Klik na termin otvara karticu (`?termin=<id>`). Otkazani termini su samo u listi.
- **Lista** (`?prikaz=lista`): kartice po radniku, i otkazani termini.
  Zaposleni vidi samo svoje. Vlasnik/menadžer vidi kod koga je termin i može da filtrira
  po zaposlenom (`?radnik=`). Prijava zaposlenog/vlasnika ide na `/panel` → termini.
- Prelazi statusa (`src/lib/appointments/status.ts`):
  - `pending -> confirmed` (dugme „Potvrdi rezervaciju“, samo za stare `pending` redove; novi gosti su odmah potvrđeni);
  - `pending/confirmed -> cancelled_by_salon`;
  - `confirmed -> completed / no_show` tek kad je termin poceo;
  - `completed / no_show -> confirmed` (dugme „Vrati na potvrđen“): ispravka pogresnog klika, klijent ne dobija poruku.
    Zavrsen ili „nije došao“ ne zauzima vreme, pa se vracanje odbija ako je tu u medjuvremenu zakazan drugi termin.
  Otkazani termini se ne menjaju.
- **Termin koji unese salon** (telefonom ili licno):
  - odmah je `confirmed`, a `created_by_user_id` = ko ga je uneo;
  - email je opcion i nema minimalnog vremena unapred (klijent moze biti vec u salonu);
  - saglasnost (`privacy_consent_at`) se ne belezi jer podatke unosi salon. Politika
    privatnosti salona treba da pokrije i ovaj slucaj;
  - zaposleni sa `own_only` zakazuje samo sebi; "bilo ko slobodan" trazi dozvolu nad celom lokacijom.
- Telefon i email klijenta se prikazuju samo uz `clients.view`. Svuda (kartica, upozorenja, karton, poruke) stoje ime i
  telefon **uneti uz termin**, a ne sa naloga: klijent moze da zakaze za drugu osobu ili ostavi drugi broj.
- Poruke klijentu i radnicima: `docs/poruke.md`.

### Premestanje termina: klijent mora da pristane

**Pravilo (odluka vlasnika):** salon ne sme da premesti termin dok klijenta ne pita, npr. telefonom,
da li to zeli. Posebno kad se menja **radnik**: klijent je mozda dosao bas zbog njega.

- Vazi za svaku promenu: drugi radnik, drugo vreme ili oba.
- Aplikacija upozorava u formi „Premesti termin“: zuto upozorenje (kod promene radnika sa oba imena),
  dugme za poziv klijentu, izbor kako je pristao (telefonom / licno / porukom) i obavezna kvacica
  „Klijent je pristao na novi termin: ...“ sa tacnim radnikom i vremenom. Promena izbora brise kvacicu.
- **Backend odbija** premestanje bez saglasnosti (`moveAppointment()`), i ako je termin promenjen
  posle ucitavanja strane: saglasnost vazi samo za ono sto je klijentu receno.
- Trag: `appointment_moves` (odakle, gde, kako je pristao, ko je uneo, kada), vidi se na kartici
  termina; u audit logu `appointment.move`. Aplikacija ne moze da proveri da je poziv stvarno obavljen:
  odgovornost je na nalogu koji je potvrdio.
- Klijent sa emailom dobija poruku sa starim i novim terminom, radnici kojih se tice takodje.
- Premesta se samo `confirmed` termin koji nije prosao. Vazi isti algoritam slobodnih termina
  i `no_double_booking` u bazi. Cena ostaje dogovorena, trajanje je trajanje novog radnika. Isti objekat, ista usluga.
- Zaposleni sa `own_only` menja vreme svog termina, ali ga ne moze prebaciti kolegi (to radi vlasnik/menadzer).

### Upozorenje da termin ne moze da se odrzi

Kalendar, vrh strane i kartica upozoravaju ako je predstojeci termin u vreme odsustva radnika, van
njegove smene, van posebnog radnog vremena objekta, ili radnik vise ne radi u objektu (`scheduleWarning()`). Salon zove klijenta, pa premesta ili otkazuje.

## Smene (`/panel/smene`)

- **Sabloni** po lokaciji (`shift_templates`): naziv + pocetak/kraj u istom danu (MVP ne podrzava smenu preko ponoci).
  Menja ih nalog sa `schedule.manage` nad celom lokacijom (vlasnik/menadzer). Zaposleni sa
  `own_only` vidi sablone, ne menja ih. Brisanje je zabranjeno dok sablon stoji u rasporedu
  ili izuzetku (inace bi CASCADE obrisao te redove).
- **Nedeljni raspored** (`weekly_schedule`): jedna smena dnevno po radniku (PK `staff_id + weekday`).
  "Ne radi" na ovoj lokaciji ne dira unos na drugoj. Izbor sablona ovde prepisuje dan koji je
  bio na drugom objektu.
- **Izuzeci** (`schedule_exceptions`) za konkretan datum imaju prednost (isto kao `resolveShift`).
  Slobodan dan: `location_id` i sablon su NULL, vazi u svim objektima. Smena-izuzetak mora imati
  i lokaciju i sablon.
- Promena rasporeda ne otkazuje postojece termine; novi termini se racunaju po novom rasporedu.
- Ako bi zbog izmene (izuzetak, „Vrati na nedeljni“, dan u nedeljnom rasporedu, sati u sablonu) zakazani termini ostali van
  smene, izmena se **ne cuva odmah**, isto kao kod odsustva: prikazu se termini i telefoni, a cuva se na „Sačuvaj ipak,
  pozvaću klijente“ (`src/lib/panel/schedule-check.ts`). Potvrda vazi samo za prikazane termine. Izuzetak prikazuje sve takve
  termine tog dana, a sablon i nedeljni raspored samo one koji su do sada stajali u smenu.
- Termini koji ostanu van smene dobijaju upozorenje u kalendaru tog dana.

## Odsustva (`/panel/odsustva`)

- Tabela `time_off` (nema lokacije): pauza, godisnji, bolovanje, drugo. Oduzima se od smene u
  `computeSlots` (usluga ne sme da se preklapa sa odsustvom).
- Pauza: jedan dan, pocetak i kraj u istom danu (MVP, kao smene, ne preko ponoci).
- Godisnji/bolovanje: celi dani, oba datuma ukljucena, u vremenskoj zoni objekta (`[ponoc, ponoc)`).
  Vazi na svim objektima tog radnika.
- Zaposleni sa `own_only` vidi i menja samo svoja odsustva. Menadzer vezan za lokaciju: radnike
  koji rade na toj lokaciji (odsustvo i dalje vazi i na drugim objektima).
- Unos ne otkazuje postojece termine. Ako radnik u tom periodu ima termine, odsustvo se **ne cuva
  odmah**: prikazu se termini i telefoni klijenata, a cuva se na „Sacuvaj ipak, pozvacu klijente“
  (`createTimeOffChecked()`). Ako u medjuvremenu stigne nov termin, upozorenje se ponavlja.
- Dok se ti termini ne premeste ili otkazu, upozorenje stoji uz odsustvo.

## Radno vreme i napomene (`/panel/radno-vreme`)

**Posebno radno vreme** (`location_hour_periods`): praznik, skraceno ili sezonsko radno vreme objekta za period.

- Unos: objekti (jedan ili vise), od-do datuma (oba ukljucena), „Ne radimo“ ili sati, razlog koji se vidi na sajtu.
- Menja ga nalog sa `schedule.manage` nad celim objektom: vlasnik sve, menadzer objekta samo svoj, admin na
  `/admin/radno-vreme`. Zaposleni sa `own_only` samo vidi unose.
- **Utice na zakazivanje**, i na sajtu i u panelu: neradan dan nema slobodnih termina, a smene se seku na uneto vreme
  (`limitShift()` u `src/lib/hours/special.ts`). Duze vreme **ne produzava smene**: radnicima treba uneti i smene
  (upozorenje je u formi). Redovno radno vreme objekta (`location_hours`) i dalje samo informise klijente.
- Uneti sati ne vaze danima kad objekat inace ne radi, osim uz „Radimo i danima kad je inace zatvoreno“.
- Jedan dan ima najvise jedan unos po objektu (constraint `location_hour_periods_no_overlap`). Izmena = obrisi i unesi ponovo.
- Zakazani termini se ne otkazuju. Ako ih ima van novog vremena, unos se **ne cuva odmah**: prikazu se termini i telefoni,
  a cuva se na „Sacuvaj ipak, pozvacu klijente“ (isto kao odsustva). Upozorenje stoji dok se termini ne srede.
- Na sajtu: `docs/sajt.md`, Napomene i izmene radnog vremena.

**Napomene** (`site_notices`): kratak tekst (do 300 znakova) koji se odmah pojavi na vrhu pocetne i zakazivanja.
Opciono od kog i do kog datuma, za ceo salon ili jedan objekat. Za ceo salon objavljuje samo nalog koji ima dozvolu nad
celim salonom. Napomena **ne zatvara termine**: za neradne dane se koristi posebno radno vreme (pise i u aplikaciji).

Kod: `src/lib/hours/manage.ts`, zajednicka forma `src/app/_ui/hours-editor.tsx`. Sve ide u audit log.

## Klijenti (`/panel/klijenti`)

- Dozvola `clients.view`. Zaposleni sa `own_only` vidi samo klijente koji su imali termin kod njega, i samo te termine.
- **Karton = broj telefona**: gost i nalog sa istim brojem su jedan karton (i npr. majka i dete, tada
  uz termin stoji ime). Promena broja znaci nov karton: stari termini i beleske ostaju na starom broju, a ako su sa istog
  naloga, na vrhu kartona stoji link ka drugom broju.
- Istorija termina, broj dolazaka / nedolazaka / otkazivanja i **beleske** (`client_notes`), koje vidi samo salon:
  svako ko sme da otvori taj karton. Brise ih autor ili nalog koji vidi sve klijente (vlasnik).
- Licni podaci: karton se otvara preko ID-a termina, a pretraga ide POST-om, da telefon i ime ne ostanu u
  adresi i logovima. Tekst beleske ne ide u audit log. Beleska o zdravlju (alergija) je osetljiv
  podatak: upisuje se samo ono sto treba za uslugu, a klijent moze da trazi uvid i brisanje (`/privatnost`).

## Zaposleni (`/panel/zaposleni`)

- Profil (`staff`): ime, titula, opis, redosled. Izmena imena menja i ime naloga.
  Slika (`photo_url`) nije u ovom koraku.
  Bar jedna lokacija. Usluge opcione; prazno trajanje = trajanje sa `location_services`.
  Iskljucena usluga nije u formi: veza sa radnikom ostaje i vazi kad se usluga ponovo ukljuci.
- Menja nalog sa `staff.manage` (vlasnik, ili admin platforme u salonu). Menadzer i zaposleni
  nemaju ovu dozvolu.
- Skidanje lokacije brise `weekly_schedule` i `schedule_exceptions` vezane za tu lokaciju
  (slobodan dan bez lokacije ostaje). Arhiviran objekat nije u formi, pa veza i smene na njemu ostaju.
- **Arhiviranje umesto brisanja** (`is_active = false`): radnik se ne vidi na sajtu, ne prima termine i ne može da
  se prijavi (sesije se brišu; vlasnik i menadžer i dalje mogu). Stari termini, objekti, usluge, smene i nalog ostaju,
  pa „Vrati iz arhive“ vraća sve. Arhiva je na dnu liste. Brisanje zaposlenog više ne postoji.
  - **Predstojeći termini se ne otkazuju sami.** Aplikacija ih prikaže pre arhiviranja i traži potvrdu da će klijenti
    biti pozvani (salon pita klijenta da li želi kod drugog radnika). Potvrda važi samo za prikazane termine: ako u
    međuvremenu stigne novi, pita se ponovo. Dok ne budu rešeni, upozorenje stoji u arhivi i na profilu.
  - Radnik kome su svi objekti u arhivi ima upozorenje na listi i na profilu: ne prima termine dok ne dobije objekat.
  - Termini arhiviranog radnika su u kalendaru u koloni „Ostali“, sa imenom radnika.
  - Termin na arhiviranom objektu ostaje u kartonu klijenta, bez linka na kalendar.
- **Nalog za prijavu**: ako email vec postoji u tom salonu, veze se (dodaje se `staff`
  clanstvo, `staff.user_id`); inace se pravi `users` + `accounts` kao `user:create`.
  Klijentu sa nepotvrdjenim emailom tada se menja lozinka (vidi `docs/admin.md`, Nalozi).
  Lozinka se prikaze jednom, nikad ne ide u audit log. Isti nalog ne moze na dva profila
  (`staff_user_idx`).
