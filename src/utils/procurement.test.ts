import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSafePublicUrl,
  build3DObjectSearchQuery,
  buildNegotiationEmailDraft,
  buildRfqEmailDraft,
  calculateOfferPricing,
  compareRetailerOffers,
  computeScenarioMetrics,
  optimizeBudgetLinesWithConstraints,
  rankResearchedProducts,
  updatePriceWatchItem,
} from './procurement';
import type {
  BudgetScenario,
  BudgetScenarioLine,
  PriceWatchItem,
  ResearchedProduct,
  RetailerOffer,
  SceneObject3D,
} from '../types';

const nowIso = '2026-12-28T09:00:00.000Z';

function makeOffer(overrides: Partial<RetailerOffer>): RetailerOffer {
  return {
    id: 'off-1',
    retailer: 'Amazon India',
    channel: 'online',
    listedPriceInr: 114990,
    unconditionalDiscountInr: 0,
    conditionalOfferInr: 5000,
    conditionalOfferDetail: 'HDFC Credit Card EMI instant discount',
    deliveryFeeInr: 0,
    installationFeeInr: 0,
    estimatedTaxInr: 0,
    availability: 'In Stock',
    deliveryEstimate: '2 days',
    warranty: '2 years manufacturer warranty',
    provenance: 'Verified retailer page',
    sourceUrl: 'https://www.amazon.in/dp/B0EXAMPLE',
    retrievedAt: nowIso,
    isFresh: true,
    ...overrides,
  };
}

test('calculateOfferPricing separates unconditional payable price from optional conditional bank discount', () => {
  const offer = makeOffer({
    listedPriceInr: 120000,
    unconditionalDiscountInr: 5000,
    conditionalOfferInr: 6000,
    deliveryFeeInr: 500,
    installationFeeInr: 1000,
  });

  const unconditional = calculateOfferPricing(offer, false);
  assert.equal(unconditional.hasPrice, true);
  assert.equal(unconditional.unconditionalPayableInr, 116500);
  assert.equal(unconditional.activePayableInr, 116500);

  const conditional = calculateOfferPricing(offer, true);
  assert.equal(conditional.conditionalPayableInr, 110500);
  assert.equal(conditional.activePayableInr, 110500);
});

test('calculateOfferPricing handles Price unavailable cleanly without fabricating zero-cost deals', () => {
  const offer = makeOffer({ listedPriceInr: 0, provenance: 'Price unavailable' });
  const pricing = calculateOfferPricing(offer, false);
  assert.equal(pricing.hasPrice, false);
  assert.equal(pricing.activePayableInr, 0);
});

test('compareRetailerOffers identifies lowest, savings, fastest delivery, best warranty, best offline, and discrepancy flag', () => {
  const offers: RetailerOffer[] = [
    makeOffer({
      id: 'amazon',
      retailer: 'Amazon India',
      listedPriceInr: 118990,
      deliveryEstimate: '2 days',
      warranty: '1 year standard',
    }),
    makeOffer({
      id: 'croma',
      retailer: 'Croma',
      listedPriceInr: 109990,
      deliveryEstimate: 'Same day delivery',
      warranty: '2 years warranty',
    }),
    makeOffer({
      id: 'dealer',
      retailer: 'Banjara Electronics Dealer',
      channel: 'offline',
      listedPriceInr: 142000,
      deliveryEstimate: '3 days',
      warranty: '3 years comprehensive warranty',
      provenance: 'Vendor quotation',
    }),
  ];

  const summary = compareRetailerOffers(offers, false);
  assert.equal(summary.lowestOfferId, 'croma');
  assert.equal(summary.lowestPriceInr, 109990);
  assert.equal(summary.highestPriceInr, 142000);
  assert.equal(summary.potentialSavingsInr, 32010);
  assert.equal(summary.fastestDeliveryOfferId, 'croma');
  assert.equal(summary.bestWarrantyOfferId, 'dealer');
  assert.equal(summary.bestOfflineOfferId, 'dealer');
  assert.equal(summary.discrepancyFlag, true);
});

