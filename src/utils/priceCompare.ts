import type { GroundedSource, PriceProvenanceLabel } from '../types';
import { assertSafePublicUrl, normalizeProvenanceLabel } from './procurement';

export type PriceComparePriority =
  | 'best_value'
  | 'lowest_price'
  | 'quality_warranty'
  | 'fastest_delivery';

export interface ComparedPriceOffer {
  id: string;
  productName: string;
  brand: string;
  modelNumber: string;
  retailer: string;
  channel: 'Online' | 'Offline' | 'Official Store';
  listedPriceInr: number | null;
  mrpInr: number | null;
  shippingInr: number;
  effectivePriceInr: number | null;
  warranty: string;
  deliveryEstimate: string;
  availability: string;
  bankOfferNote?: string;
  provenance: PriceProvenanceLabel;
  sourceUrl?: string;
  isBestPick: boolean;
  isLowestPrice: boolean;
  withinBudget: boolean | null;
}

export interface BestPickSummary {
  productName: string;
  brand: string;
  modelNumber: string;
  retailer: string;
  effectivePriceInr: number | null;
  mrpInr: number | null;
  savingsVsHighestInr: number;
  savingsVsAverageInr: number;
  verdictHeadline: string;
  whyBest: string[];
  tradeoffs: string[];
  sourceUrl?: string;
  provenance: PriceProvenanceLabel;
}

export interface PriceCompareAlternative {
  label: string;
  productName: string;
  retailer: string;
  effectivePriceInr: number | null;
  reason: string;
  sourceUrl?: string;
}

export interface PriceCompareReport {
  id: string;
  query: string;
  city: string;
  maxBudgetInr: number | null;
  priority: PriceComparePriority;
  manualUrls: string[];
  searchedAt: string;
  querySummary: string;
  bestPick: BestPickSummary;
  cheaperAlternative: PriceCompareAlternative | null;
  offers: ComparedPriceOffer[];
  metrics: {
    pricedCount: number;
    lowestPriceInr: number | null;
    highestPriceInr: number | null;
    averagePriceInr: number | null;
    maxSpreadInr: number;
  };
  buyingAdvice: string[];
  sources: GroundedSource[];
}

export interface RawCompareOfferInput {
  productName?: string;
  brand?: string;
  modelNumber?: string;
  retailer?: string;
  channel?: string;
  listedPriceInr?: number | null;
  mrpInr?: number | null;
  shippingInr?: number | null;
  warranty?: string;
  deliveryEstimate?: string;
  availability?: string;
  bankOfferNote?: string;
  provenance?: string;
  sourceUrl?: string;
  isRecommended?: boolean;
}

export interface RawCompareResponseInput {
  querySummary?: string;
  bestPickRetailer?: string;
  bestPickModel?: string;
  verdictHeadline?: string;
  whyBest?: string[];
  tradeoffs?: string[];
  cheaperAlternative?: {
    productName?: string;
    retailer?: string;
    effectivePriceInr?: number | null;
    reason?: string;
    sourceUrl?: string;
  } | null;
  offers?: RawCompareOfferInput[];
  buyingAdvice?: string[];
}

function safePublicHref(url?: string): string | undefined {
  if (!url) return undefined;
  return assertSafePublicUrl(url) ?? undefined;
}

function normalizeProvenance(raw?: string, hasPrice?: boolean): PriceProvenanceLabel {
  if (!hasPrice) return 'Price unavailable';
  return normalizeProvenanceLabel(raw, 'Search result price');
}

function normalizeChannel(raw?: string): 'Online' | 'Offline' | 'Official Store' {
  const s = (raw || '').toLowerCase();
  if (s.includes('official') || s.includes('brand')) return 'Official Store';
  if (s.includes('offline') || s.includes('store') || s.includes('dealer')) return 'Offline';
  return 'Online';
}

function extractWarrantyYears(warranty: string): number {
  const match = /(\d+)\s*(?:yr|year)/i.exec(warranty || '');
  return match ? Number(match[1]) : 1;
}

function extractDeliveryDays(delivery: string): number {
  const lower = (delivery || '').toLowerCase();
  if (lower.includes('same day') || lower.includes('pickup') || lower.includes('today')) return 0;
  const match = /(\d+)\s*(?:day|d\b)/i.exec(lower);
  return match ? Number(match[1]) : 5;
}

/**
 * Deterministically computes effective INR prices, spread/savings math,
 * budget compliance, and selects the verified Best Pick aligned with the user's priority.
 */
