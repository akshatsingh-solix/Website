// Record pages: a company (the group, with its accounts by geography), an account (one company in one geography) and a
// contact (Clozly-style: header, quick actions, deals with roles, timeline). Each has the link tools: who linked what,
// change account, link or unlink people, roles and primary, group under a company, and merge duplicates.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Building, Building2, CalendarClock, Copy, ExternalLink, Flame, Globe2, HeartPulse, ListTodo, Loader2, Mail, Merge, MoreHorizontal, Pencil, Phone,
  Plus, Snowflake, Star, StickyNote, Sun, Unlink, UserRound, Video,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { CustomFieldsBox } from "@/components/admin/crm/CustomFields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  createCrmLink, createCrmOrgAccount, fetchCrmCompany, fetchCrmContact, fetchCrmDeals, fetchCrmOrganization, fetchCrmTasks, formatApiError, patchCrmCompany,
  patchCrmContact, patchCrmDeal, patchCrmOrganization, patchCrmTask,
} from "@/lib/adminApi";
import { Badge, Panel, ago, fmtDate, inputCls, selectCls } from "@/components/admin/kit";
import { Segmented } from "@/components/admin/motion";
import { Avatar, Chip, EmptyState, KpiCard, undoToast } from "@/components/admin/ui";
import { DealStage, money, num, pct } from "@/components/admin/crmKit";
import { RiskIcons, SyncPill, Warn, useCrm } from "@/components/admin/crm/crmShared";
import {
  EditDialog, LinksPanel, MergeDialog, PickAccountDialog, PickCompanyDialog, PickContactDialog, ROLE_LABEL, roleText,
} from "@/components/admin/crm/LinkTools";
import { LogActivityDialog, RecordTimeline } from "@/components/admin/crm/ActivityTimeline";

const LOADERS = { account: fetchCrmCompany, company: fetchCrmOrganization, contact: fetchCrmContact };
const linkOrigin = (l) => (l?.origin === "digiprise" ? "Digiprise" : l?.origin === "manual" ? "you" : l?.origin ? "auto" : null);

// --- Shared pieces --------------------------------------------------------------------------------------------------------

