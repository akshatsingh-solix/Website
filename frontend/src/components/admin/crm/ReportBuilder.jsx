// The report builder: pick measures, a grouping (and a split), the period and a comparison, see a chart and a table,
// download a CSV and save or share it. Its state lives in the URL, so a link to the page is a link to the report.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download, Loader2, Save, Share2, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { crmQueryCsv, formatApiError, runCrmQuery, saveCrmReport } from "@/lib/adminApi";
import { Panel, inputCls, selectCls } from "@/components/admin/kit";
import { Segmented } from "@/components/admin/motion";
import { useChartInk } from "@/components/admin/theme";
import { days, downloadBlob, money, num, pct } from "@/components/admin/crmKit";

export const MEASURES = [
  ["won", "Won"], ["won_count", "Deals won"], ["amount", "Amount"], ["count", "Deals"], ["open", "Open pipeline"], ["open_count", "Open deals"],
  ["weighted", "Weighted"], ["lost", "Lost"], ["lost_count", "Deals lost"], ["no_opp_count", "Closed – no opportunity"], ["win_rate", "Win rate (count)"],
  ["win_rate_value", "Win rate (value)"], ["avg_deal", "Average won deal"], ["cycle_days", "Average days to close"], ["arr", "Annual recurring revenue"],
  ["overdue", "Overdue"], ["pipeline_created", "Pipeline created"], ["slipped", "Slipped"], ["slipped_count", "Deals slipped"], ["coverage", "Coverage"],
];
export const GROUPS = [
  ["none", "Total"], ["owner", "Sales rep"], ["product", "Product"], ["family", "Product family"], ["region", "Region"], ["country", "Country"],
  ["deal_type", "Deal type"], ["stage_label", "Stage"], ["stage_group", "Outcome"], ["pipeline", "Pipeline"], ["source", "Deal source"], ["team", "Sales team"],
  ["license_type", "Licence type"], ["deployment", "Deployment"], ["forecast_category", "Forecast category"], ["company_name", "Company"],
  ["month", "Month"], ["quarter", "Quarter"], ["year", "Year"],
];
const BASES = [["closed_on", "Closed in"], ["created_date", "Created in"], ["close_date", "Expected to close in"], ["entered_stage_date", "Entered stage in"]];
const PRESETS = [
  ["this_quarter", "This quarter"], ["last_quarter", "Last quarter"], ["next_quarter", "Next quarter"], ["this_month", "This month"], ["last_month", "Last month"],
  ["this_half", "This half"], ["last_half", "Last half"], ["ytd", "Year to date"], ["this_year", "This year"], ["last_year", "Last year"],
  ["last_30_days", "Last 30 days"], ["last_90_days", "Last 90 days"], ["last_12_months", "Last 12 months"], ["all", "All time"],
];
const COMPARE = [{ key: "none", label: "No comparison" }, { key: "prev", label: "Previous period" }, { key: "yoy", label: "Last year" }];
const CHARTS = [{ key: "bar", label: "Bars" }, { key: "stacked", label: "Stacked" }, { key: "line", label: "Line" }, { key: "table", label: "Table only" }];
const PALETTE = ["#3987e5", "#d95926", "#199e70", "#8b7cf6", "#c99a2e", "#db2777", "#0e7490", "#4d7c0f", "#64748b", "#b45309"];
export const BUILDER_KEYS = ["m", "g", "s", "b", "p", "c", "v"];
const DEFAULTS = { m: "won,won_count", g: "owner", s: "", b: "closed_on", p: "this_quarter", c: "none", v: "bar" };

/** Format one value by the measure's kind (as the query names it). */
const fmt = (m, v) => {
  if (v === null || v === undefined) return "—";
  if (m.key === "coverage") return `${Number(v).toFixed(1)}×`;
  if (m.rate) return pct(v);
  if (m.money) return money(v);
  if (m.key === "cycle_days") return days(v);
  return num(v);
};
const short = (s) => (String(s ?? "").length > 18 ? `${String(s).slice(0, 17)}…` : String(s ?? ""));

