import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bot,
  CheckCircle2,
  ExternalLink,
  IndianRupee,
  Layers,
  Loader2,
  MapPin,
  Search,
  Send,
  Sparkles,
  Store,
  Zap,
} from 'lucide-react';
import type {
  BudgetItem,
  BudgetScenario,
  LocalDealerResult,
  PriceWatchItem,
  ProcurementChatTurn,
  Project,
  ProjectProcurementState,
  QuotationRequestRecord,
  ResearchedProduct,
  ResearchMode,
  RetailerOffer,
} from '../../types';
import { computeBudgetSummary, formatInr } from '../../utils/calculations';
import {
  buildBaselineBudgetScenarios,
  buildRfqEmailDraft,
  compareRetailerOffers,
  createEmptyProcurementState,
} from '../../utils/procurement';
import { BudgetScenariosWatchPanel } from './BudgetScenariosWatchPanel';
import { LocalDealersRfqPanel } from './LocalDealersRfqPanel';
import { ProductComparisonPanel } from './ProductComparisonPanel';

interface MarketIntelligenceViewProps {
  project: Project;
  senderName: string;
  onUpdateProcurement: (
    updater: (prev: ProjectProcurementState) => ProjectProcurementState,
    activityMessage?: string
  ) => void;
  onAddBudgetItem: (item: Omit<BudgetItem, 'id'>, activityMessage: string) => void;
  onApplyScenarioToBudget: (scenario: BudgetScenario) => void;
}

type MarketSubTab = 'assistant' | 'compare' | 'dealers_rfq' | 'scenarios' | 'watchlist';

const QUICK_PROMPTS = [
  {
    label: '65" OLED / Mini-LED TV ≤ ₹1.2L (Movies & Gaming)',
    mode: 'deep' as ResearchMode,
    prompt:
      'Find the best 65-inch OLED or Mini-LED television under ₹1,20,000 for movies and gaming in Hyderabad and compare across Amazon India, Flipkart, Croma, Reliance Digital, and Vijay Sales.',
  },
  {
    label: 'Best Refrigerator ≤ ₹80,000',
    mode: 'quick' as ResearchMode,
    prompt:
      'Find the best frost-free side-by-side or double-door refrigerator under ₹80,000 in Hyderabad with 5-year+ compressor warranty and compare major Indian retailers.',
  },
  {
    label: 'Autonomous Agent: Modular Kitchen + Offline Quotes',
    mode: 'agent' as ResearchMode,
    prompt:
      'Research modular kitchen options for a luxury Hyderabad apartment, discover top local dealers near Jubilee Hills, and draft a formal RFQ without revealing my maximum budget.',
  },
  {
    label: '3 Complete Home Interior Budgets ≤ ₹15L',
    mode: 'agent' as ResearchMode,
    prompt:
      'Create Economy, Balanced, and Premium home interior and appliance procurement budgets under ₹15,00,000 for Hyderabad.',
  },
];

