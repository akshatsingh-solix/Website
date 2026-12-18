// Record pages: an account (a company in one geography), a company (all its accounts) and a contact.
// Each shows its deals, people and open tasks, with buttons to add a deal, a contact or a task.
import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Building2, CalendarClock, Circle, ExternalLink, Globe2, Loader2, Mail, Phone, Plus, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { fetchCrmCompany, fetchCrmContact, fetchCrmOrganization, fetchCrmTasks, formatApiError, patchCrmTask } from "@/lib/adminApi";
import { Badge, Panel, fmtDate } from "@/components/admin/kit";
import { Avatar, EmptyState, KpiCard, undoToast } from "@/components/admin/ui";
import { DealStage, money, num, pct } from "@/components/admin/crmKit";
import { RiskIcons, SyncPill, useCrm } from "@/components/admin/crm/crmShared";

const LOADERS = { account: fetchCrmCompany, company: fetchCrmOrganization, contact: fetchCrmContact };
const ROLE_LABEL = { decision_maker: "Decision maker", champion: "Champion", economic_buyer: "Economic buyer", influencer: "Influencer", user: "User", technical: "Technical", blocker: "Blocker", other: "Other" };
const roleText = (r) => (r ? ROLE_LABEL[r] || r.replace(/_/g, " ") : null);

const Deals = ({ deals, roles }) => {
  const { openDeal } = useCrm();
  if (!deals?.length) return <p className="text-sm text-muted-foreground">No deals yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm" data-testid="crm-record-deals">
        <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          <th className="py-2">Deal</th><th>Stage</th><th>Owner</th><th>Close</th>{roles && <th>Role</th>}<th className="text-right">Amount</th><th className="text-right">Weighted</th>
        </tr></thead>
        <tbody>{deals.map((d) => (
          <tr key={d.id} onClick={() => openDeal(d.id)} className="cursor-pointer border-t border-line/5 hover:bg-line/[0.03]">
            <td className="py-2.5"><span className="flex items-center gap-2"><span className="truncate font-medium">{d.name}</span><RiskIcons deal={d} /></span></td>
            <td><DealStage deal={d} /></td>
            <td className="text-muted-foreground">{d.owner || "—"}</td>
            <td className="text-muted-foreground">{fmtDate(d.closed_on || d.close_date)}</td>
            {roles && <td className="text-muted-foreground">{[roleText(roles[d.id]?.role), roles[d.id]?.primary && "primary"].filter(Boolean).join(" · ") || "—"}</td>}
            <td className="text-right font-mono tabular-nums">{money(d.amount)}</td>
            <td className="text-right font-mono tabular-nums">{d.stage_group === "open" ? money(d.weighted_amount) : "—"}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
};

const Tasks = ({ query, label, prefill }) => {
  const { newRecord } = useCrm();
  const [tasks, setTasks] = useState(undefined);
  const load = useCallback(() => fetchCrmTasks({ ...query, status: "open" }).then((r) => setTasks(r ? r.tasks || [] : null)).catch(() => setTasks(null)), [query]);
  useEffect(() => { load(); }, [load]);
  const done = async (t) => {
    setTasks((ts) => ts.filter((x) => x.id !== t.id));
    try { await patchCrmTask(t.id, { status: "done" }); undoToast(`Done: ${t.title}`, { onUndo: async () => { await patchCrmTask(t.id, { status: "open" }); load(); } }); }
    catch (e) { toast.error(formatApiError(e)); load(); }
  };
  return (
    <Panel title="Tasks" action={tasks !== null && <Button size="sm" variant="ghost" onClick={() => newRecord("task", { ...prefill, label, onCreated: load })}><Plus /> Task</Button>}>
      {tasks === undefined ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : tasks === null ? <p className="text-sm text-muted-foreground">Tasks are not switched on yet.</p>
        : !tasks.length ? <p className="text-sm text-muted-foreground">No open tasks.</p> : (
          <ul className="space-y-1">{tasks.map((t) => (
            <li key={t.id} className="flex items-center gap-2 text-sm">
              <button type="button" aria-label="Mark done" onClick={() => done(t)} className="text-muted-foreground hover:text-teal"><Circle className="h-4 w-4" /></button>
              <span className="min-w-0 flex-1 truncate">{t.title}</span>
              <span className={t.bucket === "overdue" ? "text-xs text-red-300" : "text-xs text-muted-foreground"}>{fmtDate(t.due_at)}</span>
            </li>
          ))}</ul>
        )}
    </Panel>
  );
};

const Details = ({ details }) => (details?.length ? (
  <Panel title="Details">
    <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">{details.map((x) => (
      <div key={x.key} className="min-w-0"><dt className="text-xs text-muted-foreground">{x.label}</dt><dd className="truncate">{Array.isArray(x.value) ? x.value.join(", ") : String(x.value)}</dd></div>
    ))}</dl>
  </Panel>
) : null);

