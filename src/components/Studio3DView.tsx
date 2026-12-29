import { useMemo, useRef, useState } from 'react';
import {
  Camera,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Grid,
  Layers,
  Loader2,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  ShoppingBag,
  Sun,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import { INTERIOR_THEME_PRESETS, OBJECT_LIBRARY_CATALOG } from '../data/demoData';
import {
  SceneViewport3D,
  type CameraViewMode,
  type SceneViewportHandle,
} from '../three/SceneViewport3D';
import type {
  FloorMaterialType,
  LightingPreset,
  Project,
  ResearchedProduct,
  RoomSpec,
  SceneConfig,
  SceneObject3D,
  SurfaceMaterialType,
} from '../types';
import { formatInr } from '../utils/calculations';
import { build3DObjectSearchQuery, compareRetailerOffers } from '../utils/procurement';
import {
  ALLOWED_MATERIALS,
  getDefaultDimensionsForModel,
  metersToFeetLabel,
  pushHistory,
  redoHistory,
  undoHistory,
  type HistoryStack,
} from '../utils/spatial';

interface Studio3DViewProps {
  project: Project;
  onUpdateScene: (
    rooms: RoomSpec[],
    objects: SceneObject3D[],
    sceneConfig: SceneConfig,
    activityMessage?: string
  ) => void;
  onResetScene: () => void;
  onOpenVisionUpload: (tab: 'image' | 'floorplan') => void;
  onLinkRealProduct?: (product: ResearchedProduct, priceInr: number, retailer: string) => void;
  embedded?: boolean;
}

const COLOR_SWATCHES = [
  '#ECE6DA',
  '#D8D1C4',
  '#8B6242',
  '#694933',
  '#2F5246',
  '#1E3A5F',
  '#C59246',
  '#B65A3A',
  '#3A3D42',
  '#F5F1E8',
];

const WALL_SWATCHES = ['#F2EFE9', '#EFECE6', '#E8DFD1', '#DFE4E0', '#E6E9EE', '#D8CEC0'];

const FLOOR_MATERIALS: Array<{ id: FloorMaterialType; label: string }> = [
  { id: 'travertine', label: 'Travertine' },
  { id: 'teak', label: 'Burma Teak' },
  { id: 'marble', label: 'Calcutta Marble' },
  { id: 'terrazzo', label: 'Terrazzo' },
  { id: 'concrete', label: 'Architectural Concrete' },
];

export function Studio3DView({
  project,
  onUpdateScene,
  onResetScene,
  onOpenVisionUpload,
  onLinkRealProduct,
  embedded = false,
}: Studio3DViewProps) {
  const viewportRef = useRef<SceneViewportHandle | null>(null);
  const [activeRoomId, setActiveRoomId] = useState<string | 'all'>('all');
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraViewMode>('perspective');
  const [leftTab, setLeftTab] = useState<'rooms' | 'library' | 'themes'>('library');
  const [libraryCategory, setLibraryCategory] = useState<string>('All');
  const [show2DOverlay, setShow2DOverlay] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [shoppingMatches, setShoppingMatches] = useState<ResearchedProduct[]>([]);
  const [shoppingLoading, setShoppingLoading] = useState(false);
  const [shoppingError, setShoppingError] = useState<string | null>(null);

  const [history, setHistory] = useState<
    HistoryStack<{ rooms: RoomSpec[]; objects: SceneObject3D[]; sceneConfig: SceneConfig }>
  >({
    past: [],
    present: {
      rooms: project.rooms,
      objects: project.objects,
      sceneConfig: project.sceneConfig,
    },
    future: [],
  });

  // Keep synced when switching projects externally
  const prevProjectIdRef = useRef(project.id);
  if (prevProjectIdRef.current !== project.id) {
    prevProjectIdRef.current = project.id;
    setActiveRoomId('all');
    setSelectedObjectId(null);
    setHistory({
      past: [],
      present: {
        rooms: project.rooms,
        objects: project.objects,
        sceneConfig: project.sceneConfig,
      },
      future: [],
    });
  }

  const rooms = project.rooms;
  const objects = project.objects;
  const sceneConfig = project.sceneConfig;

  const selectedObject = useMemo(
    () => objects.find((o) => o.id === selectedObjectId) ?? null,
    [objects, selectedObjectId]
  );

  const focusedRoom = useMemo(
    () => (activeRoomId === 'all' ? rooms[0] ?? null : rooms.find((r) => r.id === activeRoomId) ?? null),
    [rooms, activeRoomId]
  );

  function showToast(msg: string) {
    setStatusNotice(msg);
    window.setTimeout(() => setStatusNotice((curr) => (curr === msg ? null : curr)), 2800);
  }

  function commitChange(
    nextRooms: RoomSpec[],
    nextObjects: SceneObject3D[],
    nextConfig: SceneConfig,
    activityMessage?: string
  ) {
    setHistory((h) => pushHistory(h, { rooms: nextRooms, objects: nextObjects, sceneConfig: nextConfig }));
    onUpdateScene(nextRooms, nextObjects, nextConfig, activityMessage);
  }

  function handleUndo() {
    if (history.past.length === 0) return;
    const prev = undoHistory(history);
    setHistory(prev);
    onUpdateScene(prev.present.rooms, prev.present.objects, prev.present.sceneConfig);
    showToast('Undid last 3D change');
  }

  function handleRedo() {
    if (history.future.length === 0) return;
    const next = redoHistory(history);
    setHistory(next);
    onUpdateScene(next.present.rooms, next.present.objects, next.present.sceneConfig);
    showToast('Redid 3D change');
  }

  function handleCameraSwitch(mode: CameraViewMode) {
    setCameraMode(mode);
    const targetRoom = activeRoomId === 'all' ? null : focusedRoom;
    viewportRef.current?.setCameraView(mode, targetRoom);
  }

  function handleRoomSelect(roomId: string | 'all') {
    setActiveRoomId(roomId);
    const target = roomId === 'all' ? null : rooms.find((r) => r.id === roomId) ?? null;
    viewportRef.current?.setCameraView(cameraMode, target);
  }

  function handleAddCatalogItem(catalogItem: (typeof OBJECT_LIBRARY_CATALOG)[number]) {
    const targetRoom = focusedRoom ?? rooms[0];
    const roomId = targetRoom?.id ?? 'r-default';
    const baseX = targetRoom ? targetRoom.offsetX + (Math.random() - 0.5) * 1.4 : 0;
    const baseZ = targetRoom ? targetRoom.offsetZ + (Math.random() - 0.5) * 1.4 : 0;
    const baseY = catalogItem.modelType === 'chandelier' ? (targetRoom?.height ?? 3.1) - 0.75 : 0;

    const newObj: SceneObject3D = {
      id: `obj-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      name: catalogItem.label,
      modelType: catalogItem.modelType,
      category: catalogItem.category,
      roomId,
      position: [Number(baseX.toFixed(2)), Number(baseY.toFixed(2)), Number(baseZ.toFixed(2))],
      rotationY: 0,
      scale: [1, 1, 1],
      dimensions: getDefaultDimensionsForModel(catalogItem.modelType),
      color: catalogItem.defaultColor,
      accentColor: catalogItem.accentColor,
      material: catalogItem.material,
      estimatedCostInr: catalogItem.estimatedCostInr,
    };

    const nextObjects = [...objects, newObj];
    commitChange(rooms, nextObjects, sceneConfig, `Added ${newObj.name} to 3D Studio`);
    setSelectedObjectId(newObj.id);
    showToast(`Added ${newObj.name}`);
  }

  function updateSelectedObject(patch: Partial<SceneObject3D>) {
    if (!selectedObject) return;
    const nextObjects = objects.map((o) => (o.id === selectedObject.id ? { ...o, ...patch } : o));
    commitChange(rooms, nextObjects, sceneConfig);
  }

  async function handleShopSelectedObject() {
    if (!selectedObject) return;
    setShoppingLoading(true);
    setShoppingError(null);
    setShoppingMatches([]);
    try {
      const objRoom = rooms.find((r) => r.id === selectedObject.roomId) ?? null;
      const query = build3DObjectSearchQuery(
        selectedObject,
        objRoom,
        project.location,
        selectedObject.estimatedCostInr || 120000
      );
      const resp = await fetch('/api/procurement/search-products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          category: selectedObject.category,
          city: project.location,
          maxBudgetInr: selectedObject.estimatedCostInr || 120000,
          deep: false,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not search matching real products.');
      setShoppingMatches(data.products || []);
      if (!data.products?.length) {
        setShoppingError('No matching Indian retail listings found for this object. Try Market Intelligence for a custom search.');
      }
    } catch (err) {
      setShoppingError(err instanceof Error ? err.message : 'Product search failed.');
    } finally {
      setShoppingLoading(false);
    }
  }

  function handleApplyRealProductTo3D(product: ResearchedProduct) {
    if (!selectedObject) return;
    const cmp = compareRetailerOffers(product.offers, false);
    const bestOffer = product.offers.find((o) => o.id === cmp.lowestOfferId) ?? product.offers[0];
    const priceInr = cmp.lowestPriceInr || selectedObject.estimatedCostInr || 0;
    const retailer = bestOffer?.retailer || product.brand;

    // Gently adjust footprint scale if real dimensionsCm exist (clamped safely)
    let nextScale: [number, number, number] = selectedObject.scale;
    if (product.dimensionsCm && selectedObject.dimensions.width > 0) {
      const targetW = product.dimensionsCm.width / 100;
      const ratio = Math.max(0.7, Math.min(1.45, targetW / selectedObject.dimensions.width));
      nextScale = [Number(ratio.toFixed(2)), selectedObject.scale[1], selectedObject.scale[2]];
    }

    const nextObjects = objects.map((o) =>
      o.id === selectedObject.id
        ? {
            ...o,
            name: `${product.brand} ${product.modelNumber}`,
            scale: nextScale,
            estimatedCostInr: priceInr > 0 ? priceInr : o.estimatedCostInr,
            linkedProduct: {
              productId: product.id,
              brand: product.brand,
              modelNumber: product.modelNumber,
              retailer,
              priceInr,
              sourceUrl: bestOffer?.sourceUrl || product.sources[0]?.url,
              isApproximate3D: true as const,
            },
          }
        : o
    );
    commitChange(
      rooms,
      nextObjects,
      sceneConfig,
      `Linked real product ${product.brand} ${product.modelNumber} to 3D Studio`
    );
    onLinkRealProduct?.(product, priceInr, retailer);
    showToast(`Applied ${product.brand} ${product.modelNumber} (approximate 3D) & added to budget`);
  }

  function handleMoveObject(id: string, position: [number, number, number]) {
    const nextObjects = objects.map((o) => (o.id === id ? { ...o, position } : o));
    commitChange(rooms, nextObjects, sceneConfig);
  }

  function handleRotateObject(id: string, deltaDeg: number) {
    const nextObjects = objects.map((o) =>
      o.id === id ? { ...o, rotationY: (o.rotationY + deltaDeg + 360) % 360 } : o
    );
    commitChange(rooms, nextObjects, sceneConfig);
  }

  function handleDeleteObject(id: string) {
    const target = objects.find((o) => o.id === id);
    const nextObjects = objects.filter((o) => o.id !== id);
    commitChange(rooms, nextObjects, sceneConfig, target ? `Removed ${target.name} from 3D scene` : undefined);
    setSelectedObjectId(null);
    showToast('Removed object from scene');
  }

  function handleDuplicateSelected() {
    if (!selectedObject) return;
    const copy: SceneObject3D = {
      ...selectedObject,
      id: `obj-${Date.now()}`,
      name: `${selectedObject.name} (Copy)`,
      position: [
        Number((selectedObject.position[0] + 0.85).toFixed(2)),
        selectedObject.position[1],
        Number((selectedObject.position[2] + 0.65).toFixed(2)),
      ],
    };
    const nextObjects = [...objects, copy];
    commitChange(rooms, nextObjects, sceneConfig, `Duplicated ${selectedObject.name}`);
    setSelectedObjectId(copy.id);
    showToast(`Duplicated ${selectedObject.name}`);
  }

  function handleUpdateRoom(roomId: string, patch: Partial<RoomSpec>) {
    const nextRooms = rooms.map((r) => (r.id === roomId ? { ...r, ...patch } : r));
    commitChange(nextRooms, objects, sceneConfig);
  }

  function handleApplyTheme(theme: (typeof INTERIOR_THEME_PRESETS)[number]) {
    const nextRooms = rooms.map((r) =>
      activeRoomId === 'all' || r.id === activeRoomId
        ? {
            ...r,
            wallColor: theme.wallColor,
            floorMaterial: r.category === 'Balcony' ? r.floorMaterial : theme.floorMaterial,
            floorColor: theme.floorColor,
          }
        : r
    );
    const nextConfig: SceneConfig = {
      ...sceneConfig,
      lightingPreset: theme.lightingPreset,
      themeName: theme.name,
    };
    commitChange(nextRooms, objects, nextConfig, `Applied "${theme.name}" 3D interior theme`);
    showToast(`Theme applied: ${theme.name}`);
  }

  function handleScreenshot() {
    const dataUrl = viewportRef.current?.captureScreenshot();
    if (!dataUrl) {
      showToast('Unable to capture 3D viewport');
      return;
    }
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${project.name.toLowerCase().replace(/\s+/g, '-')}-3d-studio.png`;
    link.click();
    showToast('Downloaded 3D Studio PNG render');
  }

  function handleExportSceneJson() {
    const payload = {
      project: project.name,
      exportedAt: new Date().toISOString(),
      sceneConfig,
      rooms,
      objects,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${project.name.toLowerCase().replace(/\s+/g, '-')}-spatial-scene.json`;
    link.click();
    URL.revokeObjectURL(url);
    showToast('Exported 3D spatial JSON');
  }

  function handleSaveScene() {
    const nextConfig = { ...sceneConfig, lastSavedAt: new Date().toISOString() };
    onUpdateScene(rooms, objects, nextConfig, 'Saved 3D spatial configuration to local storage');
    showToast('Scene saved locally');
  }

  const catalogCategories = ['All', 'Living', 'Dining', 'Bedroom', 'Kitchen & Bath', 'Lighting', 'Event & Decor'];
  const filteredCatalog =
    libraryCategory === 'All'
      ? OBJECT_LIBRARY_CATALOG
      : OBJECT_LIBRARY_CATALOG.filter((c) => c.category === libraryCategory);

  return (
    <div
      className={`flex min-h-[580px] flex-col bg-[#F7F6F3] ${
        embedded ? 'h-[calc(100vh-110px)]' : 'h-[calc(100vh-56px)]'
      }`}
    >
      {/* Main 3-Column Studio Body */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* LEFT PANEL: Rooms, Uploads, Object Library & Themes */}
        <aside className="flex w-full shrink-0 flex-col border-b border-[#E5E3DD] bg-white lg:w-[272px] lg:border-r lg:border-b-0">
          <div className="border-b border-[#E5E3DD] px-4 py-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-sm font-semibold text-[#141518]">Spatial Explorer</h2>
                <p className="text-xs text-[#5F6168]">
                  {rooms.length} rooms · {objects.length} objects
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenVisionUpload('floorplan')}
                className="inline-flex items-center gap-1 rounded-md border border-[#E5E3DD] bg-[#F7F6F3] px-2.5 py-1.5 text-xs font-medium text-[#141518] transition-colors hover:bg-[#ECEAE3] whitespace-nowrap shrink-0"
                title="Upload room photo or floor plan for Gemini 3D generation"
              >
                <Upload className="h-3.5 w-3.5" />
                AI Scan
              </button>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-1 rounded-md bg-[#F3F2EE] p-1">
              {(
                [
                  { id: 'library', label: 'Library' },
                  { id: 'rooms', label: 'Rooms' },
                  { id: 'themes', label: 'Themes' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLeftTab(tab.id)}
                  className={`rounded px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    leftTab === tab.id
                      ? 'bg-white text-[#141518] shadow-xs'
                      : 'text-[#5F6168] hover:text-[#141518]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3">
            {leftTab === 'rooms' && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => handleRoomSelect('all')}
                  className={`flex w-full items-center justify-between rounded-md border px-3 py-2.5 text-left transition-colors ${
                    activeRoomId === 'all'
                      ? 'border-[#1E3A5F] bg-[#1E3A5F]/5 text-[#141518]'
                      : 'border-[#E5E3DD] bg-white text-[#5F6168] hover:border-[#CBC7BC]'
                  }`}
                >
                  <div>
                    <div className="text-xs font-semibold text-[#141518]">Full Floor Plan</div>
                    <div className="text-[11px] text-[#5F6168]">
                      All {rooms.length} spaces · {project.areaSqFt.toLocaleString('en-IN')} sq ft
                    </div>
                  </div>
                  <Layers className="h-4 w-4 text-[#1E3A5F]" />
                </button>

                {rooms.map((room) => {
                  const count = objects.filter((o) => o.roomId === room.id).length;
                  const active = activeRoomId === room.id;
                  return (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => handleRoomSelect(room.id)}
                      className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left transition-colors ${
                        active
                          ? 'border-[#1E3A5F] bg-[#1E3A5F]/5'
                          : 'border-[#E5E3DD] bg-white hover:border-[#CBC7BC]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[#141518]">{room.name}</div>
                        <div className="font-mono text-[11px] text-[#5F6168] tabular-nums">
                          {room.width.toFixed(1)}m × {room.depth.toFixed(1)}m · {count} items
                        </div>
                      </div>
                    </button>
                  );
                })}

                <div className="pt-2">
                  <div className="mb-2 text-xs font-semibold text-[#141518]">Placed Objects</div>
                  <div className="space-y-1">
                    {objects
                      .filter((o) => activeRoomId === 'all' || o.roomId === activeRoomId)
                      .map((obj) => (
                        <button
                          key={obj.id}
                          type="button"
                          onClick={() => setSelectedObjectId(obj.id)}
                          className={`flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs transition-colors ${
                            selectedObjectId === obj.id
                              ? 'bg-[#1E3A5F] text-white'
                              : 'text-[#141518] hover:bg-[#F3F2EE]'
                          }`}
                        >
                          <span className="truncate">{obj.name}</span>
                          <span
                            className={`ml-2 font-mono text-[10px] tabular-nums ${
                              selectedObjectId === obj.id ? 'text-white/80' : 'text-[#5F6168]'
                            }`}
                          >
                            {obj.rotationY}°
                          </span>
                        </button>
                      ))}
                  </div>
                </div>
              </div>
            )}

            {leftTab === 'library' && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1">
                  {catalogCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setLibraryCategory(cat)}
                      className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                        libraryCategory === cat
                          ? 'bg-[#1E3A5F] text-white'
                          : 'bg-[#F3F2EE] text-[#5F6168] hover:text-[#141518]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <div className="space-y-2">
                  {filteredCatalog.map((item) => (
                    <div
                      key={item.modelType}
                      className="flex items-start justify-between gap-2 rounded-md border border-[#E5E3DD] bg-white p-2.5 transition-colors hover:border-[#C7C2B6]"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#141518]">{item.label}</div>
                        <p className="mt-0.5 text-[11px] leading-snug text-[#5F6168]">
                          {item.description}
                        </p>
                        <div className="mt-1 font-mono text-[11px] text-[#5F6168] tabular-nums">
                          Est. {formatInr(item.estimatedCostInr)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAddCatalogItem(item)}
                        aria-label={`Add ${item.label} to 3D scene`}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E5E3DD] bg-[#F7F6F3] text-[#141518] transition-colors hover:border-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {leftTab === 'themes' && (
              <div className="space-y-2.5">
                <p className="text-xs text-[#5F6168]">
                  Apply an architectural finish & lighting direction to{' '}
                  {activeRoomId === 'all' ? 'all rooms' : focusedRoom?.name}.
                </p>
                {INTERIOR_THEME_PRESETS.map((theme) => (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => handleApplyTheme(theme)}
                    className={`w-full rounded-md border p-3 text-left transition-colors ${
                      sceneConfig.themeName === theme.name
                        ? 'border-[#1E3A5F] bg-[#1E3A5F]/5'
                        : 'border-[#E5E3DD] bg-white hover:border-[#C5C0B4]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#141518]">{theme.name}</span>
                      <span className="flex items-center gap-1">
                        <span
                          className="h-3 w-3 rounded-xs border border-black/15"
                          style={{ backgroundColor: theme.wallColor }}
                        />
                        <span
                          className="h-3 w-3 rounded-xs border border-black/15"
                          style={{ backgroundColor: theme.floorColor }}
                        />
                        <span
                          className="h-3 w-3 rounded-xs border border-black/15"
                          style={{ backgroundColor: theme.primaryAccent }}
                        />
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-[#5F6168]">{theme.description}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* CENTER PANEL: Interactive 3D Viewport */}
        <section className="relative flex min-h-[420px] flex-1 flex-col bg-[#E2DDD3]">
          {/* Dedicated Non-Overlapping Camera & Display Control Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E3DD] bg-white px-3 py-2">
            <div className="flex items-center rounded-md border border-[#E5E3DD] bg-[#F7F6F3] p-0.5">
              {(
                [
                  { id: 'perspective', label: 'Perspective' },
                  { id: 'top', label: 'Top-Down' },
                  { id: 'isometric', label: 'Isometric' },
                  { id: 'eye', label: 'Eye Level' },
                ] as const
              ).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => handleCameraSwitch(v.id)}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    cameraMode === v.id
                      ? 'bg-[#1E3A5F] text-white'
                      : 'text-[#5F6168] hover:text-[#141518]'
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  commitChange(rooms, objects, {
                    ...sceneConfig,
                    wallCutaway: !sceneConfig.wallCutaway,
                  })
                }
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  sceneConfig.wallCutaway
                    ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                    : 'border-[#E5E3DD] bg-white text-[#141518] hover:bg-[#F7F6F3]'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                {sceneConfig.wallCutaway ? 'Cutaway Walls' : 'Full Walls'}
              </button>

              <button
                type="button"
                onClick={() => setShow2DOverlay((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  show2DOverlay
                    ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                    : 'border-[#E5E3DD] bg-white text-[#141518] hover:bg-[#F7F6F3]'
                }`}
              >
                <Grid className="h-3.5 w-3.5" />
                2D Plan
              </button>
            </div>
          </div>

          {/* Genuine Interactive Three.js Canvas Container */}
          <div className="relative min-h-0 w-full flex-1">
            {/* Subtle Bottom-Left Measurement Disclaimer (Never overlaps top controls) */}
            {(sceneConfig.isFromAiImage || sceneConfig.measurementNote) && (
              <div className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-md rounded-md border border-[#D8D3C9] bg-white/92 px-2.5 py-1 text-[11px] text-[#5F6168]">
                {sceneConfig.isFromAiImage
                  ? 'AI-estimated geometry from single image — verify dimensions on site.'
                  : sceneConfig.measurementNote}
              </div>
            )}

            {/* Subtle status toast */}
            {statusNotice && (
              <div
                role="status"
                className="pointer-events-none absolute top-3 left-1/2 z-20 -translate-x-1/2 rounded-md bg-[#141518] px-3.5 py-2 text-xs font-medium text-white shadow-md"
              >
                {statusNotice}
              </div>
            )}

            {/* Optional 2D Architectural Mini Floorplan Overlay */}
            {show2DOverlay && (
              <div className="pointer-events-auto absolute right-3 bottom-3 z-10 w-64 rounded-md border border-[#E5E3DD] bg-white p-3 shadow-sm">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold text-[#141518]">
                  <span>2D Spatial Footprint</span>
                  <span className="font-mono text-[10px] text-[#5F6168]">Top-Down</span>
                </div>
                <svg viewBox="-11 -8 18 14" className="h-40 w-full rounded bg-[#F7F6F3] border border-[#E5E3DD]">
                  {rooms.map((r) => (
                    <g key={r.id} onClick={() => handleRoomSelect(r.id)} className="cursor-pointer">
                      <rect
                        x={r.offsetX - r.width / 2}
                        y={r.offsetZ - r.depth / 2}
                        width={r.width}
                        height={r.depth}
                        fill={activeRoomId === r.id ? '#1E3A5F22' : '#FFFFFF'}
                        stroke={activeRoomId === r.id ? '#1E3A5F' : '#8C887E'}
                        strokeWidth="0.12"
                      />
                      <text
                        x={r.offsetX}
                        y={r.offsetZ}
                        textAnchor="middle"
                        fontSize="0.55"
                        fill="#141518"
                      >
                        {r.name.split(' ')[0]}
                      </text>
                    </g>
                  ))}
                  {objects.map((o) => (
                    <circle
                      key={o.id}
                      cx={o.position[0]}
                      cy={o.position[2]}
                      r={selectedObjectId === o.id ? 0.35 : 0.22}
                      fill={selectedObjectId === o.id ? '#1E3A5F' : '#B47B38'}
                      onClick={() => setSelectedObjectId(o.id)}
                      className="cursor-pointer"
                    />
                  ))}
                </svg>
              </div>
            )}

            <SceneViewport3D
              ref={viewportRef}
              rooms={rooms}
              objects={objects}
              sceneConfig={sceneConfig}
              activeRoomId={activeRoomId}
              selectedObjectId={selectedObjectId}
              cameraView={cameraMode}
              onSelectObject={setSelectedObjectId}
              onMoveObject={handleMoveObject}
              onRotateObject={handleRotateObject}
              onDeleteObject={handleDeleteObject}
            />
          </div>
        </section>

        {/* RIGHT PANEL: Inspector (Selected Object Properties OR Room/Lighting/AI Tips) */}
        <aside className="flex w-full shrink-0 flex-col border-t border-[#E5E3DD] bg-white lg:w-[292px] lg:border-t-0 lg:border-l">
          <div className="border-b border-[#E5E3DD] px-4 py-3">
            <h2 className="font-display text-sm font-semibold text-[#141518]">
              {selectedObject ? 'Object Inspector' : 'Room & Lighting'}
            </h2>
            <p className="text-xs text-[#5F6168]">
              {selectedObject
                ? 'Drag in 3D or use arrow keys + R to rotate'
                : 'Select any 3D object to customize transform & finish'}
            </p>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto p-4">
            {selectedObject ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[#141518]">{selectedObject.name}</div>
                    <div className="text-xs text-[#5F6168]">
                      {selectedObject.category} ·{' '}
                      {selectedObject.isEstimated ? 'AI Estimated' : 'Catalog Model'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={handleDuplicateSelected}
                      aria-label="Duplicate selected object"
                      className="rounded border border-[#E5E3DD] p-1.5 text-[#5F6168] hover:bg-[#F3F2EE] hover:text-[#141518]"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteObject(selectedObject.id)}
                      aria-label="Delete selected object"
                      className="rounded border border-[#E5E3DD] p-1.5 text-[#DC2626] hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Dimensions Summary */}
                <div className="rounded-md bg-[#F7F6F3] p-2.5 text-xs">
                  <div className="text-[#5F6168]">Footprint (W × D × H)</div>
                  <div className="mt-1 font-mono font-medium text-[#141518] tabular-nums">
                    {(selectedObject.dimensions.width * selectedObject.scale[0]).toFixed(2)}m ×{' '}
                    {(selectedObject.dimensions.depth * selectedObject.scale[2]).toFixed(2)}m ×{' '}
                    {(selectedObject.dimensions.height * selectedObject.scale[1]).toFixed(2)}m
                  </div>
                </div>

                {/* Position Controls */}
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-[#141518]">Position (Meters)</div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs text-[#5F6168]">
                      X Axis
                      <input
                        type="number"
                        step="0.1"
                        value={selectedObject.position[0]}
                        onChange={(e) =>
                          updateSelectedObject({
                            position: [
                              Number(e.target.value) || 0,
                              selectedObject.position[1],
                              selectedObject.position[2],
                            ],
                          })
                        }
                        className="mt-1 w-full rounded border border-[#E5E3DD] px-2 py-1.5 font-mono text-xs text-[#141518] tabular-nums"
                      />
                    </label>
                    <label className="text-xs text-[#5F6168]">
                      Z Axis
                      <input
                        type="number"
                        step="0.1"
                        value={selectedObject.position[2]}
                        onChange={(e) =>
                          updateSelectedObject({
                            position: [
                              selectedObject.position[0],
                              selectedObject.position[1],
                              Number(e.target.value) || 0,
                            ],
                          })
                        }
                        className="mt-1 w-full rounded border border-[#E5E3DD] px-2 py-1.5 font-mono text-xs text-[#141518] tabular-nums"
                      />
                    </label>
                  </div>
                </div>

                {/* Rotation Control */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#141518]">Rotation Y</span>
                    <span className="font-mono text-[#5F6168] tabular-nums">
                      {selectedObject.rotationY}°
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={345}
                      step={15}
                      aria-label="Object rotation angle"
                      value={selectedObject.rotationY}
                      onChange={(e) => updateSelectedObject({ rotationY: Number(e.target.value) })}
                      className="flex-1 accent-[#1E3A5F]"
                    />
                    <button
                      type="button"
                      onClick={() => handleRotateObject(selectedObject.id, 45)}
                      aria-label="Rotate 45 degrees"
                      className="rounded border border-[#E5E3DD] p-1.5 text-[#141518] hover:bg-[#F3F2EE]"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Uniform Scale Control */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#141518]">Scale</span>
                    <span className="font-mono text-[#5F6168] tabular-nums">
                      {Math.round(selectedObject.scale[0] * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.6}
                    max={1.6}
                    step={0.05}
                    aria-label="Object scale"
                    value={selectedObject.scale[0]}
                    onChange={(e) => {
                      const s = Number(e.target.value);
                      updateSelectedObject({ scale: [s, s, s] });
                    }}
                    className="w-full accent-[#1E3A5F]"
                  />
                </div>

                {/* Material Selector */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-[#141518]">
                    Surface Material
                    <select
                      value={selectedObject.material}
                      onChange={(e) =>
                        updateSelectedObject({ material: e.target.value as SurfaceMaterialType })
                      }
                      className="mt-1.5 w-full rounded-md border border-[#E5E3DD] bg-white px-2.5 py-1.5 text-xs font-normal text-[#141518]"
                    >
                      {ALLOWED_MATERIALS.map((mat) => (
                        <option key={mat} value={mat}>
                          {mat.charAt(0).toUpperCase() + mat.slice(1)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {/* Color Customization */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#141518]">Primary Color</span>
                    <span className="font-mono text-[11px] text-[#5F6168]">
                      {selectedObject.color}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {COLOR_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => updateSelectedObject({ color: hex })}
                        aria-label={`Set color ${hex}`}
                        className={`h-6 w-6 rounded-sm border transition-transform ${
                          selectedObject.color.toLowerCase() === hex.toLowerCase()
                            ? 'scale-110 border-[#1E3A5F] ring-2 ring-[#1E3A5F]/30'
                            : 'border-black/15'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                    <input
                      type="color"
                      aria-label="Custom hex color"
                      value={selectedObject.color}
                      onChange={(e) => updateSelectedObject({ color: e.target.value })}
                      className="h-6 w-7 cursor-pointer rounded border border-[#E5E3DD] bg-white p-0.5"
                    />
                  </div>
                </div>

                {/* 3D-to-Procurement: Shop Real Products (Fit & Budget) */}
                <div className="space-y-2.5 border-t border-[#E5E3DD] pt-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#141518]">
                      Shop Real Products
                    </span>
                    {selectedObject.estimatedCostInr && (
                      <span className="font-mono text-[11px] text-[#5F6168] tabular-nums">
                        Est. {formatInr(selectedObject.estimatedCostInr)}
                      </span>
                    )}
                  </div>

                  {selectedObject.linkedProduct && (
                    <div className="rounded-md border border-[#A7F3D0] bg-[#ECFDF5] p-2.5 text-[11px]">
                      <div className="font-semibold text-[#065F46]">
                        Linked: {selectedObject.linkedProduct.brand}{' '}
                        {selectedObject.linkedProduct.modelNumber}
                      </div>
                      <div className="mt-0.5 font-mono text-[#047857] tabular-nums">
                        {selectedObject.linkedProduct.priceInr > 0
                          ? formatInr(selectedObject.linkedProduct.priceInr)
                          : 'Quote required'}{' '}
                        · {selectedObject.linkedProduct.retailer}
                      </div>
                      <div className="mt-1 text-[10px] text-[#065F46]/90">
                        Approximate 3D representation — not official manufacturer CAD.
                      </div>
                      {selectedObject.linkedProduct.sourceUrl && (
                        <a
                          href={selectedObject.linkedProduct.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex items-center gap-1 font-medium text-[#1E3A5F] hover:underline"
                        >
                          View Retailer Listing <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={shoppingLoading}
                    onClick={handleShopSelectedObject}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[#1E3A5F] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#162C49] disabled:opacity-60"
                  >
                    {shoppingLoading ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Searching Indian Retailers...
                      </>
                    ) : (
                      <>
                        <ShoppingBag className="h-3.5 w-3.5" />
                        Shop Real Products (Fit & Budget)
                      </>
                    )}
                  </button>

                  {shoppingError && (
                    <p className="rounded bg-[#FEF2F2] p-2 text-[11px] text-[#B91C1C]">
                      {shoppingError}
                    </p>
                  )}

                  {shoppingMatches.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[10px] text-[#5F6168]">
                        Matches sized for this 3D footprint in {project.location}:
                      </div>
                      {shoppingMatches.slice(0, 3).map((prod) => {
                        const cmp = compareRetailerOffers(prod.offers, false);
                        return (
                          <div
                            key={prod.id}
                            className="rounded-md border border-[#E5E3DD] bg-[#FAF9F6] p-2.5 text-[11px]"
                          >
                            <div className="font-semibold text-[#141518]">{prod.name}</div>
                            <div className="mt-0.5 flex items-center justify-between font-mono text-[10px] text-[#5F6168]">
                              <span>{prod.modelNumber}</span>
                              <span className="font-semibold text-[#141518] tabular-nums">
                                {cmp.lowestPriceInr > 0
                                  ? formatInr(cmp.lowestPriceInr)
                                  : 'Check retailer'}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleApplyRealProductTo3D(prod)}
                              className="mt-2 w-full rounded border border-[#1E3A5F] bg-white py-1 text-[11px] font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white"
                            >
                              Apply Approximate 3D & Add to Budget
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedObjectId(null);
                    setShoppingMatches([]);
                    setShoppingError(null);
                  }}
                  className="w-full rounded-md border border-[#E5E3DD] py-1.5 text-xs font-medium text-[#5F6168] hover:bg-[#F7F6F3] hover:text-[#141518]"
                >
                  Back to Room & Lighting
                </button>
              </>
            ) : (
              <>
                {/* Lighting Preset Selector */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#141518]">
                    <Sun className="h-3.5 w-3.5 text-[#B47B38]" />
                    Lighting Environment
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'morning', label: 'Morning Day' },
                        { id: 'golden', label: 'Golden Hour' },
                        { id: 'evening', label: 'Evening Gala' },
                        { id: 'studio', label: 'Studio Neutral' },
                      ] as const
                    ).map((lp) => (
                      <button
                        key={lp.id}
                        type="button"
                        onClick={() =>
                          commitChange(rooms, objects, {
                            ...sceneConfig,
                            lightingPreset: lp.id as LightingPreset,
                          })
                        }
                        className={`rounded-md border px-2.5 py-2 text-xs font-medium transition-colors ${
                          sceneConfig.lightingPreset === lp.id
                            ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                            : 'border-[#E5E3DD] bg-white text-[#141518] hover:bg-[#F7F6F3]'
                        }`}
                      >
                        {lp.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Ambient Intensity */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#141518]">Light Intensity</span>
                    <span className="font-mono text-[#5F6168] tabular-nums">
                      {Math.round(sceneConfig.ambientIntensity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.35}
                    max={1.3}
                    step={0.05}
                    aria-label="Scene ambient light intensity"
                    value={sceneConfig.ambientIntensity}
                    onChange={(e) =>
                      commitChange(rooms, objects, {
                        ...sceneConfig,
                        ambientIntensity: Number(e.target.value),
                      })
                    }
                    className="w-full accent-[#1E3A5F]"
                  />
                </div>

                {/* Active Room Wall & Flooring Finishes */}
                {focusedRoom && (
                  <div className="space-y-3 border-t border-[#E5E3DD] pt-4">
                    <div>
                      <div className="text-xs font-semibold text-[#141518]">
                        {focusedRoom.name} Finishes
                      </div>
                      <div className="font-mono text-[11px] text-[#5F6168] tabular-nums">
                        {metersToFeetLabel(focusedRoom.width)} × {metersToFeetLabel(focusedRoom.depth)}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-xs text-[#5F6168]">Wall Plaster Color</span>
                      <div className="flex flex-wrap gap-1.5">
                        {WALL_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => handleUpdateRoom(focusedRoom.id, { wallColor: hex })}
                            aria-label={`Set wall color ${hex}`}
                            className={`h-6 w-6 rounded-sm border ${
                              focusedRoom.wallColor.toLowerCase() === hex.toLowerCase()
                                ? 'border-[#1E3A5F] ring-2 ring-[#1E3A5F]/30'
                                : 'border-black/15'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>

                    <label className="block text-xs text-[#5F6168]">
                      Flooring Material
                      <select
                        value={focusedRoom.floorMaterial}
                        onChange={(e) =>
                          handleUpdateRoom(focusedRoom.id, {
                            floorMaterial: e.target.value as FloorMaterialType,
                          })
                        }
                        className="mt-1 w-full rounded-md border border-[#E5E3DD] bg-white px-2.5 py-1.5 text-xs text-[#141518]"
                      >
                        {FLOOR_MATERIALS.map((fm) => (
                          <option key={fm.id} value={fm.id}>
                            {fm.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}

                {/* Contextual AI Design Tips */}
                <div className="space-y-2 border-t border-[#E5E3DD] pt-4">
                  <div className="text-xs font-semibold text-[#141518]">AI Spatial Notes</div>
                  <div className="space-y-2">
                    {project.recommendations.slice(0, 2).map((rec) => (
                      <div key={rec.id} className="rounded-md bg-[#F7F6F3] p-2.5">
                        <div className="text-xs font-semibold text-[#141518]">{rec.title}</div>
                        <p className="mt-0.5 text-[11px] leading-snug text-[#5F6168]">{rec.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </aside>
      </div>

      {/* BOTTOM STUDIO TOOLBAR */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E3DD] bg-white px-4 py-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleUndo}
            disabled={history.past.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E3DD] px-2.5 py-1.5 text-xs font-medium text-[#141518] transition-colors hover:bg-[#F7F6F3] disabled:opacity-40 whitespace-nowrap"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Undo
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={history.future.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E3DD] px-2.5 py-1.5 text-xs font-medium text-[#141518] transition-colors hover:bg-[#F7F6F3] disabled:opacity-40 whitespace-nowrap"
          >
            <Redo2 className="h-3.5 w-3.5" />
            Redo
          </button>
          <button
            type="button"
            onClick={() => {
              onResetScene();
              showToast('Reset scene to project baseline');
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E3DD] px-2.5 py-1.5 text-xs font-medium text-[#141518] transition-colors hover:bg-[#F7F6F3] whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>

        <div className="hidden text-xs text-[#5F6168] md:block">
          Orbit: Drag · Pan: Right-Drag · Zoom: Scroll · Move Object: Drag or Arrow Keys · Rotate: R
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleScreenshot}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E3DD] px-2.5 py-1.5 text-xs font-medium text-[#141518] transition-colors hover:bg-[#F7F6F3] whitespace-nowrap"
          >
            <Camera className="h-3.5 w-3.5" />
            Screenshot
          </button>
          <button
            type="button"
            onClick={handleExportSceneJson}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E3DD] px-2.5 py-1.5 text-xs font-medium text-[#141518] transition-colors hover:bg-[#F7F6F3] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={handleSaveScene}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#162C49] whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5" />
            Save Scene
          </button>
        </div>
      </footer>
    </div>
  );
}
