import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Bookmark,
  CheckCircle2,
  Clock,
  ExternalLink,
  IndianRupee,
  Loader2,
  Lock,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  BudgetConstraintConfig,
  BudgetScenario,
  BudgetScenarioLine,
  PriceWatchItem,
  Project,
  ResearchedProduct,
} from '../../types';
import { formatInr } from '../../utils/calculations';
import {
  compareRetailerOffers,
  computeScenarioMetrics,
  optimizeBudgetLinesWithConstraints,
  updatePriceWatchItem,
} from '../../utils/procurement';

interface BudgetScenariosWatchPanelProps {
  mode: 'scenarios' | 'watchlist';
  project: Project;
  scenarios: BudgetScenario[];
  watchlist: PriceWatchItem[];
  shortlistedProducts: ResearchedProduct[];
  onSaveScenarios: (scenarios: BudgetScenario[], msg?: string) => void;
  onApplyScenarioToBudget: (scenario: BudgetScenario) => void;
  onUpdateWatchlist: (items: PriceWatchItem[], msg?: string) => void;
  onRemoveFromShortlist: (productId: string) => void;
  onAddShortlistToBudget: (product: ResearchedProduct) => void;
}

function PriceHistoryChart({ points, targetPriceInr }: { points: PriceWatchItem['history']; targetPriceInr: number }) {
  if (points.length === 0) return null;
  const values = [...points.map((p) => p.priceInr), targetPriceInr].filter((v) => v > 0);
  const minVal = Math.min(...values) * 0.96;
  const maxVal = Math.max(...values) * 1.04;
  const range = Math.max(1, maxVal - minVal);

  const w = 260;
  const h = 76;
  const pad = 10;

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? w / 2
        : pad + (idx / (points.length - 1)) * (w - pad * 2);
    const y = h - pad - ((p.priceInr - minVal) / range) * (h - pad * 2);
    return { x, y, price: p.priceInr };
  });

  const targetY = h - pad - ((targetPriceInr - minVal) / range) * (h - pad * 2);
  const pathD = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label="Observed price history chart"
      className="h-20 w-full rounded border border-[#EFECE6] bg-[#FAF9F6]"
    >
      <line
        x1={pad}
        x2={w - pad}
        y1={targetY}
        y2={targetY}
        stroke="#047857"
        strokeWidth="1"
        strokeDasharray="3 3"
      />
      {coords.length > 1 && (
        <path d={pathD} fill="none" stroke="#1E3A5F" strokeWidth="2" />
      )}
      {coords.map((c, i) => (
        <circle key={i} cx={c.x} cy={c.y} r="3" fill="#1E3A5F" />
      ))}
    </svg>
  );
}

