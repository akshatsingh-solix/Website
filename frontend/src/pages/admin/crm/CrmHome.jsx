// CRM Home, one screen per persona: a rep's "My day", a manager's "Team" and leadership's "Overview" (GET /crm/home).
// Managers and leaders can look down a level. Until the server has /home, the same view is built from the deals,
// overview and quota endpoints (fewer sections: no tasks, stage conversion or customer health).
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlarmClock, CalendarClock, CheckCircle2, Circle, Gauge, Mail, Phone, Plus, Sparkles, Target, Timer, TrendingUp, Trophy, Video, X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createCrmActivity, createCrmTask, fetchCrmDeal, fetchCrmDeals, fetchCrmHome, fetchCrmMovement, fetchCrmOverview, fetchCrmQuotas, fetchCrmSignals,
  fetchTeam, formatApiError, patchCrmDeal, patchCrmSignal, patchCrmTask,
} from "@/lib/adminApi";
import { Panel, fmtDate, inputCls } from "@/components/admin/kit";
import { CountUp, DoneCheck, MonthBars, Rise, Segmented, TickGauge } from "@/components/admin/motion";
import { useChartInk } from "@/components/admin/theme";
import { useAdmin } from "@/components/admin/AdminAuth";
import { Avatar, EmptyState, KpiCard, PaceBar, undoToast } from "@/components/admin/ui";
import { money, num, pct } from "@/components/admin/crmKit";
import {
  LinesDialog, RiskIcons, addDays, dealPath, emailFor, fetchAllDeals, inRange, openStages, quotaTarget, stagesOf, sum, todayIso, useCrm,
} from "@/components/admin/crm/crmShared";
import { QualityNote } from "@/components/admin/crm/QualityNote";

const PERSONAS = [{ key: "leader", label: "Overview" }, { key: "manager", label: "Team" }, { key: "rep", label: "My day" }];
const C = { won: "#199e70", lost: "#d0453a", open: "#3987e5", weighted: "#d95926", target: "#e0a43a", best: "#8b7cf6" };
const LEGACY_TABS = { overview: "/admin/crm/reports", movement: "/admin/crm/reports?tab=movement", compare: "/admin/crm/reports?tab=compare",
  reports: "/admin/crm/reports?tab=saved", deals: "/admin/crm/pipeline?view=list", companies: "/admin/crm/accounts", contacts: "/admin/crm/contacts", quality: "/admin/crm/data" };
