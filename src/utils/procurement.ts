import type {
  BudgetConstraintConfig,
  BudgetItem,
  BudgetScenario,
  BudgetScenarioLine,
  PriceProvenanceLabel,
  PriceWatchItem,
  Project,
  QuotationRequestRecord,
  QuotationStatus,
  ResearchedProduct,
  RetailerOffer,
  RoomSpec,
  SceneObject3D,
} from '../types';
import { formatInr } from './calculations';

export const INDIAN_RETAILER_REGISTRY = [
  { id: 'amazon_in', name: 'Amazon India', domain: 'amazon.in', channel: 'online' as const },
  { id: 'flipkart', name: 'Flipkart', domain: 'flipkart.com', channel: 'online' as const },
  { id: 'croma', name: 'Croma', domain: 'croma.com', channel: 'online' as const },
  { id: 'reliance_digital', name: 'Reliance Digital', domain: 'reliancedigital.in', channel: 'online' as const },
  { id: 'vijay_sales', name: 'Vijay Sales', domain: 'vijaysales.com', channel: 'online' as const },
  { id: 'tata_cliq', name: 'Tata CLiQ', domain: 'tatacliq.com', channel: 'online' as const },
  { id: 'ikea_in', name: 'IKEA India', domain: 'ikea.com', channel: 'online' as const },
  { id: 'home_centre', name: 'Home Centre', domain: 'homecentre.in', channel: 'online' as const },
  { id: 'pepperfry', name: 'Pepperfry', domain: 'pepperfry.com', channel: 'online' as const },
  { id: 'urban_ladder', name: 'Urban Ladder', domain: 'urbanladder.com', channel: 'online' as const },
] as const;

export const QUOTATION_STATUS_FLOW: QuotationStatus[] = [
  'Vendor discovered',
  'Price unavailable',
  'Quotation drafted',
  'Awaiting approval',
  'Quotation requested',
  'Awaiting response',
  'Quotation received',
  'Negotiation requested',
  'Revised quotation received',
  'Accepted',
  'Rejected',
  'Expired',
];

export const VALID_PROVENANCE_LABELS: PriceProvenanceLabel[] = [
  'Verified retailer page',
  'Search result price',
  'Vendor quotation',
  'User-entered price',
  'AI estimate',
  'Demonstration data',
  'Price unavailable',
  'Verification required',
];

export interface OfferPricingSummary {
  hasPrice: boolean;
  listedPriceInr: number;
  unconditionalPayableInr: number;
  conditionalPayableInr: number;
  activePayableInr: number;
  unconditionalDiscountInr: number;
  conditionalOfferInr: number;
  extraChargesInr: number;
}

/**
 * Deterministic payable price calculation:
 * - Unconditional payable = listed - unconditionalDiscount + delivery + installation + tax
 * - Conditional payable = unconditionalPayable - conditionalOffer (ONLY when user opts in)
 */
export function calculateOfferPricing(
  offer: RetailerOffer,
  applyConditionalOffers = false
): OfferPricingSummary {
  const listed = Math.max(0, Math.round(Number(offer.listedPriceInr) || 0));
  if (listed <= 0 || offer.provenance === 'Price unavailable') {
    return {
      hasPrice: false,
      listedPriceInr: 0,
      unconditionalPayableInr: 0,
      conditionalPayableInr: 0,
      activePayableInr: 0,
      unconditionalDiscountInr: 0,
      conditionalOfferInr: 0,
      extraChargesInr: 0,
    };
  }

  const unconditionalDiscount = Math.min(
    listed,
    Math.max(0, Math.round(Number(offer.unconditionalDiscountInr) || 0))
  );
  const conditionalOffer = Math.max(0, Math.round(Number(offer.conditionalOfferInr) || 0));
  const delivery = Math.max(0, Math.round(Number(offer.deliveryFeeInr) || 0));
  const installation = Math.max(0, Math.round(Number(offer.installationFeeInr) || 0));
  const tax = Math.max(0, Math.round(Number(offer.estimatedTaxInr) || 0));
  const extraCharges = delivery + installation + tax;

  const unconditionalPayable = Math.max(0, listed - unconditionalDiscount + extraCharges);
  const conditionalPayable = Math.max(0, unconditionalPayable - conditionalOffer);
  const activePayable = applyConditionalOffers ? conditionalPayable : unconditionalPayable;

  return {
    hasPrice: true,
    listedPriceInr: listed,
    unconditionalPayableInr: unconditionalPayable,
    conditionalPayableInr: conditionalPayable,
    activePayableInr: activePayable,
    unconditionalDiscountInr: unconditionalDiscount,
    conditionalOfferInr: conditionalOffer,
    extraChargesInr: extraCharges,
  };
}