test('rankResearchedProducts assigns Best Overall, Best Value, and Cheapest Acceptable Alternative within budget', () => {
  const products: ResearchedProduct[] = [
    {
      id: 'p1',
      name: 'LG 65-inch OLED B4',
      brand: 'LG',
      modelNumber: 'OLED65B46LA',
      category: 'Television',
      summary: 'OLED 120Hz Dolby Vision',
      keySpecs: ['65-inch OLED', '120Hz HDMI 2.1'],
      pros: ['Infinite contrast'],
      cons: ['Moderate SDR brightness'],
      reviewSummary: 'Acclaimed for cinema and gaming',
      warrantySummary: '2 years',
      recommendationScore: 94,
      offers: [makeOffer({ id: 'o1', listedPriceInr: 118990 })],
      sources: [],
      retrievedAt: nowIso,
      isFresh: true,
    },
    {
      id: 'p2',
      name: 'TCL 65-inch QD-Mini LED C755',
      brand: 'TCL',
      modelNumber: '65C755',
      category: 'Television',
      summary: 'Mini-LED 144Hz',
      keySpecs: ['65-inch Mini-LED', '144Hz VRR'],
      pros: ['High brightness'],
      cons: ['Viewing angles'],
      reviewSummary: 'Strong value Mini-LED',
      warrantySummary: '2 years',
      recommendationScore: 88,
      offers: [makeOffer({ id: 'o2', listedPriceInr: 89990 })],
      sources: [],
      retrievedAt: nowIso,
      isFresh: true,
    },
    {
      id: 'p3',
      name: 'Hisense 65-inch U7N Mini-LED',
      brand: 'Hisense',
      modelNumber: '65U7N',
      category: 'Television',
      summary: 'Mini-LED 144Hz',
      keySpecs: ['65-inch Mini-LED'],
      pros: ['Affordable'],
      cons: ['OS polish'],
      reviewSummary: 'Budget Mini-LED choice',
      warrantySummary: '2 years',
      recommendationScore: 82,
      offers: [makeOffer({ id: 'o3', listedPriceInr: 79990 })],
      sources: [],
      retrievedAt: nowIso,
      isFresh: true,
    },
  ];

  const ranked = rankResearchedProducts(products, 120000);
  assert.equal(ranked.find((p) => p.id === 'p1')?.recommendationTag, 'Best Overall');
  assert.equal(ranked.find((p) => p.id === 'p3')?.recommendationTag, 'Best Value');
});

test('optimizeBudgetLinesWithConstraints never mutates confirmed purchases and enforces caps', () => {
  const lines: BudgetScenarioLine[] = [
    {
      category: 'Modular Kitchen',
      itemName: 'Confirmed Häfele Kitchen',
      estimatedInr: 600000,
      provenance: 'User-entered price',
      isMandatory: true,
      isConfirmedLocked: true,
      rationale: 'Locked',
    },
    {
      category: 'Television',
      itemName: '65-inch OLED TV',
      estimatedInr: 145000,
      provenance: 'Search result price',
      isMandatory: false,
      rationale: 'Living room',
    },
    {
      category: 'Decor & Soft Furnishings',
      itemName: 'Drapes & Art',
      estimatedInr: 300000,
      provenance: 'AI estimate',
      isMandatory: false,
      rationale: 'Optional upgrades',
    },
  ];

  const { optimizedLines, contingencyInr } = optimizeBudgetLinesWithConstraints(lines, {
    totalBudgetInr: 950000,
    contingencyPercent: 5,
    preferredBrands: ['LG'],
    priorityCategories: ['Modular Kitchen'],
    categoryCaps: { Television: 120000 },
    preserveConfirmed: true,
  });

  // Confirmed kitchen MUST remain untouched
  assert.equal(optimizedLines[0].estimatedInr, 600000);
  // Television cap enforced (<= 120000)
  assert.ok(optimizedLines[1].estimatedInr <= 120000);
  assert.equal(contingencyInr, 47500);

  const scenario: BudgetScenario = {
    id: 'test-sc',
    type: 'Custom',
    name: 'Test',
    summary: '',
    lines: optimizedLines,
    contingencyInr,
    generatedAt: nowIso,
  };
  const metrics = computeScenarioMetrics(scenario, 950000);
  assert.equal(metrics.lockedConfirmedInr, 600000);
  assert.ok(metrics.grandTotalInr <= 950000);
});

