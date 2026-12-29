export type ProjectType =
  | 'Residential Interior Design'
  | 'Wedding'
  | 'Birthday'
  | 'Corporate Event'
  | 'Housewarming'
  | 'Engagement'
  | 'Reception'
  | 'Private Party'
  | 'Room Renovation'
  | 'Custom Spatial Design';

export type NavSection =
  | 'dashboard'
  | 'price_compare'
  | 'market'
  | 'spatial'
  | 'vendors'
  | 'budget'
  | 'guests'
  | 'timeline';

export type SpatialStudioTab = 'image' | 'floorplan' | 'concept' | 'studio3d';

export type LightingPreset = 'morning' | 'golden' | 'evening' | 'studio';

export type FloorMaterialType = 'travertine' | 'teak' | 'marble' | 'concrete' | 'terrazzo';

export type SurfaceMaterialType =
  | 'linen'
  | 'velvet'
  | 'teak'
  | 'walnut'
  | 'marble'
  | 'brass'
  | 'plaster'
  | 'glass';

export type FurnitureModelType =
  | 'sectional_sofa'
  | 'armchair'
  | 'coffee_table'
  | 'dining_table'
  | 'king_bed'
  | 'kitchen_island'
  | 'wardrobe'
  | 'tv_console'
  | 'vanity'
  | 'planter'
  | 'rug'
  | 'chandelier'
  | 'floor_lamp'
  | 'wedding_stage'
  | 'banquet_table'
  | 'floral_arch'
  | 'balcony_lounge';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: 'Homeowner' | 'Event Host' | 'Interior Architect' | 'Event Planner';
  city: string;
  currency: 'INR';
  preferredStyle: string;
}

export interface RoomOpening {
  id: string;
  type: 'door' | 'window';
  wall: 'north' | 'south' | 'east' | 'west';
  offset: number; // -0.5 to 0.5 normalized along wall
  width: number; // meters
  height: number; // meters
}

export interface RoomSpec {
  id: string;
  name: string;
  category:
    | 'Living'
    | 'Dining'
    | 'Bedroom'
    | 'Kitchen'
    | 'Bathroom'
    | 'Balcony'
    | 'Hall'
    | 'Courtyard';
  width: number; // meters (X)
  depth: number; // meters (Z)
  height: number; // meters (Y)
  offsetX: number; // center X in full floor plan
  offsetZ: number; // center Z in full floor plan
  wallColor: string;
  floorMaterial: FloorMaterialType;
  floorColor: string;
  openings: RoomOpening[];
  isEstimated?: boolean;
}

export interface SceneObject3D {
  id: string;
  name: string;
  modelType: FurnitureModelType;
  category: 'Living' | 'Dining' | 'Bedroom' | 'Kitchen & Bath' | 'Lighting' | 'Event & Decor';
  roomId: string;
  position: [number, number, number]; // world X, Y, Z in meters
  rotationY: number; // degrees
  scale: [number, number, number];
  dimensions: { width: number; depth: number; height: number }; // base meters
  color: string;
  accentColor: string;
  material: SurfaceMaterialType;
  estimatedCostInr?: number;
  isEstimated?: boolean;
  linkedProduct?: {
    productId: string;
    brand: string;
    modelNumber: string;
    retailer: string;
    priceInr: number;
    sourceUrl?: string;
    isApproximate3D: true;
  };
}

export interface SceneConfig {
  lightingPreset: LightingPreset;
  ambientIntensity: number;
  wallCutaway: boolean;
  showGrid: boolean;
  themeName: string;
  isFromAiImage?: boolean;
  measurementNote?: string;
  lastSavedAt: string;
}

export type VendorCategory =
  | 'Venue'
  | 'Catering'
  | 'Decoration'
  | 'Photography'
  | 'Furniture'
  | 'Lighting'
  | 'Entertainment'
  | 'Interior Design';

export interface GroundedSource {
  title: string;
  url: string;
}

