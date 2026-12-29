import { useState, type FormEvent } from 'react';
import { Loader2, Plus, Sparkles, Trash2 } from 'lucide-react';
import type { BudgetItem, BudgetOptimizationTier, Project } from '../types';
import { computeBudgetSummary, formatInr, formatInrCompact } from '../utils/calculations';

interface BudgetViewProps {
  project: Project;
  onUpdateBudget: (totalBudgetInr: number, items: BudgetItem[], activityMsg?: string) => void;
}

const CHART_PALETTE = ['#1E3A5F', '#B47B38', '#3F6A58', '#6B5A4C', '#476A8F', '#8F6A47', '#6B7280'];

export function BudgetView({ project, onUpdateBudget }: BudgetViewProps) {
  const [newCategory, setNewCategory] = useState('Interior Carpentry & Millwork');
  const [newTitle, setNewTitle] = useState('');
  const [newVendor, setNewVendor] = useState('');
  const [newEstimated, setNewEstimated] = useState('');
  const [newConfirmed, setNewConfirmed] = useState('0');
  const [formError, setFormError] = useState<string | null>(null);

  const [optimizing, setOptimizing] = useState(false);
  const [optError, setOptError] = useState<string | null>(null);
  const [tiers, setTiers] = useState<BudgetOptimizationTier[] | null>(null);

  const summary = computeBudgetSummary(project.totalBudgetInr, project.budgetItems);

  function handleAddExpense(e: FormEvent) {
    e.preventDefault();
    const est = Number(newEstimated);
    const conf = Number(newConfirmed) || 0;
    if (!newTitle.trim()) {
      setFormError('Please enter an expense description.');
      return;
    }
    if (!Number.isFinite(est) || est <= 0) {
      setFormError('Enter a valid estimated INR amount greater than zero.');
      return;
    }
    setFormError(null);
    const item: BudgetItem = {
      id: `b-${Date.now()}`,
      category: newCategory.trim() || 'General',
      title: newTitle.trim(),
      vendorName: newVendor.trim() || undefined,
      allocatedInr: est,
      estimatedInr: est,
      confirmedInr: Math.max(0, conf),
      status: conf > 0 ? 'Confirmed' : 'Planned',
    };
    onUpdateBudget(
      project.totalBudgetInr,
      [...project.budgetItems, item],
      `Added budget item "${item.title}" (${formatInr(item.estimatedInr)})`
    );
    setNewTitle('');
    setNewVendor('');
    setNewEstimated('');
    setNewConfirmed('0');
  }

  function handleUpdateItem(id: string, patch: Partial<BudgetItem>) {
    const updated = project.budgetItems.map((i) => (i.id === id ? { ...i, ...patch } : i));
    onUpdateBudget(project.totalBudgetInr, updated);
  }

  function handleDeleteItem(id: string) {
    const updated = project.budgetItems.filter((i) => i.id !== id);
    onUpdateBudget(project.totalBudgetInr, updated, 'Removed a budget line item');
  }

  async function handleRunOptimizer() {
    setOptimizing(true);
    setOptError(null);
    try {
      const res = await fetch('/api/gemini/optimize-budget', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName: project.name,
          projectType: project.type,
          location: project.location,
          totalBudgetInr: project.totalBudgetInr,
          guestCount: project.guestCount,
          budgetItems: project.budgetItems.map((b) => ({
            category: b.category,
            title: b.title,
            estimatedInr: b.estimatedInr,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Budget optimization failed');
      setTiers(Array.isArray(data.tiers) ? data.tiers : []);
    } catch (err) {
      setOptError(err instanceof Error ? err.message : 'Unable to optimize budget');
    } finally {
      setOptimizing(false);
    }
  }

  // Compute SVG Donut segments
  let cumulativePct = 0;
  const donutSegments = summary.byCategory.map((cat, idx) => {
    const start = cumulativePct;
    const pct = Math.max(1, cat.sharePercent);
    cumulativePct += pct;
    return {
      ...cat,
      start,
      pct,
      color: CHART_PALETTE[idx % CHART_PALETTE.length],
    };
  });

  return (
    <div className="mx-auto max-w-[1360px] space-y-6 p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E3DD] pb-5">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#141518]">
            Budget Tracker & AI Optimizer
          </h1>
          <p className="mt-1 text-sm text-[#5F6168]">
            Dynamic INR allocations, confirmed spend tracking, and Gemini Economy / Balanced /
            Premium substitution plans.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-medium text-[#5F6168]">
            Target Budget (₹)
            <input
              type="number"
              step={25000}
              value={project.totalBudgetInr}
              onChange={(e) =>
                onUpdateBudget(Math.max(0, Number(e.target.value) || 0), project.budgetItems)
              }
              className="w-36 rounded-md border border-[#E5E3DD] bg-white px-2.5 py-1.5 font-mono text-xs font-semibold text-[#141518] tabular-nums"
            />
          </label>
          <button
            type="button"
            onClick={handleRunOptimizer}
            disabled={optimizing}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-60 whitespace-nowrap"
          >
            {optimizing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Optimizing...
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                Generate AI Budget Tiers
              </>
            )}
          </button>
        </div>
      </div>

      {/* 4-Column Financial Strip */}
      <section className="grid grid-cols-1 divide-y divide-[#E5E3DD] rounded-lg border border-[#E5E3DD] bg-white sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        <div className="p-5">
          <div className="text-xs text-[#5F6168]">Target Budget</div>
          <div className="mt-1.5 font-mono text-xl font-semibold text-[#141518] tabular-nums">
            {formatInr(summary.totalBudgetInr)}
          </div>
          <div className="mt-0.5 text-xs text-[#5F6168]">{formatInrCompact(summary.totalBudgetInr)}</div>
        </div>
        <div className="p-5">
          <div className="text-xs text-[#5F6168]">Estimated Total</div>
          <div className="mt-1.5 font-mono text-xl font-semibold text-[#141518] tabular-nums">
            {formatInr(summary.totalEstimatedInr)}
          </div>
          <div className="mt-0.5 text-xs text-[#5F6168] tabular-nums">
            {summary.utilizationPercent}% of target budget
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-[#5F6168]">Confirmed / Booked</div>
          <div className="mt-1.5 font-mono text-xl font-semibold text-[#1E3A5F] tabular-nums">
            {formatInr(summary.totalConfirmedInr)}
          </div>
          <div className="mt-0.5 text-xs text-[#5F6168]">Locked vendor commitments</div>
        </div>
        <div className="p-5">
          <div className="text-xs text-[#5F6168]">Remaining Cushion</div>
          <div
            className={`mt-1.5 font-mono text-xl font-semibold tabular-nums ${
              summary.overBudget ? 'text-[#DC2626]' : 'text-[#16A34A]'
            }`}
          >
            {formatInr(summary.remainingBudgetInr)}
          </div>
          <div className="mt-0.5 text-xs text-[#5F6168]">
            {summary.overBudget ? 'Over target budget' : 'Within target budget'}
          </div>
        </div>
      </section>

      {/* AI Optimization Tiers (NF-09) */}
      {optError && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-[#DC2626]">
          {optError}
        </div>
      )}

      {tiers && tiers.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-base font-semibold text-[#141518]">
            Gemini Economy · Balanced · Premium Alternatives
          </h2>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {tiers.map((tier) => (
              <div
                key={tier.tier}
                className="flex flex-col justify-between rounded-lg border border-[#E5E3DD] bg-white p-5"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-display text-base font-semibold text-[#141518]">
                      {tier.tier} Plan
                    </span>
                    <span className="font-mono text-sm font-semibold text-[#1E3A5F] tabular-nums">
                      {formatInr(tier.totalEstimatedInr)}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-xs text-[#5F6168] tabular-nums">
                    {tier.savingsVsCurrentInr >= 0
                      ? `Est. Savings: ${formatInr(tier.savingsVsCurrentInr)}`
                      : `Upgrade Delta: +${formatInr(Math.abs(tier.savingsVsCurrentInr))}`}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#5F6168]">{tier.summary}</p>
                  <div className="mt-3">
                    <div className="text-xs font-semibold text-[#141518]">
                      Practical Substitutions
                    </div>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-[#5F6168]">
                      {tier.substitutions.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateBudget(
                      tier.totalEstimatedInr,
                      project.budgetItems,
                      `Adopted ${tier.tier} target budget (${formatInr(tier.totalEstimatedInr)})`
                    )
                  }
                  className="mt-4 w-full rounded-md border border-[#E5E3DD] bg-[#F7F6F3] py-2 text-xs font-semibold text-[#141518] hover:bg-[#ECEAE3]"
                >
                  Apply Target Budget ({formatInrCompact(tier.totalEstimatedInr)})
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Visual Breakdown Chart + Add Item Form */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-[#E5E3DD] bg-white p-6 lg:col-span-7">
          <h2 className="font-display text-base font-semibold text-[#141518]">
            Category Share Visualization
          </h2>
          <div className="mt-5 flex flex-col items-center gap-6 sm:flex-row">
            <svg viewBox="0 0 36 36" className="h-44 w-44 shrink-0 -rotate-90">
              <circle
                cx="18"
                cy="18"
                r="14"
                fill="transparent"
                stroke="#EFECE6"
                strokeWidth="4.5"
              />
              {donutSegments.map((seg) => (
                <circle
                  key={seg.category}
                  cx="18"
                  cy="18"
                  r="14"
                  fill="transparent"
                  stroke={seg.color}
                  strokeWidth="4.5"
                  strokeDasharray={`${(seg.pct / 100) * 87.96} 87.96`}
                  strokeDashoffset={-((seg.start / 100) * 87.96)}
                />
              ))}
            </svg>

            <div className="w-full space-y-2.5">
              {donutSegments.map((seg) => (
                <div key={seg.category} className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-xs"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span className="truncate text-[#141518]">{seg.category}</span>
                  </div>
                  <span className="font-mono text-[#5F6168] tabular-nums shrink-0">
                    {formatInr(seg.estimatedInr)} ({seg.sharePercent}%)
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <form
          onSubmit={handleAddExpense}
          className="space-y-3 rounded-lg border border-[#E5E3DD] bg-white p-6 lg:col-span-5"
        >
          <h2 className="font-display text-base font-semibold text-[#141518]">
            Add Budget Line Item
          </h2>

          <label className="block text-xs font-medium text-[#141518]">
            Category
            <input
              type="text"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#E5E3DD] px-2.5 py-2 text-xs font-normal"
            />
          </label>

          <label className="block text-xs font-medium text-[#141518]">
            Description
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Custom sheer linen drapery for balcony"
              className="mt-1 w-full rounded-md border border-[#E5E3DD] px-2.5 py-2 text-xs font-normal"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-[#141518]">
              Estimated (₹)
              <input
                type="number"
                value={newEstimated}
                onChange={(e) => setNewEstimated(e.target.value)}
                placeholder="85000"
                className="mt-1 w-full rounded-md border border-[#E5E3DD] px-2.5 py-2 font-mono text-xs font-normal tabular-nums"
              />
            </label>
            <label className="block text-xs font-medium text-[#141518]">
              Confirmed (₹)
              <input
                type="number"
                value={newConfirmed}
                onChange={(e) => setNewConfirmed(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#E5E3DD] px-2.5 py-2 font-mono text-xs font-normal tabular-nums"
              />
            </label>
          </div>

          <label className="block text-xs font-medium text-[#141518]">
            Vendor (Optional)
            <input
              type="text"
              value={newVendor}
              onChange={(e) => setNewVendor(e.target.value)}
              placeholder="Vendor name"
              className="mt-1 w-full rounded-md border border-[#E5E3DD] px-2.5 py-2 text-xs font-normal"
            />
          </label>

          {formError && <p className="text-xs text-[#DC2626]">{formError}</p>}

          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[#1E3A5F] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#162C49]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Expense Item
          </button>
        </form>
      </section>

      {/* Budget Ledger Table */}
      <section className="overflow-hidden rounded-lg border border-[#E5E3DD] bg-white">
        <div className="border-b border-[#E5E3DD] px-5 py-3.5">
          <h2 className="font-display text-base font-semibold text-[#141518]">
            Expense Ledger ({project.budgetItems.length} Items)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-[#E5E3DD] bg-[#F7F6F3] text-[#5F6168]">
              <tr>
                <th className="px-4 py-3 font-medium">Item & Category</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Estimated (₹)</th>
                <th className="px-4 py-3 text-right font-medium">Confirmed (₹)</th>
                <th className="px-4 py-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E3DD]">
              {project.budgetItems.map((item) => (
                <tr key={item.id} className="hover:bg-[#FAF9F6]">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-[#141518]">{item.title}</div>
                    <div className="text-[11px] text-[#5F6168]">
                      {item.category}
                      {item.vendorName ? ` · ${item.vendorName}` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      aria-label={`Status for ${item.title}`}
                      value={item.status}
                      onChange={(e) =>
                        handleUpdateItem(item.id, {
                          status: e.target.value as BudgetItem['status'],
                        })
                      }
                      className="rounded border border-[#E5E3DD] bg-white px-2 py-1 text-xs text-[#141518]"
                    >
                      <option value="Planned">Planned</option>
                      <option value="Quoted">Quoted</option>
                      <option value="Confirmed">Confirmed</option>
                      <option value="Paid">Paid</option>
                    </select>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <input
                      type="number"
                      aria-label={`Estimated INR for ${item.title}`}
                      value={item.estimatedInr}
                      onChange={(e) =>
                        handleUpdateItem(item.id, { estimatedInr: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="w-28 rounded border border-[#E5E3DD] px-2 py-1 text-right font-mono text-xs tabular-nums"
                    />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <input
                      type="number"
                      aria-label={`Confirmed INR for ${item.title}`}
                      value={item.confirmedInr}
                      onChange={(e) =>
                        handleUpdateItem(item.id, { confirmedInr: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="w-28 rounded border border-[#E5E3DD] px-2 py-1 text-right font-mono text-xs tabular-nums"
                    />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleDeleteItem(item.id)}
                      aria-label={`Delete ${item.title}`}
                      className="rounded p-1.5 text-[#8C887E] hover:bg-red-50 hover:text-[#DC2626]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