/** Deals table. `roles` (contact page) adds a role picker and a primary star per deal; `byAccount` groups by account. */
const Deals = ({ deals, roles, onRole, onPrimary, canEdit, byAccount }) => {
  const { openDeal } = useCrm();
  if (!deals?.length) return <p className="text-sm text-muted-foreground">No deals yet.</p>;
  const groups = byAccount ? Object.entries(deals.reduce((g, d) => { (g[d.company_name || "No account"] = g[d.company_name || "No account"] || []).push(d); return g; }, {})) : [[null, deals]];
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[680px] text-sm" data-testid="crm-record-deals">
        <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          <th className="py-2">Deal</th><th>Stage</th><th>Owner</th><th>Close</th>{roles && <th>Role</th>}<th className="text-right">Amount</th><th className="text-right">Weighted</th>
        </tr></thead>
        {groups.map(([acct, ds]) => (
          <tbody key={acct || "all"}>
            {acct && <tr><td colSpan={roles ? 7 : 6} className="pt-4 pb-1 text-xs font-medium text-muted-foreground">{acct} · {ds.length} deal{ds.length === 1 ? "" : "s"}</td></tr>}
            {ds.map((d) => (
              <tr key={d.id} className="border-t border-line/5 hover:bg-line/[0.03]">
                <td className="py-2.5"><button type="button" onClick={() => openDeal(d.id)} className="flex items-center gap-2 text-left"><span className="truncate font-medium hover:underline">{d.name}</span><RiskIcons deal={d} /></button></td>
                <td><DealStage deal={d} /></td>
                <td className="text-muted-foreground">{d.owner || "—"}</td>
                <td className="text-muted-foreground">{fmtDate(d.closed_on || d.close_date)}</td>
                {roles && (
                  <td>
                    <span className="flex items-center gap-1.5">
                      <button type="button" disabled={!canEdit || roles[d.id]?.primary} title={roles[d.id]?.primary ? "Primary contact on this deal" : "Make this person the primary contact"}
                        onClick={() => onPrimary(d)} aria-label="Primary contact"><Star className={cn("h-3.5 w-3.5", roles[d.id]?.primary ? "fill-emerald-300 text-emerald-300" : "text-muted-foreground")} /></button>
                      {canEdit ? (
                        <select aria-label="Role" className={cn(selectCls, "h-8 w-[140px] text-xs")} value={roles[d.id]?.role || ""} onChange={(e) => onRole(d, e.target.value || null)}>
                          <option value="">No role</option>{Object.entries(ROLE_LABEL).filter(([k]) => k !== "primary").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                      ) : <span className="text-xs text-muted-foreground">{roleText(roles[d.id]?.role) || "—"}</span>}
                    </span>
                  </td>
                )}
                <td className="text-right font-mono tabular-nums">{money(d.amount)}</td>
                <td className="text-right font-mono tabular-nums">{d.stage_group === "open" ? money(d.weighted_amount) : "—"}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
};

const Tasks = ({ query, label, prefill }) => {
  const { newRecord, canEdit } = useCrm();
  const [tasks, setTasks] = useState(undefined);
  const load = useCallback(() => fetchCrmTasks({ ...query, status: "open" }).then((r) => setTasks(r ? r.tasks || [] : null)).catch(() => setTasks(null)), [JSON.stringify(query)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  const done = async (t) => {
    setTasks((ts) => ts.filter((x) => x.id !== t.id));
    try { await patchCrmTask(t.id, { status: "done" }); undoToast(`Done: ${t.title}`, { onUndo: async () => { await patchCrmTask(t.id, { status: "open" }); load(); } }); }
    catch (e) { toast.error(formatApiError(e)); load(); }
  };
  return (
    <Panel title="Tasks" action={tasks !== null && canEdit && <Button size="sm" variant="ghost" onClick={() => newRecord("task", { ...prefill, label, onCreated: load })}><Plus /> Task</Button>}>
      {tasks === undefined ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : tasks === null ? <p className="text-sm text-muted-foreground">Tasks are not switched on yet.</p>
        : !tasks.length ? <p className="text-sm text-muted-foreground">No open tasks.</p> : (
          <ul className="space-y-1">{tasks.map((t) => (
            <li key={t.id} className="flex items-center gap-2 text-sm">
              <button type="button" aria-label="Mark done" onClick={() => done(t)} className="grid h-4 w-4 place-items-center rounded-full border border-line/30 hover:border-teal" />
              <span className="min-w-0 flex-1 truncate">{t.title}</span>
              <span className={t.bucket === "overdue" ? "text-xs text-red-300" : "text-xs text-muted-foreground"}>{fmtDate(t.due_at)}</span>
            </li>
          ))}</ul>
        )}
    </Panel>
  );
};

const Details = ({ details }) => (details?.length ? (
  <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">{details.map((x) => (
    <div key={x.key} className="min-w-0"><dt className="text-xs text-muted-foreground">{x.label}</dt><dd className="truncate">{Array.isArray(x.value) ? x.value.join(", ") : String(x.value)}</dd></div>
  ))}</dl>
) : <p className="text-sm text-muted-foreground">No other details recorded.</p>);

const Header = ({ icon: Icon, avatar, title, sub, badges, actions }) => (
  <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
    <div className="flex min-w-0 items-start gap-3">
      {avatar || <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-line/10 bg-line/5"><Icon className="h-5 w-5 text-muted-foreground" /></span>}
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-medium tracking-tight sm:text-3xl">{title}</h1>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">{sub}{badges}</div>
      </div>
    </div>
    <div className="flex flex-wrap gap-2">{actions}</div>
  </div>
);

/** A "More" menu: [{ label, icon, onSelect, danger?, divider? }]. */
const More = ({ items }) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild><Button size="sm" variant="outline" aria-label="More actions" data-testid="crm-record-more"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-60">
      {items.filter(Boolean).map((it, i) => (it.divider ? <DropdownMenuSeparator key={`d${i}`} /> : (
        <DropdownMenuItem key={it.label} onSelect={it.onSelect} className={it.danger ? "text-red-300" : undefined}><it.icon className="mr-2 h-4 w-4" /> {it.label}</DropdownMenuItem>
      )))}
    </DropdownMenuContent>
  </DropdownMenu>
);

const Tabs = ({ value, onChange, options, id }) => (
  <div className="mb-4"><Segmented layoutId={id} value={value} onChange={onChange} options={options} /></div>
);

/** Account health: the recorded status if Digiprise has one, else read from the account's deals and last touch. */
const healthOf = (c, deals) => {
  const open = deals.filter((d) => d.stage_group === "open");
  const risky = open.filter((d) => d.overdue || d.stalled);
  const lastTouch = c.last_activity ? Math.round((Date.now() - new Date(c.last_activity)) / 86400000) : null;
  const h = (c.health_status || "").toLowerCase();
  let tone = "green"; let label = c.is_customer ? "Healthy" : open.length ? "Active" : "Quiet";
  if (/risk|red|poor/.test(h)) { tone = "red"; label = "At risk"; } else if (/watch|amber|yellow/.test(h) || risky.length || (lastTouch != null && lastTouch > 90)) { tone = "amber"; label = "Watch"; }
  else if (!c.is_customer && !open.length) tone = "neutral";
  const reasons = [
    c.health_status && `Recorded as “${c.health_status}”`,
    risky.length && `${risky.length} open deal${risky.length > 1 ? "s" : ""} overdue or stalled`,
    lastTouch != null && `Last activity ${lastTouch} day${lastTouch === 1 ? "" : "s"} ago`,
    lastTouch == null && "No activity recorded",
  ].filter(Boolean);
  return { tone, label, reasons, renewal: c.next_renewal };
};

const HealthCard = ({ company, deals }) => {
  const h = healthOf(company, deals);
  const soon = h.renewal && new Date(h.renewal) - Date.now() < 90 * 86400000 && new Date(h.renewal) >= Date.now() - 86400000;
  return (
    <Panel title="Health" action={<Chip tone={h.tone} icon={HeartPulse}>{h.label}</Chip>} testId="crm-account-health">
      <ul className="space-y-1 text-sm text-muted-foreground">{h.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      {h.renewal && <p className={cn("mt-2 text-sm", soon ? "text-amber-200" : "text-muted-foreground")}>Renewal {fmtDate(h.renewal)}{soon ? " · within 90 days" : ""}</p>}
    </Panel>
  );
};

const ACCOUNT_FIELDS = (meta) => [
  { key: "name", label: "Name", wide: true }, { key: "domain", label: "Website domain" }, { key: "country", label: "Country", list: "crm-record-countries" },
  { key: "owner", label: "Owner", type: "select", options: meta?.owners || [] }, { key: "industry", label: "Industry" }, { key: "segment", label: "Segment" },
];

// --- Account ----------------------------------------------------------------------------------------------------------

const Account = ({ data, reload }) => {
  const { newRecord, canEdit, meta } = useCrm();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState("deals");
  const [dlg, setDlg] = useState(null);
  const c = data.company;
  const t = data.totals || {};
  useEffect(() => {
    if (params.get("new") !== "deal" || !canEdit) return;
    newRecord("deal", { account: c });
    const n = new URLSearchParams(params); n.delete("new"); setParams(n, { replace: true });
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const deals = useMemo(() => [...(data.deals || [])].sort((a, b) => (a.stage_group === "open" ? 0 : 1) - (b.stage_group === "open" ? 0 : 1)), [data.deals]);
  const open = deals.filter((d) => d.stage_group === "open");
  const ungroup = async () => {
    const org = data.organization;
    try {
      await patchCrmCompany(c.id, { organization_id: "" });
      reload();
      undoToast(`Removed from ${org.name}`, { onUndo: async () => { await patchCrmCompany(c.id, { organization_id: org.id }); reload(); } });
    } catch (e) { toast.error(formatApiError(e)); }
  };
  const moveHere = async (p) => {
    const from = p.company_id;
    await patchCrmContact(p.id, { company_id: c.id });
    reload();
    undoToast(`${p.name || p.email} now works at ${c.name}`, from ? { onUndo: async () => { await patchCrmContact(p.id, { company_id: from }); reload(); } } : undefined);
  };
  const more = canEdit ? [
    { label: "Edit details", icon: Pencil, onSelect: () => setDlg("edit") },
    { label: data.organization ? "Move to another company" : "Group under a company", icon: Building, onSelect: () => setDlg("group") },
    data.organization && { label: `Remove from ${data.organization.name}`, icon: Unlink, onSelect: ungroup },
    { label: "Link a person already in MarkHub", icon: UserRound, onSelect: () => setDlg("person") },
    { divider: true },
    { label: "Merge duplicate accounts", icon: Merge, onSelect: () => setDlg("merge") },
  ] : null;
  return (
    <div data-testid="crm-account">
      <Header icon={Building2} title={c.name}
        sub={<>{data.organization && <><Link to={`/admin/crm/companies/${data.organization.id}`} className="hover:underline">{data.organization.name}</Link><span>›</span></>}<span>{[c.country, c.region].filter(Boolean).join(" · ") || "No country"}</span>{c.domain && <span>· {c.domain}</span>}{c.owner && <span>· {c.owner}</span>}</>}
        badges={<>{c.is_customer && <Badge className="border-emerald-400/40 bg-emerald-400/10 text-emerald-200">Customer</Badge>}{data.placeholder && <Badge className="border-amber-400/40 bg-amber-400/10 text-amber-200">Account to check</Badge>}<SyncPill deal={c} /></>}
        actions={canEdit && <>
          <Button size="sm" onClick={() => newRecord("deal", { account: c })}><Plus /> Deal</Button>
          <Button size="sm" variant="outline" onClick={() => newRecord("contact", { account: c })}><Plus /> Contact</Button>
          <More items={more} />
        </>} />
      {data.placeholder && (
        <Warn className="mb-6">
          MarkHub made this account from a deal's company name and isn't sure it is the right one. Fill in its country or domain if it is real,
          merge it into the real account, or pick the right account for its deals in <Link className="underline" to="/admin/crm/data?queue=links">Needs linking</Link>.
        </Warn>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Won" value={money(t.won_amount)} sub={`${num(t.won_count)} deals`} accent="var(--s3)" />
        <KpiCard label="Open" value={money(t.open_amount)} sub={`${num(open.length)} deals · ${money(t.weighted_amount)} weighted`} accent="var(--s1)" />
        <KpiCard label="Win rate" value={t.win_rate != null ? pct(t.win_rate) : "—"} sub="By number of deals closed" accent="var(--s2)" />
        <KpiCard label="People" value={num((data.contacts || []).length)} sub={data.siblings?.length ? `${data.siblings.length} other account${data.siblings.length === 1 ? "" : "s"} in the company` : "Only account in its company"} accent="var(--s4)" />
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <Panel>
            <Tabs id="crm-account-tab" value={tab} onChange={setTab} options={[
              { key: "deals", label: `Deals (${deals.length})` }, { key: "people", label: `People (${(data.contacts || []).length})` }, { key: "activity", label: "Activity" },
              { key: "details", label: "Details" }, { key: "links", label: "Links" },
            ]} />
            {tab === "deals" && <Deals deals={deals} />}
            {tab === "people" && (
              !data.contacts?.length ? <p className="text-sm text-muted-foreground">No contacts yet.</p> : (
                <ul className="divide-y divide-line/5" data-testid="crm-account-people">{data.contacts.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 py-2 text-sm">
                    <Avatar name={p.name} email={p.email} size={28} />
                    <span className="min-w-0 flex-1">
                      <Link to={`/admin/crm/contacts/${p.id}`} className="block truncate font-medium hover:underline">{p.name || p.email}</Link>
                      <span className="block truncate text-xs text-muted-foreground">{[p.title, p.email].filter(Boolean).join(" · ") || "—"}</span>
                    </span>
                    <span className="hidden flex-wrap justify-end gap-1 sm:flex">{(p.deal_roles || []).filter((r) => r.role || r.primary).slice(0, 3).map((r) => (
                      <Chip key={r.deal_id} tone={r.primary ? "green" : "neutral"}>{r.primary ? "Primary" : roleText(r.role)}</Chip>
                    ))}</span>
                    {p.company_link && <Chip origin={linkOrigin(p.company_link)} confidence={p.company_link.origin === "manual" ? null : p.company_link.confidence} title="Who linked this person to the account">Linked</Chip>}
                  </li>
                ))}</ul>
              )
            )}
            {tab === "activity" && <RecordTimeline query={{ company_id: c.id }} canEdit={canEdit} title={c.name} />}
            {tab === "details" && <div className="space-y-4"><Details details={data.details} /><CustomFieldsBox obj="company" record={c} canEdit={canEdit} /></div>}
            {tab === "links" && <LinksPanel obj="company" id={c.id} links={data.links} canEdit={canEdit} onChanged={reload} />}
          </Panel>
        </div>
        <div className="min-w-0 space-y-6">
          <HealthCard company={c} deals={deals} />
          <Tasks query={{ company_id: c.id }} label={c.name} prefill={{ company_id: c.id }} />
          {(data.organization || data.siblings?.length > 0) && (
            <Panel title={data.organization ? data.organization.name : "Company"} sub="Other accounts in this company">
              {!data.siblings?.length ? <p className="text-sm text-muted-foreground">No other accounts yet.</p> : (
                <ul className="space-y-1 text-sm">{data.siblings.map((s) => (
                  <li key={s.id}><Link to={`/admin/crm/accounts/${s.id}`} className="flex justify-between gap-2 hover:underline"><span className="truncate">{s.name} <span className="text-muted-foreground">· {s.country || "—"}</span></span><span className="font-mono text-xs">{money(s.open_amount)}</span></Link></li>
                ))}</ul>
              )}
              {data.organization && canEdit && <Button size="sm" variant="ghost" className="mt-2" onClick={() => navigate(`/admin/crm/companies/${data.organization.id}?new=account`)}><Plus /> Account in another country</Button>}
            </Panel>
          )}
          {data.radar && <Panel title="Radar"><Link to={`/admin/radar?account=${data.radar.id}`} className="inline-flex items-center gap-1 text-sm hover:underline">{data.radar.name} <ExternalLink className="h-3 w-3" /></Link></Panel>}
          {data.leads?.length > 0 && (
            <Panel title="Leads from this domain">
              <ul className="space-y-1 text-sm">{data.leads.slice(0, 8).map((l) => (
                <li key={l.id}><Link to={`/admin/leads?lead=${l.id}`} className="flex justify-between gap-2 hover:underline"><span className="truncate">{l.name || l.email}</span><span className="text-xs text-muted-foreground">{l.stage}</span></Link></li>
              ))}</ul>
            </Panel>
          )}
        </div>
      </div>
      <datalist id="crm-record-countries">{(meta?.countries || []).map((x) => <option key={x} value={x} />)}</datalist>
      <EditDialog open={dlg === "edit"} onOpenChange={(o) => !o && setDlg(null)} title="Edit account" description="Changes here are kept when the next Digiprise copy arrives." fields={ACCOUNT_FIELDS(meta)} value={c}
        onSave={async (ch) => { await patchCrmCompany(c.id, ch); toast.success("Saved"); reload(); }} />
      <PickCompanyDialog open={dlg === "group"} onOpenChange={(o) => !o && setDlg(null)} defaultName={data.organization ? "" : c.name}
        onPick={async (o) => { await patchCrmCompany(c.id, { organization_id: o.id }); toast.success(`Grouped under ${o.name}`); reload(); }} />
      <PickContactDialog open={dlg === "person"} onOpenChange={(o) => !o && setDlg(null)} title={`Link a person to ${c.name}`} description="They move to this account; where they worked before is kept in their history."
        exclude={(data.contacts || []).map((p) => p.id)} onPick={moveHere} />
      <MergeDialog open={dlg === "merge"} onOpenChange={(o) => !o && setDlg(null)} obj="company" keep={c} onMerged={reload} />
    </div>
  );
};

// --- Company (the group) ------------------------------------------------------------------------------------------------

const NewGeoAccountDialog = ({ open, onOpenChange, org, onCreated }) => {
  const { meta } = useCrm();
  const [f, setF] = useState({});
  const [busy, setBusy] = useState(false);
  const [dups, setDups] = useState(null);
  useEffect(() => { if (open) { setF({ name: org.name, country: "", domain: org.domain || "", owner: "" }); setDups(null); } }, [open, org]);
  const save = async () => {
    setBusy(true);
    try {
      const body = Object.fromEntries(Object.entries({ ...f, force: !!dups }).filter(([, v]) => v !== "" && v !== undefined));
      const a = await createCrmOrgAccount(org.id, body);
      toast.success(`${a.name} (${a.country}) added`);
      onOpenChange(false);
      onCreated?.(a);
    } catch (e) {
      if (e?.response?.status === 409) setDups(e.response.data?.detail?.duplicates || []); else toast.error(formatApiError(e));
    } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg border-line/10 bg-background text-foreground" data-testid="crm-new-geo-account">
        <DialogHeader><DialogTitle className="font-display">New account in another country</DialogTitle><DialogDescription>{org.name} in one more geography, with its own deals and people.</DialogDescription></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs text-muted-foreground sm:col-span-2">Account name<Input className={cn(inputCls, "mt-1")} value={f.name || ""} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="text-xs text-muted-foreground">Country (required)<Input autoFocus list="crm-geo-countries" className={cn(inputCls, "mt-1")} value={f.country || ""} onChange={(e) => { setF({ ...f, country: e.target.value }); setDups(null); }} data-testid="crm-geo-country" />
            <datalist id="crm-geo-countries">{(meta?.countries || []).map((x) => <option key={x} value={x} />)}</datalist></label>
          <label className="text-xs text-muted-foreground">Website domain<Input className={cn(inputCls, "mt-1")} value={f.domain || ""} onChange={(e) => setF({ ...f, domain: e.target.value })} /></label>
          <label className="text-xs text-muted-foreground sm:col-span-2">Owner<select className={cn(selectCls, "mt-1 w-full")} value={f.owner || ""} onChange={(e) => setF({ ...f, owner: e.target.value })}>
            <option value="">Me</option>{(meta?.owners || []).map((o) => <option key={o} value={o}>{o}</option>)}</select></label>
        </div>
        {dups && (
          <Warn>{dups.length ? <>An account like this already exists: {dups.map((d, i) => <span key={d.id}>{i ? ", " : ""}<Link className="underline" to={`/admin/crm/accounts/${d.id}`} onClick={() => onOpenChange(false)}>{d.name}</Link> ({d.country || "no country"})</span>)}. Open it, or create anyway.</> : "A similar account exists."}</Warn>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy || !f.country?.trim() || !f.name?.trim()} onClick={save} data-testid="crm-geo-save">{busy && <Loader2 className="animate-spin" />} {dups ? "Create anyway" : "Create account"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const Funnel = ({ deals }) => {
  const [weighted, setWeighted] = useState(false);
  const rows = useMemo(() => {
    const g = {};
    deals.filter((d) => d.stage_group === "open").forEach((d) => {
      const k = d.stage_label || "No stage";
      g[k] = g[k] || { label: k, order: d.stage_order ?? 99, amount: 0, weighted: 0, count: 0 };
      g[k].amount += d.amount || 0; g[k].weighted += d.weighted_amount || 0; g[k].count += 1;
    });
    return Object.values(g).sort((a, b) => a.order - b.order);
  }, [deals]);
  const max = Math.max(1, ...rows.map((r) => (weighted ? r.weighted : r.amount)));
  return (
    <Panel title="Open pipeline by stage" action={<Segmented layoutId="crm-funnel" value={weighted ? "w" : "t"} onChange={(v) => setWeighted(v === "w")} options={[{ key: "t", label: "Total" }, { key: "w", label: "Weighted" }]} />}>
      {!rows.length ? <p className="text-sm text-muted-foreground">No open deals.</p> : (
        <ul className="space-y-2">{rows.map((r) => {
          const v = weighted ? r.weighted : r.amount;
          return (
            <li key={r.label} className="text-sm">
              <div className="flex justify-between gap-2"><span className="truncate">{r.label} <span className="text-muted-foreground">· {r.count}</span></span><span className="font-mono tabular-nums">{money(v)}</span></div>
              <div className="mt-1 h-2 rounded-full bg-line/5"><div className="h-2 rounded-full bg-sky-400/70" style={{ width: `${Math.max(2, (v / max) * 100)}%` }} /></div>
            </li>
          );
        })}</ul>
      )}
    </Panel>
  );
};

const Company = ({ data, reload }) => {
  const { canEdit, meta } = useCrm();
  const [params, setParams] = useSearchParams();
  const [dlg, setDlg] = useState(null);
  const o = data.organization;
  const t = data.totals || {};
  useEffect(() => {
    if (params.get("new") !== "account" || !canEdit) return;
    setDlg("geo");
    const n = new URLSearchParams(params); n.delete("new"); setParams(n, { replace: true });
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const remove = async (a) => {
    try {
      await patchCrmCompany(a.id, { organization_id: "" });
      reload();
      undoToast(`${a.name} removed from ${o.name}`, { onUndo: async () => { await patchCrmCompany(a.id, { organization_id: o.id }); reload(); } });
    } catch (e) { toast.error(formatApiError(e)); }
  };
  const confirm = async () => {
    try { await patchCrmOrganization(o.id, { name: o.name }); toast.success("Grouping confirmed"); reload(); } catch (e) { toast.error(formatApiError(e)); }
  };
  const lastTouch = (a) => a.last_activity ? ago(a.last_activity) : "no activity";
  return (
    <div data-testid="crm-company">
      <Header icon={Globe2} title={o.name} sub={<span>{[o.domain, `${num(t.accounts)} account${t.accounts === 1 ? "" : "s"}`, `${num(t.contacts)} people`, o.owner].filter(Boolean).join(" · ")}</span>}
        actions={canEdit && <>
          <Button size="sm" onClick={() => setDlg("geo")} data-testid="crm-company-new-geo"><Plus /> Account in another country</Button>
          <More items={[
            { label: "Add an existing account", icon: Building2, onSelect: () => setDlg("add") },
            { label: "Edit details", icon: Pencil, onSelect: () => setDlg("edit") },
            { divider: true },
            { label: "Merge duplicate companies", icon: Merge, onSelect: () => setDlg("merge") },
          ]} />
        </>} />
      {o.suggested && (
        <Warn className="mb-6">
          MarkHub suggested this grouping because the accounts share a name or a website. <button type="button" className="underline" onClick={confirm}>Confirm it</button>, or remove the accounts that don't belong.
        </Warn>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <KpiCard label="Won" value={money(t.won_amount)} sub={`${num(t.won_count)} deals`} accent="var(--s3)" />
        <KpiCard label="Open" value={money(t.open_amount)} sub={`${num(t.open_count)} deals`} accent="var(--s1)" />
        <KpiCard label="Weighted" value={money(t.weighted_amount)} sub="Open deals by stage %" accent="#0ea5a3" />
        <KpiCard label="Accounts" value={num(t.accounts)} sub={`${(data.by_geography || []).length} countr${(data.by_geography || []).length === 1 ? "y" : "ies"}`} accent="var(--s4)" />
        <KpiCard label="People" value={num(t.contacts)} sub={t.win_rate != null ? `Win rate ${pct(t.win_rate)}` : "Across all accounts"} accent="var(--s2)" />
      </div>
      <Panel className="mt-6" title="Accounts" sub="One per geography or business unit">
        {!data.accounts?.length ? <EmptyState compact title="No accounts yet" body="Add the company's account in each country it buys from." action={canEdit ? { label: "Add an account", onClick: () => setDlg("geo") } : undefined} /> : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="crm-company-accounts">{data.accounts.map((a) => (
            <div key={a.id} className="group relative rounded-xl border border-line/10 p-4">
              <Link to={`/admin/crm/accounts/${a.id}`} className="block">
                <p className="flex items-center gap-2 font-medium"><Building2 className="h-4 w-4 text-muted-foreground" /><span className="truncate hover:underline">{a.name}</span></p>
                <p className="mt-0.5 text-xs text-muted-foreground">{[a.country || "No country", a.owner, a.pipeline_key].filter(Boolean).join(" · ")}</p>
                <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div><p className="text-muted-foreground">Open</p><p className="font-mono tabular-nums text-foreground">{money(a.open_amount)}</p></div>
                  <div><p className="text-muted-foreground">Won</p><p className="font-mono tabular-nums text-foreground">{money(a.won_amount)}</p></div>
                  <div><p className="text-muted-foreground">Deals</p><p className="font-mono tabular-nums text-foreground">{num(a.deal_count)}</p></div>
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">Last touch {lastTouch(a)}{a.is_customer ? " · customer" : ""}{a.health_status ? ` · ${a.health_status}` : ""}</p>
              </Link>
              {canEdit && <button type="button" onClick={() => remove(a)} className="absolute right-2 top-2 rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-line/10 group-hover:opacity-100" title={`Remove from ${o.name}`} aria-label="Remove from company"><Unlink className="h-3.5 w-3.5" /></button>}
            </div>
          ))}</div>
        )}
      </Panel>
      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel title="Deals" sub="All accounts, grouped by account">{data.deals?.length ? <Deals deals={data.deals} byAccount /> : <p className="text-sm text-muted-foreground">No deals yet.</p>}</Panel>
        <div className="space-y-6">
          <Panel title="By geography">
            {!(data.by_geography || []).length ? <p className="text-sm text-muted-foreground">No accounts yet.</p> : (
              <ul className="space-y-2 text-sm">{data.by_geography.map((g) => (
                <li key={g.country} className="flex justify-between gap-2"><span className="truncate">{g.country} <span className="text-muted-foreground">· {g.accounts} account{g.accounts === 1 ? "" : "s"}</span></span><span className="font-mono text-xs">{money(g.open_amount)} open · {money(g.won_amount)} won</span></li>
              ))}</ul>
            )}
          </Panel>
          <Funnel deals={data.deals || []} />
          <Panel title="Links"><LinksPanel obj="organization" id={o.id} links={data.links} canEdit={canEdit} onChanged={reload} /></Panel>
        </div>
      </div>
      <NewGeoAccountDialog open={dlg === "geo"} onOpenChange={(x) => !x && setDlg(null)} org={o} onCreated={reload} />
      <PickAccountDialog open={dlg === "add"} onOpenChange={(x) => !x && setDlg(null)} title={`Add an account to ${o.name}`} description="It keeps its deals and people; it is now grouped under this company."
        onPick={async (a) => { await patchCrmOrganization(o.id, { account_ids: [a.id] }); toast.success(`${a.name} added`); reload(); }} />
      <EditDialog open={dlg === "edit"} onOpenChange={(x) => !x && setDlg(null)} title="Edit company" value={o}
        fields={[{ key: "name", label: "Name", wide: true }, { key: "domain", label: "Website domain" }, { key: "owner", label: "Owner", type: "select", options: meta?.owners || [] }, { key: "industry", label: "Industry" }]}
        onSave={async (ch) => { await patchCrmOrganization(o.id, ch); toast.success("Saved"); reload(); }} />
      <MergeDialog open={dlg === "merge"} onOpenChange={(x) => !x && setDlg(null)} obj="organization" keep={o} onMerged={reload} />
    </div>
  );
};

// --- Contact ------------------------------------------------------------------------------------------------------------

const copy = (text, what) => { navigator.clipboard?.writeText(text); toast.success(`${what} copied`); };

const heatOf = (c, lead, outreach) => {
  const days = c.last_activity ? (Date.now() - new Date(c.last_activity)) / 86400000 : null;
  if ((lead?.score || 0) >= 70 || (days != null && days <= 14)) return { label: "Hot", tone: "red", icon: Flame, tip: "Recent activity or a high lead score" };
  if ((lead?.score || 0) >= 40 || (days != null && days <= 60)) return { label: "Warm", tone: "amber", icon: Sun, tip: "Some activity in the last two months" };
  return { label: "Cold", tone: "blue", icon: Snowflake, tip: outreach?.suppressed ? "Unsubscribed from email" : "No recent activity" };
};

const AddToDealDialog = ({ open, onOpenChange, contact, exclude, onDone }) => {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState([]);
  const [role, setRole] = useState("");
  const [busy, setBusy] = useState(null);
  useEffect(() => { if (open) { setQ(contact.company_name || ""); setRole(""); } }, [open, contact]);
  useEffect(() => {
    if (!open || q.trim().length < 2) { setRows([]); return undefined; }
    const h = setTimeout(() => fetchCrmDeals({ q: q.trim(), per_page: 15, sort: "-amount" }).then((r) => setRows((r.deals || []).filter((d) => !exclude.includes(d.id)))).catch(() => setRows([])), 250);
    return () => clearTimeout(h);
  }, [q, open]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = async (d) => {
    setBusy(d.id);
    try {
      await createCrmLink({ kind: "deal_contact", from: { obj: "deal", id: d.id }, to: { obj: "contact", id: contact.id }, ...(role ? { role } : {}) });
      toast.success(`Added to ${d.name}`);
      onOpenChange(false);
      onDone();
    } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(null); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg border-line/10 bg-background text-foreground">
        <DialogHeader><DialogTitle className="font-display">Add {contact.name || "this person"} to a deal</DialogTitle><DialogDescription>Search deals by name or account.</DialogDescription></DialogHeader>
        <div className="grid gap-2 sm:grid-cols-[1fr_160px]">
          <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search deals" className={inputCls} />
          <select aria-label="Role" className={selectCls} value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">No role</option>{Object.entries(ROLE_LABEL).filter(([k]) => k !== "primary").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <ul className="max-h-72 overflow-y-auto rounded-xl border border-line/10">
          {!rows.length ? <li className="p-3 text-sm text-muted-foreground">{q.trim().length < 2 ? "Type at least two letters." : "No deals match."}</li> : rows.map((d) => (
            <li key={d.id}><button type="button" disabled={!!busy} onClick={() => add(d)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-line/5">
              <span className="min-w-0"><span className="block truncate">{d.name}</span><span className="block truncate text-xs text-muted-foreground">{[d.company_name, d.stage_label, d.owner].filter(Boolean).join(" · ")}</span></span>
              {busy === d.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <span className="font-mono text-xs">{money(d.amount)}</span>}
            </button></li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
};

const Contact = ({ data, reload }) => {
  const { canEdit, newRecord, meta } = useCrm();
  const [tab, setTab] = useState("deals");
  const [dlg, setDlg] = useState(null);
  const [log, setLog] = useState(null);
  const [tlKey, setTlKey] = useState(0);
  const c = data.contact;
  const roles = Object.fromEntries((data.deals || []).map((d) => [d.id, { role: d.role, primary: d.primary }]));
  const heat = heatOf(c, data.lead, data.outreach_contact);
  const status = c.lead_status || c.status || c.lifecycle_stage;
  const source = c.lead_source || c.source_name || (c.source && c.source !== "markhub" ? c.source : null);
  const setRole = async (d, role) => {
    try { await patchCrmDeal(d.id, { contact_roles: [{ contact_id: c.id, role }] }); toast.success("Role saved"); reload(); } catch (e) { toast.error(formatApiError(e)); }
  };
  const setPrimary = async (d) => {
    try { await patchCrmDeal(d.id, { primary_contact_id: c.id }); toast.success(`Primary contact on ${d.name}`); reload(); } catch (e) { toast.error(formatApiError(e)); }
  };
  const moveTo = async (acc) => {
    const from = data.company;
    await patchCrmContact(c.id, { company_id: acc.id });
    reload();
    undoToast(`${c.name || "Contact"} moved to ${acc.name}`, from ? { onUndo: async () => { await patchCrmContact(c.id, { company_id: from.id }); reload(); } } : undefined);
  };
  const QUICK = [
    { key: "call", label: "Log call", icon: Phone }, { key: "email", label: "Log email", icon: Mail }, { key: "meeting", label: "Log meeting", icon: Video },
    { key: "note", label: "Note", icon: StickyNote },
  ];
  return (
    <div data-testid="crm-contact">
      <Header avatar={<Avatar name={c.name} email={c.email} size={52} />} title={c.name || c.email}
        sub={<>
          {c.title && <span>{c.title}</span>}
          {data.company && <><span>at</span><Link to={`/admin/crm/accounts/${data.company.id}`} className="hover:underline">{data.company.name}</Link></>}
          {data.company?.organization_id && <span className="text-xs">(part of a company)</span>}
        </>}
        badges={<>
          <Chip tone={heat.tone} icon={heat.icon} title={heat.tip}>{heat.label}</Chip>
          {status && <Chip tone="blue">{String(status).replace(/_/g, " ")}</Chip>}
          {c.inactive && <Chip tone="neutral">Inactive in Digiprise</Chip>}
          <SyncPill deal={c} />
        </>}
        actions={canEdit && <More items={[
          { label: "Edit details", icon: Pencil, onSelect: () => setDlg("edit") },
          { label: data.company ? "Change account" : "Pick the account", icon: Building2, onSelect: () => setDlg("account") },
          { label: "Add to a deal", icon: Plus, onSelect: () => setDlg("deal") },
          { divider: true },
          { label: "Merge duplicate people", icon: Merge, onSelect: () => setDlg("merge") },
        ]} />} />

      <div className="mb-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        {c.email && <button type="button" onClick={() => copy(c.email, "Email")} className="inline-flex items-center gap-1.5 hover:underline" title="Copy email"><Mail className="h-4 w-4 text-muted-foreground" />{c.email}<Copy className="h-3 w-3 text-muted-foreground" /></button>}
        {c.phone && <button type="button" onClick={() => copy(c.phone, "Phone")} className="inline-flex items-center gap-1.5 hover:underline" title="Copy phone"><Phone className="h-4 w-4 text-muted-foreground" />{c.phone}<Copy className="h-3 w-3 text-muted-foreground" /></button>}
        {c.owner && <span className="inline-flex items-center gap-1.5 text-muted-foreground"><UserRound className="h-4 w-4" />Owner: <span className="text-foreground">{c.owner}</span></span>}
        {source && <span className="text-muted-foreground">Source: <span className="text-foreground">{source}</span></span>}
        {c.last_activity && <span className="text-muted-foreground">Last activity {ago(c.last_activity)}</span>}
      </div>

      {canEdit && (
        <div className="mb-6 flex flex-wrap gap-2" data-testid="crm-contact-quick">
          {QUICK.map((a) => <Button key={a.key} size="sm" variant="outline" onClick={() => setLog(a.key)}><a.icon /> {a.label}</Button>)}
          <Button size="sm" variant="outline" onClick={() => newRecord("task", { contact_id: c.id, label: c.name })}><ListTodo /> Task</Button>
          <Button size="sm" variant="outline" onClick={() => newRecord("task", { contact_id: c.id, label: c.name, type: "meeting", title: `Meeting with ${c.name || c.email}` })}><CalendarClock /> Book a meeting</Button>
          {c.email && <Button asChild size="sm" variant="ghost"><a href={`mailto:${c.email}`}><Mail /> Write</a></Button>}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <Panel>
            <Tabs id="crm-contact-tab" value={tab} onChange={setTab} options={[
              { key: "deals", label: `Deals (${(data.deals || []).length})` }, { key: "timeline", label: "Timeline" }, { key: "details", label: "Details" }, { key: "links", label: "Links" },
            ]} />
            {tab === "deals" && <Deals deals={data.deals} roles={roles} canEdit={canEdit} onRole={setRole} onPrimary={setPrimary} />}
            {tab === "timeline" && <RecordTimeline query={{ contact_id: c.id }} canEdit={canEdit} title={c.name} reloadKey={tlKey} />}
            {tab === "details" && <div className="space-y-4"><Details details={data.details} /><CustomFieldsBox obj="contact" record={c} canEdit={canEdit} /></div>}
            {tab === "links" && <LinksPanel obj="contact" id={c.id} links={data.links} canEdit={canEdit} onChanged={reload} />}
          </Panel>
        </div>
        <div className="min-w-0 space-y-6">
          <Panel title="Account">
            {data.company ? (
              <>
                <Link to={`/admin/crm/accounts/${data.company.id}`} className="flex items-center gap-2 text-sm font-medium hover:underline"><Building2 className="h-4 w-4 text-muted-foreground" />{data.company.name}</Link>
                <p className="mt-1 text-xs text-muted-foreground">{[data.company.country, data.company.owner].filter(Boolean).join(" · ")}</p>
                {c.company_link && <p className="mt-2"><Chip origin={linkOrigin(c.company_link)} confidence={c.company_link.origin === "manual" ? null : c.company_link.confidence}>Linked</Chip></p>}
              </>
            ) : <p className="text-sm text-muted-foreground">Not linked to an account.</p>}
            {canEdit && <Button size="sm" variant="ghost" className="mt-2" onClick={() => setDlg("account")}><Building2 /> {data.company ? "Change account" : "Pick the account"}</Button>}
            {(c.company_history || []).length > 0 && (
              <details className="mt-3 text-xs"><summary className="cursor-pointer text-muted-foreground">Earlier accounts</summary>
                <ul className="mt-1 space-y-0.5 text-muted-foreground">{c.company_history.slice().reverse().map((h, i) => (
                  <li key={i}>{h.company_id ? <Link className="hover:underline" to={`/admin/crm/accounts/${h.company_id}`}>An earlier account</Link> : "No account"} until {fmtDate(h.until)}</li>
                ))}</ul>
              </details>
            )}
          </Panel>
          <Tasks query={{ contact_id: c.id }} label={c.name} prefill={{ contact_id: c.id }} />
          {(data.lead || data.outreach_contact) && (
            <Panel title="Marketing">
              {data.lead && <Link to={`/admin/leads?lead=${data.lead.id}`} className="flex items-center gap-1 text-sm hover:underline">Also a lead · {data.lead.stage}{data.lead.score != null ? ` · score ${data.lead.score}` : ""} <ExternalLink className="h-3 w-3" /></Link>}
              {data.outreach_contact && <p className="mt-1 text-xs text-muted-foreground">EchoLocate contact{data.outreach_contact.suppressed ? " · unsubscribed" : ""}{data.outreach_contact.email_status ? ` · email ${data.outreach_contact.email_status}` : ""}</p>}
            </Panel>
          )}
        </div>
      </div>
      <LogActivityDialog open={!!log} type={log || "call"} onOpenChange={(o) => !o && setLog(null)} target={{ contact_id: c.id }} title={c.name} onLogged={() => { setTab("timeline"); setTlKey((k) => k + 1); }} />
      <EditDialog open={dlg === "edit"} onOpenChange={(o) => !o && setDlg(null)} title="Edit contact" value={c}
        fields={[{ key: "name", label: "Full name" }, { key: "title", label: "Job title" }, { key: "email", label: "Email" }, { key: "phone", label: "Phone" },
          { key: "country", label: "Country", list: "crm-record-countries" }, { key: "owner", label: "Owner", type: "select", options: meta?.owners || [] }]}
        onSave={async (ch) => { await patchCrmContact(c.id, ch); toast.success("Saved"); reload(); }} />
      <datalist id="crm-record-countries">{(meta?.countries || []).map((x) => <option key={x} value={x} />)}</datalist>
      <PickAccountDialog open={dlg === "account"} onOpenChange={(o) => !o && setDlg(null)} title={`Where does ${c.name || "this person"} work?`}
        description="The move is yours: later imports won't move them back. Their earlier account is kept in their history." onPick={moveTo} />
      <AddToDealDialog open={dlg === "deal"} onOpenChange={(o) => !o && setDlg(null)} contact={c} exclude={(data.deals || []).map((d) => d.id)} onDone={reload} />
      <MergeDialog open={dlg === "merge"} onOpenChange={(o) => !o && setDlg(null)} obj="contact" keep={c} onMerged={reload} />
    </div>
  );
};

export default function CrmRecord({ kind }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const { nonce } = useCrm();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    setError(null);
    LOADERS[kind](id).then((d) => {
      setData(d);
      // A merged record answers with the one it was merged into: show that address.
      const real = kind === "account" ? d.company?.id : kind === "company" ? d.organization?.id : d.contact?.id;
      if (real && real !== id) navigate(`/admin/crm/${kind === "account" ? "accounts" : kind === "company" ? "companies" : "contacts"}/${real}`, { replace: true });
    }).catch((e) => setError(e));
  }, [kind, id, nonce, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setData(null); }, [kind, id]);
  const reload = () => setTick((t) => t + 1);
  if (error) {
    const gone = error?.response?.status === 404;
    return <EmptyState icon={CalendarClock} title={gone ? "Not found" : "Couldn't load this record"} body={gone ? "It may have been removed, or it isn't in your scope." : formatApiError(error)}
      action={{ label: kind === "contact" ? "All contacts" : "All accounts", to: kind === "contact" ? "/admin/crm/contacts" : "/admin/crm/accounts" }} />;
  }
  if (!data) return <div className="grid h-60 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>;
  if (kind === "account") return <Account data={data} reload={reload} />;
  if (kind === "company") return <Company data={data} reload={reload} />;
  return <Contact data={data} reload={reload} />;
}

