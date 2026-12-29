import { lazy, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowRight, Check, Flame, Loader2, PenLine } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Stage, StageHead } from "@/components/admin/Stage";
import { Avatar } from "@/components/admin/ui";
import { toast } from "sonner";
import { fetchHome, formatApiError } from "@/lib/adminApi";
import { BarList, CHANNEL_LABELS, Figures, Panel, STAGE_LABELS, useLiveRefresh } from "@/components/admin/kit";
import { useAdmin } from "@/components/admin/AdminAuth";
import { CountUp, Segmented } from "@/components/admin/motion";
import { IntelligenceBrief } from "@/components/admin/RadarIntel";
import { DealDrawer, DealStage, money } from "@/components/admin/crmKit";
import LeadFlow from "@/components/admin/LeadFlow";

/** Pipeline from Digiprise: the person's own deals (reps) or their team's (managers). */
function CrmCard({ c }) {
  const [deal, setDeal] = useState(null);
  if (!c) return null;
  const list = c.overdue?.length ? c.overdue : c.closing;
  return (
    <Panel title={c.scope === "own" ? "My pipeline" : c.scope === "team" ? "Team pipeline" : "Pipeline"} sub="From Digiprise"
      action={<Button asChild size="sm" variant="outline"><Link to="/admin/crm">Open CRM</Link></Button>} testId="home-crm">
      <Figures items={[
        { label: "Won this quarter", value: money(c.won_quarter), sub: `${c.won_quarter_count} deals` },
        { label: "Open", value: money(c.open_amount), sub: `${c.open_count} deals` },
        { label: "Closing this quarter", value: money(c.closing_quarter), sub: `${c.closing_quarter_count} deals` },
        { label: "Overdue", value: c.overdue_count, sub: "past close date" },
      ]} />
      {list?.length > 0 && (
        <>
          <p className="mb-1 mt-6 text-sm text-muted-foreground">{c.overdue?.length ? "Overdue: update the stage or close date" : "Closing this quarter"}</p>
          <ul className="-mx-2">{list.map((d) => (
            <li key={d.id}><button type="button" onClick={() => setDeal(d.id)} className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-sm transition-colors hover:bg-line/5">
              <span className="truncate">{d.name}</span><span className="flex shrink-0 items-center gap-2"><DealStage deal={d} /><span className="font-mono text-xs">{money(d.amount)}</span></span>
            </button></li>
          ))}</ul>
        </>
      )}
      {c.moves?.length > 0 && (
        <>
          <p className="mb-1 mt-6 text-sm text-muted-foreground">Changes this week</p>
          <ul className="space-y-1 text-sm">{c.moves.map((m) => <li key={m.id} className="truncate"><span className="text-muted-foreground">{m.label}:</span> {m.deal_name}</li>)}</ul>
        </>
      )}
      <DealDrawer dealId={deal} onClose={() => setDeal(null)} />
    </Panel>
  );
}

const ExecutiveDashboard = lazy(() => import("@/pages/admin/AdminDashboard"));
const VIEWS = [
  { key: "executive", label: "Executive" },
  { key: "manager", label: "Manager" },
  { key: "rep", label: "Rep" },
  { key: "marketing", label: "Marketing" },
  { key: "compliance", label: "Compliance" },
];
const HEADLINES = {
  manager: ["Team", "Your team's coverage, pace and gaps."],
  rep: ["My day", "Your accounts, your next steps, your replies."],
  marketing: ["Marketing", "What brought people in, and what they filled in."],
  compliance: ["Compliance", "Who we must not contact, and whether sending is healthy."],
};
const rows = (obj, labels = {}) => Object.entries(obj || {}).map(([k, n]) => ({ label: labels[k] || k.replace(/[-_]/g, " "), n })).sort((a, b) => b.n - a.n);
const accountLink = (id) => `/admin/radar?account=${encodeURIComponent(id)}`;

/** The admin home: each person lands on the dashboard an admin assigned them (Settings > Access), or the one their
 *  role and seniority suggest. Admins can switch between all of them to see what each team sees. */
