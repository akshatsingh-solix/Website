// Compare: the reporting workbench. Up to four panes, each with its own filters, period and date basis;
// quick set-ups for period vs previous, vs last year, rep vs rep, product line vs product line and region vs region.
// One query (POST /crm/query) gives a chart and a sortable table with the change between panes. Click a row for the
// deals behind it. Save as a report, download CSV or XLSX, or copy a link: the whole state lives in the URL.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Bar, BarChart, CartesianGrid, Cell, Funnel, FunnelChart, LabelList, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { ArrowDown, ArrowUp, Copy, Download, FileSpreadsheet, Loader2, Plus, RotateCcw, Save, Share2, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { crmQueryCsv, fetchCrmReports, formatApiError, runCrmQuery, saveCrmReport } from "@/lib/adminApi";
import { xlsxBlob } from "@/lib/xlsx";
import { useAdmin } from "@/components/admin/AdminAuth";
import { Panel, fmtDate, inputCls, selectCls } from "@/components/admin/kit";
import { Segmented } from "@/components/admin/motion";
import { useChartInk } from "@/components/admin/theme";
import { days, downloadBlob, money, num, pct } from "@/components/admin/crmKit";
import { GROUPS, MEASURES } from "@/components/admin/crm/ReportBuilder";
import { QualityNote } from "@/components/admin/crm/QualityNote";
import { DealTable } from "@/components/admin/crm/DealTable";
import { fetchAllDeals, stagesOf, useCrm } from "@/components/admin/crm/crmShared";

const ALL_MEASURES = [...MEASURES, ["conversion", "Conversion between stages"]];
const BASES = [["closed_on", "Closed in"], ["created_date", "Created in"], ["close_date", "Expected to close in"], ["entered_stage_date", "Entered stage in"]];
const PRESETS = [
  ["this_month", "This month"], ["last_month", "Last month"], ["this_quarter", "This quarter"], ["last_quarter", "Last quarter"], ["next_quarter", "Next quarter"],
  ["this_half", "This half"], ["last_half", "Last half"], ["this_year", "This year"], ["last_year", "Last year"], ["ytd", "Year to date"],
  ["last_90_days", "Last 90 days"], ["last_12_months", "Last 12 months"], ["all", "All time"], ["custom", "Custom dates"],
];
const MODES = [
  ["custom", "Custom panes"], ["prev", "Period vs previous period"], ["yoy", "Period vs same period last year"],
  ["owner", "Rep vs rep"], ["family", "Product line vs product line"], ["region", "Region vs region"],
];
const CHARTS = [{ key: "bar", label: "Bars" }, { key: "stacked", label: "Stacked" }, { key: "line", label: "Line" }, { key: "funnel", label: "Funnel" }, { key: "waterfall", label: "Waterfall" }];
const PALETTE = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "#c99a2e", "#db2777", "#0e7490", "#4d7c0f"];
const MAX_PANES = 4;
// Filters the deal list endpoint takes as-is (pipe-separated); the rest are applied to the drill-down in the browser.
const LIST_FILTERS = ["owner", "product", "family", "region", "country", "deal_type", "stage", "stage_group", "pipeline", "source", "team", "quality"];

let paneSeq = 0;
const newPane = (over = {}) => ({ id: `p${(paneSeq += 1)}`, label: "", preset: "this_quarter", start: "", end: "", basis: "closed_on", shift: null, filters: {}, ...over });
const DEFAULT = () => ({ measures: ["won", "won_count", "win_rate"], group_by: "owner", split_by: "", chart: "bar", chart_measure: "", mode: "prev", conversion: null,
  options: { confirmed_only: false, include_overdue: false, exclude_partner: false },
  panes: [newPane({ label: "This quarter" }), newPane({ label: "Previous period", shift: "prev" })] });

// --- State <-> URL and query payload ------------------------------------------------------------------------------------

