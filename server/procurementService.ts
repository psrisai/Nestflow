import type { GoogleGenAI } from '@google/genai';
import {
  assertSafePublicUrl,
  buildBaselineBudgetScenarios,
  buildNegotiationEmailDraft,
  buildRfqEmailDraft,
  compareRetailerOffers,
  INDIAN_RETAILER_REGISTRY,
  normalizeProvenanceLabel,
  optimizeBudgetLinesWithConstraints,
  rankResearchedProducts,
} from '../src/utils/procurement.ts';
import { deduplicateSources, extractGroundedJson, sanitizeHttpUrl } from '../src/utils/vendorSearch.ts';
import {
  normalizeAndRankPriceCompare,
  type PriceComparePriority,
  type PriceCompareReport,
  type RawCompareResponseInput,
} from '../src/utils/priceCompare.ts';
import type {
  BudgetConstraintConfig,
  BudgetScenario,
  BudgetScenarioLine,
  GroundedSource,
  LocalDealerResult,
  ProcurementStepLog,
  Project,
  QuotationRequestRecord,
  ResearchedProduct,
  ResearchMode,
  RetailerOffer,
} from '../src/types.ts';

const MODEL_PRIMARY = 'gemini-helium';

const INDIAN_CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  hyderabad: { lat: 17.4239, lng: 78.4738 },
  'jubilee hills': { lat: 17.4326, lng: 78.4071 },
  'banjara hills': { lat: 17.4156, lng: 78.4347 },
  gachibowli: { lat: 17.4401, lng: 78.3489 },
  'hitec city': { lat: 17.4435, lng: 78.3772 },
  secunderabad: { lat: 17.4399, lng: 78.4983 },
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  bangalore: { lat: 12.9716, lng: 77.5946 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  delhi: { lat: 28.6139, lng: 77.209 },
  'new delhi': { lat: 28.6139, lng: 77.209 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  pune: { lat: 18.5204, lng: 73.8567 },
  kolkata: { lat: 22.5726, lng: 88.3639 },
  ahmedabad: { lat: 23.0225, lng: 72.5714 },
  gurugram: { lat: 28.4595, lng: 77.0266 },
  gurgaon: { lat: 28.4595, lng: 77.0266 },
  noida: { lat: 28.5355, lng: 77.391 },
};

function resolveIndianCoords(cityOrLocation: string): { lat: number; lng: number } {
  const lower = (cityOrLocation || 'Hyderabad').toLowerCase();
  for (const [key, coords] of Object.entries(INDIAN_CITY_COORDS)) {
    if (lower.includes(key)) return coords;
  }
  return INDIAN_CITY_COORDS.hyderabad;
}

export function extractAllCitations(interaction: { steps?: unknown[]; outputs?: unknown[] }): {
  sources: GroundedSource[];
  mapsPlaces: Array<{ name: string; url?: string; placeId?: string; snippets: string[] }>;
} {
  const rawSources: Array<{ url?: string; title?: string }> = [];
  const mapsPlaces: Array<{ name: string; url?: string; placeId?: string; snippets: string[] }> = [];

  const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
  for (const step of steps as Array<Record<string, unknown>>) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content as Array<Record<string, unknown>>) {
        if (block?.type === 'text' && Array.isArray(block.annotations)) {
          for (const ann of block.annotations as Array<Record<string, unknown>>) {
            if (
              (ann?.type === 'url_citation' || ann?.type === 'place_citation') &&
              typeof ann.url === 'string'
            ) {
              rawSources.push({
                url: ann.url,
                title:
                  typeof ann.title === 'string'
                    ? ann.title
                    : typeof ann.name === 'string'
                    ? ann.name
                    : undefined,
              });
            }
          }
        }
      }
    }
    if (step?.type === 'google_maps_result' && Array.isArray(step.result)) {
      for (const place of step.result as Array<Record<string, unknown>>) {
        const name = String(place.name || '').trim();
        const url = sanitizeHttpUrl(place.url);
        const snippets = Array.isArray(place.review_snippets)
          ? (place.review_snippets as Array<Record<string, unknown>>)
              .map((s) => String(s.title || s.text || '').trim())
              .filter(Boolean)
              .slice(0, 3)
          : [];
        if (name) {
          mapsPlaces.push({
            name,
            url,
            placeId: typeof place.place_id === 'string' ? place.place_id : undefined,
            snippets,
          });
        }
        if (url) {
          rawSources.push({ url, title: name || 'Google Maps Place' });
        }
      }
    }
  }

  return { sources: deduplicateSources(rawSources), mapsPlaces };
}

function normalizeOffer(
  raw: Record<string, unknown>,
  idx: number,
  fallbackSources: GroundedSource[],
  nowIso: string
): RetailerOffer {
  const retailer = String(raw.retailer || raw.store || 'Indian Retailer').trim();
  const rawChannel = String(raw.channel || '').toLowerCase();
  const channel: RetailerOffer['channel'] =
    rawChannel === 'offline'
      ? 'offline'
      : rawChannel === 'brand_direct'
      ? 'brand_direct'
      : 'online';

  const listedPriceInr = Math.max(0, Math.round(Number(raw.listedPriceInr ?? raw.priceInr) || 0));
  const unconditionalDiscountInr = Math.max(
    0,
    Math.round(Number(raw.unconditionalDiscountInr) || 0)
  );
  const conditionalOfferInr = Math.max(0, Math.round(Number(raw.conditionalOfferInr) || 0));
  const deliveryFeeInr = Math.max(0, Math.round(Number(raw.deliveryFeeInr) || 0));
  const installationFeeInr = Math.max(0, Math.round(Number(raw.installationFeeInr) || 0));
  const estimatedTaxInr = Math.max(0, Math.round(Number(raw.estimatedTaxInr) || 0));

  const safeUrl =
    sanitizeHttpUrl(raw.sourceUrl ?? raw.url) ??
    fallbackSources.find((s) =>
      s.url.toLowerCase().includes(retailer.toLowerCase().split(' ')[0] || '')
    )?.url ??
    fallbackSources[idx]?.url ??
    fallbackSources[0]?.url;

  const provenance =
    listedPriceInr <= 0
      ? 'Price unavailable'
      : normalizeProvenanceLabel(raw.provenance, 'Search result price');

  const rawAvail = String(raw.availability || 'Unknown');
  const availability: RetailerOffer['availability'] =
    rawAvail === 'In Stock' ||
    rawAvail === 'Limited Stock' ||
    rawAvail === 'Out of Stock' ||
    rawAvail === 'Check with Dealer'
      ? rawAvail
      : listedPriceInr > 0
      ? 'In Stock'
      : 'Check with Dealer';

  return {
    id: `off-${Date.now().toString(36)}-${idx}-${Math.floor(Math.random() * 999)}`,
    retailer,
    channel,
    listedPriceInr,
    unconditionalDiscountInr,
    conditionalOfferInr,
    conditionalOfferDetail:
      typeof raw.conditionalOfferDetail === 'string' && raw.conditionalOfferDetail.trim()
        ? raw.conditionalOfferDetail.trim()
        : undefined,
    deliveryFeeInr,
    installationFeeInr,
    estimatedTaxInr,
    availability,
    deliveryEstimate:
      typeof raw.deliveryEstimate === 'string' && raw.deliveryEstimate.trim()
        ? raw.deliveryEstimate.trim()
        : undefined,
    warranty:
      typeof raw.warranty === 'string' && raw.warranty.trim() ? raw.warranty.trim() : undefined,
    provenance,
    sourceUrl: safeUrl,
    sourceTitle:
      typeof raw.sourceTitle === 'string' && raw.sourceTitle.trim()
        ? raw.sourceTitle.trim()
        : retailer,
    retrievedAt: nowIso,
    isFresh: true,
    verificationNote:
      typeof raw.verificationNote === 'string' && raw.verificationNote.trim()
        ? raw.verificationNote.trim()
        : undefined,
  };
}

