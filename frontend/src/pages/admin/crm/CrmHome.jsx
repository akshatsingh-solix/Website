// CRM Home, one screen per persona: a rep's "My day", a manager's "Team" and leadership's "Overview" (GET /crm/home).
// Managers and leaders can look down a level. Until the server has /home, the same view is built from the deals,
// overview and quota endpoints (fewer sections: no tasks, stage conversion or customer health).
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlarmClock, CalendarClock, CheckCircle2, Circle, Mail, Phone, Plus, Sparkles, Video, X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createCrmActivity, createCrmTask, fetchCrmDeal, fetchCrmDeals, fetchCrmHome, fetchCrmMovement, fetchCrmOverview, fetchCrmQuotas, fetchCrmSignals,
  fetchTeam, formatApiError, patchCrmDeal, patchCrmSignal, patchCrmTask,
} from "@/lib/adminApi";
import { BarList, Delta, Figures, Panel, fmtDate, inputCls } from "@/components/admin/kit";
import { CountUp, DoneCheck, EASE, MonthBars, Segmented } from "@/components/admin/motion";
import { useChartInk } from "@/components/admin/theme";
import { useAdmin } from "@/components/admin/AdminAuth";
import { Avatar, EmptyState, PaceBar, undoToast } from "@/components/admin/ui";
import { money, num, pct } from "@/components/admin/crmKit";
import {
  LinesDialog, RiskIcons, addDays, dealPath, emailFor, fetchAllDeals, inRange, openStages, quotaTarget, stagesOf, sum, todayIso, useCrm,
} from "@/components/admin/crm/crmShared";
import { QualityNote } from "@/components/admin/crm/QualityNote";
import { Stage } from "@/components/admin/Stage";

const PERSONAS = [{ key: "leader", label: "Overview" }, { key: "manager", label: "Team" }, { key: "rep", label: "My day" }];
const C = { won: "var(--s3)", lost: "var(--t-red)", open: "var(--s1)", target: "var(--s2)" };
const LEGACY_TABS = { overview: "/admin/crm/reports", movement: "/admin/crm/reports?tab=movement", compare: "/admin/crm/reports?tab=compare",
  reports: "/admin/crm/reports?tab=saved", deals: "/admin/crm/pipeline?view=list", companies: "/admin/crm/accounts", contacts: "/admin/crm/contacts", quality: "/admin/crm/data" };
