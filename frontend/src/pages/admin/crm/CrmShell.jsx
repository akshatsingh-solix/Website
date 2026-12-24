// Sales CRM shell: the header every CRM screen shares (pipeline switcher, period, global search, "+ New"), the CRM
// context the screens read, the deal quick look and the create dialogs. The screens render in the <Outlet />.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Outlet, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Building2, BriefcaseBusiness, Building, ChevronDown, ListTodo, Loader2, Plus, RefreshCw, Search, Sparkles, UserRound } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  crmHasEndpoint, fetchCrmCompanies, fetchCrmContacts, fetchCrmDeals, fetchCrmMeta, fetchCrmOrganizations, fetchCrmPipelines, fetchCrmSearch,
  fetchCrmSettings, fetchLeadDealPrefill, formatApiError,
} from "@/lib/adminApi";
import { Panel, canAccess, fmtDate, selectCls } from "@/components/admin/kit";
import { Segmented } from "@/components/admin/motion";
import { motion } from "framer-motion";
import { useAdmin } from "@/components/admin/AdminAuth";
import { money } from "@/components/admin/crmKit";
import { CrmCtx, PERIODS, periodRange } from "@/components/admin/crm/crmShared";
import { DealQuickLook } from "@/components/admin/crm/DealWorkspace";
import { NewDealWizard } from "@/components/admin/crm/NewDealWizard";
import { NewAccountDialog, NewCompanyDialog, NewContactDialog, NewTaskDialog } from "@/components/admin/crm/CreateDialogs";
import { Stage } from "@/components/admin/Stage";

const TITLES = {
  "": ["Home", "What needs you, and how the numbers are moving."],
  pipeline: ["Pipeline", "Every open deal by stage, with its weighted value."],
  deals: ["Deal", null],
  accounts: ["Accounts", "Accounts by geography, with their deals and people."],
  companies: ["Company", "One company and its accounts around the world."],
  contacts: ["Contacts", "The people on your deals and accounts."],
  tasks: ["Tasks", "Calls, emails, meetings and to-dos."],
  activity: ["Activity", "Everything that happened on your deals."],
  reports: ["Reports", "Build a report, or start from a ready-made one."],
  compare: ["Compare", "Put periods, reps, product lines or regions side by side."],
  copilot: ["Sol for CRM", "Ask about your deals, accounts, forecast and quota. Answers come from the live data."],
  data: ["Data and sync", "Links to check, product values to add, and the Digiprise copy."],
  settings: ["CRM settings", "Pipelines, products, weighting, quotas, your own fields, rules and your notifications."],
};
const hello = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };
const STORE = "solix_crm_view";
const readStore = () => { try { return JSON.parse(sessionStorage.getItem(STORE) || "{}"); } catch { return {}; } };

const NoData = ({ canImport }) => (
  <Panel title="No CRM data yet" sub="Load the Digiprise exports to see deals, revenue and movement here.">
    {canImport
      ? <Button asChild><Link to="/admin/crm/data?queue=imports">Import Digiprise data</Link></Button>
      : <p className="text-sm text-muted-foreground">Ask the MarkHub owner to import the Digiprise data.</p>}
  </Panel>
);

// --- Global search ----------------------------------------------------------------------------------------------------