function normalizeProducts(
  rawList: unknown,
  fallbackCategory: string,
  sources: GroundedSource[],
  maxBudgetInr?: number
): ResearchedProduct[] {
  if (!Array.isArray(rawList)) return [];
  const nowIso = new Date().toISOString();

  const parsed = rawList
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const name = String(item.name || '').trim();
      if (!name) return null;
      const brand = String(item.brand || name.split(' ')[0] || 'Brand').trim();
      const modelNumber = String(item.modelNumber || 'Verify model on listing').trim();

      const rawOffers = Array.isArray(item.offers) ? item.offers : [];
      const offers = rawOffers
        .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
        .map((o, oIdx) => normalizeOffer(o, oIdx, sources, nowIso));

      const rawRating = Number(item.rating);
      const rating =
        Number.isFinite(rawRating) && rawRating > 0 && rawRating <= 5
          ? Number(rawRating.toFixed(1))
          : undefined;

      const rawScore = Number(item.recommendationScore);
      const recommendationScore =
        Number.isFinite(rawScore) && rawScore > 0 && rawScore <= 100
          ? Math.round(rawScore)
          : Math.max(72, 92 - idx * 4);

      const dimsRaw = item.dimensionsCm as Record<string, unknown> | undefined;
      const dimensionsCm =
        dimsRaw &&
        Number(dimsRaw.width) > 0 &&
        Number(dimsRaw.depth) > 0 &&
        Number(dimsRaw.height) > 0
          ? {
              width: Math.round(Number(dimsRaw.width)),
              depth: Math.round(Number(dimsRaw.depth)),
              height: Math.round(Number(dimsRaw.height)),
            }
          : undefined;

      const offerSources = offers
        .filter((o) => o.sourceUrl)
        .map((o) => ({ url: o.sourceUrl, title: o.sourceTitle || o.retailer }));

      const product: ResearchedProduct = {
        id: `prod-${Date.now().toString(36)}-${idx}-${Math.floor(Math.random() * 999)}`,
        name,
        brand,
        modelNumber,
        category: String(item.category || fallbackCategory || 'Home & Appliances').trim(),
        summary: String(item.summary || `${brand} ${modelNumber} found via live Google Search.`).trim(),
        keySpecs: Array.isArray(item.keySpecs)
          ? item.keySpecs.map((s) => String(s).trim()).filter(Boolean).slice(0, 8)
          : [],
        dimensionsCm,
        pros: Array.isArray(item.pros)
          ? item.pros.map((s) => String(s).trim()).filter(Boolean).slice(0, 5)
          : [],
        cons: Array.isArray(item.cons)
          ? item.cons.map((s) => String(s).trim()).filter(Boolean).slice(0, 4)
          : [],
        reviewSummary: String(
          item.reviewSummary || 'Verify latest customer reviews on linked Indian retailer pages.'
        ).trim(),
        rating,
        warrantySummary: String(
          item.warrantySummary || 'Standard manufacturer warranty (confirm on invoice)'
        ).trim(),
        recommendationScore,
        offers,
        sources: deduplicateSources([...offerSources, ...sources.slice(0, 4)]),
        retrievedAt: nowIso,
        isFresh: true,
      };
      return product;
    })
    .filter((p): p is ResearchedProduct => p !== null);

  return rankResearchedProducts(parsed, maxBudgetInr, false);
}

/**
 * Tool 1: searchProducts — Live Google Search for real Indian market products,
 * exact model numbers, specifications, reviews, and multi-retailer pricing.
 */
export async function searchProductsLive(
  ai: GoogleGenAI,
  params: {
    query: string;
    category?: string;
    city?: string;
    maxBudgetInr?: number;
    deep?: boolean;
  }
): Promise<{
  summary: string;
  products: ResearchedProduct[];
  sources: GroundedSource[];
  searchedAt: string;
}> {
  const city = params.city || 'Hyderabad, India';
  const maxBudget = params.maxBudgetInr && params.maxBudgetInr > 0 ? params.maxBudgetInr : undefined;
  const retailerList = INDIAN_RETAILER_REGISTRY.map((r) => r.name).join(', ');

  const prompt = `Use Google Search right now to research real, currently available products in India for this procurement request:
Query: "${params.query}"
Location: ${city}
${maxBudget ? `Maximum Target Budget: ₹${maxBudget.toLocaleString('en-IN')}` : ''}
${params.category ? `Category: ${params.category}` : ''}

Instructions:
1. Find ${params.deep ? '4 to 5' : '3 to 4'} real, currently sold models in India matching the user's criteria.
2. ALWAYS include the EXACT manufacturer model number (e.g. OLED65B46LA, 65C755, QA65QN85D, etc.) so multi-retailer comparisons match the exact model.
3. For each model, search current Indian pricing across major Indian retailers (${retailerList}, official brand store, or regional dealers in ${city}).
4. NEVER invent prices. If a retailer's current price is not visible in search results, set listedPriceInr: 0 and provenance: "Price unavailable".
5. Separate unconditional listed/discounted price from conditional bank/card/exchange discounts (put card/EMI offers in conditionalOfferInr and conditionalOfferDetail).
6. Use honest provenance labels: "Search result price" for prices seen in search snippets, or "Price unavailable" when no price was found.
7. Include dimensionsCm if relevant (width, depth, height in cm).

Return ONLY a JSON object inside \`\`\`json ... \`\`\` fences:
{
  "summary": "Concise 2-3 sentence market intelligence summary citing real findings for ${city}",
  "products": [
    {
      "name": "Full Product Name",
      "brand": "Brand",
      "modelNumber": "Exact Model Code",
      "category": "${params.category || 'Appliances & Electronics'}",
      "summary": "1-sentence positioning",
      "keySpecs": ["Spec 1", "Spec 2", "Spec 3", "Spec 4"],
      "dimensionsCm": { "width": 145, "depth": 25, "height": 84 },
      "pros": ["Pro 1", "Pro 2"],
      "cons": ["Con 1"],
      "reviewSummary": "Concise review consensus from real Indian buyers/reviewers",
      "rating": 4.5,
      "warrantySummary": "e.g. 2 years comprehensive manufacturer warranty",
      "recommendationScore": 92,
      "offers": [
        {
          "retailer": "Amazon India",
          "channel": "online",
          "listedPriceInr": 114990,
          "unconditionalDiscountInr": 0,
          "conditionalOfferInr": 5000,
          "conditionalOfferDetail": "Bank credit card instant discount (if applicable)",
          "deliveryFeeInr": 0,
          "installationFeeInr": 0,
          "estimatedTaxInr": 0,
          "availability": "In Stock",
          "deliveryEstimate": "2-4 days to ${city}",
          "warranty": "2 years manufacturer warranty",
          "provenance": "Search result price",
          "sourceUrl": "https://...",
          "sourceTitle": "Amazon.in"
        }
      ]
    }
  ]
}`;

  const interaction = await ai.interactions.create({
    model: MODEL_PRIMARY,
    input: prompt,
    tools: [{ type: 'google_search' }],
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const { sources } = extractAllCitations(interaction as { steps?: unknown[] });
  let parsed = extractGroundedJson<{ summary?: string; products?: unknown[] }>(
    interaction.output_text || ''
  );

  if (!parsed || !Array.isArray(parsed.products)) {
    const structureTurn = await ai.interactions.create({
      model: MODEL_PRIMARY,
      input: `Convert these live Google Search product findings into clean JSON without inventing any prices or models:\n\n${(
        interaction.output_text || ''
      ).slice(0, 11000)}`,
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            products: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  brand: { type: 'string' },
                  modelNumber: { type: 'string' },
                  category: { type: 'string' },
                  summary: { type: 'string' },
                  keySpecs: { type: 'array', items: { type: 'string' } },
                  pros: { type: 'array', items: { type: 'string' } },
                  cons: { type: 'array', items: { type: 'string' } },
                  reviewSummary: { type: 'string' },
                  rating: { type: 'number' },
                  warrantySummary: { type: 'string' },
                  recommendationScore: { type: 'number' },
                  offers: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        retailer: { type: 'string' },
                        channel: { type: 'string' },
                        listedPriceInr: { type: 'number' },
                        unconditionalDiscountInr: { type: 'number' },
                        conditionalOfferInr: { type: 'number' },
                        conditionalOfferDetail: { type: 'string' },
                        deliveryFeeInr: { type: 'number' },
                        installationFeeInr: { type: 'number' },
                        estimatedTaxInr: { type: 'number' },
                        availability: { type: 'string' },
                        deliveryEstimate: { type: 'string' },
                        warranty: { type: 'string' },
                        provenance: { type: 'string' },
                        sourceUrl: { type: 'string' },
                        sourceTitle: { type: 'string' },
                      },
                      required: ['retailer', 'listedPriceInr'],
                    },
                  },
                },
                required: ['name', 'brand', 'modelNumber', 'offers'],
              },
            },
          },
          required: ['summary', 'products'],
        },
      },
      store: false,
    });
    parsed = extractGroundedJson(structureTurn.output_text || '');
  }

  const products = normalizeProducts(
    parsed?.products ?? [],
    params.category || 'Home & Appliances',
    sources,
    maxBudget
  );

  const allSources = deduplicateSources([
    ...sources,
    ...products.flatMap((p) => p.sources),
  ]);

  return {
    summary:
      parsed?.summary ||
      `Retrieved ${products.length} live Indian market options via Google Search.`,
    products,
    sources: allSources,
    searchedAt: new Date().toISOString(),
  };
}