const TASK_ICON = { call: Phone, email: Mail, meeting: Video, todo: Circle };
const ago = (iso) => { const d = Math.round((Date.now() - new Date(iso)) / 86400000); return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`; };
const greet = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };
const v = (k) => (k && typeof k === "object" ? k.value : k);
const deltaPct = (k) => (k?.delta_pct != null ? k.delta_pct * 100 : null);

// --- Fallback: the /home shape from the endpoints that exist ------------------------------------------------------------

const RULE_ACTIONS = {
  close_date_passed: (d) => ({ type: "edit_field", label: "Change the close date", field: "close_date", body: { close_date: addDays(todayIso(), 30) }, link: dealPath(d.id) }),
  missing_values: (d) => ({ type: "add_lines", label: "Add product values", link: `${dealPath(d.id)}?tab=lines` }),
  unconfirmed_lines: (d) => ({ type: "review_lines", label: "Confirm the product lines", link: `${dealPath(d.id)}?tab=lines` }),
  approval_pending: (d) => ({ type: "open", label: "Review the discount", link: dealPath(d.id) }),
  stalled: (d) => ({ type: "open", label: "Open the deal", link: dealPath(d.id) }),
};
const localSignals = (open) => {
  const out = [];
  const add = (rule, title, d, reason) => out.push({ key: `${rule}:${d.id}`, rule, kind: "risk", title, reason, deal_id: d.id, deal_name: d.name, company_name: d.company_name,
    owner: d.owner, value: d.amount, stage: d.stage_label, action: RULE_ACTIONS[rule](d) });
  open.forEach((d) => {
    if (d.overdue) add("close_date_passed", "Close date passed", d, `Was due ${fmtDate(d.close_date)}`);
    if (d.needs_lines) add("missing_values", "Add product values", d, "No value per product");
    else if (d.unconfirmed_lines > 0) add("unconfirmed_lines", "Confirm product lines", d, `${d.unconfirmed_lines} suggested line${d.unconfirmed_lines > 1 ? "s" : ""}`);
    if (d.approval === "pending") add("approval_pending", "Discount awaiting approval", d, "Waiting for the manager");
    if (d.stalled) add("stalled", "Stalled", d, `${d.days_in_stage || "Many"} days in ${d.stage_label}`);
  });
  return out.sort((a, b) => (b.value || 0) - (a.value || 0));
};

const buildHome = async ({ persona, range, pipelineFilter, meta, user }) => {
  const me = meta?.scope?.me;
  const own = persona === "rep" && me && meta?.scope?.scope !== "own" ? { owner: me } : {};
  const f = { ...pipelineFilter, ...own };
  const [ov, openR, wonR, q, team, prevWon] = await Promise.all([
    fetchCrmOverview(f),
    fetchAllDeals({ ...f, stage_group: "open", sort: "-amount" }),
    fetchAllDeals({ ...f, stage_group: "won", basis: "closed_on", start: range.start, end: range.end }),
    fetchCrmQuotas({}).catch(() => ({ quotas: [] })),
    fetchTeam().catch(() => ({ members: [] })),
    (() => {
      const len = Math.round((new Date(range.end) - new Date(range.start)) / 86400000) + 1;
      const pe = addDays(range.start, -1);
      return fetchCrmDeals({ ...f, stage_group: "won", basis: "closed_on", start: addDays(pe, -len + 1), end: pe, per_page: 1 }).catch(() => null);
    })(),
  ]);
  const open = openR.deals;
  const wonP = wonR.deals;
  const won = sum(wonP, "amount");
  const quotas = q.quotas || [];
  const members = team.members || [];
  const emails = persona === "rep" ? [emailFor(me, members, quotas) || user?.email] : meta?.scope?.scope === "all" ? null : (meta?.scope?.owners || []).map((n) => emailFor(n, members, quotas));
  const target = quotaTarget(quotas, range.quotaKey, emails);
  const openIn = open.filter((d) => inRange(d.close_date, range));
  const commit = sum(openIn.filter((d) => d.forecast_category === "commit"), "amount");
  const best = sum(openIn.filter((d) => d.forecast_category === "best_case"), "amount");
  const k = ov.kpis || {};
  const expected = target ? target * range.elapsed : null;
  const months = (ov.months || []).slice(-12);
  const snaps = (ov.snapshots || []).slice(-8);
  const prev = prevWon?.summary?.won_amount;
  const signals = localSignals(open);
  const monthEnd = (() => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}`; })();
  const out = {
    persona, scope: meta?.scope?.scope, me, period: { key: range.preset, label: range.label, start: range.start, end: range.end }, fallback: true,
    pace: { won, quota: target, days_left: range.daysLeft, elapsed_pct: range.elapsed, attainment: target ? won / target : null, expected_by_now: expected,
      gap: target ? Math.max(0, target - won) : null, needed_per_week: target ? Math.max(0, target - won) / range.weeksLeft : null,
      status: !target ? "no_quota" : won >= expected ? "ahead" : won < 0.8 * expected ? "behind" : "close", commit, best_case: best, weighted: sum(openIn, "weighted_amount") },
    kpis: {
      won: { value: won, previous: prev ?? null, delta_pct: prev ? (won - prev) / prev : null, spark: months.map((m) => m.won), count: wonP.length, quota: target },
      open: { value: sum(open, "amount"), count: open.length, weighted: sum(open, "weighted_amount"), spark: snaps.map((s) => s.open_amount) },
      weighted: { value: sum(openIn, "weighted_amount"), spark: snaps.map((s) => s.weighted_amount) },
      commit: { value: commit }, best_case: { value: best },
      coverage: { value: target && target > won ? sum(openIn, "amount") / (target - won) : null },
      win_rate: { value: k.win_rate_12m }, cycle_days: { value: k.avg_days_to_close_12m }, avg_deal: { value: k.avg_won_12m },
      overdue: { value: k.overdue_amount, count: k.overdue_count },
    },
    closing_this_month: open.filter((d) => (d.close_date || "").startsWith(monthEnd)).sort((a, b) => (a.close_date || "").localeCompare(b.close_date || "")).slice(0, 15),
    deals_that_need_you: signals.slice(0, 12), signal_count: signals.length,
    leaderboard: [...(ov.reps || [])].sort((a, b) => (b.won_amount || 0) - (a.won_amount || 0)).slice(0, 10).map((r) => ({ owner: r.owner, won: r.won_amount, count: r.won_count })),
  };
  if (persona === "rep") {
    out.new_for_you = open.filter((d) => (d.created_date || "") >= addDays(todayIso(), -14)).slice(0, 10);
    const by = {};
    open.forEach((d) => { const b = (by[d.stage_label] = by[d.stage_label] || { stage: d.stage_label, count: 0, amount: 0 }); b.count += 1; b.amount += d.amount || 0; });
    out.mini_board = Object.values(by);
  } else {
    const reps = {};
    const row = (o) => (reps[o] = reps[o] || { owner: o, won: 0, commit: 0, best_case: 0, weighted: 0, open: 0, openIn: 0, signals: 0 });
    wonP.forEach((d) => { row(d.owner || "Not recorded").won += d.amount || 0; });
    open.forEach((d) => {
      const r = row(d.owner || "Not recorded");
      r.open += d.amount || 0;
      if (inRange(d.close_date, range)) {
        r.openIn += d.amount || 0; r.weighted += d.weighted_amount || 0;
        if (d.forecast_category === "commit") r.commit += d.amount || 0;
        if (d.forecast_category === "best_case") r.best_case += d.amount || 0;
      }
    });
    signals.forEach((s) => { if (s.owner && reps[s.owner]) reps[s.owner].signals += 1; });
    const winRate = Object.fromEntries((ov.reps || []).map((r) => [r.owner, r.win_rate]));
    out.reps = Object.values(reps).map((r) => {
      const em = emailFor(r.owner, members, quotas);
      const qt = em ? quotaTarget(quotas, range.quotaKey, [em]) : null;
      return { ...r, quota: qt, attainment: qt ? r.won / qt : null, coverage: qt && qt > r.won ? r.openIn / (qt - r.won) : null, win_rate: winRate[r.owner] ?? null };
    }).sort((a, b) => (b.won + b.weighted) - (a.won + a.weighted));
    const recent = await fetchCrmDeals({ ...f, stage_group: "won|lost", basis: "closed_on", start: addDays(todayIso(), -30), end: todayIso(), sort: "-closed_on", per_page: 15 }).catch(() => ({ deals: [] }));
    out.recent_results = recent.deals || [];
    out.where_deals_sit = ov.funnel || [];
  }
  if (persona === "leader") {
    const year = String(new Date().getFullYear());
    const yq = quotaTarget(quotas, year, emails);
    out.bookings = { period: { won, quota: target, last_year: null }, year: { won: k.won_ytd, quota: yq, attainment: yq ? k.won_ytd / yq : null, last_year: k.won_last_ytd } };
    out.revenue_12m = months.map((m) => ({ month: m.month, won: m.won, target: yq ? yq / 12 : null }));
    const byPipe = {};
    open.forEach((d) => {
      const p = (byPipe[d.pipeline_key || "commercial"] = byPipe[d.pipeline_key || "commercial"] || {});
      const st = (p[d.stage_label] = p[d.stage_label] || { stage: d.stage_label, count: 0, amount: 0, weighted: 0 });
      st.count += 1; st.amount += d.amount || 0; st.weighted += d.weighted_amount || 0;
    });
    out.pipeline_by_stage = Object.entries(byPipe).map(([pipeline, st]) => ({ pipeline, stages: Object.values(st) }));
    out.bookings_by_family = (ov.families || []).map((x) => ({ family: x.family, won: x.won_ytd })).filter((x) => x.won);
    out.top_deals = open.slice(0, 10);
    const mv = await fetchCrmMovement({ ...f, preset: "custom", start: range.start, end: [range.end, todayIso()].sort()[0] }).catch(() => null);
    out.movement = mv?.weighted_waterfall || null;
  }
  return out;
};