/** Results as one list of { obj, id, name, sub, to }, from GET /search or, until it exists, the list endpoints. */
const searchAll = async (q) => {
  const server = await fetchCrmSearch(q).catch(() => null);
  if (server) {
    const list = Array.isArray(server.results) ? server.results : [
      // GET /search: deals, accounts, companies (the groups above accounts) and contacts.
      ...(server.deals || []).map((x) => ({ ...x, obj: "deal" })), ...(server.companies || server.organizations || []).map((x) => ({ ...x, obj: "organization" })),
      ...(server.accounts || []).map((x) => ({ ...x, obj: "company" })), ...(server.contacts || []).map((x) => ({ ...x, obj: "contact" })),
    ];
    return list.map((x) => toResult(x.obj || x.type, x));
  }
  const [d, c, p, o] = await Promise.all([
    fetchCrmDeals({ q, per_page: 6, sort: "-amount" }).catch(() => ({ deals: [] })),
    fetchCrmCompanies({ q, per_page: 6 }).catch(() => ({ companies: [] })),
    fetchCrmContacts({ q, per_page: 6 }).catch(() => ({ contacts: [] })),
    fetchCrmOrganizations({ q }).catch(() => ({ organizations: [] })),
  ]);
  return [
    ...(d.deals || []).map((x) => toResult("deal", x)), ...(o.organizations || o.items || []).slice(0, 4).map((x) => toResult("organization", x)),
    ...(c.companies || []).map((x) => toResult("company", x)), ...(p.contacts || p.items || []).map((x) => toResult("contact", x)),
  ];
};
const toResult = (obj, x) => {
  if (obj === "deal") return { obj, id: x.id, name: x.name, sub: [x.company_name, x.stage_label, x.amount != null && money(x.amount)].filter(Boolean).join(" · "), to: `/admin/crm/deals/${x.id}` };
  if (obj === "organization") return { obj, id: x.id, name: x.name, sub: [x.domain, x.accounts != null && `${x.accounts} account${x.accounts === 1 ? "" : "s"}`].filter(Boolean).join(" · ") || "Company", to: `/admin/crm/companies/${x.id}` };
  if (obj === "contact") return { obj, id: x.id, name: x.name || x.email, sub: [x.title, x.company_name, x.email].filter(Boolean).join(" · "), to: `/admin/crm/contacts/${x.id}` };
  return { obj: "company", id: x.id, name: x.name, sub: [x.country, x.domain, x.owner].filter(Boolean).join(" · "), to: `/admin/crm/accounts/${x.id}` };
};
const OBJ = { deal: ["Deal", BriefcaseBusiness], company: ["Account", Building2], organization: ["Company", Building], contact: ["Contact", UserRound] };

const GlobalSearch = () => {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef(null);
  const input = useRef(null);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setRes(null); return undefined; }
    setBusy(true);
    const t = setTimeout(() => searchAll(term).then((r) => { setRes(r); setAt(0); }).catch(() => setRes([])).finally(() => setBusy(false)), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "/" && !/input|textarea|select/i.test(e.target.tagName) && !e.target.isContentEditable) { e.preventDefault(); input.current?.focus(); }
    };
    const onClick = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("mousedown", onClick); };
  }, []);
  const go = (r) => { if (!r) return; setOpen(false); setQ(""); navigate(r.to); };
  return (
    <div ref={box} className="relative w-full sm:w-[300px]">
      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={input}
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setAt((a) => Math.min((res?.length || 1) - 1, a + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); }
          if (e.key === "Enter") go(res?.[at]);
          if (e.key === "Escape") setOpen(false);
        }}
        placeholder="Search deals, accounts, people  ( / )"
        aria-label="Search the CRM"
        className="h-10 rounded-lg border-line/15 bg-background pl-9 text-sm"
        data-testid="crm-search"
      />
      {open && q.trim().length >= 2 && (
        <div className="admin-glass absolute right-0 top-11 z-50 max-h-[420px] w-full min-w-[min(320px,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-line/10 bg-popover/95 p-1 shadow-xl" data-testid="crm-search-results">
          {busy && !res ? <div className="grid h-16 place-items-center"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
            : !res?.length ? <p className="px-3 py-4 text-sm text-muted-foreground">Nothing matches “{q.trim()}”.</p>
              : res.map((r, i) => {
                const [label, Icon] = OBJ[r.obj] || OBJ.company;
                return (
                  <button key={`${r.obj}:${r.id}`} type="button" onMouseEnter={() => setAt(i)} onClick={() => go(r)}
                    className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm", i === at ? "bg-line/[0.08]" : "hover:bg-line/[0.05]")}>
                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1"><span className="block truncate">{r.name}</span>{r.sub && <span className="block truncate text-xs text-muted-foreground">{r.sub}</span>}</span>
                    <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
                  </button>
                );
              })}
        </div>
      )}
    </div>
  );
};

// --- Shell ------------------------------------------------------------------------------------------------------------