/**
 * Tool 2: searchRetailers — Cross-check one exact product model across major Indian
 * online retailers and regional offline dealers.
 */
export async function searchRetailersForModel(
  ai: GoogleGenAI,
  params: {
    productName: string;
    brand?: string;
    modelNumber: string;
    city?: string;
    retailers?: string[];
  }
): Promise<{
  offers: RetailerOffer[];
  sources: GroundedSource[];
  comparison: ReturnType<typeof compareRetailerOffers>;
  searchedAt: string;
}> {
  const city = params.city || 'Hyderabad, India';
  const targets =
    params.retailers && params.retailers.length > 0
      ? params.retailers
      : ['Amazon India', 'Flipkart', 'Croma', 'Reliance Digital', 'Vijay Sales', 'Tata CLiQ'];

  const prompt = `Use Google Search right now to compare the EXACT product model across Indian retailers:
Product: ${params.productName}
Brand: ${params.brand || ''}
Exact Model Number: ${params.modelNumber}
City: ${city}
Target Retailers: ${targets.join(', ')}, plus official brand store or authorized dealers in ${city}.

Rules:
- Match the EXACT model number "${params.modelNumber}". Never mix a different screen size or model code.
- If a retailer has no publicly listed price in search results, set listedPriceInr: 0 and provenance: "Price unavailable".
- Separate unconditional price from conditional bank/card/exchange offers.
- Include sourceUrl from actual search results.

Return ONLY JSON inside \`\`\`json ... \`\`\` fences:
{
  "offers": [
    {
      "retailer": "Retailer Name",
      "channel": "online",
      "listedPriceInr": 109990,
      "unconditionalDiscountInr": 0,
      "conditionalOfferInr": 5000,
      "conditionalOfferDetail": "Instant bank card discount if eligible",
      "deliveryFeeInr": 0,
      "installationFeeInr": 0,
      "estimatedTaxInr": 0,
      "availability": "In Stock",
      "deliveryEstimate": "2-3 days",
      "warranty": "2 years manufacturer warranty",
      "provenance": "Search result price",
      "sourceUrl": "https://...",
      "sourceTitle": "Retailer listing"
    }
  ]
}`;

  const interaction = await ai.interactions.create({
    model: MODEL_PRIMARY,
    input: prompt,
    tools: [{ type: 'google_search' }],
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const { sources } = extractAllCitations(interaction as { steps?: unknown[] });
  const parsed = extractGroundedJson<{ offers?: unknown[] }>(interaction.output_text || '');
  const nowIso = new Date().toISOString();

  const offers = Array.isArray(parsed?.offers)
    ? parsed.offers
        .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
        .map((o, i) => normalizeOffer(o, i, sources, nowIso))
    : [];

  return {
    offers,
    sources: deduplicateSources([
      ...sources,
      ...offers.filter((o) => o.sourceUrl).map((o) => ({ url: o.sourceUrl, title: o.retailer })),
    ]),
    comparison: compareRetailerOffers(offers, false),
    searchedAt: nowIso,
  };
}

/**
 * Tool 3: retrieveProductPage — Safe public page inspection & Gemini url_context check.
 * Enforces SSRF validation and NEVER bypasses anti-bot protections or fabricates prices.
 */
export async function retrieveAndVerifyProductPage(
  ai: GoogleGenAI,
  params: {
    url: string;
    expectedModelNumber?: string;
    retailerName?: string;
  }
): Promise<{
  verified: boolean;
  provenance: RetailerOffer['provenance'];
  extractedPriceInr: number | null;
  availability: RetailerOffer['availability'];
  modelMatched: boolean | null;
  pageTitle?: string;
  verificationNote: string;
  checkedAt: string;
  sourceUrl: string;
}> {
  const safeUrl = assertSafePublicUrl(params.url);
  if (!safeUrl) {
    throw new Error('Blocked unsafe or non-public URL. Provide a valid public http/https retailer URL.');
  }

  const checkedAt = new Date().toISOString();
  let httpStatus = 0;
  let extractedFromHtmlPrice: number | null = null;
  let pageTitle: string | undefined;
  let blockedBySite = false;

  // Step 1: Cautious public HTTP fetch for JSON-LD / meta price extraction
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const resp = await fetch(safeUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'NestFlowAI-ProcurementVerifier/1.0 (+https://nestflow.ai)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    clearTimeout(timer);
    httpStatus = resp.status;

    if (resp.status === 403 || resp.status === 429 || resp.status === 503) {
      blockedBySite = true;
    } else if (resp.ok) {
      const html = (await resp.text()).slice(0, 180_000);
      const titleMatch = /<title[^>]*>([^<]{2,180})<\/title>/i.exec(html);
      if (titleMatch) pageTitle = titleMatch[1].replace(/\s+/g, ' ').trim();

      // Check JSON-LD Product Offer price or OpenGraph product:price:amount
      const ldMatches = html.match(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi) ?? [];
      for (const block of ldMatches.slice(0, 8)) {
        const inner = block.replace(/^<script[^>]*>|<\/script>$/gi, '').trim();
        try {
          const parsed = JSON.parse(inner);
          const candidatePrice =
            Number(parsed?.offers?.price) ||
            Number(parsed?.offers?.[0]?.price) ||
            Number(parsed?.offers?.lowPrice);
          if (Number.isFinite(candidatePrice) && candidatePrice > 500) {
            extractedFromHtmlPrice = Math.round(candidatePrice);
            break;
          }
        } catch {
          // ignore malformed JSON-LD
        }
      }

      if (!extractedFromHtmlPrice) {
        const ogMatch =
          /property=["'](?:product:price:amount|og:price:amount)["'][^>]+content=["']([\d,.]+)["']/i.exec(
            html
          );
        if (ogMatch) {
          const val = Math.round(Number(ogMatch[1].replace(/,/g, '')));
          if (Number.isFinite(val) && val > 500) extractedFromHtmlPrice = val;
        }
      }
    }
  } catch {
    blockedBySite = true;
  }

  if (extractedFromHtmlPrice) {
    return {
      verified: true,
      provenance: 'Verified retailer page',
      extractedPriceInr: extractedFromHtmlPrice,
      availability: 'In Stock',
      modelMatched: params.expectedModelNumber
        ? Boolean(pageTitle?.toLowerCase().includes(params.expectedModelNumber.toLowerCase()))
        : null,
      pageTitle,
      verificationNote: `Directly verified JSON-LD / meta listing price (HTTP ${httpStatus}) from public retailer page.`,
      checkedAt,
      sourceUrl: safeUrl,
    };
  }

  // Step 2: Use Gemini url_context to inspect public page details if direct HTML metadata was absent
  try {
    const interaction = await ai.interactions.create({
      model: MODEL_PRIMARY,
      input: `Read the public product listing at ${safeUrl}.
Extract ONLY facts explicitly visible on the page:
- currentPriceInr (integer INR, or 0 if unavailable / blocked)
- availability ("In Stock", "Limited Stock", "Out of Stock", "Check with Dealer", or "Unknown")
- modelMatched (boolean if "${params.expectedModelNumber || ''}" appears on the page)
- note (1 sentence explaining what was verified or why verification is required)

Return ONLY JSON:
{ "currentPriceInr": 0, "availability": "Unknown", "modelMatched": false, "note": "..." }`,
      tools: [{ type: 'url_context' }],
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const parsed = extractGroundedJson<{
      currentPriceInr?: number;
      availability?: string;
      modelMatched?: boolean;
      note?: string;
    }>(interaction.output_text || '');

    const price = Math.round(Number(parsed?.currentPriceInr) || 0);
    if (price > 500) {
      return {
        verified: true,
        provenance: 'Verified retailer page',
        extractedPriceInr: price,
        availability:
          parsed?.availability === 'In Stock' ||
          parsed?.availability === 'Limited Stock' ||
          parsed?.availability === 'Out of Stock'
            ? parsed.availability
            : 'In Stock',
        modelMatched: typeof parsed?.modelMatched === 'boolean' ? parsed.modelMatched : null,
        pageTitle,
        verificationNote:
          parsed?.note || 'Verified via Gemini URL Context inspection of the public product page.',
        checkedAt,
        sourceUrl: safeUrl,
      };
    }
  } catch {
    // Fall through cleanly to Verification required
  }

  return {
    verified: false,
    provenance: 'Verification required',
    extractedPriceInr: null,
    availability: 'Check with Dealer',
    modelMatched: null,
    pageTitle,
    verificationNote: blockedBySite
      ? `Retailer restricted automated inspection (HTTP ${httpStatus || 'blocked'}). Open the official listing link directly to verify live checkout price and delivery to your PIN code.`
      : 'Could not confirm structured checkout price on this page. Open the retailer URL directly to verify live pricing.',
    checkedAt,
    sourceUrl: safeUrl,
  };
}

/**
 * Tool 4: discoverLocalVendors — Real Google Maps Grounding (separate call as required by Gemini API).
 * Returns authorized dealers, showrooms, and local vendors with mandatory clickable Google Maps links.
 */
export async function discoverLocalVendorsMaps(
  ai: GoogleGenAI,
  params: {
    query: string;
    city?: string;
    areaOrPin?: string;
    category?: string;
  }
): Promise<{
  summary: string;
  dealers: LocalDealerResult[];
  sources: GroundedSource[];
  searchedAt: string;
}> {
  const city = params.city || 'Hyderabad';
  const area = params.areaOrPin ? `${params.areaOrPin}, ` : '';
  const coords = resolveIndianCoords(`${area}${city}`);
  const nowIso = new Date().toISOString();

  // Call 1: Dedicated Google Maps grounding call (cannot combine with google_search or JSON response_format)
  const mapsInteraction = await ai.interactions.create({
    model: MODEL_PRIMARY,
    input: `Find 6 real, currently operating authorized dealers, retail showrooms, or local vendors near ${area}${city}, India for: "${params.query}".
For each business, list its exact name, full address/area, Google rating, review count, opening hours, phone number (if listed on Maps), official website (if listed), and why it is relevant for buyers comparing prices or requesting quotations.`,
    tools: [
      {
        type: 'google_maps',
        latitude: coords.lat,
        longitude: coords.lng,
      },
    ],
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const { sources, mapsPlaces } = extractAllCitations(mapsInteraction as { steps?: unknown[] });

  // Call 2: Fast local structuring pass preserving exact verified Maps place URLs & review snippets
  const structureTurn = await ai.interactions.create({
    model: MODEL_PRIMARY,
    input: `Structure these real Google Maps businesses into JSON. NEVER invent phone numbers, addresses, or websites that were not in the input. Match each business to its exact Google Maps URL from the places list if present.

Google Maps Place Metadata:
${JSON.stringify(mapsPlaces, null, 2).slice(0, 4000)}

Google Maps Narrative Findings:
${(mapsInteraction.output_text || '').slice(0, 8000)}`,
    generation_config: { thinking_level: 'minimal' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          dealers: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                category: { type: 'string' },
                address: { type: 'string' },
                area: { type: 'string' },
                rating: { type: 'number' },
                reviewCount: { type: 'number' },
                phone: { type: 'string' },
                websiteUrl: { type: 'string' },
                mapsUrl: { type: 'string' },
                hours: { type: 'string' },
                notes: { type: 'string' },
              },
              required: ['name', 'address'],
            },
          },
        },
        required: ['summary', 'dealers'],
      },
    },
    store: false,
  });

  const parsed = extractGroundedJson<{ summary?: string; dealers?: Array<Record<string, unknown>> }>(
    structureTurn.output_text || ''
  );

  const dealers: LocalDealerResult[] = (parsed?.dealers ?? [])
    .map((d, idx) => {
      const name = String(d.name || '').trim();
      if (!name) return null;
      const matchedPlace = mapsPlaces.find(
        (mp) =>
          mp.name.toLowerCase().includes(name.toLowerCase().slice(0, 12)) ||
          name.toLowerCase().includes(mp.name.toLowerCase().slice(0, 12))
      );
      const mapsUrl =
        sanitizeHttpUrl(d.mapsUrl) ??
        matchedPlace?.url ??
        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${city}`)}`;

      const rawRating = Number(d.rating);
      const rating =
        Number.isFinite(rawRating) && rawRating > 0 && rawRating <= 5
          ? Number(rawRating.toFixed(1))
          : undefined;

      return {
        id: `dealer-${Date.now().toString(36)}-${idx}`,
        name,
        category: String(d.category || params.category || 'Authorized Dealer').trim(),
        address: String(d.address || `${area}${city}`).trim(),
        city,
        area: typeof d.area === 'string' && d.area.trim() ? d.area.trim() : undefined,
        rating,
        reviewCount: Number(d.reviewCount) > 0 ? Math.round(Number(d.reviewCount)) : undefined,
        reviewSnippets: matchedPlace?.snippets ?? [],
        phone: typeof d.phone === 'string' && d.phone.trim() ? d.phone.trim() : undefined,
        websiteUrl: sanitizeHttpUrl(d.websiteUrl),
        mapsUrl,
        hours: typeof d.hours === 'string' && d.hours.trim() ? d.hours.trim() : undefined,
        notes: typeof d.notes === 'string' && d.notes.trim() ? d.notes.trim() : undefined,
        retrievedAt: nowIso,
      } as LocalDealerResult;
    })
    .filter((d): d is LocalDealerResult => d !== null);

  return {
    summary:
      parsed?.summary ||
      `Found ${dealers.length} real local dealers near ${area}${city} via Google Maps.`,
    dealers,
    sources: deduplicateSources([
      ...sources,
      ...dealers.filter((d) => d.mapsUrl).map((d) => ({ url: d.mapsUrl, title: d.name })),
    ]),
    searchedAt: nowIso,
  };
}

/**
 * Tool 5: generateBudgetScenarios — Generates comprehensive multi-tier Indian procurement
 * scenarios (Economy, Balanced, Premium, Best Value, Lowest Possible, Preferred Brand)
 * grounded in active project constraints & confirmed purchases.
 */
export async function generateLiveBudgetScenarios(
  ai: GoogleGenAI,
  params: {
    project: Partial<Project>;
    totalBudgetInr: number;
    preferredBrands?: string[];
    focusNote?: string;
    preserveConfirmed?: boolean;
  }
): Promise<{ scenarios: BudgetScenario[]; generatedAt: string }> {
  const budget = Math.max(100000, Math.round(Number(params.totalBudgetInr) || 1500000));
  const confirmedItems = (params.project.budgetItems ?? []).filter(
    (b) => b.status === 'Confirmed' || b.status === 'Paid'
  );
  const generatedAt = new Date().toISOString();

  const interaction = await ai.interactions.create({
    model: MODEL_PRIMARY,
    input: `Create 4 complete, realistic Indian INR procurement & interior/event budget scenarios for:
Project: ${params.project.name || 'NestFlow Project'} (${params.project.type || 'Residential Interior Design'})
Location: ${params.project.location || 'Hyderabad, India'}
Target Total Budget: ₹${budget.toLocaleString('en-IN')}
Preferred Brands: ${(params.preferredBrands ?? []).join(', ') || 'Open to top reliable Indian brands'}
Focus / User Prompt: ${params.focusNote || 'Cover key residential appliances, furniture, modular woodwork, lighting, and decor/event essentials'}
Confirmed/Locked Commitments (DO NOT reduce or alter these amounts if preserveConfirmed is true):
${JSON.stringify(
  confirmedItems.map((c) => ({
    category: c.category,
    title: c.title,
    amountInr: c.confirmedInr || c.estimatedInr,
  }))
)}

Return 4 scenarios with types: "Economy", "Balanced", "Best Value", "Premium".
Every line item must have realistic Hyderabad/India pricing, category, itemName, brandOrVendor, estimatedInr, isMandatory, isConfirmedLocked, and a concise rationale.`,
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          scenarios: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: {
                  type: 'string',
                  enum: [
                    'Economy',
                    'Balanced',
                    'Premium',
                    'Best Value',
                    'Lowest Possible',
                    'Preferred Brand',
                  ],
                },
                name: { type: 'string' },
                summary: { type: 'string' },
                contingencyInr: { type: 'number' },
                lines: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      category: { type: 'string' },
                      itemName: { type: 'string' },
                      brandOrVendor: { type: 'string' },
                      estimatedInr: { type: 'number' },
                      isMandatory: { type: 'boolean' },
                      isConfirmedLocked: { type: 'boolean' },
                      rationale: { type: 'string' },
                    },
                    required: ['category', 'itemName', 'estimatedInr', 'isMandatory', 'rationale'],
                  },
                },
              },
              required: ['type', 'name', 'summary', 'contingencyInr', 'lines'],
            },
          },
        },
        required: ['scenarios'],
      },
    },
    store: false,
  });

  const parsed = extractGroundedJson<{ scenarios?: Array<Record<string, unknown>> }>(
    interaction.output_text || ''
  );

  const scenarios: BudgetScenario[] = (parsed?.scenarios ?? []).map((sc, idx) => {
    const rawLines = Array.isArray(sc.lines) ? sc.lines : [];
    const lines: BudgetScenarioLine[] = rawLines.map((l: Record<string, unknown>) => ({
      category: String(l.category || 'General'),
      itemName: String(l.itemName || 'Line Item'),
      brandOrVendor: typeof l.brandOrVendor === 'string' ? l.brandOrVendor : undefined,
      estimatedInr: Math.max(0, Math.round(Number(l.estimatedInr) || 0)),
      provenance: l.isConfirmedLocked ? 'User-entered price' : 'AI estimate',
      isMandatory: Boolean(l.isMandatory),
      isConfirmedLocked: Boolean(l.isConfirmedLocked),
      rationale: String(l.rationale || ''),
    }));

    return {
      id: `sc-live-${Date.now().toString(36)}-${idx}`,
      type: (sc.type as BudgetScenario['type']) || 'Balanced',
      name: String(sc.name || `${sc.type || 'Balanced'} Plan`),
      summary: String(sc.summary || ''),
      lines,
      contingencyInr: Math.max(0, Math.round(Number(sc.contingencyInr) || budget * 0.05)),
      generatedAt,
    };
  });

  return {
    scenarios:
      scenarios.length > 0
        ? scenarios
        : params.project.budgetItems
        ? buildBaselineBudgetScenarios(params.project as Project)
        : [],
    generatedAt,
  };
}

