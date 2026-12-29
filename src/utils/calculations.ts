import type { BudgetItem, Guest, Project, SeatingTable, TaskItem, Vendor } from '../types';

/**
 * Formats numbers using the Indian numbering system (Lakhs / Crores) with ₹ symbol.
 */
export function formatInr(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  return `${sign}₹${abs.toLocaleString('en-IN')}`;
}

export function formatInrCompact(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  if (abs >= 10000000) {
    return `${sign}₹${(abs / 10000000).toFixed(2)} Cr`;
  }
  if (abs >= 100000) {
    return `${sign}₹${(abs / 100000).toFixed(2)} L`;
  }
  if (abs >= 1000) {
    return `${sign}₹${(abs / 1000).toFixed(1)}K`;
  }
  return `${sign}₹${Math.round(abs)}`;
}

export interface BudgetSummary {
  totalBudgetInr: number;
  totalAllocatedInr: number;
  totalEstimatedInr: number;
  totalConfirmedInr: number;
  remainingBudgetInr: number;
  utilizationPercent: number;
  overBudget: boolean;
  byCategory: Array<{
    category: string;
    allocatedInr: number;
    estimatedInr: number;
    confirmedInr: number;
    sharePercent: number;
  }>;
}

export function computeBudgetSummary(totalBudgetInr: number, items: BudgetItem[]): BudgetSummary {
  const safeTotal = Math.max(0, Number.isFinite(totalBudgetInr) ? totalBudgetInr : 0);
  let totalAllocatedInr = 0;
  let totalEstimatedInr = 0;
  let totalConfirmedInr = 0;

  const catMap = new Map<string, { allocatedInr: number; estimatedInr: number; confirmedInr: number }>();

  for (const item of items) {
    const alloc = Math.max(0, item.allocatedInr || 0);
    const est = Math.max(0, item.estimatedInr || 0);
    const conf = Math.max(0, item.confirmedInr || 0);
    totalAllocatedInr += alloc;
    totalEstimatedInr += est;
    totalConfirmedInr += conf;

    const existing = catMap.get(item.category) ?? { allocatedInr: 0, estimatedInr: 0, confirmedInr: 0 };
    existing.allocatedInr += alloc;
    existing.estimatedInr += est;
    existing.confirmedInr += conf;
    catMap.set(item.category, existing);
  }

  const effectiveSpend = totalConfirmedInr > 0 ? totalConfirmedInr : totalEstimatedInr;
  const remainingBudgetInr = safeTotal - totalEstimatedInr;
  const utilizationPercent =
    safeTotal > 0 ? Math.min(999, Math.round((totalEstimatedInr / safeTotal) * 100)) : 0;

  const denom = Math.max(1, totalEstimatedInr || totalAllocatedInr || effectiveSpend);
  const byCategory = Array.from(catMap.entries())
    .map(([category, vals]) => ({
      category,
      ...vals,
      sharePercent: Math.round(((vals.estimatedInr || vals.allocatedInr) / denom) * 100),
    }))
    .sort((a, b) => b.estimatedInr - a.estimatedInr);

  return {
    totalBudgetInr: safeTotal,
    totalAllocatedInr,
    totalEstimatedInr,
    totalConfirmedInr,
    remainingBudgetInr,
    utilizationPercent,
    overBudget: remainingBudgetInr < 0,
    byCategory,
  };
}

export interface GuestStats {
  totalInvites: number;
  totalHeadcount: number;
  confirmedCount: number;
  confirmedHeadcount: number;
  pendingCount: number;
  declinedCount: number;
  assignedSeats: number;
  totalSeatCapacity: number;
  dietaryCounts: Record<string, number>;
}

export function computeGuestStats(guests: Guest[], tables: SeatingTable[]): GuestStats {
  let totalHeadcount = 0;
  let confirmedCount = 0;
  let confirmedHeadcount = 0;
  let pendingCount = 0;
  let declinedCount = 0;
  let assignedSeats = 0;
  const dietaryCounts: Record<string, number> = {};

  for (const g of guests) {
    const seats = 1 + Math.max(0, g.plusOnes || 0);
    totalHeadcount += seats;
    if (g.rsvp === 'Confirmed') {
      confirmedCount += 1;
      confirmedHeadcount += seats;
    } else if (g.rsvp === 'Pending') {
      pendingCount += 1;
    } else {
      declinedCount += 1;
    }
    if (g.tableId) {
      assignedSeats += seats;
    }
    dietaryCounts[g.dietary] = (dietaryCounts[g.dietary] ?? 0) + seats;
  }

  const totalSeatCapacity = tables.reduce((sum, t) => sum + Math.max(0, t.capacity || 0), 0);

  return {
    totalInvites: guests.length,
    totalHeadcount,
    confirmedCount,
    confirmedHeadcount,
    pendingCount,
    declinedCount,
    assignedSeats,
    totalSeatCapacity,
    dietaryCounts,
  };
}

