import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronDown, Download, FileSpreadsheet, Loader2, Play, RefreshCw, Search, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { exportRadarWorkbook, fetchRadarAccount, fetchRadarAccounts, fetchRadarMeta, fetchRadarReps, fetchRadarSummary, fetchResearchQueue, formatApiError, markRadarSeen, runRadar } from "@/lib/adminApi";
import { buildBrief, saveBrief } from "@/lib/radarBrief";
import { Badge, Panel, ago, fmtDate, selectCls, useCan, useLiveRefresh } from "@/components/admin/kit";
import { BASIS_LABELS, DiveBadge, FreshTag, RepRule, SEGMENT_LABELS, SegmentBadge, SIGNAL_LABELS, Sparkline, STATUS_LABELS, StrengthBadge, STRENGTHS } from "@/components/admin/radarKit";
import { GRADES, GradeDot, RadarFan, leadReason, topSlices } from "@/components/admin/RadarFan";
import { Stage, StageHead } from "@/components/admin/Stage";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AccountDrawer } from "@/components/admin/AccountDrawer";
import { RadarSetup } from "@/components/admin/RadarSetup";
import { TerritoryAtlas } from "@/components/admin/TerritoryAtlas";
import { FoundThrough, GRADE_HELP, MaybeInCrm, SCOPE_HINT, ScopeSwitch, WhyNowLine } from "@/components/admin/ProspectKit";
import { LookalikePanel, LooksLikeBadge, RadarHealthPanel } from "@/components/admin/LookalikeKit";
import { CountUp, Rise } from "@/components/admin/motion";
import { AccuracyPanel, StageChip } from "@/components/admin/RadarIntel";

const PAGE = 40;
const under = "underline decoration-line/40 underline-offset-4 text-foreground transition-colors hover:decoration-current [@media(pointer:coarse)]:min-h-[44px]";
const COLS = "grid gap-x-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1.7fr)_minmax(0,0.9fr)_44px_56px_60px_minmax(0,1fr)]";
const FILTERS = ["q", "competitor", "strength", "segment", "country", "state", "territory", "owner", "status", "line", "ready_only", "industry", "verified_only", "stage", "crm", "hypothesis", "grade", "found_by", "looks_like", "pick"];
const BATCH = 500; // accounts loaded at a time; "Show more" loads the next ones
// Lists opened from a number on another page (solix-backend radar_lists.py): each holds exactly the accounts that number counted.
const PICKS = {
  needs_routing: ["Accounts needing routing", "No rule places them, the CRM has no owner for them and nobody chose one. Accounts excluded from outreach are left out."],
  owner_check: ["Owner in another territory", "The CRM owner works a different territory from where the account is. Open one to see why, then keep the owner or change it."],
  strong_unowned: ["Strong, unassigned", "Strong accounts with no owner, not excluded from outreach."],
  sizes_to_check: ["Sizes to confirm", "Accounts whose company size rests on one unconfirmed source, or on sources that disagree."],
  signal: ["Accounts with a signal", "Every account with at least one signal."],
  above_floor: ["Accounts above the score floor", "High enough for outreach, and not excluded."],
  held: ["Accounts held under the score floor", "They have a signal, but score under the floor set in Outbound."],
  waiting: ["Strong accounts waiting", "Strong for more than 24 hours and not in outreach yet."],
  outcomes: ["Accounts with an outcome", "Replied, met, in a deal, won, lost or not a fit. Learning uses these."],
  brief_approved: ["Approved deep dives", "Every account whose deep dive a person approved, whatever its score."],
  brief_ready: ["Good deep dives waiting for review", "They score 6 or more. Approve one and its account becomes Ready."],
  contacted: ["Contacted or further", "We emailed them, or they got further than that. A deal imported from the CRM doesn't count as contact."],
  replied: ["Replied or further", "They answered us, or got further than that. A deal imported from the CRM doesn't count as a reply."],
  meeting_booked: ["Meeting booked or further", "A meeting is booked, or they got further than that. A deal imported from the CRM doesn't count as a meeting."],
  opportunity: ["Opportunity or won", "An open or won deal, whether it began here or in the CRM."],
  won: ["Won", "Won deals, whether they began here or in the CRM."],
};
const MORE_FILTERS = ["country", "state", "territory", "status", "stage", "crm", "looks_like"]; // behind "More filters"
const TABS = [
  ["all", "All accounts"], ["new", "New for you"], ["todo", "To do"], ["territory", "Territories"], ["reps", "Reps"], ["ready", "Ready"], ["dives", "Deep dives"], ["review", "Review"],
  ["jobs", "Competitor jobs"], ["problems", "Projects & problems"], ["dns", "DNS"], ["news", "Filings & news"], ["tenders", "Tenders"], ["website", "Website intent"], ["intent", "Researching"],
  ["surge", "Surging"], ["lookalikes", "Lookalikes"], ["excluded", "Excluded"], ["accuracy", "Data accuracy"], ["health", "Health"], ["setup", "Setup"],
];
// Work lists Leadership doesn't need (the access grid gives them Radar to read, as a summary).
const WORK_TABS = ["new", "todo", "review", "territory", "reps", "accuracy", "excluded"];
const TAB_HINT = {
  all: "Best first. Open an account to see every signal, the deep dive, contacts and history.",
  new: "Accounts you haven't opened yet, plus ones with new signals since you last looked. Opening an account or downloading its brief marks it seen.",
  todo: "Accounts with a next step waiting: book the meeting, assign an owner, review a deep dive, act on a surge, add people, start outreach, or request or refresh a deep dive.",
  ready: "Approved deep dives scoring 6 or more, with no exclusion. These are the ones to work today.",
  dns: "Public DNS records that name a competitor's product. They show the company uses that product. They don't show that anyone visited a website.",
  dives: "Accounts with a Master Prospector deep dive, highest score first.",
  jobs: "Postings that name a competitor product. Hiring someone to run the tool means it's installed, and often painful.",
  problems: "Postings that show a project under way (a new ERP, a mainframe exit) or archiving and retention work, with no competitor named.",
  surge: "Three or more new signals in the last seven days.",
  lookalikes: "Accounts that look like your customers (compared every day), or like the ones that replied or met you (every Monday).",
  excluded: "Existing customers, accounts in a live deal, or excluded by hand. They stay visible but never get automated outreach.",
  website: "Accounts whose people are on the website: leads matched by email domain, and organisations identified from consenting visitors' networks (with any competitor they read about).",
  intent: "Companies researching a competitor or the problem, from intent data you import (G2 Buyer Intent, Bombora, TrustRadius, 6sense…) in Setup.",
};

