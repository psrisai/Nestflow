import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBudgetCsv,
  buildGuestsCsv,
  computeBudgetSummary,
  computeGuestStats,
  computeTaskProgress,
  formatInr,
  formatInrCompact,
} from './calculations';
import type { BudgetItem, Guest, SeatingTable, TaskItem } from '../types';

test('formatInr formats Indian numbering system with lakhs and crores', () => {
  assert.equal(formatInr(2850000), '₹28,50,000');
  assert.equal(formatInr(45000), '₹45,000');
  assert.equal(formatInr(-12000), '-₹12,000');
  assert.equal(formatInrCompact(2850000), '₹28.50 L');
  assert.equal(formatInrCompact(12500000), '₹1.25 Cr');
});

test('computeBudgetSummary aggregates allocations, estimates, confirmed, and remaining', () => {
  const items: BudgetItem[] = [
    { id: '1', category: 'Interiors', title: 'Teak Wall', allocatedInr: 500000, estimatedInr: 480000, confirmedInr: 450000, status: 'Confirmed' },
    { id: '2', category: 'Interiors', title: 'Sofa', allocatedInr: 200000, estimatedInr: 220000, confirmedInr: 0, status: 'Quoted' },
    { id: '3', category: 'Lighting', title: 'Chandelier', allocatedInr: 100000, estimatedInr: 100000, confirmedInr: 100000, status: 'Paid' },
  ];

  const summary = computeBudgetSummary(1000000, items);
  assert.equal(summary.totalAllocatedInr, 800000);
  assert.equal(summary.totalEstimatedInr, 800000);
  assert.equal(summary.totalConfirmedInr, 550000);
  assert.equal(summary.remainingBudgetInr, 200000);
  assert.equal(summary.utilizationPercent, 80);
  assert.equal(summary.overBudget, false);
  assert.equal(summary.byCategory.length, 2);
  assert.equal(summary.byCategory[0].category, 'Interiors');
  assert.equal(summary.byCategory[0].estimatedInr, 700000);
});

test('computeBudgetSummary detects overBudget state accurately', () => {
  const items: BudgetItem[] = [
    { id: '1', category: 'Venue', title: 'Hall', allocatedInr: 600000, estimatedInr: 650000, confirmedInr: 650000, status: 'Confirmed' },
  ];
  const summary = computeBudgetSummary(500000, items);
  assert.equal(summary.overBudget, true);
  assert.equal(summary.remainingBudgetInr, -150000);
});

test('computeGuestStats calculates headcount, dietary distribution, and seating capacity', () => {
  const guests: Guest[] = [
    { id: 'g1', name: 'A', group: 'Family', rsvp: 'Confirmed', dietary: 'Vegetarian', plusOnes: 2, tableId: 't1' },
    { id: 'g2', name: 'B', group: 'Friends', rsvp: 'Pending', dietary: 'Jain', plusOnes: 1 },
    { id: 'g3', name: 'C', group: 'VIP', rsvp: 'Declined', dietary: 'Non-Vegetarian', plusOnes: 0 },
  ];
  const tables: SeatingTable[] = [
    { id: 't1', name: 'Table 1', shape: 'round', capacity: 8, x: 50, y: 50, zone: 'Hall' },
  ];
  const stats = computeGuestStats(guests, tables);
  assert.equal(stats.totalInvites, 3);
  assert.equal(stats.totalHeadcount, 6);
  assert.equal(stats.confirmedHeadcount, 3);
  assert.equal(stats.assignedSeats, 3);
  assert.equal(stats.totalSeatCapacity, 8);
  assert.equal(stats.dietaryCounts['Vegetarian'], 3);
  assert.equal(stats.dietaryCounts['Jain'], 2);
});

test('computeTaskProgress and CSV serializers output valid data', () => {
  const tasks: TaskItem[] = [
    { id: '1', title: 'Done task', phase: 'Discovery', dueDate: '2027-01-01', priority: 'High', completed: true, assignee: 'Ananya' },
    { id: '2', title: 'Open task', phase: 'Execution', dueDate: '2027-01-10', priority: 'Low', completed: false, assignee: 'Kavya' },
  ];
  const progress = computeTaskProgress(tasks);
  assert.equal(progress.completed, 1);
  assert.equal(progress.pending, 1);
  assert.equal(progress.percent, 50);

  const csv = buildBudgetCsv([
    { id: '1', category: 'Decor, Floral', title: 'Mandap "Gold"', allocatedInr: 100000, estimatedInr: 95000, confirmedInr: 0, status: 'Planned' },
  ]);
  assert.ok(csv.includes('"Decor, Floral"'));
  assert.ok(csv.includes('"Mandap ""Gold"""'));

  const guestCsv = buildGuestsCsv(
    [{ id: 'g1', name: 'Ananya', group: 'Family', rsvp: 'Confirmed', dietary: 'Vegetarian', plusOnes: 1, tableId: 't1' }],
    [{ id: 't1', name: 'Family Table', shape: 'round', capacity: 8, x: 50, y: 50, zone: 'Living' }]
  );
  assert.ok(guestCsv.includes('Family Table'));
});
