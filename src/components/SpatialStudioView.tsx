import { Box, Layers, Palette, ScanEye } from 'lucide-react';
import type {
  Project,
  ResearchedProduct,
  RoomSpec,
  SceneConfig,
  SceneObject3D,
  SpatialStudioTab,
  VisualConceptSpec,
} from '../types';
import { Studio3DView } from './Studio3DView';
import { VisionStudioView } from './VisionStudioView';

interface SpatialStudioViewProps {
  project: Project;
  activeTab: SpatialStudioTab;
  onTabChange: (tab: SpatialStudioTab) => void;
  onUpdateScene: (
    rooms: RoomSpec[],
    objects: SceneObject3D[],
    sceneConfig: SceneConfig,
    activityMessage?: string
  ) => void;
  onResetScene: () => void;
  onApply3DSceneFromAI: (
    rooms: RoomSpec[],
    objects: SceneObject3D[],
    note: string,
    activityMessage: string
  ) => void;
  onAddVisualConcept: (concept: VisualConceptSpec) => void;
  onLinkRealProduct?: (product: ResearchedProduct, priceInr: number, retailer: string) => void;
}

export function SpatialStudioView({
  project,
  activeTab,
  onTabChange,
  onUpdateScene,
  onResetScene,
  onApply3DSceneFromAI,
  onAddVisualConcept,
  onLinkRealProduct,
}: SpatialStudioViewProps) {
  const tabs: Array<{
    id: SpatialStudioTab;
    label: string;
    icon: typeof ScanEye;
    meta?: string;
  }> = [
    { id: 'image', label: 'Image Reader', icon: ScanEye },
    { id: 'floorplan', label: 'Floor Plan AI', icon: Layers },
    {
      id: 'concept',
      label: 'Concept Boards',
      icon: Palette,
      meta: project.concepts.length > 0 ? String(project.concepts.length) : undefined,
    },
    {
      id: 'studio3d',
      label: '3D Studio',
      icon: Box,
      meta: `${project.rooms.length}R · ${project.objects.length}`,
    },
  ];

  return (
    <div className="flex min-w-0 flex-col">
      {/* Unified Spatial Studio Pipeline Bar */}
      <div className="sticky top-0 z-10 border-b border-[#E5E3DD] bg-white px-4 py-2.5 lg:px-6">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-sm font-semibold text-[#141518] sm:text-base">
              Spatial Studio
            </h1>
            <span className="hidden text-xs text-[#5F6168] md:inline">
              Vision & Floor Plan → Concepts → Interactive 3D
            </span>
          </div>

          <nav
            aria-label="Spatial Studio workflow stages"
            className="flex w-full flex-wrap gap-1 rounded-md border border-[#E5E3DD] bg-[#F7F6F3] p-1 sm:inline-flex sm:w-auto sm:flex-nowrap sm:gap-0.5"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:flex-initial ${
                    isActive
                      ? 'bg-[#1E3A5F] text-white'
                      : 'text-[#5F6168] hover:bg-white/70 hover:text-[#141518]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  {tab.meta && (
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-[#E5E3DD]/70 text-[#4B4D54]'
                      }`}
                    >
                      {tab.meta}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Active Spatial Studio Stage */}
      {activeTab === 'studio3d' ? (
        <Studio3DView
          embedded
          project={project}
          onUpdateScene={onUpdateScene}
          onResetScene={onResetScene}
          onOpenVisionUpload={(tab) => onTabChange(tab)}
          onLinkRealProduct={onLinkRealProduct}
        />
      ) : (
        <VisionStudioView
          embedded
          project={project}
          controlledTab={activeTab}
          onApply3DSceneFromAI={onApply3DSceneFromAI}
          onAddVisualConcept={onAddVisualConcept}
        />
      )}
    </div>
  );
}