export interface OfferComparisonSummary {
  lowestOfferId: string | null;
  lowestPriceInr: number;
  highestPriceInr: number;
  potentialSavingsInr: number;
  bestOverallOfferId: string | null;
  fastestDeliveryOfferId: string | null;
  bestWarrantyOfferId: string | null;
  bestOfflineOfferId: string | null;
  discrepancyFlag: boolean;
  discrepancyNote: string | null;
}

function parseDeliveryDays(estimate?: string): number {
  if (!estimate) return 999;
  const lower = estimate.toLowerCase();
  if (lower.includes('same day')) return 0;
  if (lower.includes('next day') || lower.includes('tomorrow') || lower.includes('24 hr')) return 1;
  const match = /(\d+)/.exec(lower);
  if (match) {
    const n = Number(match[1]);
    if (lower.includes('week')) return n * 7;
    return n;
  }
  return 999;
}

function parseWarrantyMonths(warranty?: string): number {
  if (!warranty) return 0;
  const lower = warranty.toLowerCase();
  const yr = /(\d+(?:\.\d+)?)\s*(?:yr|year)/.exec(lower);
  if (yr) return Math.round(Number(yr[1]) * 12);
  const mo = /(\d+)\s*(?:mo|month)/.exec(lower);
  if (mo) return Number(mo[1]);
  return 0;
}

/**
 * Deterministic multi-retailer comparison and highlight selector.
 */
export function compareRetailerOffers(
  offers: RetailerOffer[],
  applyConditionalOffers = false
): OfferComparisonSummary {
  const priced = offers
    .map((offer) => ({
      offer,
      pricing: calculateOfferPricing(offer, applyConditionalOffers),
    }))
    .filter((entry) => entry.pricing.hasPrice && entry.pricing.activePayableInr > 0);

  if (priced.length === 0) {
    return {
      lowestOfferId: null,
      lowestPriceInr: 0,
      highestPriceInr: 0,
      potentialSavingsInr: 0,
      bestOverallOfferId: null,
      fastestDeliveryOfferId: null,
      bestWarrantyOfferId: null,
      bestOfflineOfferId: null,
      discrepancyFlag: false,
      discrepancyNote: null,
    };
  }

  const sortedByPrice = [...priced].sort(
    (a, b) => a.pricing.activePayableInr - b.pricing.activePayableInr
  );
  const lowest = sortedByPrice[0];
  const highest = sortedByPrice[sortedByPrice.length - 1];
  const potentialSavings = Math.max(
    0,
    highest.pricing.activePayableInr - lowest.pricing.activePayableInr
  );

  // Best overall favors verified/in-stock offers close to lowest price with better warranty
  const scoredOverall = [...priced].sort((a, b) => {
    const score = (item: (typeof priced)[number]) => {
      let s = 100;
      const priceDeltaPct =
        lowest.pricing.activePayableInr > 0
          ? ((item.pricing.activePayableInr - lowest.pricing.activePayableInr) /
              lowest.pricing.activePayableInr) *
            100
          : 0;
      s -= priceDeltaPct * 1.6;
      if (item.offer.provenance === 'Verified retailer page') s += 12;
      if (item.offer.provenance === 'Vendor quotation') s += 10;
      if (item.offer.availability === 'In Stock') s += 10;
      if (item.offer.availability === 'Out of Stock') s -= 35;
      s += Math.min(12, parseWarrantyMonths(item.offer.warranty) / 4);
      return s;
    };
    return score(b) - score(a);
  });

  const fastest = [...priced]
    .filter((p) => parseDeliveryDays(p.offer.deliveryEstimate) < 999)
    .sort(
      (a, b) =>
        parseDeliveryDays(a.offer.deliveryEstimate) - parseDeliveryDays(b.offer.deliveryEstimate)
    )[0];

  const bestWarranty = [...priced]
    .filter((p) => parseWarrantyMonths(p.offer.warranty) > 0)
    .sort(
      (a, b) => parseWarrantyMonths(b.offer.warranty) - parseWarrantyMonths(a.offer.warranty)
    )[0];

  const bestOffline = [...priced]
    .filter((p) => p.offer.channel === 'offline')
    .sort((a, b) => a.pricing.activePayableInr - b.pricing.activePayableInr)[0];

  const spreadPct =
    lowest.pricing.activePayableInr > 0
      ? (potentialSavings / lowest.pricing.activePayableInr) * 100
      : 0;
  const discrepancyFlag = priced.length >= 2 && spreadPct >= 22;
  const discrepancyNote = discrepancyFlag
    ? `Price spread of ${Math.round(spreadPct)}% (${formatInr(potentialSavings)}) detected across sources — verify exact model number, seller warranty, and regional stock before purchasing.`
    : null;

  return {
    lowestOfferId: lowest.offer.id,
    lowestPriceInr: lowest.pricing.activePayableInr,
    highestPriceInr: highest.pricing.activePayableInr,
    potentialSavingsInr: potentialSavings,
    bestOverallOfferId: scoredOverall[0]?.offer.id ?? lowest.offer.id,
    fastestDeliveryOfferId: fastest?.offer.id ?? null,
    bestWarrantyOfferId: bestWarranty?.offer.id ?? null,
    bestOfflineOfferId: bestOffline?.offer.id ?? null,
    discrepancyFlag,
    discrepancyNote,
  };
}

