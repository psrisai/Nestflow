import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeAndRankPriceCompare } from './priceCompare';

test('normalizeAndRankPriceCompare calculates lowest, spread, savings, and respects lowest_price priority', () => {
  const report = normalizeAndRankPriceCompare({
    query: '65-inch Mini-LED TV',
    city: 'Hyderabad',
    maxBudgetInr: 120000,
    priority: 'lowest_price',
    manualUrls: [],
    searchedAt: '2026-12-28T10:00:00.000Z',
    sources: [{ title: 'Croma', url: 'https://www.croma.com/example' }],
    raw: {
      querySummary: 'Compared 3 Indian listings for 65-inch Mini-LED TV.',
      bestPickRetailer: 'Croma',
      verdictHeadline: 'Croma offers strong store warranty.',
      offers: [
        {
          productName: 'TCL 65Q7C Mini-LED',
          brand: 'TCL',
          modelNumber: '65Q7C',
          retailer: 'Croma',
          channel: 'Offline',
          listedPriceInr: 114990,
          mrpInr: 169990,
          shippingInr: 0,
          warranty: '2 years',
          deliveryEstimate: '2 days',
          sourceUrl: 'https://www.croma.com/tcl-65q7c',
        },
        {
          productName: 'TCL 65Q7C Mini-LED',
          brand: 'TCL',
          modelNumber: '65Q7C',
          retailer: 'Amazon India',
          channel: 'Online',
          listedPriceInr: 104990,
          mrpInr: 169990,
          shippingInr: 500,
          warranty: '2 years',
          deliveryEstimate: '3 days',
          sourceUrl: 'https://www.amazon.in/dp/B000000',
        },
        {
          productName: 'TCL 65Q7C Mini-LED',
          brand: 'TCL',
          modelNumber: '65Q7C',
          retailer: 'Reliance Digital',
          channel: 'Offline',
          listedPriceInr: 129990,
          mrpInr: 169990,
          shippingInr: 0,
          warranty: '1 year',
          deliveryEstimate: 'Same day',
          sourceUrl: 'https://www.reliancedigital.in/tcl',
        },
      ],
    },
  });

  assert.equal(report.metrics.lowestPriceInr, 105490);
  assert.equal(report.metrics.highestPriceInr, 129990);
  assert.equal(report.metrics.maxSpreadInr, 24500);
  assert.equal(report.bestPick.retailer, 'Amazon India');
  assert.equal(report.bestPick.effectivePriceInr, 105490);
  assert.equal(report.bestPick.savingsVsHighestInr, 24500);
  assert.equal(report.offers[0].isBestPick, true);
  assert.equal(report.offers[0].isLowestPrice, true);
  assert.equal(report.offers[0].withinBudget, true);
  const overBudgetOffer = report.offers.find((o) => o.retailer === 'Reliance Digital');
  assert.equal(overBudgetOffer?.withinBudget, false);
});

test('normalizeAndRankPriceCompare strips unsafe URLs and keeps unpriced offers honest', () => {
  const report = normalizeAndRankPriceCompare({
    query: 'Custom modular kitchen Hyderabad',
    city: 'Hyderabad',
    maxBudgetInr: 400000,
    priority: 'best_value',
    manualUrls: [],
    searchedAt: '2026-12-28T10:00:00.000Z',
    sources: [],
    raw: {
      offers: [
        {
          productName: 'Livspace L-Shape Kitchen',
          retailer: 'Livspace Hyderabad',
          channel: 'Offline',
          listedPriceInr: null,
          sourceUrl: 'javascript:alert(1)',
        },
        {
          productName: 'IKEA METOD 10ft Kitchen',
          retailer: 'IKEA Hyderabad',
          channel: 'Official Store',
          listedPriceInr: 295000,
          warranty: '25 years',
          sourceUrl: 'https://www.ikea.com/in/en/p/metod',
        },
      ],
    },
  });

  assert.equal(report.bestPick.retailer, 'IKEA Hyderabad');
  const unpriced = report.offers.find((o) => o.retailer === 'Livspace Hyderabad');
  assert.equal(unpriced?.provenance, 'Price unavailable');
  assert.equal(unpriced?.sourceUrl, undefined);
  assert.equal(unpriced?.effectivePriceInr, null);
});
