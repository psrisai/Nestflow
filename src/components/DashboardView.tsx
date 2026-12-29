import { useState } from 'react';
import {
  ArrowRight,
  Box,
  CheckSquare,
  IndianRupee,
  RefreshCw,
  ScanEye,
  Square,
  Users,
} from 'lucide-react';
import { NESTFLOW_ASSETS } from '../data/assets';
import type { NavSection, Project, RecommendationItem, SpatialStudioTab } from '../types';
import {
  computeBudgetSummary,
  computeGuestStats,
  computeTaskProgress,
  formatInr,
  formatInrCompact,
} from '../utils/calculations';

interface DashboardViewProps {
  project: Project;
  onNavigate: (section: NavSection, spatialTab?: SpatialStudioTab) => void;
  onToggleTask: (taskId: string) => void;
  onUpdateRecommendations: (recs: RecommendationItem[]) => void;
  onOpenNewProject: () => void;
}

const BAR_COLORS = ['#1E3A5F', '#355E8A', '#B47B38', '#4A6E5C', '#7C6A58', '#6B7280', '#9A6324'];

export function DashboardView({
  project,
  onNavigate,
  onToggleTask,
  onUpdateRecommendations,
  onOpenNewProject,
}: DashboardViewProps) {
  const [loadingRecs, setLoadingRecs] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);

  const budget = computeBudgetSummary(project.totalBudgetInr, project.budgetItems);
  const guests = computeGuestStats(project.guests, project.seatingTables);
  const tasks = computeTaskProgress(project.tasks);

  const heroImage = project.isDemoResidence
    ? NESTFLOW_ASSETS.residenceLivingBefore
    : NESTFLOW_ASSETS.hyderabadEventPavilion;

  async function handleRefreshRecommendations() {
    setLoadingRecs(true);
    setRecError(null);
    try {
      const res = await fetch('/api/gemini/recommendations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectSummary: {
            name: project.name,
            type: project.type,
            location: project.location,
            areaSqFt: project.areaSqFt,
            guestCount: project.guestCount,
            budgetInr: project.totalBudgetInr,
            stylePreference: project.stylePreference,
            roomsCount: project.rooms.length,
            objectsCount: project.objects.length,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate recommendations');
      }
      if (Array.isArray(data.recommendations) && data.recommendations.length > 0) {
        const mapped: RecommendationItem[] = data.recommendations.map(
          (r: Omit<RecommendationItem, 'id'>, idx: number) => ({
            ...r,
            id: `ai-rec-${Date.now()}-${idx}`,
          })
        );
        onUpdateRecommendations(mapped);
      }
    } catch (err) {
      setRecError(err instanceof Error ? err.message : 'Unable to reach Gemini API');
    } finally {
      setLoadingRecs(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1360px] space-y-8 p-6 lg:p-8">
      {/* HERO SPOTLIGHT: Active Project (Residence 1802 ready immediately) */}
      <section className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        <div className="flex flex-col justify-between rounded-lg border border-[#E5E3DD] bg-white p-6 lg:col-span-5">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#5F6168]">
              <span>{project.type}</span>
              <span aria-hidden="true">·</span>
              <span>{project.location}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {project.areaSqFt.toLocaleString('en-IN')} sq ft
              </span>
            </div>

            <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#141518] [text-wrap:balance]">
              {project.name}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#5F6168]">{project.subtitle}</p>
            <p className="mt-3 text-xs leading-relaxed text-[#5F6168]">{project.notes}</p>
          </div>

          <div className="mt-6 space-y-3 border-t border-[#E5E3DD] pt-5">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('spatial', 'image')}
                className="inline-flex items-center gap-2 rounded-md bg-[#1E3A5F] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#162C49] whitespace-nowrap"
              >
                <ScanEye className="h-4 w-4" />
                Multimodal Vision & Floor Plan
              </button>
              <button
                type="button"
                onClick={() => onNavigate('spatial', 'studio3d')}
                className="inline-flex items-center gap-2 rounded-md border border-[#E5E3DD] bg-white px-4 py-2.5 text-xs font-semibold text-[#141518] transition-colors hover:bg-[#F7F6F3] whitespace-nowrap"
              >
                <Box className="h-4 w-4" />
                Open Interactive 3D Studio
              </button>
            </div>
            <div className="flex items-center justify-between text-xs text-[#5F6168]">
              <span>Target Date: {project.targetDate}</span>
              <button
                type="button"
                onClick={onOpenNewProject}
                className="font-medium text-[#1E3A5F] hover:underline"
              >
                + Start Another Project
              </button>
            </div>
          </div>
        </div>

        <div className="relative min-h-[280px] overflow-hidden rounded-lg border border-[#E5E3DD] bg-[#E8E5DC] lg:col-span-7">
          <img
            src={heroImage}
            alt={`${project.name} architectural design preview`}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#14171C]/92 via-[#14171C]/58 to-transparent p-5 pt-14 text-white">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-white/90">
                  Active Spatial Scene · {project.sceneConfig.themeName}
                </div>
                <div className="mt-0.5 font-display text-lg font-semibold">
                  {project.rooms.length} Configured Spaces · {project.objects.length} Editable 3D
                  Elements
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('spatial', 'studio3d')}
                className="inline-flex items-center gap-1.5 rounded-md bg-white px-3.5 py-2 text-xs font-semibold text-[#141518] transition-colors hover:bg-[#F3F2EE] whitespace-nowrap"
              >
                Launch 3D Scene
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4-COLUMN FULL-WIDTH KPI STRIP (Tabular Numerals, Hairline Dividers, Zero Nested Cards) */}
      <section className="grid grid-cols-1 divide-y divide-[#E5E3DD] rounded-lg border border-[#E5E3DD] bg-white sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        <div className="p-5">
          <div className="flex items-center justify-between text-xs text-[#5F6168]">
            <span>Total Budget (INR)</span>
            <IndianRupee className="h-4 w-4 text-[#B47B38]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#141518] tabular-nums">
            {formatInr(budget.totalBudgetInr)}
          </div>
          <div className="mt-1 text-xs text-[#5F6168] tabular-nums">
            {formatInrCompact(budget.totalConfirmedInr)} confirmed ·{' '}
            <span className={budget.overBudget ? 'text-[#DC2626] font-medium' : 'text-[#16A34A] font-medium'}>
              {formatInrCompact(budget.remainingBudgetInr)} remaining
            </span>
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between text-xs text-[#5F6168]">
            <span>3D Spatial Model</span>
            <Box className="h-4 w-4 text-[#1E3A5F]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#141518] tabular-nums">
            {project.rooms.length} Rooms
          </div>
          <div className="mt-1 text-xs text-[#5F6168] tabular-nums">
            {project.objects.length} placed objects · {project.sceneConfig.lightingPreset} light
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between text-xs text-[#5F6168]">
            <span>Vendors & Quotes</span>
            <ArrowRight className="h-4 w-4 text-[#5F6168]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#141518] tabular-nums">
            {project.shortlistedVendors.length} Shortlisted
          </div>
          <div className="mt-1 text-xs text-[#5F6168] tabular-nums">
            {project.shortlistedVendors.filter((v) => v.status === 'Booked').length} booked ·
            Hyderabad directory
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between text-xs text-[#5F6168]">
            <span>Guests & Readiness</span>
            <Users className="h-4 w-4 text-[#1E3A5F]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#141518] tabular-nums">
            {guests.confirmedHeadcount} / {guests.totalHeadcount}
          </div>
          <div className="mt-1 text-xs text-[#5F6168] tabular-nums">
            {tasks.completed}/{tasks.total} tasks complete ({tasks.percent}%)
          </div>
        </div>
      </section>

      {/* BUDGET ANALYTICS + RESIDENCE ROOM PREVIEWS */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-[#E5E3DD] bg-white p-6 lg:col-span-7">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-[#141518]">
                Budget Allocation & Spend Breakdown
              </h2>
              <p className="text-xs text-[#5F6168]">
                Estimated vs. confirmed commitments across project categories
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('budget')}
              className="text-xs font-semibold text-[#1E3A5F] hover:underline whitespace-nowrap"
            >
              Open Budget & Optimizer
            </button>
          </div>

          <div className="mt-5 space-y-3.5">
            {budget.byCategory.slice(0, 6).map((cat, idx) => {
              const confirmedRatio =
                cat.estimatedInr > 0
                  ? Math.min(100, Math.round((cat.confirmedInr / cat.estimatedInr) * 100))
                  : 0;
              return (
                <div key={cat.category} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="truncate font-medium text-[#141518]">{cat.category}</span>
                    <span className="font-mono text-[#5F6168] tabular-nums shrink-0">
                      {formatInr(cat.confirmedInr)} / {formatInr(cat.estimatedInr)} ({cat.sharePercent}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-xs bg-[#EFECE6]">
                    <div
                      className="h-full transition-all"
                      style={{
                        width: `${Math.max(4, cat.sharePercent)}%`,
                        backgroundColor: BAR_COLORS[idx % BAR_COLORS.length],
                        opacity: 0.35,
                      }}
                    >
                      <div
                        className="h-full"
                        style={{
                          width: `${confirmedRatio}%`,
                          backgroundColor: BAR_COLORS[idx % BAR_COLORS.length],
                        }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Visual Previews Gallery (Residence 1802 Rooms / Concept Snapshots) */}
        <div className="rounded-lg border border-[#E5E3DD] bg-white p-6 lg:col-span-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-[#141518]">
                Design Previews
              </h2>
              <p className="text-xs text-[#5F6168]">Before/after concepts & room studies</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('spatial', 'concept')}
              className="text-xs font-semibold text-[#1E3A5F] hover:underline whitespace-nowrap"
            >
              Concept Studio
            </button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onNavigate('spatial', 'concept')}
              className="group overflow-hidden rounded-md border border-[#E5E3DD] text-left"
            >
              <div className="aspect-4/3 overflow-hidden bg-[#ECEAE3]">
                <img
                  src={NESTFLOW_ASSETS.residenceDiningView}
                  alt="Residence 1802 Dining and Open Kitchen preview"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                />
              </div>
              <div className="p-2.5">
                <div className="text-xs font-semibold text-[#141518]">Dining & Kitchen</div>
                <div className="text-[11px] text-[#5F6168]">Marble · Oak · Brass</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('spatial', 'concept')}
              className="group overflow-hidden rounded-md border border-[#E5E3DD] text-left"
            >
              <div className="aspect-4/3 overflow-hidden bg-[#ECEAE3]">
                <img
                  src={NESTFLOW_ASSETS.residenceMasterSuite}
                  alt="Residence 1802 Master Suite preview"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                />
              </div>
              <div className="p-2.5">
                <div className="text-xs font-semibold text-[#141518]">Master Suite</div>
                <div className="text-[11px] text-[#5F6168]">Limewash · Walnut</div>
              </div>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('spatial', 'concept')}
            className="mt-3 flex w-full items-center justify-between rounded-md border border-[#E5E3DD] bg-[#F7F6F3] px-3.5 py-2.5 text-left transition-colors hover:bg-[#EFECE5]"
          >
            <div>
              <div className="text-xs font-semibold text-[#141518]">
                Compare Day vs. Festive Evening Redesign
              </div>
              <div className="text-[11px] text-[#5F6168]">
                Interactive before-and-after slider + Gemini concept boards
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-[#1E3A5F]" />
          </button>
        </div>
      </section>

      {/* AI RECOMMENDATIONS + PENDING TASKS & ACTIVITY */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-[#E5E3DD] bg-white p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-[#141518]">
                Gemini Personalized Recommendations
              </h2>
              <p className="text-xs text-[#5F6168]">
                Spatial circulation, lighting, and INR budget guidance for {project.name}
              </p>
            </div>
            <button
              type="button"
              onClick={handleRefreshRecommendations}
              disabled={loadingRecs}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E3DD] px-3 py-1.5 text-xs font-medium text-[#141518] transition-colors hover:bg-[#F7F6F3] disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingRecs ? 'animate-spin' : ''}`} />
              {loadingRecs ? 'Analyzing...' : 'Refresh with Gemini'}
            </button>
          </div>

          {recError && (
            <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-[#DC2626]">
              {recError}
            </div>
          )}

          <div className="mt-4 divide-y divide-[#E5E3DD]">
            {project.recommendations.map((rec) => (
              <div key={rec.id} className="py-3.5 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-[#141518]">{rec.title}</div>
                  <div className="text-xs text-[#5F6168]">
                    <span>{rec.category}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="font-medium text-[#1E3A5F]">{rec.impact}</span>
                  </div>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#5F6168]">{rec.detail}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-6 lg:col-span-5">
          {/* Pending Tasks */}
          <div className="rounded-lg border border-[#E5E3DD] bg-white p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#141518]">
                Upcoming Milestones
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('timeline')}
                className="text-xs font-semibold text-[#1E3A5F] hover:underline"
              >
                All Tasks ({tasks.total})
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {project.tasks.slice(0, 4).map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onToggleTask(task.id)}
                  className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-[#F7F6F3]"
                >
                  {task.completed ? (
                    <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]" />
                  ) : (
                    <Square className="mt-0.5 h-4 w-4 shrink-0 text-[#8C887E]" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-xs font-medium ${
                        task.completed ? 'text-[#8C887E] line-through' : 'text-[#141518]'
                      }`}
                    >
                      {task.title}
                    </div>
                    <div className="text-[11px] text-[#5F6168]">
                      {task.phase} · Due {task.dueDate}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Recent Activity */}
          <div className="rounded-lg border border-[#E5E3DD] bg-white p-6">
            <h2 className="font-display text-base font-semibold text-[#141518]">Recent Activity</h2>
            <div className="mt-3 space-y-2.5">
              {project.activity.slice(0, 4).map((act) => (
                <div key={act.id} className="text-xs">
                  <div className="text-[#141518]">{act.message}</div>
                  <div className="text-[11px] text-[#5F6168]">
                    {act.area} · {act.timestamp}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
