import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Award,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { BudgetItem, PriceWatchItem, Project } from '../../types';
import { computeBudgetSummary, formatInr } from '../../utils/calculations';
import type {
  ComparedPriceOffer,
  PriceComparePriority,
  PriceCompareReport,
} from '../../utils/priceCompare';
import { sanitizeHttpUrl } from '../../utils/vendorSearch';

interface PriceCompareToolViewProps {
  project: Project;
  onAddBudgetItem: (item: Omit<BudgetItem, 'id'>, activityMessage: string) => void;
  onAddWatchItem: (item: PriceWatchItem, activityMessage: string) => void;
}

const PRIORITY_OPTIONS: Array<{
  id: PriceComparePriority;
  label: string;
  hint: string;
}> = [
  { id: 'best_value', label: 'Best Overall Value', hint: 'Balances price, warranty & seller trust' },
  { id: 'lowest_price', label: 'Lowest Price', hint: 'Strictly favors the lowest verified INR total' },
  { id: 'quality_warranty', label: 'Top Quality & Warranty', hint: 'Prefers official stores & longer warranty' },
  { id: 'fastest_delivery', label: 'Fastest Delivery / Local', hint: 'Prioritizes quick local availability' },
];

const QUICK_COMPARE_PRESETS: Array<{
  label: string;
  query: string;
  budget: number;
  priority: PriceComparePriority;
}> = [
  {
    label: '65" Mini-LED TV ≤ ₹1.2L',
    query: '65-inch Mini-LED 4K smart TV for movies and gaming',
    budget: 120000,
    priority: 'best_value',
  },
  {
    label: 'Bosch 8kg Front-Load Washer ≤ ₹45K',
    query: 'Bosch 8kg front load washing machine 1200 rpm India',
    budget: 45000,
    priority: 'best_value',
  },
  {
    label: '650L Side-by-Side Fridge ≤ ₹85K',
    query: 'Samsung or LG 650L side by side frost free refrigerator India',
    budget: 85000,
    priority: 'quality_warranty',
  },
  {
    label: 'Dyson V12 Cordless Vacuum ≤ ₹58K',
    query: 'Dyson V12 Detect Slim cordless vacuum cleaner India',
    budget: 58000,
    priority: 'lowest_price',
  },
];

function extractCity(location: string): string {
  const parts = location
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  return parts[parts.length - 1] || 'Hyderabad';
}

function getStorageKey(projectId: string) {
  return `nestflow_price_compare_history_${projectId}`;
}