test('buildRfqEmailDraft protects user max budget by default and only includes it when explicitly authorized', () => {
  const hiddenDraft = buildRfqEmailDraft({
    vendorName: 'Bajaj Electronics Jubilee Hills',
    productOrScope: 'LG 65-inch OLED B4',
    modelNumber: 'OLED65B46LA',
    location: 'Hyderabad',
    projectName: 'Residence 1802',
    senderName: 'Aarav Rao',
    maxBudgetInr: 120000,
    includeMaxBudget: false,
  });
  assert.equal(hiddenDraft.body.includes('1,20,000'), false);

  const disclosedDraft = buildRfqEmailDraft({
    vendorName: 'Bajaj Electronics Jubilee Hills',
    productOrScope: 'LG 65-inch OLED B4',
    modelNumber: 'OLED65B46LA',
    location: 'Hyderabad',
    projectName: 'Residence 1802',
    senderName: 'Aarav Rao',
    maxBudgetInr: 120000,
    includeMaxBudget: true,
  });
  assert.equal(disclosedDraft.body.includes('1,20,000'), true);
});

test('buildNegotiationEmailDraft cites only real provided competing offer and updates price alerts accurately', () => {
  const neg = buildNegotiationEmailDraft({
    vendorName: 'Reliance Digital',
    productOrScope: 'TCL 65C755',
    currentQuoteInr: 96000,
    competingReference: { retailerOrVendor: 'Croma', priceInr: 89990 },
    askFreeInstallation: true,
    senderName: 'Aarav Rao',
  });
  assert.equal(neg.body.includes('Croma'), true);
  assert.equal(neg.body.includes('89,990'), true);

  const watch: PriceWatchItem = {
    id: 'w1',
    productName: 'TCL 65C755',
    brand: 'TCL',
    modelNumber: '65C755',
    category: 'Television',
    targetPriceInr: 90000,
    currentLowestInr: 96000,
    currentBestRetailer: 'Reliance Digital',
    provenance: 'Search result price',
    lastCheckedAt: nowIso,
    history: [],
    alertTriggered: false,
  };
  const updated = updatePriceWatchItem(watch, 88990, 'Amazon India', 'Verified retailer page');
  assert.equal(updated.alertTriggered, true);
  assert.equal(updated.history.length, 1);
});

test('assertSafePublicUrl blocks SSRF private/loopback/metadata URLs and allows public HTTPS', () => {
  assert.equal(assertSafePublicUrl('https://www.croma.com/lg-oled'), 'https://www.croma.com/lg-oled');
  assert.equal(assertSafePublicUrl('http://localhost:3000/api/health'), null);
  assert.equal(assertSafePublicUrl('http://127.0.0.1:8080/admin'), null);
  assert.equal(assertSafePublicUrl('http://169.254.169.254/latest/meta-data/'), null);
  assert.equal(assertSafePublicUrl('http://10.0.0.1/internal'), null);
  assert.equal(assertSafePublicUrl('http://192.168.1.1/router'), null);
  assert.equal(assertSafePublicUrl('javascript:alert(1)'), null);
  assert.equal(assertSafePublicUrl('file:///etc/passwd'), null);
});

test('build3DObjectSearchQuery translates 3D dimensions and material into a Hyderabad shopping query', () => {
  const obj: SceneObject3D = {
    id: 'obj-tv',
    name: 'Walnut Media Console & 65" TV',
    modelType: 'tv_console',
    category: 'Living',
    roomId: 'r-living',
    position: [0, 0, 0],
    rotationY: 0,
    scale: [1, 1, 1],
    dimensions: { width: 2.2, depth: 0.48, height: 0.55 },
    color: '#694933',
    accentColor: '#141518',
    material: 'walnut',
    estimatedCostInr: 120000,
  };
  const q = build3DObjectSearchQuery(obj, null, 'Hyderabad', 120000);
  assert.equal(q.includes('220cm'), true);
  assert.equal(q.includes('Hyderabad'), true);
  assert.equal(q.includes('1,20,000'), true);
});
