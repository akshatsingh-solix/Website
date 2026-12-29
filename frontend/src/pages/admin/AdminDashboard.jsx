import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Loader2, RefreshCw, Table2 } from "lucide-react";
import { toast } from "sonner";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { clearAdminCache, fetchLeadsMeta, fetchOutboundKpis, fetchOverview, fetchRadarSummary, formatApiError } from "@/lib/adminApi";
import { InternalViewNote } from "@/components/admin/InternalTraffic";
import { PageLink, SiteBadge, TrackingBySite } from "@/components/admin/SiteTracking";
import { BarList, CHANNEL_LABELS, Figures, LINE_SHORT, Panel, SERIES, STAGE_LABELS, inputCls, productName, selectCls, useLiveRefresh } from "@/components/admin/kit";
import { Stage, StageHead } from "@/components/admin/Stage";
import { TrendLines } from "@/components/admin/charts";
import { useChartInk } from "@/components/admin/theme";
import { Segmented } from "@/components/admin/motion";
import { cn } from "@/lib/utils";

const RANGES = [
  { key: "7", label: "7 days" },
  { key: "30", label: "30 days" },
  { key: "90", label: "90 days" },
  { key: "365", label: "12 months" },
  { key: "custom", label: "Custom" },
];
const RANGE_WORDS = { 7: "the last 7 days", 30: "the last 30 days", 90: "the last 90 days", 365: "the last 12 months", custom: "this period" };


const ChartTip = ({ active, payload, label, fmtLabel }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="admin-tip rounded-lg px-3 py-2 text-[13px]">
      {label != null && <p className="mb-1 font-medium">{fmtLabel ? fmtLabel(label) : label}</p>}
      {payload.map((p) => (
        <p key={p.dataKey || p.name} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color || p.payload?.fill || p.fill }} /> {p.name}: <span className="tabular-nums">{p.value}</span>
        </p>
      ))}
    </div>
  );
};

