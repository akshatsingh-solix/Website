// CRM building blocks: money, stage chips, the filter bar and the deal and company drawers.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Building2, Clock, ExternalLink, Loader2, Pencil, Save, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { fetchCrmCompany, fetchCrmDeal, formatApiError, patchCrmDeal } from "@/lib/adminApi";
import { Badge, canAccess, fmtDate, inputCls, selectCls } from "@/components/admin/kit";
import { useAdmin } from "@/components/admin/AdminAuth";

export const money = (v, { short = true } = {}) => {
  if (v === null || v === undefined) return "—";
  const n = Number(v);
  if (short && Math.abs(n) >= 1e6) return `$${(n / 1e6).toFixed(Math.abs(n) >= 1e7 ? 1 : 2)}M`;
  if (short && Math.abs(n) >= 1e4) return `$${Math.round(n / 1e3)}K`;
  return `$${Math.round(n).toLocaleString()}`;
};
export const pct = (v) => (v === null || v === undefined ? "—" : `${Math.round(v * 100)}%`);
export const num = (v) => (v === null || v === undefined ? "—" : Math.round(v).toLocaleString());
export const days = (v) => (v === null || v === undefined ? "—" : `${Math.round(v)} d`);

/** Format one measure by its kind. */
export const fmtMeasure = (m, v) => (["win_rate"].includes(m) ? pct(v) : m === "avg_days_to_close" ? days(v)
  : ["won_amount", "open_amount", "weighted_amount", "amount", "lost_amount", "avg_won", "arr"].includes(m) ? money(v) : num(v));

const GROUP_TONE = {
  open: "border-sky-400/40 bg-sky-400/10 text-sky-200",
  won: "border-emerald-400/40 bg-emerald-400/10 text-emerald-200",
  lost: "border-red-400/30 bg-red-400/10 text-red-200",
  no_opp: "border-line/15 bg-line/5 text-muted-foreground",
  review: "border-amber-400/40 bg-amber-400/10 text-amber-200",
};
export const DealStage = ({ deal }) => <Badge className={GROUP_TONE[deal.stage_group] || GROUP_TONE.open}>{deal.stage_label || "No stage"}</Badge>;

export const Delta = ({ value, isPct = true, invert = false }) => {
  if (value === null || value === undefined || value === 0) return <span className="text-xs text-muted-foreground">—</span>;
  const up = value > 0;
  const good = invert ? !up : up;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn("inline-flex items-center gap-0.5 font-mono text-xs tabular-nums", good ? "text-emerald-300" : "text-red-300")}>
      <Icon className="h-3 w-3" />{isPct ? `${Math.abs(Math.round(value * 100))}%` : money(Math.abs(value))}
    </span>
  );
};

/** Little flags for a deal's data problems, so old and partial records are never mistaken for complete ones. */
export const DealFlags = ({ deal }) => (
  <span className="inline-flex flex-wrap gap-1">
    {deal.legacy && <Badge className="border-line/15 bg-line/5 text-muted-foreground" title="Created before the legacy cut-off: some details may be missing">Old record</Badge>}
    {deal.overdue && <Badge className="border-amber-400/40 bg-amber-400/10 text-amber-200" title="Close date has passed">Overdue</Badge>}
    {deal.stalled && <Badge className="border-orange-400/40 bg-orange-400/10 text-orange-200" title={`In this stage for ${deal.days_in_stage || "many"} days`}>Stalled</Badge>}
    {deal.quality && deal.quality !== "complete" && <Badge className="border-line/15 bg-line/5 text-muted-foreground" title={`Missing: ${(deal.gaps || []).join(", ")}`}>{deal.quality === "sparse" ? "Few details" : "Some details missing"}</Badge>}
  </span>
);

export const PRESETS = [
  { key: "this_month", label: "This month" }, { key: "this_quarter", label: "This quarter" }, { key: "last_quarter", label: "Last quarter" },
  { key: "ytd", label: "Year to date" }, { key: "last_year", label: "Last year" }, { key: "last_12_months", label: "Last 12 months" },
  { key: "last_30_days", label: "Last 30 days" }, { key: "last_90_days", label: "Last 90 days" }, { key: "next_quarter", label: "Next quarter" },
  { key: "all", label: "All time" }, { key: "custom", label: "Custom dates" },
];

