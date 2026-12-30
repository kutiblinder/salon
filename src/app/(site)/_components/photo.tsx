import type { SiteGalleryItem } from '@/lib/site/types';

/** Slika iz galerije: telefon skida manju verziju, a mesto je zauzeto pre ucitavanja (width/height). */
export function Photo({
  item,
  sizes,
  className,
  priority = false,
}: {
  item: SiteGalleryItem;
  sizes: string;
  className?: string;
  priority?: boolean;
}) {
  const src = `/api/media/${item.mediaId}`;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      srcSet={`${src}?size=s 480w, ${src}?size=m 960w${item.width && item.width > 960 ? `, ${src} ${item.width}w` : ''}`}
      sizes={sizes}
      width={item.width ?? undefined}
      height={item.height ?? undefined}
      alt={item.altText ?? ''}
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : undefined}
      className={className}
    />
  );
}
