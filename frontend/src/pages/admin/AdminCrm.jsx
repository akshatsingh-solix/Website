// CRM: Digiprise deals, companies and contacts inside MarkHub. Tabs live in the URL (?tab=) so the nav can link to each.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, BookmarkPlus, Download, Loader2, RefreshCw, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  crmExport, deleteCrmReport, fetchCrmAnalytics, fetchCrmCompanies, fetchCrmContacts, fetchCrmDeals, fetchCrmMeta, fetchCrmMovement,
  fetchCrmOverview, fetchCrmQuality, fetchCrmReports, formatApiError, saveCrmReport,
} from "@/lib/adminApi";
import { Badge, Panel, SERIES, StatTile, canAccess, fmtDate, inputCls, selectCls } from "@/components/admin/kit";
import { Segmented } from "@/components/admin/motion";
import { useChartInk } from "@/components/admin/theme";
import { useAdmin } from "@/components/admin/AdminAuth";
import {
  CompanyDrawer, CrmFilters, DealDrawer, DealFlags, DealStage, Delta, PeriodPicker, days, downloadBlob, fmtMeasure, money, num, pct, periodParams,
} from "@/components/admin/crmKit";

const TABS = [
  { key: "overview", label: "Overview" }, { key: "deals", label: "Deals" }, { key: "movement", label: "Movement" }, { key: "compare", label: "Compare" },
  { key: "reports", label: "Reports" }, { key: "companies", label: "Companies" }, { key: "contacts", label: "Contacts" }, { key: "quality", label: "Data quality" },
];
const COLORS = { won: "#199e70", lost: "#d0453a", created: SERIES.leads, open: "#3987e5", compare: "#8a94a6", weighted: "#d95926" };

const Empty = ({ children }) => <p className="py-10 text-center text-sm text-muted-foreground">{children}</p>;
export const Spinner = () => <div className="grid h-40 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>;

export const NoData = ({ canImport }) => (
  <Panel title="No CRM data yet" sub="Load the Digiprise exports to see deals, revenue and movement here.">
    {canImport
      ? <Button asChild><Link to="/admin/crm/data?queue=imports">Import Digiprise data</Link></Button>
      : <p className="text-sm text-muted-foreground">Ask the MarkHub owner to import the Digiprise data.</p>}
  </Panel>
);

// --- Overview --------------------------------------------------------------------------------------------------------