export function computeTaskProgress(tasks: TaskItem[]): {
  total: number;
  completed: number;
  pending: number;
  percent: number;
} {
  const total = tasks.length;
  const completed = tasks.filter((t) => t.completed).length;
  const pending = total - completed;
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { total, completed, pending, percent };
}

function escapeCsvCell(value: string | number | undefined): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildBudgetCsv(items: BudgetItem[]): string {
  const header = ['Category', 'Item', 'Vendor', 'Allocated (INR)', 'Estimated (INR)', 'Confirmed (INR)', 'Status', 'Notes'];
  const rows = items.map((i) =>
    [
      i.category,
      i.title,
      i.vendorName ?? '',
      i.allocatedInr,
      i.estimatedInr,
      i.confirmedInr,
      i.status,
      i.notes ?? '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [header.join(','), ...rows].join('\n');
}

export function buildGuestsCsv(guests: Guest[], tables: SeatingTable[]): string {
  const tableNames = new Map(tables.map((t) => [t.id, t.name]));
  const header = ['Name', 'Group', 'RSVP', 'Dietary', 'Plus Ones', 'Total Seats', 'Assigned Table'];
  const rows = guests.map((g) =>
    [
      g.name,
      g.group,
      g.rsvp,
      g.dietary,
      g.plusOnes,
      1 + g.plusOnes,
      g.tableId ? tableNames.get(g.tableId) ?? '' : 'Unassigned',
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [header.join(','), ...rows].join('\n');
}

export function buildVendorComparisonCsv(vendors: Vendor[]): string {
  const header = ['Vendor', 'Category', 'Area', 'Package', 'Estimated Starting (INR)', 'Rating', 'Scope', 'Lead Time', 'Price Basis'];
  const rows = vendors.map((v) =>
    [
      v.name,
      v.category,
      `${v.area}, ${v.city}`,
      v.packageName,
      v.startingPriceInr,
      v.rating,
      v.capacityOrScope,
      v.leadTime,
      `${v.priceBasis} (Demo)`,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [header.join(','), ...rows].join('\n');
}

export function buildProjectReportText(project: Project): string {
  const budget = computeBudgetSummary(project.totalBudgetInr, project.budgetItems);
  const guests = computeGuestStats(project.guests, project.seatingTables);
  const tasks = computeTaskProgress(project.tasks);

  return [
    `NESTFLOW AI — PROJECT REPORT`,
    `Project: ${project.name} (${project.type})`,
    `Location: ${project.location} | Area: ${project.areaSqFt.toLocaleString('en-IN')} sq ft`,
    `Target Date: ${project.targetDate} | Style: ${project.stylePreference}`,
    ``,
    `BUDGET OVERVIEW (INR)`,
    `Total Budget: ${formatInr(budget.totalBudgetInr)}`,
    `Estimated Total: ${formatInr(budget.totalEstimatedInr)} (${budget.utilizationPercent}%)`,
    `Confirmed Spend: ${formatInr(budget.totalConfirmedInr)}`,
    `Remaining: ${formatInr(budget.remainingBudgetInr)}`,
    ``,
    `SPATIAL CONFIGURATION`,
    `Rooms Configured: ${project.rooms.length}`,
    `3D Objects Placed: ${project.objects.length}`,
    `Lighting Theme: ${project.sceneConfig.themeName} (${project.sceneConfig.lightingPreset})`,
    ``,
    `GUESTS & PROGRESS`,
    `Confirmed Headcount: ${guests.confirmedHeadcount} / ${guests.totalHeadcount} invited`,
    `Seating Tables: ${project.seatingTables.length} (${guests.totalSeatCapacity} seats)`,
    `Tasks Completed: ${tasks.completed} / ${tasks.total} (${tasks.percent}%)`,
  ].join('\n');
}
