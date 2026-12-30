import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildJsonLd, clip, homeDescription, homeTitle, jsonLdHtml, pricesDescription, salonWithCity, uniqueServices } from './seo';
import type { SiteLocation, SiteOffer } from './types';

const salon = { name: 'Atelje', schemaType: 'HairSalon' as const, logo: null, status: 'published' as const };
const location = (id: string, city: string): SiteLocation => ({
  id,
  name: city,
  address: 'Glavna 1',
  city,
  phone: '+381 11 1',
  email: null,
  timezone: 'Europe/Belgrade',
  hours: [{ weekday: 0, opens: '09:00', closes: '17:00' }],
  special: { periods: [], openWeekdays: [0] },
});
const offer = (locationId: string, serviceId: string, price: string): SiteOffer => ({
  locationId,
  locationName: locationId,
  serviceId,
  name: `Usluga ${serviceId}`,
  description: null,
  price,
  currency: 'RSD',
  durationMin: 30,
});
type Node = Record<string, unknown> & { '@type': string; '@id': string };
const graph = (locations: SiteLocation[], offers: SiteOffer[] = [], extra = {}) =>
  buildJsonLd({ salon: { ...salon, ...extra }, origin: 'https://atelje.rs', locations, offers, coverId: '5' })['@graph'] as Node[];

describe('naslov i opis', () => {
  const zemun = [location('1', 'Zemun')];
  it('naslov: uneti za Google, pa naslov sa pocetne sa imenom salona, pa vrsta i grad', () => {
    assert.equal(homeTitle(salon, zemun, { 'seo.title': 'Moj naslov', 'home.hero_title': 'Frizer — Atelje' }), 'Moj naslov');
    assert.equal(homeTitle(salon, zemun, { 'home.hero_title': 'Frizer Zemun — Atelje' }), 'Frizer Zemun — Atelje');
    assert.equal(homeTitle(salon, zemun, { 'home.hero_title': 'Dobrodošli' }), 'Atelje · Frizerski salon, Zemun');
    assert.equal(homeTitle(salon, [], {}), 'Atelje · Frizerski salon');
  });
  it('opis bez unetih tekstova i dalje ima smisla', () => {
    assert.equal(homeDescription(salon, zemun, {}), 'Frizerski salon Atelje, Zemun. Zakažite termin online.');
  });
  it('grad se ne ponavlja ako je vec u nazivu', () => {
    assert.equal(salonWithCity({ name: 'Frizer Zemun' }, zemun), 'Frizer Zemun');
  });
  it('clip sece na celoj reci', () => {
    assert.equal(clip('jedan dva tri', 100), 'jedan dva tri');
    assert.equal(clip('jedan dva, tri cetiri', 14), 'jedan dva…');
  });
});

describe('uniqueServices', () => {
  it('jedna stavka po usluzi, najniza cena i "od" samo kad se razlikuju', () => {
    const list = uniqueServices([offer('1', 'a', '1800.00'), offer('2', 'a', '900.00'), offer('1', 'b', '500'), offer('2', 'b', '500.00')]);
    assert.deepEqual(list.map((s) => [s.serviceId, s.price, s.varies]), [
      ['a', '900.00', true],
      ['b', '500', false],
    ]);
    assert.match(pricesDescription('Atelje', [offer('1', 'a', '1800'), offer('2', 'a', '900')]), /od 900 din/);
  });
});

describe('buildJsonLd', () => {
  it('jedan objekat je sam salon, sa radnim vremenom i zakazivanjem', () => {
    const [node, ...rest] = graph([location('1', 'Zemun')], [offer('1', 'a', '1000'), offer('1', 'b', '3000')]);
    assert.equal(rest.length, 0);
    assert.equal(node['@type'], 'HairSalon');
    assert.equal(node.priceRange, '1.000 din – 3.000 din');
    assert.deepEqual((node.openingHoursSpecification as Node[])[0].dayOfWeek, 'https://schema.org/Monday');
    assert.ok(node.potentialAction);
  });
  it('vise objekata: organizacija i po jedan lokal sa svojom adresom', () => {
    const nodes = graph([location('1', 'Zemun'), location('2', 'Novi Beograd')]);
    assert.deepEqual(nodes.map((n) => n['@type']), ['Organization', 'HairSalon', 'HairSalon']);
    assert.equal(new Set(nodes.map((n) => n['@id'])).size, 3);
  });
  it('posebno radno vreme: zatvoreno je 00:00–00:00, a sati vaze samo radnim danima', () => {
    const base = { id: '1', includeClosedDays: false, note: null };
    const periods = [
      { ...base, from: '2027-01-07', to: '2027-01-07', hours: null },
      { ...base, from: '2027-08-01', to: '2027-08-31', hours: { start: '10:00', end: '14:00' } },
    ];
    const [node] = graph([{ ...location('1', 'Zemun'), special: { periods, openWeekdays: [0] } }]);
    const [closed, summer] = node.specialOpeningHoursSpecification as Node[];
    assert.deepEqual([closed.validFrom, closed.opens, closed.closes, closed.dayOfWeek], ['2027-01-07', '00:00', '00:00', undefined]);
    assert.deepEqual([summer.opens, summer.dayOfWeek], ['10:00', ['https://schema.org/Monday']]);
  });
  it('nacrt ne nudi zakazivanje', () => {
    assert.equal(graph([location('1', 'Zemun')], [], { status: 'draft' })[0].potentialAction, undefined);
  });
  it('naziv salona ne moze da zatvori skriptu', () => {
    const html = jsonLdHtml({ name: '</script><script>alert(1)</script>' });
    assert.ok(!html.includes('<'));
    assert.equal(JSON.parse(html).name, '</script><script>alert(1)</script>');
  });
});