/** The greeting's second line: what matters most right now, from the numbers already on the page. */
const dayLine = (h, persona) => {
  if (!h || h.error) return "";
  const n = (x, one, many) => (x ? `${num(x)} ${x === 1 ? one : many}` : null);
  const t = h.tasks || {};
  const bits = persona === "rep"
    ? [n(t.today?.length, "task due today", "tasks due today"), n(t.overdue?.length, "overdue", "overdue"), n(h.signal_count, "deal needs you", "deals need you"), n(h.closing_this_month?.length, "closing this month", "closing this month")]
    : [h.pace?.won || h.bookings?.period?.won ? `${money(h.pace?.won || h.bookings.period.won)} won in ${h.period?.label || "the period"}` : null, h.pace?.days_left != null ? `${h.pace.days_left} days left` : null, n(h.signal_count, "deal needs attention", "deals need attention")];
  return bits.filter(Boolean).join(" · ") || "All clear. Nothing needs you right now.";
};

// --- Pieces -----------------------------------------------------------------------------------------------------------

const PaceHeader = ({ h, title }) => {
  const p = h.pace || {};
  return (
    <Panel title={title} sub={`${h.period?.label || ""} · ${p.days_left ?? "—"} days left${p.needed_per_week ? ` · ${money(p.needed_per_week)} needed per week` : ""}`} testId="crm-home-pace">
      {p.quota ? (
        <div className="flex flex-col items-center gap-6 sm:flex-row">
          <TickGauge value={(p.won || 0) / p.quota} marker={p.elapsed_pct} label="of quota won" color={(p.won || 0) / p.quota >= (p.elapsed_pct || 0) ? C.won : C.target} />
          <PaceBar className="min-w-0 flex-1" target={p.quota} won={p.won || 0} commit={p.commit || 0} best={p.best_case || 0} pace={p.elapsed_pct} format={(x) => money(x)} label="Quota" />
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p>Won <span className="font-mono">{money(p.won)}</span> · commit <span className="font-mono">{money(p.commit)}</span> · best case <span className="font-mono">{money(p.best_case)}</span></p>
          <p className="text-xs text-muted-foreground">No quota set for this period. An admin sets quotas in Settings › CRM.</p>
        </div>
      )}
    </Panel>
  );
};

const runAction = async (s, { navigate, openLines, onDone }) => {
  const a = s.action || {};
  try {
    if (a.type === "create_task") { await createCrmTask(a.body); toast.success("Follow-up task added for today"); return onDone(s); }
    if (a.type === "log_activity") {
      const text = window.prompt("What happened? (e.g. Called, left a message)");
      if (!text) return null;
      await createCrmActivity({ ...a.body, text });
      toast.success("Touch logged");
      return onDone(s);
    }
    if (a.type === "add_lines" || a.type === "review_lines") return openLines(s);
  } catch (e) { toast.error(formatApiError(e)); return null; }
  if (a.link) navigate(a.link);
  return null;
};

