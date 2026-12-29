import type { GroundedSource, QuotationExtraction, Vendor, VendorCategory } from '../types';

const VALID_VENDOR_CATEGORIES: VendorCategory[] = [
  'Venue',
  'Catering',
  'Decoration',
  'Photography',
  'Furniture',
  'Lighting',
  'Entertainment',
  'Interior Design',
];

/**
 * Allows only safe http/https URLs so external citations from web search
 * can never inject javascript: or data: links.
 */
export function sanitizeHttpUrl(rawUrl: unknown): string | undefined {
  if (typeof rawUrl !== 'string') return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * Extracts a JSON object from raw Gemini output text (supporting markdown fences
 * or leading/trailing prose when search grounding is active).
 */
export function extractGroundedJson<T = Record<string, unknown>>(rawText: string): T | null {
  if (typeof rawText !== 'string' || !rawText.trim()) return null;
  const trimmed = rawText.trim();

  // 1. Direct JSON parse
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // continue
  }

  // 2. Markdown ```json ... ``` fence
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenceMatch && fenceMatch[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim()) as T;
    } catch {
      // continue
    }
  }

  // 3. First outermost { ... } block
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as T;
    } catch {
      return null;
    }
  }

  return null;
}

export function deduplicateSources(rawSources: Array<{ url?: string; title?: string }>): GroundedSource[] {
  const seen = new Map<string, GroundedSource>();
  for (const src of rawSources) {
    const safeUrl = sanitizeHttpUrl(src.url);
    if (!safeUrl || seen.has(safeUrl)) continue;
    let fallbackTitle = safeUrl;
    try {
      fallbackTitle = new URL(safeUrl).hostname.replace(/^www\./, '');
    } catch {
      // keep url
    }
    seen.set(safeUrl, {
      url: safeUrl,
      title: (src.title || '').trim() || fallbackTitle,
    });
  }
  return Array.from(seen.values());
}

export function normalizeCategory(raw: unknown, fallback: VendorCategory = 'Interior Design'): VendorCategory {
  if (typeof raw === 'string') {
    const found = VALID_VENDOR_CATEGORIES.find(
      (c) => c.toLowerCase() === raw.trim().toLowerCase()
    );
    if (found) return found;
  }
  return fallback;
}

export function normalizeSearchedVendors(
  rawList: unknown,
  defaultCity: string,
  fallbackCategory: VendorCategory,
  sources: GroundedSource[]
): Vendor[] {
  if (!Array.isArray(rawList)) return [];
  const nowIso = new Date().toISOString();

  return rawList
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const name = String(item.name || '').trim();
      if (!name) return null;

      const rawPrice = Number(item.startingPriceInr);
      const startingPriceInr = Number.isFinite(rawPrice) && rawPrice >= 0 ? Math.round(rawPrice) : 0;

      const rawRating = Number(item.rating);
      const rating =
        Number.isFinite(rawRating) && rawRating > 0 && rawRating <= 5
          ? Number(rawRating.toFixed(1))
          : 4.5;

      const safeSourceUrl = sanitizeHttpUrl(item.sourceUrl) ?? sources[idx]?.url ?? sources[0]?.url;
      const sourceTitle =
        String(item.sourceTitle || '').trim() ||
        sources.find((s) => s.url === safeSourceUrl)?.title ||
        'Google Search';

      const slug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 32);

      const services = Array.isArray(item.services)
        ? item.services.map((s) => String(s).trim()).filter(Boolean).slice(0, 6)
        : [];
      const inclusions = Array.isArray(item.inclusions)
        ? item.inclusions.map((s) => String(s).trim()).filter(Boolean).slice(0, 6)
        : [];

      const vendor: Vendor = {
        id: `v-web-${slug || idx}-${Date.now().toString(36).slice(-4)}${idx}`,
        name,
        category: normalizeCategory(item.category, fallbackCategory),
        city: String(item.city || defaultCity || 'Hyderabad').trim(),
        area: String(item.area || defaultCity || 'Hyderabad').trim(),
        startingPriceInr,
        packageName: String(item.packageName || 'Published Service Package').trim(),
        rating,
        capacityOrScope: String(item.capacityOrScope || 'Custom scope per inquiry').trim(),
        services: services.length > 0 ? services : ['Consultation & Site Assessment'],
        inclusions: inclusions.length > 0 ? inclusions : ['Contact vendor to confirm final scope'],
        leadTime: String(item.leadTime || 'Confirm availability directly').trim(),
        isDemo: false,
        priceBasis: startingPriceInr > 0 ? 'Web Listed' : 'Estimated',
        dataSource: 'google_search',
        sourceUrl: safeSourceUrl,
        sourceTitle,
        phoneOrContact:
          typeof item.phoneOrContact === 'string' && item.phoneOrContact.trim()
            ? item.phoneOrContact.trim()
            : undefined,
        priceNote:
          typeof item.priceNote === 'string' && item.priceNote.trim()
            ? item.priceNote.trim()
            : 'Publicly listed web rate — confirm formal quote with vendor.',
        fetchedAt: nowIso,
      };

      return vendor;
    })
    .filter((v): v is Vendor => v !== null);
}

