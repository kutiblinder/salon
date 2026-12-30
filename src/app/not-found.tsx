import Link from 'next/link';

export const metadata = { title: 'Stranica ne postoji' };

export default function NotFound() {
  return (
    <main className="mx-auto max-w-md px-4 py-20">
      <h1 className="text-2xl font-semibold">Ova stranica ne postoji</h1>
      <p className="mt-3 text-neutral-700">Link je možda zastareo ili pogrešno ukucan.</p>
      <Link href="/" className="mt-6 inline-flex min-h-11 items-center rounded-md bg-neutral-900 px-4 font-medium text-white">
        Na početnu
      </Link>
    </main>
  );
}