export function PriceCompareToolView({
  project,
  onAddBudgetItem,
  onAddWatchItem,
}: PriceCompareToolViewProps) {
  const [query, setQuery] = useState('');
  const [maxBudgetInput, setMaxBudgetInput] = useState('');
  const [city, setCity] = useState(() => extractCity(project.location));
  const [priority, setPriority] = useState<PriceComparePriority>('best_value');
  const [showManualUrls, setShowManualUrls] = useState(false);
  const [manualUrls, setManualUrls] = useState<string[]>(['']);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [history, setHistory] = useState<PriceCompareReport[]>(() => {
    try {
      const raw = window.localStorage.getItem(getStorageKey(project.id));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [activeReportId, setActiveReportId] = useState<string | null>(() => history[0]?.id ?? null);

  useEffect(() => {
    setCity(extractCity(project.location));
    try {
      const raw = window.localStorage.getItem(getStorageKey(project.id));
      const parsed = raw ? JSON.parse(raw) : [];
      const list = Array.isArray(parsed) ? parsed : [];
      setHistory(list);
      setActiveReportId(list[0]?.id ?? null);
    } catch {
      setHistory([]);
      setActiveReportId(null);
    }
  }, [project.id, project.location]);

  const activeReport = useMemo(
    () => history.find((r) => r.id === activeReportId) ?? history[0] ?? null,
    [history, activeReportId]
  );

  const budgetSummary = useMemo(
    () => computeBudgetSummary(project.totalBudgetInr, project.budgetItems),
    [project.totalBudgetInr, project.budgetItems]
  );

  function showToastMessage(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3500);
  }

  function persistHistory(next: PriceCompareReport[]) {
    const trimmed = next.slice(0, 8);
    setHistory(trimmed);
    try {
      window.localStorage.setItem(getStorageKey(project.id), JSON.stringify(trimmed));
    } catch {
      // Ignore storage quota errors
    }
  }

  async function runComparison(overrides?: {
    query: string;
    budget?: number;
    priority?: PriceComparePriority;
  }) {
    const targetQuery = (overrides?.query ?? query).trim();
    if (targetQuery.length < 2) {
      setError('Enter a product, model number, or service to search and compare prices.');
      return;
    }

    const parsedBudget =
      overrides?.budget !== undefined
        ? overrides.budget
        : maxBudgetInput.trim()
          ? Number(maxBudgetInput.replace(/[^\d.]/g, ''))
          : null;
    const targetPriority = overrides?.priority ?? priority;

    if (overrides) {
      setQuery(targetQuery);
      setMaxBudgetInput(overrides.budget ? String(overrides.budget) : '');
      if (overrides.priority) setPriority(overrides.priority);
    }

    const cleanedUrls = manualUrls
      .map((u) => u.trim())
      .filter((u) => u.length > 0)
      .slice(0, 3);

    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/gemini/price-compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: targetQuery,
          city: city.trim() || 'Hyderabad',
          maxBudgetInr: parsedBudget && Number.isFinite(parsedBudget) && parsedBudget > 0 ? parsedBudget : null,
          priority: targetPriority,
          manualUrls: cleanedUrls,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gemini live price search failed.');
      }
      const report = data as PriceCompareReport;
      const nextHistory = [report, ...history];
      persistHistory(nextHistory);
      setActiveReportId(report.id);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not complete live Google Search price comparison.'
      );
    } finally {
      setLoading(false);
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    runComparison();
  }

  function handleAddOfferToBudget(offer: ComparedPriceOffer) {
    const price = offer.effectivePriceInr ?? 0;
    onAddBudgetItem(
      {
        category: 'Procurement & Appliances',
        title: `${offer.productName} (${offer.modelNumber})`,
        vendorName: offer.retailer,
        allocatedInr: price,
        estimatedInr: price,
        confirmedInr: 0,
        status: price > 0 ? 'Quoted' : 'Planned',
        notes: `Compared via Gemini Price Compare · ${offer.provenance}${
          offer.sourceUrl ? ` · ${offer.sourceUrl}` : ''
        }`,
      },
      `Added "${offer.productName}" from ${offer.retailer} to ${project.name} budget`
    );
    showToastMessage(`Added ${offer.productName} (${offer.retailer}) to ${project.name} budget.`);
  }

  function handleWatchBestPick(report: PriceCompareReport) {
    const bp = report.bestPick;
    const basePrice = bp.effectivePriceInr ?? 0;
    const targetPrice = basePrice > 0 ? Math.round(basePrice * 0.94) : 50000;
    const item: PriceWatchItem = {
      id: `pw-${Date.now()}`,
      productName: bp.productName,
      brand: bp.brand || bp.retailer,
      modelNumber: bp.modelNumber,
      category: 'Procurement & Appliances',
      targetPriceInr: targetPrice,
      currentLowestInr: basePrice,
      currentBestRetailer: bp.retailer,
      sourceUrl: bp.sourceUrl,
      provenance: bp.provenance,
      lastCheckedAt: report.searchedAt,
      history:
        basePrice > 0
          ? [
              {
                timestamp: report.searchedAt,
                priceInr: basePrice,
                retailer: bp.retailer,
                provenance: bp.provenance,
              },
            ]
          : [],
      alertTriggered: false,
    };
    onAddWatchItem(item, `Added price alert for ${bp.productName} (${bp.retailer})`);
    showToastMessage(`Added "${bp.productName}" to Price Watchlist.`);
  }

  function updateManualUrl(index: number, value: string) {
    setManualUrls((prev) => prev.map((u, idx) => (idx === index ? value : u)));
  }

  function addManualUrlRow() {
    setManualUrls((prev) => (prev.length < 3 ? [...prev, ''] : prev));
  }

  function removeManualUrlRow(index: number) {
    setManualUrls((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== index) : ['']));
  }

  return (
    <div className="mx-auto max-w-[1360px] space-y-6 p-4 sm:p-6 lg:p-8">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E3DD] pb-5">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#1E3A5F]">
            Gemini Google Search + Price Comparison Tool
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold text-[#141518] sm:text-3xl">
            Price Compare & Best Pick
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[#5F6168]">
            Search any product, appliance, furniture item, or vendor service. Gemini runs a live
            Google Search across Indian retailers, compares prices side-by-side, and recommends the
            best option for your budget.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#E5E3DD] bg-white px-4 py-2.5 text-xs">
          <div>
            <div className="text-[10px] uppercase tracking-wide text-[#5F6168]">Project</div>
            <div className="font-semibold text-[#141518]">{project.name}</div>
          </div>
          <div className="h-7 w-px bg-[#E5E3DD]" />
          <div>
            <div className="text-[10px] uppercase tracking-wide text-[#5F6168]">Remaining Budget</div>
            <div
              className={`font-mono font-bold tabular-nums ${
                budgetSummary.overBudget ? 'text-[#B91C1C]' : 'text-[#047857]'
              }`}
            >
              {formatInr(budgetSummary.remainingBudgetInr)}
            </div>
          </div>
        </div>
      </header>

      {/* Search & Compare Input Card */}
      <section className="rounded-lg border border-[#E5E3DD] bg-white p-5">
        <form onSubmit={handleFormSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <label
                htmlFor="price-compare-query"
                className="mb-1.5 block text-xs font-semibold text-[#141518]"
              >
                What do you want to compare?
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#5F6168]" />
                <input
                  id="price-compare-query"
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g. LG C4 65-inch OLED TV, Bosch 8kg washing machine, travertine coffee table..."
                  className="w-full rounded-md border border-[#D8D5CD] bg-[#FAFAF8] py-2.5 pr-3 pl-9 text-sm text-[#141518] placeholder:text-[#7A7D85] focus:border-[#1E3A5F] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="price-compare-budget"
                className="mb-1.5 block text-xs font-semibold text-[#141518]"
              >
                Max Budget (₹)
              </label>
              <input
                id="price-compare-budget"
                type="number"
                min={0}
                value={maxBudgetInput}
                onChange={(e) => setMaxBudgetInput(e.target.value)}
                placeholder="Optional e.g. 120000"
                className="w-full rounded-md border border-[#D8D5CD] bg-[#FAFAF8] px-3 py-2.5 font-mono text-sm text-[#141518] tabular-nums placeholder:font-sans placeholder:text-[#7A7D85] focus:border-[#1E3A5F] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="price-compare-city"
                className="mb-1.5 block text-xs font-semibold text-[#141518]"
              >
                City
              </label>
              <input
                id="price-compare-city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Hyderabad"
                className="w-full rounded-md border border-[#D8D5CD] bg-[#FAFAF8] px-3 py-2.5 text-sm text-[#141518] focus:border-[#1E3A5F] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="price-compare-priority"
                className="mb-1.5 block text-xs font-semibold text-[#141518]"
              >
                Best-Pick Goal
              </label>
              <select
                id="price-compare-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as PriceComparePriority)}
                className="w-full rounded-md border border-[#D8D5CD] bg-[#FAFAF8] px-3 py-2.5 text-sm text-[#141518] focus:border-[#1E3A5F] focus:bg-white focus:outline-none"
              >
                {PRIORITY_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Optional Manual Links Accordion */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECEAE3] pt-3">
            <button
              type="button"
              onClick={() => setShowManualUrls((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E3A5F] hover:underline"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Include your own product or vendor links (optional)</span>
              {showManualUrls ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 rounded-md bg-[#1E3A5F] px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#162C49] disabled:opacity-60"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Searching Google & Comparing Prices...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Search Google & Compare Prices
                </>
              )}
            </button>
          </div>

          {showManualUrls && (
            <div className="space-y-2 rounded-md border border-[#E5E3DD] bg-[#FAFAF8] p-3.5">
              <div className="flex items-center justify-between">
                <p className="text-xs text-[#5F6168]">
                  Paste up to 3 public product or vendor URLs. Gemini will read them via URL Context
                  alongside live Google Search results.
                </p>
                {manualUrls.length < 3 && (
                  <button
                    type="button"
                    onClick={addManualUrlRow}
                    className="inline-flex items-center gap-1 rounded border border-[#D8D5CD] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#141518] hover:bg-[#F3F2EE]"
                  >
                    <Plus className="h-3 w-3" />
                    Add Link
                  </button>
                )}
              </div>
              {manualUrls.map((urlVal, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="url"
                    value={urlVal}
                    onChange={(e) => updateManualUrl(idx, e.target.value)}
                    placeholder={`https://www.croma.com/... or retailer link #${idx + 1}`}
                    className="w-full rounded-md border border-[#D8D5CD] bg-white px-3 py-2 text-xs text-[#141518] placeholder:text-[#7A7D85] focus:border-[#1E3A5F] focus:outline-none"
                  />
                  {manualUrls.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeManualUrlRow(idx)}
                      aria-label="Remove link"
                      className="rounded border border-[#E5E3DD] bg-white p-2 text-[#5F6168] hover:text-[#B91C1C]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </form>

        {/* Quick 1-click presets */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#ECEAE3] pt-3">
          <span className="text-[11px] font-medium text-[#5F6168]">Try live comparison:</span>
          {QUICK_COMPARE_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={loading}
              onClick={() =>
                runComparison({
                  query: preset.query,
                  budget: preset.budget,
                  priority: preset.priority,
                })
              }
              className="rounded-md border border-[#E5E3DD] bg-[#F7F6F3] px-2.5 py-1.5 text-xs font-medium text-[#141518] transition-colors hover:border-[#1E3A5F] hover:bg-white disabled:opacity-50"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </section>

      {toast && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-2.5 text-xs font-medium text-[#047857]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs text-[#B91C1C]">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Session Comparison History Switcher */}
      {history.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-[#5F6168]">Recent Comparisons:</span>
          {history.map((item) => {
            const isCurrent = activeReport?.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveReportId(item.id)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  isCurrent
                    ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                    : 'border-[#E5E3DD] bg-white text-[#5F6168] hover:text-[#141518]'
                }`}
              >
                {item.query.length > 36 ? `${item.query.slice(0, 36)}…` : item.query}
              </button>
            );
          })}
        </div>
      )}

      {/* Empty State */}
      {!activeReport && !loading && (
        <section className="rounded-lg border border-dashed border-[#D8D5CD] bg-white p-10 text-center">
          <Globe className="mx-auto h-8 w-8 text-[#1E3A5F]" />
          <h2 className="mt-3 font-display text-lg font-semibold text-[#141518]">
            Ready for Live Google Search Price Comparison
          </h2>
          <p className="mx-auto mt-1.5 max-w-xl text-sm text-[#5F6168]">
            Type any product or service above—or click one of the live presets—and Gemini will search
            Indian retailers in real time, compare effective INR prices, and pick the best deal with
            clickable sources.
          </p>
        </section>
      )}

      {/* Loading Skeleton Notice */}
      {loading && (
        <section className="rounded-lg border border-[#E5E3DD] bg-white p-8 text-center">
          <Loader2 className="mx-auto h-7 w-7 animate-spin text-[#1E3A5F]" />
          <div className="mt-3 font-display text-base font-semibold text-[#141518]">
            Gemini is searching Google and comparing live Indian retailer prices...
          </div>
          <p className="mt-1 text-xs text-[#5F6168]">
            Checking Amazon India, Flipkart, Croma, Reliance Digital, Vijay Sales, brand stores, and
            local {city} listings.
          </p>
        </section>
      )}

      {/* LIVE COMPARISON RESULTS */}
      {activeReport && !loading && (
        <div className="space-y-6">
          {/* 4-Column Hairline KPI Spread Strip */}
          <section className="grid grid-cols-1 divide-y divide-[#E5E3DD] rounded-lg border border-[#E5E3DD] bg-white sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
            <div className="p-4">
              <div className="text-[11px] font-medium uppercase tracking-wide text-[#5F6168]">
                Lowest Verified Price
              </div>
              <div className="mt-1 font-mono text-xl font-bold text-[#047857] tabular-nums">
                {activeReport.metrics.lowestPriceInr !== null
                  ? formatInr(activeReport.metrics.lowestPriceInr)
                  : 'Price unavailable'}
              </div>
              <div className="mt-0.5 text-xs text-[#5F6168]">
                Across {activeReport.metrics.pricedCount} priced listings
              </div>
            </div>

            <div className="p-4">
              <div className="text-[11px] font-medium uppercase tracking-wide text-[#5F6168]">
                Market Average
              </div>
              <div className="mt-1 font-mono text-xl font-bold text-[#141518] tabular-nums">
                {activeReport.metrics.averagePriceInr !== null
                  ? formatInr(activeReport.metrics.averagePriceInr)
                  : '—'}
              </div>
              <div className="mt-0.5 text-xs text-[#5F6168]">
                High:{' '}
                {activeReport.metrics.highestPriceInr !== null
                  ? formatInr(activeReport.metrics.highestPriceInr)
                  : '—'}
              </div>
            </div>

            <div className="p-4">
              <div className="text-[11px] font-medium uppercase tracking-wide text-[#5F6168]">
                Max Price Spread
              </div>
              <div className="mt-1 font-mono text-xl font-bold text-[#1E3A5F] tabular-nums">
                {activeReport.metrics.maxSpreadInr > 0
                  ? formatInr(activeReport.metrics.maxSpreadInr)
                  : '₹0'}
              </div>
              <div className="mt-0.5 text-xs text-[#5F6168]">
                Potential savings across sellers
              </div>
            </div>

            <div className="p-4">
              <div className="text-[11px] font-medium uppercase tracking-wide text-[#5F6168]">
                Live Grounding
              </div>
              <div className="mt-1 font-mono text-xl font-bold text-[#141518] tabular-nums">
                {activeReport.sources.length} Sources
              </div>
              <div className="mt-0.5 text-xs text-[#5F6168]">
                Searched {new Date(activeReport.searchedAt).toLocaleTimeString('en-IN', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </div>
            </div>
          </section>

          {/* GEMINI BEST PICK HERO CARD */}
          <section className="overflow-hidden rounded-lg border border-[#1E3A5F]/30 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E3DD] bg-[#1E3A5F] px-5 py-3 text-white">
              <div className="flex items-center gap-2">
                <Award className="h-4 w-4 text-[#F3D28C]" />
                <span className="text-xs font-bold uppercase tracking-wider">
                  Gemini Best Pick ·{' '}
                  {PRIORITY_OPTIONS.find((p) => p.id === activeReport.priority)?.label}
                </span>
              </div>
              <span className="text-[11px] text-white/85">
                {activeReport.bestPick.provenance} · {activeReport.city}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-6 p-5 lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-8">
                <div>
                  <div className="text-xs font-semibold text-[#1E3A5F]">
                    {activeReport.bestPick.retailer}
                    {activeReport.bestPick.modelNumber
                      ? ` · Model ${activeReport.bestPick.modelNumber}`
                      : ''}
                  </div>
                  <h2 className="mt-1 font-display text-xl font-bold text-[#141518]">
                    {activeReport.bestPick.productName}
                  </h2>
                  <p className="mt-1 text-sm font-medium text-[#343740]">
                    {activeReport.bestPick.verdictHeadline}
                  </p>
                </div>

                {activeReport.bestPick.whyBest.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold uppercase tracking-wide text-[#047857]">
                      Why Gemini Recommends This
                    </div>
                    <ul className="space-y-1.5 text-sm text-[#2A2D34]">
                      {activeReport.bestPick.whyBest.map((reason, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#047857]" />
                          <span>{reason}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {activeReport.bestPick.tradeoffs.length > 0 && (
                  <div className="rounded-md border border-[#E5E3DD] bg-[#FAFAF8] p-3 text-xs text-[#4B4D54]">
                    <span className="font-semibold text-[#141518]">Watch-outs: </span>
                    {activeReport.bestPick.tradeoffs.join(' · ')}
                  </div>
                )}
              </div>

              <div className="flex flex-col justify-between gap-4 border-t border-[#E5E3DD] pt-4 lg:col-span-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
                <div>
                  <div className="text-xs font-medium text-[#5F6168]">Best Pick Effective Price</div>
                  <div className="mt-1 font-mono text-3xl font-bold text-[#141518] tabular-nums">
                    {activeReport.bestPick.effectivePriceInr !== null
                      ? formatInr(activeReport.bestPick.effectivePriceInr)
                      : 'Price unavailable'}
                  </div>
                  {activeReport.bestPick.mrpInr && (
                    <div className="mt-0.5 text-xs text-[#5F6168]">
                      MRP{' '}
                      <span className="font-mono line-through tabular-nums">
                        {formatInr(activeReport.bestPick.mrpInr)}
                      </span>
                    </div>
                  )}
                  {activeReport.bestPick.savingsVsHighestInr > 0 && (
                    <div className="mt-2 inline-block rounded bg-[#ECFDF5] px-2.5 py-1 text-xs font-semibold text-[#047857]">
                      Saves {formatInr(activeReport.bestPick.savingsVsHighestInr)} vs. highest quote
                    </div>
                  )}
                  {activeReport.maxBudgetInr && activeReport.bestPick.effectivePriceInr !== null && (
                    <div
                      className={`mt-2 text-xs font-semibold ${
                        activeReport.bestPick.effectivePriceInr <= activeReport.maxBudgetInr
                          ? 'text-[#047857]'
                          : 'text-[#B91C1C]'
                      }`}
                    >
                      {activeReport.bestPick.effectivePriceInr <= activeReport.maxBudgetInr
                        ? `Within your ${formatInr(activeReport.maxBudgetInr)} budget`
                        : `Exceeds your ${formatInr(activeReport.maxBudgetInr)} budget by ${formatInr(
                            activeReport.bestPick.effectivePriceInr - activeReport.maxBudgetInr
                          )}`}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  {activeReport.offers[0] && (
                    <button
                      type="button"
                      onClick={() => handleAddOfferToBudget(activeReport.offers[0])}
                      className="flex w-full items-center justify-center gap-2 rounded-md bg-[#1E3A5F] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#162C49]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Best Pick to Project Budget
                    </button>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleWatchBestPick(activeReport)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[#E5E3DD] bg-white px-3 py-2 text-xs font-semibold text-[#141518] hover:bg-[#F7F6F3]"
                    >
                      <Bell className="h-3.5 w-3.5" />
                      Watch Price
                    </button>

                    {activeReport.bestPick.sourceUrl && sanitizeHttpUrl(activeReport.bestPick.sourceUrl) ? (
                      <a
                        href={sanitizeHttpUrl(activeReport.bestPick.sourceUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[#E5E3DD] bg-white px-3 py-2 text-xs font-semibold text-[#1E3A5F] hover:bg-[#F7F6F3]"
                      >
                        Open Seller
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    ) : (
                      <span className="inline-flex items-center justify-center rounded-md border border-[#E5E3DD] bg-[#F7F6F3] px-3 py-2 text-xs text-[#5F6168]">
                        See sources below
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {activeReport.cheaperAlternative && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E3DD] bg-[#FAFAF8] px-5 py-3 text-xs">
                <div>
                  <span className="font-bold text-[#141518]">
                    {activeReport.cheaperAlternative.label}:{' '}
                  </span>
                  <span className="font-semibold text-[#1E3A5F]">
                    {activeReport.cheaperAlternative.productName}
                  </span>{' '}
                  at {activeReport.cheaperAlternative.retailer}
                  {activeReport.cheaperAlternative.effectivePriceInr !== null && (
                    <span className="ml-1.5 font-mono font-bold text-[#047857] tabular-nums">
                      ({formatInr(activeReport.cheaperAlternative.effectivePriceInr)})
                    </span>
                  )}
                  <span className="ml-2 text-[#5F6168]">
                    — {activeReport.cheaperAlternative.reason}
                  </span>
                </div>
                {activeReport.cheaperAlternative.sourceUrl &&
                  sanitizeHttpUrl(activeReport.cheaperAlternative.sourceUrl) && (
                    <a
                      href={sanitizeHttpUrl(activeReport.cheaperAlternative.sourceUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#1E3A5F] hover:underline"
                    >
                      View Alternative <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
              </div>
            )}
          </section>

          {/* FULL SIDE-BY-SIDE COMPARISON TABLE */}
          <section className="overflow-hidden rounded-lg border border-[#E5E3DD] bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E3DD] px-5 py-3.5">
              <div>
                <h3 className="font-display text-base font-bold text-[#141518]">
                  Side-by-Side Retailer Price Comparison
                </h3>
                <p className="text-xs text-[#5F6168]">{activeReport.querySummary}</p>
              </div>
              <span className="text-xs font-medium text-[#5F6168]">
                {activeReport.offers.length} listings ranked by{' '}
                {PRIORITY_OPTIONS.find((p) => p.id === activeReport.priority)?.label}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5E3DD] bg-[#F7F6F3] text-[11px] font-semibold uppercase tracking-wide text-[#5F6168]">
                    <th className="px-4 py-3">Retailer</th>
                    <th className="px-4 py-3">Product & Exact Model</th>
                    <th className="px-4 py-3 text-right">Effective Price</th>
                    <th className="px-4 py-3">Warranty & Delivery</th>
                    <th className="px-4 py-3">Status & Source</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEAE3]">
                  {activeReport.offers.map((offer) => {
                    const safeHref = sanitizeHttpUrl(offer.sourceUrl);
                    return (
                      <tr
                        key={offer.id}
                        className={offer.isBestPick ? 'bg-[#F4F8FB]/70' : 'hover:bg-[#FAFAF8]'}
                      >
                        <td className="px-4 py-3.5 align-top">
                          <div className="font-semibold text-[#141518]">{offer.retailer}</div>
                          <div className="mt-0.5 text-[11px] text-[#5F6168]">{offer.channel}</div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {offer.isBestPick && (
                              <span className="rounded bg-[#1E3A5F] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                Best Pick
                              </span>
                            )}
                            {offer.isLowestPrice && (
                              <span className="rounded bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-semibold text-[#047857]">
                                Lowest Price
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          <div className="font-medium text-[#141518]">{offer.productName}</div>
                          <div className="mt-0.5 font-mono text-[11px] text-[#5F6168]">
                            Model: {offer.modelNumber}
                          </div>
                          {offer.bankOfferNote && (
                            <div className="mt-1 text-[11px] text-[#1E3A5F]">
                              Card/Offer note: {offer.bankOfferNote}
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3.5 text-right align-top">
                          <div className="font-mono text-sm font-bold text-[#141518] tabular-nums">
                            {offer.effectivePriceInr !== null
                              ? formatInr(offer.effectivePriceInr)
                              : 'Price unavailable'}
                          </div>
                          {offer.mrpInr && (
                            <div className="font-mono text-[11px] text-[#7A7D85] line-through tabular-nums">
                              MRP {formatInr(offer.mrpInr)}
                            </div>
                          )}
                          {offer.shippingInr > 0 && (
                            <div className="text-[11px] text-[#5F6168]">
                              Incl. {formatInr(offer.shippingInr)} delivery
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3.5 align-top text-[#343740]">
                          <div>{offer.warranty}</div>
                          <div className="mt-0.5 text-[11px] text-[#5F6168]">
                            {offer.deliveryEstimate}
                          </div>
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          <div className="font-medium text-[#141518]">{offer.availability}</div>
                          <div className="mt-0.5 text-[11px] text-[#5F6168]">{offer.provenance}</div>
                        </td>

                        <td className="px-4 py-3.5 text-right align-top">
                          <div className="flex flex-col items-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleAddOfferToBudget(offer)}
                              className="inline-flex items-center gap-1 rounded border border-[#1E3A5F] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white"
                            >
                              <Plus className="h-3 w-3" />
                              Add to Budget
                            </button>
                            {safeHref && (
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5F6168] hover:text-[#1E3A5F] hover:underline"
                              >
                                Visit Store
                                <ExternalLink className="h-3 w-3" />
                              </a>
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

          {/* BUYING ADVICE + VERIFIED SOURCES */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {activeReport.buyingAdvice.length > 0 && (
              <section className="rounded-lg border border-[#E5E3DD] bg-white p-5 lg:col-span-5">
                <h3 className="font-display text-sm font-bold text-[#141518]">
                  Smart Buying Notes ({activeReport.city})
                </h3>
                <ul className="mt-3 space-y-2 text-xs leading-relaxed text-[#343740]">
                  {activeReport.buyingAdvice.map((tip, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1E3A5F]" />
                      <span>{tip}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section
              className={`rounded-lg border border-[#E5E3DD] bg-white p-5 ${
                activeReport.buyingAdvice.length > 0 ? 'lg:col-span-7' : 'lg:col-span-12'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-[#141518]">
                  Live Google Search Sources ({activeReport.sources.length})
                </h3>
                <span className="font-mono text-[11px] text-[#5F6168]">
                  Retrieved {new Date(activeReport.searchedAt).toLocaleString('en-IN')}
                </span>
              </div>
              {activeReport.sources.length === 0 ? (
                <p className="mt-2 text-xs text-[#5F6168]">
                  No clickable citations were returned for this query. Verify prices directly on
                  retailer sites before purchasing.
                </p>
              ) : (
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {activeReport.sources.slice(0, 12).map((src) => {
                    const safeHref = sanitizeHttpUrl(src.url);
                    if (!safeHref) return null;
                    return (
                      <a
                        key={safeHref}
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between gap-2 rounded-md border border-[#ECEAE3] bg-[#FAFAF8] px-3 py-2 text-xs text-[#1E3A5F] transition-colors hover:border-[#1E3A5F] hover:bg-white"
                      >
                        <span className="truncate font-medium">{src.title || safeHref}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      </a>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
