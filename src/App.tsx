/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  IndianRupee,
  Layers,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Plus,
  Scale,
  ShoppingBag,
  Store,
  User,
  Users,
  X,
} from 'lucide-react';
import { AssistantDrawer } from './components/AssistantDrawer';
import { BudgetView } from './components/BudgetView';
import { DashboardView } from './components/DashboardView';
import { GuestsSeatingView } from './components/GuestsSeatingView';
import { NewProjectModal, WorkspaceManagerModal } from './components/ProjectModals';
import { SpatialStudioView } from './components/SpatialStudioView';
import { TimelineExportView } from './components/TimelineExportView';
import { VendorsView } from './components/VendorsView';
import { MarketIntelligenceView } from './components/procurement/MarketIntelligenceView';
import { PriceCompareToolView } from './components/procurement/PriceCompareToolView';
import { createInitialProjects } from './data/demoData';
import type {
  ActivityItem,
  BudgetItem,
  ChatMessage,
  FurnitureModelType,
  LightingPreset,
  NavSection,
  Project,
  RoomSpec,
  SceneConfig,
  SceneObject3D,
  SpatialStudioTab,
} from './types';
import {
  ALLOWED_MODELS,
  getDefaultDimensionsForModel,
  seatingTablesTo3DObjects,
} from './utils/spatial';
import { createEmptyProcurementState } from './utils/procurement';
import { workspaceStorage, type WorkspaceSnapshot } from './utils/storage';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'price_compare', label: 'Price Compare', icon: Scale },
  { id: 'market', label: 'Market Intelligence', icon: ShoppingBag },
  { id: 'spatial', label: 'Spatial Studio', icon: Layers },
  { id: 'vendors', label: 'Vendors & Quotes', icon: Store },
  { id: 'budget', label: 'Budget', icon: IndianRupee },
  { id: 'guests', label: 'Guests & Seating', icon: Users },
  { id: 'timeline', label: 'Timeline & Export', icon: CalendarClock },
];

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot>(() => workspaceStorage.load());
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [spatialTab, setSpatialTab] = useState<SpatialStudioTab>('image');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [profileManagerOpen, setProfileManagerOpen] = useState(false);

  // Persist workspace to localStorage whenever state changes
  useEffect(() => {
    workspaceStorage.save(workspace);
  }, [workspace]);

  const activeUser = useMemo(
    () =>
      workspace.profiles.find((p) => p.id === workspace.activeUserId) ?? workspace.profiles[0],
    [workspace.profiles, workspace.activeUserId]
  );

  const activeProject = useMemo(
    () =>
      workspace.projects.find((p) => p.id === workspace.activeProjectId) ?? workspace.projects[0],
    [workspace.projects, workspace.activeProjectId]
  );

  function updateActiveProject(
    updater: (project: Project) => Project,
    activityMessage?: string,
    activityArea: ActivityItem['area'] = 'Project'
  ) {
    setWorkspace((prev) => {
      const nextProjects = prev.projects.map((p) => {
        if (p.id !== prev.activeProjectId) return p;
        const updated = updater(p);
        const nextActivity = activityMessage
          ? [
              {
                id: `act-${Date.now()}`,
                timestamp: 'Just now',
                message: activityMessage,
                area: activityArea,
              },
              ...updated.activity,
            ].slice(0, 20)
          : updated.activity;
        return {
          ...updated,
          activity: nextActivity,
          updatedAt: new Date().toISOString(),
        };
      });
      return { ...prev, projects: nextProjects };
    });
  }

  function handleUpdateScene(
    rooms: RoomSpec[],
    objects: SceneObject3D[],
    sceneConfig: SceneConfig,
    activityMessage?: string
  ) {
    updateActiveProject(
      (p) => ({ ...p, rooms, objects, sceneConfig }),
      activityMessage,
      '3D Studio'
    );
  }

  function handleResetScene() {
    const defaults = createInitialProjects(activeUser.id);
    const matching = defaults.find((d) => d.id === activeProject.id);
    if (matching) {
      handleUpdateScene(
        matching.rooms,
        matching.objects,
        matching.sceneConfig,
        `Reset ${activeProject.name} 3D scene to baseline`
      );
    }
  }

  function handleApply3DSceneFromAI(
    rooms: RoomSpec[],
    objects: SceneObject3D[],
    note: string,
    activityMessage: string
  ) {
    updateActiveProject(
      (p) => ({
        ...p,
        rooms,
        objects,
        sceneConfig: {
          ...p.sceneConfig,
          isFromAiImage: true,
          measurementNote: note,
          lastSavedAt: new Date().toISOString(),
        },
      }),
      activityMessage,
      'Vision AI'
    );
    setSpatialTab('studio3d');
    setActiveNav('spatial');
  }

  function handleNavigate(section: NavSection, tab?: SpatialStudioTab) {
    if (section === 'spatial' && tab) {
      setSpatialTab(tab);
    }
    setActiveNav(section);
  }

  function handleSyncSeatingTo3D() {
    updateActiveProject(
      (p) => {
        const primaryRoom =
          p.rooms.find((r) => r.category === 'Hall' || r.category === 'Courtyard') ??
          p.rooms.find((r) => r.category === 'Living') ??
          p.rooms[0];
        if (!primaryRoom) return p;
        const nextObjects = seatingTablesTo3DObjects(p.seatingTables, primaryRoom, p.objects);
        return { ...p, objects: nextObjects };
      },
      'Synced seating planner tables into interactive 3D Studio',
      'Guests'
    );
  }

  function handleApplyAssistantAction(action: NonNullable<ChatMessage['suggestedAction']>) {
    if (action.type === 'add_task') {
      const title = String(action.payload.title || action.label);
      updateActiveProject(
        (p) => ({
          ...p,
          tasks: [
            {
              id: `tk-ai-${Date.now()}`,
              title,
              phase: 'Spatial Design',
              dueDate: p.targetDate,
              priority: 'Medium',
              completed: false,
              assignee: activeUser.name,
            },
            ...p.tasks,
          ],
        }),
        `Added AI-suggested task: "${title}"`,
        'Project'
      );
    } else if (action.type === 'apply_lighting') {
      const preset = (action.payload.lightingPreset || 'evening') as LightingPreset;
      updateActiveProject(
        (p) => ({
          ...p,
          sceneConfig: { ...p.sceneConfig, lightingPreset: preset },
        }),
        `Applied AI lighting preset (${preset}) in 3D Studio`,
        '3D Studio'
      );
    } else if (action.type === 'add_object') {
      const rawModel = String(action.payload.modelType || 'chandelier') as FurnitureModelType;
      const modelType: FurnitureModelType = ALLOWED_MODELS.includes(rawModel)
        ? rawModel
        : 'chandelier';
      const targetRoom = activeProject.rooms[0];
      const newObj: SceneObject3D = {
        id: `obj-ai-${Date.now()}`,
        name: String(action.payload.title || action.label),
        modelType,
        category: modelType === 'chandelier' || modelType === 'floor_lamp' ? 'Lighting' : 'Event & Decor',
        roomId: targetRoom?.id || 'r-living',
        position: [
          targetRoom?.offsetX ?? 0,
          modelType === 'chandelier' ? 2.35 : 0,
          targetRoom?.offsetZ ?? 0,
        ],
        rotationY: 0,
        scale: [1, 1, 1],
        dimensions: getDefaultDimensionsForModel(modelType),
        color: '#C59246',
        accentColor: '#F5EFE2',
        material: 'brass',
      };
      updateActiveProject(
        (p) => ({ ...p, objects: [...p.objects, newObj] }),
        `Added "${newObj.name}" to 3D Studio via AI Assistant`,
        '3D Studio'
      );
    } else if (action.type === 'add_budget') {
      const amount = Number(action.payload.amountInr) || 75000;
      const title = String(action.payload.title || action.label);
      const item: BudgetItem = {
        id: `b-ai-${Date.now()}`,
        category: String(action.payload.category || 'AI Suggested'),
        title,
        allocatedInr: amount,
        estimatedInr: amount,
        confirmedInr: 0,
        status: 'Planned',
      };
      updateActiveProject(
        (p) => ({ ...p, budgetItems: [...p.budgetItems, item] }),
        `Added AI budget item "${title}"`,
        'Budget'
      );
    }
  }

  function handleDuplicateProject(projectId: string) {
    const source = workspace.projects.find((p) => p.id === projectId);
    if (!source) return;
    const copy: Project = {
      ...source,
      id: `proj-${Date.now()}`,
      name: `${source.name} (Copy)`,
      isDemoResidence: false,
      archived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setWorkspace((prev) => ({
      ...prev,
      activeProjectId: copy.id,
      projects: [copy, ...prev.projects],
    }));
  }

  function handleToggleArchive(projectId: string) {
    setWorkspace((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId ? { ...p, archived: !p.archived } : p
      ),
    }));
  }

  const currentNavLabel = NAV_ITEMS.find((n) => n.id === activeNav)?.label ?? 'Dashboard';

  return (
    <div className="flex min-h-screen bg-[#F7F6F3] text-[#141518] lg:h-dvh lg:overflow-hidden">
      {/* COLLAPSIBLE DESKTOP SIDEBAR */}
      <aside
        className={`no-print hidden h-full shrink-0 flex-col border-r border-[#E5E3DD] bg-white transition-[width] duration-200 lg:flex ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[248px]'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-[#E5E3DD] px-4">
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setActiveNav('dashboard')}
              className="font-display text-base font-bold tracking-tight text-[#141518] whitespace-nowrap"
            >
              NestFlow AI
            </button>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="rounded-md p-1.5 text-[#5F6168] hover:bg-[#F7F6F3] hover:text-[#141518]"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Active Project Selector */}
        {!sidebarCollapsed && (
          <div className="border-b border-[#E5E3DD] p-3">
            <label className="block text-[11px] font-medium text-[#5F6168]">
              Active Project
              <select
                value={activeProject.id}
                onChange={(e) =>
                  setWorkspace((prev) => ({ ...prev, activeProjectId: e.target.value }))
                }
                className="mt-1 w-full rounded-md border border-[#E5E3DD] bg-[#F7F6F3] px-2.5 py-1.5 text-xs font-semibold text-[#141518]"
              >
                {workspace.projects
                  .filter((p) => !p.archived || p.id === activeProject.id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => setNewProjectOpen(true)}
              className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-[#E5E3DD] bg-white py-1.5 text-xs font-medium text-[#141518] transition-colors hover:bg-[#F7F6F3]"
            >
              <Plus className="h-3.5 w-3.5" />
              New Project
            </button>
          </div>
        )}

        {/* Primary Navigation */}
        <nav aria-label="Primary Workspace Navigation" className="flex-1 space-y-1 p-2.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                title={sidebarCollapsed ? item.label : undefined}
                aria-current={active ? 'page' : undefined}
                className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#1E3A5F] text-white'
                    : 'text-[#5F6168] hover:bg-[#F7F6F3] hover:text-[#141518]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!sidebarCollapsed && <span>{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Footer Profile & Local Storage Disclosure */}
        <div className="border-t border-[#E5E3DD] p-3">
          <button
            type="button"
            onClick={() => setProfileManagerOpen(true)}
            className="flex w-full items-center gap-2.5 rounded-md p-1.5 text-left transition-colors hover:bg-[#F7F6F3]"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#EFECE6] text-[#1E3A5F]">
              <User className="h-4 w-4" />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-[#141518]">
                  {activeUser.name}
                </div>
                <div className="truncate text-[11px] text-[#5F6168]">
                  Local Storage · {activeUser.city}
                </div>
              </div>
            )}
          </button>
        </div>
      </aside>

      {/* MOBILE DRAWER */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative flex w-72 flex-col bg-white p-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E5E3DD] pb-3">
              <span className="font-display text-base font-bold text-[#141518]">NestFlow AI</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="rounded p-1.5 text-[#5F6168]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-xs font-medium ${
                      activeNav === item.id
                        ? 'bg-[#1E3A5F] text-white'
                        : 'text-[#5F6168] hover:bg-[#F7F6F3]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </button>
                );
              })}
            </div>
            <div className="mt-auto border-t border-[#E5E3DD] pt-3 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setNewProjectOpen(true);
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-md border border-[#E5E3DD] py-2 text-xs font-medium text-[#141518]"
              >
                <Plus className="h-3.5 w-3.5" />
                New Project
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setProfileManagerOpen(true);
                }}
                className="flex w-full items-center justify-between rounded-md bg-[#F7F6F3] px-3 py-2 text-xs text-[#141518]"
              >
                <span>{activeUser.name}</span>
                <span className="text-[11px] text-[#5F6168]">Local Storage</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MAIN CONTENT SHELL */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Contextual Top Bar */}
        <header className="no-print flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#E5E3DD] bg-white px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md p-1.5 text-[#141518] hover:bg-[#F7F6F3] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-xs text-[#5F6168]">
              <button
                type="button"
                onClick={() => setProfileManagerOpen(true)}
                className="truncate font-semibold text-[#141518] hover:underline"
              >
                {activeProject.name}
              </button>
              <span aria-hidden="true">/</span>
              <span className="truncate font-medium text-[#5F6168]">{currentNavLabel}</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setAssistantOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#162C49] whitespace-nowrap shrink-0"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              AI Assistant
            </button>
          </div>
        </header>

        {/* Active View Surface */}
        <main className="min-w-0 flex-1 lg:overflow-y-auto">
          {activeNav === 'dashboard' && (
            <DashboardView
              project={activeProject}
              onNavigate={handleNavigate}
              onToggleTask={(taskId) =>
                updateActiveProject((p) => ({
                  ...p,
                  tasks: p.tasks.map((t) =>
                    t.id === taskId ? { ...t, completed: !t.completed } : t
                  ),
                }))
              }
              onUpdateRecommendations={(recommendations) =>
                updateActiveProject(
                  (p) => ({ ...p, recommendations }),
                  'Refreshed personalized recommendations with Gemini',
                  'Project'
                )
              }
              onOpenNewProject={() => setNewProjectOpen(true)}
            />
          )}

          {activeNav === 'price_compare' && (
            <PriceCompareToolView
              project={activeProject}
              onAddBudgetItem={(item, msg) =>
                updateActiveProject(
                  (p) => ({
                    ...p,
                    budgetItems: [...p.budgetItems, { ...item, id: `b-pc-${Date.now()}` }],
                  }),
                  msg,
                  'Budget'
                )
              }
              onAddWatchItem={(watchItem, msg) =>
                updateActiveProject(
                  (p) => {
                    const currentProc = p.procurement ?? createEmptyProcurementState(p);
                    const exists = currentProc.priceWatchlist.some(
                      (w) =>
                        w.productName.toLowerCase() === watchItem.productName.toLowerCase() &&
                        w.currentBestRetailer.toLowerCase() ===
                          watchItem.currentBestRetailer.toLowerCase()
                    );
                    return {
                      ...p,
                      procurement: {
                        ...currentProc,
                        priceWatchlist: exists
                          ? currentProc.priceWatchlist
                          : [watchItem, ...currentProc.priceWatchlist],
                      },
                    };
                  },
                  msg,
                  'Procurement'
                )
              }
            />
          )}

          {activeNav === 'market' && (
            <MarketIntelligenceView
              project={activeProject}
              senderName={activeUser.name}
              onUpdateProcurement={(updater, msg) =>
                updateActiveProject(
                  (p) => {
                    const current = p.procurement ?? createEmptyProcurementState(p);
                    return { ...p, procurement: updater(current) };
                  },
                  msg,
                  'Procurement'
                )
              }
              onAddBudgetItem={(item, msg) =>
                updateActiveProject(
                  (p) => ({
                    ...p,
                    budgetItems: [...p.budgetItems, { ...item, id: `b-proc-${Date.now()}` }],
                  }),
                  msg,
                  'Budget'
                )
              }
              onApplyScenarioToBudget={(scenario) =>
                updateActiveProject(
                  (p) => {
                    const confirmed = p.budgetItems.filter(
                      (b) => b.status === 'Confirmed' || b.status === 'Paid'
                    );
                    const confirmedTitles = new Set(confirmed.map((c) => c.title.toLowerCase()));
                    const scenarioItems: BudgetItem[] = scenario.lines
                      .filter((l) => !l.isConfirmedLocked && !confirmedTitles.has(l.itemName.toLowerCase()))
                      .map((l, idx) => ({
                        id: `b-sc-${Date.now()}-${idx}`,
                        category: l.category,
                        title: l.itemName,
                        vendorName: l.brandOrVendor,
                        allocatedInr: l.estimatedInr,
                        estimatedInr: l.estimatedInr,
                        confirmedInr: 0,
                        status: 'Planned',
                        notes: `${scenario.name} · ${l.rationale}`,
                      }));
                    return {
                      ...p,
                      budgetItems: [...confirmed, ...scenarioItems],
                    };
                  },
                  `Applied procurement scenario "${scenario.name}" (preserved confirmed items)`,
                  'Budget'
                )
              }
            />
          )}

          {activeNav === 'spatial' && (
            <SpatialStudioView
              project={activeProject}
              activeTab={spatialTab}
              onTabChange={setSpatialTab}
              onUpdateScene={handleUpdateScene}
              onResetScene={handleResetScene}
              onApply3DSceneFromAI={handleApply3DSceneFromAI}
              onAddVisualConcept={(concept) =>
                updateActiveProject(
                  (p) => ({ ...p, concepts: [concept, ...p.concepts] }),
                  `Generated visual concept board "${concept.title}"`,
                  'Vision AI'
                )
              }
              onLinkRealProduct={(product, priceInr, retailer) =>
                updateActiveProject(
                  (p) => {
                    const currentProc = p.procurement ?? createEmptyProcurementState(p);
                    const alreadyShortlisted = currentProc.shortlistedProducts.some(
                      (sp) => sp.id === product.id
                    );
                    return {
                      ...p,
                      procurement: {
                        ...currentProc,
                        shortlistedProducts: alreadyShortlisted
                          ? currentProc.shortlistedProducts
                          : [product, ...currentProc.shortlistedProducts],
                      },
                      budgetItems: [
                        ...p.budgetItems,
                        {
                          id: `b-3d-${Date.now()}`,
                          category: product.category || 'Furniture & Appliances',
                          title: `${product.name} (${product.modelNumber})`,
                          vendorName: retailer,
                          allocatedInr: priceInr > 0 ? priceInr : 100000,
                          estimatedInr: priceInr > 0 ? priceInr : 100000,
                          confirmedInr: 0,
                          status: 'Quoted',
                          notes: 'Linked from 3D Studio real-product shopping (approximate 3D fit)',
                        },
                      ],
                    };
                  },
                  `Linked 3D object to ${product.brand} ${product.modelNumber} and added to budget`,
                  'Procurement'
                )
              }
            />
          )}

          {activeNav === 'vendors' && (
            <VendorsView
              project={activeProject}
              onUpdateShortlist={(shortlistedVendors, msg) =>
                updateActiveProject((p) => ({ ...p, shortlistedVendors }), msg, 'Vendors')
              }
              onSaveDiscoveredVendors={(newVendors, msg) =>
                updateActiveProject(
                  (p) => {
                    const existing = p.discoveredVendors ?? [];
                    const existingNames = new Set(existing.map((v) => v.name.toLowerCase()));
                    const merged = [
                      ...newVendors.filter((v) => !existingNames.has(v.name.toLowerCase())),
                      ...existing,
                    ].slice(0, 40);
                    return { ...p, discoveredVendors: merged };
                  },
                  msg,
                  'Vendors'
                )
              }
              onAddBudgetFromQuote={(item) =>
                updateActiveProject(
                  (p) => ({
                    ...p,
                    budgetItems: [...p.budgetItems, { ...item, id: `b-q-${Date.now()}` }],
                  }),
                  `Imported quotation "${item.title}" into Budget Tracker`,
                  'Budget'
                )
              }
            />
          )}

          {activeNav === 'budget' && (
            <BudgetView
              project={activeProject}
              onUpdateBudget={(totalBudgetInr, budgetItems, msg) =>
                updateActiveProject(
                  (p) => ({ ...p, totalBudgetInr, budgetItems }),
                  msg,
                  'Budget'
                )
              }
            />
          )}

          {activeNav === 'guests' && (
            <GuestsSeatingView
              project={activeProject}
              onUpdateGuests={(guests, msg) =>
                updateActiveProject((p) => ({ ...p, guests }), msg, 'Guests')
              }
              onUpdateTables={(seatingTables, msg) =>
                updateActiveProject((p) => ({ ...p, seatingTables }), msg, 'Guests')
              }
              onSyncSeatingTo3D={handleSyncSeatingTo3D}
            />
          )}

          {activeNav === 'timeline' && (
            <TimelineExportView
              project={activeProject}
              onUpdateTasks={(tasks, msg) =>
                updateActiveProject((p) => ({ ...p, tasks }), msg, 'Project')
              }
              onUpdateCollaborators={(collaborators, msg) =>
                updateActiveProject((p) => ({ ...p, collaborators }), msg, 'Project')
              }
            />
          )}
        </main>
      </div>

      {/* Slide-over Gemini AI Assistant */}
      <AssistantDrawer
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        project={activeProject}
        onApplyAssistantAction={handleApplyAssistantAction}
      />

      {/* Modals */}
      <NewProjectModal
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        ownerId={activeUser.id}
        onCreateProject={(proj) => {
          setWorkspace((prev) => ({
            ...prev,
            activeProjectId: proj.id,
            projects: [proj, ...prev.projects],
          }));
          setActiveNav('dashboard');
        }}
      />

      <WorkspaceManagerModal
        open={profileManagerOpen}
        onClose={() => setProfileManagerOpen(false)}
        profiles={workspace.profiles}
        activeUser={activeUser}
        projects={workspace.projects}
        activeProjectId={activeProject.id}
        storageLabel={workspaceStorage.label}
        onSelectUser={(userId) => setWorkspace((prev) => ({ ...prev, activeUserId: userId }))}
        onSelectProject={(projectId) =>
          setWorkspace((prev) => ({ ...prev, activeProjectId: projectId }))
        }
        onDuplicateProject={handleDuplicateProject}
        onToggleArchiveProject={handleToggleArchive}
        onResetWorkspace={() => setWorkspace(workspaceStorage.reset())}
      />
    </div>
  );
}
