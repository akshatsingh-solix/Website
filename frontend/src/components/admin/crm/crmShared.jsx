// Shared pieces of the Sales CRM screens: the CRM context (pipeline, period, meta), period maths, stage lists,
// deal paging, the product lines editor and dialog, the won/lost reason dialog, the sync pill and risk icons.
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CircleDollarSign, Clock, Hourglass, Loader2, Plus, ShieldAlert, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fetchCrmDeals, fetchCrmProducts, formatApiError, suggestCrmProducts } from "@/lib/adminApi";
import { inputCls, selectCls } from "@/components/admin/kit";
import { money } from "@/components/admin/crmKit";

// --- Context ----------------------------------------------------------------------------------------------------------

export const CrmCtx = createContext(null);
/** The CRM shell's state: meta, pipelines (with stages), products, the chosen pipeline and period, and actions. */
export const useCrm = () => useContext(CrmCtx) || {};

// --- Periods ----------------------------------------------------------------------------------------------------------

export const PERIODS = [
  { key: "this_month", label: "This month" }, { key: "this_quarter", label: "This quarter" }, { key: "next_quarter", label: "Next quarter" },
  { key: "last_quarter", label: "Last quarter" }, { key: "this_year", label: "This year" },
];
const pad = (n) => String(n).padStart(2, "0");
export const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayMs = 86400000;
export const todayIso = () => isoDay(new Date());
export const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return isoDay(d); };

/**
 * A period preset as dates: { start, end, label, quotaKey (YYYY-MM, YYYY-Qn or YYYY), elapsed (0..1), daysLeft, weeksLeft }.
 * Quarters are calendar quarters, as the server's preset_period uses.
 */
export const periodRange = (preset = "this_quarter", now = new Date()) => {
  const y = now.getFullYear();
  const m = now.getMonth();
  const q = Math.floor(m / 3);
  let s; let e; let quotaKey;
  if (preset === "this_month") { s = new Date(y, m, 1); e = new Date(y, m + 1, 0); quotaKey = `${y}-${pad(m + 1)}`; }
  else if (preset === "next_quarter") { const nq = (q + 1) % 4; const ny = q === 3 ? y + 1 : y; s = new Date(ny, nq * 3, 1); e = new Date(ny, nq * 3 + 3, 0); quotaKey = `${ny}-Q${nq + 1}`; }
  else if (preset === "last_quarter") { const lq = (q + 3) % 4; const ly = q === 0 ? y - 1 : y; s = new Date(ly, lq * 3, 1); e = new Date(ly, lq * 3 + 3, 0); quotaKey = `${ly}-Q${lq + 1}`; }
  else if (preset === "this_year" || preset === "ytd") { s = new Date(y, 0, 1); e = new Date(y, 11, 31); quotaKey = `${y}`; }
  else { s = new Date(y, q * 3, 1); e = new Date(y, q * 3 + 3, 0); quotaKey = `${y}-Q${q + 1}`; }
  const today = new Date(y, m, now.getDate());
  const total = Math.round((e - s) / dayMs) + 1;
  const gone = Math.min(total, Math.max(0, Math.round((today - s) / dayMs) + 1));
  const daysLeft = Math.max(0, total - gone);
  return { preset, start: isoDay(s), end: isoDay(e), label: (PERIODS.find((p) => p.key === preset) || PERIODS[1]).label, quotaKey,
    elapsed: total ? gone / total : 0, daysLeft, weeksLeft: Math.max(1, daysLeft / 7) };
};
export const inRange = (iso, r) => !!iso && iso >= r.start && iso <= r.end;

// --- Pipelines and stages -----------------------------------------------------------------------------------------------

/** The stages of one pipeline (or Commercial's for "all"), each with pct 0..1. */
export const stagesOf = (pipelines, key) => {
  const list = pipelines || [];
  const p = list.find((x) => x.key === key) || list.find((x) => x.key === "commercial") || list[0];
  return (p?.stages || []).map((s) => ({ ...s, pct: s.pct ?? s.probability }));
};
export const openStages = (stages) => stages.filter((s) => (s.group || "open") === "open").sort((a, b) => (a.order || 0) - (b.order || 0));
export const pipelineName = (pipelines, key) => (pipelines || []).find((p) => p.key === key)?.name || "All pipelines";