/**
 * Assigns deterministic recommendation tags across researched products based on
 * recommendationScore, verified lowest payable price, and user budget cap.
 */
export function rankResearchedProducts(
  products: ResearchedProduct[],
  maxBudgetInr?: number,
  applyConditionalOffers = false
): ResearchedProduct[] {
  if (products.length === 0) return [];
  const cap = maxBudgetInr && maxBudgetInr > 0 ? maxBudgetInr : Number.POSITIVE_INFINITY;

  const enriched = products.map((product) => {
    const cmp = compareRetailerOffers(product.offers, applyConditionalOffers);
    const lowest = cmp.lowestPriceInr;
    const withinBudget = lowest > 0 ? lowest <= cap : true;
    const valueRatio =
      lowest > 0 ? (product.recommendationScore * 100000) / Math.max(10000, lowest) : 0;
    return { product, lowest, withinBudget, valueRatio };
  });

  const within = enriched.filter((e) => e.withinBudget);
  const pool = within.length > 0 ? within : enriched;

  const bestOverall = [...pool].sort(
    (a, b) => b.product.recommendationScore - a.product.recommendationScore
  )[0];
  const bestValue = [...pool]
    .filter((e) => e.product.id !== bestOverall?.product.id)
    .sort((a, b) => b.valueRatio - a.valueRatio)[0];
  const cheapestAcceptable = [...pool]
    .filter((e) => e.lowest > 0 && e.product.id !== bestOverall?.product.id)
    .sort((a, b) => a.lowest - b.lowest)[0];
  const bestPremiumWithinBudget = [...pool]
    .filter(
      (e) =>
        e.lowest > 0 &&
        e.product.id !== bestOverall?.product.id &&
        e.product.id !== cheapestAcceptable?.product.id
    )
    .sort((a, b) => b.lowest - a.lowest)[0];

  return enriched.map(({ product }) => {
    let tag: ResearchedProduct['recommendationTag'] = product.recommendationTag;
    if (product.id === bestOverall?.product.id) {
      tag = 'Best Overall';
    } else if (product.id === bestValue?.product.id) {
      tag = 'Best Value';
    } else if (product.id === bestPremiumWithinBudget?.product.id) {
      tag = 'Best Premium Within Budget';
    } else if (product.id === cheapestAcceptable?.product.id) {
      tag = 'Cheapest Acceptable Alternative';
    }
    return { ...product, recommendationTag: tag };
  });
}

export interface ScenarioMetrics {
  subtotalInr: number;
  contingencyInr: number;
  grandTotalInr: number;
  remainingBudgetInr: number;
  overBudgetInr: number;
  utilizationPct: number;
  lockedConfirmedInr: number;
}