export function BudgetScenariosWatchPanel({
  mode,
  project,
  scenarios,
  watchlist,
  shortlistedProducts,
  onSaveScenarios,
  onApplyScenarioToBudget,
  onUpdateWatchlist,
  onRemoveFromShortlist,
  onAddShortlistToBudget,
}: BudgetScenariosWatchPanelProps) {
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(
    scenarios[1]?.id ?? scenarios[0]?.id ?? ''
  );
  const [focusPrompt, setFocusPrompt] = useState(
    `Create complete home interior & appliance procurement scenarios for ${project.name} covering TV, appliances, living furniture, modular kitchen, lighting, and decor`
  );
  const [preferredBrandsInput, setPreferredBrandsInput] = useState('LG, Bosch, Häfele');
  const [generatingScenarios, setGeneratingScenarios] = useState(false);

  // Constraint optimizer controls
  const [targetBudgetInr, setTargetBudgetInr] = useState<number>(project.totalBudgetInr);
  const [contingencyPercent, setContingencyPercent] = useState<number>(5);
  const [preserveConfirmed, setPreserveConfirmed] = useState<boolean>(true);
  const [priorityCategories, setPriorityCategories] = useState<string[]>([
    'Modular Kitchen & Wardrobes',
  ]);
  const [categoryCapName, setCategoryCapName] = useState<string>('Television');
  const [categoryCapAmount, setCategoryCapAmount] = useState<string>('120000');
  const [optimizerNotes, setOptimizerNotes] = useState<string[]>([]);

  // Watchlist refresh state
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const activeScenario = useMemo(
    () => scenarios.find((s) => s.id === selectedScenarioId) ?? scenarios[0] ?? null,
    [scenarios, selectedScenarioId]
  );

  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    for (const s of scenarios) {
      for (const l of s.lines) set.add(l.category);
    }
    return Array.from(set);
  }, [scenarios]);

  async function handleGenerateScenarios(e: React.FormEvent) {
    e.preventDefault();
    setGeneratingScenarios(true);
    setError(null);
    setNotice(null);
    try {
      const resp = await fetch('/api/procurement/budget-scenarios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: {
            name: project.name,
            type: project.type,
            location: project.location,
            budgetItems: project.budgetItems,
          },
          totalBudgetInr: targetBudgetInr,
          preferredBrands: preferredBrandsInput
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          focusNote: focusPrompt,
          preserveConfirmed,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not generate budget scenarios.');
      const next = (data.scenarios || []) as BudgetScenario[];
      onSaveScenarios(next, `Generated ${next.length} INR procurement budget scenarios`);
      if (next[0]) setSelectedScenarioId(next[0].id);
      setNotice(`Generated ${next.length} multi-tier budget scenarios preserving confirmed items.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Budget scenario generation failed.');
    } finally {
      setGeneratingScenarios(false);
    }
  }

  function handleRunConstraintOptimizer() {
    if (!activeScenario) return;
    const caps: Record<string, number> = {};
    if (categoryCapName.trim() && Number(categoryCapAmount) > 0) {
      caps[categoryCapName.trim()] = Math.round(Number(categoryCapAmount));
    }
    const config: BudgetConstraintConfig = {
      totalBudgetInr: targetBudgetInr,
      contingencyPercent,
      preferredBrands: preferredBrandsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      priorityCategories,
      categoryCaps: caps,
      preserveConfirmed,
    };

    const result = optimizeBudgetLinesWithConstraints(activeScenario.lines, config);
    const customScenario: BudgetScenario = {
      id: 'sc-custom-optimized',
      type: 'Custom',
      name: `Custom Optimized (${formatInr(targetBudgetInr)})`,
      summary: `Constraint-optimized plan with ${contingencyPercent}% contingency and confirmed purchases ${
        preserveConfirmed ? 'locked' : 'unlocked'
      }.`,
      lines: result.optimizedLines,
      contingencyInr: result.contingencyInr,
      generatedAt: new Date().toISOString(),
    };

    const next = [
      ...scenarios.filter((s) => s.id !== 'sc-custom-optimized'),
      customScenario,
    ];
    onSaveScenarios(next, `Created constraint-optimized custom budget (${formatInr(targetBudgetInr)})`);
    setSelectedScenarioId(customScenario.id);
    setOptimizerNotes(result.notes);
    setNotice('Recalculated custom budget scenario deterministically under your constraints.');
  }

  function handleEditScenarioLine(
    scenario: BudgetScenario,
    lineIdx: number,
    patch: Partial<BudgetScenarioLine>
  ) {
    const updatedLines = scenario.lines.map((line, i) =>
      i === lineIdx ? { ...line, ...patch } : line
    );
    const updated: BudgetScenario = {
      ...scenario,
      lines: updatedLines,
    };
    onSaveScenarios(scenarios.map((s) => (s.id === scenario.id ? updated : s)));
  }

  async function handleRefreshWatchItem(item: PriceWatchItem) {
    setRefreshingId(item.id);
    setError(null);
    setNotice(null);
    try {
      const resp = await fetch('/api/procurement/refresh-watch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productName: item.productName,
          brand: item.brand,
          modelNumber: item.modelNumber,
          city: project.location,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Live price refresh failed.');

      const updated = updatePriceWatchItem(
        item,
        Number(data.lowestPriceInr) || 0,
        String(data.bestRetailer || item.currentBestRetailer),
        data.provenance || item.provenance,
        data.sourceUrl
      );
      onUpdateWatchlist(
        watchlist.map((w) => (w.id === item.id ? updated : w)),
        `Refreshed live price for ${item.brand} ${item.modelNumber}`
      );
      setNotice(
        data.lowestPriceInr > 0
          ? `Live price for ${item.modelNumber}: ${formatInr(data.lowestPriceInr)} at ${data.bestRetailer}.`
          : `No verified live price returned for ${item.modelNumber}; existing history preserved.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to refresh live price.');
    } finally {
      setRefreshingId(null);
    }
  }

  if (mode === 'watchlist') {
    return (
      <div className="space-y-6">
        {/* Honest Cloud Scheduler Disclosure */}
        <div className="flex items-start gap-2.5 rounded-lg border border-[#E5E3DD] bg-[#FAF9F6] px-4 py-3 text-xs text-[#374151]">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#1E3A5F]" />
          <div>
            <span className="font-semibold text-[#141518]">
              On-Demand Live Price Monitoring:
            </span>{' '}
            Automated scheduled background alerts require deploying Cloud Scheduler with persistent
            cloud storage. In this workspace, click{' '}
            <strong className="text-[#141518]">Refresh Live Price</strong> on any watched product to
            run a real Google Search price check and update its price history immediately.
          </div>
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#B91C1C]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="flex items-center gap-2 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-3.5 py-2.5 text-xs text-[#047857]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* Watched Products */}
        <section className="rounded-lg border border-[#E5E3DD] bg-white p-5">
          <div className="flex items-center justify-between border-b border-[#E5E3DD] pb-3">
            <div>
              <h3 className="font-display text-base font-bold text-[#141518]">
                Price Watchlist & Target Alerts ({watchlist.length})
              </h3>
              <p className="text-xs text-[#5F6168]">
                Track exact models across Indian retailers and alert when observed prices hit your
                target threshold.
              </p>
            </div>
          </div>

          {watchlist.length === 0 ? (
            <div className="py-8 text-center">
              <Bell className="mx-auto h-7 w-7 text-[#8C887E]" />
              <p className="mt-2 text-xs text-[#5F6168]">
                No products on your price watchlist yet. Click “Watch Price” on any researched
                product to monitor its lowest observed price.
              </p>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
              {watchlist.map((item) => {
                const prices = item.history.map((h) => h.priceInr).filter((p) => p > 0);
                const lowestSeen = prices.length > 0 ? Math.min(...prices) : item.currentLowestInr;
                const highestSeen = prices.length > 0 ? Math.max(...prices) : item.currentLowestInr;

                return (
                  <div
                    key={item.id}
                    className={`rounded-md border p-4 ${
                      item.alertTriggered
                        ? 'border-[#047857] bg-[#ECFDF5]/40'
                        : 'border-[#E5E3DD] bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded border border-[#E5E3DD] bg-[#F7F6F3] px-1.5 py-0.5 font-mono text-[11px] text-[#5F6168]">
                            {item.modelNumber}
                          </span>
                          {item.alertTriggered ? (
                            <span className="inline-flex items-center gap-1 rounded bg-[#047857] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                              <BellRing className="h-3 w-3" />
                              Target Hit
                            </span>
                          ) : (
                            <span className="rounded border border-[#E5E3DD] bg-[#F7F6F3] px-1.5 py-0.5 text-[10px] font-medium text-[#5F6168]">
                              Monitoring
                            </span>
                          )}
                        </div>
                        <h4 className="mt-1 text-sm font-bold text-[#141518]">{item.productName}</h4>
                        <div className="text-[11px] text-[#5F6168]">
                          Best observed: <strong className="text-[#141518]">{item.currentBestRetailer}</strong> ·{' '}
                          {item.provenance}
                        </div>
                      </div>

                      <div className="text-right">
                        <div className="font-mono text-base font-bold text-[#141518] tabular-nums">
                          {item.currentLowestInr > 0
                            ? formatInr(item.currentLowestInr)
                            : 'Unavailable'}
                        </div>
                        <label className="mt-1 flex items-center justify-end gap-1 text-[11px] text-[#5F6168]">
                          Target ₹
                          <input
                            type="number"
                            min={1000}
                            step={1000}
                            value={item.targetPriceInr}
                            onChange={(e) => {
                              const nextTarget = Math.max(0, Number(e.target.value) || 0);
                              onUpdateWatchlist(
                                watchlist.map((w) =>
                                  w.id === item.id
                                    ? {
                                        ...w,
                                        targetPriceInr: nextTarget,
                                        alertTriggered:
                                          w.currentLowestInr > 0 && w.currentLowestInr <= nextTarget,
                                      }
                                    : w
                                )
                              );
                            }}
                            className="w-24 rounded border border-[#E5E3DD] bg-white px-1.5 py-0.5 text-right font-mono text-[11px] text-[#141518]"
                          />
                        </label>
                      </div>
                    </div>

                    <div className="mt-3">
                      <PriceHistoryChart
                        points={item.history}
                        targetPriceInr={item.targetPriceInr}
                      />
                      <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-[#5F6168] tabular-nums">
                        <span>Low: {lowestSeen > 0 ? formatInr(lowestSeen) : '—'}</span>
                        <span>High: {highestSeen > 0 ? formatInr(highestSeen) : '—'}</span>
                        <span>Checked {new Date(item.lastCheckedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-[#EFECE6] pt-2.5">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={refreshingId === item.id}
                          onClick={() => handleRefreshWatchItem(item)}
                          className="inline-flex items-center gap-1 rounded bg-[#1E3A5F] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#162C49] disabled:opacity-60"
                        >
                          {refreshingId === item.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3 w-3" />
                          )}
                          Refresh Live Price
                        </button>
                        {item.sourceUrl && (
                          <a
                            href={item.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1E3A5F] hover:underline"
                          >
                            Source <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${item.productName} from watchlist`}
                        onClick={() =>
                          onUpdateWatchlist(watchlist.filter((w) => w.id !== item.id))
                        }
                        className="rounded p-1 text-[#DC2626] hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Saved Shortlist */}
        <section className="rounded-lg border border-[#E5E3DD] bg-white p-5">
          <h3 className="font-display text-base font-bold text-[#141518]">
            Saved Product Shortlist ({shortlistedProducts.length})
          </h3>
          {shortlistedProducts.length === 0 ? (
            <div className="py-6 text-center">
              <Bookmark className="mx-auto h-6 w-6 text-[#8C887E]" />
              <p className="mt-2 text-xs text-[#5F6168]">
                Shortlisted products persist locally for {project.name} across reloads.
              </p>
            </div>
          ) : (
            <div className="mt-3 divide-y divide-[#EFECE6]">
              {shortlistedProducts.map((p) => {
                const cmp = compareRetailerOffers(p.offers, false);
                return (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <div className="text-sm font-semibold text-[#141518]">{p.name}</div>
                      <div className="font-mono text-[11px] text-[#5F6168]">
                        {p.brand} · {p.modelNumber} · Lowest observed:{' '}
                        {cmp.lowestPriceInr > 0 ? formatInr(cmp.lowestPriceInr) : 'Quote needed'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onAddShortlistToBudget(p)}
                        className="inline-flex items-center gap-1 rounded bg-[#141518] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#2A2C32]"
                      >
                        <IndianRupee className="h-3 w-3" />
                        Add to Budget
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveFromShortlist(p.id)}
                        className="rounded border border-[#E5E3DD] px-2 py-1 text-xs text-[#5F6168] hover:text-[#DC2626]"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  }

  // BUDGET SCENARIOS & CONSTRAINT OPTIMIZER VIEW
  return (
    <div className="space-y-6">
      {error && (
        <div className="flex items-center gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#B91C1C]">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-3.5 py-2.5 text-xs text-[#047857]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* AI Scenario Generator + Constraint Controls */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <form
          onSubmit={handleGenerateScenarios}
          className="rounded-lg border border-[#E5E3DD] bg-white p-4 lg:col-span-6 space-y-3"
        >
          <h3 className="font-display text-sm font-bold text-[#141518]">
            Generate Multi-Budget Procurement Scenarios
          </h3>
          <label className="block text-[11px] font-medium text-[#5F6168]">
            Scenario Scope & Categories
            <textarea
              rows={2}
              value={focusPrompt}
              onChange={(e) => setFocusPrompt(e.target.value)}
              className="mt-1 w-full rounded border border-[#E5E3DD] bg-[#F7F6F3] p-2 text-xs text-[#141518]"
            />
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block text-[11px] font-medium text-[#5F6168]">
              Target Total Budget (₹)
              <input
                type="number"
                min={100000}
                step={50000}
                value={targetBudgetInr}
                onChange={(e) => setTargetBudgetInr(Math.max(100000, Number(e.target.value) || 0))}
                className="mt-1 w-full rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2.5 py-1.5 font-mono text-xs text-[#141518]"
              />
            </label>
            <label className="block text-[11px] font-medium text-[#5F6168]">
              Preferred Brands
              <input
                type="text"
                value={preferredBrandsInput}
                onChange={(e) => setPreferredBrandsInput(e.target.value)}
                className="mt-1 w-full rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2.5 py-1.5 text-xs text-[#141518]"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={generatingScenarios}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-60"
          >
            {generatingScenarios ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            Generate Economy / Balanced / Best Value / Premium
          </button>
        </form>

        {/* Constraint Optimizer */}
        <div className="rounded-lg border border-[#E5E3DD] bg-white p-4 lg:col-span-6 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-sm font-bold text-[#141518]">
              <SlidersHorizontal className="h-4 w-4 text-[#1E3A5F]" />
              Deterministic Constraint Optimizer
            </div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-[#141518]">
              <input
                type="checkbox"
                checked={preserveConfirmed}
                onChange={(e) => setPreserveConfirmed(e.target.checked)}
                className="accent-[#1E3A5F]"
              />
              Lock confirmed purchases
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="block text-[11px] font-medium text-[#5F6168]">
              Contingency %
              <input
                type="number"
                min={0}
                max={25}
                value={contingencyPercent}
                onChange={(e) => setContingencyPercent(Number(e.target.value) || 0)}
                className="mt-1 w-full rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2 py-1.5 font-mono text-xs text-[#141518]"
              />
            </label>
            <label className="block text-[11px] font-medium text-[#5F6168]">
              Cap Category
              <select
                value={categoryCapName}
                onChange={(e) => setCategoryCapName(e.target.value)}
                className="mt-1 w-full rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2 py-1.5 text-xs text-[#141518]"
              >
                <option value="Television">Television</option>
                {availableCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[11px] font-medium text-[#5F6168]">
              Cap Limit (₹)
              <input
                type="number"
                min={0}
                step={5000}
                value={categoryCapAmount}
                onChange={(e) => setCategoryCapAmount(e.target.value)}
                className="mt-1 w-full rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2 py-1.5 font-mono text-xs text-[#141518]"
              />
            </label>
          </div>

          {availableCategories.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="font-medium text-[#5F6168]">Preserve Priority:</span>
              {availableCategories.slice(0, 5).map((cat) => {
                const checked = priorityCategories.includes(cat);
                return (
                  <label key={cat} className="inline-flex items-center gap-1 text-[#141518]">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setPriorityCategories((prev) =>
                          checked ? prev.filter((c) => c !== cat) : [...prev, cat]
                        )
                      }
                      className="accent-[#1E3A5F]"
                    />
                    {cat}
                  </label>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={handleRunConstraintOptimizer}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#141518] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2A2C32]"
          >
            Optimize Active Scenario Under Constraints
          </button>

          {optimizerNotes.length > 0 && (
            <ul className="space-y-0.5 rounded bg-[#F7F6F3] p-2.5 text-[11px] text-[#374151]">
              {optimizerNotes.map((n, i) => (
                <li key={i}>• {n}</li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Side-by-Side Scenario Comparison Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {scenarios.map((sc) => {
          const m = computeScenarioMetrics(sc, targetBudgetInr);
          const selected = activeScenario?.id === sc.id;
          return (
            <button
              key={sc.id}
              type="button"
              onClick={() => setSelectedScenarioId(sc.id)}
              className={`rounded-lg border p-4 text-left transition-colors ${
                selected
                  ? 'border-[#1E3A5F] bg-[#1E3A5F]/5 ring-1 ring-[#1E3A5F]/20'
                  : 'border-[#E5E3DD] bg-white hover:border-[#C5C0B4]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="rounded bg-[#1E3A5F] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  {sc.type}
                </span>
                <span
                  className={`font-mono text-[11px] font-semibold tabular-nums ${
                    m.overBudgetInr > 0 ? 'text-[#B91C1C]' : 'text-[#047857]'
                  }`}
                >
                  {m.utilizationPct}% of cap
                </span>
              </div>
              <div className="mt-2 font-display text-sm font-bold text-[#141518]">{sc.name}</div>
              <div className="mt-1 font-mono text-lg font-bold text-[#141518] tabular-nums">
                {formatInr(m.grandTotalInr)}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-[#5F6168] tabular-nums">
                {m.overBudgetInr > 0
                  ? `Over by ${formatInr(m.overBudgetInr)}`
                  : `Remaining ${formatInr(m.remainingBudgetInr)}`}
              </div>
              <p className="mt-2 line-clamp-2 text-[11px] text-[#5F6168]">{sc.summary}</p>
            </button>
          );
        })}
      </div>

      {/* Interactive Mix-and-Match Line-Item Builder */}
      {activeScenario && (
        <section className="rounded-lg border border-[#E5E3DD] bg-white p-5">
          {(() => {
            const metrics = computeScenarioMetrics(activeScenario, targetBudgetInr);
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E3DD] pb-4">
                  <div>
                    <h3 className="font-display text-base font-bold text-[#141518]">
                      Interactive Scenario Builder: {activeScenario.name}
                    </h3>
                    <p className="text-xs text-[#5F6168]">
                      Edit any unlocked line item below for instant deterministic recalculation.
                      Confirmed commitments stay protected.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right font-mono text-xs tabular-nums">
                      <div className="font-bold text-[#141518]">
                        Total: {formatInr(metrics.grandTotalInr)}
                      </div>
                      <div className="text-[11px] text-[#5F6168]">
                        Includes {formatInr(metrics.contingencyInr)} contingency
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onApplyScenarioToBudget(activeScenario)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3 py-2 text-xs font-semibold text-white hover:bg-[#162C49]"
                    >
                      <IndianRupee className="h-3.5 w-3.5" />
                      Apply to Project Budget
                    </button>
                  </div>
                </div>

                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E5E3DD] bg-[#F7F6F3] text-[11px] font-semibold text-[#5F6168]">
                        <th className="px-3 py-2">Category</th>
                        <th className="px-3 py-2">Item & Brand / Vendor</th>
                        <th className="px-3 py-2">Provenance</th>
                        <th className="px-3 py-2">Allocated / Estimated (₹)</th>
                        <th className="px-3 py-2">Rationale</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE6]">
                      {activeScenario.lines.map((line, idx) => (
                        <tr key={`${line.category}-${idx}`}>
                          <td className="px-3 py-2.5 font-semibold text-[#141518]">
                            {line.category}
                            {line.isConfirmedLocked && (
                              <span className="ml-1.5 inline-flex items-center gap-0.5 rounded bg-[#F3F4F6] px-1.5 py-0.5 text-[10px] font-medium text-[#374151]">
                                <Lock className="h-2.5 w-2.5" />
                                Locked
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-medium text-[#141518]">{line.itemName}</div>
                            {line.brandOrVendor && (
                              <div className="text-[11px] text-[#5F6168]">{line.brandOrVendor}</div>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="rounded border border-[#E5E3DD] bg-[#F7F6F3] px-1.5 py-0.5 text-[10px] text-[#5F6168]">
                              {line.provenance}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min={0}
                              step={5000}
                              disabled={Boolean(line.isConfirmedLocked && preserveConfirmed)}
                              aria-label={`Amount for ${line.itemName}`}
                              value={line.estimatedInr}
                              onChange={(e) =>
                                handleEditScenarioLine(activeScenario, idx, {
                                  estimatedInr: Math.max(0, Number(e.target.value) || 0),
                                  provenance: 'User-entered price',
                                })
                              }
                              className="w-28 rounded border border-[#E5E3DD] bg-white px-2 py-1 font-mono text-xs text-[#141518] tabular-nums disabled:bg-[#F3F4F6] disabled:text-[#6B7280]"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-[11px] text-[#5F6168]">
                            {line.rationale}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            );
          })()}
        </section>
      )}
    </div>
  );
}
