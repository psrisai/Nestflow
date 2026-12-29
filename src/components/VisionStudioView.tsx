import { useState, type ChangeEvent } from 'react';
import {
  ArrowRight,
  Box,
  Image as ImageIcon,
  Layers,
  Loader2,
  Palette,
  ScanEye,
  Upload,
} from 'lucide-react';
import { NESTFLOW_ASSETS } from '../data/assets';
import type {
  FloorPlanResult,
  Project,
  RoomSpec,
  SceneObject3D,
  VisionAnalysisResult,
  VisualConceptSpec,
} from '../types';
import { formatInr } from '../utils/calculations';
import { floorPlanTo3DScene, visionAnalysisTo3DScene } from '../utils/spatial';

interface VisionStudioViewProps {
  project: Project;
  initialTab?: 'image' | 'floorplan' | 'concept';
  controlledTab?: 'image' | 'floorplan' | 'concept';
  embedded?: boolean;
  onApply3DSceneFromAI: (
    rooms: RoomSpec[],
    objects: SceneObject3D[],
    note: string,
    activityMessage: string
  ) => void;
  onAddVisualConcept: (concept: VisualConceptSpec) => void;
}

async function fetchImageUrlAsBase64(url: string): Promise<{ dataUrl: string; mimeType: string }> {
  const res = await fetch(url);
  const blob = await res.blob();
  const mimeType = blob.type || 'image/jpeg';
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve({ dataUrl: String(reader.result), mimeType });
    reader.onerror = () => reject(new Error('Failed to load sample image'));
    reader.readAsDataURL(blob);
  });
}