const Signals = ({ items, onChanged, showOwner }) => {
  const navigate = useNavigate();
  const { approvalPct } = useCrm();
  const [hidden, setHidden] = useState(new Set());
  const [dateFor, setDateFor] = useState(null);
  const [date, setDate] = useState("");
  const [lines, setLines] = useState(null);
  const hide = (s) => setHidden((h) => new Set([...h, s.key || s.id]));
  const done = async (s) => { hide(s); if (s.id) await patchCrmSignal(s.id, { status: "done" }).catch(() => {}); };
  const dismiss = async (s) => {
    hide(s);
    if (!s.id) return;
    try {
      await patchCrmSignal(s.id, { status: "dismissed" });
      undoToast("Dismissed", { onUndo: async () => { await patchCrmSignal(s.id, { status: "open" }); setHidden((h) => { const n = new Set(h); n.delete(s.key || s.id); return n; }); } });
    } catch (e) { toast.error(formatApiError(e)); }
  };
  const openLines = async (s) => {
    try { setLines((await fetchCrmDeal(s.deal_id)).deal); setDateFor(null); } catch (e) { toast.error(formatApiError(e)); }
    return null;
  };
  const saveDate = async (s) => {
    try {
      const before = (await fetchCrmDeal(s.deal_id)).deal?.close_date;
      await patchCrmDeal(s.deal_id, { close_date: date });
      setDateFor(null);
      done(s);
      undoToast(`Close date moved to ${fmtDate(date)}`, { description: s.deal_name, onUndo: async () => { await patchCrmDeal(s.deal_id, { close_date: before }); onChanged?.(); } });
    } catch (e) { toast.error(formatApiError(e)); }
  };
  const shown = (items || []).filter((s) => !hidden.has(s.key || s.id));
  if (!shown.length) return <EmptyState compact icon={CheckCircle2} title="Nothing needs you right now" body="Deals with a passed close date, missing product values or no recent touch show here." />;
  return (
    <>
      <ul className="space-y-2" data-testid="crm-home-signals">
        <AnimatePresence initial={false}>
          {shown.map((s) => (
            <motion.li key={s.key || s.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 30 }} className="rounded-xl border border-line/10 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-amber-300">{s.title}{s.kind === "opportunity" && <span className="text-emerald-300"> · opportunity</span>}</p>
                  {s.deal_id ? <Link to={dealPath(s.deal_id)} className="block truncate text-sm font-medium hover:underline">{s.deal_name}</Link> : <p className="truncate text-sm font-medium">{s.company_name}</p>}
                  <p className="truncate text-xs text-muted-foreground">{[s.reason, s.stage, showOwner && s.owner, s.value != null && money(s.value)].filter(Boolean).join(" · ")}</p>
                </div>
                <button type="button" aria-label="Dismiss" title="Dismiss" onClick={() => dismiss(s)} className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-line/10"><X className="h-3.5 w-3.5" /></button>
              </div>
              {dateFor === (s.key || s.id) ? (
                <div className="mt-2 flex items-center gap-2">
                  <Input type="date" className={cn(inputCls, "h-8 w-[160px]")} value={date} onChange={(e) => setDate(e.target.value)} autoFocus />
                  <Button size="sm" onClick={() => saveDate(s)} disabled={!date}>Save</Button>
                  <Button size="sm" variant="ghost" onClick={() => setDateFor(null)}>Cancel</Button>
                </div>
              ) : s.action && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" className="h-7 text-xs" data-testid="crm-signal-action" onClick={() => {
                    if (s.action.type === "edit_field" && s.action.field === "close_date") { setDate(s.action.body?.close_date || addDays(todayIso(), 30)); setDateFor(s.key || s.id); return; }
                    runAction(s, { navigate, openLines, onDone: done });
                  }}>{s.action.label}</Button>
                  {s.action.alt && <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => runAction({ ...s, action: s.action.alt }, { navigate, openLines, onDone: done })}>{s.action.alt.label}</Button>}
                </div>
              )}
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      <LinesDialog open={!!lines} onOpenChange={(o) => !o && setLines(null)} deal={lines} approvalPct={approvalPct} title="Product values"
        description={lines ? `${lines.name}: one line per product, with its value.` : ""}
        onSave={async (ls) => { await patchCrmDeal(lines.id, { lines: ls }); toast.success("Product lines saved"); hide({ key: `missing_values:${lines.id}` }); hide({ key: `unconfirmed_lines:${lines.id}` }); onChanged?.(); }} />
    </>
  );
};

const TaskList = ({ tasks, onChanged }) => {
  const { newRecord } = useCrm();
  const [gone, setGone] = useState(new Set());
  const [ticked, setTicked] = useState(new Set()); // checked, still on screen while the tick draws
  if (!tasks) return <EmptyState compact icon={CalendarClock} title="Tasks are not switched on yet" body="Your calls, emails and meetings will show here." />;
  const groups = [["overdue", "Overdue"], ["today", "Today"], ["week", "This week"]].map(([k, l]) => [k, l, (tasks[k] || []).filter((t) => !gone.has(t.id))]);
  const untick = (id) => setTicked((s) => { const n = new Set(s); n.delete(id); return n; });
  const check = async (t) => {
    if (ticked.has(t.id)) return;
    setTicked((s) => new Set([...s, t.id]));
    setTimeout(() => setGone((g) => new Set([...g, t.id])), 650);
    try {
      await patchCrmTask(t.id, { status: "done" });
      undoToast(`Done: ${t.title}`, { onUndo: async () => { await patchCrmTask(t.id, { status: "open" }); untick(t.id); setGone((g) => { const n = new Set(g); n.delete(t.id); return n; }); } });
    } catch (e) { untick(t.id); setTimeout(() => setGone((g) => { const n = new Set(g); n.delete(t.id); return n; }), 700); toast.error(formatApiError(e)); }
  };
  const total = groups.reduce((n, [, , ts]) => n + ts.length, 0);
  return (
    <div data-testid="crm-home-tasks">
      {!total && <p className="py-4 text-sm text-muted-foreground">Nothing due this week.</p>}
      {groups.filter(([, , ts]) => ts.length).map(([k, label, ts]) => (
        <div key={k} className="mb-3">
          <p className={cn("mb-1 text-[11px] font-medium uppercase tracking-wider", k === "overdue" ? "text-red-300" : "text-muted-foreground")}>{label}</p>
          <ul className="space-y-1"><AnimatePresence initial={false}>{ts.map((t) => {
            const I = TASK_ICON[t.type] || Circle;
            const on = ticked.has(t.id);
            return (
              <motion.li key={t.id} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.25 }} className="flex items-center gap-2 overflow-hidden rounded-lg px-1 py-1 text-sm hover:bg-line/[0.04]">
                <DoneCheck done={on} label={`Mark done: ${t.title}`} onClick={() => check(t)} />
                <I className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1"><span className="block truncate"><span className={cn("admin-strike", on && "is-done text-muted-foreground")}>{t.title}</span></span>
                  {(t.deal_name || t.contact_name) && <Link to={t.deal_id ? dealPath(t.deal_id) : `/admin/crm/contacts/${t.contact_id}`} className="block truncate text-xs text-muted-foreground hover:underline">{t.deal_name || t.contact_name}</Link>}</span>
                {t.priority === "high" && <span className="rounded-full bg-red-400/10 px-1.5 text-[10px] text-red-300">High</span>}
              </motion.li>
            );
          })}</AnimatePresence></ul>
        </div>
      ))}
      <Button size="sm" variant="ghost" onClick={() => newRecord?.("task", { onCreated: onChanged })}><Plus /> Task</Button>
    </div>
  );
};