export default function CrmShell() {
  const { user } = useAdmin();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [meta, setMeta] = useState(null);
  const [pipelines, setPipelines] = useState(null);
  const [settings, setSettings] = useState(null);
  const [nonce, setNonce] = useState(0);
  const [pipeline, setPipelineState] = useState(() => params.get("pl") || readStore().pl || "all");
  const [period, setPeriodState] = useState(() => params.get("period") || readStore().period || "this_quarter");
  const [quick, setQuick] = useState(null);
  const [create, setCreate] = useState(null); // { kind, prefill }
  const [dayLine, setDayLine] = useState(""); // Home's summary, shown under the greeting

  useEffect(() => {
    setMeta(null);
    fetchCrmMeta().then(setMeta).catch((e) => toast.error(formatApiError(e)));
    fetchCrmPipelines().then((r) => setPipelines(r.pipelines || [])).catch(() => setPipelines([]));
    fetchCrmSettings().then(setSettings).catch(() => {});
  }, [nonce]);
  useEffect(() => {
    const onRefresh = () => setNonce((n) => n + 1);
    window.addEventListener("solix:admin-refresh", onRefresh);
    return () => window.removeEventListener("solix:admin-refresh", onRefresh);
  }, []);

  // The pipeline and period live in the URL (pl=, period=) so a view can be shared, and carry over between CRM screens.
  const writeUrl = useCallback((k, v, dflt) => {
    const next = new URLSearchParams(window.location.search);
    if (v && v !== dflt) next.set(k, v); else next.delete(k);
    setParams(next, { replace: true });
  }, [setParams]);
  useEffect(() => { sessionStorage.setItem(STORE, JSON.stringify({ pl: pipeline, period })); }, [pipeline, period]);
  useEffect(() => {
    const pl = params.get("pl");
    if (pl && pl !== pipeline) setPipelineState(pl);
    const pr = params.get("period");
    if (pr && pr !== period) setPeriodState(pr);
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const setPipeline = (v) => { setPipelineState(v); writeUrl("pl", v, "all"); };
  const setPeriod = (v) => { setPeriodState(v); writeUrl("period", v, "this_quarter"); };

  const range = useMemo(() => periodRange(period), [period]);
  const canEdit = canAccess(user, "crm", "edit");
  const isAdmin = user?.role === "admin" || !!user?.owner;
  const active = (pipelines || []).filter((p) => p.active !== false);
  const plOptions = [{ key: "all", label: "All" }, ...active.map((p) => ({ key: p.key, label: p.name }))];
  // A pipeline that no longer exists (Japan was folded into Commercial), kept in a saved view or link, falls back to All.
  useEffect(() => {
    if (pipelines && pipeline !== "all" && !pipelines.some((p) => p.key === pipeline)) setPipeline("all");
  }, [pipelines, pipeline]); // eslint-disable-line react-hooks/exhaustive-deps
  const ctx = useMemo(() => ({
    meta, pipelines: pipelines || [], settings, pipeline, setPipeline, period, setPeriod, range, nonce, canEdit, isAdmin,
    approvalPct: settings?.approval_discount_pct ?? 15,
    pipelineFilter: pipeline === "all" ? {} : { pipeline },
    refresh: () => setNonce((n) => n + 1),
    setDayLine,
    openDeal: (id) => setQuick(id),
    newRecord: (kind, prefill) => setCreate({ kind, prefill }),
  }), [meta, pipelines, settings, pipeline, period, range, nonce, canEdit, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Create deal" on a lead opens the New deal steps here (?from_lead=), filled in with what MarkHub knows.
  const fromLead = params.get("from_lead");
  useEffect(() => {
    if (!fromLead || !pipelines) return;
    const next = new URLSearchParams(window.location.search);
    next.delete("from_lead");
    setParams(next, { replace: true });
    fetchLeadDealPrefill(fromLead).then((p) => setCreate({ kind: "deal", prefill: {
      lead: p.lead, account: p.account, contact: p.contact, newAccount: p.account ? undefined : p.new_account, newContact: p.contact ? undefined : p.new_contact,
    } })).catch((e) => toast.error(formatApiError(e)));
  }, [fromLead, pipelines]); // eslint-disable-line react-hooks/exhaustive-deps

  const seg = location.pathname.replace(/^\/admin\/crm\/?/, "").split("/")[0];
  const forecast = seg === "pipeline" && params.get("view") === "forecast";
  const [title, sub] = forecast ? ["Forecast", `${range.label} against target`] : TITLES[seg] || TITLES[""];
  const empty = meta && !meta.counts?.deal;
  const scopeText = meta?.scope?.scope === "own" ? "Your deals" : meta?.scope?.scope === "team" ? "Your team's deals" : "All deals";
  const lastImport = meta?.imports?.find((i) => i.status === "done");
  const record = ["deals", "accounts", "companies", "contacts"].includes(seg) && location.pathname.split("/").length > 4;
  const tasksOn = crmHasEndpoint("tasks");

  return (
    <CrmCtx.Provider value={ctx}>
      <div data-testid="admin-crm-page">
        <Stage order={record ? -2 : 0}>
          <div className={cn("flex flex-wrap items-end gap-x-6 gap-y-4", record ? "justify-end" : "justify-between")}>
            {!record && (
              <div className="min-w-0">
                <motion.h1 key={title} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                  className="font-display text-[28px] leading-9 sm:text-[32px] sm:leading-10">{seg ? title : `${hello()}${user?.name ? `, ${user.name.trim().split(/\s+/)[0]}` : ""}`}</motion.h1>
                <p className="mt-1 min-h-[22px] text-[15px] text-muted-foreground" data-testid={seg ? undefined : "crm-day-line"}>{seg ? sub : dayLine}</p>
              </div>
            )}
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <GlobalSearch />
              {seg !== "copilot" && (
                <Button variant="outline" size="sm" onClick={() => window.dispatchEvent(new Event("solix:sol-open"))} title="Ask Sol (Ctrl+J or Cmd+J)" data-testid="crm-ask-sol">
                  <Sparkles /> Ask Sol <kbd className="ml-1 hidden rounded border border-line/20 px-1 font-mono text-[12px] text-muted-foreground lg:inline">Ctrl J</kbd>
                </Button>
              )}
              {canEdit && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" className="mh-lime" data-testid="crm-new"><Plus /> New <ChevronDown className="h-3.5 w-3.5 opacity-70" /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    <DropdownMenuLabel className="text-xs text-muted-foreground">Create</DropdownMenuLabel>
                    <DropdownMenuItem onSelect={() => setCreate({ kind: "deal" })} data-testid="crm-new-deal"><BriefcaseBusiness className="mr-2 h-4 w-4" /> Deal</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setCreate({ kind: "company" })}><Building className="mr-2 h-4 w-4" /> Company</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setCreate({ kind: "account" })}><Building2 className="mr-2 h-4 w-4" /> Account</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setCreate({ kind: "contact" })}><UserRound className="mr-2 h-4 w-4" /> Contact</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem disabled={!tasksOn} onSelect={() => setCreate({ kind: "task" })}><ListTodo className="mr-2 h-4 w-4" /> Task{!tasksOn ? " (coming soon)" : ""}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
          {!record && <div className="mt-5 flex flex-wrap items-center gap-2" data-testid="crm-header">
            <Segmented layoutId="crm-pipeline" value={pipeline} onChange={setPipeline} options={plOptions} label="Pipeline" testIdPrefix="crm-pl" />
            <select aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value)} className={selectCls} data-testid="crm-period-select">
              {PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
            <span className="ml-auto text-sm text-muted-foreground" title={lastImport ? `Last Digiprise import finished ${fmtDate(lastImport.finished_at)}` : undefined}>
              {scopeText}{lastImport ? ` · Digiprise copy, imported ${fmtDate(lastImport.finished_at)}` : ""}
            </span>
            <Button variant="ghost" size="sm" aria-label="Refresh" onClick={() => setNonce(nonce + 1)}><RefreshCw /></Button>
          </div>}
        </Stage>

        <div key={nonce}>
          {!meta ? <div className="grid h-40 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>
            : empty && seg !== "data" ? <NoData canImport={user?.owner || (user?.core_controls || []).includes("crm_data")} />
              : <Outlet />}
        </div>

        <DealQuickLook dealId={quick} onClose={() => setQuick(null)} />
        <NewDealWizard open={create?.kind === "deal"} prefill={create?.prefill} onOpenChange={(o) => !o && setCreate(null)} />
        <NewCompanyDialog open={create?.kind === "company"} onOpenChange={(o) => !o && setCreate(null)} />
        <NewAccountDialog open={create?.kind === "account"} prefill={create?.prefill} onOpenChange={(o) => !o && setCreate(null)} />
        <NewContactDialog open={create?.kind === "contact"} prefill={create?.prefill} onOpenChange={(o) => !o && setCreate(null)} />
        <NewTaskDialog open={create?.kind === "task"} prefill={create?.prefill} onOpenChange={(o) => !o && setCreate(null)} />
      </div>
    </CrmCtx.Provider>
  );
}