const Select = ({ value, onChange, options, label, testId }) => (
  <select aria-label={label} value={value || ""} onChange={(e) => onChange(e.target.value || null)} className={cn(selectCls, "max-w-[180px]")} data-testid={testId}>
    <option value="">{label}: all</option>
    {options.map((o) => (typeof o === "string" ? <option key={o} value={o}>{o}</option> : <option key={o.key} value={o.key}>{o.label}</option>))}
  </select>
);

/** Rep, product family, region, deal type and outcome filters, shared by every CRM view. */
export const CrmFilters = ({ meta, value, onChange, show = ["owner", "family", "region", "deal_type", "stage_group"] }) => {
  if (!meta) return null;
  const set = (k) => (v) => onChange({ ...value, [k]: v });
  const groups = Object.entries(meta.stage_groups || {}).map(([key, label]) => ({ key, label }));
  const active = show.some((k) => value[k]);
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="crm-filters">
      {show.includes("owner") && meta.scope?.scope !== "own" && <Select label="Rep" value={value.owner} onChange={set("owner")} options={meta.owners || []} testId="crm-filter-owner" />}
      {show.includes("family") && <Select label="Product" value={value.family} onChange={set("family")} options={meta.families || []} />}
      {show.includes("region") && <Select label="Region" value={value.region} onChange={set("region")} options={meta.regions || []} />}
      {show.includes("deal_type") && <Select label="Type" value={value.deal_type} onChange={set("deal_type")} options={meta.deal_types || []} />}
      {show.includes("stage_group") && <Select label="Outcome" value={value.stage_group} onChange={set("stage_group")} options={groups} />}
      {active && <Button variant="ghost" size="sm" onClick={() => onChange(Object.fromEntries(Object.keys(value).map((k) => [k, show.includes(k) ? null : value[k]])))}><X /> Clear</Button>}
    </div>
  );
};