export default function AdminHome() {
  const { user } = useAdmin();
  const isAdmin = user?.role === "admin";
  const [view, setView] = useState(user?.dashboard || "executive");
  const [data, setData] = useState(null);

  const load = (silent) => {
    if (!silent) setData(null);
    // The executive overview is built in the browser; Home adds the CRM pipeline and lead flow to it, so a failure
    // there stays quiet rather than covering the dashboard with an error.
    return fetchHome(isAdmin ? view : undefined).then(setData).catch((e) => !silent && view !== "executive" && toast.error(formatApiError(e)));
  };
  useEffect(() => { load(); }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  useLiveRefresh(() => load(true), 60000);

  const switcher = isAdmin && (
    <Stage order={-0.5} testId="home-view-switch">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-muted-foreground">Viewing as</span>
        <Segmented options={VIEWS} value={view} onChange={setView} layoutId="home-view" label="Dashboard view" testIdPrefix="home-view" />
      </div>
    </Stage>
  );

  if (view === "executive") {
    return (
      <>
        {switcher}
        <ExecutiveDashboard>
          {(data?.data?.crm || data?.data?.lead_flow) && (
            <div className="space-y-6" data-testid="home-executive-crm">
              <CrmCard c={data.data.crm} />
              <LeadFlow flow={data.data.lead_flow} />
            </div>
          )}
          <IntelligenceBrief isAdmin={isAdmin} compact />
        </ExecutiveDashboard>
      </>
    );
  }
  const [title, sub] = HEADLINES[view] || ["Home", ""];
  const d = data?.data || {};
  return (
    <div data-testid={`home-${view}`}>
      {switcher}
      <StageHead title={title} sub={sub} />
      {!data ? (
        <div className="grid min-h-[40vh] place-items-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : (
        <>
          {view === "rep" && <RepView d={d} />}
          {view === "manager" && <ManagerView d={d} />}
          {view === "marketing" && <MarketingView d={d} />}
          {view === "compliance" && <ComplianceView d={d} />}
          {!Object.keys(d).length && <p className="text-sm text-muted-foreground">Nothing here yet: you don't have access to the areas this dashboard draws on.</p>}
        </>
      )}
    </div>
  );
}

const TINTS = [["#f3e3b8", "#5c4308"], ["#cfe4f3", "#0b4a70"], ["#f6d6cd", "#7a2c17"], ["#dcebb0", "#36430a"], ["#dfe4ec", "#33425a"], ["#e4daf6", "#49318a"]];
/** An account's initial on its own quiet colour, always the same one. */
const AccountMark = ({ name }) => {
  const [bg, ink] = TINTS[[...(name || "")].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % TINTS.length];
  return <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-sm font-medium" style={{ background: bg, color: ink }} aria-hidden="true">{(name || "?").slice(0, 1)}</span>;
};
const Score = ({ v }) => (v == null ? null : <span className="shrink-0 text-[15px] tabular-nums text-muted-foreground" title="Radar score">{Math.round(v)}</span>);

const AccountList = ({ items, empty, testId, steps }) =>
  items?.length ? (
    <ul className="divide-y divide-line/10" data-testid={testId}>
      {items.map((c, i) => (
        <li key={c.id} className="mh-rise" style={{ "--i": i }}>
          <Link to={accountLink(c.id)} className="group flex min-h-[64px] items-center gap-4 py-2">
            <AccountMark name={c.name} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium transition-colors group-hover:text-[var(--bar-hi)]">{steps ? c.next_action?.label || c.name : c.name}</span>
              <span className="block truncate text-sm text-muted-foreground">{steps ? [c.name, c.next_action?.why].filter(Boolean).join(": ") : c.next_action?.label || [c.strength, c.segment].filter(Boolean).join(", ")}</span>
            </span>
            {c.surge && !steps && <Flame className="h-4 w-4 shrink-0 text-amber-300" strokeWidth={1.5} aria-label="Surging" />}
            <Score v={c.score} />
          </Link>
        </li>
      ))}
    </ul>
  ) : (
    <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>
  );

const JOIN = { add_people: "at", book_meeting: "with", act_now: "on", start_outreach: "with" };
/** The rep's one next step, large: the strongest account with something to do. */
const DoNext = ({ items }) => {
  const [c, ...rest] = items;
  if (!c) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[20px] border border-line/20 p-6" data-testid="home-rep-todo">
        <p className="text-[15px]">No next steps waiting. Open the Radar to pick up new accounts.</p>
        <Button asChild className="mh-lime"><Link to="/admin/radar">Open the Radar</Link></Button>
      </div>
    );
  }
  return (
    <div className={cn("grid gap-6", rest.length > 0 && "xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]")}>
      <Link to={accountLink(c.id)} className="mh-lime group flex min-h-[248px] flex-col justify-between gap-8 rounded-[20px] p-6 transition-transform duration-200 hover:-translate-y-0.5 sm:p-7" data-testid="home-rep-next">
        <span>
          <span className="block text-[15px] text-[#36430a]">Do next, your strongest account</span>
          <span className="mt-2 block text-balance font-display text-[30px] leading-9 tracking-tight sm:text-[40px] sm:leading-[44px]">{c.next_action?.label} {JOIN[c.next_action?.code] || "for"} {c.name}</span>
          {c.next_action?.why && <span className="mt-3 block text-base text-[#36430a]">{c.next_action.why}</span>}
        </span>
        <span className="flex items-center justify-between gap-4">
          <span className="inline-flex h-11 items-center gap-2 rounded-lg bg-[#101c30] px-5 font-medium text-white">Open in Radar <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" strokeWidth={1.5} /></span>
          {c.score != null && <span className="text-base text-[#1b2400]">Score {Math.round(c.score)}</span>}
        </span>
      </Link>
      {rest.length > 0 && <div className="self-center"><AccountList items={rest.slice(0, 4)} steps testId="home-rep-todo" /></div>}
    </div>
  );
};