const enc = (o) => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const dec = (s) => { try { return JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/"))))); } catch { return null; } };
const strip = (p) => { const { id, ...rest } = p; return rest; }; // eslint-disable-line no-unused-vars
const withIds = (st) => ({ ...DEFAULT(), ...st, panes: (st.panes || []).slice(0, MAX_PANES).map((p) => newPane(p)) });

const cleanFilters = (f) => {
  const out = {};
  Object.entries(f || {}).forEach(([k, v]) => {
    if (k === "amount") {
      const r = {};
      if (v?.gte !== "" && v?.gte != null) r.gte = Number(v.gte);
      if (v?.lte !== "" && v?.lte != null) r.lte = Number(v.lte);
      if (Object.keys(r).length) out.amount = r;
    } else if (Array.isArray(v) && v.length) out[k] = v;
  });
  return out;
};
const range = (p) => (p.preset === "all" ? null : p.preset === "custom" ? ((p.start || p.end) ? { preset: "custom", ...(p.start ? { start: p.start } : {}), ...(p.end ? { end: p.end } : {}) } : null) : { preset: p.preset });

/** The POST /crm/query payload: pane 1 is the base query, panes 2-4 go in `compare` with their own filters. */
export const toPayload = (st) => {
  const [p0, ...rest] = st.panes;
  const f0 = cleanFilters(p0.filters);
  const q = { measures: st.measures, group_by: st.group_by || "none", date_basis: p0.basis, filters: f0, limit: 500, options: st.options };
  if (p0.label) q.label = p0.label.slice(0, 80);
  if (st.split_by && st.split_by !== st.group_by) q.split_by = st.split_by;
  if (st.measures.includes("conversion") && st.conversion?.from && st.conversion?.to) q.conversion = st.conversion;
  const r0 = range(p0);
  if (r0) q.date_range = r0;
  q.compare = rest.map((p, i) => {
    const f = cleanFilters(p.filters);
    // Panes are independent: a filter set on pane 1 but not here is switched off for this pane.
    Object.keys(f0).forEach((k) => { if (!(k in f)) f[k] = { not_in: [] }; });
    const c = { label: (p.label || `Pane ${i + 2}`).slice(0, 80), filters: f };
    if (p.basis !== p0.basis) c.date_basis = p.basis;
    if (p.shift) c.shift = p.shift;
    else c.date_range = range(p) || { preset: "all" };
    return c;
  });
  return q;
};

/** A state from a saved or linked query payload (Sol's "Open in Compare" links send one). */
const fromQuery = (q) => {
  const filt = (f) => {
    const out = {};
    Object.entries(f || {}).forEach(([k, v]) => {
      if (Array.isArray(v)) out[k] = v.map(String);
      else if (v && typeof v === "object") {
        if (k === "amount") out.amount = { gte: v.gte ?? "", lte: v.lte ?? "" };
        else if (v.in) out[k] = v.in.map(String);
      } else if (v != null) out[k] = [String(v)];
    });
    return out;
  };
  const pr = (r) => (!r ? { preset: "all" } : r.preset && r.preset !== "custom" ? { preset: r.preset } : { preset: "custom", start: r.start || "", end: r.end || "" });
  const p0 = newPane({ label: q.label || "", basis: q.date_basis || "closed_on", filters: filt(q.filters), ...pr(q.date_range) });
  const panes = [p0, ...(q.compare || []).map((c) => newPane({
    label: c.label || "", basis: c.date_basis || p0.basis, shift: c.shift || null, filters: { ...p0.filters, ...filt(c.filters) },
    ...(c.shift ? {} : c.date_range ? pr(c.date_range) : { preset: p0.preset, start: p0.start, end: p0.end }),
  }))].slice(0, MAX_PANES);
  return { ...DEFAULT(), measures: q.measures?.length ? q.measures : DEFAULT().measures, group_by: q.group_by || "none", split_by: q.split_by || "",
    conversion: q.conversion || null, options: { ...DEFAULT().options, ...(q.options || {}) }, mode: "custom", panes };
};

// --- Formatting -------------------------------------------------------------------------------------------------------------

const fmt = (m, v) => {
  if (v === null || v === undefined) return "—";
  if (m.key === "coverage") return `${Number(v).toFixed(1)}×`;
  if (m.rate) return pct(v);
  if (m.money) return money(v);
  if (m.key === "cycle_days") return days(v);
  return num(v);
};
const fmtDelta = (m, d) => {
  if (!d || d.abs == null) return "—";
  const sign = d.abs > 0 ? "+" : d.abs < 0 ? "−" : "";
  const abs = m.rate ? `${Math.round(Math.abs(d.abs) * 100)} pts` : m.money ? money(Math.abs(d.abs)) : num(Math.abs(d.abs));
  return `${sign}${abs}${d.pct != null && !m.rate ? ` (${d.pct > 0 ? "+" : ""}${Math.round(d.pct * 100)}%)` : ""}`;
};
const short = (s) => (String(s ?? "").length > 18 ? `${String(s).slice(0, 17)}…` : String(s ?? ""));

// --- Filter pickers -----------------------------------------------------------------------------------------------------------

const MultiPick = ({ label, options, value = [], onChange, max }) => {
  const [q, setQ] = useState("");
  const shown = options.filter((o) => !q || o.label.toLowerCase().includes(q.toLowerCase())).slice(0, 200);
  const toggle = (k) => {
    const next = value.includes(k) ? value.filter((x) => x !== k) : [...value, k];
    if (max && next.length > max) return;
    onChange(next);
  };
  const names = value.map((v) => options.find((o) => o.key === v)?.label || v);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={cn("inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-1 text-xs", value.length ? "border-teal/50 bg-teal/10" : "border-line/10 text-muted-foreground hover:text-foreground")}>
          <span className="truncate">{label}{value.length ? `: ${names.length > 2 ? `${names.slice(0, 2).join(", ")} +${names.length - 2}` : names.join(", ")}` : ""}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 border-line/10 bg-background p-2 text-foreground">
        {options.length > 8 && <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className={cn(inputCls, "mb-2 h-8")} />}
        <ul className="max-h-64 overflow-y-auto">{shown.map((o) => (
          <li key={o.key}><label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-line/5">
            <input type="checkbox" checked={value.includes(o.key)} onChange={() => toggle(o.key)} /> <span className="truncate">{o.label}</span>
          </label></li>
        ))}{!shown.length && <li className="px-2 py-1 text-xs text-muted-foreground">Nothing to pick</li>}</ul>
        {value.length > 0 && <Button size="sm" variant="ghost" className="mt-1 w-full" onClick={() => onChange([])}>Clear</Button>}
        {max && <p className="px-2 text-[11px] text-muted-foreground">Up to {max}.</p>}
      </PopoverContent>
    </Popover>
  );
};

const useDims = () => {
  const { meta } = useCrm();
  return useMemo(() => {
    const list = (xs) => (xs || []).map((x) => (typeof x === "string" ? { key: x, label: x } : { key: x.key ?? x.name, label: x.label ?? x.name ?? x.key }));
    const obj = (o) => (Array.isArray(o) ? list(o) : Object.entries(o || {}).map(([key, label]) => ({ key, label })));
    return [
      ["pipeline", "Pipeline", (meta?.pipeline_list || []).map((p) => ({ key: p.key, label: p.name }))],
      ["stage_group", "Outcome", obj(meta?.stage_groups)],
      ["owner", "Rep", list(meta?.owners)], ["team", "Team", list(meta?.teams)],
      ["region", "Region", list(meta?.regions)], ["country", "Country", list(meta?.countries)],
      ["family", "Product line", list(meta?.product_lines?.length ? meta.product_lines : meta?.families)], ["product", "Product", list(meta?.products)],
      ["deal_type", "Deal type", list(meta?.deal_types)], ["source", "Source", list(meta?.sources)],
      ["forecast_category", "Forecast", obj(meta?.forecast_categories)],
    ].filter(([k]) => k !== "owner" || meta?.scope?.scope !== "own");
  }, [meta]);
};

const PaneEditor = ({ pane, index, first, onChange, onRemove, onDuplicate, canRemove, canAdd, dims, className }) => {
  const set = (patch) => onChange({ ...pane, ...patch });
  const setF = (k, v) => set({ filters: { ...pane.filters, [k]: v } });
  const amt = pane.filters.amount || {};
  return (
    <div className={cn("rounded-2xl border border-line/10 p-4", className)} data-testid={`crm-compare-pane-${index}`}>
      <div className="mb-3 flex items-center gap-2">
        <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: PALETTE[index] }} />
        <Input value={pane.label} onChange={(e) => set({ label: e.target.value })} placeholder={`Pane ${index + 1}`} maxLength={80} className={cn(inputCls, "h-8")} aria-label="Pane name" />
        {canAdd && <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Duplicate pane" title="Duplicate pane" onClick={onDuplicate}><Copy className="h-4 w-4" /></Button>}
        {canRemove && <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Remove pane" title="Remove pane" onClick={onRemove}><X className="h-4 w-4" /></Button>}
      </div>
      {pane.shift && !first ? (
        <p className="mb-3 text-xs text-muted-foreground">
          {pane.shift === "prev" ? "The period before pane 1's" : "Pane 1's period, a year earlier"}.{" "}
          <button type="button" className="text-primary-ink hover:underline" onClick={() => set({ shift: null })}>Set dates instead</button>
        </p>
      ) : (
        <div className="mb-3 grid gap-2 sm:grid-cols-2">
          <select aria-label="Period" className={cn(selectCls, "h-9")} value={pane.preset} onChange={(e) => set({ preset: e.target.value })}>
            {PRESETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <select aria-label="Date basis" className={cn(selectCls, "h-9")} value={pane.basis} onChange={(e) => set({ basis: e.target.value })}>
            {BASES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          {pane.preset === "custom" && <>
            <Input type="date" aria-label="From" value={pane.start} onChange={(e) => set({ start: e.target.value })} className={cn(inputCls, "h-9")} />
            <Input type="date" aria-label="To" value={pane.end} onChange={(e) => set({ end: e.target.value })} className={cn(inputCls, "h-9")} />
          </>}
          {!first && (
            <select aria-label="Or shift pane 1" className={cn(selectCls, "h-9 sm:col-span-2")} value="" onChange={(e) => e.target.value && set({ shift: e.target.value })}>
              <option value="">Or follow pane 1's period…</option><option value="prev">Previous period</option><option value="yoy">Same period last year</option>
            </select>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {dims.map(([k, l, opts]) => <MultiPick key={k} label={l} options={opts} value={pane.filters[k] || []} onChange={(v) => setF(k, v)} />)}
      </div>
      <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
        Amount
        <Input type="number" min="0" placeholder="Min" value={amt.gte ?? ""} onChange={(e) => setF("amount", { ...amt, gte: e.target.value })} className={cn(inputCls, "h-8 w-28")} aria-label="Minimum amount" />
        to
        <Input type="number" min="0" placeholder="Max" value={amt.lte ?? ""} onChange={(e) => setF("amount", { ...amt, lte: e.target.value })} className={cn(inputCls, "h-8 w-28")} aria-label="Maximum amount" />
      </div>
    </div>
  );
};

// --- Drill-down: the deals behind a row ------------------------------------------------------------------------------------

const bucketRange = (g, key) => {
  const k = String(key);
  if (g === "year" && /^\d{4}$/.test(k)) return [`${k}-01-01`, `${k}-12-31`];
  if (g === "quarter") {
    const m = k.match(/^(\d{4})-Q([1-4])$/);
    if (m) { const s = (Number(m[2]) - 1) * 3 + 1; const e = new Date(Number(m[1]), s + 2, 0).getDate(); return [`${m[1]}-${String(s).padStart(2, "0")}-01`, `${m[1]}-${String(s + 2).padStart(2, "0")}-${e}`]; }
  }
  if (g === "month") {
    const m = k.match(/^(\d{4})-(\d{2})$/);
    if (m) return [`${k}-01`, `${k}-${new Date(Number(m[1]), Number(m[2]), 0).getDate()}`];
  }
  return null;
};

/** The list request and the in-browser checks for one pane (and optionally one row of the result). */
const drillSpec = (pane, filters, group, split, rowKey) => {
  const params = { basis: pane.period?.basis || "closed_on" };
  let start = pane.period?.start || null;
  let end = pane.period?.end || null;
  const local = [];
  Object.entries(filters || {}).forEach(([k, v]) => {
    if (Array.isArray(v) && v.length) {
      if (LIST_FILTERS.includes(k)) params[k] = v.join("|"); else local.push((d) => v.map(String).includes(String(d[k] ?? "Not recorded")));
    } else if (k === "amount" && v && (v.gte != null || v.lte != null)) local.push((d) => (v.gte == null || (d.amount || 0) >= v.gte) && (v.lte == null || (d.amount || 0) <= v.lte));
  });
  const keys = rowKey == null ? [] : Array.isArray(rowKey) ? [[group, rowKey[0]], [split, rowKey[1]]] : [[group, rowKey]];
  keys.forEach(([g, v]) => {
    if (!g || g === "none") return;
    const br = bucketRange(g, v);
    if (br) { start = start && start > br[0] ? start : br[0]; end = end && end < br[1] ? end : br[1]; return; }
    if (LIST_FILTERS.includes(g)) params[g] = String(v);
    else if (g === "stage_label") local.push((d) => String(d.stage_label ?? "Not recorded") === String(v));
    else local.push((d) => String(d[g] ?? "Not recorded") === String(v));
  });
  if (start) params.start = start;
  if (end) params.end = end;
  return { params, local };
};

const Drill = ({ drill, onClose }) => {
  const { openDeal } = useCrm();
  const [data, setData] = useState(undefined);
  useEffect(() => {
    if (!drill) return;
    setData(undefined);
    const { params, local } = drill.spec;
    fetchAllDeals(params, 2000).then((r) => setData({ ...r, deals: r.deals.filter((d) => local.every((fn) => fn(d))) })).catch((e) => { toast.error(formatApiError(e)); setData(null); });
  }, [drill]);
  return (
    <Sheet open={!!drill} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto border-line/10 bg-background text-foreground sm:max-w-5xl">
        <SheetHeader><SheetTitle className="font-display">{drill?.title}</SheetTitle><SheetDescription>{drill?.sub}</SheetDescription></SheetHeader>
        <div className="mt-4">
          {data === undefined ? <div className="grid h-40 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>
            : data === null ? <p className="text-sm text-muted-foreground">The deals could not be loaded.</p>
              : <>
                {data.capped && <p className="mb-2 text-xs text-muted-foreground">Showing the first 2,000 deals.</p>}
                <DealTable deals={data.deals} onOpen={openDeal} />
              </>}
        </div>
      </SheetContent>
    </Sheet>
  );
};

// --- Save ----------------------------------------------------------------------------------------------------------------------

const SaveDialog = ({ open, onOpenChange, onSave, initial }) => {
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [digest, setDigest] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setName(initial?.name || ""); setShared(!!initial?.shared); setDigest(initial?.config?.digest === "weekly"); } }, [open, initial]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md border-line/10 bg-background text-foreground">
        <DialogHeader><DialogTitle className="font-display">Save as report</DialogTitle><DialogDescription>It shows under Saved reports. A shared report runs with each viewer's own access.</DialogDescription></DialogHeader>
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Report name" className={inputCls} maxLength={120} data-testid="crm-compare-name" />
        <label className="flex items-center gap-2 text-sm"><Switch checked={shared} onCheckedChange={setShared} /> Share with everyone who can see the CRM</label>
        <label className="flex items-center gap-2 text-sm"><Switch checked={digest} onCheckedChange={setDigest} /> Email me a weekly digest</label>
        {digest && <p className="text-xs text-muted-foreground">Your choice is saved with the report. Weekly emails start once the server sends report digests.</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy || !name.trim()} onClick={async () => { setBusy(true); try { await onSave({ name: name.trim(), shared, digest }); onOpenChange(false); } catch { /* toast shown */ } finally { setBusy(false); } }}>
            {busy && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

// --- The page --------------------------------------------------------------------------------------------------------------------

/** The result as a table (same layout as the server's CSV): one row per group, each measure per pane, then the changes. */
const resultTable = (res) => {
  const labels = res.panes.map((p) => p.label);
  const head = [res.group_label];
  res.measures.forEach((m) => {
    labels.forEach((l) => head.push(labels.length > 1 ? `${m.label} (${l})` : m.label));
    labels.slice(1).forEach((l) => head.push(`${m.label} change vs ${l}`));
  });
  const rows = res.rows.map((r) => {
    const line = [r.label];
    res.measures.forEach((m) => {
      line.push(r.values[m.key] ?? null, ...(r.compare || []).map((c) => c[m.key] ?? null), ...(r.deltas || []).map((d) => d[m.key]?.abs ?? null));
    });
    return line;
  });
  return [head, ...rows];
};

export default function CrmCompare() {
  const { pipelines } = useCrm();
  const { user } = useAdmin();
  const ink = useChartInk();
  const dims = useDims();
  const [params, setParams] = useSearchParams();
  const [st, setSt] = useState(() => {
    const s = params.get("s") && dec(params.get("s"));
    if (s?.panes?.length) return withIds(s);
    const q = params.get("query");
    if (q) { try { return fromQuery(JSON.parse(q)); } catch { /* fall through */ } }
    return DEFAULT();
  });
  const [active, setActive] = useState(0);
  const [report, setReport] = useState(null);
  const [res, setRes] = useState(undefined);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sort, setSort] = useState(null);
  const [drill, setDrill] = useState(null);
  const [modeVals, setModeVals] = useState([]);

  // A saved report: ?report=<id> loads its stored state (or its query payload).
  const reportId = params.get("report");
  useEffect(() => {
    if (!reportId) return;
    fetchCrmReports().then((r) => {
      const rep = (r.reports || []).find((x) => x.id === reportId);
      if (!rep) { toast.error("That report is not available to you"); return; }
      setReport(rep);
      if (rep.config?.state?.panes) setSt(withIds(rep.config.state));
      else if (rep.query) setSt(fromQuery(rep.query));
    }).catch((e) => toast.error(formatApiError(e)));
  }, [reportId]);

  // Keep the URL in step (replace, so Back leaves the page).
  const stateParam = useMemo(() => enc({ ...st, panes: st.panes.map(strip) }), [st]);
  useEffect(() => {
    const next = new URLSearchParams();
    next.set("s", stateParam);
    if (reportId) next.set("report", reportId);
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
  }, [stateParam]); // eslint-disable-line react-hooks/exhaustive-deps

  const payload = useMemo(() => toPayload(st), [st]);
  const key = JSON.stringify(payload);
  const shiftBlocked = st.panes.some((p, i) => i > 0 && p.shift) && st.panes[0].preset === "all";
  useEffect(() => {
    if (shiftBlocked) { setRes(null); setErr("Pick a period for pane 1 to compare it with an earlier one."); return undefined; }
    const t = setTimeout(() => {
      setRes(undefined);
      setErr("");
      runCrmQuery(JSON.parse(key)).then(setRes).catch((e) => { setErr(formatApiError(e)); setRes(null); });
    }, 350);
    return () => clearTimeout(t);
  }, [key, shiftBlocked]);

  const set = (patch) => setSt((s) => ({ ...s, ...patch }));
  const setPane = (i, p) => setSt((s) => ({ ...s, mode: "custom", panes: s.panes.map((x, j) => (j === i ? p : x)) }));
  const addPane = (from) => setSt((s) => (s.panes.length >= MAX_PANES ? s : { ...s, mode: "custom", panes: [...s.panes, newPane({ ...strip(from || s.panes[s.panes.length - 1]), label: "" })] }));
  const removePane = (i) => { setSt((s) => ({ ...s, mode: "custom", panes: s.panes.filter((_, j) => j !== i) })); setActive(0); };
  const toggleMeasure = (m) => {
    const next = st.measures.includes(m) ? st.measures.filter((x) => x !== m) : [...st.measures, m].slice(0, 8);
    if (next.length) set({ measures: next });
  };

  const applyMode = (mode, vals = modeVals) => {
    const p0 = st.panes[0];
    if (mode === "prev" || mode === "yoy") {
      set({ mode, panes: [{ ...p0, preset: p0.preset === "all" ? "this_quarter" : p0.preset }, newPane({ ...strip(p0), label: mode === "prev" ? "Previous period" : "Same period last year", shift: mode })] });
    } else if (["owner", "family", "region"].includes(mode)) {
      setModeVals(vals);
      if (vals.length < 2) { set({ mode }); return; }
      set({ mode, panes: vals.slice(0, MAX_PANES).map((v) => newPane({ ...strip(p0), shift: null, label: v, filters: { ...p0.filters, [mode]: [v] } })) });
    } else set({ mode });
    setActive(0);
  };

  const measures = res?.measures || [];
  const chartM = measures.find((m) => m.key === st.chart_measure) || measures[0];

  const sortedRows = useMemo(() => {
    if (!res?.rows) return [];
    if (!sort) return res.rows;
    const val = (r) => (sort.col === "label" ? r.label : sort.col.startsWith("d:") ? r.deltas?.[0]?.[sort.col.slice(2)]?.abs
      : (sort.pane ? r.compare?.[sort.pane - 1] : r.values)?.[sort.col]);
    return [...res.rows].sort((a, b) => {
      const x = val(a); const y = val(b);
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === "number" ? x - y : String(x).localeCompare(String(y))) * sort.dir;
    });
  }, [res, sort]);
  const sortBy = (col, pane = 0) => setSort((s) => (s && s.col === col && s.pane === pane ? { ...s, dir: -s.dir } : { col, pane, dir: col === "label" ? 1 : -1 }));
  const SortIcon = ({ col, pane = 0 }) => (sort?.col === col && sort?.pane === pane ? (sort.dir > 0 ? <ArrowUp className="inline h-3 w-3" /> : <ArrowDown className="inline h-3 w-3" />) : null);

  const chart = useMemo(() => {
    if (!res?.rows?.length || !chartM) return null;
    const k = chartM.key;
    const rows = res.rows.slice(0, 30);
    if (res.split_by && st.chart !== "waterfall" && st.chart !== "funnel") {
      const groups = new Map();
      const splits = [];
      rows.forEach((r) => {
        const [g, s] = Array.isArray(r.key) ? r.key : [r.key, ""];
        const sk = String(s ?? "—");
        if (!splits.includes(sk)) splits.push(sk);
        if (!groups.has(String(g))) groups.set(String(g), { name: String(r.label || "").split(" · ")[0] || String(g) });
        groups.get(String(g))[sk] = r.values[k] || 0;
      });
      return { data: [...groups.values()], series: splits.slice(0, 8).map((s, i) => ({ key: s, name: s, color: PALETTE[i % PALETTE.length] })) };
    }
    if (st.chart === "waterfall") {
      // Two or more panes: from pane 2's total to pane 1's, one step per group. One pane: each group adds to the total.
      const two = res.panes.length > 1;
      const steps = rows.map((r) => ({ name: r.label, delta: two ? (r.values[k] || 0) - (r.compare?.[0]?.[k] || 0) : r.values[k] || 0 }));
      let run = two ? res.panes[1].totals?.[k] || 0 : 0;
      const data = two ? [{ name: res.panes[1].label, base: 0, up: run, down: 0, total: true }] : [];
      steps.forEach((s) => {
        const next = run + s.delta;
        data.push({ name: s.name, base: Math.min(run, next), up: s.delta >= 0 ? s.delta : 0, down: s.delta < 0 ? -s.delta : 0 });
        run = next;
      });
      data.push({ name: two ? res.panes[0].label : "Total", base: 0, up: run, down: 0, total: true });
      return { data, waterfall: true };
    }
    if (st.chart === "funnel") {
      return { data: rows.map((r, i) => ({ name: r.label, value: r.values[k] || 0, fill: PALETTE[i % PALETTE.length] })).filter((x) => x.value > 0), funnel: true };
    }
    return {
      data: rows.map((r) => ({ name: r.label, p0: r.values[k] || 0, ...Object.fromEntries((r.compare || []).map((c, i) => [`p${i + 1}`, c[k] || 0])) })),
      series: res.panes.map((p, i) => ({ key: `p${i}`, name: p.label, color: PALETTE[i % PALETTE.length] })),
    };
  }, [res, chartM, st.chart]);

  const openDrill = (paneIdx, row) => {
    if (!res) return;
    const p = res.panes[paneIdx];
    setDrill({
      title: row ? `${row.label} · ${p.label}` : p.label,
      sub: p.period?.start ? `${p.period.basis_label} ${fmtDate(p.period.start)} to ${fmtDate(p.period.end)}` : "All dates",
      spec: drillSpec(p, payload.compare?.[paneIdx - 1]?.filters && paneIdx > 0 ? { ...payload.filters, ...payload.compare[paneIdx - 1].filters } : payload.filters, res.group_by, res.split_by, row ? row.key : null),
    });
  };

  const save = async ({ name, shared, digest }) => {
    try {
      const body = { name, shared, config: { view: "compare", state: { ...st, panes: st.panes.map(strip) }, ...(digest ? { digest: "weekly" } : {}) }, query: payload };
      const r = await saveCrmReport(body, report && report.owner_id === user?.id ? report.id : undefined);
      setReport(r);
      toast.success("Report saved");
    } catch (e) { toast.error(formatApiError(e)); throw e; }
  };
  const csv = async () => {
    setBusy(true);
    try { downloadBlob(await crmQueryCsv(payload), "markhub-compare.csv"); } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(false); }
  };
  const xlsx = () => { if (res) downloadBlob(xlsxBlob(resultTable(res), "Compare"), "markhub-compare.xlsx"); };
  const share = async () => {
    try { await navigator.clipboard.writeText(window.location.href); toast.success("Link copied. It opens this comparison with the viewer's own access."); } catch { toast.error("Could not copy the link"); }
  };
  const reset = () => { setSt(DEFAULT()); setReport(null); setSort(null); setActive(0); setModeVals([]); };

  const stages = useMemo(() => stagesOf(pipelines, "commercial").filter((s) => !["lost", "no_opp", "stalled"].includes(s.key)), [pipelines]);
  const modeDim = dims.find(([k]) => k === st.mode);
  const n = st.panes.length;

  return (
    <div className="space-y-6" data-testid="crm-compare">
      <Panel title={report ? report.name : "Compare"} sub="Up to four panes side by side, each with its own filters and period"
        action={<div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={reset}><RotateCcw /> Reset</Button>
          {n < MAX_PANES && <Button size="sm" variant="outline" onClick={() => addPane()} data-testid="crm-compare-add"><Plus /> Add pane</Button>}
        </div>}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs text-muted-foreground">Compare
            <select className={cn(selectCls, "mt-1 block w-full")} value={st.mode} onChange={(e) => applyMode(e.target.value, [])} data-testid="crm-compare-mode">
              {MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <label className="text-xs text-muted-foreground">Group by
            <select className={cn(selectCls, "mt-1 block w-full")} value={st.group_by} onChange={(e) => set({ group_by: e.target.value, split_by: st.split_by === e.target.value ? "" : st.split_by })} data-testid="crm-compare-group">
              {GROUPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <label className="text-xs text-muted-foreground">Split by
            <select className={cn(selectCls, "mt-1 block w-full")} value={st.split_by} onChange={(e) => set({ split_by: e.target.value })}>
              {[["", "No split"], ...GROUPS.filter(([k]) => k !== "none" && k !== st.group_by)].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <div className="flex flex-col justify-end gap-1.5 text-xs">
            <label className="flex items-center gap-2"><Switch checked={st.options.confirmed_only} onCheckedChange={(v) => set({ options: { ...st.options, confirmed_only: v } })} /> Confirmed deals only</label>
            <label className="flex items-center gap-2"><Switch checked={st.options.include_overdue} onCheckedChange={(v) => set({ options: { ...st.options, include_overdue: v } })} /> Count overdue open deals</label>
            <label className="flex items-center gap-2"><Switch checked={st.options.exclude_partner} onCheckedChange={(v) => set({ options: { ...st.options, exclude_partner: v } })} /> Leave out partner pursuits</label>
          </div>
        </div>
        {modeDim && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Pick 2 to 4:</span>
            <MultiPick label={modeDim[1]} options={modeDim[2]} value={modeVals} max={MAX_PANES} onChange={(v) => applyMode(st.mode, v)} />
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-1.5" data-testid="crm-compare-measures">
          {ALL_MEASURES.map(([k, l]) => (
            <button key={k} type="button" onClick={() => toggleMeasure(k)}
              className={cn("rounded-full border px-2.5 py-1 text-xs", st.measures.includes(k) ? "border-teal/50 bg-teal/10" : "border-line/10 text-muted-foreground hover:text-foreground")}>
              {l}{st.measures.includes(k) && st.measures.length > 1 && <X className="ml-1 inline h-3 w-3" />}
            </button>
          ))}
        </div>
        {st.measures.includes("conversion") && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            Conversion from
            <select className={cn(selectCls, "h-9")} value={st.conversion?.from || ""} onChange={(e) => set({ conversion: { ...st.conversion, from: e.target.value } })} aria-label="From stage">
              <option value="">Pick a stage</option>{stages.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
            to
            <select className={cn(selectCls, "h-9")} value={st.conversion?.to || ""} onChange={(e) => set({ conversion: { ...st.conversion, to: e.target.value } })} aria-label="To stage">
              <option value="">Pick a stage</option>{stages.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>
        )}
      </Panel>

      {n > 1 && (
        <div className="lg:hidden">
          <Segmented layoutId="crm-compare-pane-tabs" value={String(active)} onChange={(v) => setActive(Number(v))} options={st.panes.map((p, i) => ({ key: String(i), label: p.label || `Pane ${i + 1}` }))} />
        </div>
      )}
      <div className={cn("grid gap-4", n === 2 && "lg:grid-cols-2", n === 3 && "lg:grid-cols-3", n === 4 && "lg:grid-cols-2 2xl:grid-cols-4")}>
        {st.panes.map((p, i) => (
          <PaneEditor key={p.id} pane={p} index={i} first={i === 0} dims={dims} canRemove={n > 1} canAdd={n < MAX_PANES}
            onChange={(x) => setPane(i, x)} onRemove={() => removePane(i)} onDuplicate={() => addPane(p)}
            className={cn(i !== active && "hidden lg:block")} />
        ))}
      </div>

      <Panel title={res ? `${res.measures.map((m) => m.label).join(", ")}${res.group_by !== "none" ? ` by ${(res.group_label || "").toLowerCase()}` : ""}` : "Result"}
        sub={res ? res.panes.map((p) => `${p.label}: ${p.period?.start ? `${fmtDate(p.period.start)} – ${fmtDate(p.period.end)}` : "all dates"}`).join(" · ") : undefined}
        action={<div className="flex flex-wrap items-center gap-2">
          <Segmented layoutId="crm-compare-chart" value={st.chart} onChange={(v) => set({ chart: v })} options={CHARTS} />
          <Button size="sm" variant="outline" onClick={csv} disabled={busy || !res}>{busy ? <Loader2 className="animate-spin" /> : <Download />} CSV</Button>
          <Button size="sm" variant="outline" onClick={xlsx} disabled={!res}><FileSpreadsheet /> XLSX</Button>
          <Button size="sm" variant="outline" onClick={share}><Share2 /> Copy link</Button>
          <Button size="sm" onClick={() => setSaving(true)} disabled={!res} data-testid="crm-compare-save"><Save /> Save</Button>
        </div>}>
        {res === undefined ? <div className="grid h-48 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div> : res === null ? (
          <p className="text-sm text-red-300">{err || "The comparison could not run."}</p>
        ) : !res.rows.length ? <p className="text-sm text-muted-foreground">No deals match.</p> : (
          <>
            {measures.length > 1 && (
              <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">Chart shows
                <select className={cn(selectCls, "h-8")} value={chartM?.key} onChange={(e) => set({ chart_measure: e.target.value })} aria-label="Chart measure">
                  {measures.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
                </select>
              </div>
            )}
            {chart && (
              <div className="mb-6 h-80" data-testid="crm-compare-chart">
                <ResponsiveContainer>
                  {chart.funnel ? (
                    <FunnelChart>
                      <Tooltip formatter={(v) => fmt(chartM, v)} contentStyle={{ background: ink.ring, border: "none", borderRadius: 12 }} />
                      <Funnel dataKey="value" data={chart.data} isAnimationActive={false}>
                        <LabelList position="right" dataKey="name" fill={ink.ink} stroke="none" fontSize={11} />
                      </Funnel>
                    </FunnelChart>
                  ) : chart.waterfall ? (
                    <BarChart data={chart.data} margin={{ left: 8, right: 16, bottom: 8 }}>
                      <CartesianGrid vertical={false} stroke={ink.grid} />
                      <XAxis dataKey="name" tickFormatter={short} tick={{ fill: ink.ink, fontSize: 11 }} axisLine={false} tickLine={false} interval={0} angle={chart.data.length > 8 ? -30 : 0} textAnchor={chart.data.length > 8 ? "end" : "middle"} height={chart.data.length > 8 ? 60 : 30} />
                      <YAxis tickFormatter={(v) => fmt(chartM, v)} tick={{ fill: ink.ink, fontSize: 11 }} axisLine={false} tickLine={false} width={64} />
                      <Tooltip formatter={(v, name) => (name === "base" ? null : fmt(chartM, v))} contentStyle={{ background: ink.ring, border: "none", borderRadius: 12 }} cursor={{ fill: ink.grid }} />
                      <Bar dataKey="base" stackId="w" fill="transparent" />
                      <Bar dataKey="up" name="Up" stackId="w">{chart.data.map((d) => <Cell key={d.name} fill={d.total ? "var(--s1)" : "var(--s3)"} />)}</Bar>
                      <Bar dataKey="down" name="Down" stackId="w" fill="var(--s2)" />
                    </BarChart>
                  ) : (() => {
                    const Plot = st.chart === "line" ? LineChart : BarChart;
                    return (
                      <Plot data={chart.data} margin={{ left: 8, right: 16, bottom: 8 }}>
                        <CartesianGrid vertical={false} stroke={ink.grid} />
                        <XAxis dataKey="name" tickFormatter={short} tick={{ fill: ink.ink, fontSize: 11 }} axisLine={false} tickLine={false} interval={0} angle={chart.data.length > 8 ? -30 : 0} textAnchor={chart.data.length > 8 ? "end" : "middle"} height={chart.data.length > 8 ? 60 : 30} />
                        <YAxis tickFormatter={(v) => fmt(chartM, v)} tick={{ fill: ink.ink, fontSize: 11 }} axisLine={false} tickLine={false} width={64} />
                        <Tooltip formatter={(v) => fmt(chartM, v)} contentStyle={{ background: ink.ring, border: "none", borderRadius: 12 }} cursor={{ fill: ink.grid }} />
                        {chart.series.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
                        {chart.series.map((s) => (st.chart === "line"
                          ? <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={false} />
                          : <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} stackId={st.chart === "stacked" ? "a" : undefined} radius={st.chart === "stacked" ? 0 : [4, 4, 0, 0]} />))}
                      </Plot>
                    );
                  })()}
                </ResponsiveContainer>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm" data-testid="crm-compare-table">
                <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                  <th className="py-2"><button type="button" className="uppercase hover:text-foreground" onClick={() => sortBy("label")}>{res.group_label} <SortIcon col="label" /></button></th>
                  {measures.map((m) => res.panes.map((p, i) => (
                    <th key={`${m.key}${i}`} className="text-right"><button type="button" className="uppercase hover:text-foreground" onClick={() => sortBy(m.key, i)}>
                      {m.label}{res.panes.length > 1 ? ` (${p.label})` : ""} <SortIcon col={m.key} pane={i} />
                    </button></th>
                  )))}
                  {res.panes.length > 1 && measures.map((m) => (
                    <th key={`${m.key}d`} className="text-right"><button type="button" className="uppercase hover:text-foreground" onClick={() => sortBy(`d:${m.key}`)}>Change in {m.label.toLowerCase()} <SortIcon col={`d:${m.key}`} /></button></th>
                  ))}
                </tr></thead>
                <tbody>
                  {sortedRows.map((r) => (
                    <tr key={JSON.stringify(r.key)} className="cursor-pointer border-t border-line/5 hover:bg-line/5" onClick={() => openDrill(0, r)} title="See the deals">
                      <td className="py-1.5">{r.label}</td>
                      {measures.map((m) => [r.values, ...(r.compare || [])].map((v, i) => (
                        <td key={`${m.key}${i}`} className="text-right tabular-nums" onClick={(e) => { if (i) { e.stopPropagation(); openDrill(i, r); } }}>{fmt(m, v?.[m.key])}</td>
                      )))}
                      {res.panes.length > 1 && measures.map((m) => (
                        <td key={`${m.key}d`} className="text-right">
                          {(r.deltas || []).map((dd, j) => {
                            const d = dd[m.key];
                            return (
                              <span key={j} title={`vs ${res.panes[j + 1].label}`} className={cn("block tabular-nums", d?.abs > 0 ? "text-emerald-400" : d?.abs < 0 ? "text-red-400" : "text-muted-foreground",
                                d?.significant && "rounded bg-amber-400/15 px-1 font-semibold")}>
                                {res.panes.length > 2 && <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: PALETTE[j + 1] }} />}{fmtDelta(m, d)}
                              </span>
                            );
                          })}
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr className="border-t border-line/15 font-medium">
                    <td className="py-1.5"><button type="button" className="hover:underline" onClick={() => openDrill(0, null)}>Total</button></td>
                    {measures.map((m) => res.panes.map((p, i) => <td key={`${m.key}${i}`} className="text-right tabular-nums">{fmt(m, p.totals?.[m.key])}</td>))}
                    {res.panes.length > 1 && measures.map((m) => (
                      <td key={`${m.key}d`} className="text-right">{(res.deltas || []).map((dd, j) => (
                        <span key={j} className={cn("block tabular-nums", dd[m.key]?.significant && "rounded bg-amber-400/15 px-1 font-semibold")}>{fmtDelta(m, dd[m.key])}</span>
                      ))}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
              {res.panes.map((p, i) => (
                <span key={i} className="inline-flex items-center gap-1.5">
                  {res.panes.length > 1 && <span className="h-2 w-2 rounded-full" style={{ background: PALETTE[i] }} />}
                  <QualityNote quality={p.quality} testId={`crm-compare-quality-${i}`} />
                </span>
              ))}
              {res.panes.length > 1 && <span className="text-xs text-muted-foreground">Highlighted changes are 20% or more.</span>}
              {res.total_rows > res.rows.length && <span className="text-xs text-muted-foreground">Showing {res.rows.length} of {res.total_rows} rows.</span>}
            </div>
          </>
        )}
      </Panel>
      <SaveDialog open={saving} onOpenChange={setSaving} onSave={save} initial={report} />
      <Drill drill={drill} onClose={() => setDrill(null)} />
    </div>
  );
}