export function MarketIntelligenceView({
  project,
  senderName,
  onUpdateProcurement,
  onAddBudgetItem,
  onApplyScenarioToBudget,
}: MarketIntelligenceViewProps) {
  const [activeTab, setActiveTab] = useState<MarketSubTab>('assistant');
  const [researchMode, setResearchMode] = useState<ResearchMode>('deep');
  const [queryInput, setQueryInput] = useState('');
  const [runningAgent, setRunningAgent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const procurement: ProjectProcurementState = useMemo(() => {
    if (project.procurement) {
      return {
        ...project.procurement,
        budgetScenarios:
          project.procurement.budgetScenarios.length > 0
            ? project.procurement.budgetScenarios
            : buildBaselineBudgetScenarios(project),
      };
    }
    return createEmptyProcurementState(project);
  }, [project]);

  const budgetSummary = useMemo(
    () => computeBudgetSummary(project.totalBudgetInr, project.budgetItems),
    [project.totalBudgetInr, project.budgetItems]
  );

  const shortlistedIds = useMemo(
    () => new Set(procurement.shortlistedProducts.map((p) => p.id)),
    [procurement.shortlistedProducts]
  );
  const watchedModels = useMemo(
    () => new Set(procurement.priceWatchlist.map((w) => w.modelNumber)),
    [procurement.priceWatchlist]
  );

  function showBanner(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3600);
  }

  async function runQuery(promptText: string, overrideMode?: ResearchMode) {
    const cleanPrompt = promptText.trim();
    if (cleanPrompt.length < 3) return;
    const modeToUse = overrideMode || researchMode;

    setRunningAgent(true);
    setError(null);

    const userTurn: ProcurementChatTurn = {
      id: `turn-u-${Date.now()}`,
      role: 'user',
      mode: modeToUse,
      content: cleanPrompt,
      timestamp: new Date().toISOString(),
    };

    onUpdateProcurement((prev) => ({
      ...prev,
      chatHistory: [...prev.chatHistory, userTurn].slice(-20),
    }));

    try {
      const resp = await fetch('/api/procurement/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: cleanPrompt,
          mode: modeToUse,
          projectContext: {
            name: project.name,
            type: project.type,
            location: project.location,
            totalBudgetInr: project.totalBudgetInr,
            remainingBudgetInr: budgetSummary.remainingBudgetInr,
            stylePreference: project.stylePreference,
            shortlistedNames: procurement.shortlistedProducts.map(
              (p) => `${p.brand} ${p.modelNumber}`
            ),
          },
          history: procurement.chatHistory.slice(-4).map((h) => ({
            role: h.role,
            content: h.content,
          })),
          senderName,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Live market research failed.');

      const assistantTurn: ProcurementChatTurn = {
        id: `turn-a-${Date.now()}`,
        role: 'assistant',
        mode: modeToUse,
        content: data.reply || 'Completed live procurement research.',
        timestamp: data.retrievedAt || new Date().toISOString(),
        steps: data.steps || [],
        sources: data.sources || [],
        isFresh: true,
      };

      onUpdateProcurement((prev) => {
        const prevRecentCached = prev.recentProducts.map((p) => ({ ...p, isFresh: false }));
        const freshProducts = (data.products || []) as ResearchedProduct[];
        const nextProducts =
          freshProducts.length > 0 ? freshProducts : prevRecentCached;

        const nextDealers =
          Array.isArray(data.localDealers) && data.localDealers.length > 0
            ? (data.localDealers as LocalDealerResult[])
            : prev.localDealers;

        const incomingDrafts = (data.quotationDrafts || []) as QuotationRequestRecord[];
        const nextQuotations = [...incomingDrafts, ...prev.quotations].slice(0, 30);

        const incomingScenarios = (data.budgetScenarios || []) as BudgetScenario[];
        const nextScenarios =
          incomingScenarios.length > 0 ? incomingScenarios : prev.budgetScenarios;

        return {
          ...prev,
          chatHistory: [...prev.chatHistory, assistantTurn].slice(-20),
          recentProducts: nextProducts,
          localDealers: nextDealers,
          quotations: nextQuotations,
          budgetScenarios: nextScenarios,
          lastUpdatedAt: new Date().toISOString(),
        };
      }, `Completed live ${modeToUse} procurement search: "${cleanPrompt.slice(0, 60)}"`);

      setQueryInput('');
      showBanner(
        `Live ${modeToUse} search finished: ${data.products?.length ?? 0} product(s), ${
          data.localDealers?.length ?? 0
        } local dealer(s), ${data.sources?.length ?? 0} source(s).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete live procurement search.');
    } finally {
      setRunningAgent(false);
    }
  }

  function handleAddProductToBudget(product: ResearchedProduct, chosenOffer?: RetailerOffer) {
    const cmp = compareRetailerOffers(product.offers, false);
    const bestOffer =
      chosenOffer ?? product.offers.find((o) => o.id === cmp.lowestOfferId) ?? product.offers[0];
    const price = bestOffer?.listedPriceInr || cmp.lowestPriceInr || 0;

    onAddBudgetItem(
      {
        category: product.category || 'Appliances & Electronics',
        title: `${product.name} (${product.modelNumber})`,
        vendorName: bestOffer?.retailer || product.brand,
        allocatedInr: price > 0 ? price : 100000,
        estimatedInr: price > 0 ? price : 100000,
        confirmedInr: 0,
        status: price > 0 ? 'Quoted' : 'Planned',
        notes: bestOffer
          ? `${bestOffer.provenance} · ${bestOffer.sourceUrl || bestOffer.retailer}`
          : 'Added from Market Intelligence',
      },
      `Added "${product.name}" (${formatInr(price)}) to ${project.name} Budget`
    );
    showBanner(`Added ${product.name} to ${project.name} budget.`);
  }

  function handleToggleShortlist(product: ResearchedProduct) {
    const exists = shortlistedIds.has(product.id);
    onUpdateProcurement((prev) => ({
      ...prev,
      shortlistedProducts: exists
        ? prev.shortlistedProducts.filter((p) => p.id !== product.id)
        : [product, ...prev.shortlistedProducts].slice(0, 30),
    }), exists ? `Removed ${product.name} from shortlist` : `Shortlisted ${product.name}`);
    showBanner(exists ? `Removed ${product.name} from shortlist.` : `Saved ${product.name} to shortlist.`);
  }

  function handleWatchPrice(product: ResearchedProduct, targetPriceInr: number) {
    const cmp = compareRetailerOffers(product.offers, false);
    const bestOffer = product.offers.find((o) => o.id === cmp.lowestOfferId);
    const now = new Date().toISOString();

    const item: PriceWatchItem = {
      id: `watch-${Date.now().toString(36)}`,
      productName: product.name,
      brand: product.brand,
      modelNumber: product.modelNumber,
      category: product.category,
      targetPriceInr,
      currentLowestInr: cmp.lowestPriceInr,
      currentBestRetailer: bestOffer?.retailer || 'Check retailers',
      sourceUrl: bestOffer?.sourceUrl || product.sources[0]?.url,
      provenance: bestOffer?.provenance || 'Search result price',
      lastCheckedAt: now,
      history:
        cmp.lowestPriceInr > 0
          ? [
              {
                timestamp: now,
                priceInr: cmp.lowestPriceInr,
                retailer: bestOffer?.retailer || 'Live search',
                provenance: bestOffer?.provenance || 'Search result price',
              },
            ]
          : [],
      alertTriggered: cmp.lowestPriceInr > 0 && cmp.lowestPriceInr <= targetPriceInr,
    };

    onUpdateProcurement((prev) => {
      const withoutDup = prev.priceWatchlist.filter(
        (w) => w.modelNumber.toLowerCase() !== product.modelNumber.toLowerCase()
      );
      return { ...prev, priceWatchlist: [item, ...withoutDup] };
    }, `Created price alert for ${product.brand} ${product.modelNumber} (Target ${formatInr(targetPriceInr)})`);

    showBanner(
      `Price alert set for ${product.modelNumber} at target ${formatInr(targetPriceInr)}.`
    );
  }

  function handleDraftRfqForProduct(product: ResearchedProduct, retailerName?: string) {
    const vendorName = retailerName || `Authorized ${product.brand} Dealer (${project.location.split(',')[0]})`;
    const draft = buildRfqEmailDraft({
      vendorName,
      productOrScope: product.name,
      modelNumber: product.modelNumber,
      location: project.location,
      projectName: project.name,
      targetDate: project.targetDate,
      senderName,
      includeMaxBudget: false,
    });
    const record: QuotationRequestRecord = {
      id: `rfq-${Date.now().toString(36)}`,
      vendorName,
      productOrScope: product.name,
      modelNumber: product.modelNumber,
      status: 'Quotation drafted',
      subject: draft.subject,
      body: draft.body,
      disclosedMaxBudget: false,
      updatedAt: new Date().toISOString(),
    };
    onUpdateProcurement(
      (prev) => ({ ...prev, quotations: [record, ...prev.quotations] }),
      `Drafted RFQ for ${product.name} (${vendorName})`
    );
    setActiveTab('dealers_rfq');
    showBanner(`Drafted privacy-safe RFQ for ${vendorName}.`);
  }

  const tabs: Array<{ id: MarketSubTab; label: string; count?: number; icon: typeof Search }> = [
    { id: 'assistant', label: 'AI Procurement Assistant', icon: Sparkles },
    {
      id: 'compare',
      label: 'Compare Products & Retailers',
      count: procurement.recentProducts.length,
      icon: Store,
    },
    {
      id: 'dealers_rfq',
      label: 'Local Dealers & RFQ Inbox',
      count: procurement.localDealers.length + procurement.quotations.length,
      icon: MapPin,
    },
    {
      id: 'scenarios',
      label: 'Budget Scenarios',
      count: procurement.budgetScenarios.length,
      icon: Layers,
    },
    {
      id: 'watchlist',
      label: 'Price Watchlist & Shortlist',
      count: procurement.priceWatchlist.length + procurement.shortlistedProducts.length,
      icon: Bell,
    },
  ];

  return (
    <div className="mx-auto max-w-[1440px] space-y-5 p-4 lg:p-6">
      {/* Header & Active Project Procurement Context Strip */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E3DD] pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#1E3A5F]">
            Autonomous Market Intelligence & Procurement Engine
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#141518]">
            Market Intelligence — {project.name}
          </h1>
          <p className="mt-1 text-xs text-[#5F6168]">
            Live Indian market search, exact-model multi-retailer comparison, Google Maps dealer
            discovery, privacy-safe RFQs, and deterministic INR budget optimization.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#E5E3DD] bg-white px-4 py-2.5 text-xs">
          <div>
            <div className="text-[10px] uppercase tracking-wide text-[#5F6168]">Location</div>
            <div className="font-semibold text-[#141518]">{project.location}</div>
          </div>
          <div className="h-7 w-px bg-[#E5E3DD]" />
          <div>
            <div className="text-[10px] uppercase tracking-wide text-[#5F6168]">Total Budget</div>
            <div className="font-mono font-bold text-[#141518] tabular-nums">
              {formatInr(project.totalBudgetInr)}
            </div>
          </div>
          <div className="h-7 w-px bg-[#E5E3DD]" />
          <div>
            <div className="text-[10px] uppercase tracking-wide text-[#5F6168]">Remaining</div>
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

      {/* Sub-Navigation Bar */}
      <nav
        aria-label="Market Intelligence sections"
        className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#E5E3DD] bg-white p-1.5"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#1E3A5F] text-white'
                  : 'text-[#5F6168] hover:bg-[#F7F6F3] hover:text-[#141518]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && tab.count > 0 && (
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-[#F3F2EE] text-[#141518]'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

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

      {/* TAB 1: AI PROCUREMENT ASSISTANT */}
      {activeTab === 'assistant' && (
        <div className="space-y-5">
          <section className="rounded-lg border border-[#E5E3DD] bg-white p-5">
            {/* 3 Research Modes Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#141518]">
                  Natural-Language Procurement Research
                </h2>
                <p className="text-xs text-[#5F6168]">
                  Aware of {project.name} ({project.location}), your remaining budget, and
                  shortlisted models.
                </p>
              </div>

              <div
                role="group"
                aria-label="Research mode"
                className="flex w-full flex-wrap gap-1 rounded-md border border-[#E5E3DD] bg-[#F7F6F3] p-1 sm:inline-flex sm:w-auto sm:flex-nowrap sm:gap-0"
              >
                {(
                  [
                    { id: 'quick', label: 'Quick Search', icon: Zap },
                    { id: 'deep', label: 'Deep Research', icon: Search },
                    { id: 'agent', label: 'Procurement Agent', icon: Bot },
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  const active = researchMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setResearchMode(m.id)}
                      className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:flex-initial ${
                        active
                          ? 'bg-[#1E3A5F] text-white'
                          : 'text-[#5F6168] hover:text-[#141518]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Prompt Input Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runQuery(queryInput);
              }}
              className="mt-4 flex flex-col gap-2.5 sm:flex-row"
            >
              <input
                type="text"
                aria-label="Procurement research request"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="Ask e.g. 'Find the best 65-inch OLED or Mini-LED TV under ₹1,20,000 for movies and gaming and compare Indian retailers'"
                className="flex-1 rounded-md border border-[#E5E3DD] bg-[#F7F6F3] px-3.5 py-2.5 text-sm text-[#141518] placeholder:text-[#8C887E] focus:border-[#1E3A5F] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={runningAgent || queryInput.trim().length < 3}
                className="inline-flex items-center justify-center gap-2 rounded-md bg-[#1E3A5F] px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#162C49] disabled:opacity-60 whitespace-nowrap"
              >
                {runningAgent ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Researching Live...
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    Run Live Research
                  </>
                )}
              </button>
            </form>

            {/* Curated Prompts */}
            <div className="mt-3 flex flex-wrap gap-2">
              {QUICK_PROMPTS.map((qp) => (
                <button
                  key={qp.label}
                  type="button"
                  disabled={runningAgent}
                  onClick={() => {
                    setResearchMode(qp.mode);
                    setQueryInput(qp.prompt);
                    runQuery(qp.prompt, qp.mode);
                  }}
                  className="rounded border border-[#E5E3DD] bg-[#FAF9F6] px-2.5 py-1.5 text-[11px] font-medium text-[#374151] transition-colors hover:border-[#1E3A5F] hover:text-[#1E3A5F] disabled:opacity-50"
                >
                  {qp.label}
                </button>
              ))}
            </div>
          </section>

          {/* Conversation & Real Completed Tool Steps */}
          {procurement.chatHistory.length > 0 && (
            <section className="space-y-3">
              {procurement.chatHistory.slice(-4).map((turn) => (
                <div
                  key={turn.id}
                  className={`rounded-lg border p-4 ${
                    turn.role === 'user'
                      ? 'border-[#D9E2EC] bg-[#F4F7FA]'
                      : 'border-[#E5E3DD] bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5F6168]">
                    <span className="font-semibold text-[#141518]">
                      {turn.role === 'user' ? `${senderName}` : 'NestFlow Procurement Intelligence'} ·{' '}
                      <span className="uppercase">{turn.mode}</span>
                    </span>
                    <span className="font-mono">
                      {new Date(turn.timestamp).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  {/* Honest Completed Research Steps Log */}
                  {turn.steps && turn.steps.length > 0 && (
                    <div className="mt-2.5 space-y-1 rounded-md border border-[#EFECE6] bg-[#FAF9F6] p-2.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-[#5F6168]">
                        Executed Live Research Steps
                      </div>
                      {turn.steps.map((step, i) => (
                        <div key={i} className="flex items-start gap-2 text-[11px]">
                          <CheckCircle2
                            className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                              step.status === 'failed'
                                ? 'text-[#B91C1C]'
                                : step.status === 'partial'
                                ? 'text-[#B45309]'
                                : 'text-[#047857]'
                            }`}
                          />
                          <div>
                            <span className="font-semibold text-[#141518]">{step.label}:</span>{' '}
                            <span className="text-[#5F6168]">{step.detail}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-[#141518]">
                    {turn.content
                      .split('\n')
                      .map((rawLine) => rawLine.trim())
                      .filter(Boolean)
                      .map((line, lineIdx) => {
                        const isHeading = /^#{1,4}\s+/.test(line);
                        const cleaned = line
                          .replace(/^#{1,4}\s+/, '')
                          .replace(/^\*\*(.+?)\*\*$/, '$1');
                        const parts = cleaned.split(/(\*\*[^*]+\*\*)/g);
                        const rendered = parts.map((part, pIdx) =>
                          part.startsWith('**') && part.endsWith('**') ? (
                            <strong key={pIdx} className="font-semibold text-[#141518]">
                              {part.slice(2, -2)}
                            </strong>
                          ) : (
                            <span key={pIdx}>{part}</span>
                          )
                        );
                        if (isHeading) {
                          return (
                            <div
                              key={lineIdx}
                              className="pt-1 font-display text-[13px] font-bold text-[#141518]"
                            >
                              {rendered}
                            </div>
                          );
                        }
                        if (/^[-•*]\s+/.test(cleaned)) {
                          return (
                            <div key={lineIdx} className="flex items-start gap-2 pl-1">
                              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1E3A5F]" />
                              <span>
                                {cleaned
                                  .replace(/^[-•*]\s+/, '')
                                  .split(/(\*\*[^*]+\*\*)/g)
                                  .map((p, idx) =>
                                    p.startsWith('**') && p.endsWith('**') ? (
                                      <strong key={idx} className="font-semibold text-[#141518]">
                                        {p.slice(2, -2)}
                                      </strong>
                                    ) : (
                                      <span key={idx}>{p}</span>
                                    )
                                  )}
                              </span>
                            </div>
                          );
                        }
                        return <p key={lineIdx}>{rendered}</p>;
                      })}
                  </div>

                  {/* Grounded Clickable Sources */}
                  {turn.sources && turn.sources.length > 0 && (
                    <div className="mt-3 border-t border-[#EFECE6] pt-2.5">
                      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#5F6168]">
                        Grounded Live Sources ({turn.sources.length})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {turn.sources.slice(0, 8).map((src) => (
                          <a
                            key={src.url}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2 py-0.5 text-[11px] font-medium text-[#1E3A5F] hover:bg-[#ECEAE3]"
                          >
                            <span className="max-w-[180px] truncate">{src.title}</span>
                            <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </section>
          )}

          {/* Live Researched Products Immediately Actionable Below Assistant */}
          {procurement.recentProducts.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-[#141518]">
                  Live Product Recommendations & Multi-Retailer Matrix
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('compare')}
                  className="text-xs font-semibold text-[#1E3A5F] hover:underline"
                >
                  Open Full Comparison View
                </button>
              </div>
              <ProductComparisonPanel
                products={procurement.recentProducts}
                shortlistedIds={shortlistedIds}
                watchedModelNumbers={watchedModels}
                city={project.location}
                onAddToBudget={handleAddProductToBudget}
                onToggleShortlist={handleToggleShortlist}
                onWatchPrice={handleWatchPrice}
                onDraftRfqForProduct={handleDraftRfqForProduct}
                onUpdateProductOffers={(productId, offers) =>
                  onUpdateProcurement((prev) => ({
                    ...prev,
                    recentProducts: prev.recentProducts.map((p) =>
                      p.id === productId ? { ...p, offers } : p
                    ),
                  }))
                }
              />
            </div>
          )}
        </div>
      )}

      {/* TAB 2: COMPARE PRODUCTS & RETAILERS */}
      {activeTab === 'compare' && (
        <ProductComparisonPanel
          products={procurement.recentProducts}
          shortlistedIds={shortlistedIds}
          watchedModelNumbers={watchedModels}
          city={project.location}
          onAddToBudget={handleAddProductToBudget}
          onToggleShortlist={handleToggleShortlist}
          onWatchPrice={handleWatchPrice}
          onDraftRfqForProduct={handleDraftRfqForProduct}
          onUpdateProductOffers={(productId, offers) =>
            onUpdateProcurement((prev) => ({
              ...prev,
              recentProducts: prev.recentProducts.map((p) =>
                p.id === productId ? { ...p, offers } : p
              ),
            }))
          }
        />
      )}

      {/* TAB 3: LOCAL DEALERS (GOOGLE MAPS) & RFQ / QUOTATION INBOX */}
      {activeTab === 'dealers_rfq' && (
        <LocalDealersRfqPanel
          project={project}
          senderName={senderName}
          localDealers={procurement.localDealers}
          quotations={procurement.quotations}
          researchedProducts={procurement.recentProducts}
          onSaveLocalDealers={(dealers) =>
            onUpdateProcurement(
              (prev) => ({ ...prev, localDealers: dealers }),
              `Discovered ${dealers.length} local dealers via Google Maps`
            )
          }
          onUpsertQuotation={(record, msg) =>
            onUpdateProcurement((prev) => {
              const exists = prev.quotations.some((q) => q.id === record.id);
              return {
                ...prev,
                quotations: exists
                  ? prev.quotations.map((q) => (q.id === record.id ? record : q))
                  : [record, ...prev.quotations],
              };
            }, msg)
          }
          onAddQuoteToBudget={(record, amountInr) => {
            onAddBudgetItem(
              {
                category: 'Vendor Quotation',
                title: `${record.productOrScope}${record.modelNumber ? ` (${record.modelNumber})` : ''}`,
                vendorName: record.vendorName,
                allocatedInr: amountInr,
                estimatedInr: amountInr,
                confirmedInr: amountInr,
                status: 'Confirmed',
                notes: 'Accepted formal vendor quotation from Market Intelligence',
              },
              `Accepted quotation from ${record.vendorName} (${formatInr(amountInr)})`
            );
            onUpdateProcurement((prev) => ({
              ...prev,
              quotations: prev.quotations.map((q) =>
                q.id === record.id
                  ? { ...q, status: 'Accepted', updatedAt: new Date().toISOString() }
                  : q
              ),
            }));
            showBanner(`Accepted ${record.vendorName} quote and added to project budget.`);
          }}
        />
      )}

      {/* TAB 4: MULTI-BUDGET SCENARIOS & CONSTRAINT OPTIMIZER */}
      {activeTab === 'scenarios' && (
        <BudgetScenariosWatchPanel
          mode="scenarios"
          project={project}
          scenarios={procurement.budgetScenarios}
          watchlist={procurement.priceWatchlist}
          shortlistedProducts={procurement.shortlistedProducts}
          onSaveScenarios={(scenarios, msg) =>
            onUpdateProcurement((prev) => ({ ...prev, budgetScenarios: scenarios }), msg)
          }
          onApplyScenarioToBudget={(scenario) => {
            onApplyScenarioToBudget(scenario);
            showBanner(`Applied "${scenario.name}" to ${project.name} budget tracker.`);
          }}
          onUpdateWatchlist={(items, msg) =>
            onUpdateProcurement((prev) => ({ ...prev, priceWatchlist: items }), msg)
          }
          onRemoveFromShortlist={(productId) =>
            onUpdateProcurement((prev) => ({
              ...prev,
              shortlistedProducts: prev.shortlistedProducts.filter((p) => p.id !== productId),
            }))
          }
          onAddShortlistToBudget={(product) => handleAddProductToBudget(product)}
        />
      )}

      {/* TAB 5: PRICE WATCHLIST & SHORTLIST */}
      {activeTab === 'watchlist' && (
        <BudgetScenariosWatchPanel
          mode="watchlist"
          project={project}
          scenarios={procurement.budgetScenarios}
          watchlist={procurement.priceWatchlist}
          shortlistedProducts={procurement.shortlistedProducts}
          onSaveScenarios={(scenarios, msg) =>
            onUpdateProcurement((prev) => ({ ...prev, budgetScenarios: scenarios }), msg)
          }
          onApplyScenarioToBudget={(scenario) => {
            onApplyScenarioToBudget(scenario);
            showBanner(`Applied "${scenario.name}" to ${project.name} budget tracker.`);
          }}
          onUpdateWatchlist={(items, msg) =>
            onUpdateProcurement((prev) => ({ ...prev, priceWatchlist: items }), msg)
          }
          onRemoveFromShortlist={(productId) =>
            onUpdateProcurement((prev) => ({
              ...prev,
              shortlistedProducts: prev.shortlistedProducts.filter((p) => p.id !== productId),
            }))
          }
          onAddShortlistToBudget={(product) => handleAddProductToBudget(product)}
        />
      )}
    </div>
  );
}
