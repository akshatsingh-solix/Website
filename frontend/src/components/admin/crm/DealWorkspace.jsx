// Deal workspace: the full deal page and its quick look (a drawer). Amount and weighted value, a clickable stage
// stepper with each stage's %, product lines with per-line weighted value and how it was worked out, people with
// roles and the primary contact, the account and company, timeline, tasks, the buying checklist (MEDDIC), the
// discount approval banner and where the deal stands with Digiprise.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  CheckCircle2, Circle, ExternalLink, Loader2, MoreHorizontal, Pencil, Plus, ShieldAlert, Star, Trash2, Trophy, XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { CustomFieldsBox } from "@/components/admin/crm/CustomFields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  crmDealApproval, deleteCrmLink, fetchCrmActivities, fetchCrmDeal, fetchCrmDeals, fetchCrmTasks, formatApiError, patchCrmDeal, patchCrmTask,
} from "@/lib/adminApi";
import { Panel, canAccess, fmtDate, inputCls, selectCls } from "@/components/admin/kit";
import { CountUp, Segmented } from "@/components/admin/motion";
import { Stage } from "@/components/admin/Stage";
import { useAdmin } from "@/components/admin/AdminAuth";
import { Avatar, Chip, EmptyState, StageStepper, undoToast } from "@/components/admin/ui";
import { DealStage, money, pct, savedToast } from "@/components/admin/crmKit";
import { LinesDialog, SyncPill, Warn, dealPath, useCrm } from "@/components/admin/crm/crmShared";
import { useDealMover } from "@/components/admin/crm/dealMover";
import { ContactPicker } from "@/components/admin/crm/CreateDialogs";

const ROLES = { primary: "Primary", champion: "Champion", economic_buyer: "Economic buyer", decision_maker: "Decision maker", technical_buyer: "Technical buyer",
  influencer: "Influencer", user: "User", blocker: "Blocker", other: "Other" };
const MEDDIC = [
  ["meddic_metrics", "Metrics", "What the customer will measure"], ["meddic_buyer", "Economic buyer", "Who signs"],
  ["meddic_criteria", "Decision criteria", "How they will choose"], ["meddic_process", "Decision process", "The steps to a signature"],
  ["meddic_pain", "Pain", "The problem worth paying to fix"], ["meddic_champion", "Champion", "Who sells for us inside"],
];
const TIMELINE_KINDS = [
  { key: "all", label: "All" }, { key: "stage", label: "Stages" }, { key: "money", label: "Amount and lines" }, { key: "note", label: "Notes" },
  { key: "activity", label: "Calls and emails" }, { key: "other", label: "Other" },
];
const kindOf = (e) => (e.activity ? "activity" : e.kind === "note" ? "note" : e.field === "stage" || ["stage_entered", "won", "lost", "no_opp", "reopened"].includes(e.kind) ? "stage"
  : ["amount", "lines", "weighting"].includes(e.field) || /amount|lines|approval|reweighted/.test(e.kind || "") ? "money" : "other");

const Section = ({ title, action, children, className }) => (
  <section className={cn("mt-6", className)}>
    <div className="mb-2 flex items-center justify-between gap-2">
      <h3 className="font-display text-base">{title}</h3>
      {action}
    </div>
    {children}
  </section>
);

/** "Pricing 75% × Services override 80% × rep 1.05 = $40K": how one line's weighted value is worked out. */
const breakdown = (w, stageLabel, cap) => {
  if (!w) return "No weighting yet";
  const parts = [`${stageLabel || "Stage"} ${pct(w.pct)}${w.override ? ` (${w.family} override)` : ""}`];
  if (w.rep_factor != null && Number(w.rep_factor) !== 1) parts.push(`rep ${Number(w.rep_factor).toFixed(2)}`);
  return `${parts.join(" × ")}${w.capped ? `, capped at ${pct(cap)}` : ""} = ${money(w.weighted, { short: false })}`;
};

