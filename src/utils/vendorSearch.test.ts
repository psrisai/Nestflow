import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deduplicateSources,
  extractGroundedJson,
  normalizeSearchedVendors,
  normalizeWebQuotation,
  sanitizeHttpUrl,
} from './vendorSearch.ts';

test('sanitizeHttpUrl allows http/https and rejects javascript/data protocols', () => {
  assert.equal(sanitizeHttpUrl('https://www.wedmegood.com/vendors/hyderabad'), 'https://www.wedmegood.com/vendors/hyderabad');
  assert.equal(sanitizeHttpUrl('http://example.in/quotes'), 'http://example.in/quotes');
  assert.equal(sanitizeHttpUrl('javascript:alert(1)'), undefined);
  assert.equal(sanitizeHttpUrl('data:text/html,<script>'), undefined);
  assert.equal(sanitizeHttpUrl('not-a-url'), undefined);
});

test('extractGroundedJson parses direct JSON, markdown fences, and prose-wrapped JSON', () => {
  assert.deepEqual(extractGroundedJson('{"ok":true}'), { ok: true });
  assert.deepEqual(
    extractGroundedJson('Here are the results:\n```json\n{"vendors":[{"name":"Test Studio"}]}\n```\nHope this helps!'),
    { vendors: [{ name: 'Test Studio' }] }
  );
  assert.deepEqual(
    extractGroundedJson('Summary text {"subtotalInr": 120000, "taxInr": 21600} trailing notes'),
    { subtotalInr: 120000, taxInr: 21600 }
  );
  assert.equal(extractGroundedJson('No JSON here at all'), null);
});

test('deduplicateSources filters unsafe links and deduplicates URLs', () => {
  const result = deduplicateSources([
    { url: 'https://wedmegood.com/a', title: 'WedMeGood' },
    { url: 'https://wedmegood.com/a', title: 'Duplicate' },
    { url: 'javascript:void(0)', title: 'Bad' },
    { url: 'https://justdial.com/hyderabad', title: '' },
  ]);
  assert.equal(result.length, 2);
  assert.equal(result[0].title, 'WedMeGood');
  assert.equal(result[1].title, 'justdial.com');
});

test('normalizeSearchedVendors creates safe live vendor objects with web metadata', () => {
  const sources = [{ url: 'https://example.in/listing', title: 'Example Listing' }];
  const vendors = normalizeSearchedVendors(
    [
      {
        name: 'Deccan Decor Studio',
        category: 'Decoration',
        area: 'Banjara Hills',
        startingPriceInr: 145000,
        packageName: 'Floral Mandap & Stage',
        rating: 4.8,
        services: ['Floral Arch', 'Lighting'],
        sourceUrl: 'https://example.in/deccan',
      },
      {
        name: '', // invalid empty name should be skipped
      },
    ],
    'Hyderabad',
    'Decoration',
    sources
  );

  assert.equal(vendors.length, 1);
  assert.equal(vendors[0].isDemo, false);
  assert.equal(vendors[0].dataSource, 'google_search');
  assert.equal(vendors[0].priceBasis, 'Web Listed');
  assert.equal(vendors[0].sourceUrl, 'https://example.in/deccan');
});

test('normalizeWebQuotation calculates subtotal/GST fallback and preserves grounded sources', () => {
  const quote = normalizeWebQuotation(
    {
      vendorName: 'Hyderabad Banquets Co',
      lineItems: [
        { description: 'Venue Rental', quantity: '1 Day', amountInr: 200000 },
        { description: 'Catering (100 plates)', quantity: '100', amountInr: 150000 },
      ],
    },
    'Fallback',
    [{ url: 'https://example.in/venue', title: 'Venue Page' }]
  );

  assert.equal(quote.vendorName, 'Hyderabad Banquets Co');
  assert.equal(quote.subtotalInr, 350000);
  assert.equal(quote.taxInr, 63000);
  assert.equal(quote.totalInr, 413000);
  assert.equal(quote.isWebGrounded, true);
  assert.equal(quote.sources?.length, 1);
});