export interface Vendor {
  id: string;
  name: string;
  category: VendorCategory;
  city: string;
  area: string;
  startingPriceInr: number;
  packageName: string;
  rating: number;
  capacityOrScope: string;
  services: string[];
  inclusions: string[];
  leadTime: string;
  isDemo: boolean;
  priceBasis: 'Estimated' | 'Manual Quote' | 'Web Listed';
  dataSource?: 'demo' | 'google_search';
  sourceUrl?: string;
  sourceTitle?: string;
  phoneOrContact?: string;
  priceNote?: string;
  fetchedAt?: string;
}

export interface ShortlistedVendor {
  vendorId: string;
  status: 'Shortlisted' | 'Quote Requested' | 'Negotiating' | 'Booked' | 'Declined';
  quotedAmountInr?: number;
  notes: string;
  updatedAt: string;
}

export interface BudgetItem {
  id: string;
  category: string;
  title: string;
  vendorName?: string;
  allocatedInr: number;
  estimatedInr: number;
  confirmedInr: number;
  status: 'Planned' | 'Quoted' | 'Confirmed' | 'Paid';
  notes?: string;
}

export interface Guest {
  id: string;
  name: string;
  group: 'Family' | 'Friends' | 'Colleagues' | 'VIP' | 'Vendors';
  rsvp: 'Confirmed' | 'Pending' | 'Declined';
  dietary: 'Vegetarian' | 'Non-Vegetarian' | 'Jain' | 'Vegan' | 'Gluten-Free';
  plusOnes: number;
  tableId?: string;
  phone?: string;
}

export interface SeatingTable {
  id: string;
  name: string;
  shape: 'round' | 'rectangular';
  capacity: number;
  x: number; // 2D canvas % 10..90
  y: number; // 2D canvas % 10..90
  zone: string;
}

export interface TaskItem {
  id: string;
  title: string;
  phase: 'Discovery' | 'Spatial Design' | 'Vendors & Quotes' | 'Procurement' | 'Execution';
  dueDate: string;
  priority: 'High' | 'Medium' | 'Low';
  completed: boolean;
  assignee: string;
}

export interface ActivityItem {
  id: string;
  timestamp: string;
  message: string;
  area: '3D Studio' | 'Budget' | 'Vendors' | 'Vision AI' | 'Guests' | 'Project' | 'Procurement';
}

export interface Collaborator {
  id: string;
  name: string;
  email: string;
  role: 'Owner' | 'Designer' | 'Co-Planner' | 'Viewer';
}

export interface VisionAnalysisResult {
  summary: string;
  spaceType: string;
  architecturalStyle: string;
  estimatedRoomDimensions: {
    widthMeters: number;
    depthMeters: number;
    heightMeters: number;
    confidence: 'Low' | 'Medium' | 'High';
  };
  dominantColors: Array<{ name: string; hex: string }>;
  materialsDetected: string[];
  lightingAssessment: string;
  detectedObjects: Array<{
    name: string;
    modelType: FurnitureModelType;
    category: SceneObject3D['category'];
    estimatedX: number;
    estimatedZ: number;
    widthMeters: number;
    depthMeters: number;
    heightMeters: number;
    colorHex: string;
    material: SurfaceMaterialType;
  }>;
  designOpportunities: string[];
  measurementDisclaimer: string;
}

export interface FloorPlanResult {
  summary: string;
  totalEstimatedAreaSqFt: number;
  circulationNotes: string[];
  rooms: Array<{
    id: string;
    name: string;
    category: RoomSpec['category'];
    widthMeters: number;
    depthMeters: number;
    offsetX: number;
    offsetZ: number;
    doors: number;
    windows: number;
    suggestedFurniture: FurnitureModelType[];
  }>;
  measurementDisclaimer: string;
}