export const Overview = ({ filters, openDeal }) => {
  const ink = useChartInk();
  const [data, setData] = useState(null);
  useEffect(() => { setData(null); fetchCrmOverview(filters).then(setData).catch((e) => toast.error(formatApiError(e))); }, [filters]);
  if (!data) return <Spinner />;
  const k = data.kpis;
  const ytdDelta = k.won_last_ytd ? (k.won_ytd - k.won_last_ytd) / k.won_last_ytd : null;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Open pipeline" value={money(k.open_amount)} sub={`${num(k.open_count)} deals · ${money(k.weighted_amount)} weighted`} accent={COLORS.open} testId="crm-kpi-open" />
        <StatTile label="Won this quarter" value={money(k.won_quarter)} sub={`${k.won_quarter_count} deals · last quarter ${money(k.won_last_quarter)}`} accent={COLORS.won} />
        <StatTile label="Won year to date" value={money(k.won_ytd)} sub={`Same time last year ${money(k.won_last_ytd)}`} accent={COLORS.won} delta={ytdDelta != null ? Math.round(ytdDelta * 100) : null} testId="crm-kpi-ytd" />
        <StatTile label="Win rate (12 months)" value={pct(k.win_rate_12m)} sub={`Avg won ${money(k.avg_won_12m)} · ${days(k.avg_days_to_close_12m)} to close`} accent={COLORS.weighted} />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile label="Closing this quarter" value={money(k.closing_this_quarter)} sub={`${k.closing_this_quarter_count} open deals`} accent={COLORS.open} />
        <StatTile label="Overdue" value={num(k.overdue_count)} sub={`${money(k.overdue_amount)} past their close date`} accent="#e0a43a" />
        <StatTile label="Stalled" value={num(k.stalled_count)} sub="Open deals stuck in one stage" accent="#d95926" />
      </div>
      {k.needs_review_count > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-400/5 p-3 text-sm text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{k.needs_review_count} deal{k.needs_review_count > 1 ? "s have" : " has"} no stage ({money(k.needs_review_amount)}) and {k.needs_review_count > 1 ? "are" : "is"} left out of the totals. <Link className="underline" to="/admin/crm/pipeline?view=list&stage_group=review">Review</Link></span>
        </div>
      )}

      <Panel title="Revenue by month" sub="Won and lost by close date, new deals by created date · last 24 months">
        <div className="h-72">
          <ResponsiveContainer>
            <ComposedChart data={data.months} margin={{ left: 8, right: 8, top: 8 }}>
              <CartesianGrid stroke={ink.grid} vertical={false} />
              <XAxis dataKey="month" tick={{ fill: ink.ink, fontSize: 11 }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
              <YAxis tickFormatter={(v) => money(v)} tick={{ fill: ink.ink, fontSize: 11 }} tickLine={false} axisLine={false} width={60} />
              <Tooltip formatter={(v) => money(v, { short: false })} contentStyle={{ background: ink.ring, border: "none", borderRadius: 12 }} cursor={{ fill: ink.grid }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="won" name="Won" fill={COLORS.won} radius={[4, 4, 0, 0]} />
              <Bar dataKey="lost" name="Lost" fill={COLORS.lost} radius={[4, 4, 0, 0]} />
              <Line dataKey="created" name="New deals" stroke={COLORS.created} strokeWidth={2} dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Open pipeline by stage" sub="Amount and weighted amount">
          <div className="h-72">
            <ResponsiveContainer>
              <BarChart data={data.funnel} layout="vertical" margin={{ left: 8, right: 16 }}>
                <CartesianGrid stroke={ink.grid} horizontal={false} />
                <XAxis type="number" tickFormatter={(v) => money(v)} tick={{ fill: ink.ink, fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="stage" width={150} tick={{ fill: ink.ink, fontSize: 11 }} tickLine={false} axisLine={false} />
                <Tooltip formatter={(v) => money(v, { short: false })} contentStyle={{ background: ink.ring, border: "none", borderRadius: 12 }} cursor={{ fill: ink.grid }} />
                <Bar dataKey="amount" name="Amount" fill={COLORS.open} radius={[0, 4, 4, 0]} />
                <Bar dataKey="weighted" name="Weighted" fill={COLORS.weighted} radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="Products: won this year vs same time last year">
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-2">Product family</th><th className="text-right">This year</th><th className="text-right">Last year</th><th className="text-right">Change</th></tr></thead>
            <tbody>{data.families.map((f) => (
              <tr key={f.family} className="border-t border-line/5">
                <td className="py-2"><Link className="hover:underline" to={`/admin/crm/pipeline?view=list&family=${encodeURIComponent(f.family)}`}>{f.family}</Link></td>
                <td className="text-right font-mono tabular-nums">{money(f.won_ytd)}</td>
                <td className="text-right font-mono tabular-nums text-muted-foreground">{money(f.won_last_ytd)}</td>
                <td className="text-right"><Delta value={f.won_last_ytd ? (f.won_ytd - f.won_last_ytd) / f.won_last_ytd : null} /></td>
              </tr>
            ))}</tbody>
          </table></div>
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Sales reps this year" sub="Won year to date and open pipeline">
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-2">Rep</th><th className="text-right">Won</th><th className="text-right">Open</th><th className="text-right">Win rate</th></tr></thead>
            <tbody>{(data.reps || []).slice(0, 15).map((r) => (
              <tr key={r.owner} className="border-t border-line/5">
                <td className="py-2"><Link className="hover:underline" to={`/admin/crm/pipeline?view=list&owners=${encodeURIComponent(r.owner)}`}>{r.owner}</Link></td>
                <td className="text-right font-mono tabular-nums">{money(r.won_amount)}</td>
                <td className="text-right font-mono tabular-nums">{money(r.open_amount)}</td>
                <td className="text-right font-mono tabular-nums text-muted-foreground">{pct(r.win_rate)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </Panel>
        <Panel title="Biggest open deals">
          <ul className="space-y-1">{data.top_open.map((d) => (
            <li key={d.id}><button type="button" onClick={() => openDeal(d.id)} className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-sm hover:bg-line/5">
              <span className="min-w-0"><span className="block truncate">{d.name}</span><span className="text-xs text-muted-foreground">{d.owner} · closes {fmtDate(d.close_date)}</span></span>
              <span className="flex shrink-0 items-center gap-2"><DealStage deal={d} /><span className="font-mono text-xs">{money(d.amount)}</span></span>
            </button></li>
          ))}</ul>
        </Panel>
      </div>
    </div>
  );
};

// --- Deals -----------------------------------------------------------------------------------------------------------

const SORTS = [{ key: "-amount", label: "Biggest first" }, { key: "close_date", label: "Closing soonest" }, { key: "-close_date", label: "Close date, latest" },
  { key: "-created_date", label: "Newest" }, { key: "-days_in_stage", label: "Longest in stage" }, { key: "name", label: "Name" }];

const Deals = ({ filters, openDeal, params, setParam }) => {
  const [q, setQ] = useState(params.get("q") || "");
  const [sort, setSort] = useState("-amount");
  const [period, setPeriod] = useState({ preset: "all", basis: "close_date" });
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const query = useMemo(() => ({ ...filters, q: params.get("q") || undefined, sort, page, per_page: 50, basis: period.basis, ...(period.preset !== "all" ? periodParams(period) : {}) }), [filters, params, sort, page, period]);
  useEffect(() => { setData(null); fetchCrmDeals(query).then(setData).catch((e) => toast.error(formatApiError(e))); }, [query]);
  useEffect(() => setPage(1), [filters, sort, period]);
  const exportCsv = () => crmExport("deals", query).then((b) => downloadBlob(b, "deals.csv")).catch((e) => toast.error(formatApiError(e)));
  return (
    <Panel title="Deals" sub={data ? `${num(data.total)} deals · ${money(data.summary.amount)} total · ${money(data.summary.won_amount)} won · ${money(data.summary.open_amount)} open` : "…"}
      action={<Button variant="outline" size="sm" onClick={exportCsv}><Download /> CSV</Button>}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <form onSubmit={(e) => { e.preventDefault(); setParam({ q: q || null }); }} className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Deal or company" className={cn(inputCls, "w-[220px] pl-9")} data-testid="crm-deal-search" />
        </form>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)} className={selectCls}>{SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
        <select aria-label="Date" value={period.basis} onChange={(e) => setPeriod({ ...period, basis: e.target.value })} className={selectCls}>
          <option value="close_date">By close date</option><option value="closed_on">By date closed</option><option value="created_date">By created date</option>
        </select>
        <PeriodPicker value={period} onChange={setPeriod} />
      </div>
      {!data ? <Spinner /> : !data.deals.length ? <Empty>No deals match.</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm" data-testid="crm-deals-table">
            <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              <th className="py-2">Deal</th><th>Stage</th><th className="text-right">Amount</th><th>Rep</th><th>Close date</th><th>Product</th><th />
            </tr></thead>
            <tbody>{data.deals.map((d) => (
              <tr key={d.id} onClick={() => openDeal(d.id)} className="cursor-pointer border-t border-line/5 hover:bg-line/[0.03]">
                <td className="max-w-[280px] py-2.5"><span className="block truncate font-medium">{d.name}</span><span className="block truncate text-xs text-muted-foreground">{d.company_name || "No company"}</span></td>
                <td><DealStage deal={d} /></td>
                <td className="text-right font-mono tabular-nums">{money(d.amount)}</td>
                <td className="text-muted-foreground">{d.owner || "—"}{d.owner_active === false ? " (left)" : ""}</td>
                <td className="whitespace-nowrap text-muted-foreground">{fmtDate(d.close_date)}</td>
                <td className="max-w-[160px] truncate text-muted-foreground">{(d.product_families || []).join(", ") || "—"}</td>
                <td><DealFlags deal={d} /></td>
              </tr>
            ))}</tbody>
          </table>
          {data.total > data.per_page && (
            <div className="mt-4 flex items-center justify-end gap-2 text-sm">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
              <span className="text-muted-foreground">Page {page} of {Math.ceil(data.total / data.per_page)}</span>
              <Button size="sm" variant="outline" disabled={page * data.per_page >= data.total} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
};

// --- Movement --------------------------------------------------------------------------------------------------------

export const Movement = ({ filters, openDeal }) => {
  const ink = useChartInk();
  const [period, setPeriod] = useState({ preset: "last_30_days" });
  const [data, setData] = useState(null);
  const [kind, setKind] = useState("");
  useEffect(() => { setData(null); fetchCrmMovement({ ...filters, ...periodParams(period) }).then(setData).catch((e) => toast.error(formatApiError(e))); }, [filters, period]);
  const bars = useMemo(() => {
    if (!data) return [];
    let run = 0;
    return data.waterfall.map((s) => {
      if (s.key === "start" || s.key === "end") { run = s.amount; return { ...s, base: 0, value: s.amount, fill: COLORS.open }; }
      const base = s.amount >= 0 ? run : run + s.amount;
      run += s.amount;
      return { ...s, base, value: Math.abs(s.amount), fill: s.amount >= 0 ? COLORS.won : COLORS.lost };
    });
  }, [data]);
  const events = (data?.events || []).filter((e) => !kind || e.kind === kind);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3"><PeriodPicker value={period} onChange={setPeriod} presets={[{ key: "last_30_days", label: "Last 30 days" }, { key: "last_90_days", label: "Last 90 days" }, { key: "this_month", label: "This month" }, { key: "this_quarter", label: "This quarter" }, { key: "last_quarter", label: "Last quarter" }, { key: "ytd", label: "Year to date" }, { key: "custom", label: "Custom dates" }]} /></div>
      {!data ? <Spinner /> : (
        <>
          <Panel title="How the open pipeline changed" sub={`${fmtDate(data.period.start)} to ${fmtDate(data.period.end)}`}>
            <div className="h-72">
              <ResponsiveContainer>
                <BarChart data={bars} margin={{ left: 8, right: 8, top: 8 }}>
                  <CartesianGrid stroke={ink.grid} vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: ink.ink, fontSize: 11 }} tickLine={false} axisLine={false} interval={0} />
                  <YAxis tickFormatter={(v) => money(v)} tick={{ fill: ink.ink, fontSize: 11 }} tickLine={false} axisLine={false} width={60} />
                  <Tooltip formatter={(v, n, p) => (n === "base" ? null : [`${money(p.payload.amount, { short: false })}${p.payload.count != null ? ` · ${p.payload.count} deals` : ""}`, p.payload.label])} contentStyle={{ background: ink.ring, border: "none", borderRadius: 12 }} cursor={{ fill: ink.grid }} />
                  <Bar dataKey="base" stackId="w" fill="transparent" />
                  <Bar dataKey="value" stackId="w" radius={[4, 4, 0, 0]} shape={(p) => <rect x={p.x} y={p.y} width={p.width} height={Math.max(1, p.height)} rx={4} fill={p.payload.fill} />} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-3 grid gap-2 text-sm sm:grid-cols-4">
              {data.waterfall.filter((s) => !["start", "end"].includes(s.key)).map((s) => (
                <div key={s.key} className="rounded-lg border border-line/10 px-3 py-2"><p className="text-xs text-muted-foreground">{s.label}</p><p className="font-mono tabular-nums">{money(s.amount)}{s.count != null ? <span className="text-muted-foreground"> · {s.count}</span> : null}</p></div>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">{data.note}</p>
          </Panel>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="By sales rep">
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-2">Rep</th><th className="text-right">New</th><th className="text-right">Won</th><th className="text-right">Lost</th><th className="text-right">Moved</th></tr></thead>
                <tbody>{data.by_rep.slice(0, 15).map((r) => (
                  <tr key={r.rep} className="border-t border-line/5"><td className="py-2">{r.rep}</td>
                    <td className="text-right font-mono tabular-nums">{money(r.created_amount)}</td><td className="text-right font-mono tabular-nums text-emerald-300">{money(r.won_amount)}</td>
                    <td className="text-right font-mono tabular-nums text-red-300">{money(r.lost_amount)}</td><td className="text-right font-mono tabular-nums">{num((r.advanced || 0) + (r.moved_back || 0) + (r.stage_entered || 0))}</td></tr>
                ))}</tbody>
              </table></div>
              {!data.by_rep.length && <Empty>Nothing moved.</Empty>}
            </Panel>
            <Panel title="By product family">
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-2">Product</th><th className="text-right">New</th><th className="text-right">Won</th><th className="text-right">Lost</th></tr></thead>
                <tbody>{data.by_product.map((r) => (
                  <tr key={r.family} className="border-t border-line/5"><td className="py-2">{r.family}</td>
                    <td className="text-right font-mono tabular-nums">{money(r.created_amount)}</td><td className="text-right font-mono tabular-nums text-emerald-300">{money(r.won_amount)}</td><td className="text-right font-mono tabular-nums text-red-300">{money(r.lost_amount)}</td></tr>
                ))}</tbody>
              </table></div>
            </Panel>
          </div>
          <Panel title="Every change" sub={`${num(data.event_count)} changes`} action={(
            <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)} className={selectCls}>
              <option value="">All changes</option>
              {data.summary.map((s) => <option key={s.kind} value={s.kind}>{s.label} ({s.count})</option>)}
            </select>
          )}>
            <ul className="divide-y divide-line/5">{events.slice(0, 200).map((e) => (
              <li key={e.id}><button type="button" onClick={() => openDeal(e.deal_id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-1 py-2 text-left text-sm hover:bg-line/[0.03] sm:flex-nowrap">
                <span className="w-24 shrink-0 font-mono text-[11px] text-muted-foreground">{fmtDate(e.at)}</span>
                <span className="shrink-0 sm:w-40"><Badge className="border-line/15 bg-line/5 text-foreground">{e.label}</Badge></span>
                <span className="min-w-0 basis-full truncate sm:flex-1 sm:basis-auto">{e.deal?.name}<span className="text-muted-foreground"> · {e.deal?.owner}</span></span>
                <span className="ml-auto shrink-0 font-mono text-xs tabular-nums">{e.field === "amount" ? `${money(e.from)} → ${money(e.to)}` : money(e.deal?.amount)}</span>
              </button></li>
            ))}</ul>
            {!events.length && <Empty>No changes in this period.</Empty>}
          </Panel>
        </>
      )}
    </div>
  );
};

// --- Compare (and saved reports open here) ---------------------------------------------------------------------------

export const FILTER_KEYS = ["owner", "family", "region", "deal_type", "stage_group", "quality"];
const FILTER_LABELS = { owner: "owner", family: "product line", region: "region", deal_type: "deal type", stage_group: "stage", quality: "data quality" };
const savedFilters = (config) => Object.fromEntries(FILTER_KEYS.filter((k) => config?.[k]).map((k) => [k, config[k]]));

const MEASURE_OPTS = ["won_amount", "won_count", "open_amount", "weighted_amount", "lost_amount", "win_rate", "avg_won", "avg_days_to_close", "count", "amount"];

export const Compare = ({ meta, filters, initial, onSaved }) => {
  const { user } = useAdmin();
  const canSave = canAccess(user, "crm", "edit"); // saving a report is a write; viewers can run and export
  const ink = useChartInk();
  const [cfg, setCfg] = useState(() => ({ group: "owner", measure: "won_amount", basis: "closed_on", preset: "ytd", compare: "yoy", split: "", ...(initial || {}) }));
  const [data, setData] = useState(null);
  useEffect(() => { if (initial) setCfg((c) => ({ ...c, ...initial })); }, [initial]);
  // A saved report keeps the filters it was saved with (owner, product line, region, ...); they win over the page's.
  const saved = useMemo(() => savedFilters(cfg), [cfg]);
  const scoped = useMemo(() => ({ ...filters, ...saved }), [filters, saved]);
  const query = useMemo(() => ({ ...scoped, group: cfg.group, split: cfg.split || undefined, basis: cfg.basis,
    ...periodParams(cfg), compare: cfg.compare, sort: cfg.measure, limit: 100 }), [scoped, cfg]);
  useEffect(() => { setData(null); fetchCrmAnalytics(query).then(setData).catch((e) => toast.error(formatApiError(e))); }, [query]);
  const m = cfg.measure;
  const hasCmp = !!data?.compare_period;
  const chart = (data?.rows || []).slice(0, 20).map((r) => ({ label: r.label, current: r[m] ?? 0, previous: r.compare?.[m] ?? 0 }));
  const save = async () => {
    const name = window.prompt("Name this report");
    if (!name) return;
    try { await saveCrmReport({ name, config: { view: "analytics", ...cfg, ...savedFilters(scoped) } }); toast.success("Report saved"); onSaved?.(); } catch (e) { toast.error(formatApiError(e)); }
  };
  const exportCsv = () => crmExport("analytics", query).then((b) => downloadBlob(b, "comparison.csv")).catch((e) => toast.error(formatApiError(e)));
  const set = (k) => (e) => setCfg({ ...cfg, [k]: e.target.value });
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2" data-testid="crm-compare-controls">
        <select aria-label="Show" value={m} onChange={set("measure")} className={selectCls}>{MEASURE_OPTS.map((k) => <option key={k} value={k}>{meta?.measures?.[k] || k}</option>)}</select>
        <span className="text-sm text-muted-foreground">by</span>
        <select aria-label="Group by" value={cfg.group} onChange={set("group")} className={selectCls}>{Object.entries(meta?.groups || {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select aria-label="Split by" value={cfg.split} onChange={set("split")} className={selectCls}><option value="">No split</option>{Object.entries(meta?.groups || {}).filter(([k]) => k !== cfg.group).map(([k, v]) => <option key={k} value={k}>then {v}</option>)}</select>
        <PeriodPicker value={cfg} onChange={(p) => setCfg({ ...cfg, ...p })} />
        <select aria-label="Date" value={cfg.basis} onChange={set("basis")} className={selectCls}>{Object.entries(meta?.date_bases || {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select aria-label="Compare" value={cfg.compare} onChange={set("compare")} className={selectCls}><option value="none">No comparison</option><option value="prev">vs previous period</option><option value="yoy">vs same period last year</option></select>
        {canSave && <Button variant="outline" size="sm" onClick={save}><BookmarkPlus /> Save as report</Button>}
        <Button variant="outline" size="sm" onClick={exportCsv}><Download /> CSV</Button>
      </div>
      {Object.keys(saved).length > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="crm-report-filters">
          Saved filters: {Object.entries(saved).map(([k, v]) => `${FILTER_LABELS[k] || k} ${v}`).join(" · ")}
        </p>
      )}
      {!data ? <Spinner /> : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatTile label={meta?.measures?.[m] || m} value={fmtMeasure(m, data.total[m])} sub={`${fmtDate(data.period.start)} – ${fmtDate(data.period.end)}`} accent={COLORS.won} />
            {hasCmp && <StatTile label="Comparison period" value={fmtMeasure(m, data.compare_total[m])} sub={`${fmtDate(data.compare_period.start)} – ${fmtDate(data.compare_period.end)}`} accent={COLORS.compare} />}
            {hasCmp && <StatTile label="Change" value={data.compare_total[m] ? `${Math.round(((data.total[m] || 0) - data.compare_total[m]) / Math.abs(data.compare_total[m]) * 100)}%` : "—"} sub={fmtMeasure(m, (data.total[m] || 0) - (data.compare_total[m] || 0))} accent={COLORS.weighted} />}
          </div>
          {data.notes.map((n) => <p key={n} className="text-xs text-muted-foreground">{n}</p>)}
          <Panel title={`${meta?.measures?.[m] || m} by ${data.group_label.toLowerCase()}`}>
            <div className="h-80">
              <ResponsiveContainer>
                <BarChart data={chart} margin={{ left: 8, right: 8, top: 8, bottom: 40 }}>
                  <CartesianGrid stroke={ink.grid} vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: ink.ink, fontSize: 11 }} tickLine={false} axisLine={false} angle={-30} textAnchor="end" interval={0} height={60} />
                  <YAxis tickFormatter={(v) => fmtMeasure(m, v)} tick={{ fill: ink.ink, fontSize: 11 }} tickLine={false} axisLine={false} width={64} />
                  <Tooltip formatter={(v) => fmtMeasure(m, v)} contentStyle={{ background: ink.ring, border: "none", borderRadius: 12 }} cursor={{ fill: ink.grid }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} verticalAlign="top" />
                  <Bar dataKey="current" name="This period" fill={COLORS.won} radius={[4, 4, 0, 0]} />
                  {hasCmp && <Bar dataKey="previous" name="Comparison" fill={COLORS.compare} radius={[4, 4, 0, 0]} />}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>
          <Panel title="Table">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm" data-testid="crm-compare-table">
                <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                  <th className="py-2">{data.group_label}</th><th className="text-right">Won</th><th className="text-right">Deals won</th><th className="text-right">Open</th><th className="text-right">Lost</th><th className="text-right">Win rate</th>
                  {hasCmp && <><th className="text-right">{meta?.measures?.[m]} before</th><th className="text-right">Change</th></>}
                </tr></thead>
                <tbody>{data.rows.map((r) => (
                  <tr key={r.label} className="border-t border-line/5">
                    <td className="py-2">{r.label}</td>
                    <td className="text-right font-mono tabular-nums">{money(r.won_amount)}</td><td className="text-right font-mono tabular-nums">{num(r.won_count)}</td>
                    <td className="text-right font-mono tabular-nums">{money(r.open_amount)}</td><td className="text-right font-mono tabular-nums">{money(r.lost_amount)}</td>
                    <td className="text-right font-mono tabular-nums">{pct(r.win_rate)}</td>
                    {hasCmp && <><td className="text-right font-mono tabular-nums text-muted-foreground">{fmtMeasure(m, r.compare?.[m])}</td><td className="text-right"><Delta value={r.delta_pct?.[m]} /></td></>}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
};

// --- Reports ---------------------------------------------------------------------------------------------------------

export const Reports = ({ meta, filters, setParam }) => {
  const { user } = useAdmin();
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null);
  const load = () => fetchCrmReports().then(setData).catch((e) => toast.error(formatApiError(e)));
  useEffect(() => { load(); }, []);
  if (!data) return <Spinner />;
  const run = (r) => (r.config.view === "movement" ? setParam({ tab: "movement", ...savedFilters(r.config) })
    : r.config.view === "builder" ? setParam({ tab: "builder", ...r.config.params, ...savedFilters(r.config.filters || {}) }) : setOpen(r));
  const del = async (r) => { if (!window.confirm(`Delete “${r.name}”?`)) return; await deleteCrmReport(r.id).catch((e) => toast.error(formatApiError(e))); load(); };
  if (open) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3"><Button variant="ghost" size="sm" onClick={() => setOpen(null)}>← All reports</Button><h2 className="font-display text-lg">{open.name}</h2></div>
        <Compare meta={meta} filters={filters} initial={open.config} onSaved={load} />
      </div>
    );
  }
  const Card = ({ r, saved }) => (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-line/10 p-4 hover:border-line/30">
      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => run(r)}>
        <p className="truncate font-medium">{r.name}</p>
        {saved && <p className="text-xs text-muted-foreground">{r.owner_name}{r.shared ? " · shared" : ""}</p>}
      </button>
      {saved && canAccess(user, "crm", "edit") && <Button variant="ghost" size="icon" aria-label="Delete" onClick={() => del(r)}><Trash2 className="h-4 w-4" /></Button>}
    </div>
  );
  return (
    <div className="space-y-6">
      <Panel title="Ready-made reports" sub="Open one, change it, then save your own version.">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{data.templates.map((r) => <Card key={r.id} r={r} />)}</div>
      </Panel>
      <Panel title="Saved reports" sub="Build one under Build a report or in Compare, then save it.">
        {data.reports.length ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{data.reports.map((r) => <Card key={r.id} r={r} saved />)}</div> : <Empty>No saved reports yet.</Empty>}
      </Panel>
    </div>
  );
};

// --- Companies and contacts ------------------------------------------------------------------------------------------

export const Companies = ({ openCompany }) => {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("has_deals");
  const [page, setPage] = useState(1);
  const [term, setTerm] = useState("");
  const [data, setData] = useState(null);
  useEffect(() => { setData(null); fetchCrmCompanies({ q: term, status, page, per_page: 50, sort: status === "customer" ? "-won_amount" : "-open_amount" }).then(setData).catch((e) => toast.error(formatApiError(e))); }, [term, status, page]);
  return (
    <Panel title="Companies" sub={data ? `${num(data.total)} companies` : "…"}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <form onSubmit={(e) => { e.preventDefault(); setPage(1); setTerm(q); }} className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or domain" className={cn(inputCls, "w-[220px] pl-9")} />
        </form>
        <Segmented layoutId="crm-co-status" value={status} onChange={(v) => { setPage(1); setStatus(v); }} options={[{ key: "has_deals", label: "With deals" }, { key: "open", label: "Open deals" }, { key: "customer", label: "Customers" }, { key: "", label: "All" }]} />
      </div>
      {!data ? <Spinner /> : !data.companies.length ? <Empty>No companies match.</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-2">Company</th><th>Owner</th><th>Country</th><th className="text-right">Won</th><th className="text-right">Open</th><th className="text-right">Deals</th></tr></thead>
            <tbody>{data.companies.map((c) => (
              <tr key={c.id} onClick={() => openCompany(c.id)} className="cursor-pointer border-t border-line/5 hover:bg-line/[0.03]">
                <td className="py-2.5"><span className="font-medium">{c.name}</span>{c.is_customer && <Badge className="ml-2 border-emerald-400/40 bg-emerald-400/10 text-emerald-200">Customer</Badge>}<span className="block text-xs text-muted-foreground">{c.domain || "No domain"}</span></td>
                <td className="text-muted-foreground">{c.owner || "—"}</td><td className="text-muted-foreground">{c.country || "—"}</td>
                <td className="text-right font-mono tabular-nums">{money(c.won_amount)}</td><td className="text-right font-mono tabular-nums">{money(c.open_amount)}</td><td className="text-right font-mono tabular-nums">{num(c.deal_count)}</td>
              </tr>
            ))}</tbody>
          </table>
          <div className="mt-4 flex items-center justify-end gap-2 text-sm">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
            <span className="text-muted-foreground">Page {page}</span>
            <Button size="sm" variant="outline" disabled={page * 50 >= data.total} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        </div>
      )}
    </Panel>
  );
};

export const Contacts = ({ openCompany, openContact }) => {
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  useEffect(() => { setData(null); fetchCrmContacts({ q: term, page, per_page: 50 }).then(setData).catch((e) => toast.error(formatApiError(e))); }, [term, page]);
  const rows = data?.contacts || data?.items || [];
  return (
    <Panel title="Contacts" sub={data ? `${num(data.total)} people` : "…"}>
      <form onSubmit={(e) => { e.preventDefault(); setPage(1); setTerm(q); }} className="relative mb-4 w-fit">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, email or company" className={cn(inputCls, "w-[260px] pl-9")} />
      </form>
      {!data ? <Spinner /> : !rows.length ? <Empty>No contacts match.</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-2">Name</th><th>Title</th><th>Company</th><th>Email</th><th>Owner</th></tr></thead>
            <tbody>{rows.map((c) => (
              <tr key={c.id} className="border-t border-line/5">
                <td className="py-2.5 font-medium">{openContact ? <button type="button" className="hover:underline" onClick={() => openContact(c.id)}>{c.name || "—"}</button> : c.name || "—"}</td><td className="text-muted-foreground">{c.title || "—"}</td>
                <td>{c.company_id ? <button type="button" className="hover:underline" onClick={() => openCompany(c.company_id)}>{c.company_name || "Company"}</button> : <span className="text-muted-foreground">{c.company_name || "—"}</span>}</td>
                <td className="text-muted-foreground">{c.email || "—"}</td><td className="text-muted-foreground">{c.owner || "—"}</td>
              </tr>
            ))}</tbody>
          </table>
          <div className="mt-4 flex items-center justify-end gap-2 text-sm">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
            <span className="text-muted-foreground">Page {page}</span>
            <Button size="sm" variant="outline" disabled={page * 50 >= data.total} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        </div>
      )}
    </Panel>
  );
};

// --- Data quality ----------------------------------------------------------------------------------------------------

export const Quality = () => {
  const [data, setData] = useState(null);
  useEffect(() => { fetchCrmQuality().then(setData).catch((e) => toast.error(formatApiError(e))); }, []);
  if (!data) return <Spinner />;
  const q = data.deal_quality || {};
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Complete deals" value={num(q.complete)} sub={`of ${num(data.deals)}`} accent={COLORS.won} />
        <StatTile label="Some details missing" value={num(q.partial)} accent="#e0a43a" />
        <StatTile label="Few details" value={num(q.sparse)} accent={COLORS.lost} />
        <StatTile label={`Old records (before ${data.legacy_before?.slice(0, 4)})`} value={num(data.legacy)} sub="Kept, marked, may lack details" accent={COLORS.compare} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="What is missing most" sub="Fields not recorded in Digiprise">
          <div className="overflow-x-auto"><table className="w-full text-sm"><tbody>{data.gaps.map((g) => (
            <tr key={g.field} className="border-t border-line/5"><td className="py-2">{g.field}</td><td className="text-right font-mono tabular-nums">{num(g.count)} deals</td>
              <td className="pl-3 text-right"><Link className="text-xs text-primary-ink hover:underline" to={`/admin/crm/pipeline?view=list&quality=partial|sparse`}>View</Link></td></tr>
          ))}</tbody></table></div>
        </Panel>
        <Panel title="Things to check" sub="Odd values found while importing">
          <div className="overflow-x-auto"><table className="w-full text-sm"><tbody>{data.warnings.map((w) => (
            <tr key={w.warning} className="border-t border-line/5"><td className="py-2">{w.warning}</td><td className="text-right font-mono tabular-nums">{num(w.count)}</td></tr>
          ))}</tbody></table></div>
          <p className="mt-3 text-xs text-muted-foreground">{num(data.currency_assumed)} deals have no currency and are read as USD. {num(data.owners_inactive)} deals belong to people who have left.</p>
        </Panel>
      </div>
      <Panel title="Completeness by year created">
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-2">Year</th><th className="text-right">Complete</th><th className="text-right">Some missing</th><th className="text-right">Few details</th></tr></thead>
          <tbody>{data.by_year.map((y) => (
            <tr key={y.year} className="border-t border-line/5"><td className="py-1.5">{y.year}</td><td className="text-right font-mono tabular-nums">{num(y.complete || 0)}</td><td className="text-right font-mono tabular-nums">{num(y.partial || 0)}</td><td className="text-right font-mono tabular-nums">{num(y.sparse || 0)}</td></tr>
          ))}</tbody>
        </table></div>
      </Panel>
    </div>
  );
};

// --- Page ------------------------------------------------------------------------------------------------------------

export default function AdminCrm() {
  const { user } = useAdmin();
  const [params, setParams] = useSearchParams();
  const [meta, setMeta] = useState(null);
  const [deal, setDeal] = useState(null);
  const [company, setCompany] = useState(null);
  const [nonce, setNonce] = useState(0);
  const tab = params.get("tab") || "overview";
  const setParam = useCallback((obj) => {
    const next = new URLSearchParams(params);
    Object.entries(obj).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next, { replace: true });
  }, [params, setParams]);
  const filters = useMemo(() => Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) || null])), [params]);
  const setFilters = (f) => setParam(f);
  useEffect(() => { fetchCrmMeta().then(setMeta).catch((e) => toast.error(formatApiError(e))); }, [nonce]);
  const empty = meta && !meta.counts?.deal;
  const scopeText = meta?.scope?.scope === "own" ? "Your deals" : meta?.scope?.scope === "team" ? "Your team's deals" : "All deals";
  const lastImport = meta?.imports?.find((i) => i.status === "done");

  return (
    <div data-testid="admin-crm-page">
      <p className="eyebrow mb-2">CRM · Digiprise</p>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-3xl font-medium tracking-tight sm:text-4xl">Deals, revenue and movement.</h1>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span>{scopeText}{lastImport ? ` · updated ${fmtDate(lastImport.finished_at)}` : ""}</span>
          <Button variant="ghost" size="icon" aria-label="Refresh" onClick={() => setNonce(nonce + 1)}><RefreshCw className="h-4 w-4" /></Button>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <Segmented layoutId="crm-tabs" value={tab} onChange={(t) => setParam({ tab: t === "overview" ? null : t })} options={TABS} testIdPrefix="crm-tab" />
        {!["companies", "contacts", "quality", "reports"].includes(tab) && <CrmFilters meta={meta} value={filters} onChange={setFilters} />}
      </div>

      <div className="mt-6" key={nonce}>
        {!meta ? <Spinner /> : empty ? <NoData canImport={user?.owner || (user?.core_controls || []).includes("crm_data")} /> : (
          <>
            {tab === "overview" && <Overview filters={filters} openDeal={setDeal} />}
            {tab === "deals" && <Deals filters={filters} openDeal={setDeal} params={params} setParam={setParam} />}
            {tab === "movement" && <Movement filters={filters} openDeal={setDeal} />}
            {tab === "compare" && <Compare meta={meta} filters={filters} />}
            {tab === "reports" && <Reports meta={meta} filters={filters} setParam={setParam} />}
            {tab === "companies" && <Companies openCompany={setCompany} />}
            {tab === "contacts" && <Contacts openCompany={setCompany} />}
            {tab === "quality" && <Quality />}
          </>
        )}
      </div>

      <DealDrawer dealId={deal} onClose={() => setDeal(null)} onChanged={() => {}} />
      <CompanyDrawer companyId={company} onClose={() => setCompany(null)} onDeal={(id) => { setCompany(null); setDeal(id); }} />
    </div>
  );
}
