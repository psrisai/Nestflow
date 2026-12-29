import { useState, type FormEvent } from 'react';
import {
  CheckSquare,
  Copy,
  Download,
  Plus,
  Printer,
  Share2,
  Square,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { HYDERABAD_DEMO_VENDORS } from '../data/demoData';
import type { Collaborator, Project, TaskItem } from '../types';
import {
  buildBudgetCsv,
  buildGuestsCsv,
  buildProjectReportText,
  buildVendorComparisonCsv,
  computeTaskProgress,
} from '../utils/calculations';

interface TimelineExportViewProps {
  project: Project;
  onUpdateTasks: (tasks: TaskItem[], activityMsg?: string) => void;
  onUpdateCollaborators: (collabs: Collaborator[], activityMsg?: string) => void;
}

function downloadFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function TimelineExportView({
  project,
  onUpdateTasks,
  onUpdateCollaborators,
}: TimelineExportViewProps) {
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPhase, setTaskPhase] = useState<TaskItem['phase']>('Spatial Design');
  const [taskDue, setTaskDue] = useState(project.targetDate);
  const [taskPriority, setTaskPriority] = useState<TaskItem['priority']>('Medium');
  const [taskError, setTaskError] = useState<string | null>(null);

  const [collabName, setCollabName] = useState('');
  const [collabEmail, setCollabEmail] = useState('');
  const [collabRole, setCollabRole] = useState<Collaborator['role']>('Co-Planner');
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  const progress = computeTaskProgress(project.tasks);

  function handleAddTask(e: FormEvent) {
    e.preventDefault();
    if (!taskTitle.trim()) {
      setTaskError('Enter a milestone or task title.');
      return;
    }
    setTaskError(null);
    const created: TaskItem = {
      id: `tk-${Date.now()}`,
      title: taskTitle.trim(),
      phase: taskPhase,
      dueDate: taskDue || project.targetDate,
      priority: taskPriority,
      completed: false,
      assignee: project.collaborators[0]?.name || 'Owner',
    };
    onUpdateTasks([created, ...project.tasks], `Added task "${created.title}"`);
    setTaskTitle('');
  }

  function handleAddCollaborator(e: FormEvent) {
    e.preventDefault();
    if (!collabName.trim() || !collabEmail.trim()) return;
    const next: Collaborator = {
      id: `c-${Date.now()}`,
      name: collabName.trim(),
      email: collabEmail.trim(),
      role: collabRole,
    };
    onUpdateCollaborators(
      [...project.collaborators, next],
      `Added collaborator ${next.name} (${next.role})`
    );
    setCollabName('');
    setCollabEmail('');
  }

  async function handleCopyShareSummary() {
    const report = buildProjectReportText(project);
    try {
      await navigator.clipboard.writeText(report);
      setCopyFeedback('Copied shareable project summary to clipboard.');
    } catch {
      setCopyFeedback('Prepared summary for download (clipboard restricted in frame).');
    }
    window.setTimeout(() => setCopyFeedback(null), 3000);
  }

  const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

  return (
    <div className="mx-auto max-w-[1360px] space-y-6 p-6 lg:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E3DD] pb-5">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#141518]">
            Timeline, Collaboration & Reports
          </h1>
          <p className="mt-1 text-sm text-[#5F6168]">
            Track planning milestones, manage project collaborators, and export structured INR
            reports, CSV tables, and spatial backups.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyShareSummary}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E3DD] bg-white px-3.5 py-2 text-xs font-semibold text-[#141518] hover:bg-[#F7F6F3] whitespace-nowrap"
          >
            <Share2 className="h-3.5 w-3.5" />
            Copy Share Summary
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#162C49] whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / Save PDF
          </button>
        </div>
      </div>

      {copyFeedback && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-medium text-[#16A34A]">
          {copyFeedback}
        </div>
      )}

      {/* TIMELINE & TASKS */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-[#E5E3DD] bg-white p-6 lg:col-span-8">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-[#141518]">
                Planning Milestones ({progress.completed}/{progress.total})
              </h2>
              <p className="text-xs text-[#5F6168]">
                Target completion: {project.targetDate} · {progress.percent}% complete
              </p>
            </div>
            <div className="h-2 w-32 overflow-hidden rounded-xs bg-[#EFECE6]">
              <div
                className="h-full bg-[#1E3A5F] transition-all"
                style={{ width: `${progress.percent}%` }}
              />
            </div>
          </div>

          <div className="mt-4 divide-y divide-[#E5E3DD]">
            {project.tasks.map((task) => (
              <div key={task.id} className="flex items-center justify-between gap-3 py-3">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateTasks(
                      project.tasks.map((t) =>
                        t.id === task.id ? { ...t, completed: !t.completed } : t
                      )
                    )
                  }
                  className="flex min-w-0 flex-1 items-start gap-3 text-left"
                >
                  {task.completed ? (
                    <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]" />
                  ) : (
                    <Square className="mt-0.5 h-4 w-4 shrink-0 text-[#8C887E]" />
                  )}
                  <div className="min-w-0">
                    <div
                      className={`text-sm font-medium ${
                        task.completed ? 'text-[#8C887E] line-through' : 'text-[#141518]'
                      }`}
                    >
                      {task.title}
                    </div>
                    <div className="text-xs text-[#5F6168]">
                      {task.phase} · Due <span className="font-mono">{task.dueDate}</span> ·{' '}
                      {task.priority} Priority · {task.assignee}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateTasks(
                      project.tasks.filter((t) => t.id !== task.id),
                      `Deleted task "${task.title}"`
                    )
                  }
                  aria-label={`Delete task ${task.title}`}
                  className="rounded p-1.5 text-[#8C887E] hover:bg-red-50 hover:text-[#DC2626]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <form
          onSubmit={handleAddTask}
          className="space-y-3 rounded-lg border border-[#E5E3DD] bg-white p-6 lg:col-span-4"
        >
          <h2 className="font-display text-base font-semibold text-[#141518]">Add Milestone Task</h2>
          <label className="block text-xs font-medium text-[#141518]">
            Task Title
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="e.g. Confirm brass chandelier delivery"
              className="mt-1 w-full rounded-md border border-[#E5E3DD] px-2.5 py-2 text-xs font-normal"
            />
          </label>
          <label className="block text-xs font-medium text-[#141518]">
            Phase
            <select
              value={taskPhase}
              onChange={(e) => setTaskPhase(e.target.value as TaskItem['phase'])}
              className="mt-1 w-full rounded-md border border-[#E5E3DD] bg-white px-2.5 py-2 text-xs font-normal"
            >
              <option value="Discovery">Discovery</option>
              <option value="Spatial Design">Spatial Design</option>
              <option value="Vendors & Quotes">Vendors & Quotes</option>
              <option value="Procurement">Procurement</option>
              <option value="Execution">Execution</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-medium text-[#141518]">
              Due Date
              <input
                type="date"
                value={taskDue}
                onChange={(e) => setTaskDue(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#E5E3DD] px-2 py-2 text-xs font-normal"
              />
            </label>
            <label className="text-xs font-medium text-[#141518]">
              Priority
              <select
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as TaskItem['priority'])}
                className="mt-1 w-full rounded-md border border-[#E5E3DD] bg-white px-2 py-2 text-xs font-normal"
              >
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </label>
          </div>
          {taskError && <p className="text-xs text-[#DC2626]">{taskError}</p>}
          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[#1E3A5F] py-2.5 text-xs font-semibold text-white hover:bg-[#162C49]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Milestone
          </button>
        </form>
      </section>

      {/* EXPORTS & COLLABORATION */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-[#E5E3DD] bg-white p-6 lg:col-span-6">
          <h2 className="font-display text-base font-semibold text-[#141518]">
            Export Project Reports & Data
          </h2>
          <p className="mt-1 text-xs text-[#5F6168]">
            Download clean, ready-to-share spreadsheets, spatial configurations, and executive
            reports.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() =>
                downloadFile(
                  buildBudgetCsv(project.budgetItems),
                  `${slug}-budget-inr.csv`,
                  'text/csv;charset=utf-8'
                )
              }
              className="flex items-center justify-between rounded-md border border-[#E5E3DD] px-3.5 py-2.5 text-left text-xs font-medium text-[#141518] hover:bg-[#F7F6F3]"
            >
              <span>Budget Ledger (CSV)</span>
              <Download className="h-3.5 w-3.5 text-[#1E3A5F]" />
            </button>

            <button
              type="button"
              onClick={() =>
                downloadFile(
                  buildGuestsCsv(project.guests, project.seatingTables),
                  `${slug}-guests-seating.csv`,
                  'text/csv;charset=utf-8'
                )
              }
              className="flex items-center justify-between rounded-md border border-[#E5E3DD] px-3.5 py-2.5 text-left text-xs font-medium text-[#141518] hover:bg-[#F7F6F3]"
            >
              <span>Guest & Seating List (CSV)</span>
              <Download className="h-3.5 w-3.5 text-[#1E3A5F]" />
            </button>

            <button
              type="button"
              onClick={() =>
                downloadFile(
                  buildVendorComparisonCsv([
                    ...(project.discoveredVendors ?? []),
                    ...HYDERABAD_DEMO_VENDORS,
                  ]),
                  `${slug}-vendor-comparison.csv`,
                  'text/csv;charset=utf-8'
                )
              }
              className="flex items-center justify-between rounded-md border border-[#E5E3DD] px-3.5 py-2.5 text-left text-xs font-medium text-[#141518] hover:bg-[#F7F6F3]"
            >
              <span>Vendor Comparison (CSV)</span>
              <Download className="h-3.5 w-3.5 text-[#1E3A5F]" />
            </button>

            <button
              type="button"
              onClick={() =>
                downloadFile(
                  JSON.stringify(project, null, 2),
                  `${slug}-full-project.json`,
                  'application/json'
                )
              }
              className="flex items-center justify-between rounded-md border border-[#E5E3DD] px-3.5 py-2.5 text-left text-xs font-medium text-[#141518] hover:bg-[#F7F6F3]"
            >
              <span>Full Project + 3D JSON</span>
              <Download className="h-3.5 w-3.5 text-[#1E3A5F]" />
            </button>

            <button
              type="button"
              onClick={() =>
                downloadFile(
                  buildProjectReportText(project),
                  `${slug}-executive-report.txt`,
                  'text/plain;charset=utf-8'
                )
              }
              className="flex items-center justify-between rounded-md border border-[#E5E3DD] px-3.5 py-2.5 text-left text-xs font-medium text-[#141518] hover:bg-[#F7F6F3] sm:col-span-2"
            >
              <span>Executive Planning Report (.txt)</span>
              <Copy className="h-3.5 w-3.5 text-[#1E3A5F]" />
            </button>
          </div>
        </div>

        {/* Collaboration Panel */}
        <div className="rounded-lg border border-[#E5E3DD] bg-white p-6 lg:col-span-6">
          <h2 className="font-display text-base font-semibold text-[#141518]">
            Project Collaborators & Sharing
          </h2>
          <p className="mt-1 text-xs text-[#5F6168]">
            Collaborator roles are stored with this project locally; export the project JSON to
            share across devices.
          </p>

          <div className="mt-4 divide-y divide-[#E5E3DD]">
            {project.collaborators.map((c) => (
              <div key={c.id} className="flex items-center justify-between py-2.5 text-xs">
                <div>
                  <div className="font-semibold text-[#141518]">{c.name}</div>
                  <div className="text-[#5F6168]">{c.email}</div>
                </div>
                <span className="font-medium text-[#1E3A5F]">{c.role}</span>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddCollaborator} className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              type="text"
              value={collabName}
              onChange={(e) => setCollabName(e.target.value)}
              placeholder="Name"
              aria-label="Collaborator name"
              className="rounded-md border border-[#E5E3DD] px-2.5 py-1.5 text-xs"
            />
            <input
              type="email"
              value={collabEmail}
              onChange={(e) => setCollabEmail(e.target.value)}
              placeholder="email@studio.in"
              aria-label="Collaborator email"
              className="rounded-md border border-[#E5E3DD] px-2.5 py-1.5 text-xs"
            />
            <div className="flex gap-1.5">
              <select
                value={collabRole}
                onChange={(e) => setCollabRole(e.target.value as Collaborator['role'])}
                aria-label="Collaborator role"
                className="flex-1 rounded-md border border-[#E5E3DD] bg-white px-2 py-1.5 text-xs"
              >
                <option value="Designer">Designer</option>
                <option value="Co-Planner">Co-Planner</option>
                <option value="Viewer">Viewer</option>
              </select>
              <button
                type="submit"
                aria-label="Invite collaborator"
                className="inline-flex items-center justify-center rounded-md bg-[#1E3A5F] px-3 text-white hover:bg-[#162C49]"
              >
                <UserPlus className="h-3.5 w-3.5" />
              </button>
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}