export interface QuotationExtraction {
  vendorName: string;
  documentType: string;
  currency: string;
  subtotalInr: number;
  taxInr: number;
  totalInr: number;
  lineItems: Array<{
    description: string;
    quantity: string;
    amountInr: number;
  }>;
  inclusions: string[];
  exclusions: string[];
  savingsNotes: string[];
  sources?: GroundedSource[];
  isWebGrounded?: boolean;
  pricingDisclaimer?: string;
}

export interface BudgetOptimizationTier {
  tier: 'Economy' | 'Balanced' | 'Premium';
  totalEstimatedInr: number;
  savingsVsCurrentInr: number;
  summary: string;
  categoryAdjustments: Array<{
    category: string;
    recommendedInr: number;
    rationale: string;
  }>;
  substitutions: string[];
}

export interface VisualConceptSpec {
  id: string;
  title: string;
  theme: string;
  roomName: string;
  narrative: string;
  palette: Array<{ name: string; hex: string; role: string }>;
  materials: string[];
  lightingRecipe: string;
  keyInterventions: string[];
  estimatedExecutionInr: number;
  createdAt: string;
}

export interface RecommendationItem {
  id: string;
  title: string;
  category: 'Spatial' | 'Lighting' | 'Budget' | 'Decor' | 'Event Flow';
  impact: string;
  detail: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  suggestedAction?: {
    type: 'add_task' | 'add_object' | 'apply_lighting' | 'add_budget';
    label: string;
    payload: Record<string, unknown>;
  };
}

export interface Project {
  id: string;
  name: string;
  subtitle: string;
  type: ProjectType;
  location: string;
  currency: 'INR';
  targetDate: string;
  guestCount: number;
  areaSqFt: number;
  totalBudgetInr: number;
  stylePreference: string;
  notes: string;
  isDemoResidence?: boolean;
  archived?: boolean;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
  rooms: RoomSpec[];
  objects: SceneObject3D[];
  sceneConfig: SceneConfig;
  budgetItems: BudgetItem[];
  shortlistedVendors: ShortlistedVendor[];
  discoveredVendors?: Vendor[];
  guests: Guest[];
  seatingTables: SeatingTable[];
  tasks: TaskItem[];
  recommendations: RecommendationItem[];
  concepts: VisualConceptSpec[];
  collaborators: Collaborator[];
  activity: ActivityItem[];
  procurement?: ProjectProcurementState;
}

export type ResearchMode = 'quick' | 'deep' | 'agent';

export type PriceProvenanceLabel =
  | 'Verified retailer page'
  | 'Search result price'
  | 'Vendor quotation'
  | 'User-entered price'
  | 'AI estimate'
  | 'Demonstration data'
  | 'Price unavailable'
  | 'Verification required';

export type QuotationStatus =
  | 'Vendor discovered'
  | 'Price unavailable'
  | 'Quotation drafted'
  | 'Awaiting approval'
  | 'Quotation requested'
  | 'Awaiting response'
  | 'Quotation received'
  | 'Negotiation requested'
  | 'Revised quotation received'
  | 'Accepted'
  | 'Rejected'
  | 'Expired';

export type BudgetScenarioType =
  | 'Economy'
  | 'Balanced'
  | 'Premium'
  | 'Best Value'
  | 'Lowest Possible'
  | 'Preferred Brand'
  | 'Custom';

export interface RetailerOffer {
  id: string;
  retailer: string;
  channel: 'online' | 'offline' | 'brand_direct';
  listedPriceInr: number;
  unconditionalDiscountInr: number;
  conditionalOfferInr: number;
  conditionalOfferDetail?: string;
  deliveryFeeInr: number;
  installationFeeInr: number;
  estimatedTaxInr: number;
  availability: 'In Stock' | 'Limited Stock' | 'Out of Stock' | 'Check with Dealer' | 'Unknown';
  deliveryEstimate?: string;
  warranty?: string;
  provenance: PriceProvenanceLabel;
  sourceUrl?: string;
  sourceTitle?: string;
  retrievedAt: string;
  isFresh: boolean;
  verificationNote?: string;
}