const DealRows = ({ deals, stages, empty = "Nothing here." }) => {
  const { openDeal } = useCrm();
  const opens = openStages(stages || []);
  if (!deals?.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-1">{deals.map((d) => {
      const i = opens.findIndex((s) => s.key === d.stage);
      return (
        <li key={d.id}><button type="button" onClick={() => openDeal(d.id)} className="w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-line/5">
          <span className="flex items-center justify-between gap-2"><span className="truncate">{d.name}</span><span className="shrink-0 font-mono text-xs">{money(d.amount)}</span></span>
          <span className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
            {opens.length > 0 && i >= 0 && <span className="flex gap-0.5" title={`${d.stage_label}: stage ${i + 1} of ${opens.length}`}>{opens.map((s, j) => <span key={s.key} className={cn("h-1 w-3 rounded-full", j <= i ? "bg-teal" : "bg-line/15")} />)}</span>}
            <span className="truncate">{d.stage_label}{d.close_date ? ` · ${fmtDate(d.close_date)}` : ""}</span>
            <RiskIcons deal={d} />
          </span>
        </button></li>
      );
    })}</ul>
  );
};

const RepTable = ({ reps, elapsed }) => (
  <div className="overflow-x-auto">
    <table className="w-full min-w-[900px] text-sm" data-testid="crm-home-reps">
      <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
        <th className="py-2">Rep</th><th className="text-right">Quota</th><th className="text-right">Won</th><th className="w-32">Attainment</th><th className="text-right">Commit</th>
        <th className="text-right">Best case</th><th className="text-right">Weighted</th><th className="text-right">Open</th><th className="text-right">Coverage</th><th className="text-right">Win rate</th><th className="text-right">Signals</th>
      </tr></thead>
      <tbody>{(reps || []).map((r) => (
        <tr key={r.owner} className="border-t border-line/5">
          <td className="py-2"><Link to={`/admin/crm/pipeline?owners=${encodeURIComponent(r.owner)}`} className="inline-flex items-center gap-2 hover:underline"><Avatar name={r.owner} size={22} />{r.owner}{r.owner_active === false ? " (left)" : ""}</Link></td>
          <td className="text-right font-mono tabular-nums">{r.quota != null ? money(r.quota) : "—"}</td>
          <td className="text-right font-mono tabular-nums">{money(r.won)}</td>
          <td>{r.attainment != null ? (
            <span className="flex items-center gap-2"><span className="h-1.5 flex-1 rounded-full bg-line/10"><motion.span className="block h-full rounded-full" initial={{ width: 0 }} animate={{ width: `${Math.min(100, r.attainment * 100)}%` }} style={{ background: r.attainment >= (elapsed || 0) ? C.won : C.target }} /></span><span className="font-mono text-xs">{pct(r.attainment)}</span></span>
          ) : <span className="text-xs text-muted-foreground">No quota</span>}</td>
          <td className="text-right font-mono tabular-nums">{money(r.commit)}</td>
          <td className="text-right font-mono tabular-nums">{money(r.best_case)}</td>
          <td className="text-right font-mono tabular-nums">{money(r.weighted)}</td>
          <td className="text-right font-mono tabular-nums">{money(r.open)}</td>
          <td className="text-right font-mono tabular-nums">{r.coverage != null ? `${Number(r.coverage).toFixed(1)}×` : "—"}</td>
          <td className="text-right font-mono tabular-nums">{pct(r.win_rate)}</td>
          <td className="text-right">{r.signals ? <span className="rounded-full bg-amber-400/10 px-1.5 font-mono text-xs text-amber-300">{r.signals}</span> : <span className="text-muted-foreground">0</span>}</td>
        </tr>
      ))}</tbody>
    </table>
  </div>
);

