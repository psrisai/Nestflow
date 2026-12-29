import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Bell,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  ExternalLink,
  FileText,
  IndianRupee,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Store,
} from 'lucide-react';
import type { ResearchedProduct, RetailerOffer } from '../../types';
import { formatInr } from '../../utils/calculations';
import { calculateOfferPricing, compareRetailerOffers } from '../../utils/procurement';

interface ProductComparisonPanelProps {
  products: ResearchedProduct[];
  shortlistedIds: Set<string>;
  watchedModelNumbers: Set<string>;
  city: string;
  onAddToBudget: (product: ResearchedProduct, chosenOffer?: RetailerOffer) => void;
  onToggleShortlist: (product: ResearchedProduct) => void;
  onWatchPrice: (product: ResearchedProduct, targetPriceInr: number) => void;
  onDraftRfqForProduct: (product: ResearchedProduct, retailerName?: string) => void;
  onUpdateProductOffers: (productId: string, offers: RetailerOffer[]) => void;
}

const PROVENANCE_STYLES: Record<string, string> = {
  'Verified retailer page': 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]',
  'Search result price': 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
  'Vendor quotation': 'bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]',
  'User-entered price': 'bg-[#F3F4F6] text-[#374151] border-[#D1D5DB]',
  'AI estimate': 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
  'Demonstration data': 'bg-[#F3F4F6] text-[#4B5563] border-[#D1D5DB]',
  'Price unavailable': 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
  'Verification required': 'bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA]',
};