/**
 * Main Autonomous Procurement Agent Orchestrator supporting 3 modes:
 * - 'quick': Fast live Google Search product & price lookup
 * - 'deep': Multi-step live product search + cross-retailer price check + local Maps dealer discovery
 * - 'agent': Genuine Gemini Function Calling loop selecting and executing real backend tools
 */
export async function runProcurementAgent(
  ai: GoogleGenAI,
  params: {
    prompt: string;
    mode: ResearchMode;
    projectContext: {
      name: string;
      type: string;
      location: string;
      totalBudgetInr: number;
      remainingBudgetInr?: number;
      stylePreference?: string;
      shortlistedNames?: string[];
    };
    history?: Array<{ role: string; content: string }>;
    maxBudgetOverrideInr?: number;
    senderName?: string;
  }
): Promise<{
  reply: string;
  mode: ResearchMode;
  steps: ProcurementStepLog[];
  products: ResearchedProduct[];
  localDealers: LocalDealerResult[];
  quotationDrafts: QuotationRequestRecord[];
  budgetScenarios: BudgetScenario[];
  sources: GroundedSource[];
  retrievedAt: string;
}> {
  const steps: ProcurementStepLog[] = [];
  let products: ResearchedProduct[] = [];
  let localDealers: LocalDealerResult[] = [];
  const quotationDrafts: QuotationRequestRecord[] = [];
  let budgetScenarios: BudgetScenario[] = [];
  const collectedSources: GroundedSource[] = [];

  const city = params.projectContext.location || 'Hyderabad, India';
  const senderName = params.senderName || 'Project Owner';

  // Extract explicit budget mentioned in user prompt (e.g. "under ₹1,20,000" or "under 15 lakh")
  let extractedMaxBudget = params.maxBudgetOverrideInr;
  if (!extractedMaxBudget) {
    const lakhMatch = /(\d+(?:\.\d+)?)\s*(?:lakh|lac)/i.exec(params.prompt);
    const inrMatch = /(?:₹|rs\.?|inr|under|below|within)\s*([\d,]{4,10})/i.exec(params.prompt);
    if (lakhMatch) {
      extractedMaxBudget = Math.round(Number(lakhMatch[1]) * 100000);
    } else if (inrMatch) {
      extractedMaxBudget = Math.round(Number(inrMatch[1].replace(/,/g, '')));
    }
  }

  // Helper to execute a real backend procurement tool and log honest completion
  const executeTool = async (name: string, args: Record<string, unknown>) => {
    const startedAt = new Date().toISOString();
    try {
      if (name === 'searchProducts') {
        const res = await searchProductsLive(ai, {
          query: String(args.query || params.prompt),
          category: typeof args.category === 'string' ? args.category : undefined,
          city: typeof args.city === 'string' ? args.city : city,
          maxBudgetInr: Number(args.maxBudgetInr) || extractedMaxBudget,
          deep: params.mode !== 'quick',
        });
        products = res.products;
        collectedSources.push(...res.sources);
        steps.push({
          tool: 'searchProducts',
          label: `Live Google Search: "${String(args.query || params.prompt).slice(0, 64)}"`,
          status: res.products.length > 0 ? 'completed' : 'partial',
          detail: `Found ${res.products.length} real models with ${res.sources.length} grounded web sources.`,
          timestamp: startedAt,
        });
        return { summary: res.summary, productCount: res.products.length, models: res.products.map((p) => `${p.brand} ${p.modelNumber}`) };
      }

      if (name === 'searchRetailers') {
        const target = products[0];
        const productName = String(args.productName || target?.name || params.prompt);
        const modelNumber = String(args.modelNumber || target?.modelNumber || '');
        const res = await searchRetailersForModel(ai, {
          productName,
          brand: target?.brand,
          modelNumber: modelNumber || productName,
          city,
        });
        collectedSources.push(...res.sources);
        if (target && res.offers.length > 0) {
          const merged = [...target.offers];
          for (const offer of res.offers) {
            if (!merged.some((m) => m.retailer.toLowerCase() === offer.retailer.toLowerCase())) {
              merged.push(offer);
            }
          }
          products = products.map((p) => (p.id === target.id ? { ...p, offers: merged } : p));
        }
        steps.push({
          tool: 'searchRetailers',
          label: `Compared Indian retailers for ${modelNumber || productName}`,
          status: res.offers.length > 0 ? 'completed' : 'partial',
          detail: `Checked ${res.offers.length} retailer listings; lowest observed ${
            res.comparison.lowestPriceInr > 0
              ? `₹${res.comparison.lowestPriceInr.toLocaleString('en-IN')}`
              : 'unavailable'
          }.`,
          timestamp: startedAt,
        });
        return { offersFound: res.offers.length, lowestPriceInr: res.comparison.lowestPriceInr };
      }

      if (name === 'discoverLocalVendors') {
        const q = String(args.query || `${params.prompt} authorized showroom dealer`);
        const res = await discoverLocalVendorsMaps(ai, {
          query: q,
          city: typeof args.city === 'string' ? args.city : city,
          category: typeof args.category === 'string' ? args.category : undefined,
        });
        localDealers = res.dealers;
        collectedSources.push(...res.sources);
        steps.push({
          tool: 'discoverLocalVendors',
          label: `Google Maps local dealer search in ${city}`,
          status: res.dealers.length > 0 ? 'completed' : 'partial',
          detail: `Discovered ${res.dealers.length} real local dealers/showrooms with Google Maps links.`,
          timestamp: startedAt,
        });
        return { dealerCount: res.dealers.length, dealers: res.dealers.map((d) => d.name) };
      }

      if (name === 'generateBudgetScenarios') {
        const res = await generateLiveBudgetScenarios(ai, {
          project: {
            name: params.projectContext.name,
            type: params.projectContext.type as Project['type'],
            location: city,
          },
          totalBudgetInr:
            Number(args.totalBudgetInr) || extractedMaxBudget || params.projectContext.totalBudgetInr,
          focusNote: String(args.focusNote || params.prompt),
        });
        budgetScenarios = res.scenarios;
        steps.push({
          tool: 'generateBudgetScenarios',
          label: `Generated ${res.scenarios.length} INR budget scenarios`,
          status: res.scenarios.length > 0 ? 'completed' : 'partial',
          detail: `Built Economy, Balanced, Best Value, and Premium options within project budget.`,
          timestamp: startedAt,
        });
        return { scenarioCount: res.scenarios.length };
      }

      if (name === 'createQuotationDraft') {
        const vendorName = String(
          args.vendorName || localDealers[0]?.name || 'Authorized Regional Dealer'
        );
        const productOrScope = String(
          args.productOrScope || products[0]?.name || params.prompt
        );
        const modelNumber =
          typeof args.modelNumber === 'string' ? args.modelNumber : products[0]?.modelNumber;
        const draft = buildRfqEmailDraft({
          vendorName,
          productOrScope,
          modelNumber,
          location: city,
          projectName: params.projectContext.name,
          senderName,
          maxBudgetInr: extractedMaxBudget,
          includeMaxBudget: false, // Privacy rule: never reveal max budget unless explicitly opted in
        });
        const record: QuotationRequestRecord = {
          id: `rfq-${Date.now().toString(36)}-${quotationDrafts.length}`,
          vendorName,
          vendorPhone: localDealers[0]?.phone,
          vendorWebsite: localDealers[0]?.websiteUrl || localDealers[0]?.mapsUrl,
          productOrScope,
          modelNumber,
          status: 'Quotation drafted',
          subject: draft.subject,
          body: draft.body,
          disclosedMaxBudget: false,
          updatedAt: new Date().toISOString(),
        };
        quotationDrafts.push(record);
        steps.push({
          tool: 'createQuotationDraft',
          label: `Drafted RFQ email for ${vendorName}`,
          status: 'completed',
          detail: 'Prepared formal quotation email without disclosing your maximum budget.',
          timestamp: startedAt,
        });
        return { vendorName, subject: draft.subject, status: 'Quotation drafted' };
      }

      return { ignored: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Tool execution error';
      steps.push({
        tool: name,
        label: `Attempted ${name}`,
        status: 'failed',
        detail: msg,
        timestamp: startedAt,
      });
      return { error: msg };
    }
  };

  if (params.mode === 'quick') {
    await executeTool('searchProducts', {
      query: params.prompt,
      city,
      maxBudgetInr: extractedMaxBudget,
    });
  } else if (params.mode === 'deep') {
    // Run live Google Search (products + multi-retailer pricing) and Google Maps (local dealers) in parallel!
    await Promise.all([
      executeTool('searchProducts', {
        query: params.prompt,
        city,
        maxBudgetInr: extractedMaxBudget,
      }),
      executeTool('discoverLocalVendors', {
        query: `${params.prompt.slice(0, 120)} authorized dealers showrooms`,
        city,
      }),
    ]);
  } else {
    // 'agent' mode: Genuine Gemini Function Calling to choose and invoke real backend tools
    const historyBlock = (params.history ?? [])
      .slice(-4)
      .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content.slice(0, 400)}`)
      .join('\n');

    const plannerInteraction = await ai.interactions.create({
      model: MODEL_PRIMARY,
      input: `Active Project: ${params.projectContext.name} (${params.projectContext.type}) in ${city}
Total Project Budget: ₹${params.projectContext.totalBudgetInr.toLocaleString('en-IN')}
${extractedMaxBudget ? `Detected Request Budget Cap: ₹${extractedMaxBudget.toLocaleString('en-IN')}` : ''}
${params.projectContext.shortlistedNames?.length ? `Previously Shortlisted: ${params.projectContext.shortlistedNames.join(', ')}` : ''}
${historyBlock ? `\nConversation History:\n${historyBlock}` : ''}

User Request: ${params.prompt}

Choose the exact real procurement tools needed to answer this request thoroughly (you may call multiple tools such as searchProducts + discoverLocalVendors + createQuotationDraft or generateBudgetScenarios).`,
      system_instruction:
        'You are the NestFlow AI Autonomous Procurement Agent for India (INR). Always invoke the appropriate real tools instead of guessing live prices, stock, or local dealers. For product shopping requests, call searchProducts and discoverLocalVendors. If the user asks for quotations or offline dealer quotes, also call createQuotationDraft. If the user asks for multi-tier budgets, call generateBudgetScenarios.',
      tools: [
        {
          type: 'function',
          name: 'searchProducts',
          description: 'Perform a live Google Search for Indian market products, exact model numbers, specifications, and multi-retailer INR prices.',
          parameters: {
            type: 'object',
            properties: {
              query: { type: 'string' },
              category: { type: 'string' },
              city: { type: 'string' },
              maxBudgetInr: { type: 'number' },
            },
            required: ['query'],
          },
        },
        {
          type: 'function',
          name: 'discoverLocalVendors',
          description: 'Discover real local authorized dealers, showrooms, or service vendors near the user city using Google Maps.',
          parameters: {
            type: 'object',
            properties: {
              query: { type: 'string' },
              city: { type: 'string' },
              category: { type: 'string' },
            },
            required: ['query'],
          },
        },
        {
          type: 'function',
          name: 'generateBudgetScenarios',
          description: 'Generate multi-tier Economy, Balanced, Best Value, and Premium INR budget scenarios for a project.',
          parameters: {
            type: 'object',
            properties: {
              totalBudgetInr: { type: 'number' },
              focusNote: { type: 'string' },
            },
            required: ['focusNote'],
          },
        },
        {
          type: 'function',
          name: 'createQuotationDraft',
          description: 'Create a formal Request for Quotation (RFQ) email draft for an offline dealer or custom vendor without revealing user max budget.',
          parameters: {
            type: 'object',
            properties: {
              vendorName: { type: 'string' },
              productOrScope: { type: 'string' },
              modelNumber: { type: 'string' },
            },
            required: ['productOrScope'],
          },
        },
      ],
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });

    // Extract actual function calls emitted by Gemini
    const calledFunctions: Array<{ name: string; args: Record<string, unknown> }> = [];
    const outputs = Array.isArray((plannerInteraction as { outputs?: unknown[] }).outputs)
      ? ((plannerInteraction as { outputs?: unknown[] }).outputs as Array<Record<string, unknown>>)
      : [];
    for (const out of outputs) {
      if (out?.type === 'function_call' && typeof out.name === 'string') {
        calledFunctions.push({
          name: out.name,
          args: (out.arguments && typeof out.arguments === 'object'
            ? out.arguments
            : {}) as Record<string, unknown>,
        });
      }
    }

    // Fallback if model returned direct text without tool calls on a shopping query
    if (calledFunctions.length === 0) {
      if (/budget|scenario|lakh|interior plan/i.test(params.prompt) && !/tv|television|fridge|refrigerator|sofa|ac/i.test(params.prompt)) {
        calledFunctions.push({ name: 'generateBudgetScenarios', args: { focusNote: params.prompt } });
      } else {
        calledFunctions.push({ name: 'searchProducts', args: { query: params.prompt, city } });
        calledFunctions.push({ name: 'discoverLocalVendors', args: { query: `${params.prompt.slice(0, 120)} authorized dealers`, city } });
      }
    }

    // Run independent research tools in parallel, then run dependent RFQ drafting
    const parallelTools = calledFunctions.filter((f) => f.name !== 'createQuotationDraft');
    const rfqTools = calledFunctions.filter((f) => f.name === 'createQuotationDraft');
    await Promise.all(parallelTools.map((fn) => executeTool(fn.name, fn.args)));
    for (const fn of rfqTools) {
      await executeTool(fn.name, fn.args);
    }

    // In agent mode, if we found products & local dealers and user asked about offline quotes/RFQs, draft an RFQ automatically
    if (
      quotationDrafts.length === 0 &&
      localDealers.length > 0 &&
      /quote|quotation|rfq|dealer|offline|negotiate/i.test(params.prompt)
    ) {
      await executeTool('createQuotationDraft', {
        vendorName: localDealers[0].name,
        productOrScope: products[0]?.name || params.prompt,
        modelNumber: products[0]?.modelNumber,
      });
    }
  }

  // Final synthesis grounded strictly in real tool outputs
  const rankedProducts = rankResearchedProducts(products, extractedMaxBudget, false);
  const topProduct = rankedProducts[0];
  const topCmp = topProduct ? compareRetailerOffers(topProduct.offers, false) : null;

  const synthesisTurn = await ai.interactions.create({
    model: MODEL_PRIMARY,
    input: `Write a crisp, high-signal procurement briefing for the user based ONLY on the real retrieved tool results below.
NEVER invent prices, retailers, or warranties that are not present in the data.
Format cleanly with short plain-text section headings (no markdown ### hashes or ** asterisks) and concise bullet points starting with "•".
Clearly call out:
- Top recommended model (with exact model number and best observed INR price)
- Multi-retailer comparison takeaways & any price unavailable items
- Local ${city} dealer options if found
- Clear next actions (e.g. verify checkout page, draft RFQ for offline dealers, add to ${params.projectContext.name} budget, or set a price alert).

User Request: ${params.prompt}
Real Products Found: ${JSON.stringify(
      rankedProducts.map((p) => ({
        name: p.name,
        brand: p.brand,
        modelNumber: p.modelNumber,
        tag: p.recommendationTag,
        score: p.recommendationScore,
        offers: p.offers.map((o) => ({
          retailer: o.retailer,
          priceInr: o.listedPriceInr,
          provenance: o.provenance,
          conditionalOfferInr: o.conditionalOfferInr,
        })),
      }))
    ).slice(0, 6000)}
Top Comparison Summary: ${JSON.stringify(topCmp)}
Local Dealers Found: ${JSON.stringify(localDealers.slice(0, 4).map((d) => ({ name: d.name, area: d.area || d.address, rating: d.rating })))}
Budget Scenarios Generated: ${budgetScenarios.length}
Quotation Drafts Prepared: ${quotationDrafts.length}`,
    generation_config: { thinking_level: 'minimal' },
    store: false,
  });

  return {
    reply:
      synthesisTurn.output_text?.trim() ||
      `Completed ${steps.length} live market intelligence step(s) for "${params.prompt}".`,
    mode: params.mode,
    steps,
    products: rankedProducts,
    localDealers,
    quotationDrafts,
    budgetScenarios,
    sources: deduplicateSources(collectedSources),
    retrievedAt: new Date().toISOString(),
  };
}

/**
 * Dedicated Gemini Google Search + URL Context Price Compare & Best-Pick Tool.
 * Performs live Google Search across Indian retailers (plus optional user-pasted URLs),
 * compares prices side-by-side, and deterministically scores & recommends the Best Pick.
 */
export async function runGeminiPriceCompare(
  ai: GoogleGenAI,
  params: {
    query: string;
    city: string;
    maxBudgetInr?: number | null;
    priority: PriceComparePriority;
    manualUrls?: string[];
  }
): Promise<PriceCompareReport> {
  const searchedAt = new Date().toISOString();
  const cleanQuery = params.query.trim().slice(0, 260);
  const city = (params.city || 'Hyderabad').trim().slice(0, 80);
  const maxBudgetInr =
    typeof params.maxBudgetInr === 'number' && Number.isFinite(params.maxBudgetInr) && params.maxBudgetInr > 0
      ? Math.round(params.maxBudgetInr)
      : null;

  const safeManualUrls: string[] = [];
  if (Array.isArray(params.manualUrls)) {
    for (const rawUrl of params.manualUrls.slice(0, 3)) {
      if (typeof rawUrl !== 'string' || !rawUrl.trim()) continue;
      const safe = assertSafePublicUrl(rawUrl.trim());
      if (safe && !safeManualUrls.includes(safe)) {
        safeManualUrls.push(safe);
      }
    }
  }

  const priorityInstructions: Record<PriceComparePriority, string> = {
    best_value: 'Prioritize Best Overall Value (balance of price, warranty, specs, and trusted seller).',
    lowest_price: 'Prioritize the Lowest Verified Effective Price in INR.',
    quality_warranty: 'Prioritize Authorized/Official Stores, longest warranty, and top build quality.',
    fastest_delivery: 'Prioritize fastest delivery or same-day local store availability in the city.',
  };

  const manualLinksBlock =
    safeManualUrls.length > 0
      ? `\nAlso inspect and include these specific user-provided URLs in your comparison if accessible:\n${safeManualUrls
          .map((u, i) => `${i + 1}. ${u}`)
          .join('\n')}\n`
      : '';

  const prompt = `You are a live Indian market price comparison specialist.
Use Google Search RIGHT NOW to find real, current Indian retail prices in INR for:
"${cleanQuery}" in ${city}, India.
${maxBudgetInr ? `User Max Budget: INR ${maxBudgetInr.toLocaleString('en-IN')}.` : 'No fixed max budget specified.'}
User Priority: ${priorityInstructions[params.priority]}
${manualLinksBlock}
Search across relevant Indian retailers and sellers (such as Amazon India, Flipkart, Croma, Reliance Digital, Vijay Sales, Tata Cliq, IKEA India, Pepperfry, Urban Ladder, official brand stores, or local ${city} retailers/vendors depending on the item).

STRICT HONESTY RULES:
1. Return ONLY real products, exact model numbers/variants, and real retailers found via live search.
2. NEVER invent prices. If a retailer does not publish a numeric price publicly, set listedPriceInr to null and provenance to "Price unavailable".
3. Include 4 to 7 distinct retailer offers (comparing the same exact model across stores, or the closest top competing models if the query is broad).
4. Provide actual source URLs from your search results when available.
5. Clearly pick the single best option for the user's priority and explain why in plain, concise points (no markdown bold ** or ### headers).

Return ONLY valid JSON matching this exact structure:
{
  "querySummary": "1 concise sentence summarizing what was compared in India",
  "bestPickRetailer": "Exact winning retailer name from offers",
  "bestPickModel": "Exact winning model number or variant",
  "verdictHeadline": "1 clear plain-text headline saying which option is best and why",
  "whyBest": ["Concise reason 1", "Concise reason 2", "Concise reason 3"],
  "tradeoffs": ["Honest watch-out or trade-off 1"],
  "cheaperAlternative": {
    "productName": "Optional lower-cost model or retailer",
    "retailer": "Retailer name",
    "effectivePriceInr": 75000,
    "reason": "1 sentence on why this saves money",
    "sourceUrl": "https://..."
  },
  "offers": [
    {
      "productName": "Full product or service name",
      "brand": "Brand name",
      "modelNumber": "Exact SKU/model number",
      "retailer": "Retailer or vendor name",
      "channel": "Online | Offline | Official Store",
      "listedPriceInr": 89990,
      "mrpInr": 124990,
      "shippingInr": 0,
      "warranty": "e.g. 2 years brand warranty",
      "deliveryEstimate": "e.g. 2-4 days in Hyderabad",
      "availability": "In Stock | Limited Stock | Check availability",
      "bankOfferNote": "Optional bank/card offer note kept separate from base price",
      "provenance": "Live search result | Verified retailer page | Price unavailable",
      "sourceUrl": "https://..."
    }
  ],
  "buyingAdvice": ["Practical tip 1 for buying in India", "Practical tip 2"]
}`;

  const tools: Array<{ type: 'google_search' } | { type: 'url_context' }> =
    safeManualUrls.length > 0
      ? [{ type: 'google_search' }, { type: 'url_context' }]
      : [{ type: 'google_search' }];

  const searchInteraction = await ai.interactions.create({
    model: MODEL_PRIMARY,
    input: prompt,
    tools,
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const groundedSources = [
    ...extractAllCitations(searchInteraction as { steps?: unknown[]; outputs?: unknown[] }).sources,
  ];
  for (const u of safeManualUrls) {
    if (!groundedSources.some((s) => s.url === u)) {
      groundedSources.unshift({ title: new URL(u).hostname, url: u });
    }
  }

  let parsed = extractGroundedJson<RawCompareResponseInput>(searchInteraction.output_text || '');

  if (!parsed || !Array.isArray(parsed.offers) || parsed.offers.length === 0) {
    const structTurn = await ai.interactions.create({
      model: MODEL_PRIMARY,
      input: `Extract ONLY factual price comparison JSON from these live Google Search notes (do not invent any prices; use null if unavailable):\n\n${(
        searchInteraction.output_text || ''
      ).slice(0, 9000)}`,
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            querySummary: { type: 'string' },
            bestPickRetailer: { type: 'string' },
            bestPickModel: { type: 'string' },
            verdictHeadline: { type: 'string' },
            whyBest: { type: 'array', items: { type: 'string' } },
            tradeoffs: { type: 'array', items: { type: 'string' } },
            offers: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  productName: { type: 'string' },
                  brand: { type: 'string' },
                  modelNumber: { type: 'string' },
                  retailer: { type: 'string' },
                  channel: { type: 'string' },
                  listedPriceInr: { type: 'number' },
                  mrpInr: { type: 'number' },
                  shippingInr: { type: 'number' },
                  warranty: { type: 'string' },
                  deliveryEstimate: { type: 'string' },
                  availability: { type: 'string' },
                  bankOfferNote: { type: 'string' },
                  provenance: { type: 'string' },
                  sourceUrl: { type: 'string' },
                },
              },
            },
            buyingAdvice: { type: 'array', items: { type: 'string' } },
          },
          required: ['offers'],
        },
      },
      store: false,
    });
    parsed = extractGroundedJson<RawCompareResponseInput>(structTurn.output_text || '') ?? {
      offers: [],
    };
  }

  // Fill in matching grounded source URLs when an offer mentions a retailer whose domain appeared in grounding
  const enrichedOffers = (parsed.offers || []).map((offer) => {
    if (offer.sourceUrl && assertSafePublicUrl(offer.sourceUrl)) {
      return offer;
    }
    const rKey = (offer.retailer || '').toLowerCase().split(/\s+/)[0] || '';
    const matched =
      rKey.length >= 3
        ? groundedSources.find(
            (s) => s.url.toLowerCase().includes(rKey) || s.title.toLowerCase().includes(rKey)
          )
        : undefined;
    return matched ? { ...offer, sourceUrl: matched.url } : offer;
  });

  // Collect validated store URLs returned on offers/alternatives so Live Grounding sources are always complete
  for (const offer of enrichedOffers) {
    const safeOfferUrl = offer.sourceUrl ? assertSafePublicUrl(offer.sourceUrl) : null;
    if (safeOfferUrl && !groundedSources.some((s) => s.url === safeOfferUrl)) {
      groundedSources.push({
        title: `${offer.retailer || new URL(safeOfferUrl).hostname} — ${offer.productName || cleanQuery}`.slice(
          0,
          90
        ),
        url: safeOfferUrl,
      });
    }
  }
  const safeAltUrl = parsed.cheaperAlternative?.sourceUrl
    ? assertSafePublicUrl(parsed.cheaperAlternative.sourceUrl)
    : null;
  if (safeAltUrl && !groundedSources.some((s) => s.url === safeAltUrl)) {
    groundedSources.push({
      title: `${parsed.cheaperAlternative?.retailer || new URL(safeAltUrl).hostname} — ${
        parsed.cheaperAlternative?.productName || cleanQuery
      }`.slice(0, 90),
      url: safeAltUrl,
    });
  }

  return normalizeAndRankPriceCompare({
    query: cleanQuery,
    city,
    maxBudgetInr,
    priority: params.priority,
    manualUrls: safeManualUrls,
    searchedAt,
    raw: {
      ...parsed,
      offers: enrichedOffers,
    },
    sources: deduplicateSources(groundedSources),
  });
}

export {
  buildNegotiationEmailDraft,
  buildRfqEmailDraft,
  optimizeBudgetLinesWithConstraints,
  type BudgetConstraintConfig,
};