function RepView({ d }) {
  const a = d.accounts;
  const more = a?.todo?.slice(5) || [];
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {a && <Stage><DoNext items={a.todo} /></Stage>}
      <CrmCard c={d.crm} />
      <Panel title="Your numbers">
        <Figures items={[
          a && { label: "My accounts", value: a.total, testId: "home-rep-accounts", to: "/admin/radar" },
          a && { label: "Next steps waiting", value: a.todo.length },
          d.replies && { label: "Replies, 14 days", value: d.replies.length, sub: `${d.active_sequences || 0} sequences running` },
          d.leads && { label: "My leads", value: d.leads.total, to: "/admin/leads" },
        ]} />
      </Panel>
      {more.length > 0 && (
        <Panel title="After that" sub="Your accounts with a next step, strongest first">
          <AccountList items={more} steps />
        </Panel>
      )}
      {a && (
        <Panel title="Surging now" sub="Your accounts with a burst of new signals">
          <AccountList items={a.surging} empty="None of your accounts is surging right now." />
          {a.check_size > 0 && (
            <p className="mt-3 flex items-center gap-2 text-sm text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.5} /> {a.check_size} of your accounts have a company size to confirm before outreach.
            </p>
          )}
        </Panel>
      )}
      {d.replies && (
        <Panel title="Latest replies" sub="On your accounts, last 14 days">
          {d.replies.length ? (
            <ul className="divide-y divide-line/10">
              {d.replies.map((r, i) => (
                <li key={i} className="flex min-h-[56px] items-center justify-between gap-3">
                  <Link to={accountLink(r.company_id)} className="truncate font-medium transition-colors hover:text-primary-ink">{r.company_name || r.email || "Reply"}</Link>
                  <span className="shrink-0 text-muted-foreground first-letter:uppercase">{(r.label || "reply").replace(/_/g, " ")}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">No replies in the last two weeks.</p>
          )}
        </Panel>
      )}
      {d.leads && (
        <Panel title="My leads by stage" className="lg:col-span-2" action={<Button asChild size="sm" variant="outline"><Link to="/admin/leads">Leads</Link></Button>}>
          <BarList rows={rows(d.leads.by_stage, STAGE_LABELS)} valueKey="n" labelKey="label" />
        </Panel>
      )}
    </div>
  );
}

const SCORE_COLS = [["accounts", "Accounts"], ["strong", "Strong"], ["surging", "Surging"], ["ready", "Ready"], ["to_do", "To do"], ["sends", "Sends"], ["positive_replies", "Positive replies"]];
/** Every rep against the best in the team, measure by measure. A long to-do list is the only bar that warns. */
const Scorecard = ({ reps }) => {
  const top = Object.fromEntries(SCORE_COLS.map(([k]) => [k, Math.max(1, ...reps.map((r) => r[k] || 0))]));
  return (
    <div className="overflow-x-auto" data-testid="home-mgr-reps">
      <table className="w-full min-w-[820px] table-fixed text-left">
        <thead><tr><th className="w-[200px] pb-3 pr-4 text-sm">Team scorecard, last 30 days</th>{SCORE_COLS.map(([k, l]) => <th key={k} className="pb-3 pr-4 text-sm">{l}</th>)}</tr></thead>
        <tbody>
          {reps.map((r, n) => (
            <tr key={r.owner || r.rep} className="border-t border-line/15">
              <td className="py-3 pr-4">
                <span className="flex min-w-0 items-center gap-3"><Avatar name={r.rep} email={r.owner} size={36} className="border-0" />
                  {r.owner ? <Link to={`/admin/radar?owner=${encodeURIComponent(r.owner)}`} className="truncate text-base transition-colors hover:text-[var(--bar-hi)]">{r.rep}</Link> : <span className="truncate text-base">{r.rep}</span>}</span>
              </td>
              {SCORE_COLS.map(([k], i) => {
                const v = r[k] ?? 0;
                return (
                  <td key={k} className="py-3 pr-4">
                    <span className="block text-lg font-medium leading-5">{v}</span>
                    <span className="mt-2 block h-1 rounded-sm bg-line/15"><span className="mh-grow-x block h-full rounded-sm" style={{ width: `${(100 * v) / top[k]}%`, background: k === "to_do" && v >= 9 ? "var(--t-amber)" : "var(--s1)", "--i": n * 1.5 + i }} /></span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

function ManagerView({ d }) {
  const cov = d.coverage;
  return (
    <div className="space-y-6">
      {d.reps?.length > 0 && <Stage><Scorecard reps={d.reps} /></Stage>}
      {cov && (
        <Panel title="Coverage gaps">
          <Figures className="lg:!grid lg:grid-cols-5" items={[
            { label: "Strong, unassigned", value: cov.unassigned_strong, testId: "home-mgr-unassigned", to: "/admin/radar?pick=strong_unowned" },
            { label: "Need routing", value: cov.needs_routing, to: "/admin/radar?pick=needs_routing" },
            { label: "Owner in another territory", value: cov.owner_check ?? 0, to: "/admin/radar?pick=owner_check" },
            { label: "Ready, not contacted", value: cov.ready_not_contacted, to: "/admin/radar?tab=ready" },
            { label: "Sizes to confirm", value: cov.sizes_to_check, to: "/admin/radar?pick=sizes_to_check" },
          ]} />
        </Panel>
      )}
      <CrmCard c={d.crm} />
      <LeadFlow flow={d.lead_flow} />
      <div className="grid gap-6 lg:grid-cols-2">
        {d.segments && <Panel title="Accounts by segment"><BarList rows={rows(d.segments)} valueKey="n" labelKey="label" /></Panel>}
        {d.pipeline && <Panel title="Pipeline by stage"><BarList rows={rows(d.pipeline, STAGE_LABELS)} valueKey="n" labelKey="label" /></Panel>}
      </div>
      <IntelligenceBrief isAdmin={false} compact />
    </div>
  );
}

function MarketingView({ d }) {
  const forms = d.submissions && Object.values(d.submissions).reduce((a, b) => a + b, 0);
  return (
    <div className="space-y-6">
      {d.new_leads && (
        <Stage>
          <div className="grid items-end gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-14">
            <div data-testid="home-mkt-leads">
              <p className="text-muted-foreground">New leads, 30 days</p>
              <CountUp value={d.new_leads.total} className="block font-display text-[72px] leading-[76px] tracking-[-0.03em] text-[var(--bar-hi)]" />
              <p className="mt-2 text-muted-foreground"><span className="text-foreground">{d.new_leads.mqls}</span> of those qualified</p>
            </div>
            <div><p className="mb-3 text-muted-foreground">New leads by channel</p><BarList rows={rows(d.new_leads.by_channel, CHANNEL_LABELS)} valueKey="n" labelKey="label" /></div>
          </div>
        </Stage>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        {d.submissions && <Panel title="Submissions by form" sub={`${forms} form submissions`} action={<Button asChild size="sm" variant="outline"><Link to="/admin/inbox">Form inbox</Link></Button>}><BarList rows={rows(d.submissions)} valueKey="n" labelKey="label" /></Panel>}
        {d.content && <Panel title="Content" action={<Button asChild size="sm" variant="outline"><Link to="/admin/content">Manage content</Link></Button>}><Figures items={[{ label: "Published, 30 days", value: d.content.published_30d }, { label: "Drafts", value: d.content.drafts }]} /></Panel>}
      </div>
      <LeadFlow flow={d.lead_flow} />
    </div>
  );
}

const REGION = { us: "United States", eu: "European Union", uk: "United Kingdom", ca: "Canada", in: "India", apac: "Asia-Pacific", all: "All regions" };
function ComplianceView({ d }) {
  // Same thresholds as the server's deliverability guard: hold new enrollments at 1%, pause sending at 2%.
  const high = d.bounce_rate_7d != null && d.bounce_rate_7d >= 2;
  const warn = d.bounce_rate_7d != null && d.bounce_rate_7d >= 1;
  return (
    <div className="space-y-6">
      <Stage>
        <h2 className="text-lg">Legitimate interest assessments</h2>
        <p className="text-sm text-muted-foreground">Outbound needs a signed LIA for each region it sends to</p>
        {d.lias?.length ? (
          <ul className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {d.lias.map((l, i) => (
              <li key={i} className={cn("mh-rise flex min-h-[132px] flex-col justify-between rounded-2xl p-5", l.signed ? "bg-white/[0.08]" : "border border-line/20 text-muted-foreground")} style={{ "--i": i }}>
                <span className="flex items-start justify-between gap-3">
                  <span className="text-2xl leading-8">{REGION[String(l.region || "all").toLowerCase()] || l.region}</span>
                  {l.signed && <Check className="mt-1 h-5 w-5 shrink-0 text-[var(--bar-hi)]" strokeWidth={2} aria-hidden="true" />}
                </span>
                {l.signed ? <span className="text-sm">Signed {String(l.signed_at || "").slice(0, 10)}</span>
                  : <Link to="/admin/outbound?tab=compliance" className="inline-flex items-center gap-2 text-sm text-foreground hover:underline"><PenLine className="h-4 w-4" strokeWidth={1.5} /> Not signed</Link>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 rounded-2xl border border-line/20 p-5 text-sm">No LIA on file yet. <Link to="/admin/outbound?tab=compliance" className="underline">Sign one in Outbound</Link> before sending.</p>
        )}
      </Stage>
      <Panel title="Sending health">
        <Figures className="lg:!grid lg:grid-cols-4" items={[
          { label: "Suppressed", value: d.suppressed ?? 0, testId: "home-comp-suppressed" },
          { label: "Erasures, 30 days", value: d.erasures_30d ?? 0 },
          { label: "Sends, 7 days", value: d.sends_7d ?? 0 },
          { label: "Bounce rate, 7 days", value: d.bounce_rate_7d == null ? "–" : `${d.bounce_rate_7d}%`, tone: high ? "text-red-300" : warn ? "text-amber-300" : undefined, sub: high ? "2% or more: sending pauses" : warn ? "1% or more: new enrollments on hold" : "Healthy" },
        ]} />
      </Panel>
    </div>
  );
}
