# Lokalna rezervna kopija

Za slučaj pada Windowsa ili formatiranja diska C. (Produkcija je posebna tema, vidi `docs/deploy.md`.)

## Pravljenje kopije

Docker Desktop mora da radi.

```
npm run backup
```

Kopija ide u `E:\salon-backup\<datum>_<vreme>` (drugi folder: `BACKUP_DIR` u `.env`):

| U kopiji | Šta je |
|---|---|
| `db.dump` | cela baza (`pg_dump`); svaka kopija se odmah probno učita u privremenu bazu |
| `media/` | slike i logotipi (`STORAGE_DIR`) |
| `env.txt` | `.env` |
| `claude/` | Claude Code memorija i razgovori za ovaj projekat |
| `KAKO-VRATITI.txt` | kratko uputstvo |

- Čuva se poslednjih 10 kopija, starije se brišu same.
- **Kopija se ne pravi sama**: pokreni komandu posle većeg posla.
- **Kod nije u kopiji**, on se čuva na GitHub-u. Komanda upozori ako nešto nije komitovano ili poslato.
- **C i E su na istom SSD-u.** Kopija ne pomaže ako disk crkne, zato je povremeno prebaci na USB.
- Kopija sadrži lozinke, ključeve i podatke klijenata: ne ide na GitHub i ne šalje se drugima.

## Vraćanje posle nove instalacije

1. Instaliraj Git, Node.js 22+, Docker Desktop (pokreni ga) i Claude Code.
2. Ako `E:\salon` ne postoji: `git clone https://github.com/kutiblinder/salon.git E:\salon`.
   Projekat treba da bude baš u `E:\salon`, jer Claude po toj putanji nalazi memoriju i razgovore.
3. Ako postoji `E:\claude-zapisi\E--salon`, napravi prečicu ka njemu pre `restore`: sledeći odeljak.
4. U folderu projekta: `npm install`, pa `npm run restore`.
5. `npm run db:migrate`, zatim `npm run hosts:dev` (PowerShell kao Administrator) i `npm run dev`.
6. Stari razgovori: u terminalu `claude --resume`. Lista sesija u desktop aplikaciji se vodi odvojeno i nije
   u kopiji.

## Nova instalacija: kako da Claude čita zapise sa E

Memorija i razgovori za ovaj projekat su u `E:\claude-zapisi\E--salon`. **Taj folder se ne briše, to su pravi zapisi.**
Claude ih traži na `C:\Users\<ime>\.claude\projects\E--salon`, pa posle nove instalacije tu treba napraviti prečicu ka E:

1. Instaliraj Claude Code i prijavi se, pa ga ugasi do kraja (ikonica pored sata, Quit; zatvori i terminale sa Claude-om).
2. Otvori PowerShell iz Start menija (ne mora kao Administrator) i pokreni sve tri komande redom. Druga sklanja prazan
   folder ako ga je Claude već napravio; ako ga nema, ne radi ništa.
   ```
   New-Item -ItemType Directory -Force "$env:USERPROFILE\.claude\projects"
   if (Test-Path "$env:USERPROFILE\.claude\projects\E--salon") { Rename-Item "$env:USERPROFILE\.claude\projects\E--salon" "E--salon-novo" }
   New-Item -ItemType Junction -Path "$env:USERPROFILE\.claude\projects\E--salon" -Target "E:\claude-zapisi\E--salon"
   ```
3. Proveri: komanda treba da ispiše `MEMORY.md` i ostale beleške.
   ```
   Get-ChildItem "$env:USERPROFILE\.claude\projects\E--salon\memory"
   ```
4. Otvori `E:\salon` u Claude-u. Memoriju čita sam, a stare razgovore otvara `claude --resume` u terminalu.

- Projekat mora da bude baš u `E:\salon`: naziv foldera `E--salon` dolazi od te putanje.
- Ako nema ni `E:\claude-zapisi` (nov disk), preskoči ovo: `npm run restore` vraća zapise iz kopije na C.
- Prijava na Claude i njegova podešavanja su na C, pa se podešavaju ponovo.

## Šta `restore` menja

- `.env` i Claude fajlovi koji već postoje ostaju kakvi jesu.
- Baza koja već ima tabele se **ne menja**. Za povratak na staro stanje prvo ugasi `npm run dev`, pa:
  ```
  npm run restore '--' --overwrite-db
  npm run restore '--' --overwrite-db --from 2026-12-30_20-26-20
  ```
  Dosadašnja baza se pre toga sačuva kao `pre-vracanja_<datum>.dump` u folderu sa kopijama (ti fajlovi se ne
  brišu sami).
