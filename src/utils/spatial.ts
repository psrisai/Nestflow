import type {
  FloorPlanResult,
  FurnitureModelType,
  RoomSpec,
  SceneObject3D,
  SeatingTable,
  SurfaceMaterialType,
  VisionAnalysisResult,
} from '../types';

export const ALLOWED_MODELS: readonly FurnitureModelType[] = [
  'sectional_sofa',
  'armchair',
  'coffee_table',
  'dining_table',
  'king_bed',
  'kitchen_island',
  'wardrobe',
  'tv_console',
  'vanity',
  'planter',
  'rug',
  'chandelier',
  'floor_lamp',
  'wedding_stage',
  'banquet_table',
  'floral_arch',
  'balcony_lounge',
];

export const ALLOWED_MATERIALS: readonly SurfaceMaterialType[] = [
  'linen',
  'velvet',
  'teak',
  'walnut',
  'marble',
  'brass',
  'plaster',
  'glass',
];

export function metersToFeetLabel(meters: number): string {
  const feet = meters * 3.28084;
  return `${feet.toFixed(1)} ft (${meters.toFixed(1)} m)`;
}

export function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function sanitizeHexColor(hex: unknown, fallback: string): string {
  if (typeof hex !== 'string') return fallback;
  const trimmed = hex.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

export function getDefaultDimensionsForModel(
  modelType: FurnitureModelType
): { width: number; depth: number; height: number } {
  switch (modelType) {
    case 'sectional_sofa':
      return { width: 2.8, depth: 1.7, height: 0.85 };
    case 'armchair':
      return { width: 0.9, depth: 0.9, height: 0.85 };
    case 'coffee_table':
      return { width: 1.3, depth: 0.8, height: 0.42 };
    case 'dining_table':
      return { width: 2.2, depth: 1.1, height: 0.76 };
    case 'king_bed':
      return { width: 2.2, depth: 2.3, height: 1.15 };
    case 'kitchen_island':
      return { width: 2.6, depth: 1.0, height: 0.92 };
    case 'wardrobe':
      return { width: 2.0, depth: 0.65, height: 2.35 };
    case 'tv_console':
      return { width: 2.2, depth: 0.48, height: 0.55 };
    case 'vanity':
      return { width: 1.4, depth: 0.55, height: 0.85 };
    case 'planter':
      return { width: 0.65, depth: 0.65, height: 1.55 };
    case 'rug':
      return { width: 3.2, depth: 2.3, height: 0.03 };
    case 'chandelier':
      return { width: 1.1, depth: 1.1, height: 0.75 };
    case 'floor_lamp':
      return { width: 0.45, depth: 0.45, height: 1.7 };
    case 'wedding_stage':
      return { width: 4.8, depth: 2.8, height: 2.9 };
    case 'banquet_table':
      return { width: 2.2, depth: 2.2, height: 0.78 };
    case 'floral_arch':
      return { width: 2.6, depth: 0.7, height: 2.65 };
    case 'balcony_lounge':
      return { width: 2.1, depth: 1.1, height: 0.8 };
  }
}

/**
 * Validates and converts a Gemini Multimodal Image Analysis result into editable 3D Room + Objects.
 */
export function visionAnalysisTo3DScene(analysis: VisionAnalysisResult): {
  rooms: RoomSpec[];
  objects: SceneObject3D[];
} {
  const width = clampNumber(analysis.estimatedRoomDimensions?.widthMeters, 3.0, 22.0, 6.4);
  const depth = clampNumber(analysis.estimatedRoomDimensions?.depthMeters, 3.0, 22.0, 5.2);
  const height = clampNumber(analysis.estimatedRoomDimensions?.heightMeters, 2.5, 6.0, 3.1);

  const wallHex = sanitizeHexColor(analysis.dominantColors?.[0]?.hex, '#EFECE6');
  const roomId = 'ai-room-1';

  const room: RoomSpec = {
    id: roomId,
    name: analysis.spaceType ? `${analysis.spaceType} (AI Estimated)` : 'AI Analyzed Space',
    category: /bed/i.test(analysis.spaceType)
      ? 'Bedroom'
      : /din/i.test(analysis.spaceType)
      ? 'Dining'
      : /kitchen/i.test(analysis.spaceType)
      ? 'Kitchen'
      : /hall|wedding|venue|banquet/i.test(analysis.spaceType)
      ? 'Hall'
      : 'Living',
    width,
    depth,
    height,
    offsetX: 0,
    offsetZ: 0,
    wallColor: wallHex,
    floorMaterial: /marble|stone|tile/i.test(analysis.materialsDetected.join(' '))
      ? 'travertine'
      : 'teak',
    floorColor: '#E4DDD0',
    openings: [
      { id: 'ai-win-1', type: 'window', wall: 'north', offset: 0, width: Math.min(3.2, width * 0.45), height: 1.8 },
      { id: 'ai-door-1', type: 'door', wall: 'west', offset: -0.2, width: 1.0, height: 2.15 },
    ],
    isEstimated: true,
  };

  const halfW = width / 2 - 0.65;
  const halfD = depth / 2 - 0.65;

  const objects: SceneObject3D[] = (analysis.detectedObjects ?? []).slice(0, 24).map((obj, idx) => {
    const modelType: FurnitureModelType = ALLOWED_MODELS.includes(obj.modelType)
      ? obj.modelType
      : 'armchair';
    const material: SurfaceMaterialType = ALLOWED_MATERIALS.includes(obj.material)
      ? obj.material
      : 'linen';
    const defaults = getDefaultDimensionsForModel(modelType);
    const x = clampNumber(obj.estimatedX, -halfW, halfW, (idx % 3 - 1) * 1.4);
    const z = clampNumber(obj.estimatedZ, -halfD, halfD, Math.floor(idx / 3) * 1.2 - 1);
    const y = modelType === 'chandelier' ? height - 0.8 : 0;

    return {
      id: `ai-obj-${idx + 1}`,
      name: obj.name?.trim() || `Detected Item ${idx + 1}`,
      modelType,
      category: obj.category || 'Living',
      roomId,
      position: [Number(x.toFixed(2)), Number(y.toFixed(2)), Number(z.toFixed(2))],
      rotationY: 0,
      scale: [1, 1, 1],
      dimensions: {
        width: clampNumber(obj.widthMeters, 0.35, 6.0, defaults.width),
        depth: clampNumber(obj.depthMeters, 0.35, 6.0, defaults.depth),
        height: clampNumber(obj.heightMeters, 0.02, 4.0, defaults.height),
      },
      color: sanitizeHexColor(obj.colorHex, '#D9D2C5'),
      accentColor: '#B47B38',
      material,
      isEstimated: true,
    };
  });

  return { rooms: [room], objects };
}

/**
 * Converts an editable Floor Plan Intelligence interpretation into a multi-room interactive 3D scene.
 */
export function floorPlanTo3DScene(plan: FloorPlanResult): {
  rooms: RoomSpec[];
  objects: SceneObject3D[];
} {
  const rooms: RoomSpec[] = [];
  const objects: SceneObject3D[] = [];

  (plan.rooms ?? []).slice(0, 12).forEach((r, idx) => {
    const width = clampNumber(r.widthMeters, 2.2, 16, 4.5);
    const depth = clampNumber(r.depthMeters, 2.2, 16, 4.0);
    const offsetX = clampNumber(r.offsetX, -20, 20, (idx % 3) * 5.2 - 5.2);
    const offsetZ = clampNumber(r.offsetZ, -20, 20, Math.floor(idx / 3) * 4.8 - 2.4);
    const roomId = r.id || `fp-room-${idx + 1}`;

    const openings: RoomSpec['openings'] = [];
    if ((r.windows ?? 1) > 0) {
      openings.push({
        id: `${roomId}-w1`,
        type: 'window',
        wall: 'north',
        offset: 0,
        width: Math.min(2.4, width * 0.45),
        height: 1.6,
      });
    }
    if ((r.doors ?? 1) > 0) {
      openings.push({
        id: `${roomId}-d1`,
        type: 'door',
        wall: 'south',
        offset: 0.15,
        width: 0.95,
        height: 2.1,
      });
    }

    rooms.push({
      id: roomId,
      name: r.name || `Room ${idx + 1}`,
      category: r.category || 'Living',
      width,
      depth,
      height: 3.05,
      offsetX,
      offsetZ,
      wallColor: r.category === 'Bedroom' ? '#ECE8E1' : '#F3F1EC',
      floorMaterial:
        r.category === 'Bedroom'
          ? 'teak'
          : r.category === 'Balcony'
          ? 'concrete'
          : r.category === 'Bathroom'
          ? 'terrazzo'
          : 'travertine',
      floorColor: r.category === 'Bedroom' ? '#C7A987' : '#E6DFD3',
      openings,
      isEstimated: true,
    });

    const suggested = (r.suggestedFurniture ?? []).filter((m) => ALLOWED_MODELS.includes(m));
    suggested.slice(0, 4).forEach((modelType, fIdx) => {
      const dims = getDefaultDimensionsForModel(modelType);
      const localX = fIdx === 0 ? 0 : fIdx % 2 === 1 ? -width * 0.22 : width * 0.22;
      const localZ = fIdx === 0 ? 0 : fIdx < 2 ? depth * 0.18 : -depth * 0.18;
      objects.push({
        id: `${roomId}-obj-${fIdx + 1}`,
        name: `${r.name} ${modelType.replace(/_/g, ' ')}`,
        modelType,
        category:
          r.category === 'Bedroom'
            ? 'Bedroom'
            : r.category === 'Dining'
            ? 'Dining'
            : r.category === 'Kitchen' || r.category === 'Bathroom'
            ? 'Kitchen & Bath'
            : 'Living',
        roomId,
        position: [
          Number((offsetX + localX).toFixed(2)),
          modelType === 'chandelier' ? 2.3 : 0,
          Number((offsetZ + localZ).toFixed(2)),
        ],
        rotationY: 0,
        scale: [1, 1, 1],
        dimensions: dims,
        color: modelType === 'king_bed' ? '#E8E3DA' : modelType === 'planter' ? '#4C6B4B' : '#D8D1C4',
        accentColor: '#B47B38',
        material: modelType === 'dining_table' || modelType === 'coffee_table' ? 'marble' : 'linen',
        isEstimated: true,
      });
    });
  });

  return { rooms, objects };
}

/**
 * Syncs Seating Planner tables into 3D banquet tables inside the primary hall/living room.
 */
export function seatingTablesTo3DObjects(
  tables: SeatingTable[],
  targetRoom: RoomSpec,
  existingObjects: SceneObject3D[]
): SceneObject3D[] {
  const nonSeating = existingObjects.filter((o) => !o.id.startsWith('seating-sync-'));
  const usableW = Math.max(2.5, targetRoom.width - 1.6);
  const usableD = Math.max(2.5, targetRoom.depth - 1.6);

  const synced: SceneObject3D[] = tables.map((table) => {
    const normX = clampNumber(table.x, 10, 90, 50) / 100 - 0.5;
    const normZ = clampNumber(table.y, 10, 90, 50) / 100 - 0.5;
    const worldX = targetRoom.offsetX + normX * usableW;
    const worldZ = targetRoom.offsetZ + normZ * usableD;
    const modelType: FurnitureModelType =
      table.shape === 'rectangular' ? 'dining_table' : 'banquet_table';

    return {
      id: `seating-sync-${table.id}`,
      name: `${table.name} (${table.capacity} seats)`,
      modelType,
      category: 'Event & Decor',
      roomId: targetRoom.id,
      position: [Number(worldX.toFixed(2)), 0, Number(worldZ.toFixed(2))],
      rotationY: 0,
      scale: [0.85, 0.85, 0.85],
      dimensions: getDefaultDimensionsForModel(modelType),
      color: '#F5F1E8',
      accentColor: '#B47B38',
      material: 'linen',
      isEstimated: false,
    };
  });

  return [...nonSeating, ...synced];
}

export interface HistoryStack<T> {
  past: T[];
  present: T;
  future: T[];
}

export function pushHistory<T>(stack: HistoryStack<T>, next: T, maxDepth = 30): HistoryStack<T> {
  const past = [...stack.past, stack.present].slice(-maxDepth);
  return { past, present: next, future: [] };
}

export function undoHistory<T>(stack: HistoryStack<T>): HistoryStack<T> {
  if (stack.past.length === 0) return stack;
  const previous = stack.past[stack.past.length - 1];
  return {
    past: stack.past.slice(0, -1),
    present: previous,
    future: [stack.present, ...stack.future],
  };
}

export function redoHistory<T>(stack: HistoryStack<T>): HistoryStack<T> {
  if (stack.future.length === 0) return stack;
  const next = stack.future[0];
  return {
    past: [...stack.past, stack.present],
    present: next,
    future: stack.future.slice(1),
  };
}