const Waterfall = ({ data }) => {
  const ink = useChartInk();
  if (!data?.steps?.length) return <p className="text-sm text-muted-foreground">No movement recorded in this period.</p>;
  let run = 0;
  const steps = data.steps.some((s) => s.key === "start") ? data.steps : [{ key: "start", label: "Start", amount: data.start }, ...data.steps, { key: "end", label: "End", amount: data.end }];
  const bars = steps.map((s) => {
    if (s.key === "start" || s.key === "end") { run = s.amount; return { ...s, base: 0, value: s.amount, fill: C.open }; }
    const base = s.amount >= 0 ? run : run + s.amount;
    run += s.amount;
    return { ...s, base, value: Math.abs(s.amount), fill: s.amount >= 0 ? C.won : C.lost };
  });
  return (
    <div className="h-64">
      <ResponsiveContainer>
        <BarChart data={bars} margin={{ left: 8, right: 8, top: 8 }}>
          <CartesianGrid stroke={ink.grid} vertical={false} />
          <XAxis dataKey="label" tick={{ fill: ink.ink, fontSize: 10 }} tickLine={false} axisLine={false} interval={0} />
          <YAxis tickFormatter={(x) => money(x)} tick={{ fill: ink.ink, fontSize: 11 }} tickLine={false} axisLine={false} width={56} />
          <Tooltip formatter={(x, n, p) => (n === "base" ? null : [`${money(p.payload.amount, { short: false })}${p.payload.count != null ? ` · ${p.payload.count} deals` : ""}`, p.payload.label])} contentStyle={{ background: ink.ring, border: "none", borderRadius: 12 }} cursor={{ fill: ink.grid }} />
          <Bar dataKey="base" stackId="w" fill="transparent" />
          <Bar dataKey="value" stackId="w" radius={[4, 4, 0, 0]}>{bars.map((b) => <Cell key={b.key} fill={b.fill} />)}</Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

const Bars = ({ rows, labelKey, valueKey = "won", color = C.won }) => {
  const max = Math.max(1, ...(rows || []).map((r) => r[valueKey] || 0));
  if (!rows?.length) return <p className="text-sm text-muted-foreground">Nothing won yet this year.</p>;
  return (
    <ul className="space-y-2">{rows.slice(0, 8).map((r) => (
      <li key={r[labelKey]} className="text-sm">
        <div className="flex justify-between gap-2"><span className="truncate">{r[labelKey]}</span><span className="font-mono text-xs tabular-nums">{money(r[valueKey])}</span></div>
        <div className="mt-1 h-1.5 rounded-full bg-line/10"><motion.div className="h-full rounded-full" style={{ background: color }} initial={{ width: 0 }} animate={{ width: `${((r[valueKey] || 0) / max) * 100}%` }} transition={{ duration: 0.8 }} /></div>
      </li>
    ))}</ul>
  );
};

// --- Persona views ----------------------------------------------------------------------------------------------------

const KpiRow = ({ h, persona }) => {
  const k = h.kpis || {};
  const won = k.won || {};
  const cards = persona === "leader" ? [
    { label: "Coverage", value: v(k.coverage) != null ? `${Number(v(k.coverage)).toFixed(1)}×` : "—", sub: "Open in period over what is left to win", icon: Gauge, accent: C.open },
    { label: "Weighted forecast", value: money(v(k.weighted)), sub: `Commit ${money(v(k.commit))} · best case ${money(v(k.best_case))}`, icon: TrendingUp, accent: C.weighted, spark: k.weighted?.spark },
    { label: "Win rate (12 months)", value: v(k.win_rate) != null ? pct(v(k.win_rate)) : "—", delta: deltaPct(k.win_rate), sub: "By number of deals closed", icon: Target, accent: C.won },
    { label: "Average deal", value: money(v(k.avg_deal)), delta: deltaPct(k.avg_deal), sub: `Cycle ${v(k.cycle_days) != null ? `${Math.round(v(k.cycle_days))} days` : "—"}`, icon: Trophy, accent: C.best },
  ] : [
    { label: persona === "rep" ? "My open pipeline" : "Open pipeline", value: money(v(k.open)), sub: `${num(k.open?.count)} deals · ${money(k.open?.weighted)} weighted`, icon: TrendingUp, accent: C.open, spark: k.open?.spark },
    { label: `Won · ${h.period?.label || "period"}`, value: money(won.value), delta: deltaPct(won), deltaLabel: "vs previous period", sub: won.quota ? `${pct(won.value / won.quota)} of quota` : `${num(won.count)} deals`, icon: Trophy, accent: C.won, spark: won.spark },
    { label: "Win rate (12 months)", value: v(k.win_rate) != null ? pct(v(k.win_rate)) : "—", delta: deltaPct(k.win_rate), sub: "By number of deals closed", icon: Target, accent: C.weighted },
    { label: "Average sales cycle", value: v(k.cycle_days) != null ? `${Math.round(v(k.cycle_days))} days` : "—", delta: deltaPct(k.cycle_days), invert: true, sub: `Average deal ${money(v(k.avg_deal))}`, icon: Timer, accent: C.best },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map((c, i) => <Rise key={c.label} index={i}><KpiCard {...c} hero={i === 0} spark={c.spark?.filter((x) => Number.isFinite(x))} testId={`crm-kpi-${c.label.toLowerCase().replace(/[^a-z]+/g, "-")}`} /></Rise>)}
    </div>
  );
};

const RepView = ({ h, stages, reload }) => (
  <div className="space-y-6">
    <KpiRow h={h} persona="rep" />
    <div className="grid gap-6 xl:grid-cols-3">
      <Panel title="Today" sub="Overdue, today and this week"><TaskList tasks={h.tasks} onChanged={reload} /></Panel>
      <Panel title="Deals that need you" sub={h.signal_count ? `${h.signal_count} in all, biggest first` : "One click fixes most of them"}><Signals items={h.deals_that_need_you} onChanged={reload} /></Panel>
      <div className="space-y-6">
        <Panel title="Closing this month" sub={h.closing_this_month_total != null ? money(h.closing_this_month_total) : undefined}><DealRows deals={h.closing_this_month} stages={stages} empty="Nothing due to close this month." /></Panel>
        <Panel title="New for you" sub="Assigned or added in the last two weeks"><DealRows deals={h.new_for_you} stages={stages} empty="Nothing new." /></Panel>
        {h.hottest_contacts?.length > 0 && (
          <Panel title="Hottest contacts" sub="Replied in the last two weeks">
            <ul className="space-y-1 text-sm">{h.hottest_contacts.map((c) => (
              <li key={`${c.contact_id}${c.at}`}><Link to={`/admin/crm/contacts/${c.contact_id}`} className="flex justify-between gap-2 hover:underline"><span className="truncate">{c.name} <span className="text-muted-foreground">· {c.company_name}</span></span><span className="shrink-0 text-xs text-muted-foreground">{ago(c.at)}</span></Link></li>
            ))}</ul>
          </Panel>
        )}
      </div>
    </div>
    {h.mini_board?.length > 0 && (
      <Panel title="My deals by stage" action={<Link to="/admin/crm/pipeline?owners=" className="text-xs text-primary-ink hover:underline">Open the board</Link>}>
        <div className="flex gap-2 overflow-x-auto pb-1">{(() => {
          const order = Object.fromEntries(openStages(stages).map((s, i) => [s.label, i]));
          return [...h.mini_board].sort((a, b) => (order[a.stage] ?? 99) - (order[b.stage] ?? 99)).map((s) => (
            <Link key={s.stage} to="/admin/crm/pipeline" className="min-w-[140px] flex-1 rounded-xl border border-line/10 p-3 hover:border-line/30">
              <p className="truncate text-xs text-muted-foreground">{s.stage}</p>
              <p className="mt-1 font-display text-lg tabular-nums">{money(s.amount)}</p>
              <p className="text-[11px] text-muted-foreground">{s.count} deal{s.count === 1 ? "" : "s"}</p>
            </Link>
          ));
        })()}</div>
      </Panel>
    )}
  </div>
);

const ManagerView = ({ h, stages, reload }) => (
  <div className="space-y-6">
    <KpiRow h={h} persona="manager" />
    <Panel title="Reps" sub="Attainment bars turn amber when a rep is behind the time gone in the period."><RepTable reps={h.reps} elapsed={h.pace?.elapsed_pct} /></Panel>
    <div className="grid gap-6 xl:grid-cols-2">
      <Panel title="Deals that need attention" sub={h.signal_count ? `${h.signal_count} across the team` : undefined}><Signals items={h.deals_that_need_you} onChanged={reload} showOwner /></Panel>
      <div className="space-y-6">
        {h.stage_conversion?.length > 0 ? (
          <Panel title="Where deals sit" sub="Of the deals that reached a stage, the share that moved on (last 90 days)">
            <ul className="space-y-2">{h.stage_conversion.map((s) => (
              <li key={s.from} className="text-sm">
                <div className="flex justify-between gap-2"><span className="truncate">{s.from_label} → {s.to_label}</span><span className="font-mono text-xs">{s.rate != null ? pct(s.rate) : "—"} <span className="text-muted-foreground">({s.moved_on}/{s.reached})</span></span></div>
                <div className="mt-1 h-1.5 rounded-full bg-line/10"><motion.div className="h-full rounded-full bg-teal" initial={{ width: 0 }} animate={{ width: `${(s.rate || 0) * 100}%` }} /></div>
              </li>
            ))}</ul>
          </Panel>
        ) : h.where_deals_sit?.length > 0 && (
          <Panel title="Where deals sit" sub="Open deals by stage"><Bars rows={h.where_deals_sit} labelKey="stage" valueKey="amount" color={C.open} /></Panel>
        )}
        <Panel title="Recent wins and losses" sub="Last 30 days"><DealRows deals={h.recent_results} stages={stages} empty="No deals closed in the last 30 days." /></Panel>
      </div>
    </div>
  </div>
);

const LeaderView = ({ h, stages, pipelines }) => {
  const b = h.bookings || {};
  const yearGone = (new Date() - new Date(new Date().getFullYear(), 0, 1)) / (365 * 86400000);
  return (
    <div className="space-y-6">
      {b.year && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title={`Bookings · ${h.period?.label}`} sub={b.period?.last_year != null ? `Same period last year ${money(b.period.last_year)}` : undefined}>
            <div className="flex items-end justify-between gap-4"><p className="font-display text-4xl tabular-nums"><CountUp value={money(b.period?.won)} /></p>{b.period?.quota > 0 && <TickGauge size={132} value={(b.period.won || 0) / b.period.quota} marker={h.pace?.elapsed_pct} label="of target" />}</div>
            {b.period?.quota ? <PaceBar className="mt-3" target={b.period.quota} won={b.period.won || 0} commit={h.pace?.commit || 0} best={h.pace?.best_case || 0} pace={h.pace?.elapsed_pct} format={(x) => money(x)} label="Target" testId="crm-pace-period" /> : <p className="mt-2 text-xs text-muted-foreground">No target set for this period.</p>}
          </Panel>
          <Panel title="Bookings this year" sub={b.year.last_year != null ? `Last year by now ${money(b.year.last_year)}` : undefined}>
            <div className="flex items-end justify-between gap-4"><p className="font-display text-4xl tabular-nums"><CountUp value={money(b.year.won)} /></p>{b.year.quota > 0 && <TickGauge size={132} value={(b.year.won || 0) / b.year.quota} marker={yearGone} label="of target" />}</div>
            {b.year.quota ? <PaceBar className="mt-3" target={b.year.quota} won={b.year.won || 0} pace={yearGone} format={(x) => money(x)} label="Target" testId="crm-pace-year" /> : <p className="mt-2 text-xs text-muted-foreground">No yearly target set.</p>}
          </Panel>
        </div>
      )}
      <KpiRow h={h} persona="leader" />
      <Panel title="Revenue won, last 12 months" sub="Against the target for each month">
        <MonthBars testId="crm-revenue-months" format={(x) => money(x)} rows={(h.revenue_12m || []).map((m) => ({ key: m.month, label: new Date(`${m.month}-15T12:00:00`).toLocaleDateString(undefined, { month: "short" }), value: m.won, target: m.target }))} />
      </Panel>
      {h.pipeline_by_stage?.length > 0 && (
        <Panel title="Open pipeline by stage" sub="Each pipeline on its own; the darker bar is the weighted value">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{h.pipeline_by_stage.map((p) => {
            const max = Math.max(1, ...p.stages.map((s) => s.amount || 0));
            return (
              <div key={p.pipeline} className="rounded-xl border border-line/10 p-3">
                <p className="mb-2 text-sm font-medium">{(pipelines || []).find((x) => x.key === p.pipeline)?.name || p.pipeline}<span className="ml-2 font-mono text-xs text-muted-foreground">{money(sum(p.stages, "amount"))}</span></p>
                <ul className="space-y-1.5">{p.stages.map((s) => (
                  <li key={s.stage} className="text-xs">
                    <div className="flex justify-between gap-2"><span className="truncate text-muted-foreground">{s.stage}</span><span className="font-mono tabular-nums">{money(s.amount)}</span></div>
                    <div className="relative mt-0.5 h-1.5 rounded-full bg-line/10">
                      <span className="absolute inset-y-0 left-0 rounded-full bg-sky-400/40" style={{ width: `${(s.amount / max) * 100}%` }} />
                      <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(s.weighted / max) * 100}%`, background: C.weighted }} />
                    </div>
                  </li>
                ))}</ul>
              </div>
            );
          })}</div>
        </Panel>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Bookings by product line" sub="Won this year, from the deals' product lines"><Bars rows={h.bookings_by_family} labelKey="family" /></Panel>
        {h.bookings_by_region?.length > 0
          ? <Panel title="Bookings by region" sub="Won this year"><Bars rows={h.bookings_by_region} labelKey="region" color={C.open} /></Panel>
          : <Panel title="Leaderboard" sub="Won in the period"><Bars rows={h.leaderboard} labelKey="owner" color={C.best} /></Panel>}
      </div>
      <Panel title="How the weighted pipeline moved" sub={h.movement?.scope || "Open deals due by the end of the period"}><Waterfall data={h.movement} /></Panel>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Top 10 open deals" sub="With what puts them at risk">
          <DealRows deals={h.top_deals} stages={stages} empty="No open deals." />
        </Panel>
        {h.bookings_by_region?.length > 0 && <Panel title="Leaderboard" sub="Won in the period"><Bars rows={h.leaderboard} labelKey="owner" color={C.best} /></Panel>}
        {h.customer_health && (
          <Panel title="Customer health" sub="Customers with deals you can see">
            <div className="grid grid-cols-3 gap-3 text-center">
              {[["at_risk", "At risk", "text-red-300"], ["watch", "Watch", "text-amber-300"], ["healthy", "Healthy", "text-emerald-300"]].map(([k, l, tone]) => (
                <div key={k} className="rounded-xl border border-line/10 p-3"><p className={cn("font-display text-2xl", tone)}>{h.customer_health.counts?.[k] || 0}</p><p className="text-xs text-muted-foreground">{l}</p></div>
              ))}
            </div>
            {h.customer_health.renewals_90d?.length > 0 && (
              <>
                <p className="mb-1 mt-4 text-xs text-muted-foreground">Renewals in the next 90 days</p>
                <ul className="space-y-1 text-sm">{h.customer_health.renewals_90d.slice(0, 6).map((r) => (
                  <li key={r.id}><Link to={`/admin/crm/accounts/${r.id}`} className="flex justify-between gap-2 hover:underline"><span className="truncate">{r.name}</span><span className="text-xs text-muted-foreground">{fmtDate(r.next_renewal)}</span></Link></li>
                ))}</ul>
              </>
            )}
          </Panel>
        )}
      </div>
    </div>
  );
};

// --- Page -------------------------------------------------------------------------------------------------------------

export default function CrmHome() {
  const { user } = useAdmin();
  const crm = useCrm();
  const { meta, pipelines, pipeline, pipelineFilter, period, range, nonce } = crm;
  const [params, setParams] = useSearchParams();
  const [h, setH] = useState(null);
  const [tick, setTick] = useState(0);
  const legacy = params.get("tab");
  const scope = meta?.scope?.scope;
  const top = scope === "all" ? "leader" : scope === "team" ? "manager" : "rep";
  const allowed = PERSONAS.filter((p) => (top === "leader" ? true : top === "manager" ? p.key !== "leader" : p.key === "rep"));
  const asked = params.get("persona");
  const persona = allowed.some((p) => p.key === asked) ? asked : top;
  const stages = useMemo(() => stagesOf(pipelines, pipeline === "all" ? "commercial" : pipeline), [pipelines, pipeline]);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (legacy || !meta) return;
    let live = true;
    setH(null);
    fetchCrmHome({ persona, period, pipeline: pipeline === "all" ? undefined : pipeline })
      .then(async (server) => {
        if (server) {
          // The server's signals (with ids) when /home doesn't carry them.
          if (!server.deals_that_need_you) {
            const s = await fetchCrmSignals({ status: "open", mine: persona === "rep" ? "true" : undefined, limit: 12 }).catch(() => null);
            if (s) server.deals_that_need_you = s.signals;
          }
          return server;
        }
        return buildHome({ persona, range, pipelineFilter, meta, user });
      })
      .then((x) => live && setH(x))
      .catch((e) => { if (live) { toast.error(formatApiError(e)); setH({ persona, error: true }); } });
    return () => { live = false; };
  }, [persona, period, pipeline, meta, nonce, tick, legacy]); // eslint-disable-line react-hooks/exhaustive-deps

  if (legacy) {
    const rest = new URLSearchParams(params);
    rest.delete("tab");
    if (rest.get("owner")) { rest.set("owners", rest.get("owner")); rest.delete("owner"); }
    const to = LEGACY_TABS[legacy] || "/admin/crm";
    return <Navigate to={`${to}${rest.toString() ? `${to.includes("?") ? "&" : "?"}${rest}` : ""}`} replace />;
  }
  const first = (user?.name || "").split(" ")[0];
  return (
    <div data-testid="crm-home">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-medium tracking-tight">{greet()}{first ? `, ${first}` : ""}</h2>
          <p className="mt-1 min-h-[20px] text-sm text-muted-foreground" data-testid="crm-day-line">{dayLine(h, persona)}</p>
        </div>
        {allowed.length > 1 && (
          <Segmented layoutId="crm-persona" value={persona} onChange={(p) => { const n = new URLSearchParams(params); if (p === top) n.delete("persona"); else n.set("persona", p); setParams(n, { replace: true }); }}
            options={allowed} label="View" testIdPrefix="crm-persona" />
        )}
      </div>
      {!h ? <div className="grid h-60 place-items-center text-muted-foreground"><AlarmClock className="h-5 w-5 animate-pulse" /></div> : h.error ? (
        <EmptyState title="Couldn't load the CRM home" body="Try again in a moment." action={{ label: "Try again", onClick: reload }} />
      ) : (
        <motion.div key={`${persona}:${period}:${pipeline}`} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="space-y-6">
          {persona !== "leader" && <PaceHeader h={h} title={persona === "rep" ? "My quarter" : "Team quota"} />}
          {persona === "rep" && <RepView h={h} stages={stages} reload={reload} />}
          {persona === "manager" && <ManagerView h={h} stages={stages} reload={reload} />}
          {persona === "leader" && <LeaderView h={h} stages={stages} pipelines={pipelines} />}
          {h.quality && <QualityNote quality={h.quality} testId="crm-home-quality" />}
          {h.fallback && <p className="text-xs text-muted-foreground"><Sparkles className="mr-1 inline h-3 w-3" />Tasks, stage conversion and customer health appear here once the CRM work features are on.</p>}
        </motion.div>
      )}
    </div>
  );
}