export function computeScenarioMetrics(
  scenario: BudgetScenario,
  totalBudgetInr: number
): ScenarioMetrics {
  const subtotalInr = scenario.lines.reduce(
    (sum, line) => sum + Math.max(0, Math.round(Number(line.estimatedInr) || 0)),
    0
  );
  const contingencyInr = Math.max(0, Math.round(Number(scenario.contingencyInr) || 0));
  const grandTotalInr = subtotalInr + contingencyInr;
  const budget = Math.max(0, Math.round(Number(totalBudgetInr) || 0));
  const remainingBudgetInr = Math.max(0, budget - grandTotalInr);
  const overBudgetInr = Math.max(0, grandTotalInr - budget);
  const utilizationPct = budget > 0 ? Math.min(999, Math.round((grandTotalInr / budget) * 100)) : 0;
  const lockedConfirmedInr = scenario.lines
    .filter((l) => l.isConfirmedLocked)
    .reduce((sum, l) => sum + Math.max(0, Math.round(l.estimatedInr)), 0);

  return {
    subtotalInr,
    contingencyInr,
    grandTotalInr,
    remainingBudgetInr,
    overBudgetInr,
    utilizationPct,
    lockedConfirmedInr,
  };
}

/**
 * Deterministic constraint-based budget optimizer.
 * NEVER mutates confirmed/paid purchases when preserveConfirmed is true.
 * Applies category caps, preserves priority categories first, and scales flexible
 * optional items smoothly to fit inside (totalBudget - contingencyReserve).
 */
export function optimizeBudgetLinesWithConstraints(
  lines: BudgetScenarioLine[],
  constraints: BudgetConstraintConfig
): { optimizedLines: BudgetScenarioLine[]; contingencyInr: number; notes: string[] } {
  const notes: string[] = [];
  const totalBudget = Math.max(0, Math.round(constraints.totalBudgetInr));
  const contingencyInr = Math.round((totalBudget * Math.max(0, Math.min(25, constraints.contingencyPercent))) / 100);
  const targetSpend = Math.max(0, totalBudget - contingencyInr);

  const prioritySet = new Set(constraints.priorityCategories.map((c) => c.toLowerCase()));

  // Step 1: Apply explicit category caps to non-locked lines
  let working = lines.map((line) => {
    if (constraints.preserveConfirmed && line.isConfirmedLocked) {
      return { ...line };
    }
    const cap = constraints.categoryCaps[line.category];
    if (typeof cap === 'number' && cap > 0 && line.estimatedInr > cap) {
      notes.push(`Capped ${line.category} ("${line.itemName}") from ${formatInr(line.estimatedInr)} to ${formatInr(cap)}.`);
      return {
        ...line,
        estimatedInr: Math.round(cap),
        rationale: `${line.rationale} (Adjusted to category cap ${formatInr(cap)})`.trim(),
      };
    }
    return { ...line };
  });

  const lockedTotal = working
    .filter((l) => constraints.preserveConfirmed && l.isConfirmedLocked)
    .reduce((s, l) => s + l.estimatedInr, 0);

  const currentTotal = working.reduce((s, l) => s + l.estimatedInr, 0);
  if (currentTotal <= targetSpend) {
    notes.push(
      `Plan fits within target spend of ${formatInr(targetSpend)} (plus ${formatInr(contingencyInr)} contingency reserve).`
    );
    return { optimizedLines: working, contingencyInr, notes };
  }

  let excess = currentTotal - targetSpend;

  // Step 2: Reduce non-priority optional lines first (up to 35% reduction)
  const optionalIndices = working
    .map((l, idx) => ({ l, idx }))
    .filter(
      ({ l }) =>
        !(constraints.preserveConfirmed && l.isConfirmedLocked) &&
        !l.isMandatory &&
        !prioritySet.has(l.category.toLowerCase())
    );

  if (excess > 0 && optionalIndices.length > 0) {
    const optionalSum = optionalIndices.reduce((s, x) => s + x.l.estimatedInr, 0);
    const maxCut = Math.round(optionalSum * 0.35);
    const actualCut = Math.min(excess, maxCut);
    if (optionalSum > 0 && actualCut > 0) {
      const ratio = (optionalSum - actualCut) / optionalSum;
      working = working.map((l, idx) => {
        if (!optionalIndices.some((x) => x.idx === idx)) return l;
        return {
          ...l,
          estimatedInr: Math.max(0, Math.round(l.estimatedInr * ratio)),
          rationale: `${l.rationale} (Scaled optional scope to meet total budget)`.trim(),
        };
      });
      excess -= actualCut;
      notes.push(`Trimmed flexible optional items by ${formatInr(actualCut)} while protecting confirmed purchases.`);
    }
  }

  // Step 3: If still over targetSpend, proportionally trim remaining non-locked, non-priority items
  if (excess > 0) {
    const flexIndices = working
      .map((l, idx) => ({ l, idx }))
      .filter(
        ({ l }) =>
          !(constraints.preserveConfirmed && l.isConfirmedLocked) &&
          !prioritySet.has(l.category.toLowerCase())
      );
    const flexSum = flexIndices.reduce((s, x) => s + x.l.estimatedInr, 0);
    if (flexSum > 0) {
      const cut = Math.min(excess, Math.round(flexSum * 0.45));
      const ratio = (flexSum - cut) / flexSum;
      working = working.map((l, idx) => {
        if (!flexIndices.some((x) => x.idx === idx)) return l;
        return {
          ...l,
          estimatedInr: Math.max(0, Math.round(l.estimatedInr * ratio)),
        };
      });
      excess -= cut;
      notes.push(`Rebalanced non-priority categories by ${formatInr(cut)} to preserve priority categories.`);
    }
  }

  if (excess > 0) {
    notes.push(
      `Remaining shortfall of ${formatInr(excess)} cannot be closed without altering confirmed purchases (${formatInr(lockedTotal)} locked) or priority categories.`
    );
  }

  return { optimizedLines: working, contingencyInr, notes };
}