function formatTimeShort(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function ProductComparisonPanel({
  products,
  shortlistedIds,
  watchedModelNumbers,
  city,
  onAddToBudget,
  onToggleShortlist,
  onWatchPrice,
  onDraftRfqForProduct,
  onUpdateProductOffers,
}: ProductComparisonPanelProps) {
  const [selectedProductId, setSelectedProductId] = useState<string | null>(
    products[0]?.id ?? null
  );
  const [brandFilter, setBrandFilter] = useState<string>('All');
  const [maxPriceFilter, setMaxPriceFilter] = useState<string>('');
  const [applyConditional, setApplyConditional] = useState(false);
  const [comparingRetailersId, setComparingRetailersId] = useState<string | null>(null);
  const [verifyingOfferId, setVerifyingOfferId] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [panelNotice, setPanelNotice] = useState<string | null>(null);

  const brands = useMemo(() => {
    const set = new Set(products.map((p) => p.brand).filter(Boolean));
    return ['All', ...Array.from(set)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const cap = Number(maxPriceFilter);
    return products.filter((p) => {
      if (brandFilter !== 'All' && p.brand !== brandFilter) return false;
      if (cap > 0) {
        const cmp = compareRetailerOffers(p.offers, applyConditional);
        if (cmp.lowestPriceInr > 0 && cmp.lowestPriceInr > cap) return false;
      }
      return true;
    });
  }, [products, brandFilter, maxPriceFilter, applyConditional]);

  const selectedProduct = useMemo(
    () =>
      filteredProducts.find((p) => p.id === selectedProductId) ?? filteredProducts[0] ?? null,
    [filteredProducts, selectedProductId]
  );

  const selectedComparison = useMemo(
    () =>
      selectedProduct
        ? compareRetailerOffers(selectedProduct.offers, applyConditional)
        : null,
    [selectedProduct, applyConditional]
  );

  async function handleCrossCheckRetailers(product: ResearchedProduct) {
    setComparingRetailersId(product.id);
    setPanelError(null);
    setPanelNotice(null);
    try {
      const resp = await fetch('/api/procurement/compare-retailers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productName: product.name,
          brand: product.brand,
          modelNumber: product.modelNumber,
          city,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not cross-check Indian retailers.');

      const merged = [...(data.offers as RetailerOffer[])];
      for (const existing of product.offers) {
        if (!merged.some((o) => o.retailer.toLowerCase() === existing.retailer.toLowerCase())) {
          merged.push({ ...existing, isFresh: false });
        }
      }
      onUpdateProductOffers(product.id, merged);
      setSelectedProductId(product.id);
      setPanelNotice(
        `Refreshed ${data.offers?.length ?? 0} live Indian retailer listings for ${product.brand} ${product.modelNumber}.`
      );
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Retailer comparison failed.');
    } finally {
      setComparingRetailersId(null);
    }
  }

  async function handleVerifyPage(product: ResearchedProduct, offer: RetailerOffer) {
    if (!offer.sourceUrl) {
      setPanelError(`No public retailer URL available for ${offer.retailer}.`);
      return;
    }
    setVerifyingOfferId(offer.id);
    setPanelError(null);
    setPanelNotice(null);
    try {
      const resp = await fetch('/api/procurement/verify-page', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: offer.sourceUrl,
          expectedModelNumber: product.modelNumber,
          retailerName: offer.retailer,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Page verification failed.');

      const updatedOffers = product.offers.map((o) => {
        if (o.id !== offer.id) return o;
        return {
          ...o,
          listedPriceInr:
            data.verified && data.extractedPriceInr > 0
              ? data.extractedPriceInr
              : o.listedPriceInr,
          provenance: data.provenance,
          availability: data.availability || o.availability,
          retrievedAt: data.checkedAt || new Date().toISOString(),
          isFresh: true,
          verificationNote: data.verificationNote,
        };
      });
      onUpdateProductOffers(product.id, updatedOffers);
      setPanelNotice(data.verificationNote);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Unable to verify retailer page.');
    } finally {
      setVerifyingOfferId(null);
    }
  }

  if (products.length === 0) {
    return (
      <div className="rounded-lg border border-[#E5E3DD] bg-white p-8 text-center">
        <Store className="mx-auto h-8 w-8 text-[#8C887E]" />
        <h3 className="mt-3 font-display text-base font-semibold text-[#141518]">
          No researched products yet
        </h3>
        <p className="mx-auto mt-1 max-w-md text-xs text-[#5F6168]">
          Run a live search in the AI Procurement Assistant tab (for example, 65-inch OLED or
          Mini-LED TVs under ₹1,20,000) to compare exact models and Indian retailers side by side.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Filter & Pricing Mode Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E5E3DD] bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs font-medium text-[#5F6168]">
            Brand
            <select
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2 py-1 text-xs font-medium text-[#141518]"
            >
              {brands.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-xs font-medium text-[#5F6168]">
            Max Price (₹)
            <input
              type="number"
              min={0}
              step={5000}
              placeholder="e.g. 120000"
              value={maxPriceFilter}
              onChange={(e) => setMaxPriceFilter(e.target.value)}
              className="w-28 rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2 py-1 font-mono text-xs text-[#141518] tabular-nums"
            />
          </label>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-[#141518]">
          <input
            type="checkbox"
            checked={applyConditional}
            onChange={(e) => setApplyConditional(e.target.checked)}
            className="h-3.5 w-3.5 accent-[#1E3A5F]"
          />
          <span>Apply conditional bank / card / exchange offers</span>
        </label>
      </div>

      {panelError && (
        <div className="flex items-center gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#B91C1C]">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{panelError}</span>
        </div>
      )}
      {panelNotice && (
        <div className="flex items-center gap-2 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-3.5 py-2.5 text-xs text-[#047857]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{panelNotice}</span>
        </div>
      )}

      {/* Side-by-Side Product Comparison Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {filteredProducts.map((product) => {
          const cmp = compareRetailerOffers(product.offers, applyConditional);
          const lowestOffer = product.offers.find((o) => o.id === cmp.lowestOfferId);
          const isSelected = selectedProduct?.id === product.id;
          const isShortlisted = shortlistedIds.has(product.id);
          const isWatched = watchedModelNumbers.has(product.modelNumber);

          return (
            <article
              key={product.id}
              className={`flex flex-col justify-between rounded-lg border bg-white p-4 transition-colors ${
                isSelected ? 'border-[#1E3A5F] ring-1 ring-[#1E3A5F]/20' : 'border-[#E5E3DD]'
              }`}
            >
              <div>
                <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[1fr_auto]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {product.recommendationTag && (
                        <span className="inline-flex items-center gap-1 rounded bg-[#1E3A5F] px-2 py-0.5 text-[11px] font-semibold text-white">
                          <Award className="h-3 w-3" />
                          {product.recommendationTag}
                        </span>
                      )}
                      <span className="rounded border border-[#E5E3DD] bg-[#F7F6F3] px-1.5 py-0.5 font-mono text-[11px] text-[#5F6168]">
                        {product.modelNumber}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                          product.isFresh
                            ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]'
                            : 'border-[#E5E3DD] bg-[#F7F6F3] text-[#5F6168]'
                        }`}
                      >
                        {product.isFresh ? 'Live search' : 'Saved'} · {formatTimeShort(product.retrievedAt)}
                      </span>
                    </div>
                    <h3 className="mt-1.5 font-display text-base font-bold leading-snug text-[#141518]">
                      {product.name}
                    </h3>
                    <p className="text-xs text-[#5F6168]">
                      {product.brand} · {product.category}
                      {product.rating ? ` · ★ ${product.rating}` : ''} · Score{' '}
                      <span className="font-mono font-semibold text-[#141518]">
                        {product.recommendationScore}/100
                      </span>
                    </p>
                  </div>

                  <div className="shrink-0 sm:text-right">
                    <div className="text-[11px] text-[#5F6168]">
                      {applyConditional ? 'Best conditional' : 'Lowest unconditional'}
                    </div>
                    <div className="font-mono text-lg font-bold text-[#141518] tabular-nums">
                      {cmp.lowestPriceInr > 0 ? formatInr(cmp.lowestPriceInr) : 'Quote required'}
                    </div>
                    {cmp.potentialSavingsInr > 0 && (
                      <div className="font-mono text-[11px] font-medium text-[#047857] tabular-nums">
                        Save up to {formatInr(cmp.potentialSavingsInr)} across {product.offers.length} stores
                      </div>
                    )}
                  </div>
                </div>

                <p className="mt-2.5 text-xs leading-relaxed text-[#374151]">{product.summary}</p>

                {/* Key Specs */}
                {product.keySpecs.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {product.keySpecs.slice(0, 6).map((spec, idx) => (
                      <span
                        key={idx}
                        className="rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2 py-0.5 text-[11px] text-[#374151]"
                      >
                        {spec}
                      </span>
                    ))}
                  </div>
                )}

                {/* Pros & Cons */}
                <div className="mt-3 grid grid-cols-1 gap-2 border-t border-[#F1EFEA] pt-3 sm:grid-cols-2">
                  <div>
                    <div className="text-[11px] font-semibold text-[#047857]">Strengths</div>
                    <ul className="mt-1 space-y-0.5 text-[11px] text-[#374151]">
                      {product.pros.slice(0, 3).map((pro, i) => (
                        <li key={i}>+ {pro}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-[#B45309]">Trade-offs</div>
                    <ul className="mt-1 space-y-0.5 text-[11px] text-[#374151]">
                      {product.cons.slice(0, 3).map((con, i) => (
                        <li key={i}>− {con}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="mt-2.5 text-[11px] text-[#5F6168]">
                  <strong className="text-[#141518]">Warranty:</strong> {product.warrantySummary}
                </div>
                <div className="mt-1 text-[11px] text-[#5F6168]">
                  <strong className="text-[#141518]">Reviews:</strong> {product.reviewSummary}
                </div>
              </div>

              {/* Card Actions */}
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#E5E3DD] pt-3">
                <button
                  type="button"
                  onClick={() => setSelectedProductId(product.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    isSelected
                      ? 'bg-[#1E3A5F] text-white'
                      : 'border border-[#E5E3DD] bg-[#F7F6F3] text-[#141518] hover:bg-[#ECEAE3]'
                  }`}
                >
                  <Store className="h-3.5 w-3.5" />
                  Compare Retailers ({product.offers.length})
                </button>
                <button
                  type="button"
                  onClick={() => onAddToBudget(product, lowestOffer)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#141518] px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#2A2C32]"
                >
                  <IndianRupee className="h-3.5 w-3.5" />
                  Add to Budget
                </button>
                <button
                  type="button"
                  onClick={() => onToggleShortlist(product)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    isShortlisted
                      ? 'border-[#1E3A5F] bg-[#1E3A5F]/10 text-[#1E3A5F]'
                      : 'border-[#E5E3DD] bg-white text-[#141518] hover:bg-[#F7F6F3]'
                  }`}
                >
                  {isShortlisted ? (
                    <BookmarkCheck className="h-3.5 w-3.5" />
                  ) : (
                    <Bookmark className="h-3.5 w-3.5" />
                  )}
                  {isShortlisted ? 'Shortlisted' : 'Shortlist'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target =
                      cmp.lowestPriceInr > 0
                        ? Math.round((cmp.lowestPriceInr * 0.94) / 500) * 500
                        : 100000;
                    onWatchPrice(product, target);
                  }}
                  className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    isWatched
                      ? 'border-[#047857] bg-[#ECFDF5] text-[#047857]'
                      : 'border-[#E5E3DD] bg-white text-[#141518] hover:bg-[#F7F6F3]'
                  }`}
                >
                  <Bell className="h-3.5 w-3.5" />
                  {isWatched ? 'Watching Price' : 'Watch Price'}
                </button>
                <button
                  type="button"
                  onClick={() => onDraftRfqForProduct(product)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E5E3DD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#141518] hover:bg-[#F7F6F3]"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Draft RFQ
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {/* Multi-Vendor Price Comparison Table for Selected Product */}
      {selectedProduct && selectedComparison && (
        <section className="rounded-lg border border-[#E5E3DD] bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E3DD] pb-4">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-display text-base font-bold text-[#141518]">
                  Multi-Retailer Price Comparison: {selectedProduct.name}
                </h3>
                <span className="rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2 py-0.5 font-mono text-xs text-[#141518]">
                  Model: {selectedProduct.modelNumber}
                </span>
              </div>
              <p className="mt-1 text-xs text-[#5F6168]">
                Deterministic net payable calculation separates unconditional listed price from
                conditional bank/card/exchange discounts.
              </p>
            </div>
            <button
              type="button"
              disabled={comparingRetailersId === selectedProduct.id}
              onClick={() => handleCrossCheckRetailers(selectedProduct)}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#162C49] disabled:opacity-60"
            >
              {comparingRetailersId === selectedProduct.id ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Cross-Check Indian Retailers Live
            </button>
          </div>

          {selectedComparison.discrepancyFlag && selectedComparison.discrepancyNote && (
            <div className="mt-3 flex items-start gap-2 rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#92400E]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{selectedComparison.discrepancyNote}</span>
            </div>
          )}

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E3DD] bg-[#F7F6F3] text-[11px] font-semibold text-[#5F6168]">
                  <th className="px-3 py-2.5">Retailer / Channel</th>
                  <th className="px-3 py-2.5">Listed Price</th>
                  <th className="px-3 py-2.5">
                    {applyConditional ? 'Payable (With Card/Offer)' : 'Unconditional Payable'}
                  </th>
                  <th className="px-3 py-2.5">Conditional Offer</th>
                  <th className="px-3 py-2.5">Stock & Delivery</th>
                  <th className="px-3 py-2.5">Provenance & Timestamp</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE6]">
                {selectedProduct.offers.map((offer) => {
                  const pricing = calculateOfferPricing(offer, applyConditional);
                  const isLowest = offer.id === selectedComparison.lowestOfferId;
                  const isBestOverall = offer.id === selectedComparison.bestOverallOfferId;
                  const isFastest = offer.id === selectedComparison.fastestDeliveryOfferId;
                  const isBestWarranty = offer.id === selectedComparison.bestWarrantyOfferId;
                  const isBestOffline = offer.id === selectedComparison.bestOfflineOfferId;

                  return (
                    <tr
                      key={offer.id}
                      className={isLowest ? 'bg-[#ECFDF5]/40' : 'hover:bg-[#FAF9F6]'}
                    >
                      <td className="px-3 py-3 align-top">
                        <div className="font-semibold text-[#141518]">{offer.retailer}</div>
                        <div className="mt-0.5 text-[11px] capitalize text-[#5F6168]">
                          {offer.channel.replace('_', ' ')}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {isLowest && (
                            <span className="rounded bg-[#047857] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                              Lowest Price
                            </span>
                          )}
                          {isBestOverall && !isLowest && (
                            <span className="rounded bg-[#1E3A5F] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                              Best Overall
                            </span>
                          )}
                          {isFastest && (
                            <span className="rounded border border-[#BFDBFE] bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-medium text-[#1D4ED8]">
                              Fastest Delivery
                            </span>
                          )}
                          {isBestWarranty && (
                            <span className="rounded border border-[#DDD6FE] bg-[#F5F3FF] px-1.5 py-0.5 text-[10px] font-medium text-[#6D28D9]">
                              Best Warranty
                            </span>
                          )}
                          {isBestOffline && (
                            <span className="rounded border border-[#FDE68A] bg-[#FFFBEB] px-1.5 py-0.5 text-[10px] font-medium text-[#B45309]">
                              Best Offline Quote
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-3 py-3 align-top font-mono tabular-nums text-[#374151]">
                        {pricing.hasPrice ? formatInr(pricing.listedPriceInr) : '—'}
                        {pricing.extraChargesInr > 0 && (
                          <div className="text-[10px] text-[#5F6168]">
                            +{formatInr(pricing.extraChargesInr)} del/inst/tax
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-3 align-top font-mono font-bold tabular-nums text-[#141518]">
                        {pricing.hasPrice ? formatInr(pricing.activePayableInr) : 'Price unavailable'}
                      </td>

                      <td className="px-3 py-3 align-top">
                        {pricing.conditionalOfferInr > 0 ? (
                          <div>
                            <div className="font-mono font-medium text-[#047857] tabular-nums">
                              −{formatInr(pricing.conditionalOfferInr)}
                            </div>
                            <div className="max-w-[180px] text-[10px] text-[#5F6168]">
                              {offer.conditionalOfferDetail || 'Eligible bank/exchange offer'}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[#8C887E]">None listed</span>
                        )}
                      </td>

                      <td className="px-3 py-3 align-top">
                        <div className="font-medium text-[#141518]">{offer.availability}</div>
                        {offer.deliveryEstimate && (
                          <div className="text-[11px] text-[#5F6168]">{offer.deliveryEstimate}</div>
                        )}
                        {offer.warranty && (
                          <div className="text-[10px] text-[#5F6168]">{offer.warranty}</div>
                        )}
                      </td>

                      <td className="px-3 py-3 align-top">
                        <span
                          className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                            PROVENANCE_STYLES[offer.provenance] ||
                            'border-[#E5E3DD] bg-[#F7F6F3] text-[#5F6168]'
                          }`}
                        >
                          {offer.provenance}
                        </span>
                        <div className="mt-1 font-mono text-[10px] text-[#5F6168]">
                          {offer.isFresh ? 'Fresh' : 'Cached'} · {formatTimeShort(offer.retrievedAt)}
                        </div>
                        {offer.verificationNote && (
                          <p className="mt-1 max-w-[200px] text-[10px] leading-snug text-[#5F6168]">
                            {offer.verificationNote}
                          </p>
                        )}
                      </td>

                      <td className="px-3 py-3 align-top text-right">
                        <div className="flex flex-col items-end gap-1.5">
                          <div className="flex items-center gap-1.5">
                            {offer.sourceUrl && (
                              <>
                                <button
                                  type="button"
                                  disabled={verifyingOfferId === offer.id}
                                  onClick={() => handleVerifyPage(selectedProduct, offer)}
                                  className="inline-flex items-center gap-1 rounded border border-[#E5E3DD] bg-white px-2 py-1 text-[11px] font-medium text-[#141518] hover:bg-[#F7F6F3] disabled:opacity-50"
                                >
                                  {verifyingOfferId === offer.id ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <ShieldCheck className="h-3 w-3 text-[#1E3A5F]" />
                                  )}
                                  Verify Page
                                </button>
                                <a
                                  href={offer.sourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2 py-1 text-[11px] font-medium text-[#1E3A5F] hover:bg-[#ECEAE3]"
                                >
                                  Source
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              </>
                            )}
                          </div>
                          {!pricing.hasPrice ? (
                            <button
                              type="button"
                              onClick={() => onDraftRfqForProduct(selectedProduct, offer.retailer)}
                              className="inline-flex items-center gap-1 rounded bg-[#1E3A5F] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#162C49]"
                            >
                              <Sparkles className="h-3 w-3" />
                              Request Quote
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onAddToBudget(selectedProduct, offer)}
                              className="text-[11px] font-medium text-[#1E3A5F] hover:underline"
                            >
                              Select & Add to Budget
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