const TASK_ICON = { call: Phone, email: Mail, meeting: Video, todo: Circle };
const ago = (iso) => { const d = Math.round((Date.now() - new Date(iso)) / 86400000); return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`; };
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

/** The period on the stage: how much of the quota is won, and where it stands against the time gone. */
const PaceHeader = ({ h, title, persona }) => {
  const p = h.pace || {};
  const share = p.quota ? (p.won || 0) / p.quota : null;
  return (
    <Stage testId="crm-home-pace">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
        <div>
          <p className="text-[15px] text-muted-foreground">{title}</p>
          <p className="font-display text-[64px] leading-[68px] tracking-[-0.03em]"><CountUp value={share != null ? `${Math.round(share * 100)}%` : money(p.won)} /></p>
          <p className="text-[15px] text-muted-foreground">
            {share != null ? "of quota won" : "won in the period"}{p.days_left != null ? `, ${p.days_left} days left` : ""}{p.needed_per_week ? `, ${money(p.needed_per_week)} needed per week` : ""}
          </p>
        </div>
        <KpiRow h={h} persona={persona} />
      </div>
      {p.quota ? <PaceBar big className="mt-6" target={p.quota} won={p.won || 0} commit={p.commit || 0} best={p.best_case || 0} pace={p.elapsed_pct} format={(x) => money(x)} label="Quota" />
        : <p className="mt-5 text-sm text-muted-foreground">Commit {money(p.commit)}, best case {money(p.best_case)}. No quota set for this period. An admin sets quotas in Settings › CRM.</p>}
    </Stage>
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
      <ul className="divide-y divide-line/10" data-testid="crm-home-signals">
        <AnimatePresence initial={false}>
          {shown.map((s) => (
            <motion.li key={s.key || s.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 24 }} transition={{ duration: 0.3, ease: EASE }} className="grid gap-x-4 gap-y-3 py-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  {s.deal_id ? <Link to={dealPath(s.deal_id)} className="block truncate font-medium transition-colors hover:text-primary-ink">{s.deal_name}</Link> : <p className="truncate font-medium">{s.company_name}</p>}
                  <p className="flex min-w-0 items-center gap-2 text-sm"><i className={cn("h-2 w-2 shrink-0 rounded-full", s.kind === "opportunity" ? "bg-[var(--t-green)]" : "bg-[var(--s2)]")} aria-hidden="true" /><span className="truncate">{s.title}{s.kind === "opportunity" && " · opportunity"}</span></p>
                  <p className="truncate text-sm text-muted-foreground">{[s.reason, s.stage, showOwner && s.owner].filter(Boolean).join(", ")}</p>
                </div>
                {s.value != null && <span className="ml-auto shrink-0 tabular-nums">{money(s.value)}</span>}
                <button type="button" aria-label="Dismiss" title="Dismiss" onClick={() => dismiss(s)} className="order-last grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-line/10 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"><X className="h-4 w-4" strokeWidth={1.5} /></button>
              </div>
              {dateFor === (s.key || s.id) ? (
                <div className="flex items-center gap-2">
                  <Input type="date" className={cn(inputCls, "w-[160px]")} value={date} onChange={(e) => setDate(e.target.value)} autoFocus />
                  <Button size="sm" onClick={() => saveDate(s)} disabled={!date}>Save</Button>
                  <Button size="sm" variant="ghost" onClick={() => setDateFor(null)}>Cancel</Button>
                </div>
              ) : s.action && (
                <div className="flex flex-wrap gap-2 md:justify-end">
                  <Button size="sm" variant="outline" data-testid="crm-signal-action" onClick={() => {
                    if (s.action.type === "edit_field" && s.action.field === "close_date") { setDate(s.action.body?.close_date || addDays(todayIso(), 30)); setDateFor(s.key || s.id); return; }
                    runAction(s, { navigate, openLines, onDone: done });
                  }}>{s.action.label}</Button>
                  {s.action.alt && <Button size="sm" variant="ghost" onClick={() => runAction({ ...s, action: s.action.alt }, { navigate, openLines, onDone: done })}>{s.action.alt.label}</Button>}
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
          <p className={cn("mb-1 text-sm", k === "overdue" ? "text-red-300" : "text-muted-foreground")}>{label}</p>
          <ul className="divide-y divide-line/10"><AnimatePresence initial={false}>{ts.map((t) => {
            const I = TASK_ICON[t.type] || Circle;
            const on = ticked.has(t.id);
            return (
              <motion.li key={t.id} layout exit={{ opacity: 0, x: 24 }} transition={{ duration: 0.3, ease: EASE }} className="flex min-h-[52px] items-center gap-3 py-1.5">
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
    <ul>{deals.map((d) => {
      const i = opens.findIndex((s) => s.key === d.stage);
      return (
        <li key={d.id}><button type="button" onClick={() => openDeal(d.id)} className="-mx-2 block w-[calc(100%+1rem)] rounded-lg px-2 py-2 text-left transition-colors hover:bg-line/5">
          <span className="flex items-center justify-between gap-2"><span className="truncate">{d.name}</span><span className="shrink-0 font-mono text-xs">{money(d.amount)}</span></span>
          <span className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
            {opens.length > 0 && i >= 0 && <span className="flex gap-0.5" title={`${d.stage_label}: stage ${i + 1} of ${opens.length}`}>{opens.map((s, j) => <span key={s.key} className={cn("h-1 w-3 rounded-sm", j <= i ? "bg-[var(--s1)]" : "bg-line/15")} />)}</span>}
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
    if (s.key === "start" || s.key === "end") { run = s.amount; return { ...s, base: 0, value: s.amount, tone: C.open }; }
    const base = s.amount >= 0 ? run : run + s.amount;
    run += s.amount;
    return { ...s, base, value: Math.abs(s.amount), tone: s.amount >= 0 ? C.won : C.lost };
  });
  return (
    <div className="h-64">
      <ResponsiveContainer>
        <BarChart data={bars} margin={{ left: 8, right: 8, top: 8 }}>
          <CartesianGrid stroke={ink.grid} vertical={false} />
          <XAxis dataKey="label" tick={{ fill: ink.ink, fontSize: 12 }} tickLine={false} axisLine={false} interval={0} />
          <YAxis tickFormatter={(x) => money(x)} tick={{ fill: ink.ink, fontSize: 13 }} tickLine={false} axisLine={false} width={56} />
          <Tooltip formatter={(x, n, p) => (n === "base" ? null : [`${money(p.payload.amount, { short: false })}${p.payload.count != null ? ` · ${p.payload.count} deals` : ""}`, p.payload.label])} contentStyle={{ background: ink.ring, border: "none", borderRadius: 12 }} cursor={{ fill: ink.grid }} />
          <Bar dataKey="base" stackId="w" fill="transparent" isAnimationActive={false} />
          <Bar dataKey="value" stackId="w" radius={[4, 4, 0, 0]}>{bars.map((b) => <Cell key={b.key} fill={b.tone} />)}</Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

const Bars = ({ rows, labelKey, valueKey = "won", color }) => (rows?.length
  ? <BarList rows={rows.slice(0, 8)} labelKey={labelKey} valueKey={valueKey} color={color || "var(--s1)"} format={(x) => money(x)} />
  : <p className="text-sm text-muted-foreground">Nothing won yet this year.</p>);

// --- Persona views ----------------------------------------------------------------------------------------------------

const Trend = ({ k, invert }) => {
  const d = deltaPct(k);
  return d == null || !Number.isFinite(d) || Math.round(d) === 0 ? null : <Delta value={Math.round(d)} good={invert ? d < 0 : d > 0} title="Against the previous period" />;
};
const KpiRow = ({ h, persona }) => {
  const k = h.kpis || {};
  const won = k.won || {};
  const cards = persona === "leader" ? [
    { label: "Coverage", value: v(k.coverage) != null ? `${Number(v(k.coverage)).toFixed(1)}×` : "—", sub: "open in period over what is left to win" },
    { label: "Weighted forecast", value: money(v(k.weighted)), sub: `commit ${money(v(k.commit))}, best case ${money(v(k.best_case))}` },
    { label: "Win rate (12 months)", value: v(k.win_rate) != null ? pct(v(k.win_rate)) : "—", k: k.win_rate, sub: "by number of deals closed" },
    { label: "Average deal", value: money(v(k.avg_deal)), k: k.avg_deal, sub: `cycle ${v(k.cycle_days) != null ? `${Math.round(v(k.cycle_days))} days` : "—"}` },
  ] : [
    { label: persona === "rep" ? "My open pipeline" : "Open pipeline", value: money(v(k.open)), sub: `${num(k.open?.count)} deals, ${money(k.open?.weighted)} weighted` },
    { label: `Won · ${h.period?.label || "period"}`, value: money(won.value), k: won, sub: `${num(won.count)} deals` },
    { label: "Win rate (12 months)", value: v(k.win_rate) != null ? pct(v(k.win_rate)) : "—", k: k.win_rate, sub: "by number of deals closed" },
    { label: "Average sales cycle", value: v(k.cycle_days) != null ? `${Math.round(v(k.cycle_days))} days` : "—", k: k.cycle_days, invert: true, sub: `average deal ${money(v(k.avg_deal))}` },
  ];
  return <Figures items={cards.map((c) => ({ ...c, after: <Trend k={c.k} invert={c.invert} />, testId: `crm-kpi-${c.label.toLowerCase().replace(/[^a-z]+/g, "-")}` }))} />;
};

const RepView = ({ h, stages, reload }) => (
  <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
    <div className="space-y-6">
      <Panel title="Deals that need you" sub={h.signal_count ? `${h.signal_count} in all, biggest first` : "One click fixes most of them"}><Signals items={h.deals_that_need_you} onChanged={reload} /></Panel>
      {h.mini_board?.length > 0 && (
        <Panel title="My deals by stage" action={<Button asChild size="sm" variant="outline"><Link to="/admin/crm/pipeline?owners=">Open the board</Link></Button>}>
          <BarList rows={(() => {
            const order = Object.fromEntries(openStages(stages).map((s, i) => [s.label, i]));
            return [...h.mini_board].sort((a, b) => (order[a.stage] ?? 99) - (order[b.stage] ?? 99));
          })()} valueKey="amount" labelKey="stage" format={(x, r) => <>{money(x)} <span className="inline-block w-14 text-muted-foreground">{r.count} deal{r.count === 1 ? "" : "s"}</span></>} linkFor={() => "/admin/crm/pipeline"} />
        </Panel>
      )}
      <Panel title="Closing this month" sub={h.closing_this_month_total != null ? money(h.closing_this_month_total) : undefined}><DealRows deals={h.closing_this_month} stages={stages} empty="Nothing due to close this month." /></Panel>
    </div>
    <div className="space-y-6">
      <Panel title="Tasks" sub="Overdue, today and this week"><TaskList tasks={h.tasks} onChanged={reload} /></Panel>
      {h.hottest_contacts?.length > 0 && (
        <Panel title="Hottest contacts" sub="Replied in the last two weeks">
          <ul className="divide-y divide-line/10">{h.hottest_contacts.map((c) => (
            <li key={`${c.contact_id}${c.at}`}><Link to={`/admin/crm/contacts/${c.contact_id}`} className="group flex min-h-[60px] items-center gap-3">
              <Avatar name={c.name} size={36} className="border-0" />
              <span className="min-w-0 flex-1"><span className="block truncate font-medium transition-colors group-hover:text-primary-ink">{c.name}</span><span className="block truncate text-sm text-muted-foreground">{c.company_name}</span></span>
              <span className="shrink-0 text-sm text-muted-foreground">{ago(c.at)}</span>
            </Link></li>
          ))}</ul>
        </Panel>
      )}
      <Panel title="New for you" sub="Assigned or added in the last two weeks"><DealRows deals={h.new_for_you} stages={stages} empty="Nothing new." /></Panel>
    </div>
  </div>
);

const ManagerView = ({ h, stages, reload }) => (
  <div className="space-y-6">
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
          <Panel title="Where deals sit" sub="Open deals by stage"><Bars rows={h.where_deals_sit} labelKey="stage" valueKey="amount" /></Panel>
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
      <Stage>
        <KpiRow h={h} persona="leader" />
        <section className="mt-8">
          <h2 className="mb-4 font-display text-lg">Revenue won, last 12 months</h2>
          <MonthBars testId="crm-revenue-months" height={208} color="var(--s1)" format={(x) => money(x)} litLabel={h.period?.label || "This period"}
            lit={(r) => !!h.period?.start && r.key >= h.period.start.slice(0, 7) && r.key <= h.period.end.slice(0, 7)}
            rows={(h.revenue_12m || []).map((m) => ({ key: m.month, label: new Date(`${m.month}-15T12:00:00`).toLocaleDateString(undefined, { month: "short" }), value: m.won, target: m.target }))} />
        </section>
      </Stage>
      {b.year && (
        <div className="grid gap-6 lg:grid-cols-2">
          {[["period", `Bookings · ${h.period?.label}`, "Same period last year", b.period || {}, h.pace?.elapsed_pct, h.pace?.commit, h.pace?.best_case, "No target set for this period."],
            ["year", "Bookings this year", "Last year by now", b.year, yearGone, 0, 0, "No yearly target set."]].map(([key, title, lastLabel, x, gone, commit, best, none]) => (
            <Panel key={key} title={title} sub={x.last_year != null ? `${lastLabel} ${money(x.last_year)}` : undefined}>
              <p className="flex items-baseline gap-3"><CountUp value={money(x.won)} className="font-display text-[40px] leading-[44px] tracking-tight" />{x.quota > 0 && <span className="text-muted-foreground">{pct((x.won || 0) / x.quota)} of target</span>}</p>
              {x.quota ? <PaceBar className="mt-4" target={x.quota} won={x.won || 0} commit={commit || 0} best={best || 0} pace={gone} format={(n) => money(n)} label="Target" testId={`crm-pace-${key}`} /> : <p className="mt-2 text-sm text-muted-foreground">{none}</p>}
            </Panel>
          ))}
        </div>
      )}
      {h.pipeline_by_stage?.length > 0 && (
        <Panel title="Open pipeline by stage" sub="Each pipeline on its own; the darker bar is the weighted value">
          <div className={cn("grid gap-x-10 gap-y-6", h.pipeline_by_stage.length > 1 && "md:grid-cols-2", h.pipeline_by_stage.length > 2 && "xl:grid-cols-3")}>{h.pipeline_by_stage.map((p) => {
            const max = Math.max(1, ...p.stages.map((s) => s.amount || 0));
            return (
              <div key={p.pipeline} >
                <p className="mb-3 font-medium">{(pipelines || []).find((x) => x.key === p.pipeline)?.name || p.pipeline}<span className="ml-2 font-normal text-muted-foreground">{money(sum(p.stages, "amount"))}</span></p>
                <ul className={cn("grid gap-x-10 gap-y-3", h.pipeline_by_stage.length === 1 && "md:grid-cols-2")}>{p.stages.map((s) => (
                  <li key={s.stage} className="text-sm">
                    <div className="flex justify-between gap-2"><span className="truncate text-muted-foreground">{s.stage}</span><span className="font-mono tabular-nums">{money(s.amount)}</span></div>
                    <div className="relative mt-1 h-2.5 rounded bg-line/[0.06]">
                      <span className="absolute inset-y-0 left-0 rounded bg-line/20" style={{ width: `${(s.amount / max) * 100}%` }} />
                      <span className="mh-grow-x absolute inset-y-0 left-0 rounded" style={{ width: `${(s.weighted / max) * 100}%`, background: "var(--s1)" }} />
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
          ? <Panel title="Bookings by region" sub="Won this year"><Bars rows={h.bookings_by_region} labelKey="region" /></Panel>
          : <Panel title="Leaderboard" sub="Won in the period"><Bars rows={h.leaderboard} labelKey="owner" /></Panel>}
      </div>
      <Panel title="How the weighted pipeline moved" sub={h.movement?.scope || "Open deals due by the end of the period"}><Waterfall data={h.movement} /></Panel>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Top 10 open deals" sub="With what puts them at risk">
          <DealRows deals={h.top_deals} stages={stages} empty="No open deals." />
        </Panel>
        {h.bookings_by_region?.length > 0 && <Panel title="Leaderboard" sub="Won in the period"><Bars rows={h.leaderboard} labelKey="owner" /></Panel>}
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

  useEffect(() => { crm.setDayLine?.(h ? dayLine(h, persona) : ""); }, [h, persona]); // eslint-disable-line react-hooks/exhaustive-deps

  if (legacy) {
    const rest = new URLSearchParams(params);
    rest.delete("tab");
    if (rest.get("owner")) { rest.set("owners", rest.get("owner")); rest.delete("owner"); }
    const to = LEGACY_TABS[legacy] || "/admin/crm";
    return <Navigate to={`${to}${rest.toString() ? `${to.includes("?") ? "&" : "?"}${rest}` : ""}`} replace />;
  }
  return (
    <div data-testid="crm-home">
      {allowed.length > 1 && (
        <Stage order={5}>
          <Segmented layoutId="crm-persona" value={persona} onChange={(p) => { const n = new URLSearchParams(params); if (p === top) n.delete("persona"); else n.set("persona", p); setParams(n, { replace: true }); }}
            options={allowed} label="View" testIdPrefix="crm-persona" />
        </Stage>
      )}
      {!h ? <div className="grid h-60 place-items-center text-muted-foreground"><AlarmClock className="h-5 w-5 " /></div> : h.error ? (
        <EmptyState title="Couldn't load the CRM home" body="Try again in a moment." action={{ label: "Try again", onClick: reload }} />
      ) : (
        <motion.div key={`${persona}:${period}:${pipeline}`} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="space-y-6">
          {persona !== "leader" && <PaceHeader h={h} persona={persona} title={persona === "rep" ? "My quarter" : "Team quota"} />}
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