export interface ResearchedProduct {
  id: string;
  name: string;
  brand: string;
  modelNumber: string;
  category: string;
  summary: string;
  keySpecs: string[];
  dimensionsCm?: { width: number; depth: number; height: number };
  pros: string[];
  cons: string[];
  reviewSummary: string;
  rating?: number;
  warrantySummary: string;
  recommendationTag?:
    | 'Best Overall'
    | 'Best Value'
    | 'Best Premium Within Budget'
    | 'Cheapest Acceptable Alternative';
  recommendationScore: number;
  offers: RetailerOffer[];
  sources: GroundedSource[];
  retrievedAt: string;
  isFresh: boolean;
}

export interface LocalDealerResult {
  id: string;
  name: string;
  category: string;
  address: string;
  city: string;
  area?: string;
  rating?: number;
  reviewCount?: number;
  reviewSnippets?: string[];
  phone?: string;
  websiteUrl?: string;
  mapsUrl?: string;
  hours?: string;
  notes?: string;
  retrievedAt: string;
}

export interface QuotationRequestRecord {
  id: string;
  vendorName: string;
  vendorEmail?: string;
  vendorWebsite?: string;
  vendorPhone?: string;
  productOrScope: string;
  modelNumber?: string;
  status: QuotationStatus;
  subject: string;
  body: string;
  disclosedMaxBudget: boolean;
  approvedAt?: string;
  requestedAt?: string;
  quotedPriceInr?: number;
  revisedPriceInr?: number;
  quotationExtraction?: QuotationExtraction;
  negotiationSubject?: string;
  negotiationBody?: string;
  notes?: string;
  updatedAt: string;
}

export interface PriceWatchPoint {
  timestamp: string;
  priceInr: number;
  retailer: string;
  provenance: PriceProvenanceLabel;
}

export interface PriceWatchItem {
  id: string;
  productName: string;
  brand: string;
  modelNumber: string;
  category: string;
  targetPriceInr: number;
  currentLowestInr: number;
  currentBestRetailer: string;
  sourceUrl?: string;
  provenance: PriceProvenanceLabel;
  lastCheckedAt: string;
  history: PriceWatchPoint[];
  alertTriggered: boolean;
}

export interface BudgetScenarioLine {
  category: string;
  itemName: string;
  brandOrVendor?: string;
  estimatedInr: number;
  provenance: PriceProvenanceLabel;
  isMandatory: boolean;
  isConfirmedLocked?: boolean;
  rationale: string;
}

export interface BudgetScenario {
  id: string;
  type: BudgetScenarioType;
  name: string;
  summary: string;
  lines: BudgetScenarioLine[];
  contingencyInr: number;
  generatedAt: string;
}

export interface BudgetConstraintConfig {
  totalBudgetInr: number;
  contingencyPercent: number;
  preferredBrands: string[];
  priorityCategories: string[];
  categoryCaps: Record<string, number>;
  preserveConfirmed: boolean;
}

export interface ProcurementStepLog {
  tool: string;
  label: string;
  status: 'completed' | 'partial' | 'failed';
  detail: string;
  timestamp: string;
}

export interface ProcurementChatTurn {
  id: string;
  role: 'user' | 'assistant';
  mode: ResearchMode;
  content: string;
  timestamp: string;
  steps?: ProcurementStepLog[];
  sources?: GroundedSource[];
  isFresh?: boolean;
}

export interface ProjectProcurementState {
  shortlistedProducts: ResearchedProduct[];
  recentProducts: ResearchedProduct[];
  localDealers: LocalDealerResult[];
  quotations: QuotationRequestRecord[];
  priceWatchlist: PriceWatchItem[];
  budgetScenarios: BudgetScenario[];
  chatHistory: ProcurementChatTurn[];
  lastUpdatedAt?: string;
}