/** Where the account stands in the CRM, so prospecting starts from what sales already knows. */
function CrmTag({ crm }) {
  if (!crm) return null;
  const [label, cls, tip] = crm.open_deal_count
    ? ["Open deal", "text-sky-200", `${crm.open_deal || "Open deal"}${crm.open_stage ? ` · ${crm.open_stage}` : ""}`]
    : crm.customer
      ? ["Customer", "text-emerald-200", `Won ${crm.won_deal_count || 0} deal(s) in the CRM`]
      : ["lost", "no_opp"].includes(crm.last_closed_group)
        ? ["Win back", "text-amber-200", `Last deal closed ${crm.last_closed_group === "lost" ? "lost" : "with no opportunity"}${crm.last_closed_on ? ` on ${crm.last_closed_on}` : ""}`]
        : ["In CRM", "text-muted-foreground", "Account in the CRM"];
  return <Badge className={cls} title={tip} testId="radar-crm-tag">{label}</Badge>;
}

/** One account in the list: who, why now, how good, and what to do next. */
const AccountRow = ({ a, i, tab, onOpen }) => {
  const p = a.prospect;
  return (
    <li className="mh-rise border-t border-line/10 first:border-0 lg:first:border-t" style={{ "--i": Math.min(i, 12) }}>
      <button type="button" onClick={() => onOpen(a.id)} className={cn(COLS, "group -mx-2 w-[calc(100%+1rem)] gap-y-1.5 rounded-lg px-2 py-3 text-left transition-colors hover:bg-line/[0.04] lg:items-start")}>
        <span className="min-w-0">
          <span className="flex items-center gap-2"><span className="truncate font-medium transition-colors group-hover:text-primary-ink">{a.name}</span><FreshTag fresh={a.fresh} /></span>
          <span className={cn("block truncate text-sm", a.owner ? "text-muted-foreground" : "text-amber-300")}>{a.owner_name || "Unassigned"}{a.route_conflict ? ", owner in another territory" : a.route_basis === "needs_routing" && !["manual", "digiprise"].includes(a.owner_basis) ? ", needs routing" : a.owner_basis && a.owner_basis !== "manual" ? (BASIS_LABELS[a.owner_basis] ? `, ${BASIS_LABELS[a.owner_basis]}` : "") : ""}</span>
          <span className="mt-1.5 flex flex-wrap gap-1"><SegmentBadge segment={a.segment} employees={a.employees} status={a.size_status} flags={a.size_flags} /><CrmTag crm={a.crm} /><MaybeInCrm match={a.maybe_in_crm} /><LooksLikeBadge twins={a.twins} /></span>
        </span>
        <span className="min-w-0">
          <WhyNowLine prospect={p} />
          <span className="flex flex-wrap gap-x-3 text-[13px] text-muted-foreground">
            {(a.signal_types || []).map((t) => <span key={t}>{SIGNAL_LABELS[t] || t}</span>)}
            {(a.competitors || []).length > 0 && <span className="text-red-300">{a.competitors.join(", ")}</span>}
          </span>
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm lg:block">
          <span className="flex items-center gap-2" title={GRADE_HELP}><GradeDot grade={p?.grade} />{p ? `${p.grade}, ${GRADES.find(([g]) => g.includes(p.grade))?.[1]}` : "No recent event"}</span>
          <span className="flex flex-wrap items-center gap-1 lg:mt-1.5"><StrengthBadge strength={a.strength} /><DiveBadge score={a.research_score} verdictClass={a.verdict_class} />{a.surge && <span className="text-[13px] text-red-300">Surging</span>}</span>
        </span>
        <span className="hidden text-right tabular-nums lg:block">{p?.fit ?? "—"}</span>
        <span className="hidden text-right tabular-nums lg:block">{p?.timing ?? "—"}</span>
        <span className="hidden text-right tabular-nums lg:block">{a.signal_count || 0}</span>
        <span className="text-sm tabular-nums text-muted-foreground lg:hidden">{p ? `Fit ${p.fit}, Timing ${p.timing}, ` : ""}{a.signal_count || 0} signal{a.signal_count === 1 ? "" : "s"}</span>
        <span className="min-w-0 text-sm lg:pl-3">
          <span className="block" title={a.next_action?.why}>{a.next_action?.label || <span className="text-muted-foreground">Nothing waiting</span>}</span>
          <span className="block truncate text-[13px] text-muted-foreground" title={a.latest_signal_at ? `Latest signal ${fmtDate(a.latest_signal_at)}` : undefined}>{STATUS_LABELS[a.status] || a.status}, score {Math.round(a.score || 0)}{a.latest_signal_at && `, ${new Date(a.latest_signal_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`}</span>
          <span className="mt-1 flex flex-wrap gap-1"><StageChip journey={a.journey} />
            {a.crm?.match?.level === "check" && <span className="text-[13px] text-amber-200" title={`${a.crm.match.why}. An admin can settle it under Health.`}>Check the CRM match</span>}
            {tab === "lookalikes" && a.lookalike && <span className="text-[13px] text-violet-200">{a.lookalike.score}% lookalike</span>}</span>
        </span>
      </button>
    </li>
  );
};

