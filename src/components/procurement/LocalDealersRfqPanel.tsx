import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  ExternalLink,
  FileText,
  IndianRupee,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Scale,
  Search,
  ShieldAlert,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  LocalDealerResult,
  Project,
  QuotationExtraction,
  QuotationRequestRecord,
  QuotationStatus,
  ResearchedProduct,
} from '../../types';
import { formatInr } from '../../utils/calculations';
import {
  buildNegotiationEmailDraft,
  buildRfqEmailDraft,
  compareRetailerOffers,
  QUOTATION_STATUS_FLOW,
} from '../../utils/procurement';

interface LocalDealersRfqPanelProps {
  project: Project;
  senderName: string;
  localDealers: LocalDealerResult[];
  quotations: QuotationRequestRecord[];
  researchedProducts: ResearchedProduct[];
  onSaveLocalDealers: (dealers: LocalDealerResult[]) => void;
  onUpsertQuotation: (record: QuotationRequestRecord, activityMsg?: string) => void;
  onAddQuoteToBudget: (record: QuotationRequestRecord, amountInr: number) => void;
}

const STATUS_COLORS: Record<QuotationStatus, string> = {
  'Vendor discovered': 'bg-[#F3F4F6] text-[#374151] border-[#D1D5DB]',
  'Price unavailable': 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
  'Quotation drafted': 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
  'Awaiting approval': 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
  'Quotation requested': 'bg-[#EEF2FF] text-[#4338CA] border-[#C7D2FE]',
  'Awaiting response': 'bg-[#EEF2FF] text-[#4338CA] border-[#C7D2FE]',
  'Quotation received': 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]',
  'Negotiation requested': 'bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]',
  'Revised quotation received': 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]',
  Accepted: 'bg-[#047857] text-white border-[#047857]',
  Rejected: 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]',
  Expired: 'bg-[#F3F4F6] text-[#6B7280] border-[#D1D5DB]',
};