const pct = (v) => (v == null ? "—" : `${v}%`);
const shortDate = (d) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export default function AdminDashboard({ children }) {
  const chart = useChartInk();
  const axis = { stroke: chart.grid, tick: { fill: chart.ink, fontSize: 13 }, tickLine: false, axisLine: false };
  const [range, setRange] = useState("30");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [line, setLine] = useState("all");
  const [meta, setMeta] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [trendTable, setTrendTable] = useState(false);
  const [tick, setTick] = useState(0);
  const [syncedAt, setSyncedAt] = useState(null);

  useEffect(() => {
    fetchLeadsMeta().then(setMeta).catch(() => {});
  }, []);
  useEffect(() => {
    const onRefresh = () => setTick((t) => t + 1);
    window.addEventListener("solix:admin-refresh", onRefresh);
    return () => window.removeEventListener("solix:admin-refresh", onRefresh);
  }, []);

  const params = useMemo(() => {
    if (range === "custom" && (!from || !to)) return null;
    return range === "custom" ? { date_from: from, date_to: to, line } : { days: Number(range), line };
  }, [range, from, to, line]);
  useLiveRefresh(() => params && fetchOverview(params, { fresh: true }).then((d) => { setData(d); setSyncedAt(new Date()); }));

  useEffect(() => {
    if (!params) return;
    let alive = true;
    setLoading(true);
    fetchOverview(params)
      .then((d) => { if (alive) { setData(d); setSyncedAt(new Date()); } })
      .catch((e) => toast.error(formatApiError(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [params, tick]);

  const k = data?.kpis;
  const lineRows = useMemo(() => (data?.by_line || []).map((r) => ({ ...r, name: LINE_SHORT[r.key] || r.label })), [data]);
  const channelRows = useMemo(() => (data?.by_channel || []).filter((r) => r.leads || r.mqls).map((r) => ({ ...r, name: CHANNEL_LABELS[r.key] || r.key })).sort((a, b) => b.leads - a.leads), [data]);
  const funnelRows = useMemo(() => (data?.funnel || []).map((r) => ({ ...r, name: r.stage === "visitors" ? "New visitors" : STAGE_LABELS[r.stage] })), [data]);
  const period = data ? { date_from: data.window.from.slice(0, 10), date_to: data.window.to.slice(0, 10) } : {};
  const leadsLink = (extra) => `/admin/leads?${new URLSearchParams({ ...(line !== "all" ? { line } : {}), ...extra })}`;

  return (
    <div data-testid="admin-dashboard">
      <StageHead title="Executive" testId="dashboard-filters"
        sub={<span data-testid="dashboard-brief">
          {k ? (
            <>
              <span className="text-foreground">{k.leads} new leads</span> and <span className="text-foreground">{k.mqls} MQLs</span> in {RANGE_WORDS[range]}
              {k.unassigned_mqls ? <>, and <Link to="/admin/leads?stage=mql&owner=unassigned" className="text-primary-ink underline-offset-4 hover:underline">{k.unassigned_mqls} MQL{k.unassigned_mqls === 1 ? "" : "s"} waiting for an owner</Link>.</> : <>. Every MQL has an owner.</>}
            </>
          ) : "Leads, products and the competitive engine in one view."}
        </span>}
        actions={<>
          <Segmented options={RANGES} value={range} onChange={setRange} layoutId="dash-range" label="Date range" testIdPrefix="range" />
          {range === "custom" && (
            <span className="flex items-center gap-2">
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={cn(inputCls, "w-40")} aria-label="From" />
              <span className="text-sm text-muted-foreground">to</span>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={cn(inputCls, "w-40")} aria-label="To" />
            </span>
          )}
          <select value={line} onChange={(e) => setLine(e.target.value)} className={selectCls} aria-label="Product line" data-testid="dashboard-line">
            <option value="all">All product lines</option>
            {(meta?.lines || []).map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
          </select>
          <Button variant="outline" size="sm" onClick={() => { clearAdminCache(); setTick((t) => t + 1); }} aria-label="Refresh" title={syncedAt ? `Synced ${syncedAt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" })}` : "Connecting…"}>{loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}</Button>
        </>} />
      <Stage>
        {!k ? <div className="h-[364px]" aria-busy="true" aria-label="Loading the dashboard" /> : (
          <div className={cn("transition-opacity duration-300", loading && "opacity-60")}>
            <Figures items={[
              { label: "New visitors", value: k.new_visitors.toLocaleString(), sub: `${k.active_visitors.toLocaleString()} active`, testId: "kpi-visitors" },
              { label: "New leads", value: k.leads, sub: `${pct(k.visitor_to_lead)} of new visitors`, testId: "kpi-leads", to: leadsLink(period) },
              { label: "MQLs", value: k.mqls, sub: `${pct(k.lead_to_mql)} of the new leads got here`, testId: "kpi-mqls", to: leadsLink({ date_field: "mql_at", ...period }) },
              { label: "SQL or later", value: k.sqls, sub: `${pct(k.mql_to_sql)} of these MQLs got here`, testId: "kpi-sqls", to: leadsLink({ stage: "sql_plus", ...period }) },
              { label: "Won", value: k.won, sub: "Of the leads created in this period", testId: "kpi-won", to: leadsLink({ stage: "won", ...period }) },
              { label: "Unassigned MQLs", value: k.unassigned_mqls, sub: k.unassigned_mqls ? "Need an owner" : "All assigned", testId: "kpi-unassigned", to: "/admin/leads?stage=mql&owner=unassigned" },
            ]} />
            <section className="mt-8" data-testid="panel-trend">
              <div className="mb-3 flex items-center justify-between gap-4">
                <h2 className="font-display text-lg">Leads and MQLs over time</h2>
                <Button variant="ghost" size="sm" onClick={() => setTrendTable((v) => !v)}><Table2 /> {trendTable ? "Chart" : "Table"}</Button>
              </div>
              {trendTable ? (
                <div className="max-h-60 overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left"><tr><th className="py-1">Date</th><th>New visitors</th><th>Leads</th><th>MQLs</th></tr></thead>
                    <tbody>
                      {data.trend.map((d) => <tr key={d.date} className="border-t border-line/10"><td className="py-2.5">{d.date}</td><td>{d.visitors}</td><td>{d.leads}</td><td>{d.mqls}</td></tr>)}
                    </tbody>
                  </table>
                </div>
              ) : <TrendLines key={range + line} rows={data.trend} x={(d) => shortDate(d.date)} label="Leads and MQLs a day" series={[{ key: "leads", label: "Leads", color: "var(--s1)" }, { key: "mqls", label: "MQLs", color: "var(--bar-hi)" }]} />}
            </section>
          </div>
        )}
      </Stage>

      {/* Never a silent filter: how many of the team's own leads these numbers leave out, one click to see them. */}
      <InternalViewNote hidden={data?.internal ? data.internal.leads + data.internal.visitors : 0} noun="leads and visitors" className="mb-6" />

      {data && (
        <div className={cn("space-y-6 transition-opacity duration-300", loading && "opacity-60")}>
          <CompetitiveStrip />
          {children}

          <div className="grid gap-6 xl:grid-cols-2">
            <Panel title="By product line" sub="Leads created, MQLs reached and SQL-or-later in the period" testId="panel-lines">
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={lineRows} layout="vertical" margin={{ top: 0, right: 12, bottom: 0, left: 8 }} barGap={2} barCategoryGap="28%">
                    <CartesianGrid horizontal={false} stroke={chart.grid}  />
                    <XAxis type="number" allowDecimals={false} {...axis} />
                    <YAxis type="category" dataKey="name" width={130} {...axis} />
                    <Tooltip content={<ChartTip />} cursor={{ fill: "rgb(var(--line) / 0.04)" }} />
                    <Legend wrapperStyle={{ fontSize: 12, color: chart.ink }} />
                    <Bar dataKey="leads" name="Leads" fill={SERIES.leads} radius={[0, 4, 4, 0]} maxBarSize={10} animationDuration={900} />
                    <Bar dataKey="mqls" name="MQLs" fill={SERIES.mqls} radius={[0, 4, 4, 0]} maxBarSize={10} animationDuration={1100} />
                    <Bar dataKey="sqls" name="SQL+" fill={SERIES.sqls} radius={[0, 4, 4, 0]} maxBarSize={10} animationDuration={1300} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="overflow-x-auto"><table className="mt-4 w-full text-sm" data-testid="lines-table">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2.5 font-normal">Product line</th><th className="font-normal">Leads</th><th className="font-normal">MQLs</th><th className="font-normal">SQL+</th></tr></thead>
                <tbody>
                  {lineRows.map((r) => (
                    <tr key={r.key} className="border-t border-line/10">
                      <td className="py-2.5"><Link to={r.key === "none" ? "/admin/leads?line=none" : `/admin/leads?line=${r.key}`} className="hover:text-primary-ink">{r.label}</Link></td>
                      <td className="tabular-nums">{r.leads}</td><td className="tabular-nums">{r.mqls}</td><td className="tabular-nums">{r.sqls}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </Panel>

            <Panel title="Funnel" sub="How far this period's leads have progressed" testId="panel-funnel">
              <BarList rows={funnelRows} valueKey="count" labelKey="name" testId="funnel-list" format={(v, r) => <>{v}{r.stage !== "visitors" && funnelRows[1]?.count ? <span className="ml-1 inline-block w-11 text-muted-foreground">{Math.round((100 * v) / funnelRows[1].count)}%</span> : <span className="ml-1 inline-block w-11" />}</>}
                linkFor={(r) => { const q = { lead: {}, mql: { stage: "mql_plus" }, sql: { stage: "sql_plus" } }[r.stage]; return q ? leadsLink(q) : null; }} />
            </Panel>
          </div>

          <div className="grid gap-6 xl:grid-cols-3">
            <Panel title="Lead sources" sub="First-touch channel: leads, then MQLs" testId="panel-channels">
              <BarList rows={channelRows} valueKey="leads" labelKey="name" format={(v, r) => <>{v} <span className="text-muted-foreground">· {r.mqls}</span></>} linkFor={(r) => `/admin/leads?channel=${r.key}`} />
            </Panel>
            <Panel title="Product interest" sub="Decayed intent score across active visitors" testId="panel-interest">
              <BarList rows={(data.product_interest || []).slice(0, 8).map((p) => ({ ...p, name: productName(p.slug) }))} valueKey="score" labelKey="name"  format={(v) => Math.round(v)} linkFor={(r) => `/admin/leads?product=${r.slug}`} />
            </Panel>
            <Panel title="Owners" sub="Leads created this period, by owner" testId="panel-owners">
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2.5 font-normal">Owner</th><th className="font-normal">Leads</th><th className="font-normal">MQL+</th><th className="font-normal">SQL+</th></tr></thead>
                <tbody>
                  {(data.owners || []).slice(0, 8).map((o) => {
                    const name = meta?.owners?.find((m) => m.email === o.owner)?.name || o.owner;
                    return (
                      <tr key={o.owner} className="border-t border-line/10">
                        <td className="max-w-[160px] py-2.5">
                          <Link to={`/admin/leads?owner=${encodeURIComponent(o.owner)}`} className="flex items-center gap-2 hover:text-primary-ink">
                            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-line/10 text-[12px]">{o.owner === "unassigned" ? "?" : name.slice(0, 2).toUpperCase()}</span>
                            <span className="truncate">{name}</span>
                          </Link>
                        </td>
                        <td className="tabular-nums">{o.leads}</td><td className="tabular-nums">{o.mqls}</td><td className="tabular-nums">{o.sqls}</td>
                      </tr>
                    );
                  })}
                  {!data.owners?.length && <tr><td colSpan={4} className="py-6 text-center text-muted-foreground">No leads in this period yet.</td></tr>}
                </tbody>
              </table></div>
            </Panel>
          </div>

          {data.influence && <Influence inf={data.influence} />}

          <TrackingBySite topPages={data.top_pages || []} contentTypes={data.by_content_type || []} />

          <div className="grid gap-6 xl:grid-cols-3">
            <Panel title="Top content" sub="Resource views and downloads" className="xl:col-span-2" testId="panel-content">
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2.5 font-normal">Resource</th><th className="font-normal">Views</th><th className="font-normal">Downloads</th></tr></thead>
                <tbody>
                  {(data.top_content || []).map((c) => (
                    <tr key={`${c.site}|${c.path}`} className="border-t border-line/10">
                      <td className="max-w-[360px] py-2.5"><span className="flex items-center gap-2"><SiteBadge site={c.site} /><PageLink url={c.url || `${process.env.PUBLIC_URL}${c.path}`} className="min-w-0 truncate">{c.title || c.path}</PageLink></span></td>
                      <td className="tabular-nums">{c.views}</td><td className="tabular-nums">{c.downloads}</td>
                    </tr>
                  ))}
                  {!data.top_content?.length && <tr><td colSpan={3} className="py-6 text-center text-muted-foreground">No resource activity tracked in this period yet.</td></tr>}
                </tbody>
              </table></div>
              <Link to="/admin/content" className="mt-4 inline-flex items-center gap-1 text-xs text-teal hover:underline">Manage content <ArrowRight className="h-3 w-3" /></Link>
            </Panel>
            <Panel title="Where leads are" sub="Country (from forms) and industry (from pages browsed)" testId="panel-geo">
              {!data.by_country?.length && !data.by_industry?.length ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No country or industry data in this period yet.</p>
              ) : (
                <>
                  <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Country</p>
                  <BarList rows={(data.by_country || []).slice(0, 5).map((c) => ({ ...c, name: c.key }))} valueKey="count" labelKey="name" linkFor={(r) => `/admin/leads?country=${encodeURIComponent(r.key)}`} />
                  <p className="mb-2 mt-5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Industry</p>
                  <BarList rows={(data.by_industry || []).slice(0, 5).map((c) => ({ ...c, name: productName(c.key) }))} valueKey="count" labelKey="name"  linkFor={(r) => `/admin/leads?industry=${r.key}`} />
                </>
              )}
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}

// Radar + outbound at a glance; each tile opens the page behind it.
function CompetitiveStrip() {
  const [radar, setRadar] = useState(null);
  const [out, setOut] = useState(null);
  useEffect(() => {
    fetchRadarSummary({}).then(setRadar).catch(() => {});
    fetchOutboundKpis(7).then(setOut).catch(() => {});
  }, []);
  if (!radar) return null;
  return (
    <Panel title="Competitive engine · Radar and outbound" testId="competitive-strip">
      <Figures className="xl:!grid xl:grid-cols-6" items={[
        { label: "Strong Radar accounts", value: radar.by_strength?.Strong ?? 0, sub: `of ${radar.accounts} accounts`, to: "/admin/radar?strength=Strong" },
        { label: "Ready for outreach", value: radar.ready, sub: radar.ready_in_review ? `${radar.ready_in_review} more wait for review` : `of ${radar.deep_dives} deep dives`, to: "/admin/radar?tab=ready" },
        { label: "Surging accounts", value: radar.surging, sub: "3+ signals in 7 days", to: "/admin/radar?tab=surge" },
        { label: "New for you", value: radar.fresh.new + radar.fresh.updated, sub: `${radar.new_today} signals today`, to: "/admin/radar?tab=new" },
        { label: "Outbound sends (7d)", value: out?.sends ?? "—", sub: out?.bounce_rate != null ? `${out.bounce_rate}% bounce` : "No sends yet", to: "/admin/outbound" },
        { label: "Positive replies (7d)", value: out?.positive ?? "—", sub: out?.pending_approval ? `${out.pending_approval} waiting for approval` : "Approvals clear", to: "/admin/outbound?tab=replies" },
      ]} />
    </Panel>
  );
}

const ACCOUNT_STEPS = { signal: "With a signal", contacted: "Contacted", replied: "Replied", meeting_booked: "Meeting booked", opportunity: "Opportunity", won: "Won" };

// How much of the funnel the Radar and outbound produced, each number opening the leads or accounts behind it.
function Influence({ inf }) {
  const rows = [
    ["From Radar accounts", "Leads whose company is on the Radar", inf.radar_accounts, "/admin/leads?linked=radar"],
    ["Sourced by outbound", "First touch was an outbound email", inf.outbound_sourced, "/admin/leads?channel=outbound"],
    ["Touched by outbound", "Any outbound contact, inbound first or not", inf.outbound_touched, "/admin/leads?linked=outbound"],
  ];
  const top = inf.account_funnel?.[0]?.count || 0;
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Panel title="Pipeline from the Radar and outbound" sub={`Leads created this period · ${inf.sends} outbound emails sent · ${inf.positive_replies} positive replies`} testId="panel-influence">
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2.5 font-normal">Source</th><th className="font-normal">Leads</th><th className="font-normal">SQL+</th><th className="font-normal">Won</th></tr></thead>
          <tbody>
            {rows.map(([label, help, r, to]) => (
              <tr key={label} className="border-t border-line/10">
                <td className="py-2.5"><Link to={to} className="hover:text-primary-ink">{label}</Link><p className="text-[11px] text-muted-foreground">{help}</p></td>
                <td className="tabular-nums">{r.leads}</td><td className="tabular-nums">{r.sqls}</td><td className="tabular-nums">{r.won}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </Panel>
      <Panel title="Radar accounts: signal to won" sub="Accounts with a signal, by how far they got (all time). A deal imported from the CRM counts as an opportunity or a win, never as contact, a reply or a meeting." testId="panel-account-funnel">
        <BarList rows={(inf.account_funnel || []).map((r) => ({ ...r, name: `${ACCOUNT_STEPS[r.status] || r.status}${r.from_crm ? ` (${r.from_crm} from CRM deals)` : ""}` }))} valueKey="count" labelKey="name" 
          format={(v, r) => (r.status === "signal" || !top ? v.toLocaleString() : `${v} · ${Math.round((100 * v) / top)}%`)}
          linkFor={(r) => `/admin/radar?pick=${r.status}`} />
      </Panel>
    </div>
  );
}