export function normalizeWebQuotation(
  raw: Record<string, unknown> | null,
  fallbackVendorName: string,
  sources: GroundedSource[]
): QuotationExtraction {
  const lineItemsRaw = Array.isArray(raw?.lineItems) ? raw.lineItems : [];
  const lineItems = lineItemsRaw
    .filter((li): li is Record<string, unknown> => Boolean(li && typeof li === 'object'))
    .map((li) => ({
      description: String(li.description || 'Service Item').trim(),
      quantity: String(li.quantity || '1 Lot').trim(),
      amountInr: Math.max(0, Math.round(Number(li.amountInr) || 0)),
    }))
    .filter((li) => li.description.length > 0);

  const computedSubtotal = lineItems.reduce((sum, li) => sum + li.amountInr, 0);
  const subtotalInr = Math.max(
    0,
    Math.round(Number(raw?.subtotalInr) || computedSubtotal)
  );
  const taxInr = Math.max(0, Math.round(Number(raw?.taxInr) || Math.round(subtotalInr * 0.18)));
  const totalInr = Math.max(
    subtotalInr,
    Math.round(Number(raw?.totalInr) || subtotalInr + taxInr)
  );

  return {
    vendorName: String(raw?.vendorName || fallbackVendorName || 'Web Vendor').trim(),
    documentType: String(raw?.documentType || 'Google Search Listed Quotation Breakdown').trim(),
    currency: 'INR',
    subtotalInr,
    taxInr,
    totalInr,
    lineItems:
      lineItems.length > 0
        ? lineItems
        : [
            {
              description: 'Base Service Package (from public listing)',
              quantity: '1 Package',
              amountInr: subtotalInr,
            },
          ],
    inclusions: Array.isArray(raw?.inclusions)
      ? raw.inclusions.map((s) => String(s).trim()).filter(Boolean)
      : ['Refer to linked vendor listing for exact inclusions'],
    exclusions: Array.isArray(raw?.exclusions)
      ? raw.exclusions.map((s) => String(s).trim()).filter(Boolean)
      : ['Custom add-ons, site logistics, and taxes unless stated'],
    savingsNotes: Array.isArray(raw?.savingsNotes)
      ? raw.savingsNotes.map((s) => String(s).trim()).filter(Boolean)
      : ['Request an itemized written quotation on company letterhead before booking.'],
    sources,
    isWebGrounded: true,
    pricingDisclaimer: String(
      raw?.pricingDisclaimer ||
        'Compiled from publicly listed Google Search / web pages. Confirm final GST and site-specific pricing directly with the vendor.'
    ).trim(),
  };
}