export function LocalDealersRfqPanel({
  project,
  senderName,
  localDealers,
  quotations,
  researchedProducts,
  onSaveLocalDealers,
  onUpsertQuotation,
  onAddQuoteToBudget,
}: LocalDealersRfqPanelProps) {
  const locationParts = project.location.split(',').map((s) => s.trim()).filter(Boolean);
  const parsedCity = locationParts.length > 1 ? locationParts[locationParts.length - 1] : locationParts[0] || 'Hyderabad';
  const parsedArea = locationParts.length > 1 ? locationParts[0] : 'Jubilee Hills 500033';

  const [dealerQuery, setDealerQuery] = useState('Authorized OLED and Mini-LED TV dealers');
  const [dealerCity, setDealerCity] = useState(parsedCity);
  const [dealerArea, setDealerArea] = useState(
    parsedArea.toLowerCase().includes('jubilee') ? 'Jubilee Hills 500033' : parsedArea
  );
  const [searchingDealers, setSearchingDealers] = useState(false);
  const [dealerSummary, setDealerSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Selected RFQ & approval modal state
  const [selectedRfqId, setSelectedRfqId] = useState<string | null>(quotations[0]?.id ?? null);
  const [approvalModalRfq, setApprovalModalRfq] = useState<QuotationRequestRecord | null>(null);

  // Manual RFQ composer state
  const [newVendorName, setNewVendorName] = useState('');
  const [newVendorEmail, setNewVendorEmail] = useState('');
  const [newScope, setNewScope] = useState('');
  const [newModel, setNewModel] = useState('');
  const [includeMaxBudget, setIncludeMaxBudget] = useState(false); // Privacy rule: false by default
  const [maxBudgetInput, setMaxBudgetInput] = useState('120000');

  // Quotation Inbox extraction state (paste text or upload PDF/image)
  const [replyText, setReplyText] = useState('');
  const [extractingReply, setExtractingReply] = useState(false);

  // Negotiation state
  const [askPackageDiscount, setAskPackageDiscount] = useState(true);
  const [askFreeInstall, setAskFreeInstall] = useState(true);
  const [askExtendedWarranty, setAskExtendedWarranty] = useState(false);

  const selectedRfq =
    quotations.find((q) => q.id === selectedRfqId) ?? quotations[0] ?? null;

  async function handleSearchLocalDealers(e: React.FormEvent) {
    e.preventDefault();
    if (!dealerQuery.trim()) return;
    setSearchingDealers(true);
    setError(null);
    setNotice(null);
    try {
      const resp = await fetch('/api/procurement/local-vendors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: dealerQuery.trim(),
          city: dealerCity.trim() || 'Hyderabad',
          areaOrPin: dealerArea.trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Local dealer discovery failed.');
      onSaveLocalDealers(data.dealers || []);
      setDealerSummary(data.summary || null);
      setNotice(`Found ${data.dealers?.length ?? 0} real local dealers via Google Maps grounding.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to search local dealers.');
    } finally {
      setSearchingDealers(false);
    }
  }

  function handleDraftRfqFromDealer(dealer: LocalDealerResult) {
    const topProduct = researchedProducts[0];
    const scope = topProduct
      ? `${topProduct.name}`
      : dealerQuery.trim() || `${project.name} Procurement Inquiry`;
    const draft = buildRfqEmailDraft({
      vendorName: dealer.name,
      productOrScope: scope,
      modelNumber: topProduct?.modelNumber,
      location: `${dealerArea ? `${dealerArea}, ` : ''}${dealer.city}`,
      projectName: project.name,
      targetDate: project.targetDate,
      senderName,
      maxBudgetInr: Number(maxBudgetInput) || undefined,
      includeMaxBudget: false,
    });
    const record: QuotationRequestRecord = {
      id: `rfq-${Date.now().toString(36)}`,
      vendorName: dealer.name,
      vendorPhone: dealer.phone,
      vendorWebsite: dealer.websiteUrl || dealer.mapsUrl,
      productOrScope: scope,
      modelNumber: topProduct?.modelNumber,
      status: 'Quotation drafted',
      subject: draft.subject,
      body: draft.body,
      disclosedMaxBudget: false,
      updatedAt: new Date().toISOString(),
    };
    onUpsertQuotation(record, `Drafted RFQ for ${dealer.name}`);
    setSelectedRfqId(record.id);
    setNotice(`Drafted formal RFQ for ${dealer.name} (max budget kept private).`);
  }

  function handleCreateCustomRfq(e: React.FormEvent) {
    e.preventDefault();
    if (!newVendorName.trim() || !newScope.trim()) {
      setError('Enter both a vendor name and product/service scope to draft an RFQ.');
      return;
    }
    setError(null);
    const draft = buildRfqEmailDraft({
      vendorName: newVendorName.trim(),
      productOrScope: newScope.trim(),
      modelNumber: newModel.trim() || undefined,
      location: project.location,
      projectName: project.name,
      targetDate: project.targetDate,
      senderName,
      maxBudgetInr: Number(maxBudgetInput) || undefined,
      includeMaxBudget,
    });
    const record: QuotationRequestRecord = {
      id: `rfq-${Date.now().toString(36)}`,
      vendorName: newVendorName.trim(),
      vendorEmail: newVendorEmail.trim() || undefined,
      productOrScope: newScope.trim(),
      modelNumber: newModel.trim() || undefined,
      status: 'Awaiting approval',
      subject: draft.subject,
      body: draft.body,
      disclosedMaxBudget: includeMaxBudget,
      updatedAt: new Date().toISOString(),
    };
    onUpsertQuotation(record, `Created RFQ draft for ${record.vendorName}`);
    setSelectedRfqId(record.id);
    setNewVendorName('');
    setNewVendorEmail('');
    setNewScope('');
    setNewModel('');
    setNotice(`Created RFQ draft for ${record.vendorName}. Review and approve before sending.`);
  }

  function handleApproveAndExport(record: QuotationRequestRecord, mode: 'copy' | 'eml') {
    const now = new Date().toISOString();
    const updated: QuotationRequestRecord = {
      ...record,
      status: 'Quotation requested',
      approvedAt: now,
      requestedAt: now,
      updatedAt: now,
    };
    onUpsertQuotation(updated, `Approved & exported RFQ for ${record.vendorName}`);

    if (mode === 'copy') {
      const fullText = `To: ${record.vendorEmail || record.vendorName}\nSubject: ${record.subject}\n\n${record.body}`;
      navigator.clipboard?.writeText(fullText).catch(() => {});
      setNotice(`Approved RFQ copied to clipboard and marked "Quotation requested".`);
    } else {
      const eml = [
        `To: ${record.vendorEmail || ''}`,
        `Subject: ${record.subject}`,
        `Content-Type: text/plain; charset=utf-8`,
        '',
        record.body,
      ].join('\r\n');
      const blob = new Blob([eml], { type: 'message/rfc822' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rfq-${record.vendorName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.eml`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice(`Approved RFQ downloaded as .eml file and marked "Quotation requested".`);
    }
    setApprovalModalRfq(null);
  }

  async function handleExtractVendorReply(file?: File) {
    if (!selectedRfq) return;
    if (!file && replyText.trim().length < 10) {
      setError('Paste the vendor quotation reply text or upload a quotation PDF/image.');
      return;
    }
    setExtractingReply(true);
    setError(null);
    setNotice(null);
    try {
      let fileBase64: string | undefined;
      let mimeType: string | undefined;
      if (file) {
        mimeType = file.type || 'application/pdf';
        fileBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Failed to read quotation file'));
          reader.readAsDataURL(file);
        });
      }

      const resp = await fetch('/api/gemini/read-quotation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileBase64,
          mimeType,
          rawText: replyText.trim() || undefined,
        }),
      });
      const extracted: QuotationExtraction & { error?: string } = await resp.json();
      if (!resp.ok) throw new Error(extracted.error || 'Quotation extraction failed.');

      const updated: QuotationRequestRecord = {
        ...selectedRfq,
        status: selectedRfq.quotedPriceInr ? 'Revised quotation received' : 'Quotation received',
        quotedPriceInr: selectedRfq.quotedPriceInr || extracted.totalInr,
        revisedPriceInr: selectedRfq.quotedPriceInr ? extracted.totalInr : undefined,
        quotationExtraction: extracted,
        updatedAt: new Date().toISOString(),
      };
      onUpsertQuotation(
        updated,
        `Extracted ${formatInr(extracted.totalInr)} quotation from ${selectedRfq.vendorName}`
      );
      setReplyText('');
      setNotice(
        `Extracted itemized quotation (${formatInr(extracted.totalInr)}) from ${extracted.vendorName}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to extract vendor quotation.');
    } finally {
      setExtractingReply(false);
    }
  }

  function handleGenerateNegotiationDraft(record: QuotationRequestRecord) {
    const activeQuote = record.revisedPriceInr || record.quotedPriceInr;
    if (!activeQuote || activeQuote <= 0) {
      setError('Enter or extract a received vendor quotation amount before drafting a negotiation.');
      return;
    }

    // Find genuine lower verified offer from user's researched products (NEVER invent a fake quote)
    let competingRef: { retailerOrVendor: string; priceInr: number } | undefined;
    for (const p of researchedProducts) {
      if (
        (record.modelNumber &&
          p.modelNumber.toLowerCase() === record.modelNumber.toLowerCase()) ||
        record.productOrScope.toLowerCase().includes(p.brand.toLowerCase())
      ) {
        const cmp = compareRetailerOffers(p.offers, false);
        const lowest = p.offers.find((o) => o.id === cmp.lowestOfferId);
        if (lowest && cmp.lowestPriceInr > 0 && cmp.lowestPriceInr < activeQuote) {
          competingRef = { retailerOrVendor: lowest.retailer, priceInr: cmp.lowestPriceInr };
          break;
        }
      }
    }

    const neg = buildNegotiationEmailDraft({
      vendorName: record.vendorName,
      productOrScope: record.productOrScope,
      currentQuoteInr: activeQuote,
      competingReference: competingRef,
      askPackageDiscount,
      askFreeInstallation: askFreeInstall,
      askExtendedWarranty,
      senderName,
    });

    onUpsertQuotation(
      {
        ...record,
        status: 'Negotiation requested',
        negotiationSubject: neg.subject,
        negotiationBody: neg.body,
        updatedAt: new Date().toISOString(),
      },
      `Prepared AI negotiation draft for ${record.vendorName}`
    );
    setNotice(
      competingRef
        ? `Drafted negotiation email referencing observed ${competingRef.retailerOrVendor} offer (${formatInr(competingRef.priceInr)}).`
        : `Drafted negotiation email for ${record.vendorName} without fabricating competing quotes.`
    );
  }

  return (
    <div className="space-y-6">
      {/* Honest Gmail Integration Status Disclosure */}
      <div className="flex items-start gap-2.5 rounded-lg border border-[#E5E3DD] bg-[#FAF9F6] px-4 py-3 text-xs text-[#374151]">
        <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[#1E3A5F]" />
        <div>
          <span className="font-semibold text-[#141518]">
            Manual Approved Dispatch Mode (Gmail not connected):
          </span>{' '}
          All RFQ and negotiation emails require your explicit review and approval. Copy or download
          approved drafts as <code className="font-mono">.eml</code> to send from your mail client,
          and upload or paste vendor quotation replies below for instant Gemini line-item extraction.
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#B91C1C]">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-3.5 py-2.5 text-xs text-[#047857]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* SECTION 1: Local Authorized Dealer & Showroom Discovery (Google Maps Grounding) */}
      <section className="rounded-lg border border-[#E5E3DD] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-[#141518]">
              Local Dealers & Showrooms (Google Maps Grounding)
            </h3>
            <p className="text-xs text-[#5F6168]">
              Discover real authorized retailers, offline dealers, and interior studios near your
              project location to request competitive offline quotations.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleSearchLocalDealers}
          className="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-12"
        >
          <div className="md:col-span-5">
            <label className="block text-[11px] font-medium text-[#5F6168]">
              Product / Dealer Type
              <input
                type="text"
                value={dealerQuery}
                onChange={(e) => setDealerQuery(e.target.value)}
                placeholder="e.g. Authorized LG OLED TV dealers or modular kitchen showrooms"
                className="mt-1 w-full rounded-md border border-[#E5E3DD] bg-[#F7F6F3] px-3 py-2 text-xs text-[#141518]"
              />
            </label>
          </div>
          <div className="md:col-span-3">
            <label className="block text-[11px] font-medium text-[#5F6168]">
              City
              <input
                type="text"
                value={dealerCity}
                onChange={(e) => setDealerCity(e.target.value)}
                placeholder="Hyderabad"
                className="mt-1 w-full rounded-md border border-[#E5E3DD] bg-[#F7F6F3] px-3 py-2 text-xs text-[#141518]"
              />
            </label>
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-medium text-[#5F6168]">
              Area / PIN
              <input
                type="text"
                value={dealerArea}
                onChange={(e) => setDealerArea(e.target.value)}
                placeholder="Jubilee Hills 500033"
                className="mt-1 w-full rounded-md border border-[#E5E3DD] bg-[#F7F6F3] px-3 py-2 text-xs text-[#141518]"
              />
            </label>
          </div>
          <div className="flex items-end md:col-span-2">
            <button
              type="submit"
              disabled={searchingDealers}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[#1E3A5F] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#162C49] disabled:opacity-60"
            >
              {searchingDealers ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              Find Dealers
            </button>
          </div>
        </form>

        {dealerSummary && (
          <p className="mt-3 rounded bg-[#F7F6F3] px-3 py-2 text-xs text-[#374151]">
            {dealerSummary}
          </p>
        )}

        {localDealers.length > 0 && (
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {localDealers.map((dealer) => (
              <div
                key={dealer.id}
                className="flex flex-col justify-between rounded-md border border-[#E5E3DD] bg-[#FAF9F6] p-3.5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-sm font-semibold text-[#141518]">{dealer.name}</h4>
                    {dealer.rating && (
                      <span className="shrink-0 rounded border border-[#E5E3DD] bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#141518]">
                        ★ {dealer.rating}
                        {dealer.reviewCount ? ` (${dealer.reviewCount})` : ''}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-start gap-1 text-[11px] text-[#5F6168]">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1E3A5F]" />
                    <span>{dealer.address}</span>
                  </div>
                  {dealer.hours && (
                    <div className="mt-1 text-[11px] text-[#5F6168]">Hours: {dealer.hours}</div>
                  )}
                  {dealer.phone && (
                    <div className="mt-1 flex items-center gap-1 font-mono text-[11px] text-[#374151]">
                      <Phone className="h-3 w-3 text-[#5F6168]" />
                      {dealer.phone}
                    </div>
                  )}
                  {dealer.notes && (
                    <p className="mt-1.5 text-[11px] leading-snug text-[#5F6168]">{dealer.notes}</p>
                  )}
                  {dealer.reviewSnippets && dealer.reviewSnippets.length > 0 && (
                    <div className="mt-1.5 space-y-0.5 border-t border-[#E5E3DD] pt-1.5 text-[10px] italic text-[#5F6168]">
                      {dealer.reviewSnippets.slice(0, 2).map((s, i) => (
                        <div key={i}>“{s}”</div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#E5E3DD] pt-2.5">
                  <button
                    type="button"
                    onClick={() => handleDraftRfqFromDealer(dealer)}
                    className="inline-flex items-center gap-1 rounded bg-[#1E3A5F] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#162C49]"
                  >
                    <FileText className="h-3 w-3" />
                    Draft RFQ
                  </button>
                  {dealer.mapsUrl && (
                    <a
                      href={dealer.mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-[#E5E3DD] bg-white px-2 py-1 text-[11px] font-medium text-[#1E3A5F] hover:bg-[#F3F2EE]"
                    >
                      Google Maps
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {dealer.websiteUrl && (
                    <a
                      href={dealer.websiteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-[#E5E3DD] bg-white px-2 py-1 text-[11px] font-medium text-[#374151] hover:bg-[#F3F2EE]"
                    >
                      Website
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SECTION 2: RFQ Composer, Quotation Inbox & AI Negotiation Assistant */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: New RFQ Form + Tracked RFQ List */}
        <div className="space-y-4 lg:col-span-5">
          <form
            onSubmit={handleCreateCustomRfq}
            className="rounded-lg border border-[#E5E3DD] bg-white p-4"
          >
            <h3 className="font-display text-sm font-bold text-[#141518]">
              Draft New Request for Quotation (RFQ)
            </h3>
            <div className="mt-3 space-y-2.5">
              <label className="block text-[11px] font-medium text-[#5F6168]">
                Vendor / Dealer Name
                <input
                  type="text"
                  required
                  value={newVendorName}
                  onChange={(e) => setNewVendorName(e.target.value)}
                  placeholder="e.g. Bajaj Electronics Jubilee Hills"
                  className="mt-1 w-full rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2.5 py-1.5 text-xs text-[#141518]"
                />
              </label>
              <label className="block text-[11px] font-medium text-[#5F6168]">
                Vendor Email (Optional)
                <input
                  type="email"
                  value={newVendorEmail}
                  onChange={(e) => setNewVendorEmail(e.target.value)}
                  placeholder="sales@dealer.in"
                  className="mt-1 w-full rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2.5 py-1.5 text-xs text-[#141518]"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-[11px] font-medium text-[#5F6168]">
                  Product / Service Scope
                  <input
                    type="text"
                    required
                    value={newScope}
                    onChange={(e) => setNewScope(e.target.value)}
                    placeholder="65-inch OLED TV"
                    className="mt-1 w-full rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2.5 py-1.5 text-xs text-[#141518]"
                  />
                </label>
                <label className="block text-[11px] font-medium text-[#5F6168]">
                  Exact Model Code
                  <input
                    type="text"
                    value={newModel}
                    onChange={(e) => setNewModel(e.target.value)}
                    placeholder="e.g. OLED65B46LA"
                    className="mt-1 w-full rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2.5 py-1.5 font-mono text-xs text-[#141518]"
                  />
                </label>
              </div>

              {/* Privacy Guard for Max Budget */}
              <div className="rounded border border-[#E5E3DD] bg-[#FAF9F6] p-2.5">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#141518]">
                  <input
                    type="checkbox"
                    checked={includeMaxBudget}
                    onChange={(e) => setIncludeMaxBudget(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#1E3A5F]"
                  />
                  <span>Explicitly disclose my max budget in RFQ</span>
                </label>
                <p className="mt-1 text-[10px] text-[#5F6168]">
                  Privacy default: OFF. Vendors will not see your budget ceiling unless you opt in.
                </p>
                {includeMaxBudget && (
                  <input
                    type="number"
                    min={1000}
                    step={5000}
                    value={maxBudgetInput}
                    onChange={(e) => setMaxBudgetInput(e.target.value)}
                    className="mt-2 w-full rounded border border-[#E5E3DD] bg-white px-2.5 py-1 font-mono text-xs text-[#141518]"
                  />
                )}
              </div>

              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[#1E3A5F] py-2 text-xs font-semibold text-white hover:bg-[#162C49]"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Generate Privacy-Safe RFQ Draft
              </button>
            </div>
          </form>

          {/* Quotation Lifecycle List */}
          <div className="rounded-lg border border-[#E5E3DD] bg-white p-4">
            <h3 className="font-display text-sm font-bold text-[#141518]">
              Quotation Tracker ({quotations.length})
            </h3>
            {quotations.length === 0 ? (
              <p className="mt-2 text-xs text-[#5F6168]">
                No RFQs drafted yet. Click “Draft RFQ” on any local dealer or product above.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {quotations.map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setSelectedRfqId(q.id)}
                    className={`w-full rounded-md border p-3 text-left transition-colors ${
                      selectedRfq?.id === q.id
                        ? 'border-[#1E3A5F] bg-[#1E3A5F]/5'
                        : 'border-[#E5E3DD] bg-white hover:bg-[#FAF9F6]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-[#141518]">
                          {q.vendorName}
                        </div>
                        <div className="truncate text-[11px] text-[#5F6168]">{q.productOrScope}</div>
                      </div>
                      <span
                        className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                          STATUS_COLORS[q.status]
                        }`}
                      >
                        {q.status}
                      </span>
                    </div>
                    {(q.revisedPriceInr || q.quotedPriceInr) && (
                      <div className="mt-1.5 font-mono text-xs font-semibold text-[#047857] tabular-nums">
                        Quote: {formatInr(q.revisedPriceInr || q.quotedPriceInr || 0)}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Active RFQ Inspector, Approval Gate, Reply Extraction & Negotiation */}
        <div className="space-y-4 lg:col-span-7">
          {selectedRfq ? (
            <div className="rounded-lg border border-[#E5E3DD] bg-white p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E3DD] pb-4">
                <div>
                  <h3 className="font-display text-base font-bold text-[#141518]">
                    {selectedRfq.vendorName}
                  </h3>
                  <p className="text-xs text-[#5F6168]">
                    {selectedRfq.productOrScope}
                    {selectedRfq.modelNumber ? ` · Model ${selectedRfq.modelNumber}` : ''}
                  </p>
                </div>

                <label className="flex items-center gap-2 text-xs text-[#5F6168]">
                  Status
                  <select
                    value={selectedRfq.status}
                    onChange={(e) =>
                      onUpsertQuotation({
                        ...selectedRfq,
                        status: e.target.value as QuotationStatus,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2 py-1 text-xs font-semibold text-[#141518]"
                  >
                    {QUOTATION_STATUS_FLOW.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Editable RFQ Draft */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#141518]">
                    RFQ Email Draft{' '}
                    <span className="font-normal text-[#5F6168]">
                      ({selectedRfq.disclosedMaxBudget ? 'Budget disclosed' : 'Max budget hidden'})
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setApprovalModalRfq(selectedRfq)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#162C49]"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Review & Approve RFQ
                  </button>
                </div>
                <input
                  type="text"
                  aria-label="RFQ email subject"
                  value={selectedRfq.subject}
                  onChange={(e) =>
                    onUpsertQuotation({ ...selectedRfq, subject: e.target.value })
                  }
                  className="w-full rounded border border-[#E5E3DD] bg-[#F7F6F3] px-3 py-1.5 text-xs font-medium text-[#141518]"
                />
                <textarea
                  rows={8}
                  aria-label="RFQ email body"
                  value={selectedRfq.body}
                  onChange={(e) => onUpsertQuotation({ ...selectedRfq, body: e.target.value })}
                  className="w-full rounded border border-[#E5E3DD] bg-[#FAF9F6] p-3 font-mono text-[11px] leading-relaxed text-[#141518]"
                />
              </div>

              {/* Quotation Inbox: Log/Extract Vendor Reply */}
              <div className="space-y-3 border-t border-[#E5E3DD] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-[#141518]">
                      Quotation Inbox — Extract Vendor Reply or Attachment
                    </h4>
                    <p className="text-[11px] text-[#5F6168]">
                      Paste a vendor reply email or upload a PDF/image quote to extract itemized INR
                      pricing with Gemini.
                    </p>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#E5E3DD] bg-[#F7F6F3] px-2.5 py-1.5 text-xs font-medium text-[#141518] hover:bg-[#ECEAE3]">
                    <Upload className="h-3.5 w-3.5" />
                    Upload PDF / Image
                    <input
                      type="file"
                      accept=".pdf,image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleExtractVendorReply(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>

                <textarea
                  rows={3}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Paste vendor quotation email text here (e.g. 'Net price ₹1,08,500 inclusive of 18% GST + free wall mount installation, valid 7 days')..."
                  className="w-full rounded border border-[#E5E3DD] bg-[#FAF9F6] p-2.5 text-xs text-[#141518]"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={extractingReply}
                    onClick={() => handleExtractVendorReply()}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#141518] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2A2C32] disabled:opacity-60"
                  >
                    {extractingReply ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    Extract Quotation with Gemini
                  </button>

                  <label className="flex items-center gap-1.5 text-xs text-[#5F6168]">
                    Or log quoted ₹:
                    <input
                      type="number"
                      min={0}
                      step={500}
                      value={selectedRfq.quotedPriceInr || ''}
                      onChange={(e) =>
                        onUpsertQuotation({
                          ...selectedRfq,
                          quotedPriceInr: Math.max(0, Number(e.target.value) || 0),
                          status:
                            Number(e.target.value) > 0 ? 'Quotation received' : selectedRfq.status,
                          updatedAt: new Date().toISOString(),
                        })
                      }
                      placeholder="112000"
                      className="w-28 rounded border border-[#E5E3DD] bg-white px-2 py-1 font-mono text-xs text-[#141518] tabular-nums"
                    />
                  </label>
                </div>

                {selectedRfq.quotationExtraction && (
                  <div className="rounded-md border border-[#A7F3D0] bg-[#ECFDF5]/60 p-3 text-xs">
                    <div className="flex items-center justify-between font-semibold text-[#065F46]">
                      <span>Extracted Quote: {selectedRfq.quotationExtraction.vendorName}</span>
                      <span className="font-mono text-sm tabular-nums">
                        {formatInr(selectedRfq.quotationExtraction.totalInr)}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-[#047857]">
                      Subtotal {formatInr(selectedRfq.quotationExtraction.subtotalInr)} + GST{' '}
                      {formatInr(selectedRfq.quotationExtraction.taxInr)} ·{' '}
                      {selectedRfq.quotationExtraction.lineItems.length} line items
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onAddQuoteToBudget(selectedRfq, selectedRfq.quotationExtraction!.totalInr)
                      }
                      className="mt-2 inline-flex items-center gap-1 rounded bg-[#047857] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#065F46]"
                    >
                      <IndianRupee className="h-3 w-3" />
                      Accept Quote & Add to Project Budget
                    </button>
                  </div>
                )}
              </div>

              {/* AI Negotiation Assistant */}
              <div className="space-y-3 border-t border-[#E5E3DD] pt-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#141518]">
                    <Scale className="h-4 w-4 text-[#1E3A5F]" />
                    AI Negotiation Assistant
                  </div>
                  <button
                    type="button"
                    onClick={() => handleGenerateNegotiationDraft(selectedRfq)}
                    className="inline-flex items-center gap-1 rounded border border-[#1E3A5F] bg-[#1E3A5F]/5 px-2.5 py-1 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white"
                  >
                    Draft Counter-Offer Email
                  </button>
                </div>

                <div className="flex flex-wrap gap-4 text-xs text-[#374151]">
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={askPackageDiscount}
                      onChange={(e) => setAskPackageDiscount(e.target.checked)}
                      className="accent-[#1E3A5F]"
                    />
                    Package discount
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={askFreeInstall}
                      onChange={(e) => setAskFreeInstall(e.target.checked)}
                      className="accent-[#1E3A5F]"
                    />
                    Free delivery & installation
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={askExtendedWarranty}
                      onChange={(e) => setAskExtendedWarranty(e.target.checked)}
                      className="accent-[#1E3A5F]"
                    />
                    Extended warranty
                  </label>
                </div>

                {selectedRfq.negotiationBody && (
                  <div className="space-y-2 rounded-md border border-[#DDD6FE] bg-[#F5F3FF]/50 p-3">
                    <div className="text-xs font-semibold text-[#5B21B6]">
                      {selectedRfq.negotiationSubject}
                    </div>
                    <pre className="whitespace-pre-wrap font-mono text-[11px] text-[#141518]">
                      {selectedRfq.negotiationBody}
                    </pre>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard
                          ?.writeText(
                            `Subject: ${selectedRfq.negotiationSubject}\n\n${selectedRfq.negotiationBody}`
                          )
                          .catch(() => {});
                        setNotice('Copied approved negotiation email to clipboard.');
                      }}
                      className="inline-flex items-center gap-1 rounded bg-[#6D28D9] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#5B21B6]"
                    >
                      <ClipboardCopy className="h-3 w-3" />
                      Copy Negotiation Email
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-[#E5E3DD] bg-white p-8 text-center">
              <FileText className="mx-auto h-8 w-8 text-[#8C887E]" />
              <h3 className="mt-3 font-display text-base font-semibold text-[#141518]">
                Select or draft an RFQ to manage vendor quotations
              </h3>
              <p className="mt-1 text-xs text-[#5F6168]">
                Every quotation request protects your maximum budget by default and requires explicit
                user review before dispatch.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Explicit User Approval Confirmation Modal */}
      {approvalModalRfq && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Approve RFQ Dispatch"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="w-full max-w-lg rounded-lg border border-[#E5E3DD] bg-white p-5 shadow-xl">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#1E3A5F]" />
              <div>
                <h3 className="font-display text-base font-bold text-[#141518]">
                  Confirm RFQ Approval — {approvalModalRfq.vendorName}
                </h3>
                <p className="mt-1 text-xs text-[#5F6168]">
                  Verify recipient, model specification, and privacy settings before exporting this
                  quotation request. NestFlow AI never auto-sends emails without your confirmation.
                </p>
              </div>
            </div>

            <div className="mt-4 rounded-md border border-[#E5E3DD] bg-[#FAF9F6] p-3 text-xs space-y-1">
              <div>
                <span className="text-[#5F6168]">Vendor:</span>{' '}
                <strong className="text-[#141518]">{approvalModalRfq.vendorName}</strong>
              </div>
              <div>
                <span className="text-[#5F6168]">Subject:</span>{' '}
                <strong className="text-[#141518]">{approvalModalRfq.subject}</strong>
              </div>
              <div>
                <span className="text-[#5F6168]">Budget Privacy:</span>{' '}
                <strong className="text-[#047857]">
                  {approvalModalRfq.disclosedMaxBudget
                    ? 'Max budget explicitly included by user'
                    : 'Max budget kept confidential'}
                </strong>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setApprovalModalRfq(null)}
                className="rounded-md border border-[#E5E3DD] px-3 py-2 text-xs font-medium text-[#5F6168] hover:bg-[#F7F6F3]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleApproveAndExport(approvalModalRfq, 'eml')}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#1E3A5F] px-3 py-2 text-xs font-semibold text-[#1E3A5F] hover:bg-[#1E3A5F]/5"
              >
                <Download className="h-3.5 w-3.5" />
                Approve & Download .eml
              </button>
              <button
                type="button"
                onClick={() => handleApproveAndExport(approvalModalRfq, 'copy')}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#1E3A5F] px-3 py-2 text-xs font-semibold text-white hover:bg-[#162C49]"
              >
                <ClipboardCopy className="h-3.5 w-3.5" />
                Approve & Copy Email
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
