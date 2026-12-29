import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Bookmark,
  Check,
  Columns,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  Plus,
  Search,
  Upload,
} from 'lucide-react';
import { HYDERABAD_DEMO_VENDORS } from '../data/demoData';
import type {
  BudgetItem,
  GroundedSource,
  Project,
  QuotationExtraction,
  ShortlistedVendor,
  Vendor,
  VendorCategory,
} from '../types';
import { formatInr } from '../utils/calculations';
import { sanitizeHttpUrl } from '../utils/vendorSearch';

interface VendorsViewProps {
  project: Project;
  onUpdateShortlist: (shortlist: ShortlistedVendor[], activityMsg?: string) => void;
  onSaveDiscoveredVendors: (vendors: Vendor[], activityMsg?: string) => void;
  onAddBudgetFromQuote: (item: Omit<BudgetItem, 'id'>) => void;
}

const CATEGORIES: Array<'All' | VendorCategory> = [
  'All',
  'Interior Design',
  'Venue',
  'Catering',
  'Decoration',
  'Furniture',
  'Lighting',
  'Photography',
  'Entertainment',
];

const QUICK_GOOGLE_SEARCHES: Array<{ label: string; query: string; category: VendorCategory }> = [
  {
    label: 'Jubilee Hills Interior Designers',
    query: 'luxury residential interior designers Jubilee Hills Hyderabad turnkey pricing',
    category: 'Interior Design',
  },
  {
    label: 'Hyderabad Wedding Catering',
    query: 'best wedding and housewarming caterers Hyderabad per plate price INR',
    category: 'Catering',
  },
  {
    label: 'Event Decor & Mandap Studios',
    query: 'luxury floral wedding decor mandap designers Hyderabad package cost',
    category: 'Decoration',
  },
  {
    label: 'Architectural Lighting Showrooms',
    query: 'architectural decorative lighting chandelier showrooms Banjara Hills Jubilee Hills Hyderabad',
    category: 'Lighting',
  },
];

const SAMPLE_QUOTATION_TEXT = `AURELIA ARCHITECTURAL LIGHTING — HYDERABAD
Quotation #AAL-2026-1802 | Client: Residence 1802, Jubilee Hills
1. Living Room 6-Arm Brushed Brass Chandelier (Custom 2700K) — Qty 1 — INR 84,000
2. Recessed Linear Architectural Cove LED Profiles + Drivers — 64 rft — INR 58,000
3. Master Suite Bedside Brass Reading Sconces — Qty 2 — INR 24,000
4. Smart Scene Dimmer Module & Commissioning — Lot 1 — INR 22,000
Subtotal: INR 1,88,000
GST @ 18%: INR 33,840
Grand Total: INR 2,21,840
Inclusions: Site delivery in Hyderabad, 2-year driver warranty, electrician supervision.
Exclusions: False ceiling gypsum cutting, scaffolding above 12 ft.`;

function extractDefaultCity(location: string): string {
  const parts = location.split(',').map((p) => p.trim()).filter(Boolean);
  return parts[parts.length - 1] || 'Hyderabad';
}