export function VisionStudioView({
  project,
  initialTab = 'image',
  controlledTab,
  embedded = false,
  onApply3DSceneFromAI,
  onAddVisualConcept,
}: VisionStudioViewProps) {
  const [internalTab, setInternalTab] = useState<'image' | 'floorplan' | 'concept'>(initialTab);
  const activeTab = controlledTab ?? internalTab;

  // Tab 1: Multimodal Image Reader + Image-to-3D
  const [imagePreview, setImagePreview] = useState<string>(NESTFLOW_ASSETS.residenceLivingBefore);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMime, setImageMime] = useState<string>('image/jpeg');
  const [focusMode, setFocusMode] = useState<'room' | 'venue' | 'decor' | 'furniture'>('room');
  const [imageNotes, setImageNotes] = useState('');
  const [analyzingImage, setAnalyzingImage] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [visionResult, setVisionResult] = useState<VisionAnalysisResult | null>(null);

  // Tab 2: Floor Plan Intelligence
  const [fpPreview, setFpPreview] = useState<string>(NESTFLOW_ASSETS.residenceFloorplanBlueprint);
  const [fpBase64, setFpBase64] = useState<string | null>(null);
  const [fpMime, setFpMime] = useState<string>('image/jpeg');
  const [analyzingFp, setAnalyzingFp] = useState(false);
  const [fpError, setFpError] = useState<string | null>(null);
  const [fpResult, setFpResult] = useState<FloorPlanResult | null>(null);

  // Tab 3: Visual Concept Studio & Before/After
  const [compareSplit, setCompareSplit] = useState<number>(52);
  const [conceptRoom, setConceptRoom] = useState<string>(project.rooms[0]?.name || 'Living Room');
  const [conceptTheme, setConceptTheme] = useState<string>('Festive Deccan Evening');
  const [conceptPrompt, setConceptPrompt] = useState<string>(
    'Warm brass lighting, deep emerald accents, fresh mogra jasmine floral accents, and calm travertine luxury for an intimate Hyderabad housewarming.'
  );
  const [generatingConcept, setGeneratingConcept] = useState(false);
  const [conceptError, setConceptError] = useState<string | null>(null);

  function handleFileChange(e: ChangeEvent<HTMLInputElement>, target: 'image' | 'floorplan') {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = String(reader.result);
      if (target === 'image') {
        setImagePreview(dataUrl);
        setImageBase64(dataUrl);
        setImageMime(file.type || 'image/jpeg');
        setImageError(null);
      } else {
        setFpPreview(dataUrl);
        setFpBase64(dataUrl);
        setFpMime(file.type || 'image/jpeg');
        setFpError(null);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleRunImageAnalysis() {
    setAnalyzingImage(true);
    setImageError(null);
    try {
      let payloadData = imageBase64;
      let payloadMime = imageMime;
      if (!payloadData) {
        const loaded = await fetchImageUrlAsBase64(imagePreview);
        payloadData = loaded.dataUrl;
        payloadMime = loaded.mimeType;
      }

      const res = await fetch('/api/gemini/analyze-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: payloadData,
          mimeType: payloadMime,
          focusMode,
          notes: imageNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Image analysis failed');
      setVisionResult(data as VisionAnalysisResult);
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Unable to analyze image');
    } finally {
      setAnalyzingImage(false);
    }
  }

  async function handleRunFloorPlanAnalysis() {
    setAnalyzingFp(true);
    setFpError(null);
    try {
      let payloadData = fpBase64;
      let payloadMime = fpMime;
      if (!payloadData) {
        const loaded = await fetchImageUrlAsBase64(fpPreview);
        payloadData = loaded.dataUrl;
        payloadMime = loaded.mimeType;
      }

      const res = await fetch('/api/gemini/analyze-floorplan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: payloadData,
          mimeType: payloadMime,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Floor plan analysis failed');
      setFpResult(data as FloorPlanResult);
    } catch (err) {
      setFpError(err instanceof Error ? err.message : 'Unable to analyze floor plan');
    } finally {
      setAnalyzingFp(false);
    }
  }

  function handlePushVisionTo3D() {
    if (!visionResult) return;
    const { rooms, objects } = visionAnalysisTo3DScene(visionResult);
    onApply3DSceneFromAI(
      rooms,
      objects,
      visionResult.measurementDisclaimer ||
        'Estimated single-image spatial layout — review and refine dimensions in 3D Studio.',
      `Generated 3D scene from Gemini image analysis (${objects.length} editable objects)`
    );
  }

  function handlePushFloorPlanTo3D() {
    if (!fpResult) return;
    const { rooms, objects } = floorPlanTo3DScene(fpResult);
    onApply3DSceneFromAI(
      rooms,
      objects,
      fpResult.measurementDisclaimer ||
        'Generated from floor plan interpretation — verify dimensions before execution.',
      `Generated ${rooms.length}-room 3D floor plan from Gemini Floor Plan Intelligence`
    );
  }

  async function handleGenerateConcept() {
    if (conceptPrompt.trim().length < 4) {
      setConceptError('Please enter a brief description of your desired design direction.');
      return;
    }
    setGeneratingConcept(true);
    setConceptError(null);
    try {
      const res = await fetch('/api/gemini/visual-concept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomName: conceptRoom,
          theme: conceptTheme,
          prompt: conceptPrompt,
          budgetInr: Math.round(project.totalBudgetInr * 0.25),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate visual concept');
      const spec: VisualConceptSpec = {
        id: `concept-${Date.now()}`,
        title: data.title || `${conceptTheme} — ${conceptRoom}`,
        theme: conceptTheme,
        roomName: conceptRoom,
        narrative: data.narrative || '',
        palette: Array.isArray(data.palette) ? data.palette : [],
        materials: Array.isArray(data.materials) ? data.materials : [],
        lightingRecipe: data.lightingRecipe || '',
        keyInterventions: Array.isArray(data.keyInterventions) ? data.keyInterventions : [],
        estimatedExecutionInr: Number(data.estimatedExecutionInr) || 180000,
        createdAt: new Date().toISOString(),
      };
      onAddVisualConcept(spec);
    } catch (err) {
      setConceptError(err instanceof Error ? err.message : 'Unable to generate concept');
    } finally {
      setGeneratingConcept(false);
    }
  }

  return (
    <div className={`mx-auto max-w-[1360px] space-y-6 ${embedded ? 'p-5 lg:p-6' : 'p-6 lg:p-8'}`}>
      {/* Standalone Header & Mode Switcher (hidden when embedded in Spatial Studio) */}
      {!embedded && (
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E3DD] pb-5">
          <div>
            <h1 className="font-display text-2xl font-semibold text-[#141518]">
              Multimodal Vision & Concept Studio
            </h1>
            <p className="mt-1 text-sm text-[#5F6168]">
              Analyze real photographs and floor plans with Gemini, review estimated measurements, and
              convert directly into editable 3D scenes.
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-md border border-[#E5E3DD] bg-white p-1">
            {(
              [
                { id: 'image', label: 'Image Reader & 3D', icon: ScanEye },
                { id: 'floorplan', label: 'Floor Plan AI', icon: Layers },
                { id: 'concept', label: 'Visual Concepts', icon: Palette },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInternalTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    activeTab === tab.id
                      ? 'bg-[#1E3A5F] text-white'
                      : 'text-[#5F6168] hover:text-[#141518]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 1: MULTIMODAL IMAGE READER & IMAGE-TO-3D */}
      {activeTab === 'image' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-lg border border-[#E5E3DD] bg-white p-5 lg:col-span-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#141518]">
                Source Space Photograph
              </h2>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#E5E3DD] bg-[#F7F6F3] px-3 py-1.5 text-xs font-medium text-[#141518] hover:bg-[#ECEAE3]">
                <Upload className="h-3.5 w-3.5" />
                Upload Photo
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => handleFileChange(e, 'image')}
                  className="hidden"
                />
              </label>
            </div>

            <div className="aspect-16/10 overflow-hidden rounded-md border border-[#E5E3DD] bg-[#EFECE6]">
              <img
                src={imagePreview}
                alt="Selected interior or venue photograph for Gemini multimodal analysis"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[#5F6168]">Quick Demonstration Samples</div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'Residence 1802 Living', url: NESTFLOW_ASSETS.residenceLivingBefore },
                  { label: 'Dining & Kitchen', url: NESTFLOW_ASSETS.residenceDiningView },
                  { label: 'Master Suite', url: NESTFLOW_ASSETS.residenceMasterSuite },
                  { label: 'Hyderabad Event Pavilion', url: NESTFLOW_ASSETS.hyderabadEventPavilion },
                ].map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => {
                      setImagePreview(sample.url);
                      setImageBase64(null);
                      setVisionResult(null);
                    }}
                    className={`rounded border px-2.5 py-1 text-xs transition-colors ${
                      imagePreview === sample.url
                        ? 'border-[#1E3A5F] bg-[#1E3A5F]/5 font-medium text-[#1E3A5F]'
                        : 'border-[#E5E3DD] text-[#5F6168] hover:text-[#141518]'
                    }`}
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-[#141518]">
                Analysis Focus
                <select
                  value={focusMode}
                  onChange={(e) => setFocusMode(e.target.value as typeof focusMode)}
                  className="mt-1 w-full rounded-md border border-[#E5E3DD] bg-white px-2.5 py-2 text-xs font-normal"
                >
                  <option value="room">Residential Room</option>
                  <option value="venue">Event Venue / Hall</option>
                  <option value="decor">Stage & Decoration</option>
                  <option value="furniture">Furniture & Lighting</option>
                </select>
              </label>

              <label className="text-xs font-medium text-[#141518]">
                Optional Context
                <input
                  type="text"
                  value={imageNotes}
                  onChange={(e) => setImageNotes(e.target.value)}
                  placeholder="e.g. East-facing living room"
                  className="mt-1 w-full rounded-md border border-[#E5E3DD] px-2.5 py-2 text-xs font-normal"
                />
              </label>
            </div>

            <button
              type="button"
              onClick={handleRunImageAnalysis}
              disabled={analyzingImage}
              className="flex w-full items-center justify-center gap-2 rounded-md bg-[#1E3A5F] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#162C49] disabled:opacity-60"
            >
              {analyzingImage ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Running Gemini Multimodal Spatial Analysis...
                </>
              ) : (
                <>
                  <ScanEye className="h-4 w-4" />
                  Analyze Space with Gemini
                </>
              )}
            </button>

            {imageError && (
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-[#DC2626]">
                {imageError}
              </div>
            )}
          </div>

          {/* Structured Analysis & Editable Review Panel */}
          <div className="rounded-lg border border-[#E5E3DD] bg-white p-6 lg:col-span-7">
            {!visionResult ? (
              <div className="flex h-full min-h-[360px] flex-col items-center justify-center px-4 text-center">
                <ImageIcon className="h-9 w-9 text-[#9C978D]" />
                <h3 className="mt-3 font-display text-base font-semibold text-[#141518]">
                  Structured Spatial Understanding
                </h3>
                <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#5F6168]">
                  Upload any room or venue photo (or select a Residence 1802 sample) and run Gemini
                  analysis to extract an editable spatial model.
                </p>
                <div className="mt-6 grid w-full max-w-md grid-cols-1 gap-2.5 text-left sm:grid-cols-3">
                  <div className="rounded-md border border-[#E5E3DD] bg-[#F7F6F3] p-3">
                    <div className="text-[11px] font-semibold text-[#141518]">1. Objects & Layout</div>
                    <div className="mt-1 text-[11px] leading-snug text-[#5F6168]">
                      Detects seating, tables, lighting, and estimated X/Z placement.
                    </div>
                  </div>
                  <div className="rounded-md border border-[#E5E3DD] bg-[#F7F6F3] p-3">
                    <div className="text-[11px] font-semibold text-[#141518]">2. Palette & Materials</div>
                    <div className="mt-1 text-[11px] leading-snug text-[#5F6168]">
                      Extracts hex swatches, stone/wood finishes, and lighting direction.
                    </div>
                  </div>
                  <div className="rounded-md border border-[#E5E3DD] bg-[#F7F6F3] p-3">
                    <div className="text-[11px] font-semibold text-[#141518]">3. Editable 3D Sync</div>
                    <div className="mt-1 text-[11px] leading-snug text-[#5F6168]">
                      Review and correct estimates before loading into 3D Studio.
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E3DD] pb-4">
                  <div>
                    <div className="text-xs text-[#5F6168]">
                      {visionResult.spaceType} · {visionResult.architecturalStyle}
                    </div>
                    <h3 className="mt-0.5 font-display text-lg font-semibold text-[#141518]">
                      Gemini Spatial Interpretation
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={handlePushVisionTo3D}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#162C49] whitespace-nowrap"
                  >
                    <Box className="h-4 w-4" />
                    Generate Editable 3D Scene
                  </button>
                </div>

                <p className="text-sm leading-relaxed text-[#141518]">{visionResult.summary}</p>

                {/* Editable Estimated Dimensions */}
                <div className="rounded-md border border-[#E5E3DD] bg-[#F7F6F3] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#141518]">
                      Estimated Room Envelope (Editable before 3D generation)
                    </span>
                    <span className="text-[11px] text-[#5F6168]">
                      Confidence: {visionResult.estimatedRoomDimensions.confidence}
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-3">
                    {(
                      [
                        { key: 'widthMeters', label: 'Width (m)' },
                        { key: 'depthMeters', label: 'Depth (m)' },
                        { key: 'heightMeters', label: 'Height (m)' },
                      ] as const
                    ).map((dim) => (
                      <label key={dim.key} className="text-xs text-[#5F6168]">
                        {dim.label}
                        <input
                          type="number"
                          step="0.1"
                          value={visionResult.estimatedRoomDimensions[dim.key]}
                          onChange={(e) =>
                            setVisionResult({
                              ...visionResult,
                              estimatedRoomDimensions: {
                                ...visionResult.estimatedRoomDimensions,
                                [dim.key]: Number(e.target.value) || 3,
                              },
                            })
                          }
                          className="mt-1 w-full rounded border border-[#E5E3DD] bg-white px-2.5 py-1.5 font-mono text-xs text-[#141518] tabular-nums"
                        />
                      </label>
                    ))}
                  </div>
                  <p className="mt-2.5 text-[11px] text-[#5F6168]">
                    Note: {visionResult.measurementDisclaimer}
                  </p>
                </div>

                {/* Colors & Materials */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <div className="text-xs font-semibold text-[#141518]">Dominant Palette</div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {visionResult.dominantColors.map((c, i) => (
                        <div key={`${c.hex}-${i}`} className="flex items-center gap-1.5 text-xs">
                          <span
                            className="h-4 w-4 rounded-xs border border-black/15"
                            style={{ backgroundColor: c.hex }}
                          />
                          <span className="text-[#141518]">{c.name}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-[#141518]">Materials & Lighting</div>
                    <p className="mt-1 text-xs text-[#5F6168]">
                      {visionResult.materialsDetected.join(' · ')}
                    </p>
                    <p className="mt-1 text-xs text-[#5F6168]">{visionResult.lightingAssessment}</p>
                  </div>
                </div>

                {/* Detected Objects Table */}
                <div>
                  <div className="mb-2 text-xs font-semibold text-[#141518]">
                    Detected Objects ({visionResult.detectedObjects.length})
                  </div>
                  <div className="overflow-x-auto rounded-md border border-[#E5E3DD]">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#E5E3DD] bg-[#F7F6F3] text-[#5F6168]">
                        <tr>
                          <th className="px-3 py-2 font-medium">Object</th>
                          <th className="px-3 py-2 font-medium">3D Archetype</th>
                          <th className="px-3 py-2 font-medium">Material</th>
                          <th className="px-3 py-2 text-right font-medium">Est. Pos (X, Z)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E3DD]">
                        {visionResult.detectedObjects.map((obj, idx) => (
                          <tr key={`${obj.name}-${idx}`}>
                            <td className="px-3 py-2 font-medium text-[#141518]">{obj.name}</td>
                            <td className="px-3 py-2 text-[#5F6168]">
                              {obj.modelType.replace(/_/g, ' ')}
                            </td>
                            <td className="px-3 py-2 text-[#5F6168]">{obj.material}</td>
                            <td className="px-3 py-2 text-right font-mono text-[#5F6168] tabular-nums">
                              {obj.estimatedX.toFixed(1)}m, {obj.estimatedZ.toFixed(1)}m
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Design Opportunities */}
                <div>
                  <div className="text-xs font-semibold text-[#141518]">Design Opportunities</div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[#5F6168]">
                    {visionResult.designOpportunities.map((op, i) => (
                      <li key={i}>{op}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: FLOOR PLAN INTELLIGENCE */}
      {activeTab === 'floorplan' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-lg border border-[#E5E3DD] bg-white p-5 lg:col-span-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#141518]">
                Floor Plan Blueprint Input
              </h2>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#E5E3DD] bg-[#F7F6F3] px-3 py-1.5 text-xs font-medium text-[#141518] hover:bg-[#ECEAE3]">
                <Upload className="h-3.5 w-3.5" />
                Upload Plan
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => handleFileChange(e, 'floorplan')}
                  className="hidden"
                />
              </label>
            </div>

            <div className="aspect-4/3 overflow-hidden rounded-md border border-[#E5E3DD] bg-white">
              <img
                src={fpPreview}
                alt="Architectural floor plan blueprint ready for Gemini floor plan intelligence"
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain"
              />
            </div>

            <p className="text-xs text-[#5F6168]">
              Default sample loaded: Residence 1802 3BHK CAD Floor Plan. Upload any architectural
              drawing (PNG, JPG, WebP, or PDF) to detect rooms, doors, windows, circulation, and
              editable dimensions.
            </p>

            <button
              type="button"
              onClick={handleRunFloorPlanAnalysis}
              disabled={analyzingFp}
              className="flex w-full items-center justify-center gap-2 rounded-md bg-[#1E3A5F] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#162C49] disabled:opacity-60"
            >
              {analyzingFp ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Reading Floor Plan with Gemini...
                </>
              ) : (
                <>
                  <Layers className="h-4 w-4" />
                  Extract Rooms & Dimensions
                </>
              )}
            </button>

            {fpError && (
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-[#DC2626]">
                {fpError}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-[#E5E3DD] bg-white p-6 lg:col-span-7">
            {!fpResult ? (
              <div className="flex h-full min-h-[360px] flex-col items-center justify-center text-center">
                <Layers className="h-9 w-9 text-[#B4B0A6]" />
                <h3 className="mt-3 font-display text-base font-semibold text-[#141518]">
                  Editable Floor Plan Interpretation
                </h3>
                <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#5F6168]">
                  Gemini reads room boundaries, openings, circulation paths, and furniture layouts.
                  Review and adjust any dimension inline before generating the interactive 3D model.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E3DD] pb-4">
                  <div>
                    <div className="font-mono text-xs text-[#5F6168] tabular-nums">
                      Est. {Math.round(fpResult.totalEstimatedAreaSqFt).toLocaleString('en-IN')} sq
                      ft · {fpResult.rooms.length} Rooms Detected
                    </div>
                    <h3 className="mt-0.5 font-display text-lg font-semibold text-[#141518]">
                      Floor Plan Intelligence Result
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={handlePushFloorPlanTo3D}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#162C49] whitespace-nowrap"
                  >
                    <Box className="h-4 w-4" />
                    Build Multi-Room 3D Model
                  </button>
                </div>

                <p className="text-sm text-[#141518]">{fpResult.summary}</p>

                <div className="overflow-x-auto rounded-md border border-[#E5E3DD]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E5E3DD] bg-[#F7F6F3] text-[#5F6168]">
                      <tr>
                        <th className="px-3 py-2 font-medium">Room</th>
                        <th className="px-3 py-2 font-medium">Width (m)</th>
                        <th className="px-3 py-2 font-medium">Depth (m)</th>
                        <th className="px-3 py-2 text-right font-medium">Doors / Win</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E3DD]">
                      {fpResult.rooms.map((rm, idx) => (
                        <tr key={rm.id || idx}>
                          <td className="px-3 py-2 font-medium text-[#141518]">
                            {rm.name}
                            <div className="text-[11px] font-normal text-[#5F6168]">{rm.category}</div>
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="number"
                              step="0.1"
                              aria-label={`${rm.name} width in meters`}
                              value={rm.widthMeters}
                              onChange={(e) => {
                                const updated = fpResult.rooms.map((r, i) =>
                                  i === idx ? { ...r, widthMeters: Number(e.target.value) || 3 } : r
                                );
                                setFpResult({ ...fpResult, rooms: updated });
                              }}
                              className="w-20 rounded border border-[#E5E3DD] px-2 py-1 font-mono text-xs tabular-nums"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="number"
                              step="0.1"
                              aria-label={`${rm.name} depth in meters`}
                              value={rm.depthMeters}
                              onChange={(e) => {
                                const updated = fpResult.rooms.map((r, i) =>
                                  i === idx ? { ...r, depthMeters: Number(e.target.value) || 3 } : r
                                );
                                setFpResult({ ...fpResult, rooms: updated });
                              }}
                              className="w-20 rounded border border-[#E5E3DD] px-2 py-1 font-mono text-xs tabular-nums"
                            />
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-[#5F6168] tabular-nums">
                            {rm.doors}D / {rm.windows}W
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[#141518]">Circulation Paths</div>
                  <ul className="list-disc space-y-1 pl-4 text-xs text-[#5F6168]">
                    {fpResult.circulationNotes.map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                  </ul>
                  <p className="pt-1 text-[11px] text-[#5F6168]">{fpResult.measurementDisclaimer}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: AI VISUAL CONCEPT GENERATOR & BEFORE/AFTER COMPARISON */}
      {activeTab === 'concept' && (
        <div className="space-y-6">
          {/* Interactive Before & After Comparison */}
          <div className="rounded-lg border border-[#E5E3DD] bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-[#141518]">
                  Before & After Visual Concept Comparison
                </h2>
                <p className="text-xs text-[#5F6168]">
                  Residence 1802 Living Room — Daylight Architectural Minimalism vs. Festive Deccan
                  Evening Redesign (inspiration renders stay cleanly separate from the editable 3D
                  scene)
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs text-[#5F6168]">
                <span>Before</span>
                <input
                  type="range"
                  min={5}
                  max={95}
                  value={compareSplit}
                  aria-label="Before and after visual comparison slider"
                  onChange={(e) => setCompareSplit(Number(e.target.value))}
                  className="w-36 accent-[#1E3A5F]"
                />
                <span>After</span>
              </div>
            </div>

            <div className="relative mt-4 aspect-16/9 max-h-[460px] w-full overflow-hidden rounded-md border border-[#E5E3DD] bg-[#141518]">
              <img
                src={NESTFLOW_ASSETS.residenceLivingAfter}
                alt="Residence 1802 Living Room after festive evening redesign"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div
                className="absolute inset-0 overflow-hidden"
                style={{ clipPath: `inset(0 ${100 - compareSplit}% 0 0)` }}
              >
                <img
                  src={NESTFLOW_ASSETS.residenceLivingBefore}
                  alt="Residence 1802 Living Room before redesign in morning daylight"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
              <div
                className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-md"
                style={{ left: `${compareSplit}%` }}
              />
              <div className="pointer-events-none absolute bottom-3 left-3 rounded bg-black/70 px-2.5 py-1 text-xs font-medium text-white">
                Before · Morning Minimalism
              </div>
              <div className="pointer-events-none absolute right-3 bottom-3 rounded bg-black/70 px-2.5 py-1 text-xs font-medium text-white">
                After · Festive Evening Salon
              </div>
            </div>
          </div>

          {/* Gemini Concept Board Generator */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-4 rounded-lg border border-[#E5E3DD] bg-white p-5 lg:col-span-5">
              <h3 className="font-display text-base font-semibold text-[#141518]">
                Generate New Design Concept Board
              </h3>

              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs font-medium text-[#141518]">
                  Target Space
                  <select
                    value={conceptRoom}
                    onChange={(e) => setConceptRoom(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[#E5E3DD] bg-white px-2.5 py-2 text-xs font-normal"
                  >
                    {project.rooms.map((r) => (
                      <option key={r.id} value={r.name}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-xs font-medium text-[#141518]">
                  Style Direction
                  <select
                    value={conceptTheme}
                    onChange={(e) => setConceptTheme(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[#E5E3DD] bg-white px-2.5 py-2 text-xs font-normal"
                  >
                    <option value="Festive Deccan Evening">Festive Deccan Evening</option>
                    <option value="Contemporary Hyderabad Luxury">Contemporary Hyderabad Luxury</option>
                    <option value="Royal Heritage Mandap">Royal Heritage Mandap</option>
                    <option value="Warm Tropical Minimalism">Warm Tropical Minimalism</option>
                    <option value="Modern Corporate Salon">Modern Corporate Salon</option>
                  </select>
                </label>
              </div>

              <label className="block text-xs font-medium text-[#141518]">
                Design Brief
                <textarea
                  rows={4}
                  value={conceptPrompt}
                  onChange={(e) => setConceptPrompt(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[#E5E3DD] p-2.5 text-xs font-normal text-[#141518]"
                  placeholder="Describe colors, textures, floral accents, seating, or event mood..."
                />
              </label>

              <button
                type="button"
                onClick={handleGenerateConcept}
                disabled={generatingConcept}
                className="flex w-full items-center justify-center gap-2 rounded-md bg-[#1E3A5F] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-60"
              >
                {generatingConcept ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Generating Concept Board with Gemini...
                  </>
                ) : (
                  <>
                    <Palette className="h-4 w-4" />
                    Generate Concept Board
                    <ArrowRight className="h-3.5 w-3.5" />
                  </>
                )}
              </button>

              {conceptError && (
                <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-[#DC2626]">
                  {conceptError}
                </div>
              )}
            </div>

            <div className="space-y-4 lg:col-span-7">
              {project.concepts.length === 0 ? (
                <div className="rounded-lg border border-[#E5E3DD] bg-white p-8 text-center text-xs text-[#5F6168]">
                  No saved design concepts yet. Generate your first concept board on the left.
                </div>
              ) : (
                project.concepts.map((concept) => (
                  <article
                    key={concept.id}
                    className="rounded-lg border border-[#E5E3DD] bg-white p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-xs text-[#5F6168]">
                          {concept.roomName} · {concept.theme}
                        </div>
                        <h4 className="mt-0.5 font-display text-base font-semibold text-[#141518]">
                          {concept.title}
                        </h4>
                      </div>
                      <div className="font-mono text-xs font-semibold text-[#1E3A5F] tabular-nums">
                        Est. {formatInr(concept.estimatedExecutionInr)}
                      </div>
                    </div>

                    <p className="mt-2 text-xs leading-relaxed text-[#5F6168]">{concept.narrative}</p>

                    {/* Architectural Color Palette Bar */}
                    {concept.palette.length > 0 && (
                      <div className="mt-4 grid grid-cols-5 gap-2">
                        {concept.palette.slice(0, 5).map((sw, idx) => (
                          <div key={idx} className="space-y-1">
                            <div
                              className="h-10 w-full rounded-sm border border-black/10"
                              style={{ backgroundColor: sw.hex }}
                            />
                            <div className="truncate text-[11px] font-medium text-[#141518]">
                              {sw.name}
                            </div>
                            <div className="truncate text-[10px] text-[#5F6168]">{sw.role}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[#E5E3DD] pt-3 sm:grid-cols-2">
                      <div>
                        <div className="text-xs font-semibold text-[#141518]">Lighting Recipe</div>
                        <p className="mt-1 text-xs text-[#5F6168]">{concept.lightingRecipe}</p>
                        <div className="mt-2 text-xs font-semibold text-[#141518]">Materials</div>
                        <p className="mt-0.5 text-xs text-[#5F6168]">
                          {concept.materials.join(' · ')}
                        </p>
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-[#141518]">
                          Key Interventions
                        </div>
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-[#5F6168]">
                          {concept.keyInterventions.map((step, i) => (
                            <li key={i}>{step}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </article>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