const Header = ({ icon: Icon, title, sub, badges, actions }) => (
  <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
    <div className="flex min-w-0 items-start gap-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-line/10 bg-line/5"><Icon className="h-5 w-5 text-muted-foreground" /></span>
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-medium tracking-tight sm:text-3xl">{title}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">{sub}{badges}</p>
      </div>
    </div>
    <div className="flex flex-wrap gap-2">{actions}</div>
  </div>
);

const Account = ({ data, canEdit }) => {
  const { newRecord } = useCrm();
  const [params, setParams] = useSearchParams();
  const c = data.company;
  const t = data.totals || {};
  useEffect(() => {
    if (params.get("new") !== "deal" || !canEdit) return;
    newRecord("deal", { account: c });
    const n = new URLSearchParams(params); n.delete("new"); setParams(n, { replace: true });
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = (data.deals || []).filter((d) => d.stage_group === "open");
  return (
    <div data-testid="crm-account">
      <Header icon={Building2} title={c.name}
        sub={<>{data.organization && <Link to={`/admin/crm/companies/${data.organization.id}`} className="hover:underline">{data.organization.name}</Link>}{data.organization && <span>›</span>}<span>{[c.country, c.region].filter(Boolean).join(" · ") || "No country"}</span>{c.domain && <span>· {c.domain}</span>}{c.owner && <span>· {c.owner}</span>}</>}
        badges={<>{c.is_customer && <Badge className="border-emerald-400/40 bg-emerald-400/10 text-emerald-200">Customer</Badge>}{data.placeholder && <Badge className="border-amber-400/40 bg-amber-400/10 text-amber-200">Account to check</Badge>}<SyncPill deal={c} /></>}
        actions={canEdit && <>
          <Button size="sm" onClick={() => newRecord("deal", { account: c })}><Plus /> Deal</Button>
          <Button size="sm" variant="outline" onClick={() => newRecord("contact", { account: c })}><Plus /> Contact</Button>
        </>} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Won" value={money(t.won_amount)} sub={`${num(t.won_count)} deals`} accent="#199e70" />
        <KpiCard label="Open" value={money(t.open_amount)} sub={`${num(open.length)} deals · ${money(t.weighted_amount)} weighted`} accent="#3987e5" />
        <KpiCard label="Win rate" value={t.win_rate != null ? pct(t.win_rate) : "—"} sub="By number of deals closed" accent="#d95926" />
        <KpiCard label="People" value={num((data.contacts || []).length)} sub={data.siblings?.length ? `${data.siblings.length} other accounts in the company` : "Only account in the company"} accent="#8b7cf6" />
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <Panel title="Deals" sub="Open first"><Deals deals={[...(data.deals || [])].sort((a, b) => (a.stage_group === "open" ? 0 : 1) - (b.stage_group === "open" ? 0 : 1))} /></Panel>
          <Details details={data.details} />
        </div>
        <div className="min-w-0 space-y-6">
          <Panel title="People">
            {!data.contacts?.length ? <p className="text-sm text-muted-foreground">No contacts yet.</p> : (
              <ul className="space-y-1.5">{data.contacts.map((p) => (
                <li key={p.id}><Link to={`/admin/crm/contacts/${p.id}`} className="flex items-center gap-2 rounded-lg px-1 py-1 text-sm hover:bg-line/5">
                  <Avatar name={p.name} email={p.email} size={26} />
                  <span className="min-w-0 flex-1"><span className="block truncate">{p.name || p.email}</span><span className="block truncate text-xs text-muted-foreground">{[p.title, ...(p.deal_roles || []).map((r) => roleText(r.role)).filter(Boolean)].filter(Boolean).join(" · ") || "—"}</span></span>
                </Link></li>
              ))}</ul>
            )}
          </Panel>
          <Tasks query={{ company_id: c.id }} label={c.name} prefill={{ company_id: c.id }} />
          {data.siblings?.length > 0 && (
            <Panel title="Other accounts in this company">
              <ul className="space-y-1 text-sm">{data.siblings.map((s) => (
                <li key={s.id}><Link to={`/admin/crm/accounts/${s.id}`} className="flex justify-between gap-2 hover:underline"><span className="truncate">{s.name} <span className="text-muted-foreground">· {s.country || "—"}</span></span><span className="font-mono text-xs">{money(s.open_amount)}</span></Link></li>
              ))}</ul>
            </Panel>
          )}
          {data.radar && <Panel title="Radar"><Link to={`/admin/radar?account=${data.radar.id}`} className="inline-flex items-center gap-1 text-sm hover:underline">{data.radar.name} <ExternalLink className="h-3 w-3" /></Link></Panel>}
        </div>
      </div>
    </div>
  );
};

const Company = ({ data, canEdit }) => {
  const { newRecord } = useCrm();
  const o = data.organization;
  const t = data.totals || {};
  return (
    <div data-testid="crm-company">
      <Header icon={Globe2} title={o.name} sub={<span>{[o.domain, `${num(t.accounts)} accounts`, `${num(t.contacts)} people`].filter(Boolean).join(" · ")}</span>}
        actions={canEdit && <Button size="sm" variant="outline" onClick={() => newRecord("account", { organization_id: o.id, name: o.name })}><Plus /> Account</Button>} />
      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Won" value={money(t.won_amount)} sub={`${num(t.won_count)} deals`} accent="#199e70" />
        <KpiCard label="Open" value={money(t.open_amount)} sub={`${money(t.weighted_amount)} weighted`} accent="#3987e5" />
        <KpiCard label="Win rate" value={t.win_rate != null ? pct(t.win_rate) : "—"} accent="#d95926" />
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel title="Accounts" sub="One per geography">
          {!data.accounts?.length ? <p className="text-sm text-muted-foreground">No accounts yet.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-2">Account</th><th>Country</th><th>Owner</th><th className="text-right">Won</th><th className="text-right">Open</th></tr></thead>
              <tbody>{data.accounts.map((a) => (
                <tr key={a.id} className="border-t border-line/5">
                  <td className="py-2"><Link to={`/admin/crm/accounts/${a.id}`} className="font-medium hover:underline">{a.name}</Link></td>
                  <td className="text-muted-foreground">{a.country || "—"}</td><td className="text-muted-foreground">{a.owner || "—"}</td>
                  <td className="text-right font-mono tabular-nums">{money(a.won_amount)}</td><td className="text-right font-mono tabular-nums">{money(a.open_amount)}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </Panel>
        <Panel title="By geography">
          <ul className="space-y-2 text-sm">{(data.by_geography || []).map((g) => (
            <li key={g.country} className="flex justify-between gap-2"><span className="truncate">{g.country} <span className="text-muted-foreground">· {g.accounts} account{g.accounts === 1 ? "" : "s"}</span></span><span className="font-mono text-xs">{money(g.open_amount)} open</span></li>
          ))}</ul>
        </Panel>
      </div>
      {data.deals?.length > 0 && <Panel className="mt-6" title="Deals"><Deals deals={data.deals} /></Panel>}
    </div>
  );
};

const Contact = ({ data }) => {
  const c = data.contact;
  const roles = Object.fromEntries((data.deals || []).map((d) => [d.id, { role: d.role, primary: d.primary }]));
  return (
    <div data-testid="crm-contact">
      <Header icon={UserRound} title={c.name || c.email}
        sub={<>{c.title && <span>{c.title}</span>}{data.company && <><span>at</span><Link to={`/admin/crm/accounts/${data.company.id}`} className="hover:underline">{data.company.name}</Link></>}</>}
        badges={<SyncPill deal={c} />}
        actions={<>
          {c.email && <Button asChild size="sm" variant="outline"><a href={`mailto:${c.email}`}><Mail /> Email</a></Button>}
          {c.phone && <Button asChild size="sm" variant="outline"><a href={`tel:${c.phone}`}><Phone /> Call</a></Button>}
        </>} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <Panel title="Deals" sub="With this person's role on each"><Deals deals={data.deals} roles={roles} /></Panel>
          <Details details={data.details} />
        </div>
        <div className="min-w-0 space-y-6">
          <Panel title="Contact">
            <dl className="space-y-2 text-sm">
              {[["Email", c.email], ["Phone", c.phone], ["Owner", c.owner], ["Last activity", c.last_activity && fmtDate(c.last_activity)]].filter(([, x]) => x).map(([k, x]) => (
                <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="truncate">{x}</dd></div>
              ))}
            </dl>
            {data.lead && <Link to={`/admin/leads?lead=${data.lead.id}`} className="mt-3 inline-flex items-center gap-1 text-xs text-primary-ink hover:underline">Also a lead <ExternalLink className="h-3 w-3" /></Link>}
          </Panel>
          <Tasks query={{ contact_id: c.id }} label={c.name} prefill={{ contact_id: c.id }} />
        </div>
      </div>
    </div>
  );
};

export default function CrmRecord({ kind }) {
  const { id } = useParams();
  const { canEdit, nonce } = useCrm();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    setData(null); setError(null);
    LOADERS[kind](id).then(setData).catch((e) => setError(e));
  }, [kind, id, nonce]);
  if (error) {
    const gone = error?.response?.status === 404;
    return <EmptyState icon={CalendarClock} title={gone ? "Not found" : "Couldn't load this record"} body={gone ? "It may have been merged or removed, or it isn't in your scope." : formatApiError(error)}
      action={{ label: kind === "contact" ? "All contacts" : "All accounts", to: kind === "contact" ? "/admin/crm/contacts" : "/admin/crm/accounts" }} />;
  }
  if (!data) return <div className="grid h-60 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>;
  if (kind === "account") return <Account data={data} canEdit={canEdit} />;
  if (kind === "company") return <Company data={data} canEdit={canEdit} />;
  return <Contact data={data} />;
}