/** Every deal matching `params`, paged 500 at a time (the server's limit), up to `max`. */
export const fetchAllDeals = async (params, max = 3000) => {
  const out = [];
  let summary = null;
  for (let page = 1; page <= Math.ceil(max / 500); page += 1) {
    // eslint-disable-next-line no-await-in-loop
    const r = await fetchCrmDeals({ ...params, page, per_page: 500 });
    if (page === 1) summary = r.summary;
    out.push(...(r.deals || []));
    if (out.length >= r.total || !(r.deals || []).length) return { deals: out, total: r.total, summary, capped: false };
  }
  return { deals: out, total: out.length, summary, capped: true };
};

export const sum = (rows, key) => rows.reduce((n, r) => n + (Number(typeof key === "function" ? key(r) : r[key]) || 0), 0);
export const signedMoney = (v) => `${v >= 0 ? "+" : "−"}${money(Math.abs(v || 0))}`;
export const dealPath = (id) => `/admin/crm/deals/${id}`;
/** A server key in words: "would_links_added" → "Links added". */
export const human = (k) => {
  const s = String(k).replace(/^would_/, "").replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};

// --- Small badges --------------------------------------------------------------------------------------------------------

/** Where a deal's data stands with Digiprise: a copy from the export, edited here, live, or MarkHub only. */
export const syncState = (d) => {
  const edits = Object.keys(d?.local_edits || {}).length;
  if (d?.origin === "markhub" || d?.source === "markhub") return { label: "MarkHub only", tone: "violet", tip: "Made in MarkHub. Digiprise gets it when two-way sync is on." };
  if (edits) return { label: "Edited in MarkHub", tone: "amber", tip: `${edits} field${edits > 1 ? "s" : ""} changed here since the last Digiprise copy` };
  if (d?.origin === "digiprise_api") return { label: "Digiprise live", tone: "green", tip: "Kept in step with Digiprise" };
  return { label: "Digiprise copy", tone: "blue", tip: "Copied from the Digiprise export" };
};
const PILL_TONE = {
  violet: "border-violet-400/40 bg-violet-400/10 text-violet-200", amber: "border-amber-400/40 bg-amber-400/10 text-amber-200",
  green: "border-emerald-400/40 bg-emerald-400/10 text-emerald-200", blue: "border-sky-400/40 bg-sky-400/10 text-sky-200",
};
export const SyncPill = ({ deal, className }) => {
  const s = syncState(deal);
  return <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-[11px]", PILL_TONE[s.tone], className)} title={s.tip} data-testid="crm-sync-pill">{s.label}</span>;
};

/** Risk icons on a deal card: overdue, stalled, missing product values, unconfirmed lines, approval waiting. */
export const RiskIcons = ({ deal, className }) => {
  const items = [
    deal.overdue && { icon: Clock, tone: "text-red-300", tip: "Close date has passed" },
    deal.stalled && { icon: Hourglass, tone: "text-orange-300", tip: `In this stage for ${deal.days_in_stage || "many"} days` },
    deal.needs_lines && { icon: CircleDollarSign, tone: "text-amber-300", tip: "Add product values" },
    !deal.needs_lines && deal.unconfirmed_lines > 0 && { icon: Sparkles, tone: "text-sky-300", tip: `${deal.unconfirmed_lines} suggested product line${deal.unconfirmed_lines > 1 ? "s" : ""} to confirm` },
    deal.approval === "pending" && { icon: ShieldAlert, tone: "text-violet-300", tip: "Discount approval waiting" },
  ].filter(Boolean);
  if (!items.length) return null;
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      {items.map(({ icon: I, tone, tip }) => <span key={tip} title={tip} aria-label={tip}><I className={cn("h-3.5 w-3.5", tone)} /></span>)}
    </span>
  );
};

// --- Products and lines ------------------------------------------------------------------------------------------------

let productsCache = null;
/** The product catalogue, loaded once per session (it changes rarely). */
export const useProducts = () => {
  const [data, setData] = useState(productsCache);
  useEffect(() => {
    if (productsCache) return;
    fetchCrmProducts().then((r) => { productsCache = r; setData(r); }).catch(() => setData({ products: [], families: [] }));
  }, []);
  return data;
};

