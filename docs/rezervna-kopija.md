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
3. U folderu projekta: `npm install`, pa `npm run restore`.
4. `npm run db:migrate`, zatim `npm run hosts:dev` (PowerShell kao Administrator) i `npm run dev`.
5. Stari razgovori: u terminalu `claude --resume`. Lista sesija u desktop aplikaciji se vodi odvojeno i nije
   u kopiji.

## Šta `restore` menja

- `.env` i Claude fajlovi koji već postoje ostaju kakvi jesu.
- Baza koja već ima tabele se **ne menja**. Za povratak na staro stanje prvo ugasi `npm run dev`, pa:
  ```
  npm run restore '--' --overwrite-db
  npm run restore '--' --overwrite-db --from 2026-12-30_20-26-20
  ```
  Dosadašnja baza se pre toga sačuva kao `pre-vracanja_<datum>.dump` u folderu sa kopijama (ti fajlovi se ne
  brišu sami).