export const PeriodPicker = ({ value, onChange, presets = PRESETS }) => (
  <div className="flex flex-wrap items-center gap-2">
    <select aria-label="Period" value={value.preset || "ytd"} onChange={(e) => onChange({ ...value, preset: e.target.value })} className={selectCls} data-testid="crm-period">
      {presets.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
    </select>
    {value.preset === "custom" && (
      <>
        <Input type="date" aria-label="From" className={cn(inputCls, "w-[150px]")} value={value.start || ""} onChange={(e) => onChange({ ...value, start: e.target.value })} />
        <Input type="date" aria-label="To" className={cn(inputCls, "w-[150px]")} value={value.end || ""} onChange={(e) => onChange({ ...value, end: e.target.value })} />
      </>
    )}
  </div>
);

export const periodParams = (p) => (p.preset === "custom" ? { start: p.start, end: p.end } : { preset: p.preset });

const Row = ({ label, children }) => (children !== null && children !== undefined && children !== "" ? (
  <div className="grid grid-cols-3 gap-3 border-b border-line/5 py-2 text-sm">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="col-span-2 break-words text-foreground">{children}</dd>
  </div>
) : null);

const EventLine = ({ e }) => {
  const detail = e.field === "amount" ? `${money(e.from)} → ${money(e.to)}`
    : e.field === "close_date" ? `${fmtDate(e.from)} → ${fmtDate(e.to)}`
      : e.field === "stage" ? [e.from_label, e.to_label].filter(Boolean).join(" → ")
        : e.kind === "note" ? (e.text || e.note) : e.field === "owner" ? `${e.from || "—"} → ${e.to || "—"}` : null;
  return (
    <li className="flex gap-3 border-b border-line/5 py-2 text-sm last:border-0">
      <span className="w-24 shrink-0 font-mono text-[11px] text-muted-foreground">{fmtDate(e.at)}</span>
      <span className="min-w-0">
        <span className="font-medium text-foreground">{e.label}</span>
        {detail && <span className="text-muted-foreground"> · {detail}</span>}
        {e.by && <span className="text-muted-foreground"> ({e.by})</span>}
        {e.source === "derived" && <span className="ml-1 text-[11px] text-muted-foreground">from the deal's dates</span>}
      </span>
    </li>
  );
};

// Only say Digiprise gets an edit when the server says it queued a push for it (two-way sync on).
export const savedToast = (res) => (res?.digiprise_push === true ? "Saved. Digiprise gets the change." : "Saved.");

/** One deal: details, gaps, history, and the edits a rep may make (sent on to Digiprise when two-way sync is on). */
export const DealDrawer = ({ dealId, onClose, onChanged }) => {
  const { user } = useAdmin();
  const canEdit = canAccess(user, "crm", "edit");
  const [data, setData] = useState(null);
  const [edit, setEdit] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => fetchCrmDeal(dealId).then(setData).catch((e) => toast.error(formatApiError(e)));
  useEffect(() => { setData(null); setEdit(null); if (dealId) load(); }, [dealId]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (body) => {
    setBusy(true);
    try {
      const res = await patchCrmDeal(dealId, body);
      toast.success(savedToast(res));
      setEdit(null);
      setNote("");
      await load();
      onChanged?.();
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setBusy(false);
    }
  };

  const d = data?.deal;
  return (
    <Sheet open={!!dealId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" data-testid="crm-deal-drawer">
        {!d ? <div className="grid h-40 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div> : (
          <>
            <SheetHeader>
              <SheetTitle className="pr-6 font-display text-xl">{d.name}</SheetTitle>
              <SheetDescription className="flex flex-wrap items-center gap-2">
                <DealStage deal={d} />
                <span className="font-display text-lg text-foreground">{money(d.amount, { short: false })}</span>
                {d.owner && <span>· {d.owner}{d.owner_active === false ? " (left)" : ""}</span>}
              </SheetDescription>
            </SheetHeader>

            {(d.warnings || []).length > 0 && (
              <div className="mt-4 space-y-1 rounded-xl border border-amber-400/30 bg-amber-400/5 p-3 text-sm text-amber-100">
                {d.warnings.map((w) => <p key={w} className="flex gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{w}</p>)}
              </div>
            )}
            {(d.gaps || []).length > 0 && <p className="mt-3 text-xs text-muted-foreground">Not recorded in Digiprise: {d.gaps.join(", ")}</p>}

            {canEdit && !edit && (
              <div className="mt-4 flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setEdit({ stage: d.stage === "unknown" ? "" : d.stage, amount: d.amount ?? "", close_date: d.close_date || "", next_step: d.next_step || "" })} data-testid="crm-deal-edit"><Pencil /> Update deal</Button>
              </div>
            )}
            {edit && (
              <div className="mt-4 grid gap-3 rounded-xl border border-line/10 p-4">
                <label className="text-xs text-muted-foreground">Stage
                  <select className={cn(selectCls, "mt-1 w-full")} value={edit.stage} onChange={(e) => setEdit({ ...edit, stage: e.target.value })}>
                    <option value="">Choose…</option>
                    {(data.stages || []).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs text-muted-foreground">Amount (USD)<Input type="number" min="0" className={cn(inputCls, "mt-1")} value={edit.amount} onChange={(e) => setEdit({ ...edit, amount: e.target.value })} /></label>
                  <label className="text-xs text-muted-foreground">Close date<Input type="date" className={cn(inputCls, "mt-1")} value={edit.close_date} onChange={(e) => setEdit({ ...edit, close_date: e.target.value })} /></label>
                </div>
                <label className="text-xs text-muted-foreground">Next step<Input className={cn(inputCls, "mt-1")} value={edit.next_step} onChange={(e) => setEdit({ ...edit, next_step: e.target.value })} /></label>
                <div className="flex gap-2">
                  <Button size="sm" disabled={busy} onClick={() => save({ ...(edit.stage && edit.stage !== d.stage ? { stage: edit.stage } : {}), ...(edit.amount !== "" && Number(edit.amount) !== d.amount ? { amount: Number(edit.amount) } : {}), ...(edit.close_date && edit.close_date !== d.close_date ? { close_date: edit.close_date } : {}), ...(edit.next_step !== (d.next_step || "") ? { next_step: edit.next_step } : {}) })}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save</Button>
                  <Button size="sm" variant="ghost" onClick={() => setEdit(null)}>Cancel</Button>
                </div>
              </div>
            )}

            <dl className="mt-5">
              <Row label="Company">{d.company_name && (data.company ? <span className="inline-flex items-center gap-1"><Building2 className="h-3.5 w-3.5" />{data.company.name}{data.company.is_customer ? " · customer" : ""}</span> : d.company_name)}</Row>
              <Row label="Close date">{d.close_date && fmtDate(d.close_date)}</Row>
              <Row label="Closed on">{d.closed_on && fmtDate(d.closed_on)}</Row>
              <Row label="Created">{d.created_date && fmtDate(d.created_date)}</Row>
              <Row label="Products">{(d.products || []).join(", ")}</Row>
              <Row label="Type">{d.deal_type !== "Not recorded" && d.deal_type}</Row>
              <Row label="Region">{[d.region, d.country].filter(Boolean).join(" · ")}</Row>
              <Row label="Pipeline">{d.pipeline}</Row>
              <Row label="Weighted">{d.weighted_amount != null && `${money(d.weighted_amount)} at ${pct(d.probability)}`}</Row>
              <Row label="In this stage">{d.stage_group === "open" && d.days_in_stage != null && `${d.days_in_stage} days`}</Row>
              <Row label="Next step">{d.next_step}</Row>
              <Row label="Currency">{d.currency_assumed ? "USD (not recorded, assumed)" : d.currency}</Row>
            </dl>

            {data.radar_company_id && (
              <Link to={`/admin/radar?account=${data.radar_company_id}`} className="mt-4 inline-flex items-center gap-1 text-sm text-primary-ink hover:underline"><ExternalLink className="h-3.5 w-3.5" /> Open the account in Radar</Link>
            )}

            {(data.contacts || []).length > 0 && (
              <section className="mt-6">
                <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">People</h3>
                <ul className="space-y-1 text-sm">{data.contacts.map((c) => <li key={c.id} className="flex items-center gap-2"><UserRound className="h-3.5 w-3.5 text-muted-foreground" />{c.name}{c.title ? <span className="text-muted-foreground"> · {c.title}</span> : null}{c.email ? <span className="text-muted-foreground"> · {c.email}</span> : null}</li>)}</ul>
              </section>
            )}

            <section className="mt-6">
              <h3 className="mb-2 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground"><Clock className="h-3 w-3" /> History</h3>
              {canEdit && (
                <div className="mb-3 flex gap-2">
                  <Textarea rows={2} placeholder="Add a note" value={note} onChange={(e) => setNote(e.target.value)} className="min-h-0 text-sm" />
                  <Button size="sm" disabled={!note.trim() || busy} onClick={() => save({ note: note.trim() })}>Add</Button>
                </div>
              )}
              <ul>{(data.events || []).map((e) => <EventLine key={e.id} e={e} />)}</ul>
              {!data.events?.length && <p className="text-sm text-muted-foreground">No changes recorded yet.</p>}
            </section>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
};

/** One company: totals, deals and people. */
export const CompanyDrawer = ({ companyId, onClose, onDeal }) => {
  const [data, setData] = useState(null);
  useEffect(() => { setData(null); if (companyId) fetchCrmCompany(companyId).then(setData).catch((e) => toast.error(formatApiError(e))); }, [companyId]);
  const c = data?.company;
  return (
    <Sheet open={!!companyId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" data-testid="crm-company-drawer">
        {!c ? <div className="grid h-40 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div> : (
          <>
            <SheetHeader>
              <SheetTitle className="pr-6 font-display text-xl">{c.name}</SheetTitle>
              <SheetDescription className="flex flex-wrap items-center gap-2">
                {c.is_customer && <Badge className={GROUP_TONE.won}>Customer</Badge>}
                {c.domain && <span>{c.domain}</span>}
                {c.owner && <span>· {c.owner}</span>}
              </SheetDescription>
            </SheetHeader>
            <div className="mt-5 grid grid-cols-3 gap-3">
              {[["Won", money(data.totals?.won_amount)], ["Open", money(data.totals?.open_amount)], ["Deals", num(data.totals?.count)]].map(([l, v]) => (
                <div key={l} className="rounded-xl border border-line/10 p-3"><p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">{l}</p><p className="mt-1 font-display text-lg">{v}</p></div>
              ))}
            </div>
            <dl className="mt-5">
              <Row label="Industry">{c.industry}</Row>
              <Row label="Country">{[c.city, c.country].filter(Boolean).join(", ")}</Row>
              <Row label="Revenue">{c.revenue_musd != null && `$${c.revenue_musd}M`}</Row>
              <Row label="Employees">{c.employees != null && num(c.employees)}</Row>
              <Row label="Last activity">{c.last_activity && fmtDate(c.last_activity)}</Row>
            </dl>
            {data.radar && <Link to={`/admin/radar?account=${data.radar.id}`} className="mt-4 inline-flex items-center gap-1 text-sm text-primary-ink hover:underline"><ExternalLink className="h-3.5 w-3.5" /> Radar: {data.radar.status || "account"}</Link>}
            <section className="mt-6">
              <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Deals</h3>
              <ul className="space-y-1">{(data.deals || []).map((d) => (
                <li key={d.id}><button type="button" onClick={() => onDeal?.(d.id)} className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-line/5">
                  <span className="truncate">{d.name}</span><span className="flex shrink-0 items-center gap-2"><DealStage deal={d} /><span className="font-mono text-xs">{money(d.amount)}</span></span>
                </button></li>
              ))}</ul>
              {!data.deals?.length && <p className="text-sm text-muted-foreground">No deals.</p>}
            </section>
            {(data.contacts || []).length > 0 && (
              <section className="mt-6">
                <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">People ({data.contacts.length})</h3>
                <ul className="space-y-1 text-sm">{data.contacts.slice(0, 40).map((p) => <li key={p.id}>{p.name}{p.title ? <span className="text-muted-foreground"> · {p.title}</span> : null}</li>)}</ul>
              </section>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
};

/** Digiprise context for a person or company, shown inside lead and account drawers. */
export const CrmContext = ({ email, domain, radarCompanyId }) => {
  const { user } = useAdmin();
  const [data, setData] = useState(null);
  const [deal, setDeal] = useState(null);
  const allowed = canAccess(user, "crm");
  useEffect(() => {
    setData(null);
    if (!allowed || !(email || domain || radarCompanyId)) return;
    import("@/lib/adminApi").then(({ fetchCrmLookup }) => fetchCrmLookup({ email, domain, radar_company_id: radarCompanyId })).then(setData).catch(() => {});
  }, [email, domain, radarCompanyId, allowed]);
  if (!allowed || !data?.found) return null;
  const open = (data.deals || []).filter((d) => d.stage_group === "open");
  return (
    <section className="mt-6 rounded-xl border border-line/10 p-4" data-testid="crm-context">
      <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">In Digiprise</h3>
      <p className="text-sm">
        {data.company?.name || "Company"}
        {data.company?.is_customer && <Badge className={cn(GROUP_TONE.won, "ml-2")}>Customer</Badge>}
        {open.length > 0 && <Badge className={cn(GROUP_TONE.open, "ml-2")}>{open.length} open deal{open.length > 1 ? "s" : ""}</Badge>}
      </p>
      {data.company?.owner && <p className="mt-1 text-xs text-muted-foreground">Owner: {data.company.owner}</p>}
      <ul className="mt-2 space-y-1">{(data.deals || []).slice(0, 6).map((d) => (
        <li key={d.id}><button type="button" onClick={() => setDeal(d.id)} className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-sm hover:bg-line/5">
          <span className="truncate">{d.name}</span><span className="flex shrink-0 items-center gap-2"><DealStage deal={d} /><span className="font-mono text-xs">{money(d.amount)}</span></span>
        </button></li>
      ))}</ul>
      <DealDrawer dealId={deal} onClose={() => setDeal(null)} />
    </section>
  );
};

export const downloadBlob = (blob, name) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};