const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));
/** A line's value as the server works it out: qty × unit price × (1 − discount), or the flat value. */
export const draftValue = (l) => {
  const q = num(l.qty); const u = num(l.unit_price);
  if (q != null && u != null) return Math.round(q * u * (1 - (num(l.discount_pct) || 0) / 100) * 100) / 100;
  return num(l.value);
};
let seq = 0;
export const toDraft = (l = {}) => ({
  key: l.id || `n${(seq += 1)}`, id: l.id, product_id: l.product_id || "", product: l.product || "", family: l.family || "",
  qty: l.qty ?? "", unit_price: l.unit_price ?? "", discount_pct: l.discount_pct ?? "", value: l.unit_price != null && l.qty != null ? "" : l.value ?? "",
  currency: l.currency || "USD", term_months: l.term_months ?? "", source: l.source, confirmed: l.confirmed, confidence: l.confidence,
});
/** Lines as the API takes them (LineIn). A line keeps its id so the server edits it rather than adding one. */
export const fromDraft = (l) => {
  const out = { ...(l.id ? { id: l.id } : {}), ...(l.product_id ? { product_id: l.product_id } : { product: l.product }) };
  ["qty", "unit_price", "discount_pct", "term_months"].forEach((k) => { if (num(l[k]) != null) out[k] = num(l[k]); });
  if (out.qty == null || out.unit_price == null) { delete out.qty; delete out.unit_price; if (num(l.value) != null) out.value = num(l.value); }
  if (l.currency && l.currency !== "USD") out.currency = l.currency;
  return out;
};
export const draftsOk = (lines) => lines.length > 0 && lines.every((l) => (l.product_id || l.product) && (draftValue(l) || 0) > 0);

/**
 * Product lines editor: product (from the catalogue), quantity, unit price, discount, or a flat value; the line value
 * shows as you type. `onSuggest` adds a "Suggest products" button.
 */