/**
 * Generates deterministic multi-tier baseline budget scenarios directly from
 * the active project's existing budget items (preserving confirmed purchases).
 */
export function buildBaselineBudgetScenarios(project: Project): BudgetScenario[] {
  const now = new Date().toISOString();
  const baseItems: BudgetItem[] = project.budgetItems;

  const mapLines = (multiplier: number, modeLabel: string): BudgetScenarioLine[] =>
    baseItems.map((item) => {
      const isLocked = item.status === 'Confirmed' || item.status === 'Paid';
      const baseAmount = isLocked
        ? item.confirmedInr || item.estimatedInr || item.allocatedInr
        : item.estimatedInr || item.allocatedInr;
      const estimatedInr = isLocked ? baseAmount : Math.max(5000, Math.round((baseAmount * multiplier) / 1000) * 1000);
      return {
        category: item.category,
        itemName: item.title,
        brandOrVendor: item.vendorName,
        estimatedInr,
        provenance: isLocked ? 'User-entered price' : 'AI estimate',
        isMandatory: isLocked || item.allocatedInr >= 150000,
        isConfirmedLocked: isLocked,
        rationale: isLocked
          ? 'Confirmed/paid project commitment — preserved automatically.'
          : `${modeLabel} allocation baseline for ${project.location}.`,
      };
    });

  return [
    {
      id: 'sc-economy',
      type: 'Economy',
      name: 'Economy Essentials',
      summary: 'Value-focused brands and modular finishes preserving all confirmed commitments.',
      lines: mapLines(0.78, 'Economy'),
      contingencyInr: Math.round(project.totalBudgetInr * 0.08),
      generatedAt: now,
    },
    {
      id: 'sc-balanced',
      type: 'Balanced',
      name: 'Balanced Project Plan',
      summary: 'Balances warranty, build quality, and Hyderabad local execution within target budget.',
      lines: mapLines(0.95, 'Balanced'),
      contingencyInr: Math.round(project.totalBudgetInr * 0.05),
      generatedAt: now,
    },
    {
      id: 'sc-best-value',
      type: 'Best Value',
      name: 'Best Value Benchmark',
      summary: 'Optimizes price-to-performance by pairing flagship focal pieces with value utilities.',
      lines: mapLines(0.88, 'Best Value'),
      contingencyInr: Math.round(project.totalBudgetInr * 0.06),
      generatedAt: now,
    },
    {
      id: 'sc-premium',
      type: 'Premium',
      name: 'Premium Architectural',
      summary: 'Upgrades primary living, appliances, and bespoke finishes to flagship specs.',
      lines: mapLines(1.16, 'Premium'),
      contingencyInr: Math.round(project.totalBudgetInr * 0.05),
      generatedAt: now,
    },
  ];
}