export function normalizeAndRankPriceCompare(params: {
  query: string;
  city: string;
  maxBudgetInr: number | null;
  priority: PriceComparePriority;
  manualUrls: string[];
  searchedAt: string;
  raw: RawCompareResponseInput;
  sources: GroundedSource[];
}): PriceCompareReport {
  const { query, city, maxBudgetInr, priority, manualUrls, searchedAt, raw, sources } = params;

  const cleanedOffers: ComparedPriceOffer[] = (raw.offers || [])
    .filter((o) => Boolean(o.retailer?.trim() || o.productName?.trim()))
    .map((o, idx) => {
      const listed =
        typeof o.listedPriceInr === 'number' && Number.isFinite(o.listedPriceInr) && o.listedPriceInr > 0
          ? Math.round(o.listedPriceInr)
          : null;
      const shipping =
        typeof o.shippingInr === 'number' && Number.isFinite(o.shippingInr) && o.shippingInr >= 0
          ? Math.round(o.shippingInr)
          : 0;
      const effective = listed !== null ? listed + shipping : null;
      const mrp =
        typeof o.mrpInr === 'number' && Number.isFinite(o.mrpInr) && o.mrpInr > (listed ?? 0)
          ? Math.round(o.mrpInr)
          : null;
      const withinBudget =
        maxBudgetInr && maxBudgetInr > 0 && effective !== null
          ? effective <= maxBudgetInr
          : null;

      return {
        id: `cmp-${idx + 1}-${(o.retailer || 'offer').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        productName: (o.productName || query).trim(),
        brand: (o.brand || '').trim(),
        modelNumber: (o.modelNumber || 'Verify exact model').trim(),
        retailer: (o.retailer || 'Indian Retailer').trim(),
        channel: normalizeChannel(o.channel),
        listedPriceInr: listed,
        mrpInr: mrp,
        shippingInr: shipping,
        effectivePriceInr: effective,
        warranty: (o.warranty || 'Standard manufacturer warranty').trim(),
        deliveryEstimate: (o.deliveryEstimate || 'Check pin-code delivery').trim(),
        availability: (o.availability || (effective !== null ? 'In Stock' : 'Check availability')).trim(),
        bankOfferNote: o.bankOfferNote?.trim() || undefined,
        provenance: normalizeProvenance(o.provenance, effective !== null),
        sourceUrl: safePublicHref(o.sourceUrl),
        isBestPick: false,
        isLowestPrice: false,
        withinBudget,
      };
    });

  // Sort deterministically: priced offers first, ordered by priority, then unpriced offers
  const priced = cleanedOffers.filter((o) => o.effectivePriceInr !== null);
  const prices = priced.map((o) => o.effectivePriceInr as number);
  const lowestPriceInr = prices.length > 0 ? Math.min(...prices) : null;
  const highestPriceInr = prices.length > 0 ? Math.max(...prices) : null;
  const averagePriceInr =
    prices.length > 0 ? Math.round(prices.reduce((acc, n) => acc + n, 0) / prices.length) : null;
  const maxSpreadInr =
    lowestPriceInr !== null && highestPriceInr !== null ? highestPriceInr - lowestPriceInr : 0;

  function scoreOffer(o: ComparedPriceOffer): number {
    if (o.effectivePriceInr === null) return -1000;
    const price = o.effectivePriceInr;
    const priceRatio = lowestPriceInr ? lowestPriceInr / price : 1; // 1.0 = cheapest
    const budgetBonus = o.withinBudget === true ? 30 : o.withinBudget === false ? -40 : 0;
    const verifiedBonus = o.sourceUrl ? 10 : 0;
    const warrantyScore = Math.min(extractWarrantyYears(o.warranty), 5) * 6;
    const deliveryScore = Math.max(0, 10 - extractDeliveryDays(o.deliveryEstimate)) * 2.5;
    const officialBonus = o.channel === 'Official Store' ? 8 : o.channel === 'Offline' ? 5 : 0;

    // Give small boost if Gemini explicitly picked this retailer/model
    const aiMatchBonus =
      (raw.bestPickRetailer &&
        o.retailer.toLowerCase().includes(raw.bestPickRetailer.toLowerCase())) ||
      (raw.bestPickModel &&
        o.modelNumber.toLowerCase().includes(raw.bestPickModel.toLowerCase()))
        ? 18
        : 0;

    if (priority === 'lowest_price') {
      return priceRatio * 100 + budgetBonus + verifiedBonus;
    }
    if (priority === 'quality_warranty') {
      return priceRatio * 45 + warrantyScore * 2 + officialBonus + budgetBonus + aiMatchBonus + verifiedBonus;
    }
    if (priority === 'fastest_delivery') {
      return priceRatio * 45 + deliveryScore * 2 + officialBonus + budgetBonus + aiMatchBonus + verifiedBonus;
    }
    // best_value (default)
    return priceRatio * 65 + warrantyScore + deliveryScore * 0.6 + budgetBonus + aiMatchBonus + verifiedBonus;
  }

  const sorted = [...cleanedOffers].sort((a, b) => scoreOffer(b) - scoreOffer(a));

  if (sorted.length > 0) {
    sorted[0].isBestPick = true;
  }
  if (lowestPriceInr !== null) {
    const cheapest = sorted.find((o) => o.effectivePriceInr === lowestPriceInr);
    if (cheapest) cheapest.isLowestPrice = true;
  }

  const winner = sorted[0];
  const winnerPrice = winner?.effectivePriceInr ?? null;
  const savingsVsHighestInr =
    winnerPrice !== null && highestPriceInr !== null && highestPriceInr > winnerPrice
      ? highestPriceInr - winnerPrice
      : 0;
  const savingsVsAverageInr =
    winnerPrice !== null && averagePriceInr !== null && averagePriceInr > winnerPrice
      ? averagePriceInr - winnerPrice
      : 0;

  const defaultWhyBest: string[] = [];
  if (winner) {
    if (winner.isLowestPrice && winnerPrice !== null) {
      defaultWhyBest.push(`Lowest verified effective price across compared retailers.`);
    }
    if (savingsVsHighestInr > 0) {
      defaultWhyBest.push(
        `Saves ₹${savingsVsHighestInr.toLocaleString('en-IN')} compared to the highest listing found.`
      );
    }
    if (winner.warranty) {
      defaultWhyBest.push(`Warranty & fulfillment: ${winner.warranty} (${winner.deliveryEstimate}).`);
    }
  }

  const bestPick: BestPickSummary = {
    productName: winner?.productName || query,
    brand: winner?.brand || '',
    modelNumber: winner?.modelNumber || raw.bestPickModel || 'Verify exact SKU',
    retailer: winner?.retailer || raw.bestPickRetailer || 'Check verified sources',
    effectivePriceInr: winnerPrice,
    mrpInr: winner?.mrpInr ?? null,
    savingsVsHighestInr,
    savingsVsAverageInr,
    verdictHeadline:
      raw.verdictHeadline?.trim() ||
      (winner
        ? `${winner.productName} at ${winner.retailer} is the top match for your priority.`
        : 'Live search completed — review available sources below.'),
    whyBest:
      Array.isArray(raw.whyBest) && raw.whyBest.filter(Boolean).length > 0
        ? raw.whyBest.filter(Boolean).slice(0, 4)
        : defaultWhyBest,
    tradeoffs: Array.isArray(raw.tradeoffs) ? raw.tradeoffs.filter(Boolean).slice(0, 3) : [],
    sourceUrl: winner?.sourceUrl,
    provenance: winner?.provenance || 'Price unavailable',
  };

  let cheaperAlternative: PriceCompareAlternative | null = null;
  if (raw.cheaperAlternative?.productName && raw.cheaperAlternative?.retailer) {
    cheaperAlternative = {
      label: 'Budget Alternative',
      productName: raw.cheaperAlternative.productName.trim(),
      retailer: raw.cheaperAlternative.retailer.trim(),
      effectivePriceInr:
        typeof raw.cheaperAlternative.effectivePriceInr === 'number' &&
        raw.cheaperAlternative.effectivePriceInr > 0
          ? Math.round(raw.cheaperAlternative.effectivePriceInr)
          : null,
      reason: (raw.cheaperAlternative.reason || 'Lower-cost option with solid core value.').trim(),
      sourceUrl: safePublicHref(raw.cheaperAlternative.sourceUrl),
    };
  } else if (
    lowestPriceInr !== null &&
    winnerPrice !== null &&
    lowestPriceInr < winnerPrice
  ) {
    const cheapest = sorted.find((o) => o.effectivePriceInr === lowestPriceInr);
    if (cheapest) {
      cheaperAlternative = {
        label: 'Lowest-Price Option',
        productName: cheapest.productName,
        retailer: cheapest.retailer,
        effectivePriceInr: cheapest.effectivePriceInr,
        reason: `Saves an extra ₹${(winnerPrice - lowestPriceInr).toLocaleString('en-IN')} upfront compared to the Best Pick.`,
        sourceUrl: cheapest.sourceUrl,
      };
    }
  }

  return {
    id: `pc-${Date.now()}`,
    query,
    city,
    maxBudgetInr: maxBudgetInr && maxBudgetInr > 0 ? Math.round(maxBudgetInr) : null,
    priority,
    manualUrls,
    searchedAt,
    querySummary:
      raw.querySummary?.trim() ||
      `Compared ${sorted.length} live Indian market listings for "${query}" in ${city}.`,
    bestPick,
    cheaperAlternative,
    offers: sorted,
    metrics: {
      pricedCount: priced.length,
      lowestPriceInr,
      highestPriceInr,
      averagePriceInr,
      maxSpreadInr,
    },
    buyingAdvice: Array.isArray(raw.buyingAdvice)
      ? raw.buyingAdvice.filter(Boolean).slice(0, 4)
      : [],
    sources,
  };
}