export const LinesEditor = ({ lines, onChange, onSuggest, suggesting, approvalPct = 15, testId = "crm-lines-editor" }) => {
  const cat = useProducts();
  const byFamily = useMemo(() => {
    const g = {};
    (cat?.products || []).forEach((p) => { (g[p.family || "Other"] = g[p.family || "Other"] || []).push(p); });
    return Object.entries(g).sort(([a], [b]) => a.localeCompare(b));
  }, [cat]);
  const set = (i, patch) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const pick = (i, id) => {
    const p = (cat?.products || []).find((x) => x.id === id);
    set(i, { product_id: id, product: p?.name || "", family: p?.family || "", ...(p?.list_price && lines[i].unit_price === "" ? { unit_price: p.list_price, qty: lines[i].qty === "" ? 1 : lines[i].qty, value: "" } : {}) });
  };
  const total = sum(lines, draftValue);
  return (
    <div data-testid={testId}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            <th className="py-2 pr-2">Product</th><th className="w-16 pr-2">Qty</th><th className="w-28 pr-2">Unit price</th><th className="w-20 pr-2">Discount %</th>
            <th className="w-28 pr-2">Value</th><th className="w-8" />
          </tr></thead>
          <tbody>{lines.map((l, i) => {
            const flat = num(l.qty) == null || num(l.unit_price) == null;
            const disc = num(l.discount_pct) || 0;
            return (
              <tr key={l.key} className="border-t border-line/5 align-top">
                <td className="py-2 pr-2">
                  <select aria-label="Product" className={cn(selectCls, "w-full")} value={l.product_id} onChange={(e) => pick(i, e.target.value)} data-testid={`${testId}-product-${i}`}>
                    <option value="">{l.product && !l.product_id ? l.product : "Pick a product…"}</option>
                    {byFamily.map(([fam, ps]) => <optgroup key={fam} label={fam}>{ps.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}
                  </select>
                  {l.source === "inferred" && !l.confirmed && <p className="mt-1 text-[11px] text-sky-300">Suggested{l.confidence != null ? ` (${Math.round(l.confidence * 100)}% sure)` : ""}: check the value</p>}
                </td>
                <td className="py-2 pr-2"><Input aria-label="Quantity" type="number" min="0" className={inputCls} value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} /></td>
                <td className="py-2 pr-2"><Input aria-label="Unit price" type="number" min="0" className={inputCls} value={l.unit_price} onChange={(e) => set(i, { unit_price: e.target.value })} /></td>
                <td className="py-2 pr-2">
                  <Input aria-label="Discount" type="number" min="0" max="100" className={cn(inputCls, disc > approvalPct && "border-amber-400/60")} value={l.discount_pct} onChange={(e) => set(i, { discount_pct: e.target.value })} />
                  {disc > approvalPct && <p className="mt-1 text-[11px] text-amber-300">Needs approval</p>}
                </td>
                <td className="py-2 pr-2">
                  {flat
                    ? <Input aria-label="Value (USD)" type="number" min="0" className={inputCls} value={l.value} placeholder="USD" onChange={(e) => set(i, { value: e.target.value })} data-testid={`${testId}-value-${i}`} />
                    : <p className="pt-2.5 font-mono tabular-nums">{money(draftValue(l), { short: false })}</p>}
                </td>
                <td className="py-2"><Button variant="ghost" size="icon" aria-label="Remove line" onClick={() => onChange(lines.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button></td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      {!lines.length && <p className="py-3 text-sm text-muted-foreground">No product lines yet. Add one for each product in the deal, with its value.</p>}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => onChange([...lines, toDraft()])} data-testid={`${testId}-add`}><Plus /> Add line</Button>
          {onSuggest && <Button size="sm" variant="outline" onClick={onSuggest} disabled={suggesting} data-testid={`${testId}-suggest`}>{suggesting ? <Loader2 className="animate-spin" /> : <Sparkles />} Suggest products</Button>}
        </div>
        <p className="text-sm text-muted-foreground">Deal total <span className="ml-1 font-mono tabular-nums text-foreground">{money(total, { short: false })}</span></p>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Enter quantity and unit price, or leave them blank and type the line's value. Values are in USD unless the line says otherwise.</p>
    </div>
  );
};

/** Ask the server which products a deal names (its name, notes, products text) and turn the answer into draft lines. */
export const suggestDrafts = async ({ name, text, products, pipeline, amount }) => {
  const r = await suggestCrmProducts({ name, text, products, pipeline, amount });
  const lines = (r.lines || []).map((l) => ({ ...toDraft({ ...l, id: undefined }), source: "inferred", confirmed: false }));
  return { lines, flags: r.flags || [], unknown: r.unknown || [] };
};

/**
 * Dialog for a deal's product lines: used when a move needs them (422 lines_required) and from the deal page.
 * `onSave(apiLines)` must save and may throw; the dialog shows the error and stays open.
 */
export const LinesDialog = ({ open, onOpenChange, deal, title, description, saveLabel = "Save lines", onSave, approvalPct }) => {
  const [lines, setLines] = useState([]);
  const [busy, setBusy] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  useEffect(() => {
    if (open) setLines((deal?.lines || []).length ? deal.lines.map(toDraft) : [toDraft()]);
  }, [open, deal]);
  const suggest = async () => {
    setSuggesting(true);
    try {
      const r = await suggestDrafts({ name: deal?.name, text: deal?.next_step, products: (deal?.products || []).join("; "), pipeline: deal?.pipeline_key, amount: deal?.amount });
      if (!r.lines.length) toast.message("No products found in the deal's name or notes. Pick them from the list.");
      else setLines((cur) => [...cur.filter((l) => l.product_id || l.product || draftValue(l)), ...r.lines]);
      r.flags.forEach((f) => toast.message(f));
    } catch (e) { toast.error(formatApiError(e)); } finally { setSuggesting(false); }
  };
  const save = async () => {
    setBusy(true);
    try { await onSave(lines.map(fromDraft)); onOpenChange(false); } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl border-line/10 bg-background text-foreground" data-testid="crm-lines-dialog">
        <DialogHeader>
          <DialogTitle className="font-display">{title || "Product lines"}</DialogTitle>
          <DialogDescription>{description || "Each product in the deal with its value. The deal amount is their sum."}</DialogDescription>
        </DialogHeader>
        <LinesEditor lines={lines} onChange={setLines} onSuggest={suggest} suggesting={suggesting} approvalPct={approvalPct} />
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={busy || !draftsOk(lines)} data-testid="crm-lines-save">{busy && <Loader2 className="animate-spin" />} {saveLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/**
 * Closing a deal: Won asks for an optional reason and the date it closed; Lost needs a reason and offers the competitor
 * and "no opportunity". `onConfirm({stage, reason, close_date})`.
 */
export const CloseDialog = ({ open, onOpenChange, deal, outcome, onConfirm }) => {
  const [reason, setReason] = useState("");
  const [competitor, setCompetitor] = useState("");
  const [date, setDate] = useState(todayIso());
  const [noOpp, setNoOpp] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setReason(""); setCompetitor(""); setDate(todayIso()); setNoOpp(false); } }, [open]);
  const won = outcome === "won";
  const ok = won || reason.trim();
  const confirm = async () => {
    setBusy(true);
    const text = [reason.trim(), competitor.trim() && `Competitor: ${competitor.trim()}`].filter(Boolean).join(" · ").slice(0, 300);
    try { await onConfirm({ stage: won ? "won" : noOpp ? "no_opp" : "lost", reason: text || undefined, close_date: date }); onOpenChange(false); }
    catch (e) { if (e) toast.error(formatApiError(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md border-line/10 bg-background text-foreground" data-testid="crm-close-dialog">
        <DialogHeader>
          <DialogTitle className="font-display">{won ? "Mark as won" : "Mark as lost"}</DialogTitle>
          <DialogDescription>{deal?.name}{deal?.amount != null ? ` · ${money(deal.amount)}` : ""}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <label className="text-xs text-muted-foreground">{won ? "Why we won (optional)" : "Why we lost"}
            <Input className={cn(inputCls, "mt-1")} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={won ? "e.g. Best fit for archiving" : "e.g. Price, timing, no budget"} data-testid="crm-close-reason" autoFocus />
          </label>
          {!won && <label className="text-xs text-muted-foreground">Competitor (optional)<Input className={cn(inputCls, "mt-1")} value={competitor} onChange={(e) => setCompetitor(e.target.value)} /></label>}
          <label className="text-xs text-muted-foreground">Date it closed<Input type="date" className={cn(inputCls, "mt-1")} value={date} onChange={(e) => setDate(e.target.value)} /></label>
          {!won && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={noOpp} onChange={(e) => setNoOpp(e.target.checked)} /> There was never a real opportunity</label>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={confirm} disabled={busy || !ok} data-testid="crm-close-confirm">{busy && <Loader2 className="animate-spin" />} {won ? "Mark won" : "Mark lost"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** A plain warning row. */
export const Warn = ({ children, className }) => (
  <div className={cn("flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-400/5 p-3 text-sm text-amber-100", className)}>
    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><div className="min-w-0">{children}</div>
  </div>
);

/** API error code (lines_required, approval_pending, ...) from a failed write. */
export const errorCode = (e) => e?.response?.data?.detail?.code;

// --- Quotas and people ----------------------------------------------------------------------------------------------------

const inQuarter = (key) => { const q = key.match(/^(\d{4})-Q([1-4])$/); return q ? [0, 1, 2].map((i) => `${q[1]}-${pad((Number(q[2]) - 1) * 3 + i + 1)}`) : []; };
/**
 * The target for a period from GET /quotas rows. Per person, rows set for exactly that period win; otherwise the finer
 * rows inside it add up (a year from its quarters, else its months; a quarter from its months). `emails` limits it to
 * some people; product-line rows are left out. Null when nobody has a quota for it.
 */
export const quotaTarget = (rows, key, emails) => {
  const want = emails ? new Set([...emails].filter(Boolean).map((e) => e.toLowerCase())) : null;
  const mine = (rows || []).filter((r) => !r.family && (!want || want.has((r.owner_email || "").toLowerCase())));
  const byPerson = {};
  mine.forEach((r) => { (byPerson[r.owner_email] = byPerson[r.owner_email] || []).push(r); });
  let total = null;
  Object.values(byPerson).forEach((rs) => {
    const exact = rs.filter((r) => r.period === key);
    let use = exact;
    if (!use.length && /^\d{4}$/.test(key)) {
      use = rs.filter((r) => r.period.startsWith(`${key}-Q`));
      if (!use.length) use = rs.filter((r) => /^\d{4}-\d{2}$/.test(r.period) && r.period.startsWith(`${key}-`));
    }
    if (!use.length && /-Q\d$/.test(key)) use = rs.filter((r) => inQuarter(key).includes(r.period));
    if (use.length) total = (total || 0) + sum(use, "amount_usd");
  });
  return total;
};

const nameKey = (s) => (s || "").toLowerCase().replace(/@.*/, "").replace(/[^a-z]+/g, " ").trim();
/** Owner name → email, from the team list (Settings > Sales people), else a guess from the email's name part. */
export const emailFor = (name, team, quotaRows) => {
  const k = nameKey(name);
  if (!k) return null;
  const m = (team || []).find((t) => nameKey(t.name) === k);
  if (m?.email) return m.email.toLowerCase();
  const parts = k.split(" ");
  const q = (quotaRows || []).find((r) => { const e = nameKey(r.owner_email); return e === k || (parts.length > 1 && e === `${parts[0]} ${parts[parts.length - 1]}`) || e === parts.join(""); });
  return q?.owner_email?.toLowerCase() || null;
};