/**
 * Drafts a professional RFQ email.
 * PRIVACY RULE: NEVER discloses the user's maximum budget unless includeMaxBudget === true.
 */
export function buildRfqEmailDraft(params: {
  vendorName: string;
  productOrScope: string;
  modelNumber?: string;
  location: string;
  projectName: string;
  targetDate?: string;
  quantity?: string;
  senderName: string;
  maxBudgetInr?: number;
  includeMaxBudget?: boolean;
}): { subject: string; body: string } {
  const modelPart = params.modelNumber ? ` (Model: ${params.modelNumber})` : '';
  const subject = `Request for Formal Quotation — ${params.productOrScope}${modelPart} | ${params.location}`;

  const budgetLine =
    params.includeMaxBudget && params.maxBudgetInr && params.maxBudgetInr > 0
      ? `- Indicative Target Budget: Up to ${formatInr(params.maxBudgetInr)} (inclusive of GST)\n`
      : '';

  const body = `Dear ${params.vendorName} Sales Team,

I am writing regarding our project "${params.projectName}" in ${params.location} and would like to request a formal itemized quotation for:

- Requirement: ${params.productOrScope}${modelPart}
- Quantity / Scope: ${params.quantity || '1 Unit / Standard Package'}
- Delivery / Installation Location: ${params.location}
${params.targetDate ? `- Target Timeline: ${params.targetDate}\n` : ''}${budgetLine}
Could you please share an official quote detailing:
1. Net payable price with GST breakup (HSN/GST %)
2. Exact model number / specification sheet and stock availability
3. Delivery, wall-mounting / installation, and commissioning charges
4. Official manufacturer warranty and any extended warranty options
5. Quote validity period and payment milestones

Please reply with your best net quotation (PDF or itemized email). Thank you for your time.

Warm regards,
${params.senderName}`;

  return { subject, body };
}

/**
 * Drafts a professional negotiation email grounded STRICTLY in real observed quotes
 * (never fabricating competing offers).
 */
export function buildNegotiationEmailDraft(params: {
  vendorName: string;
  productOrScope: string;
  currentQuoteInr: number;
  competingReference?: { retailerOrVendor: string; priceInr: number };
  askPackageDiscount?: boolean;
  askExtendedWarranty?: boolean;
  askFreeInstallation?: boolean;
  senderName: string;
}): { subject: string; body: string } {
  const subject = `Follow-up & Price Review — ${params.productOrScope} Quotation`;
  const asks: string[] = [];

  if (
    params.competingReference &&
    params.competingReference.priceInr > 0 &&
    params.competingReference.priceInr < params.currentQuoteInr
  ) {
    asks.push(
      `We observed a lower verified offer for the same specification at ${params.competingReference.retailerOrVendor} for ${formatInr(
        params.competingReference.priceInr
      )}. Could you review whether a price match or closer net figure is possible?`
    );
  } else {
    asks.push(
      `Could you review if there is any flexibility on the net payable price of ${formatInr(
        params.currentQuoteInr
      )} for an immediate booking confirmation?`
    );
  }

  if (params.askPackageDiscount) {
    asks.push('We are procuring multiple items for this project and can consolidate orders for a package discount.');
  }
  if (params.askFreeInstallation) {
    asks.push('Could standard delivery and professional installation/wall-mounting be included at no extra cost?');
  }
  if (params.askExtendedWarranty) {
    asks.push('Please let us know if complimentary or discounted extended warranty coverage can be included.');
  }

  const body = `Dear ${params.vendorName} Team,

Thank you for sharing your quotation of ${formatInr(params.currentQuoteInr)} for ${params.productOrScope}. We are very keen to finalize with your team and wanted to check a few points before confirming our order:

${asks.map((line, i) => `${i + 1}. ${line}`).join('\n')}

If you can share a revised itemized quotation with your best final terms, we are ready to proceed promptly.

Best regards,
${params.senderName}`;

  return { subject, body };
}

/**
 * Evaluates a price watchlist item against a freshly observed lowest price.
 */