const LinesTable = ({ deal, stageLabel, cap, compact }) => {
  const lines = deal.lines || [];
  const wl = Object.fromEntries((deal.weighting?.lines || []).map((w) => [w.line_id, w]));
  if (!lines.length) return <p className="text-sm text-muted-foreground">No product lines. {deal.products?.length ? `Digiprise names: ${deal.products.join(", ")}.` : ""}</p>;
  return (
    <div className="overflow-x-auto">
      <table className={cn("w-full text-sm", !compact && "min-w-[680px]")} data-testid="crm-deal-lines">
        <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          <th className="py-2">Product</th>{!compact && <><th>Line</th><th className="text-right">Qty</th><th className="text-right">Unit price</th><th className="text-right">Term</th><th className="text-right">Discount</th></>}
          <th className="text-right">Value</th><th className="text-right">Weighted</th>
        </tr></thead>
        <tbody>{lines.map((l) => {
          const w = wl[l.id];
          return (
            <tr key={l.id} className="border-t border-line/5">
              <td className="py-2">
                <span className="font-medium">{l.product}</span>
                {l.source === "inferred" && !l.confirmed && <Chip tone="blue" className="ml-2" confidence={l.confidence} title={l.evidence || "Suggested from the Digiprise data: confirm the value"}>Suggested</Chip>}
                {compact && <span className="block text-xs text-muted-foreground">{l.family}</span>}
              </td>
              {!compact && <>
                <td className="text-muted-foreground">{l.family}</td>
                <td className="text-right font-mono tabular-nums">{l.qty ?? "—"}</td>
                <td className="text-right font-mono tabular-nums">{l.unit_price != null ? money(l.unit_price, { short: false }) : "—"}</td>
                <td className="text-right text-muted-foreground">{l.term_months ? `${l.term_months} mo` : "—"}</td>
                <td className={cn("text-right font-mono tabular-nums", (l.discount_pct || 0) > 0 && "text-amber-300")}>{l.discount_pct ? `${l.discount_pct}%` : "—"}</td>
              </>}
              <td className="text-right font-mono tabular-nums">{money(l.value_usd ?? l.value, { short: false })}{l.currency && l.currency !== "USD" && <span className="block text-[10px] text-muted-foreground">{l.currency} {Math.round(l.value).toLocaleString()}</span>}</td>
              <td className="text-right font-mono tabular-nums"><span className="cursor-help border-b border-dotted border-line/30" title={breakdown(w, stageLabel, cap)}>{w ? money(w.weighted) : "—"}</span></td>
            </tr>
          );
        })}</tbody>
        <tfoot><tr className="border-t border-line/15 font-medium">
          <td className="py-2" colSpan={compact ? 1 : 6}>Total</td>
          <td className="text-right font-mono tabular-nums">{money(deal.amount, { short: false })}</td>
          <td className="text-right font-mono tabular-nums">{money(deal.weighted_amount)}</td>
        </tr></tfoot>
      </table>
    </div>
  );
};

const ApprovalBanner = ({ deal, onDone }) => {
  const a = deal.approval;
  const [busy, setBusy] = useState(false);
  if (!a || a.status === "approved") return null;
  const act = async (action) => {
    setBusy(true);
    try { await crmDealApproval(deal.id, { action }); toast.success(action === "approve" ? "Discount approved" : action === "reject" ? "Sent back" : "Approval requested"); onDone(); }
    catch (e) { toast.error(e?.response?.status === 403 ? "Only the rep's manager or an admin can decide this." : formatApiError(e)); } finally { setBusy(false); }
  };
  const pending = a.status === "pending";
  return (
    <div className={cn("mt-4 flex flex-wrap items-center gap-3 rounded-xl border p-3 text-sm", pending ? "border-violet-400/40 bg-violet-400/5" : "border-red-400/30 bg-red-400/5")} data-testid="crm-approval-banner">
      <ShieldAlert className={cn("h-4 w-4 shrink-0", pending ? "text-violet-300" : "text-red-300")} />
      <p className="min-w-0 flex-1">
        {pending
          ? `A ${a.max_discount}% discount is above the ${a.threshold ?? 15}% limit and waits for approval${a.approver ? ` by ${a.approver}` : ""}. The deal cannot reach contract or won until then.`
          : `The ${a.max_discount}% discount was sent back${a.note ? `: ${a.note}` : "."} Lower it or ask again.`}
      </p>
      {pending ? (
        <span className="flex gap-2">
          <Button size="sm" disabled={busy} onClick={() => act("approve")}>Approve</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => act("reject")}>Send back</Button>
        </span>
      ) : <Button size="sm" variant="outline" disabled={busy} onClick={() => act("request")}>Ask again</Button>}
    </div>
  );
};

