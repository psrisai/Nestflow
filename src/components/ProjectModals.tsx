import { useState, type FormEvent } from 'react';
import { Archive, Copy, Plus, RotateCcw, User, X } from 'lucide-react';
import { PROJECT_TYPES } from '../data/demoData';
import type { Project, ProjectType, UserProfile } from '../types';
import { formatInr } from '../utils/calculations';
import { getDefaultDimensionsForModel } from '../utils/spatial';

interface NewProjectModalProps {
  open: boolean;
  onClose: () => void;
  ownerId: string;
  onCreateProject: (project: Project) => void;
}

export function NewProjectModal({
  open,
  onClose,
  ownerId,
  onCreateProject,
}: NewProjectModalProps) {
  const [name, setName] = useState('');
  const [type, setType] = useState<ProjectType>('Residential Interior Design');
  const [location, setLocation] = useState('Jubilee Hills, Hyderabad');
  const [areaSqFt, setAreaSqFt] = useState(2400);
  const [guestCount, setGuestCount] = useState(60);
  const [budgetInr, setBudgetInr] = useState(1800000);
  const [targetDate, setTargetDate] = useState('2027-05-15');
  const [stylePreference, setStylePreference] = useState('Contemporary Indian Warm Minimalism');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter a project name.');
      return;
    }
    if (!Number.isFinite(budgetInr) || budgetInr < 10000) {
      setError('Enter a valid INR budget (minimum ₹10,000).');
      return;
    }
    setError(null);

    const isEvent = [
      'Wedding',
      'Birthday',
      'Corporate Event',
      'Engagement',
      'Reception',
      'Private Party',
    ].includes(type);

    const width = isEvent ? 11.0 : 6.2;
    const depth = isEvent ? 9.0 : 5.0;
    const roomId = `r-${Date.now()}`;
    const nowIso = new Date().toISOString();

    const newProject: Project = {
      id: `proj-${Date.now()}`,
      name: name.trim(),
      subtitle: `${type} — ${location.trim() || 'Hyderabad'}`,
      type,
      location: location.trim() || 'Hyderabad',
      currency: 'INR',
      targetDate: targetDate || '2027-06-01',
      guestCount: Math.max(0, guestCount),
      areaSqFt: Math.max(200, areaSqFt),
      totalBudgetInr: budgetInr,
      stylePreference: stylePreference.trim() || 'Contemporary Architectural',
      notes: `Created in NestFlow AI (${type}, ${areaSqFt} sq ft, ${guestCount} guests).`,
      ownerId,
      createdAt: nowIso,
      updatedAt: nowIso,
      rooms: [
        {
          id: roomId,
          name: isEvent ? 'Main Event Hall' : 'Primary Living Space',
          category: isEvent ? 'Hall' : 'Living',
          width,
          depth,
          height: isEvent ? 3.8 : 3.1,
          offsetX: 0,
          offsetZ: 0,
          wallColor: '#F2EFE9',
          floorMaterial: isEvent ? 'marble' : 'travertine',
          floorColor: '#E4DDD0',
          openings: [
            { id: `${roomId}-w`, type: 'window', wall: 'north', offset: 0, width: 2.8, height: 1.9 },
            { id: `${roomId}-d`, type: 'door', wall: 'west', offset: -0.2, width: 1.1, height: 2.2 },
          ],
        },
      ],
      objects: isEvent
        ? [
            {
              id: `obj-${Date.now()}-1`,
              name: 'Main Event Stage',
              modelType: 'wedding_stage',
              category: 'Event & Decor',
              roomId,
              position: [0, 0, -2.8],
              rotationY: 0,
              scale: [1, 1, 1],
              dimensions: getDefaultDimensionsForModel('wedding_stage'),
              color: '#F4EDE1',
              accentColor: '#C98A2E',
              material: 'linen',
            },
            {
              id: `obj-${Date.now()}-2`,
              name: 'Banquet Table 1',
              modelType: 'banquet_table',
              category: 'Event & Decor',
              roomId,
              position: [-2.4, 0, 1.4],
              rotationY: 0,
              scale: [0.95, 0.95, 0.95],
              dimensions: getDefaultDimensionsForModel('banquet_table'),
              color: '#F5F1E8',
              accentColor: '#B47B38',
              material: 'linen',
            },
            {
              id: `obj-${Date.now()}-3`,
              name: 'Banquet Table 2',
              modelType: 'banquet_table',
              category: 'Event & Decor',
              roomId,
              position: [2.4, 0, 1.4],
              rotationY: 0,
              scale: [0.95, 0.95, 0.95],
              dimensions: getDefaultDimensionsForModel('banquet_table'),
              color: '#F5F1E8',
              accentColor: '#B47B38',
              material: 'linen',
            },
          ]
        : [
            {
              id: `obj-${Date.now()}-1`,
              name: 'Linen Sectional Sofa',
              modelType: 'sectional_sofa',
              category: 'Living',
              roomId,
              position: [0, 0, 0.8],
              rotationY: 180,
              scale: [1, 1, 1],
              dimensions: getDefaultDimensionsForModel('sectional_sofa'),
              color: '#ECE6DA',
              accentColor: '#7A6351',
              material: 'linen',
            },
            {
              id: `obj-${Date.now()}-2`,
              name: 'Travertine Coffee Table',
              modelType: 'coffee_table',
              category: 'Living',
              roomId,
              position: [0, 0, -0.5],
              rotationY: 0,
              scale: [1, 1, 1],
              dimensions: getDefaultDimensionsForModel('coffee_table'),
              color: '#EFEAE0',
              accentColor: '#B47B38',
              material: 'marble',
            },
          ],
      sceneConfig: {
        lightingPreset: isEvent ? 'evening' : 'morning',
        ambientIntensity: 0.72,
        wallCutaway: true,
        showGrid: true,
        themeName: isEvent ? 'Festive Deccan Evening' : 'Modern Jubilee Hills',
        lastSavedAt: nowIso,
      },
      budgetItems: [
        {
          id: `bi-${Date.now()}-1`,
          category: isEvent ? 'Venue & Decor' : 'Interiors & Carpentry',
          title: isEvent ? 'Primary Venue & Stage Allocation' : 'Core Spatial & Carpentry Scope',
          allocatedInr: Math.round(budgetInr * 0.45),
          estimatedInr: Math.round(budgetInr * 0.42),
          confirmedInr: 0,
          status: 'Planned',
        },
        {
          id: `bi-${Date.now()}-2`,
          category: isEvent ? 'Catering & Hospitality' : 'Furniture & Lighting',
          title: isEvent ? `${guestCount}-Guest Hospitality Estimate` : 'Bespoke Furniture & Fixtures',
          allocatedInr: Math.round(budgetInr * 0.35),
          estimatedInr: Math.round(budgetInr * 0.34),
          confirmedInr: 0,
          status: 'Planned',
        },
        {
          id: `bi-${Date.now()}-3`,
          category: 'Contingency',
          title: 'Design Reserve (10%)',
          allocatedInr: Math.round(budgetInr * 0.1),
          estimatedInr: Math.round(budgetInr * 0.1),
          confirmedInr: 0,
          status: 'Planned',
        },
      ],
      shortlistedVendors: [],
      guests: [],
      seatingTables: isEvent
        ? [
            { id: `st-${Date.now()}-1`, name: 'Table 1', shape: 'round', capacity: 8, x: 30, y: 55, zone: 'Main Hall' },
            { id: `st-${Date.now()}-2`, name: 'Table 2', shape: 'round', capacity: 8, x: 70, y: 55, zone: 'Main Hall' },
          ]
        : [],
      tasks: [
        {
          id: `tk-${Date.now()}-1`,
          title: 'Upload floor plan or site photographs into Vision Studio',
          phase: 'Discovery',
          dueDate: targetDate,
          priority: 'High',
          completed: false,
          assignee: 'Project Owner',
        },
        {
          id: `tk-${Date.now()}-2`,
          title: 'Shortlist & compare 3 Hyderabad vendors',
          phase: 'Vendors & Quotes',
          dueDate: targetDate,
          priority: 'Medium',
          completed: false,
          assignee: 'Project Owner',
        },
      ],
      recommendations: [
        {
          id: `rec-${Date.now()}-1`,
          title: 'Start with a room photo or floor plan scan',
          category: 'Spatial',
          impact: 'Fast 3D Baseline',
          detail: 'Upload any reference layout in Vision Studio to automatically populate editable 3D geometry.',
        },
      ],
      concepts: [],
      collaborators: [
        { id: `col-${Date.now()}`, name: 'Project Owner', email: 'owner@nestflow.in', role: 'Owner' },
      ],
      activity: [
        { id: `act-${Date.now()}`, timestamp: 'Just now', message: `Created project "${name.trim()}"`, area: 'Project' },
      ],
    };

    onCreateProject(newProject);
    setName('');
    onClose();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create New Project"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
    >
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-lg border border-[#E5E3DD] bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-[#E5E3DD] pb-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#141518]">
              Create New NestFlow Project
            </h2>
            <p className="text-xs text-[#5F6168]">
              Configure spatial dimensions, event scope, and INR budget baseline
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded p-1.5 text-[#5F6168] hover:bg-[#F7F6F3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-[#141518] sm:col-span-2">
              Project Name *
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Villa 42 Housewarming or Madhapur Studio Redesign"
                className="mt-1 w-full rounded-md border border-[#E5E3DD] px-3 py-2 text-xs font-normal"
              />
            </label>

            <label className="text-xs font-medium text-[#141518]">
              Project Type
              <select
                value={type}
                onChange={(e) => setType(e.target.value as ProjectType)}
                className="mt-1 w-full rounded-md border border-[#E5E3DD] bg-white px-2.5 py-2 text-xs font-normal"
              >
                {PROJECT_TYPES.map((pt) => (
                  <option key={pt} value={pt}>
                    {pt}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs font-medium text-[#141518]">
              Location (India Default)
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#E5E3DD] px-3 py-2 text-xs font-normal"
              />
            </label>

            <label className="text-xs font-medium text-[#141518]">
              Budget (INR ₹)
              <input
                type="number"
                step={25000}
                value={budgetInr}
                onChange={(e) => setBudgetInr(Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-md border border-[#E5E3DD] px-3 py-2 font-mono text-xs font-normal tabular-nums"
              />
            </label>

            <label className="text-xs font-medium text-[#141518]">
              Area (sq ft)
              <input
                type="number"
                value={areaSqFt}
                onChange={(e) => setAreaSqFt(Number(e.target.value) || 1200)}
                className="mt-1 w-full rounded-md border border-[#E5E3DD] px-3 py-2 font-mono text-xs font-normal tabular-nums"
              />
            </label>

            <label className="text-xs font-medium text-[#141518]">
              Estimated Guests
              <input
                type="number"
                value={guestCount}
                onChange={(e) => setGuestCount(Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-md border border-[#E5E3DD] px-3 py-2 font-mono text-xs font-normal tabular-nums"
              />
            </label>

            <label className="text-xs font-medium text-[#141518]">
              Target Date
              <input
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#E5E3DD] px-3 py-2 text-xs font-normal"
              />
            </label>

            <label className="text-xs font-medium text-[#141518] sm:col-span-2">
              Design & Style Preferences
              <input
                type="text"
                value={stylePreference}
                onChange={(e) => setStylePreference(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#E5E3DD] px-3 py-2 text-xs font-normal"
              />
            </label>
          </div>

          {error && <p className="text-xs font-medium text-[#DC2626]">{error}</p>}

          <div className="flex justify-end gap-2 border-t border-[#E5E3DD] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-[#E5E3DD] px-4 py-2 text-xs font-medium text-[#5F6168] hover:bg-[#F7F6F3]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162C49]"
            >
              <Plus className="h-3.5 w-3.5" />
              Create Project Workspace
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface WorkspaceManagerModalProps {
  open: boolean;
  onClose: () => void;
  profiles: UserProfile[];
  activeUser: UserProfile;
  projects: Project[];
  activeProjectId: string;
  storageLabel: string;
  onSelectUser: (userId: string) => void;
  onSelectProject: (projectId: string) => void;
  onDuplicateProject: (projectId: string) => void;
  onToggleArchiveProject: (projectId: string) => void;
  onResetWorkspace: () => void;
}

export function WorkspaceManagerModal({
  open,
  onClose,
  profiles,
  activeUser,
  projects,
  activeProjectId,
  storageLabel,
  onSelectUser,
  onSelectProject,
  onDuplicateProject,
  onToggleArchiveProject,
  onResetWorkspace,
}: WorkspaceManagerModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="User Profile and Project Manager"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-[#E5E3DD] bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-[#E5E3DD] pb-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#141518]">
              Profile, Projects & Persistence
            </h2>
            <p className="text-xs text-[#5F6168]">
              Storage mode: <span className="font-medium text-[#141518]">{storageLabel}</span>{' '}
              (modular adapter ready for cloud migration)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close workspace manager"
            className="rounded p-1.5 text-[#5F6168] hover:bg-[#F7F6F3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* User Profiles (NF-01) */}
        <div className="mt-5">
          <h3 className="text-xs font-semibold text-[#141518]">Active User Profile</h3>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {profiles.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectUser(p.id)}
                className={`rounded-md border p-3 text-left transition-colors ${
                  activeUser.id === p.id
                    ? 'border-[#1E3A5F] bg-[#1E3A5F]/5'
                    : 'border-[#E5E3DD] hover:border-[#C5C0B4]'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#141518]">
                  <User className="h-3.5 w-3.5 text-[#1E3A5F]" />
                  {p.name}
                </div>
                <div className="mt-0.5 text-[11px] text-[#5F6168]">
                  {p.role} · {p.city}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Projects List (NF-23) */}
        <div className="mt-6">
          <h3 className="text-xs font-semibold text-[#141518]">
            Saved Projects ({projects.length})
          </h3>
          <div className="mt-2 divide-y divide-[#E5E3DD] rounded-md border border-[#E5E3DD]">
            {projects.map((proj) => (
              <div
                key={proj.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3 text-xs"
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectProject(proj.id);
                    onClose();
                  }}
                  className="text-left"
                >
                  <div className="font-semibold text-[#141518]">
                    {proj.name}
                    {proj.id === activeProjectId ? ' (Active)' : ''}
                    {proj.archived ? ' [Archived]' : ''}
                  </div>
                  <div className="text-[11px] text-[#5F6168]">
                    {proj.type} · {proj.location} · {formatInr(proj.totalBudgetInr)}
                  </div>
                </button>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onDuplicateProject(proj.id)}
                    aria-label={`Duplicate ${proj.name}`}
                    className="inline-flex items-center gap-1 rounded border border-[#E5E3DD] px-2 py-1 text-[11px] text-[#141518] hover:bg-[#F7F6F3]"
                  >
                    <Copy className="h-3 w-3" />
                    Duplicate
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleArchiveProject(proj.id)}
                    aria-label={`${proj.archived ? 'Restore' : 'Archive'} ${proj.name}`}
                    className="inline-flex items-center gap-1 rounded border border-[#E5E3DD] px-2 py-1 text-[11px] text-[#5F6168] hover:bg-[#F7F6F3]"
                  >
                    <Archive className="h-3 w-3" />
                    {proj.archived ? 'Restore' : 'Archive'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E3DD] pt-4">
          <button
            type="button"
            onClick={() => {
              onResetWorkspace();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E3DD] px-3 py-1.5 text-xs font-medium text-[#5F6168] hover:bg-[#F7F6F3]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restore Default Residence 1802 Demo
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-[#1E3A5F] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#162C49]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
