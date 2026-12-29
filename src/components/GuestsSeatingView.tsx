import { useMemo, useState, type FormEvent } from 'react';
import { Box, Plus, Trash2, Users } from 'lucide-react';
import type { Guest, Project, SeatingTable } from '../types';
import { computeGuestStats } from '../utils/calculations';

interface GuestsSeatingViewProps {
  project: Project;
  onUpdateGuests: (guests: Guest[], activityMsg?: string) => void;
  onUpdateTables: (tables: SeatingTable[], activityMsg?: string) => void;
  onSyncSeatingTo3D: () => void;
}

export function GuestsSeatingView({
  project,
  onUpdateGuests,
  onUpdateTables,
  onSyncSeatingTo3D,
}: GuestsSeatingViewProps) {
  const [rsvpFilter, setRsvpFilter] = useState<'All' | Guest['rsvp']>('All');
  const [dietFilter, setDietFilter] = useState<'All' | Guest['dietary']>('All');
  const [guestName, setGuestName] = useState('');
  const [guestGroup, setGuestGroup] = useState<Guest['group']>('Family');
  const [guestDiet, setGuestDiet] = useState<Guest['dietary']>('Vegetarian');
  const [guestPlusOnes, setGuestPlusOnes] = useState(1);
  const [guestError, setGuestError] = useState<string | null>(null);

  const [tableName, setTableName] = useState('');
  const [tableShape, setTableShape] = useState<SeatingTable['shape']>('round');
  const [tableCapacity, setTableCapacity] = useState(8);
  const [syncedNotice, setSyncedNotice] = useState<string | null>(null);

  const stats = computeGuestStats(project.guests, project.seatingTables);

  const filteredGuests = useMemo(() => {
    return project.guests.filter((g) => {
      if (rsvpFilter !== 'All' && g.rsvp !== rsvpFilter) return false;
      if (dietFilter !== 'All' && g.dietary !== dietFilter) return false;
      return true;
    });
  }, [project.guests, rsvpFilter, dietFilter]);

  function handleAddGuest(e: FormEvent) {
    e.preventDefault();
    if (!guestName.trim()) {
      setGuestError('Enter the guest or family name.');
      return;
    }
    setGuestError(null);
    const created: Guest = {
      id: `g-${Date.now()}`,
      name: guestName.trim(),
      group: guestGroup,
      rsvp: 'Confirmed',
      dietary: guestDiet,
      plusOnes: Math.max(0, guestPlusOnes),
      tableId: project.seatingTables[0]?.id,
    };
    onUpdateGuests([created, ...project.guests], `Added guest "${created.name}"`);
    setGuestName('');
  }

  function handleAddTable(e: FormEvent) {
    e.preventDefault();
    const label = tableName.trim() || `Table ${project.seatingTables.length + 1}`;
    const idx = project.seatingTables.length;
    const nextTable: SeatingTable = {
      id: `t-${Date.now()}`,
      name: label,
      shape: tableShape,
      capacity: Math.max(2, Math.min(20, tableCapacity)),
      x: 24 + (idx % 3) * 26,
      y: 28 + Math.floor(idx / 3) * 32,
      zone: project.rooms[0]?.name || 'Main Hall',
    };
    onUpdateTables([...project.seatingTables, nextTable], `Added seating table "${label}"`);
    setTableName('');
  }

  return (
    <div className="mx-auto max-w-[1360px] space-y-6 p-6 lg:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E3DD] pb-5">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#141518]">
            Guest Management & 3D Seating Planner
          </h1>
          <p className="mt-1 text-sm text-[#5F6168]">
            Track RSVPs, Indian dietary preferences (Veg / Jain / Non-Veg / Vegan), table
            assignments, and push your seating chart directly into the 3D Studio.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            onSyncSeatingTo3D();
            setSyncedNotice(
              `Synced ${project.seatingTables.length} seating tables into the 3D Studio scene.`
            );
          }}
          className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162C49] whitespace-nowrap"
        >
          <Box className="h-4 w-4" />
          Sync Seating to 3D Studio
        </button>
      </div>

      {syncedNotice && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-[#16A34A]">
          {syncedNotice}
        </div>
      )}

      {/* Summary Strip */}
      <section className="grid grid-cols-2 divide-x divide-[#E5E3DD] rounded-lg border border-[#E5E3DD] bg-white lg:grid-cols-4">
        <div className="p-4">
          <div className="text-xs text-[#5F6168]">Confirmed Headcount</div>
          <div className="mt-1 font-mono text-xl font-semibold text-[#141518] tabular-nums">
            {stats.confirmedHeadcount} / {stats.totalHeadcount}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[#5F6168]">RSVP Breakdown</div>
          <div className="mt-1 font-mono text-sm font-medium text-[#141518] tabular-nums">
            {stats.confirmedCount} Yes · {stats.pendingCount} Pending · {stats.declinedCount} No
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[#5F6168]">Seats Assigned</div>
          <div className="mt-1 font-mono text-xl font-semibold text-[#1E3A5F] tabular-nums">
            {stats.assignedSeats} / {stats.totalSeatCapacity}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[#5F6168]">Dietary Summary</div>
          <div className="mt-1 text-xs text-[#141518]">
            {Object.entries(stats.dietaryCounts)
              .map(([k, v]) => `${k}: ${v}`)
              .join(' · ') || 'No guests yet'}
          </div>
        </div>
      </section>

      {/* Interactive Seating Floor Planner + Table Builder */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-[#E5E3DD] bg-white p-6 lg:col-span-8">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-[#141518]">
                Interactive Seating Floor Layout
              </h2>
              <p className="text-xs text-[#5F6168]">
                Tables map directly to 3D banquet & dining geometry when synced
              </p>
            </div>
            <span className="font-mono text-xs text-[#5F6168] tabular-nums">
              {project.seatingTables.length} tables · {stats.totalSeatCapacity} capacity
            </span>
          </div>

          <div className="relative mt-4 h-72 w-full overflow-hidden rounded-md border border-[#E5E3DD] bg-[#F7F6F3]">
            {/* Architectural grid background */}
            <div
              className="absolute inset-0 opacity-40"
              style={{
                backgroundImage:
                  'linear-gradient(to right, #DCD8CE 1px, transparent 1px), linear-gradient(to bottom, #DCD8CE 1px, transparent 1px)',
                backgroundSize: '28px 28px',
              }}
            />

            {project.seatingTables.map((table) => {
              const seatedCount = project.guests
                .filter((g) => g.tableId === table.id && g.rsvp !== 'Declined')
                .reduce((s, g) => s + 1 + g.plusOnes, 0);
              const overCap = seatedCount > table.capacity;
              return (
                <div
                  key={table.id}
                  style={{ left: `${table.x}%`, top: `${table.y}%` }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 border bg-white px-3 py-2 text-center shadow-xs ${
                    table.shape === 'round' ? 'rounded-full' : 'rounded-md'
                  } ${overCap ? 'border-[#DC2626]' : 'border-[#1E3A5F]'}`}
                >
                  <div className="text-[11px] font-semibold text-[#141518] whitespace-nowrap">
                    {table.name}
                  </div>
                  <div
                    className={`font-mono text-[10px] tabular-nums ${
                      overCap ? 'text-[#DC2626]' : 'text-[#5F6168]'
                    }`}
                  >
                    {seatedCount}/{table.capacity} seats
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {project.seatingTables.map((table) => (
              <div
                key={table.id}
                className="flex items-center justify-between rounded-md border border-[#E5E3DD] px-3 py-2 text-xs"
              >
                <div>
                  <div className="font-semibold text-[#141518]">{table.name}</div>
                  <div className="text-[11px] text-[#5F6168]">
                    {table.shape} · {table.capacity} seats · {table.zone}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateTables(
                      project.seatingTables.filter((t) => t.id !== table.id),
                      `Removed seating table "${table.name}"`
                    )
                  }
                  aria-label={`Remove ${table.name}`}
                  className="rounded p-1 text-[#8C887E] hover:bg-red-50 hover:text-[#DC2626]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-4 lg:col-span-4">
          <form
            onSubmit={handleAddTable}
            className="space-y-3 rounded-lg border border-[#E5E3DD] bg-white p-5"
          >
            <h3 className="font-display text-sm font-semibold text-[#141518]">Add Seating Table</h3>
            <label className="block text-xs text-[#5F6168]">
              Table Label
              <input
                type="text"
                value={tableName}
                onChange={(e) => setTableName(e.target.value)}
                placeholder="e.g. Courtyard VIP 5"
                className="mt-1 w-full rounded-md border border-[#E5E3DD] px-2.5 py-1.5 text-xs text-[#141518]"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs text-[#5F6168]">
                Shape
                <select
                  value={tableShape}
                  onChange={(e) => setTableShape(e.target.value as SeatingTable['shape'])}
                  className="mt-1 w-full rounded-md border border-[#E5E3DD] bg-white px-2 py-1.5 text-xs text-[#141518]"
                >
                  <option value="round">Round Banquet</option>
                  <option value="rectangular">Rectangular</option>
                </select>
              </label>
              <label className="block text-xs text-[#5F6168]">
                Capacity
                <input
                  type="number"
                  min={2}
                  max={20}
                  value={tableCapacity}
                  onChange={(e) => setTableCapacity(Number(e.target.value) || 8)}
                  className="mt-1 w-full rounded-md border border-[#E5E3DD] px-2 py-1.5 font-mono text-xs text-[#141518] tabular-nums"
                />
              </label>
            </div>
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-[#1E3A5F] bg-white py-2 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F]/5"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Table
            </button>
          </form>

          <form
            onSubmit={handleAddGuest}
            className="space-y-3 rounded-lg border border-[#E5E3DD] bg-white p-5"
          >
            <h3 className="font-display text-sm font-semibold text-[#141518]">Add Guest Party</h3>
            <label className="block text-xs text-[#5F6168]">
              Guest / Family Name
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="e.g. Suresh & Padma Rao"
                className="mt-1 w-full rounded-md border border-[#E5E3DD] px-2.5 py-1.5 text-xs text-[#141518]"
              />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label className="text-xs text-[#5F6168]">
                Group
                <select
                  value={guestGroup}
                  onChange={(e) => setGuestGroup(e.target.value as Guest['group'])}
                  className="mt-1 w-full rounded-md border border-[#E5E3DD] bg-white px-2 py-1.5 text-xs text-[#141518]"
                >
                  <option value="Family">Family</option>
                  <option value="Friends">Friends</option>
                  <option value="Colleagues">Colleagues</option>
                  <option value="VIP">VIP</option>
                </select>
              </label>
              <label className="text-xs text-[#5F6168]">
                Dietary
                <select
                  value={guestDiet}
                  onChange={(e) => setGuestDiet(e.target.value as Guest['dietary'])}
                  className="mt-1 w-full rounded-md border border-[#E5E3DD] bg-white px-2 py-1.5 text-xs text-[#141518]"
                >
                  <option value="Vegetarian">Vegetarian</option>
                  <option value="Non-Vegetarian">Non-Veg</option>
                  <option value="Jain">Jain</option>
                  <option value="Vegan">Vegan</option>
                  <option value="Gluten-Free">Gluten-Free</option>
                </select>
              </label>
              <label className="text-xs text-[#5F6168]">
                +Guests
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={guestPlusOnes}
                  onChange={(e) => setGuestPlusOnes(Number(e.target.value) || 0)}
                  className="mt-1 w-full rounded-md border border-[#E5E3DD] px-2 py-1.5 font-mono text-xs text-[#141518] tabular-nums"
                />
              </label>
            </div>
            {guestError && <p className="text-xs text-[#DC2626]">{guestError}</p>}
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[#1E3A5F] py-2 text-xs font-semibold text-white hover:bg-[#162C49]"
            >
              <Users className="h-3.5 w-3.5" />
              Add to Guest List
            </button>
          </form>
        </div>
      </section>

      {/* Guest Table */}
      <section className="overflow-hidden rounded-lg border border-[#E5E3DD] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E3DD] px-5 py-3.5">
          <h2 className="font-display text-base font-semibold text-[#141518]">
            Guest Directory ({filteredGuests.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by RSVP status"
              value={rsvpFilter}
              onChange={(e) => setRsvpFilter(e.target.value as typeof rsvpFilter)}
              className="rounded-md border border-[#E5E3DD] bg-white px-2.5 py-1.5 text-xs text-[#141518]"
            >
              <option value="All">All RSVPs</option>
              <option value="Confirmed">Confirmed</option>
              <option value="Pending">Pending</option>
              <option value="Declined">Declined</option>
            </select>
            <select
              aria-label="Filter by dietary preference"
              value={dietFilter}
              onChange={(e) => setDietFilter(e.target.value as typeof dietFilter)}
              className="rounded-md border border-[#E5E3DD] bg-white px-2.5 py-1.5 text-xs text-[#141518]"
            >
              <option value="All">All Dietary</option>
              <option value="Vegetarian">Vegetarian</option>
              <option value="Non-Vegetarian">Non-Vegetarian</option>
              <option value="Jain">Jain</option>
              <option value="Vegan">Vegan</option>
              <option value="Gluten-Free">Gluten-Free</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-xs">
            <thead className="border-b border-[#E5E3DD] bg-[#F7F6F3] text-[#5F6168]">
              <tr>
                <th className="px-4 py-3 font-medium">Guest / Party</th>
                <th className="px-4 py-3 font-medium">Seats</th>
                <th className="px-4 py-3 font-medium">Dietary</th>
                <th className="px-4 py-3 font-medium">RSVP</th>
                <th className="px-4 py-3 font-medium">Assigned Table</th>
                <th className="px-4 py-3 text-right font-medium">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E3DD]">
              {filteredGuests.map((guest) => (
                <tr key={guest.id} className="hover:bg-[#FAF9F6]">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-[#141518]">{guest.name}</div>
                    <div className="text-[11px] text-[#5F6168]">{guest.group}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-[#141518] tabular-nums">
                    {1 + guest.plusOnes}
                  </td>
                  <td className="px-4 py-3 text-[#5F6168]">{guest.dietary}</td>
                  <td className="px-4 py-3">
                    <select
                      aria-label={`RSVP for ${guest.name}`}
                      value={guest.rsvp}
                      onChange={(e) =>
                        onUpdateGuests(
                          project.guests.map((g) =>
                            g.id === guest.id
                              ? { ...g, rsvp: e.target.value as Guest['rsvp'] }
                              : g
                          )
                        )
                      }
                      className="rounded border border-[#E5E3DD] bg-white px-2 py-1 text-xs"
                    >
                      <option value="Confirmed">Confirmed</option>
                      <option value="Pending">Pending</option>
                      <option value="Declined">Declined</option>
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      aria-label={`Table for ${guest.name}`}
                      value={guest.tableId || ''}
                      onChange={(e) =>
                        onUpdateGuests(
                          project.guests.map((g) =>
                            g.id === guest.id
                              ? { ...g, tableId: e.target.value || undefined }
                              : g
                          )
                        )
                      }
                      className="rounded border border-[#E5E3DD] bg-white px-2 py-1 text-xs"
                    >
                      <option value="">Unassigned</option>
                      {project.seatingTables.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateGuests(
                          project.guests.filter((g) => g.id !== guest.id),
                          `Removed guest "${guest.name}"`
                        )
                      }
                      aria-label={`Delete ${guest.name}`}
                      className="rounded p-1.5 text-[#8C887E] hover:bg-red-50 hover:text-[#DC2626]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