export function VendorsView({
  project,
  onUpdateShortlist,
  onSaveDiscoveredVendors,
  onAddBudgetFromQuote,
}: VendorsViewProps) {
  const [subTab, setSubTab] = useState<'marketplace' | 'compare' | 'shortlist' | 'quotation'>(
    'marketplace'
  );
  const [category, setCategory] = useState<'All' | VendorCategory>('All');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'google_search' | 'demo'>('all');
  const [search, setSearch] = useState('');
  const [compareIds, setCompareIds] = useState<string[]>(['v-atelier-kora', 'v-kala-interiors']);

  // Live Google Search Vendor Discovery state
  const [webQuery, setWebQuery] = useState('');
  const [webCity, setWebCity] = useState(() => extractDefaultCity(project.location));
  const [webCategory, setWebCategory] = useState<VendorCategory>('Interior Design');
  const [searchingWeb, setSearchingWeb] = useState(false);
  const [webSearchError, setWebSearchError] = useState<string | null>(null);
  const [webMarketSummary, setWebMarketSummary] = useState<string | null>(null);
  const [webSources, setWebSources] = useState<GroundedSource[]>([]);
  const [lastSearchedQuery, setLastSearchedQuery] = useState<string | null>(null);

  // Quotation Reader & Live Web Quote state (NF-10)
  const [quoteMode, setQuoteMode] = useState<'web' | 'document'>('web');
  const [liveQuoteVendor, setLiveQuoteVendor] = useState('');
  const [liveQuoteUrl, setLiveQuoteUrl] = useState('');
  const [liveQuoteScope, setLiveQuoteScope] = useState(
    `${project.type} in ${project.location} (${project.areaSqFt.toLocaleString('en-IN')} sq ft, ${project.guestCount} guests)`
  );
  const [quoteText, setQuoteText] = useState(SAMPLE_QUOTATION_TEXT);
  const [quoteFileBase64, setQuoteFileBase64] = useState<string | null>(null);
  const [quoteFileMime, setQuoteFileMime] = useState<string>('image/jpeg');
  const [quoteFileName, setQuoteFileName] = useState<string | null>(null);
  const [readingQuote, setReadingQuote] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteResult, setQuoteResult] = useState<QuotationExtraction | null>(null);
  const [quoteAddedMsg, setQuoteAddedMsg] = useState<string | null>(null);

  const discoveredVendors = project.discoveredVendors ?? [];

  const allVendors = useMemo<Vendor[]>(
    () => [...discoveredVendors, ...HYDERABAD_DEMO_VENDORS],
    [discoveredVendors]
  );

  const shortlistMap = useMemo(
    () => new Map(project.shortlistedVendors.map((s) => [s.vendorId, s])),
    [project.shortlistedVendors]
  );

  const filteredVendors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allVendors.filter((v) => {
      const isLive = v.dataSource === 'google_search' || !v.isDemo;
      if (sourceFilter === 'google_search' && !isLive) return false;
      if (sourceFilter === 'demo' && isLive) return false;
      if (category !== 'All' && v.category !== category) return false;
      if (!q) return true;
      return (
        v.name.toLowerCase().includes(q) ||
        v.area.toLowerCase().includes(q) ||
        v.packageName.toLowerCase().includes(q) ||
        v.services.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [allVendors, category, search, sourceFilter]);

  const comparedVendors = useMemo(
    () => allVendors.filter((v) => compareIds.includes(v.id)),
    [allVendors, compareIds]
  );

  function toggleCompare(vendorId: string) {
    setCompareIds((prev) => {
      if (prev.includes(vendorId)) return prev.filter((id) => id !== vendorId);
      if (prev.length >= 3) return [...prev.slice(1), vendorId];
      return [...prev, vendorId];
    });
  }

  function toggleShortlist(vendorId: string, vendorName: string, defaultPrice: number) {
    const exists = shortlistMap.has(vendorId);
    if (exists) {
      onUpdateShortlist(
        project.shortlistedVendors.filter((s) => s.vendorId !== vendorId),
        `Removed ${vendorName} from vendor shortlist`
      );
    } else {
      const next: ShortlistedVendor = {
        vendorId,
        status: 'Shortlisted',
        quotedAmountInr: defaultPrice,
        notes: '',
        updatedAt: new Date().toISOString(),
      };
      onUpdateShortlist([...project.shortlistedVendors, next], `Shortlisted ${vendorName}`);
    }
  }

  function updateShortlistEntry(vendorId: string, patch: Partial<ShortlistedVendor>) {
    onUpdateShortlist(
      project.shortlistedVendors.map((s) =>
        s.vendorId === vendorId ? { ...s, ...patch, updatedAt: new Date().toISOString() } : s
      )
    );
  }

  async function runLiveVendorSearch(
    queryOverride?: string,
    categoryOverride?: VendorCategory
  ) {
    const qToRun = (queryOverride ?? webQuery).trim();
    const catToRun = categoryOverride ?? webCategory;
    if (!qToRun) {
      setWebSearchError('Enter what kind of vendor or studio you want to find on Google Search.');
      return;
    }

    setSearchingWeb(true);
    setWebSearchError(null);
    try {
      const res = await fetch('/api/gemini/vendor-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: qToRun,
          category: catToRun,
          city: webCity.trim() || 'Hyderabad',
          budgetInr: project.totalBudgetInr,
          guestCount: project.guestCount,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Google Search vendor lookup failed');

      const foundVendors = Array.isArray(data.vendors) ? (data.vendors as Vendor[]) : [];
      setWebMarketSummary(data.marketSummary || null);
      setWebSources(Array.isArray(data.sources) ? (data.sources as GroundedSource[]) : []);
      setLastSearchedQuery(data.searchedQuery || qToRun);

      if (foundVendors.length > 0) {
        onSaveDiscoveredVendors(
          foundVendors,
          `Discovered ${foundVendors.length} live ${catToRun} vendors via Google Search`
        );
        setSourceFilter('all');
        setCategory('All');
      } else {
        setWebSearchError('Google Search completed, but no structured vendor listings matched. Try a broader city or service keyword.');
      }
    } catch (err) {
      setWebSearchError(err instanceof Error ? err.message : 'Unable to search live vendors');
    } finally {
      setSearchingWeb(false);
    }
  }

  function handleWebSearchSubmit(e: FormEvent) {
    e.preventDefault();
    runLiveVendorSearch();
  }

  async function fetchLiveVendorQuote(
    vendorNameInput: string,
    vendorCategory: string,
    urlInput?: string,
    scopeOverride?: string
  ) {
    setReadingQuote(true);
    setQuoteError(null);
    setQuoteAddedMsg(null);
    try {
      const res = await fetch('/api/gemini/fetch-vendor-quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendorName: vendorNameInput.trim(),
          category: vendorCategory,
          city: webCity.trim() || extractDefaultCity(project.location),
          sourceUrl: urlInput?.trim() || undefined,
          scopeNotes: (scopeOverride ?? liveQuoteScope).trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not fetch live quotation from Google Search');
      setQuoteResult(data as QuotationExtraction);
    } catch (err) {
      setQuoteError(err instanceof Error ? err.message : 'Unable to fetch web quotation');
    } finally {
      setReadingQuote(false);
    }
  }

  function handleTriggerVendorQuote(vendor: Vendor) {
    setSubTab('quotation');
    setQuoteMode('web');
    setLiveQuoteVendor(vendor.name);
    setLiveQuoteUrl(vendor.sourceUrl || '');
    fetchLiveVendorQuote(vendor.name, vendor.category, vendor.sourceUrl);
  }

  function handleQuoteFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setQuoteFileName(file.name);
    setQuoteFileMime(file.type || 'application/pdf');
    const reader = new FileReader();
    reader.onloadend = () => {
      setQuoteFileBase64(String(reader.result));
      setQuoteError(null);
    };
    reader.readAsDataURL(file);
  }

  async function handleReadDocumentQuotation() {
    setReadingQuote(true);
    setQuoteError(null);
    setQuoteAddedMsg(null);
    try {
      const res = await fetch('/api/gemini/read-quotation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileBase64: quoteFileBase64 || undefined,
          mimeType: quoteFileMime,
          rawText: quoteText,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not parse quotation');
      setQuoteResult(data as QuotationExtraction);
    } catch (err) {
      setQuoteError(err instanceof Error ? err.message : 'Unable to extract quotation');
    } finally {
      setReadingQuote(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1360px] space-y-6 p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E3DD] pb-5">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#141518]">
            Vendors & Live Google Search Quotations
          </h1>
          <p className="mt-1 text-sm text-[#5F6168]">
            Discover real vendors and publicly listed INR quotations directly from Google Search
            with clickable source citations, or parse uploaded PDF/image quotes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-md border border-[#E5E3DD] bg-white p-1">
          {(
            [
              { id: 'marketplace', label: 'Marketplace', icon: Search },
              { id: 'compare', label: `Compare (${compareIds.length})`, icon: Columns },
              {
                id: 'shortlist',
                label: `Shortlist (${project.shortlistedVendors.length})`,
                icon: Bookmark,
              },
              { id: 'quotation', label: 'Quotations & Web Lookup', icon: FileText },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  subTab === t.id
                    ? 'bg-[#1E3A5F] text-white'
                    : 'text-[#5F6168] hover:text-[#141518]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* SUBTAB 1: MARKETPLACE + LIVE GOOGLE SEARCH */}
      {subTab === 'marketplace' && (
        <div className="space-y-5">
          {/* Live Google Search Bar */}
          <section className="rounded-lg border border-[#E5E3DD] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 font-display text-base font-semibold text-[#141518]">
                  <Globe className="h-4 w-4 text-[#1E3A5F]" />
                  Live Google Search Vendor & Rate Discovery
                </h2>
                <p className="mt-0.5 text-xs text-[#5F6168]">
                  Powered by Gemini Google Search grounding — fetches real businesses, areas,
                  published INR packages, and verified web citations.
                </p>
              </div>
              {discoveredVendors.length > 0 && (
                <div className="text-xs font-medium text-[#1E3A5F]">
                  {discoveredVendors.length} live web vendors saved in this project
                </div>
              )}
            </div>

            <form
              onSubmit={handleWebSearchSubmit}
              className="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-12"
            >
              <input
                type="text"
                value={webQuery}
                onChange={(e) => setWebQuery(e.target.value)}
                placeholder="e.g. luxury interior designers Jubilee Hills or wedding caterers Hyderabad"
                aria-label="Google Search vendor query"
                className="rounded-md border border-[#E5E3DD] bg-[#F7F6F3] px-3 py-2 text-xs text-[#141518] focus:bg-white md:col-span-5"
              />
              <select
                value={webCategory}
                onChange={(e) => setWebCategory(e.target.value as VendorCategory)}
                aria-label="Live search vendor category"
                className="rounded-md border border-[#E5E3DD] bg-white px-2.5 py-2 text-xs text-[#141518] md:col-span-2"
              >
                {CATEGORIES.filter((c): c is VendorCategory => c !== 'All').map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={webCity}
                onChange={(e) => setWebCity(e.target.value)}
                placeholder="City (e.g. Hyderabad)"
                aria-label="Live search city"
                className="rounded-md border border-[#E5E3DD] bg-white px-3 py-2 text-xs text-[#141518] md:col-span-2"
              />
              <button
                type="submit"
                disabled={searchingWeb}
                className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#1E3A5F] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#162C49] disabled:opacity-60 whitespace-nowrap md:col-span-3"
              >
                {searchingWeb ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Searching Google...
                  </>
                ) : (
                  <>
                    <Globe className="h-3.5 w-3.5" />
                    Search Live on Google
                  </>
                )}
              </button>
            </form>

            {/* Quick preset live queries */}
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-[#5F6168]">Quick live searches:</span>
              {QUICK_GOOGLE_SEARCHES.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={searchingWeb}
                  onClick={() => {
                    setWebQuery(preset.query);
                    setWebCategory(preset.category);
                    runLiveVendorSearch(preset.query, preset.category);
                  }}
                  className="rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2.5 py-1 text-[11px] font-medium text-[#141518] transition-colors hover:border-[#1E3A5F] hover:text-[#1E3A5F] disabled:opacity-50"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {webSearchError && (
              <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-[#DC2626]">
                {webSearchError}
              </div>
            )}

            {webMarketSummary && (
              <div className="mt-4 space-y-2 border-t border-[#E5E3DD] pt-3.5">
                <div className="text-xs leading-relaxed text-[#141518]">
                  <span className="font-semibold text-[#1E3A5F]">Google Search Summary</span>
                  {lastSearchedQuery ? ` (${lastSearchedQuery})` : ''}: {webMarketSummary}
                </div>
                {webSources.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#5F6168]">
                    <span className="font-medium text-[#141518]">Sources:</span>
                    {webSources.slice(0, 6).map((src) => (
                      <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#1E3A5F] hover:underline"
                      >
                        {src.title}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    category === cat
                      ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                      : 'border-[#E5E3DD] bg-white text-[#5F6168] hover:text-[#141518]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value as typeof sourceFilter)}
                aria-label="Filter vendor source"
                className="rounded-md border border-[#E5E3DD] bg-white px-2.5 py-2 text-xs text-[#141518]"
              >
                <option value="all">All Sources ({allVendors.length})</option>
                <option value="google_search">
                  Live Google Search ({discoveredVendors.length})
                </option>
                <option value="demo">Demo Directory ({HYDERABAD_DEMO_VENDORS.length})</option>
              </select>

              <div className="relative w-56">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-[#8C887E]" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter listed vendors..."
                  aria-label="Filter listed vendors"
                  className="w-full rounded-md border border-[#E5E3DD] bg-white py-2 pr-3 pl-8 text-xs text-[#141518]"
                />
              </div>
            </div>
          </div>

          {/* Vendor Grid */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredVendors.map((vendor) => {
              const isShortlisted = shortlistMap.has(vendor.id);
              const isCompared = compareIds.includes(vendor.id);
              const isLive = vendor.dataSource === 'google_search' || !vendor.isDemo;
              const safeUrl = sanitizeHttpUrl(vendor.sourceUrl);

              return (
                <article
                  key={vendor.id}
                  className="flex flex-col justify-between rounded-lg border border-[#E5E3DD] bg-white p-5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-[#5F6168]">
                      <span className="truncate">
                        {isLive ? (
                          <span className="font-semibold text-[#1E3A5F]">Google Search</span>
                        ) : (
                          <span>Demo</span>
                        )}{' '}
                        · {vendor.category} · {vendor.area}
                      </span>
                      <span className="shrink-0 font-mono tabular-nums">
                        {vendor.rating.toFixed(1)} ★
                      </span>
                    </div>

                    <h3 className="mt-1.5 font-display text-base font-semibold text-[#141518]">
                      {vendor.name}
                    </h3>
                    <p className="mt-1 text-xs text-[#5F6168]">{vendor.packageName}</p>

                    <div className="mt-3 border-y border-[#E5E3DD] py-2.5">
                      <div className="font-mono text-base font-semibold text-[#141518] tabular-nums">
                        {vendor.startingPriceInr > 0
                          ? formatInr(vendor.startingPriceInr)
                          : 'Quote on Request'}
                      </div>
                      <div className="text-[11px] text-[#5F6168]">
                        {isLive ? vendor.priceBasis : `Demo Listing · ${vendor.priceBasis}`} ·{' '}
                        {vendor.capacityOrScope}
                      </div>
                      {vendor.priceNote && (
                        <div className="mt-1 text-[11px] text-[#5F6168]">{vendor.priceNote}</div>
                      )}
                    </div>

                    <div className="mt-3 space-y-1.5 text-xs text-[#5F6168]">
                      <div>
                        <span className="font-medium text-[#141518]">Services:</span>{' '}
                        {vendor.services.join(', ')}
                      </div>
                      {vendor.phoneOrContact && (
                        <div>
                          <span className="font-medium text-[#141518]">Contact:</span>{' '}
                          {vendor.phoneOrContact}
                        </div>
                      )}
                      {safeUrl && (
                        <div>
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-[#1E3A5F] hover:underline"
                          >
                            Source: {vendor.sourceTitle || 'View Listing'}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 space-y-2 pt-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          toggleShortlist(vendor.id, vendor.name, vendor.startingPriceInr)
                        }
                        className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                          isShortlisted
                            ? 'bg-[#16A34A] text-white'
                            : 'bg-[#1E3A5F] text-white hover:bg-[#162C49]'
                        }`}
                      >
                        {isShortlisted ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            Shortlisted
                          </>
                        ) : (
                          <>
                            <Bookmark className="h-3.5 w-3.5" />
                            Shortlist
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleCompare(vendor.id)}
                        className={`rounded-md border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                          isCompared
                            ? 'border-[#1E3A5F] bg-[#1E3A5F]/10 text-[#1E3A5F]'
                            : 'border-[#E5E3DD] bg-white text-[#141518] hover:bg-[#F7F6F3]'
                        }`}
                      >
                        {isCompared ? 'Comparing' : 'Compare'}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleTriggerVendorQuote(vendor)}
                      className="flex w-full items-center justify-center gap-1.5 rounded-md border border-[#E5E3DD] bg-[#F7F6F3] px-3 py-1.5 text-xs font-medium text-[#141518] transition-colors hover:border-[#1E3A5F] hover:text-[#1E3A5F]"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Fetch Live Quotation from Web
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* SUBTAB 2: SIDE-BY-SIDE COMPARISON */}
      {subTab === 'compare' && (
        <div className="rounded-lg border border-[#E5E3DD] bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[#141518]">
                Side-by-Side Vendor Comparison
              </h2>
              <p className="text-xs text-[#5F6168]">
                Compare up to 3 vendors — including live Google Search results and demonstration
                listings.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSubTab('marketplace')}
              className="text-xs font-semibold text-[#1E3A5F] hover:underline"
            >
              Adjust Selection
            </button>
          </div>

          {comparedVendors.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#5F6168]">
              No vendors selected for comparison yet. Click "Compare" on any vendor card.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-y border-[#E5E3DD] bg-[#F7F6F3]">
                  <tr>
                    <th className="w-40 px-4 py-3 font-semibold text-[#5F6168]">Attribute</th>
                    {comparedVendors.map((v) => (
                      <th key={v.id} className="px-4 py-3 font-semibold text-[#141518]">
                        <div>{v.name}</div>
                        <div className="text-[11px] font-normal text-[#5F6168]">
                          {v.dataSource === 'google_search' ? 'Google Search' : 'Demo'} ·{' '}
                          {v.category} · {v.area}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E3DD]">
                  <tr>
                    <td className="px-4 py-3 font-medium text-[#5F6168]">Listed / Est. Price</td>
                    {comparedVendors.map((v) => (
                      <td
                        key={v.id}
                        className="px-4 py-3 font-mono text-sm font-semibold text-[#141518] tabular-nums"
                      >
                        {v.startingPriceInr > 0
                          ? formatInr(v.startingPriceInr)
                          : 'Quote on Request'}
                        <div className="font-sans text-[11px] font-normal text-[#5F6168]">
                          {v.dataSource === 'google_search' ? 'Live Google Search' : 'Demo'} ·{' '}
                          {v.priceBasis}
                        </div>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-medium text-[#5F6168]">Package</td>
                    {comparedVendors.map((v) => (
                      <td key={v.id} className="px-4 py-3 text-[#141518]">
                        {v.packageName}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-medium text-[#5F6168]">Capacity / Scope</td>
                    {comparedVendors.map((v) => (
                      <td key={v.id} className="px-4 py-3 text-[#141518]">
                        {v.capacityOrScope}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-medium text-[#5F6168]">Services</td>
                    {comparedVendors.map((v) => (
                      <td key={v.id} className="px-4 py-3 text-[#5F6168]">
                        <ul className="list-disc space-y-1 pl-4">
                          {v.services.map((s) => (
                            <li key={s}>{s}</li>
                          ))}
                        </ul>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-medium text-[#5F6168]">Inclusions</td>
                    {comparedVendors.map((v) => (
                      <td key={v.id} className="px-4 py-3 text-[#5F6168]">
                        <ul className="list-disc space-y-1 pl-4">
                          {v.inclusions.map((inc) => (
                            <li key={inc}>{inc}</li>
                          ))}
                        </ul>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-medium text-[#5F6168]">Source / Lead Time</td>
                    {comparedVendors.map((v) => {
                      const safeUrl = sanitizeHttpUrl(v.sourceUrl);
                      return (
                        <td key={v.id} className="px-4 py-3 text-[#141518]">
                          <div>{v.leadTime}</div>
                          {safeUrl && (
                            <a
                              href={safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#1E3A5F] hover:underline"
                            >
                              {v.sourceTitle || 'Open Source'}
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: SHORTLIST & MANUAL QUOTATION TRACKING */}
      {subTab === 'shortlist' && (
        <div className="space-y-4">
          {project.shortlistedVendors.length === 0 ? (
            <div className="rounded-lg border border-[#E5E3DD] bg-white p-10 text-center">
              <p className="text-sm font-medium text-[#141518]">No vendors shortlisted yet</p>
              <p className="mt-1 text-xs text-[#5F6168]">
                Shortlist vendors from live Google Search or the marketplace to track quotations,
                booking status, and negotiation notes.
              </p>
              <button
                type="button"
                onClick={() => setSubTab('marketplace')}
                className="mt-4 rounded-md bg-[#1E3A5F] px-4 py-2 text-xs font-semibold text-white"
              >
                Browse Marketplace
              </button>
            </div>
          ) : (
            project.shortlistedVendors.map((entry) => {
              const vendor = allVendors.find((v) => v.id === entry.vendorId);
              if (!vendor) return null;
              const safeUrl = sanitizeHttpUrl(vendor.sourceUrl);
              return (
                <div
                  key={entry.vendorId}
                  className="grid grid-cols-1 gap-4 rounded-lg border border-[#E5E3DD] bg-white p-5 lg:grid-cols-12"
                >
                  <div className="lg:col-span-4">
                    <div className="text-xs text-[#5F6168]">
                      {vendor.dataSource === 'google_search' ? 'Google Search' : 'Demo'} ·{' '}
                      {vendor.category} · {vendor.area}
                    </div>
                    <h3 className="mt-0.5 font-display text-base font-semibold text-[#141518]">
                      {vendor.name}
                    </h3>
                    <p className="mt-1 text-xs text-[#5F6168]">{vendor.packageName}</p>
                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#1E3A5F] hover:underline"
                      >
                        View Web Source
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3 lg:col-span-4">
                    <label className="text-xs font-medium text-[#5F6168]">
                      Selection Status
                      <select
                        value={entry.status}
                        onChange={(e) =>
                          updateShortlistEntry(entry.vendorId, {
                            status: e.target.value as ShortlistedVendor['status'],
                          })
                        }
                        className="mt-1 w-full rounded-md border border-[#E5E3DD] bg-white px-2.5 py-1.5 text-xs text-[#141518]"
                      >
                        <option value="Shortlisted">Shortlisted</option>
                        <option value="Quote Requested">Quote Requested</option>
                        <option value="Negotiating">Negotiating</option>
                        <option value="Booked">Booked</option>
                        <option value="Declined">Declined</option>
                      </select>
                    </label>

                    <label className="text-xs font-medium text-[#5F6168]">
                      Quoted Amount (INR)
                      <input
                        type="number"
                        value={entry.quotedAmountInr ?? vendor.startingPriceInr}
                        onChange={(e) =>
                          updateShortlistEntry(entry.vendorId, {
                            quotedAmountInr: Number(e.target.value) || 0,
                          })
                        }
                        className="mt-1 w-full rounded-md border border-[#E5E3DD] px-2.5 py-1.5 font-mono text-xs text-[#141518] tabular-nums"
                      />
                    </label>
                  </div>

                  <div className="flex flex-col justify-between gap-2 lg:col-span-4">
                    <label className="text-xs font-medium text-[#5F6168]">
                      Negotiation Notes
                      <input
                        type="text"
                        value={entry.notes}
                        onChange={(e) =>
                          updateShortlistEntry(entry.vendorId, { notes: e.target.value })
                        }
                        placeholder="Add quote terms or callback notes..."
                        className="mt-1 w-full rounded-md border border-[#E5E3DD] px-2.5 py-1.5 text-xs text-[#141518]"
                      />
                    </label>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleTriggerVendorQuote(vendor)}
                        className="text-xs font-medium text-[#1E3A5F] hover:underline"
                      >
                        Fetch Web Quote
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          toggleShortlist(vendor.id, vendor.name, vendor.startingPriceInr)
                        }
                        className="text-xs text-[#DC2626] hover:underline"
                      >
                        Remove from Shortlist
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* SUBTAB 4: LIVE WEB QUOTATION LOOKUP + DOCUMENT READER (NF-10) */}
      {subTab === 'quotation' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-lg border border-[#E5E3DD] bg-white p-5 lg:col-span-5">
            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-1 rounded-md border border-[#E5E3DD] bg-[#F7F6F3] p-1">
              <button
                type="button"
                onClick={() => {
                  setQuoteMode('web');
                  setQuoteError(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded py-1.5 text-xs font-semibold transition-colors ${
                  quoteMode === 'web'
                    ? 'bg-white text-[#1E3A5F] shadow-2xs'
                    : 'text-[#5F6168] hover:text-[#141518]'
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                Live Google / URL
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuoteMode('document');
                  setQuoteError(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded py-1.5 text-xs font-semibold transition-colors ${
                  quoteMode === 'document'
                    ? 'bg-white text-[#1E3A5F] shadow-2xs'
                    : 'text-[#5F6168] hover:text-[#141518]'
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                Upload PDF / Text
              </button>
            </div>

            {quoteMode === 'web' ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!liveQuoteVendor.trim() && !liveQuoteUrl.trim()) {
                    setQuoteError('Enter a vendor name or paste a vendor listing URL.');
                    return;
                  }
                  fetchLiveVendorQuote(liveQuoteVendor, webCategory, liveQuoteUrl, liveQuoteScope);
                }}
                className="space-y-3"
              >
                <div>
                  <h2 className="font-display text-base font-semibold text-[#141518]">
                    Fetch Live Vendor Quotation via Google Search
                  </h2>
                  <p className="mt-0.5 text-xs text-[#5F6168]">
                    Enter any real Hyderabad/India vendor name or paste their website / directory
                    URL to pull publicly listed package rates, GST, and inclusions.
                  </p>
                </div>

                <label className="block text-xs font-medium text-[#141518]">
                  Vendor / Business Name
                  <input
                    type="text"
                    value={liveQuoteVendor}
                    onChange={(e) => setLiveQuoteVendor(e.target.value)}
                    placeholder="e.g. Livspace Hyderabad, Taj Falaknuma Palace, or local caterer"
                    className="mt-1 w-full rounded-md border border-[#E5E3DD] px-3 py-2 text-xs font-normal text-[#141518]"
                  />
                </label>

                <label className="block text-xs font-medium text-[#141518]">
                  Optional Vendor Website or Listing URL
                  <input
                    type="url"
                    value={liveQuoteUrl}
                    onChange={(e) => setLiveQuoteUrl(e.target.value)}
                    placeholder="https://..."
                    className="mt-1 w-full rounded-md border border-[#E5E3DD] px-3 py-2 text-xs font-normal text-[#141518]"
                  />
                </label>

                <label className="block text-xs font-medium text-[#141518]">
                  Project Scope Context
                  <textarea
                    rows={3}
                    value={liveQuoteScope}
                    onChange={(e) => setLiveQuoteScope(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[#E5E3DD] p-2.5 text-xs font-normal text-[#141518]"
                  />
                </label>

                <button
                  type="submit"
                  disabled={readingQuote}
                  className="flex w-full items-center justify-center gap-2 rounded-md bg-[#1E3A5F] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-60"
                >
                  {readingQuote ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Fetching Public Rates via Google Search...
                    </>
                  ) : (
                    <>
                      <Globe className="h-4 w-4" />
                      Fetch Live INR Quotation Breakdown
                    </>
                  )}
                </button>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-[#141518]">
                    Upload or Paste Quotation
                  </h2>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#E5E3DD] bg-[#F7F6F3] px-3 py-1.5 text-xs font-medium text-[#141518] hover:bg-[#ECEAE3]">
                    <Upload className="h-3.5 w-3.5" />
                    PDF / Image
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      onChange={handleQuoteFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                {quoteFileName && (
                  <div className="rounded-md bg-[#F7F6F3] px-3 py-2 text-xs text-[#141518]">
                    Attached file: <span className="font-medium">{quoteFileName}</span>
                  </div>
                )}

                <label className="block text-xs font-medium text-[#141518]">
                  Quotation Text (Preloaded sample ready to test)
                  <textarea
                    rows={9}
                    value={quoteText}
                    onChange={(e) => setQuoteText(e.target.value)}
                    className="mt-1.5 w-full rounded-md border border-[#E5E3DD] p-3 font-mono text-xs text-[#141518]"
                  />
                </label>

                <button
                  type="button"
                  onClick={handleReadDocumentQuotation}
                  disabled={readingQuote}
                  className="flex w-full items-center justify-center gap-2 rounded-md bg-[#1E3A5F] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-60"
                >
                  {readingQuote ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Extracting Quotation with Gemini...
                    </>
                  ) : (
                    <>
                      <FileText className="h-4 w-4" />
                      Extract Line Items, Taxes & Inclusions
                    </>
                  )}
                </button>
              </div>
            )}

            {quoteError && (
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-[#DC2626]">
                {quoteError}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-[#E5E3DD] bg-white p-6 lg:col-span-7">
            {!quoteResult ? (
              <div className="flex h-full min-h-[340px] flex-col items-center justify-center px-4 text-center">
                <Globe className="h-9 w-9 text-[#9C978D]" />
                <h3 className="mt-3 font-display text-base font-semibold text-[#141518]">
                  Structured Quotation & Live Pricing Breakdown
                </h3>
                <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#5F6168]">
                  Search any real vendor via Google Search, paste a listing URL, or upload a vendor
                  PDF/photo to extract itemized INR pricing, GST taxes, inclusions, exclusions, and
                  source links ready to push directly into your Budget Tracker.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E3DD] pb-4">
                  <div>
                    <div className="text-xs text-[#5F6168]">
                      {quoteResult.isWebGrounded ? 'Live Google Search Grounded · ' : ''}
                      {quoteResult.documentType}
                    </div>
                    <h3 className="font-display text-lg font-semibold text-[#141518]">
                      {quoteResult.vendorName}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onAddBudgetFromQuote({
                        category: 'Vendor Quotation',
                        title: `${quoteResult.vendorName} (${quoteResult.documentType})`,
                        vendorName: quoteResult.vendorName,
                        allocatedInr: quoteResult.totalInr,
                        estimatedInr: quoteResult.totalInr,
                        confirmedInr: 0,
                        status: 'Quoted',
                        notes: `${
                          quoteResult.isWebGrounded ? 'Live Google Search lookup' : 'Document reader'
                        } (${quoteResult.lineItems.length} items, incl. GST ${formatInr(
                          quoteResult.taxInr
                        )})`,
                      });
                      setQuoteAddedMsg('Added quotation to project Budget Tracker.');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#162C49]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add to Budget Tracker
                  </button>
                </div>

                {quoteAddedMsg && (
                  <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-[#16A34A]">
                    {quoteAddedMsg}
                  </div>
                )}

                {quoteResult.pricingDisclaimer && (
                  <div className="rounded-md border border-[#E5E3DD] bg-[#F7F6F3] px-3 py-2 text-[11px] text-[#5F6168]">
                    {quoteResult.pricingDisclaimer}
                  </div>
                )}

                <div className="grid grid-cols-3 divide-x divide-[#E5E3DD] rounded-md border border-[#E5E3DD] bg-[#F7F6F3]">
                  <div className="p-3">
                    <div className="text-[11px] text-[#5F6168]">Subtotal</div>
                    <div className="mt-1 font-mono text-sm font-semibold text-[#141518] tabular-nums">
                      {formatInr(quoteResult.subtotalInr)}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[11px] text-[#5F6168]">GST / Taxes</div>
                    <div className="mt-1 font-mono text-sm font-semibold text-[#141518] tabular-nums">
                      {formatInr(quoteResult.taxInr)}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[11px] text-[#5F6168]">Grand Total</div>
                    <div className="mt-1 font-mono text-sm font-semibold text-[#1E3A5F] tabular-nums">
                      {formatInr(quoteResult.totalInr)}
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-md border border-[#E5E3DD]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E5E3DD] bg-[#F7F6F3] text-[#5F6168]">
                      <tr>
                        <th className="px-3 py-2 font-medium">Description</th>
                        <th className="px-3 py-2 font-medium">Qty</th>
                        <th className="px-3 py-2 text-right font-medium">Amount (INR)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E3DD]">
                      {quoteResult.lineItems.map((li, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2 text-[#141518]">{li.description}</td>
                          <td className="px-3 py-2 text-[#5F6168]">{li.quantity}</td>
                          <td className="px-3 py-2 text-right font-mono text-[#141518] tabular-nums">
                            {formatInr(li.amountInr)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <div className="text-xs font-semibold text-[#16A34A]">Inclusions</div>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-[#5F6168]">
                      {quoteResult.inclusions.map((inc, i) => (
                        <li key={i}>{inc}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-[#D97706]">Exclusions</div>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-[#5F6168]">
                      {quoteResult.exclusions.map((exc, i) => (
                        <li key={i}>{exc}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                {quoteResult.savingsNotes.length > 0 && (
                  <div className="rounded-md bg-[#F7F6F3] p-3.5">
                    <div className="text-xs font-semibold text-[#141518]">
                      Negotiation & Market Notes
                    </div>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-[#5F6168]">
                      {quoteResult.savingsNotes.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {quoteResult.sources && quoteResult.sources.length > 0 && (
                  <div className="border-t border-[#E5E3DD] pt-3">
                    <div className="text-xs font-semibold text-[#141518]">
                      Google Search & Web Sources
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5">
                      {quoteResult.sources.map((src) => {
                        const safe = sanitizeHttpUrl(src.url);
                        if (!safe) return null;
                        return (
                          <a
                            key={safe}
                            href={safe}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-[#1E3A5F] hover:underline"
                          >
                            {src.title}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
