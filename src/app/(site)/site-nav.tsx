'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV = [
  { href: '/cenovnik', label: 'Cenovnik' },
  { href: '/galerija', label: 'Galerija' },
  { href: '/o-nama', label: 'O nama' },
  { href: '/kontakt', label: 'Kontakt' },
];

export function SiteNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Glavni meni" className="flex justify-between gap-1 text-[0.95rem] sm:justify-start sm:gap-5">
      {NAV.map((item) => {
        const active = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={`inline-flex min-h-11 items-center border-b-2 px-1 ${
              active ? 'border-(--salon-primary) font-semibold' : 'border-transparent hover:border-(--site-line)'
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Na telefonu su poziv i zakazivanje uvek pod palcem. Tu gde se vec zakazuje ili prijavljuje, smetali bi. */
const BAR_PATHS = new Set(['/', '/cenovnik', '/galerija', '/o-nama', '/kontakt']);

export function MobileBar({ phone }: { phone: string | null }) {
  if (!BAR_PATHS.has(usePathname())) return null;
  return (
    <div className="sticky bottom-0 z-10 flex gap-2 border-t border-(--site-line) bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:hidden">
      {phone ? (
        <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="site-btn-outline">
          Pozovi
        </a>
      ) : (
        <Link href="/kontakt" className="site-btn-outline">
          Kontakt
        </Link>
      )}
      <Link href="/zakazivanje" className="site-btn flex-1">
        Zakaži termin
      </Link>
    </div>
  );
}