export function updatePriceWatchItem(
  item: PriceWatchItem,
  observedPriceInr: number,
  retailer: string,
  provenance: PriceProvenanceLabel,
  sourceUrl?: string
): PriceWatchItem {
  const now = new Date().toISOString();
  const validPrice = Math.max(0, Math.round(observedPriceInr));
  const nextHistory =
    validPrice > 0
      ? [
          ...item.history,
          { timestamp: now, priceInr: validPrice, retailer, provenance },
        ].slice(-24)
      : item.history;

  const effectiveCurrent = validPrice > 0 ? validPrice : item.currentLowestInr;
  const alertTriggered = effectiveCurrent > 0 && effectiveCurrent <= item.targetPriceInr;

  return {
    ...item,
    currentLowestInr: effectiveCurrent,
    currentBestRetailer: validPrice > 0 ? retailer : item.currentBestRetailer,
    sourceUrl: sourceUrl || item.sourceUrl,
    provenance: validPrice > 0 ? provenance : item.provenance,
    lastCheckedAt: now,
    history: nextHistory,
    alertTriggered,
  };
}

/**
 * Builds a dimension-aware, style-aware real-world product search query from a 3D Studio object.
 */
export function build3DObjectSearchQuery(
  obj: SceneObject3D,
  room: RoomSpec | null,
  city = 'Hyderabad',
  maxBudgetInr?: number
): string {
  const wCm = Math.round(obj.dimensions.width * obj.scale[0] * 100);
  const dCm = Math.round(obj.dimensions.depth * obj.scale[2] * 100);
  const budgetCap = maxBudgetInr || obj.estimatedCostInr || 120000;
  const roomCtx = room ? `for ${room.name} (${room.width.toFixed(1)}m x ${room.depth.toFixed(1)}m)` : '';

  const modelHint: Record<string, string> = {
    tv_console: '65-inch OLED or Mini-LED television or walnut TV media console',
    sectional_sofa: 'L-shape sectional sofa',
    dining_table: '6 to 8 seater dining table',
    king_bed: 'king size upholstered bed',
    coffee_table: 'marble or solid wood coffee table',
    chandelier: 'brass architectural chandelier pendant light',
    wardrobe: 'modular wardrobe',
    kitchen_island: 'modular kitchen island counter',
    armchair: 'accent lounge armchair',
    floor_lamp: 'modern brass floor lamp',
    rug: 'hand-tufted living room area rug',
  };

  const label = modelHint[obj.modelType] || obj.name;
  return `Best ${label} (${obj.material} finish, approx ${wCm}cm wide x ${dCm}cm deep) ${roomCtx} under ₹${budgetCap.toLocaleString('en-IN')} in ${city} India`;
}

/**
 * SSRF protection for server-side URL page inspection.
 * Allows ONLY public http/https URLs and blocks loopback, link-local,
 * cloud metadata IPs, private RFC1918 ranges, and non-HTTP schemes.
 */
export function assertSafePublicUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return null;
  }

  // Block IPv6 loopback / private / link-local
  const cleanHost = host.replace(/^\[|\]$/g, '');
  if (
    cleanHost === '::1' ||
    cleanHost === '::' ||
    cleanHost.startsWith('fc') ||
    cleanHost.startsWith('fd') ||
    cleanHost.startsWith('fe80')
  ) {
    return null;
  }

  // Block IPv4 loopback, private RFC1918, carrier-grade NAT, metadata 169.254.*
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(cleanHost);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return null;
    }
  }

  return parsed.toString();
}

export function normalizeProvenanceLabel(raw: unknown, fallback: PriceProvenanceLabel = 'Search result price'): PriceProvenanceLabel {
  if (typeof raw === 'string') {
    const match = VALID_PROVENANCE_LABELS.find(
      (label) => label.toLowerCase() === raw.trim().toLowerCase()
    );
    if (match) return match;
  }
  return fallback;
}

export function createEmptyProcurementState(project?: Project): {
  shortlistedProducts: ResearchedProduct[];
  recentProducts: ResearchedProduct[];
  localDealers: [];
  quotations: QuotationRequestRecord[];
  priceWatchlist: PriceWatchItem[];
  budgetScenarios: BudgetScenario[];
  chatHistory: [];
} {
  return {
    shortlistedProducts: [],
    recentProducts: [],
    localDealers: [],
    quotations: [],
    priceWatchlist: [],
    budgetScenarios: project ? buildBaselineBudgetScenarios(project) : [],
    chatHistory: [],
  };
}
