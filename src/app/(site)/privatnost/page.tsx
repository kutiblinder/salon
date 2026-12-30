export const metadata = { title: 'Politika privatnosti', alternates: { canonical: '/privatnost' } };

export default function PrivacyPage() {
  return (
    <main className="site-page site-narrow mx-auto max-w-2xl space-y-4 px-4 py-8 leading-relaxed">
      <h1 className="site-title text-3xl">Politika privatnosti</h1>
      <p>
        Salon prikuplja samo podatke potrebne za zakazivanje termina: ime i prezime, broj telefona i email. Ako
        napraviš nalog, čuva se i lozinka (hash, ne u čitljivom obliku).
      </p>
      <p>
        Podaci ostaju u salonu u kojem si zakazao/la. Drugi saloni na ovoj platformi ih ne vide. Koriste se za
        otkazivanje termina i, ako je uključeno, za obaveštenja emailom.
      </p>
      <p>
        Salon vodi istoriju tvojih termina i može da zapiše kratku belešku važnu za uslugu (npr. boja ili alergija).
        Beleške vidi samo salon, a možeš da zatražiš uvid ili brisanje.
      </p>
      <p>
        Gost-termin možeš da otkažeš linkom iz poruke, bez naloga. Nalog možeš da zatražiš da se obriše tako što
        pišeš salonu. Termini se čuvaju zbog evidencije rada salona.
      </p>
      <p>Prava po Zakonu o zaštiti podataka o ličnosti ostvaruješ preko salona kod kojeg su podaci evidentirani.</p>
    </main>
  );
}