/** The builder's state from the URL params (`get(k)`), with defaults. */
const stateFrom = (get) => Object.fromEntries(BUILDER_KEYS.map((k) => [k, get(k) ?? DEFAULTS[k]]));

/** The query payload for a builder state and the page filters ({ key: "a|b" } or { pipeline }). */
export const toQuery = (st, filters) => {
  const f = {};
  Object.entries(filters || {}).forEach(([k, v]) => { if (v) f[k] = String(v).split("|"); });
  const q = { measures: st.m.split(",").filter(Boolean), group_by: st.g || "none", date_basis: st.b, filters: f, limit: 500 };
  if (st.s && st.s !== st.g) q.split_by = st.s;
  if (st.p && st.p !== "all") q.date_range = { preset: st.p };
  if (st.c !== "none" && st.p !== "all") q.compare = [{ shift: st.c }];
  return q;
};

const Pick = ({ label, value, onChange, options, testId }) => (
  <label className="text-xs text-muted-foreground">{label}
    <select className={cn(selectCls, "mt-1 block w-full")} value={value} onChange={(e) => onChange(e.target.value)} data-testid={testId}>
      {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    </select>
  </label>
);

const SaveDialog = ({ open, onOpenChange, onSave }) => {
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setName(""); setShared(false); } }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md border-line/10 bg-background text-foreground">
        <DialogHeader><DialogTitle className="font-display">Save as report</DialogTitle><DialogDescription>It shows under Saved reports. Shared reports run with each viewer's own access.</DialogDescription></DialogHeader>
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Report name" className={inputCls} maxLength={120} data-testid="crm-builder-name" />
        <label className="flex items-center gap-2 text-sm"><Switch checked={shared} onCheckedChange={setShared} /> Share with everyone who can see the CRM</label>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy || !name.trim()} onClick={async () => { setBusy(true); try { await onSave(name.trim(), shared); onOpenChange(false); } finally { setBusy(false); } }}>
            {busy && <Loader2 className="animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/**
 * `params` / `setParam(obj)`: the page's URL params (the builder reads and writes BUILDER_KEYS). `filters`: the page
 * filters (owner, region, ... and the pipeline from the header).
 */
export const ReportBuilder = ({ params, setParam, filters, onSaved }) => {
  const ink = useChartInk();
  const st = useMemo(() => stateFrom((k) => params.get(k)), [params]);
  const set = (k, v) => setParam({ [k]: v === DEFAULTS[k] ? null : v });
  const query = useMemo(() => toQuery(st, filters), [st, filters]);
  const key = JSON.stringify(query);
  const [res, setRes] = useState(undefined);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [csv, setCsv] = useState(false);
  const run = useCallback(() => {
    setRes(undefined);
    setErr("");
    runCrmQuery(JSON.parse(key)).then(setRes).catch((e) => { setErr(formatApiError(e)); setRes(null); });
  }, [key]);
  useEffect(() => { run(); }, [run]);
  const measures = st.m.split(",").filter(Boolean);
  const toggleMeasure = (m) => {
    const next = measures.includes(m) ? measures.filter((x) => x !== m) : [...measures, m].slice(0, 6);
    if (next.length) set("m", next.join(","));
  };
  const save = async (name, shared) => {
    try {
      await saveCrmReport({ name, shared, config: { view: "builder", params: Object.fromEntries(BUILDER_KEYS.map((k) => [k, st[k]])), filters }, query });
      toast.success("Report saved");
      onSaved?.();
    } catch (e) { toast.error(formatApiError(e)); throw e; }
  };
  const download = async () => {
    setCsv(true);
    try { downloadBlob(await crmQueryCsv(query), "markhub-report.csv"); } catch (e) { toast.error(formatApiError(e)); } finally { setCsv(false); }
  };
  const share = async () => {
    try { await navigator.clipboard.writeText(window.location.href); toast.success("Link copied. It opens this report with the viewer's own access."); } catch { toast.error("Could not copy the link"); }
  };

  // Chart data: one point per group; series are panes (no split) or split values (first measure, current pane).
  const chart = useMemo(() => {
    if (!res?.rows?.length) return null;
    const m0 = res.measures[0];
    if (res.split_by) {
      const groups = new Map();
      const splits = [];
      res.rows.forEach((r) => {
        const [g, s] = Array.isArray(r.key) ? r.key : [r.key, ""];
        const gl = String(r.label || "").split(" · ")[0] || String(g);
        const sk = String(s ?? "—");
        if (!splits.includes(sk)) splits.push(sk);
        if (!groups.has(String(g))) groups.set(String(g), { name: gl });
        groups.get(String(g))[sk] = r.values[m0.key] || 0;
      });
      return { m: m0, data: [...groups.values()].slice(0, 30), series: splits.slice(0, 10).map((s, i) => ({ key: s, name: s, color: PALETTE[i % PALETTE.length] })) };
    }
    const panes = res.panes.map((p, i) => ({ key: `p${i}`, name: p.label, color: PALETTE[i % PALETTE.length] }));
    const data = res.rows.slice(0, 30).map((r) => ({ name: r.label, p0: r.values[m0.key] || 0, ...Object.fromEntries((r.compare || []).map((c, i) => [`p${i + 1}`, c[m0.key] || 0])) }));
    return { m: m0, data, series: panes };
  }, [res]);

  const Plot = st.v === "line" ? LineChart : BarChart;
  return (
    <div className="space-y-6" data-testid="crm-report-builder">
      <Panel title="Build a report" sub="Pick what to measure, how to group it and the period">
        <div className="mb-4 flex flex-wrap gap-1.5" data-testid="crm-builder-measures">
          {MEASURES.map(([k, l]) => (
            <button key={k} type="button" onClick={() => toggleMeasure(k)}
              className={cn("rounded-full border px-2.5 py-1 text-xs", measures.includes(k) ? "border-teal/50 bg-teal/10" : "border-line/10 text-muted-foreground hover:text-foreground")}>
              {l}{measures.includes(k) && measures.length > 1 && <X className="ml-1 inline h-3 w-3" />}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Pick label="Group by" value={st.g} onChange={(v) => set("g", v)} options={GROUPS} testId="crm-builder-group" />
          <Pick label="Split by" value={st.s} onChange={(v) => set("s", v)} options={[["", "No split"], ...GROUPS.filter(([k]) => k !== "none" && k !== st.g)]} testId="crm-builder-split" />
          <Pick label="Date" value={st.b} onChange={(v) => set("b", v)} options={BASES} />
          <Pick label="Period" value={st.p} onChange={(v) => set("p", v)} options={PRESETS} testId="crm-builder-period" />
          <Pick label="Compare with" value={st.c} onChange={(v) => set("c", v)} options={COMPARE.map((c) => [c.key, c.label])} />
        </div>
        {st.p === "all" && st.c !== "none" && <p className="mt-2 text-xs text-muted-foreground">Pick a period to compare it with an earlier one.</p>}
      </Panel>

      <Panel title={res ? `${res.measures.map((m) => m.label).join(", ")} by ${(res.group_label || "").toLowerCase()}` : "Result"}
        sub={res?.panes?.[0]?.period?.start ? `${res.panes[0].period.basis_label} ${res.panes[0].period.start} to ${res.panes[0].period.end}` : undefined}
        action={<div className="flex flex-wrap items-center gap-2">
          <Segmented layoutId="crm-builder-chart" value={st.v} onChange={(v) => set("v", v)} options={CHARTS} />
          <Button size="sm" variant="outline" onClick={download} disabled={csv || !res}>{csv ? <Loader2 className="animate-spin" /> : <Download />} CSV</Button>
          <Button size="sm" variant="outline" onClick={share}><Share2 /> Copy link</Button>
          <Button size="sm" onClick={() => setSaving(true)} disabled={!res} data-testid="crm-builder-save"><Save /> Save</Button>
        </div>}>
        {res === undefined ? <div className="grid h-48 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div> : res === null ? (
          <p className="text-sm text-red-300">{err || "The report could not run."}</p>
        ) : !res.rows.length ? <p className="text-sm text-muted-foreground">No deals match.</p> : (
          <>
            {st.v !== "table" && chart && (
              <div className="mb-6 h-72" data-testid="crm-builder-chart">
                <ResponsiveContainer>
                  <Plot data={chart.data} margin={{ left: 8, right: 16, bottom: 8 }}>
                    <CartesianGrid vertical={false} stroke={ink.grid} />
                    <XAxis dataKey="name" tickFormatter={short} tick={{ fill: ink.ink, fontSize: 11 }} axisLine={false} tickLine={false} interval={0} angle={chart.data.length > 8 ? -30 : 0} textAnchor={chart.data.length > 8 ? "end" : "middle"} height={chart.data.length > 8 ? 60 : 30} />
                    <YAxis tickFormatter={(v) => fmt(chart.m, v)} tick={{ fill: ink.ink, fontSize: 11 }} axisLine={false} tickLine={false} width={64} />
                    <Tooltip formatter={(v) => fmt(chart.m, v)} contentStyle={{ background: ink.ring, border: "none", borderRadius: 12 }} cursor={{ fill: ink.grid }} />
                    {chart.series.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
                    {chart.series.map((s) => (st.v === "line"
                      ? <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={false} />
                      : <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} stackId={st.v === "stacked" ? "a" : undefined} radius={st.v === "stacked" ? 0 : [4, 4, 0, 0]} />))}
                  </Plot>
                </ResponsiveContainer>
                {res.measures.length > 1 && <p className="text-center text-xs text-muted-foreground">The chart shows {chart.m.label.toLowerCase()}; the table shows every measure.</p>}
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm" data-testid="crm-builder-table">
                <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                  <th className="py-2">{res.group_label}</th>
                  {res.measures.map((m) => res.panes.map((p, i) => <th key={`${m.key}${i}`} className="text-right">{m.label}{res.panes.length > 1 ? ` (${p.label})` : ""}</th>))}
                  {res.panes.length > 1 && res.measures.map((m) => <th key={`${m.key}d`} className="text-right">Change</th>)}
                </tr></thead>
                <tbody>
                  {res.rows.map((r) => (
                    <tr key={JSON.stringify(r.key)} className="border-t border-line/5">
                      <td className="py-1.5">{r.label}</td>
                      {res.measures.map((m) => [r.values, ...(r.compare || [])].map((v, i) => <td key={`${m.key}${i}`} className="text-right tabular-nums">{fmt(m, v[m.key])}</td>))}
                      {res.panes.length > 1 && res.measures.map((m) => {
                        const d = r.deltas?.[0]?.[m.key];
                        return <td key={`${m.key}d`} className={cn("text-right tabular-nums", d?.abs > 0 ? "text-emerald-300" : d?.abs < 0 ? "text-red-300" : "text-muted-foreground")}>{d?.pct != null ? `${d.pct > 0 ? "+" : ""}${Math.round(d.pct * 100)}%` : "—"}</td>;
                      })}
                    </tr>
                  ))}
                  <tr className="border-t border-line/15 font-medium">
                    <td className="py-1.5">Total</td>
                    {res.measures.map((m) => res.panes.map((p, i) => <td key={`${m.key}${i}`} className="text-right tabular-nums">{fmt(m, p.totals?.[m.key])}</td>))}
                    {res.panes.length > 1 && res.measures.map((m) => {
                      const d = res.deltas?.[0]?.[m.key];
                      return <td key={`${m.key}d`} className="text-right tabular-nums">{d?.pct != null ? `${d.pct > 0 ? "+" : ""}${Math.round(d.pct * 100)}%` : "—"}</td>;
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
            {res.total_rows > res.rows.length && <p className="mt-2 text-xs text-muted-foreground">Showing {res.rows.length} of {res.total_rows} rows. The CSV has them all up to 500.</p>}
            {res.quality && (res.quality.excluded_total > 0 || res.quality.in_period != null) && (
              <p className="mt-3 text-xs text-muted-foreground">
                {res.quality.in_period != null && `${num(res.quality.in_period)} deals in the period.`}
                {res.quality.excluded_total > 0 && ` ${num(res.quality.excluded_total)} left out (duplicates, no stage or legacy).`}
              </p>
            )}
          </>
        )}
      </Panel>
      <SaveDialog open={saving} onOpenChange={setSaving} onSave={save} />
    </div>
  );
};