const EditDetails = ({ open, onOpenChange, deal, onSave }) => {
  const { meta } = useCrm();
  const [f, setF] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setF({ name: deal.name || "", close_date: deal.close_date || "", owner: deal.owner || "", forecast_category: deal.forecast_category || "", next_step: deal.next_step || "" }); }, [open, deal]);
  const save = async () => {
    const body = {};
    ["name", "close_date", "owner", "forecast_category", "next_step"].forEach((k) => { if ((f[k] || "") !== (deal[k] || "")) body[k] = f[k]; });
    if (!Object.keys(body).length) { onOpenChange(false); return; }
    setBusy(true);
    try { await onSave(body); onOpenChange(false); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg border-line/10 bg-background text-foreground">
        <DialogHeader><DialogTitle className="font-display">Edit deal</DialogTitle><DialogDescription>Changes are recorded in the deal's history.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          <label className="text-xs text-muted-foreground">Name<Input className={cn(inputCls, "mt-1")} value={f.name || ""} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs text-muted-foreground">Close date<Input type="date" className={cn(inputCls, "mt-1")} value={f.close_date || ""} onChange={(e) => setF({ ...f, close_date: e.target.value })} /></label>
            <label className="text-xs text-muted-foreground">Owner<select className={cn(selectCls, "mt-1 w-full")} value={f.owner || ""} onChange={(e) => setF({ ...f, owner: e.target.value })}>
              {!f.owner && <option value="">Not set</option>}{[...new Set([...(meta?.owners || []), deal.owner].filter(Boolean))].map((o) => <option key={o} value={o}>{o}</option>)}</select></label>
            <label className="text-xs text-muted-foreground">Forecast<select className={cn(selectCls, "mt-1 w-full")} value={f.forecast_category || ""} onChange={(e) => setF({ ...f, forecast_category: e.target.value })}>
              {!f.forecast_category && <option value="">Not set</option>}{Object.entries(meta?.forecast_categories || {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          </div>
          <label className="text-xs text-muted-foreground">Next step<Input className={cn(inputCls, "mt-1")} value={f.next_step || ""} onChange={(e) => setF({ ...f, next_step: e.target.value })} /></label>
        </div>
        <DialogFooter><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button disabled={busy} onClick={save}>{busy && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const People = ({ data, canEdit, onPatch, onChanged, compact }) => {
  const d = data.deal;
  const [linking, setLinking] = useState(false);
  const contacts = data.contacts || [];
  const remove = async (c) => {
    if (!c.link_id) return;
    try { await deleteCrmLink(c.link_id); toast.success(`${c.name || "Contact"} removed from the deal`); onChanged(); } catch (e) { toast.error(formatApiError(e)); }
  };
  return (
    <>
      {!contacts.length && <p className="text-sm text-muted-foreground">Nobody linked yet.{canEdit ? " Link the person you are talking to." : ""}</p>}
      <ul className="space-y-1" data-testid="crm-deal-people">{contacts.map((c) => (
        <li key={c.id} className="group flex items-center gap-2 rounded-lg px-1 py-1.5 text-sm">
          <Avatar name={c.name} email={c.email} size={26} />
          <span className="min-w-0 flex-1">
            <Link to={`/admin/crm/contacts/${c.id}`} className="block truncate hover:underline">{c.name || c.email}</Link>
            <span className="block truncate text-xs text-muted-foreground">{[c.title, c.email].filter(Boolean).join(" · ")}</span>
          </span>
          {c.primary ? <Chip tone="green" icon={Star}>Primary</Chip>
            : canEdit && <button type="button" title="Make primary" aria-label="Make primary" className="opacity-0 transition-opacity group-hover:opacity-100" onClick={() => onPatch({ primary_contact_id: c.id })}><Star className="h-3.5 w-3.5 text-muted-foreground" /></button>}
          {!compact && canEdit ? (
            <select aria-label="Role" className={cn(selectCls, "h-8 w-[130px] text-xs")} value={c.role || ""} onChange={(e) => onPatch({ contact_roles: [{ contact_id: c.id, role: e.target.value || null }] })}>
              <option value="">No role</option>{Object.entries(ROLES).filter(([k]) => k !== "primary").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          ) : c.role && <span className="text-xs text-muted-foreground">{ROLES[c.role] || c.role}</span>}
          {!compact && c.linked_by && <span className="hidden text-[10px] text-muted-foreground xl:inline" title="Who linked this person">{c.linked_by}</span>}
          {!compact && canEdit && !c.primary && c.link_id && <button type="button" aria-label="Remove from deal" className="opacity-0 transition-opacity group-hover:opacity-100" onClick={() => remove(c)}><Trash2 className="h-3.5 w-3.5 text-muted-foreground" /></button>}
        </li>
      ))}</ul>
      {canEdit && !compact && (
        <>
          <Button size="sm" variant="ghost" className="mt-1" onClick={() => setLinking(true)} disabled={!d.company_id}><Plus /> Link a person</Button>
          <Dialog open={linking} onOpenChange={setLinking}>
            <DialogContent className="max-w-lg border-line/10 bg-background text-foreground">
              <DialogHeader><DialogTitle className="font-display">Link a person</DialogTitle><DialogDescription>People at {data.company?.name || d.company_name}.</DialogDescription></DialogHeader>
              {data.company && <ContactPicker account={data.company} onChange={async (c) => { setLinking(false); if (c && !contacts.some((x) => x.id === c.id)) await onPatch({ contact_roles: [{ contact_id: c.id, role: null }] }); }} />}
            </DialogContent>
          </Dialog>
        </>
      )}
    </>
  );
};

const Timeline = ({ events, canEdit, onNote, compact }) => {
  const [kind, setKind] = useState("all");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const rows = events.filter((e) => kind === "all" || kindOf(e) === kind).slice(0, compact ? 8 : 200);
  const add = async () => { setBusy(true); try { await onNote(note.trim()); setNote(""); } finally { setBusy(false); } };
  return (
    <>
      {canEdit && (
        <div className="mb-3 flex gap-2">
          <Textarea rows={2} placeholder="Add a note (mention someone with @email)" value={note} onChange={(e) => setNote(e.target.value)} className="min-h-0 text-sm" data-testid="crm-deal-note" />
          <Button size="sm" disabled={!note.trim() || busy} onClick={add}>Add</Button>
        </div>
      )}
      {!compact && (
        <div className="mb-4"><Segmented label="Timeline shows" layoutId="crm-deal-timeline-kind" value={kind} onChange={setKind} options={TIMELINE_KINDS} /></div>
      )}
      <ol className="relative ml-2 border-l border-line/15" data-testid="crm-deal-timeline">{rows.map((e) => {
        const k = kindOf(e);
        const detail = e.activity ? e.text : e.field === "amount" ? `${money(e.from)} → ${money(e.to)}` : e.field === "close_date" ? `${fmtDate(e.from)} → ${fmtDate(e.to)}`
          : e.field === "stage" ? [e.from_label, e.to_label].filter(Boolean).join(" → ") : e.kind === "note" ? (e.text || e.note)
            : e.field === "owner" ? `${e.from || "—"} → ${e.to || "—"}` : e.text || null;
        const wd = e.weighted_after != null && e.weighted_before != null ? e.weighted_after - e.weighted_before : null;
        return (
          <li key={e.id} className="relative pb-5 pl-5">
            <span className={cn("absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-card",
              k === "stage" ? "bg-[var(--s1)]" : k === "money" ? "bg-[var(--s2)]" : k === "note" ? "bg-[var(--s3)]" : k === "activity" ? "bg-[var(--s4)]" : "bg-line/40")} />
            <p><span className="font-medium">{e.label}</span>{detail && <span className="text-muted-foreground"> · {detail}</span>}</p>
            <p className="text-[11px] text-muted-foreground">{fmtDate(e.at)}{e.by ? ` · ${e.by}` : ""}{wd ? ` · weighted ${wd > 0 ? "+" : "−"}${money(Math.abs(wd))}` : ""}{e.source === "derived" ? " · from the deal's dates" : ""}</p>
          </li>
        );
      })}</ol>
      {!rows.length && <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>}
    </>
  );
};

const Tasks = ({ dealId, tasks, onAdd, onChanged }) => {
  if (tasks === null) return <p className="text-sm text-muted-foreground">Tasks are not switched on yet.</p>;
  const open = tasks.filter((t) => t.status !== "done");
  const done = async (t) => {
    try {
      await patchCrmTask(t.id, { status: "done" });
      onChanged();
      undoToast(`Done: ${t.title}`, { onUndo: async () => { await patchCrmTask(t.id, { status: "open" }); onChanged(); } });
    } catch (e) { toast.error(formatApiError(e)); }
  };
  return (
    <>
      <ul className="space-y-1">{open.map((t) => (
        <li key={t.id} className="flex items-center gap-2 text-sm">
          <button type="button" aria-label="Mark done" onClick={() => done(t)}><Circle className="h-4 w-4 text-muted-foreground hover:text-teal" /></button>
          <span className="min-w-0 flex-1 truncate">{t.title}</span>
          <span className={cn("text-xs", t.due_at && t.due_at.slice(0, 10) < new Date().toISOString().slice(0, 10) ? "text-red-300" : "text-muted-foreground")}>{fmtDate(t.due_at)}</span>
        </li>
      ))}</ul>
      {!open.length && <p className="text-sm text-muted-foreground">No open tasks.</p>}
      {onAdd && <Button size="sm" variant="ghost" className="mt-1" onClick={() => onAdd(dealId)}><Plus /> Add task</Button>}
    </>
  );
};

/** One deal. `compact` is the quick look; the page shows everything. */
export const DealWorkspace = ({ dealId, compact, onClose }) => {
  const { user } = useAdmin();
  const crm = useCrm();
  const canEdit = canAccess(user, "crm", "edit");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [tasks, setTasks] = useState(undefined);
  const [acts, setActs] = useState([]);
  const [others, setOthers] = useState([]);
  const [linesOpen, setLinesOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [params, setParams] = useSearchParams();
  const askTab = compact ? null : params.get("tab");

  const load = useCallback(() => fetchCrmDeal(dealId).then((r) => { setData(r); setError(null); }).catch((e) => setError(e)), [dealId]);
  const loadWork = useCallback(() => {
    fetchCrmTasks({ deal_id: dealId }).then((r) => setTasks(r ? r.tasks || r.items || (Array.isArray(r) ? r : []) : null)).catch(() => setTasks(null));
    if (!compact) fetchCrmActivities({ deal_id: dealId }).then((r) => setActs(r ? r.activities || r.items || (Array.isArray(r) ? r : []) : [])).catch(() => setActs([]));
  }, [dealId, compact]);
  useEffect(() => { setData(null); setError(null); if (dealId) { load(); loadWork(); } }, [dealId, load, loadWork]);
  const d = data?.deal;
  useEffect(() => {
    if (compact || !d?.company_id) return;
    fetchCrmDeals({ company_id: d.company_id, stage_group: "open", per_page: 8 }).then((r) => setOthers((r.deals || []).filter((x) => x.id !== d.id))).catch(() => setOthers([]));
  }, [compact, d?.company_id, d?.id]);

  // Links from signals: ?tab=lines opens the product lines, ?tab=people scrolls to the people.
  useEffect(() => {
    if (!askTab || !d) return;
    if (askTab === "lines" && canEdit) setLinesOpen(true);
    if (askTab === "people") document.getElementById("crm-deal-people")?.scrollIntoView({ behavior: "smooth", block: "center" });
    const next = new URLSearchParams(params);
    next.delete("tab");
    setParams(next, { replace: true });
  }, [askTab, d?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const stages = useMemo(() => (data?.stages || []).filter((s) => s.key !== "stalled" && s.key !== "unknown").map((s) => ({ ...s, pct: s.pct ?? s.probability })), [data]);
  const mover = useDealMover({
    stages, approvalPct: crm.approvalPct,
    apply: (id, patch) => setData((cur) => (cur ? { ...cur, deal: { ...cur.deal, ...patch } } : cur)),
    onSaved: () => load(),
  });

  const patch = async (body) => {
    try { const r = await patchCrmDeal(dealId, body); setData(r); toast.success(savedToast(r)); return r; }
    catch (e) { toast.error(formatApiError(e)); throw e; }
  };

  if (error) {
    return <EmptyState title={error?.response?.status === 404 ? "This deal doesn't exist or isn't yours to see" : "Couldn't load the deal"} body={formatApiError(error)} action={{ label: "Go to the pipeline", to: "/admin/crm/pipeline" }} />;
  }
  if (!d) return <div className="grid h-40 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>;

  const entered = {};
  (data.events || []).forEach((e) => { const k = e.field === "stage" ? e.to : e.kind === "stage_entered" ? e.to || e.stage : null; if (k && !entered[k]) entered[k] = e.at; });
  const stepper = stages.map((s) => ({ ...s, note: s.group === "open" && entered[s.key] ? `since ${fmtDate(entered[s.key])}` : undefined, slow: s.key === d.stage && d.stalled }));
  const stageLabel = stages.find((s) => s.key === d.stage)?.label || d.stage_label;
  const events = [...(data.events || []), ...acts.filter((a) => !String(a.id).startsWith("note:") && !(data.events || []).some((e) => e.id === a.event_id)).map((a) => ({ id: `a:${a.id}`, activity: true, at: a.at, by: a.by, label: a.type ? a.type.charAt(0).toUpperCase() + a.type.slice(1) : "Activity", text: [a.text, a.outcome].filter(Boolean).join(" · ") }))]
    .sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
  const meddicDone = MEDDIC.filter(([k]) => d[k]).length;
  const won = stages.find((s) => s.group === "won");
  const lost = stages.find((s) => s.group === "lost");
  const cap = data.pipeline?.open_cap ?? 0.95;

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="text-sm text-muted-foreground">
          {data.company ? <Link className="hover:underline" to={`/admin/crm/accounts/${data.company.id}`}>{data.company.name}</Link> : d.company_name || "No account"}
          {data.organization && <> <span className="opacity-60">›</span> <Link className="hover:underline" to={`/admin/crm/companies/${data.organization.id}`}>{data.organization.name}</Link></>}
          {data.company?.placeholder && <Chip tone="amber" className="ml-2" title="The account for this deal is not certain yet">Account to check</Chip>}
        </p>
        <h1 className={cn("font-display font-medium tracking-tight", compact ? "text-xl" : "text-3xl")}>{d.name}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <DealStage deal={d} />
          <SyncPill deal={d} />
          {d.owner && <span className="inline-flex items-center gap-1.5 text-muted-foreground"><Avatar name={d.owner} size={22} />{d.owner}{d.owner_active === false ? " (left)" : ""}</span>}
          {d.close_date && <span className={cn("text-muted-foreground", d.overdue && "text-red-300")}>Closes {fmtDate(d.close_date)}</span>}
          {d.forecast_category && <Chip>{crm.meta?.forecast_categories?.[d.forecast_category] || d.forecast_category}</Chip>}
        </div>
      </div>
      <div className="flex flex-wrap items-start gap-4">
        <div className="text-right">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Amount</p>
          <p className="font-display text-2xl tabular-nums" data-testid="crm-deal-amount">{money(d.amount, { short: false })}</p>
          <p className="text-[11px] text-muted-foreground">{d.amount_source === "lines" ? "Sum of the product lines" : "From Digiprise"}</p>
        </div>
        <div className="text-right">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Weighted</p>
          <p className="font-display text-2xl tabular-nums text-teal" data-testid="crm-deal-weighted">{money(d.weighted_amount, { short: false })}</p>
          <p className="text-[11px] text-muted-foreground">{d.probability != null ? `${pct(d.probability)} of the amount` : ""}</p>
        </div>
      </div>
    </div>
  );

  // The full page: the deal's name, value and stages stand on the stage; the drawer keeps its own compact header.
  const stageHead = (acts) => (
    <Stage order={0}>
      <p className="text-sm text-muted-foreground">
        <Link to="/admin/crm/pipeline" className="hover:text-foreground hover:underline">Pipeline</Link><span className="mx-2 opacity-60">/</span>
        {data.company ? <Link className="hover:text-foreground hover:underline" to={`/admin/crm/accounts/${data.company.id}`}>{data.company.name}</Link> : d.company_name || "No account"}
        {data.organization && <><span className="mx-2 opacity-60">/</span><Link className="hover:text-foreground hover:underline" to={`/admin/crm/companies/${data.organization.id}`}>{data.organization.name}</Link></>}
        {data.company?.placeholder && <Chip tone="amber" className="ml-2" title="The account for this deal is not certain yet">Account to check</Chip>}
      </p>
      <div className="mt-1 flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h1 className="font-display text-[28px] leading-9 sm:text-[32px] sm:leading-10">{d.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-muted-foreground">
            {d.owner && <span className="inline-flex items-center gap-2"><Avatar name={d.owner} size={24} />{d.owner}{d.owner_active === false ? " (left)" : ""}</span>}
            {d.close_date && <span className={cn(d.overdue && "text-red-300")}>Closes {fmtDate(d.close_date)}</span>}
            {d.forecast_category && <span>Forecast {crm.meta?.forecast_categories?.[d.forecast_category] || d.forecast_category}</span>}
            <SyncPill deal={d} />
          </p>
        </div>
        {acts}
      </div>
      <div className="mt-5 flex flex-wrap items-end gap-x-10 gap-y-3">
        <div>
          <p className="font-display text-[44px] leading-[52px]" data-testid="crm-deal-amount"><CountUp value={money(d.amount, { short: false })} /></p>
          <p className="text-sm text-muted-foreground">{d.amount_source === "lines" ? "Sum of the product lines" : "From Digiprise"}</p>
        </div>
        <div>
          <p className="font-display text-[28px] leading-9" data-testid="crm-deal-weighted"><CountUp value={money(d.weighted_amount, { short: false })} /></p>
          <p className="text-sm text-muted-foreground">Weighted{d.probability != null ? `, ${pct(d.probability)} of the amount` : ""}</p>
        </div>
        {d.stage_group !== "open" && <DealStage deal={d} />}
      </div>
      {stepperEl}
    </Stage>
  );

  const actions = canEdit && (
    <div className={cn("flex flex-wrap gap-2", compact && "mt-4")}>
      {d.stage_group === "open" && won && <Button size="sm" variant="outline" onClick={() => mover.move(d, won.key)} data-testid="crm-deal-won"><Trophy /> Won</Button>}
      {d.stage_group === "open" && lost && <Button size="sm" variant="outline" onClick={() => mover.move(d, lost.key)}><XCircle /> Lost</Button>}
      {tasks !== null && <Button size="sm" variant="outline" onClick={() => crm.newRecord?.("task", { deal_id: d.id, label: d.name, title: d.next_step || "", onCreated: loadWork })}><Plus /> Follow up</Button>}
      <Button size="sm" variant="outline" onClick={() => setLinesOpen(true)} data-testid="crm-deal-edit-lines"><Pencil /> Product lines</Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button size="sm" variant="ghost" aria-label="More"><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setEditOpen(true)}>Edit name, date, owner, forecast</DropdownMenuItem>
          {data.radar_company_id && <DropdownMenuItem asChild><Link to={`/admin/radar?account=${data.radar_company_id}`}>Open the account in Radar</Link></DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      {compact && <Button size="sm" variant="ghost" asChild><Link to={dealPath(d.id)} onClick={onClose} data-testid="crm-deal-open-full"><ExternalLink /> Open full page</Link></Button>}
    </div>
  );

  const banners = (
    <>
      <ApprovalBanner deal={d} onDone={load} />
      {d.needs_lines && (
        <Warn className="mt-4"><span>This deal needs a value for each product.</span>{canEdit && <Button size="sm" variant="outline" className="ml-3" onClick={() => setLinesOpen(true)}>Add product values</Button>}</Warn>
      )}
      {!d.needs_lines && (d.lines || []).some((l) => l.source === "inferred" && !l.confirmed) && canEdit && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-sky-400/30 bg-sky-400/5 p-3 text-sm">
          <span className="min-w-0 flex-1">MarkHub suggested these product lines from the Digiprise data. Check the values and save to confirm them.</span>
          <Button size="sm" variant="outline" onClick={() => setLinesOpen(true)}>Check lines</Button>
        </div>
      )}
      {(d.warnings || []).map((w) => <Warn key={w} className="mt-2">{w}</Warn>)}
    </>
  );

  const stepperEl = (
    <div className="mt-5">
      <StageStepper stages={stepper} current={d.stage} onSelect={canEdit ? (k) => mover.move(d, k) : undefined} testId="crm-deal-stepper" />
      {d.stage_group === "open" && d.days_in_stage != null && <p className="mt-1.5 text-xs text-muted-foreground">{d.days_in_stage} days in this stage{d.stalled ? " · longer than usual" : ""}{d.loss_reason ? ` · ${d.loss_reason}` : ""}</p>}
      {d.stage_group !== "open" && d.loss_reason && <p className="mt-1.5 text-xs text-muted-foreground">Reason: {d.loss_reason}</p>}
    </div>
  );

  const dialogs = (
    <>
      {mover.dialogs}
      <LinesDialog open={linesOpen} onOpenChange={setLinesOpen} deal={d} approvalPct={crm.approvalPct} onSave={async (lines) => {
        const before = d.weighted_amount || 0;
        const r = await patchCrmDeal(dealId, { lines });
        setData(r);
        const delta = (r.deal?.weighted_amount || 0) - before;
        toast.success(`Product lines saved · amount ${money(r.deal?.amount)}${delta ? ` · weighted ${delta > 0 ? "+" : "−"}${money(Math.abs(delta))}` : ""}`);
      }} />
      <EditDetails open={editOpen} onOpenChange={setEditOpen} deal={d} onSave={patch} />
    </>
  );

  if (compact) {
    return (
      <div data-testid="crm-deal-quicklook">
        {header}{actions}{banners}{stepperEl}
        <Section title="Product lines"><LinesTable deal={d} stageLabel={stageLabel} cap={cap} compact /></Section>
        <Section title="Next step"><p className="text-sm">{d.next_step || <span className="text-muted-foreground">None set.</span>}</p></Section>
        <Section title="People"><People data={data} canEdit={canEdit} onPatch={patch} onChanged={load} compact /></Section>
        <Section title="Latest"><Timeline events={events} canEdit={canEdit} compact onNote={(note) => patch({ note })} /></Section>
        {dialogs}
      </div>
    );
  }

  return (
    <div data-testid="crm-deal-page">
      {stageHead(actions)}
      {banners}
      <div className="grid gap-6 [&:not(:first-child)]:mt-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <Panel title="Product lines" sub="Hover a weighted value to see how it is worked out." action={canEdit && <Button size="sm" variant="outline" onClick={() => setLinesOpen(true)}><Pencil /> Edit lines</Button>}>
            <LinesTable deal={d} stageLabel={stageLabel} cap={cap} />
          </Panel>
          <Panel title="Next step and tasks">
            <p className="text-sm">{d.next_step || <span className="text-muted-foreground">No next step set.</span>}{canEdit && <Button size="sm" variant="ghost" className="ml-2" onClick={() => setEditOpen(true)}><Pencil className="h-3.5 w-3.5" /></Button>}</p>
            <div className="mt-3"><Tasks dealId={d.id} tasks={tasks === undefined ? [] : tasks} onChanged={loadWork} onAdd={canEdit ? () => crm.newRecord?.("task", { deal_id: d.id, label: d.name, onCreated: loadWork }) : null} /></div>
          </Panel>
          <CustomFieldsBox obj="deal" record={d} canEdit={canEdit} />
          <Panel title="Timeline" sub="Stage moves, amount and line changes, notes, calls and emails.">
            <Timeline events={events} canEdit={canEdit} onNote={(note) => patch({ note })} />
          </Panel>
        </div>
        <div className="min-w-0 space-y-6">
          <Panel title="People" sub="Roles on this deal; the star marks the primary contact." testId="crm-deal-people-panel"><span id="crm-deal-people" /><People data={data} canEdit={canEdit} onPatch={patch} onChanged={load} /></Panel>
          <Panel title="Account">
            {data.company ? (
              <>
                <Link to={`/admin/crm/accounts/${data.company.id}`} className="font-medium hover:underline">{data.company.name}</Link>
                <p className="text-xs text-muted-foreground">{[data.company.country, data.company.region, data.company.owner && `owner ${data.company.owner}`].filter(Boolean).join(" · ")}</p>
                {data.organization && <p className="mt-1 text-xs">Part of <Link className="hover:underline" to={`/admin/crm/companies/${data.organization.id}`}>{data.organization.name}</Link></p>}
                {others.length > 0 && (
                  <>
                    <p className="mt-3 text-xs text-muted-foreground">Other open deals here</p>
                    <ul className="mt-1 space-y-1">{others.slice(0, 5).map((o) => (
                      <li key={o.id}><Link to={dealPath(o.id)} className="flex items-center justify-between gap-2 text-sm hover:underline"><span className="truncate">{o.name}</span><span className="shrink-0 font-mono text-xs">{money(o.amount)}</span></Link></li>
                    ))}</ul>
                  </>
                )}
              </>
            ) : <p className="text-sm text-muted-foreground">Not linked to an account yet. Check it in Data and sync.</p>}
          </Panel>
          <Panel title="Buying checklist" sub={`${meddicDone} of ${MEDDIC.length} known · ${Math.round((meddicDone / MEDDIC.length) * 100)}%`}>
            <div className="mb-4 h-2 rounded bg-line/10"><div className="mh-grow-x h-full rounded bg-[var(--s1)]" style={{ width: `${(meddicDone / MEDDIC.length) * 100}%` }} /></div>
            <ul className="space-y-2">{MEDDIC.map(([k, label, hint]) => (
              <li key={k} className="flex gap-2 text-sm">
                {d[k] ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
                <span className="min-w-0"><span className="font-medium">{label}</span><span className="block text-xs text-muted-foreground">{d[k] || hint}</span></span>
              </li>
            ))}</ul>
          </Panel>
          <Panel title="Facts">
            <dl className="space-y-1.5 text-sm">
              {[["Pipeline", data.pipeline?.name || d.pipeline], ["Type", d.deal_type !== "Not recorded" && d.deal_type], ["Lead source", d.lead_source && d.lead_source !== "Not recorded" ? d.lead_source : d.origin === "markhub" ? "Created in MarkHub" : null],
                ["Created", d.created_date && fmtDate(d.created_date)], ["Closed", d.closed_on && fmtDate(d.closed_on)], ["Region", [d.region, d.country].filter(Boolean).join(" · ")],
                ["Digiprise id", d.external_id], ["Currency", d.currency_assumed ? "USD (assumed)" : d.currency]].filter(([, v]) => v).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3"><dt className="text-muted-foreground">{k}</dt><dd className="text-right">{v}</dd></div>
              ))}
              {(data.details || []).filter((x) => !String(x.key).startsWith("meddic_") && typeof x.value !== "object").slice(0, 12).map((x) => (
                <div key={x.key} className="flex justify-between gap-3"><dt className="text-muted-foreground">{x.label}</dt><dd className="max-w-[60%] break-words text-right">{String(x.value)}</dd></div>
              ))}
            </dl>
          </Panel>
        </div>
      </div>
      {dialogs}
    </div>
  );
};

/** The quick look: the deal in a drawer, with "Open full page". */
export const DealQuickLook = ({ dealId, onClose }) => (
  <Sheet open={!!dealId} onOpenChange={(o) => !o && onClose()}>
    <SheetContent className="w-full overflow-y-auto sm:max-w-2xl" data-testid="crm-deal-drawer">
      <SheetHeader className="sr-only"><SheetTitle>Deal</SheetTitle><SheetDescription>Quick look</SheetDescription></SheetHeader>
      {dealId && <DealWorkspace dealId={dealId} compact onClose={onClose} />}
    </SheetContent>
  </Sheet>
);

