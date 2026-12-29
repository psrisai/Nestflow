import { useState, type FormEvent } from 'react';
import { Check, Loader2, MessageSquare, Send, X } from 'lucide-react';
import type { ChatMessage, LightingPreset, Project } from '../types';
import { computeBudgetSummary, computeGuestStats, formatInr } from '../utils/calculations';

interface AssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  project: Project;
  onApplyAssistantAction: (action: NonNullable<ChatMessage['suggestedAction']>) => void;
}

const QUICK_PROMPTS = [
  'Suggest lighting and floral styling for 48 guests in Residence 1802',
  'Where can I save ₹2,00,000 without compromising teak and marble quality?',
  'Add a chandelier or lighting preset for twilight hosting',
  'Create a 2-week pre-event readiness milestone',
];

export function AssistantDrawer({
  open,
  onClose,
  project,
  onApplyAssistantAction,
}: AssistantDrawerProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-1',
      role: 'assistant',
      content: `Hello! I'm your NestFlow AI planning advisor for ${project.name} (${project.location}). Ask me about spatial layouts, INR budget substitutions, lighting presets, or event timelines — I can also suggest 1-click updates directly to your project.`,
      timestamp: 'Just now',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [appliedIds, setAppliedIds] = useState<Record<string, boolean>>({});

  if (!open) return null;

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput('');
    setLoading(true);

    try {
      const budget = computeBudgetSummary(project.totalBudgetInr, project.budgetItems);
      const guests = computeGuestStats(project.guests, project.seatingTables);

      const res = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          history: nextMessages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
          projectContext: {
            name: project.name,
            type: project.type,
            location: project.location,
            areaSqFt: project.areaSqFt,
            stylePreference: project.stylePreference,
            rooms: project.rooms.map((r) => `${r.name} (${r.width}m×${r.depth}m)`),
            objectsCount: project.objects.length,
            lightingPreset: project.sceneConfig.lightingPreset,
            budgetSummary: {
              total: formatInr(budget.totalBudgetInr),
              estimated: formatInr(budget.totalEstimatedInr),
              confirmed: formatInr(budget.totalConfirmedInr),
              remaining: formatInr(budget.remainingBudgetInr),
            },
            confirmedGuests: guests.confirmedHeadcount,
            pendingTasks: project.tasks.filter((t) => !t.completed).length,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gemini assistant could not respond');
      }

      const rawAction = data.suggestedAction;
      const suggestedAction: ChatMessage['suggestedAction'] =
        rawAction && rawAction.type && rawAction.label
          ? {
              type: rawAction.type,
              label: rawAction.label,
              payload: {
                title: rawAction.title,
                category: rawAction.category,
                modelType: rawAction.modelType,
                lightingPreset: rawAction.lightingPreset as LightingPreset | undefined,
                amountInr: rawAction.amountInr,
              },
            }
          : undefined;

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: data.reply || 'Here is my recommendation for your project.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          suggestedAction,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content:
            err instanceof Error
              ? err.message
              : 'Unable to connect to the Gemini assistant right now.',
          timestamp: 'Error',
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    sendMessage(input);
  }

  return (
    <div
      role="dialog"
      aria-label="NestFlow AI Planning Assistant"
      className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-[#E5E3DD] bg-white shadow-xl"
    >
      <div className="flex items-center justify-between border-b border-[#E5E3DD] px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#1E3A5F] text-white">
            <MessageSquare className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-sm font-semibold text-[#141518]">
              NestFlow AI Assistant
            </h2>
            <p className="text-[11px] text-[#5F6168]">Context: {project.name}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close AI Assistant"
          className="rounded-md p-1.5 text-[#5F6168] hover:bg-[#F7F6F3] hover:text-[#141518]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Quick Prompts */}
      <div className="border-b border-[#E5E3DD] bg-[#F7F6F3] px-4 py-2.5">
        <div className="flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((qp) => (
            <button
              key={qp}
              type="button"
              onClick={() => sendMessage(qp)}
              className="rounded border border-[#E5E3DD] bg-white px-2.5 py-1 text-left text-[11px] text-[#5F6168] transition-colors hover:border-[#1E3A5F] hover:text-[#141518]"
            >
              {qp}
            </button>
          ))}
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[88%] rounded-lg px-3.5 py-2.5 text-xs leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-[#1E3A5F] text-white'
                  : 'border border-[#E5E3DD] bg-[#FAF9F6] text-[#141518]'
              }`}
            >
              <p className="whitespace-pre-wrap">{msg.content}</p>
              {msg.suggestedAction && (
                <button
                  type="button"
                  disabled={appliedIds[msg.id]}
                  onClick={() => {
                    onApplyAssistantAction(msg.suggestedAction!);
                    setAppliedIds((prev) => ({ ...prev, [msg.id]: true }));
                  }}
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#162C49] disabled:bg-[#16A34A]"
                >
                  {appliedIds[msg.id] ? (
                    <>
                      <Check className="h-3 w-3" />
                      Applied to Project
                    </>
                  ) : (
                    msg.suggestedAction.label
                  )}
                </button>
              )}
            </div>
            <span className="mt-1 text-[10px] text-[#8C887E]">{msg.timestamp}</span>
          </div>
        ))}
        {loading && (
          <div className="flex items-center gap-2 text-xs text-[#5F6168]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1E3A5F]" />
            NestFlow AI is reviewing your project...
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="border-t border-[#E5E3DD] p-3">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about rooms, INR budget, or seating..."
            aria-label="Ask NestFlow AI Assistant"
            className="flex-1 rounded-md border border-[#E5E3DD] px-3 py-2 text-xs text-[#141518]"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            aria-label="Send message to AI Assistant"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-[#1E3A5F] text-white hover:bg-[#162C49] disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>
    </div>
  );
}