export default function AdminRadar() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const [meta, setMeta] = useState(null);
  const [summary, setSummary] = useState(null);
  const [data, setData] = useState({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [limit, setLimit] = useState(PAGE);
  const batches = useRef(1); // how many batches of the list are loaded
  const [more, setMore] = useState(false);
  const [search, setSearch] = useState(params.get("q") || "");
  const [review, setReview] = useState([]);
  const [reps, setReps] = useState(null);
  const [busy, setBusy] = useState(null);
  const [moreFilters, setMoreFilters] = useState(false);
  const [other, setOther] = useState(false); // the "Other reasons" slice is open
  const otherRef = useRef(null); // its reasons to leave out, so the server lists exactly the accounts the slice counts

  // Leadership reads Radar as a summary: no work lists (WORK_TABS), unless an admin gave them more.
  const readOnly = !can("editRadar");
  const asked = params.get("tab") || "all";
  const tab = (readOnly && WORK_TABS.includes(asked)) || (["setup", "health"].includes(asked) && !can("manage")) ? "all" : asked;
  const openId = params.get("account");
  const filters = useMemo(() => Object.fromEntries(FILTERS.map((k) => [k, params.get(k) || ""]).filter(([, v]) => v)), [params]);
  const hiddenOn = MORE_FILTERS.filter((k) => filters[k]).length;
  // New prospects are the default. A link that already asks for a view or a filter shows every account, as it always did.
  const scope = params.get("scope") || (tab !== "all" || Object.keys(filters).length ? "all" : "prospects");
  const setParam = useCallback((patch) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (!next.get("scope")) next.set("scope", scope);
    Object.entries(patch).forEach(([k, v]) => (v === "" || v == null ? next.delete(k) : next.set(k, v)));
    return next;
  }), [setParams, scope]);

  useEffect(() => { fetchRadarMeta().then(setMeta).catch((e) => toast.error(formatApiError(e))); }, []);
  useEffect(() => {
    const t = setTimeout(() => (search.trim() !== (params.get("q") || "") ? setParam({ q: search.trim() }) : null), 350);
    return () => clearTimeout(t);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const listTab = ["territory", "reps", "setup", "review", "accuracy", "health"].includes(tab) ? "all" : tab;
      const otherThan = other ? otherRef.current : null;
      const ask = (page) => fetchRadarAccounts({ ...filters, ...(otherThan ? { other_than: otherThan } : {}), scope: scope === "all" ? "" : scope, tab: listTab, page, page_size: BATCH, sort: tab === "dives" ? "dives" : tab === "lookalikes" ? "lookalike" : scope === "prospects" ? "priority" : "strength" }, { fresh: silent });
      const [s, ...lists] = await Promise.all([
        fetchRadarSummary({ ...filters, scope: scope === "all" ? "" : scope }, { fresh: silent }),
        ...Array.from({ length: batches.current }, (_, i) => ask(i + 1)),
      ]);
      const seen = new Set();
      const all = lists.flatMap((l) => l.items).filter((a) => !seen.has(a.id) && seen.add(a.id));
      setSummary(s);
      setData({ ...lists[0], items: all, key: JSON.stringify([scope, tab, { ...filters, grade: "" }]) + (otherThan ? ":other" : "") });
      if (tab === "review") setReview(await fetchResearchQueue("draft"));
      if (tab === "reps") setReps(await fetchRadarReps(30));
    } catch (e) {
      if (!silent) toast.error(formatApiError(e));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [filters, tab, scope, other]);
  useEffect(() => { batches.current = 1; load(); setLimit(PAGE); }, [load]);
  const showMore = async () => {
    if (limit + PAGE > data.items.length && data.items.length < data.total) {
      batches.current += 1;
      setMore(true);
      await load({ silent: true });
      setMore(false);
    }
    setLimit((l) => l + PAGE);
  };
  useLiveRefresh(() => load({ silent: true }), 30000);

  // The picture shows what the filters return before the grade filter, so grading dims dots instead of moving them.
  const NOT_LISTS = ["territory", "reps", "setup", "review", "accuracy", "health"];
  const listed = !NOT_LISTS.includes(tab) || tab === "review";
  const pictured = !NOT_LISTS.includes(tab);
  const key = JSON.stringify([scope, tab, { ...filters, grade: "" }]);
  const base = useRef({ key: "", items: [] });
  if (!filters.grade && data.key === key) base.current = { key, items: data.items, facets: data.facets, total: data.total };
  const fan = base.current.key === key ? base.current.items : data.items;
  // Counted by the server over every matching account, because only the first ones may be loaded.
  const { facets, total: fanTotal = data.total } = base.current.key === key ? base.current : data;
  const labels = useMemo(() => {
    const out = Object.fromEntries((meta?.playbook || []).map((p) => [p.key, { label: p.label, count: 0 }]));
    fan.forEach((a) => (a.prospect?.keys || []).forEach((k) => { out[k] = out[k] || { label: a.prospect.reasons?.find((r) => r.key === k)?.label || k, count: 0 }; out[k].count += 1; }));
    if (facets) Object.entries(facets.reasons).forEach(([k, n]) => { if (out[k]) out[k].count = n; });
    return out;
  }, [fan, meta, facets]);
  const topReasons = useMemo(() => topSlices(fan, facets?.lead), [fan, facets]);
  otherRef.current = topReasons.join(",");
  const count = (g) => fan.filter((a) => (["A", "B", "C"].includes(a.prospect?.grade) ? a.prospect.grade === g : g === "D-")).length;
  const grades = scope === "prospects" && summary?.discovery && !filters.hypothesis ? { A: summary.discovery.grades.A, B: summary.discovery.grades.B, C: summary.discovery.grades.C, "D-": (summary.discovery.grades.D || 0) + (summary.discovery.grades["-"] || 0) } : facets?.grades || { A: count("A"), B: count("B"), C: count("C"), "D-": count("D-") };
  const noEvent = facets?.no_event ?? fan.filter((a) => !leadReason(a)).length;
  const title = PICKS[filters.pick]?.[0];
  const countFor = (k) => (k === "all" || k === "territory" ? summary?.accounts : ["reps", "accuracy", "health", "setup"].includes(k) ? undefined : summary?.tabs?.[k]);

  const openAccount = (id) => {
    setParam({ account: id });
    markRadarSeen({ ids: [id] }).catch(() => {});
  };
  const markAll = async () => {
    await markRadarSeen({ all: true });
    toast.success("Everything marked as seen");
    load({ silent: true });
  };
  const runNow = async () => {
    setBusy("run");
    try {
      await runRadar(["collect", "enrich", "score", "research"]);
      toast.success("Radar run started. New signals appear here as they land (a few minutes).");
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setBusy(null);
    }
  };
  const repBrief = async (owner, label) => {
    const ids = data.items.filter((a) => a.owner === owner).slice(0, 60).map((a) => a.id);
    if (!ids.length) return toast.error("No accounts for this rep with the current filters.");
    setBusy(`brief:${owner}`);
    try {
      const details = [];
      for (const id of ids) details.push(await fetchRadarAccount(id));
      const strong = details.filter((d) => d.account.strength === "Strong").length;
      const blob = await buildBrief(details, { terms: meta?.highlight, summaryTitle: `${label}'s leads`, subtitle: `${details.length} accounts, ${strong} strong, ${details.filter((d) => d.account.research_id).length} with a deep dive.`, footer: `${label}'s leads` });
      saveBrief(blob, `Leads brief - ${label} - ${new Date().toISOString().slice(0, 10)}`);
      await markRadarSeen({ ids });
    } catch (e) {
      toast.error(`Couldn't build the brief: ${formatApiError(e)}`);
    } finally {
      setBusy(null);
    }
  };

  // Once the server has answered for "Other reasons" (key ends ":other"), its list is exact; until then, filter what is loaded.
  const items = useMemo(() => (other && !String(data.key).endsWith(":other") ? data.items.filter((a) => !topReasons.includes(leadReason(a)) && leadReason(a)) : data.items), [data.items, data.key, other, topReasons]);
  const trendFor = (product) => summary?.trend?.series?.find((x) => x.product === product)?.counts;
  const rep = filters.owner;
  const repName = meta?.team?.find((m) => m.email === rep)?.name || rep;
  const ownerOptions = meta?.team || [];

  const sel = (k, label, options) => (
    <select value={filters[k] || ""} onChange={(e) => setParam({ [k]: e.target.value })} className={cn(selectCls, "w-[calc(50%-4px)] sm:w-auto sm:max-w-[190px]")} aria-label={label}>
      <option value="">{label}</option>
      {options}
    </select>
  );

  return (
    <div data-testid="admin-radar-page">
      <StageHead title={(
        <span className="flex flex-wrap items-center gap-x-4 gap-y-3">Radar
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" id="radar-views" data-testid="radar-views" className="font-sans text-[15px] tracking-normal">{TABS.find(([k]) => k === tab)?.[1] || "All accounts"}{countFor(tab) !== undefined && <span className="tabular-nums text-muted-foreground">{countFor(tab)}</span>}<ChevronDown strokeWidth={1.5} /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={8} aria-label="Radar views" className="grid w-[min(92vw,600px)] gap-x-2 rounded-xl p-3 sm:grid-cols-3">
              {TABS.filter(([k]) => (!["setup", "health"].includes(k) || can("manage")) && !(readOnly && WORK_TABS.includes(k))).map(([k, label]) => (
                <DropdownMenuItem key={k} onSelect={() => setParam({ tab: k === "all" ? "" : k })} aria-current={tab === k ? "page" : undefined} data-testid={`radar-view-${k}`}
                  className={cn("flex min-h-[36px] cursor-pointer justify-between gap-3 rounded-lg px-3 text-sm [@media(pointer:coarse)]:min-h-[44px]", tab === k && "bg-line/10 font-medium")}>
                  {label}{countFor(k) !== undefined && <span className={cn("tabular-nums", k === "new" && countFor(k) > 0 ? "text-sky-300" : "text-muted-foreground")}>{countFor(k)}</span>}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      )} actions={<>
          {can("manage") && <Button variant="outline" size="sm" onClick={runNow} disabled={busy === "run"}>{busy === "run" ? <Loader2 className="animate-spin" /> : <Play />} Run now</Button>}
          {can("manage") && <Button variant="outline" size="sm" data-testid="radar-setup-button" onClick={() => setParam({ tab: "setup" })}><SlidersHorizontal /> Setup</Button>}
          <Button variant="outline" size="sm" onClick={() => exportRadarWorkbook(rep).catch((e) => toast.error(formatApiError(e)))}><FileSpreadsheet /> Excel</Button>
          <Button variant="outline" size="sm" onClick={() => load()}><RefreshCw className={cn(loading && "motion-safe:animate-spin")} /> Refresh</Button>
        </>} />

      {pictured && (
        <Stage order={5}>
          <ScopeSwitch scope={scope} onChange={(k) => { setOther(false); setParam({ scope: k, hypothesis: "" }); }} discovery={summary?.discovery} />
          <p className="mt-2 text-sm text-muted-foreground" data-testid="radar-scope-hint">
            {SCOPE_HINT[scope] || "Every CRM account Radar follows"}.{summary?.last_run && <> Last run {ago(summary.last_run.started_at)} ({summary.last_run.status}).</>}
            {summary?.discovery?.not_tracked > 0 && scope !== "prospects" && scope !== "aside" && <> Another {summary.discovery.not_tracked.toLocaleString()} CRM accounts aren't followed by Radar.
              {" "}<Link to="/admin/crm/accounts" className="text-foreground underline underline-offset-4">See the CRM's accounts</Link>{can("manage") && <> or <Link to="/admin/crm/data?queue=imports" className="text-foreground underline underline-offset-4">choose which ones Radar follows</Link></>}.</>}
          </p>
        </Stage>
      )}
      {pictured && (
        <Stage order={10} testId="radar-picture">
          {summary || data.items.length ? (
            <RadarFan accounts={fan} leads={facets?.lead} labels={labels} zoom={other ? "other" : filters.hypothesis || null} grade={filters.grade} counts={grades} total={facets?.with_reason} selected={openId} scopeKey={`${scope}:${tab}`}
              onSelect={openAccount} onGrade={(g) => setParam({ grade: filters.grade === g ? "" : g })}
              onReason={(k) => { setOther(k === "other"); setParam({ hypothesis: k === "other" ? "" : k || "" }); }} />
          ) : <div className="grid h-[420px] place-items-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>}
          {fan.length < fanTotal && <p className="mt-4 text-center text-sm text-muted-foreground" data-testid="radar-partial">The picture draws the best {fan.length.toLocaleString()} of {fanTotal.toLocaleString()} accounts. Every number counts them all, and the list below goes to the end.</p>}
          {summary && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-center text-sm text-muted-foreground" data-testid="radar-fresh">
              {noEvent > 0 && <span><button type="button" className={under} aria-pressed={filters.grade === "-"} onClick={() => setParam({ grade: filters.grade === "-" ? "" : "-" })}>{noEvent}</button> with no recent event</span>}
              <span>
                {summary.first_visit ? "First time here, so everything is marked new. Open an account or download its brief and it counts as seen."
                  : summary.fresh.new + summary.fresh.updated === 0 ? "You're caught up. No new accounts since you last looked."
                    : `${summary.fresh.new} new${summary.fresh.updated ? ` and ${summary.fresh.updated} updated` : ""} since you last looked${summary.last_visit ? `, ${ago(summary.last_visit)}` : ""}.${summary.new_today ? ` ${summary.new_today} signals arrived today.` : ""}`}
              </span>
              <span className="flex gap-4"><button type="button" className={under} onClick={() => setParam({ tab: tab === "new" ? "" : "new" })}>{tab === "new" ? "Showing only new" : "Show only new"}</button>
                <button type="button" className={under} onClick={markAll}>Mark all as seen</button></span>
            </div>
          )}
        </Stage>
      )}

      {pictured && <>
        {scope === "prospects" ? <FoundThrough discovery={summary?.discovery} filters={filters} setParam={setParam} /> : (
          <div className="mb-6 grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <Panel title="These accounts" sub={summary && [`${summary.accounts} accounts, ${summary.signals} signals`, summary.crm?.any ? `${summary.crm.any} in the CRM (${summary.crm.customer} customers, ${summary.crm.open} with an open deal, ${summary.crm.winback} to win back)` : "", summary.multi_signal ? `${summary.multi_signal} with more than one kind of signal` : "", summary.excluded ? `${summary.excluded} excluded from outreach` : ""].filter(Boolean).join(". ")}>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {[...STRENGTHS.slice(0, 3).map((s) => [`${s} accounts`, summary?.by_strength?.[s], filters.strength === s, () => setParam({ strength: filters.strength === s ? "" : s })]),
                  ["Ready for outreach", summary?.ready, tab === "ready", () => setParam({ tab: tab === "ready" ? "" : "ready" }), `of ${summary?.deep_dives ?? 0} deep dives`, `Approved deep dives scoring 6 or more, not excluded.${summary?.ready_in_review ? ` ${summary.ready_in_review} more score 6 or more and wait for review.` : ""}`],
                  ["Surging (3+ in 7 days)", summary?.surging, tab === "surge", () => setParam({ tab: tab === "surge" ? "" : "surge" })],
                  ["Unassigned", summary?.unassigned, rep === "unassigned", () => setParam({ owner: rep === "unassigned" ? "" : "unassigned" })]].map(([label, n, on, go, of, tip]) => (
                  <button key={label} type="button" aria-pressed={on} title={tip} onClick={go} className={cn("rounded-xl px-4 py-3 text-left transition-colors", on ? "bg-accent" : "bg-line/[0.04] hover:bg-line/[0.08]")}>
                    <span className="block text-sm text-muted-foreground">{label}</span>
                    <span className="font-display text-[28px] leading-9"><CountUp value={n ?? "—"} />{of && <span className="ml-1 text-sm font-normal tracking-normal text-muted-foreground">{of}</span>}</span>
                  </button>
                ))}
              </div>
            </Panel>
            <Panel title="Signals by competitor" sub={summary?.trend?.series?.length > 0 ? "Lines show new signals per week over the last 12 weeks" : undefined}>
              <ul>
                {(summary?.competitors || []).map((c, i) => {
                  const max = Math.max(1, ...summary.competitors.map((x) => x.signals));
                  const key = meta?.competitors?.find((m) => m.product === c.product)?.key;
                  return (
                    <li key={c.product}><button type="button" aria-pressed={filters.competitor === key} onClick={() => key && setParam({ competitor: filters.competitor === key ? "" : key })} className={cn("-mx-2 grid min-h-[36px] w-[calc(100%+1rem)] grid-cols-[minmax(110px,180px)_1fr_auto] items-center gap-3 rounded-lg px-2 text-left text-sm transition-colors hover:bg-line/5", filters.competitor === key && "bg-line/[0.07] font-medium")}>
                      <span className="truncate">{c.product}</span>
                      <span className="mh-grow-x h-3 rounded-r bg-[var(--s1)]" style={{ width: `${(c.signals / max) * 100}%`, "--i": i }} />
                      <span className="flex items-center justify-end gap-2 tabular-nums">{trendFor(c.product) && <Sparkline counts={trendFor(c.product)} className="hidden text-muted-foreground sm:block" />}{c.signals}</span>
                    </button></li>
                  );
                })}
                {summary && !summary.competitors.length && <li className="text-sm text-muted-foreground">Nothing to show for these filters.</li>}
              </ul>
            </Panel>
          </div>
        )}
      </>}

      {listed && <>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <h2 className="font-display text-xl">{other ? "Other reasons" : title ? title : filters.hypothesis ? labels[filters.hypothesis]?.label || "Accounts" : filters.grade ? GRADES.find(([g]) => g === filters.grade)?.[1] || "Accounts" : TABS.find(([k]) => k === tab)?.[1]}
            <span className="ml-3 text-[15px] font-normal tracking-normal text-muted-foreground tabular-nums">{["territory", "reps"].includes(tab) ? "" : tab === "review" ? review.length : items.length < data.total ? `${items.length} of ${data.total}` : items.length}</span></h2>
          <div className="flex flex-wrap items-center gap-3" data-testid="radar-repbar">
            <span className="hidden text-sm text-muted-foreground sm:block">{rep ? `Showing ${repName}'s accounts and territory${meta?.rep_patch?.[repName] ? ` (${meta.rep_patch[repName]})` : ""}` : "Pick your rep to see only your accounts and territory"}</span>
            <select value={rep || ""} onChange={(e) => setParam({ owner: e.target.value })} className={selectCls} aria-label="Rep">
              <option value="">All reps</option>
              <option value="unassigned">Unassigned</option>
              {ownerOptions.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}
            </select>
            {rep && rep !== "unassigned" && (
              <Button size="sm" variant="outline" disabled={busy === `brief:${rep}`} onClick={() => repBrief(rep, repName)}>
                {busy === `brief:${rep}` ? <Loader2 className="animate-spin" /> : <Download />} {data.total > 60 ? `Download ${String(repName).split(" ")[0]}'s top 60 leads in one brief` : `Download all ${items.length} of ${String(repName).split(" ")[0]}'s leads in one brief`}
              </Button>
            )}
          </div>
        </div>
      {title && (
        <p className="mt-2 flex flex-wrap items-baseline gap-x-3 text-sm text-muted-foreground" data-testid="radar-pick">{PICKS[filters.pick][1]}
          <button type="button" className={under} onClick={() => setParam({ pick: "" })}>Show every account</button></p>
      )}
      {/* Filters */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full min-w-[200px] sm:w-auto sm:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search company, job title, person, place, competitor, rep…" className="bg-card pl-9" data-testid="radar-search" />
        </div>
        {sel("competitor", "All competitors", meta?.competitors?.map((c) => <option key={c.key} value={c.key}>{c.product}</option>))}
        {sel("strength", "All strengths", STRENGTHS.map((s) => <option key={s} value={s}>{s}</option>))}
        {sel("segment", "All sizes", [["target", "Mid-market and enterprise"], ...Object.entries(SEGMENT_LABELS), ["unknown", "Size unknown or unverified"]].map(([k, v]) => <option key={k} value={k}>{v}{summary?.by_segment?.[k] != null ? ` (${summary.by_segment[k]})` : ""}</option>))}
        {sel("industry", "All industries", meta?.industries?.map((i) => <option key={i.key} value={i.key}>{i.label}</option>))}
        {sel("grade", "All grades", [["AB", "Grades A and B"], ["A", "Grade A"], ["B", "Grade B"], ["C", "Grade C"], ["D", "Grade D"], ["-", "No recent event"], ["D-", "Weak or no recent event"]].map(([k, v]) => <option key={k} value={k}>{v}</option>))}
        {sel("hypothesis", "Any reason", meta?.playbook?.map((p) => <option key={p.key} value={p.key}>{p.label}</option>))}
        <Button size="sm" variant="outline" aria-expanded={moreFilters} onClick={() => setMoreFilters((v) => !v)} data-testid="radar-more-filters"><SlidersHorizontal /> {moreFilters ? "Fewer filters" : "More filters"}{hiddenOn > 0 && !moreFilters && ` (${hiddenOn} on)`}</Button>
        {filters.found_by && <Button size="sm" variant="outline" onClick={() => setParam({ found_by: "" })}>{meta?.found_by?.[filters.found_by] || filters.found_by} ×</Button>}
        <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-line/15 bg-card px-3 text-sm [@media(pointer:coarse)]:h-11" title="Only accounts whose industry, HQ country, website and size are all verified">
          <input type="checkbox" className="h-4 w-4 accent-[var(--s1)]" checked={filters.verified_only === "true"} onChange={(e) => setParam({ verified_only: e.target.checked ? "true" : "" })} /> Verified data only
        </label>
        {Object.keys(filters).length > 0 && <Button size="sm" variant="ghost" onClick={() => { setSearch(""); setParams(new URLSearchParams({ scope, ...(tab !== "all" ? { tab } : {}) })); }}>Clear filters</Button>}
        {moreFilters && (
          <Rise className="flex w-full flex-wrap items-center gap-2 border-t border-line/10 pt-3">
            {sel("country", "All countries", meta?.countries?.map((c) => <option key={c} value={c}>{c}</option>))}
            {sel("state", "All states", meta?.states?.map((s) => <option key={s} value={s}>{s}</option>))}
            {sel("territory", "All territories", meta?.territories?.map((t) => <option key={t} value={t}>{t}</option>))}
            {sel("status", "All statuses", Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>))}
            {sel("stage", "All buying stages", meta?.stages?.map((s) => <option key={s.key} value={s.key}>{s.label}</option>))}
            {sel("crm", "Any CRM status", meta?.crm_filters?.map((f) => <option key={f.key} value={f.key}>{f.label}{summary?.crm?.[f.key] != null ? ` (${summary.crm[f.key]})` : ""}</option>))}
            {sel("looks_like", "Any past match", [["customers", "Like your customers"], ["lost", "Like accounts you lost"]].map(([k, v]) => <option key={k} value={k}>{v}</option>))}
          </Rise>
        )}
      </div>
      </>}

      <div className={pictured ? "mt-3" : undefined}>
        {tab === "setup" ? <RadarSetup meta={meta} onChanged={() => load({ silent: true })} />
          : tab === "accuracy" ? <AccuracyPanel onOpen={openAccount} />
          : tab === "health" ? <RadarHealthPanel />
          : tab === "territory" ? (
            <div className="space-y-5">
              <TerritoryAtlas onPickOwner={(owner) => setParam({ owner, tab: "" })} />
              <h3 className="pt-2 font-display text-lg text-foreground">Accounts by territory</h3>
              {summary?.territories?.map((t) => (
                <Panel key={t.territory} title={t.territory} sub={`${t.accounts} accounts, ${t.strong} strong`}>
                  <ul className="divide-y divide-line/10">
                    {t.reps.map((r) => (
                      <li key={r.rep} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                        <button type="button" className="text-left hover:text-teal" onClick={() => r.owner && setParam({ owner: r.owner, tab: "" })}>{r.rep}</button>
                        <span className="flex items-center gap-3 text-xs text-muted-foreground">{r.accounts} accounts, {r.strong} strong
                          {r.owner && <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={busy === `brief:${r.owner}`} onClick={() => repBrief(r.owner, r.rep)}>{busy === `brief:${r.owner}` ? <Loader2 className="animate-spin" /> : <Download />} Brief</Button>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Panel>
              ))}
            </div>
          ) : tab === "reps" ? (
            <RepScorecard rows={reps} patch={meta?.rep_patch} onPick={(owner) => setParam({ owner, tab: "" })} />
          ) : tab === "review" ? (
            <Panel title={`Deep dives waiting for review${review.length ? `: ${review.length.toLocaleString()}` : ""}`} sub="Highest score first. Drafts never mark an account ready. Open one, check the sources, then approve, edit or reject.">
              {review.length ? (
                <ul className="divide-y divide-line/10">
                  {review.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => openAccount(r.company_id)}>
                        <span className="font-medium">{r.company}</span> <span className="text-muted-foreground">· score {r.score}/10 · {r.verdict} · {r.provider === "rules" ? "rules-based" : r.model}</span>
                        {(r.checks || []).some((c) => c.level === "block") && <span className="ml-2 text-xs text-red-300">needs fixes</span>}
                      </button>
                      <span className="text-xs text-muted-foreground">{fmtDate(r.created_at)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted-foreground">Nothing waiting. New drafts appear after each run or when someone requests a deep dive.</p>}
            </Panel>
          ) : (
            <>
              {tab === "lookalikes" && <div className="mb-6"><LookalikePanel looksLike={filters.looks_like} setParam={setParam} onOpen={openAccount} /></div>}
              {TAB_HINT[tab] && <p className="mb-3 text-sm text-muted-foreground">{TAB_HINT[tab]}</p>}
              {loading ? <div className="grid place-items-center py-16"><Loader2 className="h-6 w-6 animate-spin text-primary-ink" /></div>
                : items.length === 0 ? <p className="rounded-2xl bg-card p-6 text-muted-foreground">{tab === "new" ? "You're caught up. Nothing new since you last looked." : scope === "prospects" && !Object.keys(filters).length ? "No new prospects here yet. They arrive with the daily run." : "No accounts match these filters."}</p>
                  : (
                    <div className="rounded-2xl bg-card px-4 pb-2 pt-1 shadow-[0_1px_2px_rgb(16_28_48/0.06)] sm:px-6">
                      <div className={cn(COLS, "hidden min-h-[44px] items-center text-[13px] text-muted-foreground lg:grid")} aria-hidden="true"><span>Account</span><span>Why now</span><span>Grade</span><span className="text-right">Fit</span><span className="text-right">Timing</span><span className="text-right">Signals</span><span className="pl-3">Next</span></div>
                      <ul data-testid="radar-accounts">
                        {items.slice(0, limit).map((a, i) => <AccountRow key={a.id} a={a} i={i} tab={tab} onOpen={openAccount} />)}
                      </ul>
                    </div>
                  )}
              {(items.length > limit || items.length < data.total) && <div className="mt-3 text-center"><Button variant="outline" size="sm" disabled={more} onClick={showMore} data-testid="radar-more">{more && <Loader2 className="animate-spin" />} Show {Math.min(PAGE, data.total - Math.min(limit, items.length))} more of {data.total.toLocaleString()} accounts</Button></div>}
              <RepRule className="mt-6" />
            </>
          )}
      </div>

      <AccountDrawer id={openId} meta={meta} accounts={items} fan={fan} labels={labels} onClose={() => setParam({ account: "" })} onChanged={() => load({ silent: true })} onOpen={openAccount} />
    </div>
  );
}

// Per rep: their accounts, what's hot and waiting, how far accounts got, and outbound activity (last 30 days).
function RepScorecard({ rows, patch, onPick }) {
  if (!rows) return <div className="grid place-items-center py-16"><Loader2 className="h-6 w-6 animate-spin text-primary-ink" /></div>;
  const cols = [["accounts", "Accounts"], ["strong", "Strong"], ["surging", "Surging"], ["new_7d", "New 7d"], ["to_do", "To do"], ["ready", "Ready"], ["contacted", "Contacted"],
    ["replied", "Replied"], ["meetings", "Meetings"], ["won", "Won"], ["website_leads", "Web leads"], ["sends", "Emails 30d"], ["positive_replies", "Positive 30d"]];
  return (
    <Panel title="Rep scorecard" sub="Accounts each rep owns from the Radar, what's waiting on them, and how far their accounts have got. Contacted, Replied and Meetings count what our own outreach reached; a deal imported from the CRM counts only under Won.">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm" data-testid="rep-scorecard">
          <thead className="text-left">
            <tr><th className="py-2 pr-3 font-normal">Rep</th>{cols.map(([k, l]) => <th key={k} className="px-2 py-2 text-right font-normal">{l}</th>)}</tr>
          </thead>
          <tbody>
            {rows.reps.map((r) => (
              <tr key={r.owner || "unassigned"} className="border-t border-line/5">
                <td className="min-w-[200px] py-2 pr-3">
                  <button type="button" className="text-left hover:text-teal" onClick={() => onPick(r.owner || "unassigned")}>{r.rep}</button>
                  {(patch?.[r.rep] || r.patch) && <p className="text-[11px] text-muted-foreground">{patch?.[r.rep] || r.patch}</p>}
                </td>
                {cols.map(([k]) => <td key={k} className={cn("px-2 py-2 text-right tabular-nums", k === "to_do" && r[k] > 0 && "text-amber-200", r[k] === 0 && "text-muted-foreground/60")}>{r[k]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
