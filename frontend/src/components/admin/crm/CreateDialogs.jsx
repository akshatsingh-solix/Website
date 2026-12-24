// Quick create dialogs for the CRM "+ New" menu: company, account, contact and task, each with a warning when a
// similar record already exists (checked as you type, and again by the server, which answers 409 with the duplicates).
// Also the account and contact pickers the new-deal wizard uses.
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Building2, Check, Loader2, Search, UserRound } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  createCrmCompany, createCrmContact, createCrmOrganization, createCrmTask, fetchCrmCompanies, fetchCrmContacts, fetchCrmDeals, fetchCrmOrganizations, formatApiError,
} from "@/lib/adminApi";
import { inputCls, selectCls } from "@/components/admin/kit";
import { money } from "@/components/admin/crmKit";
import { Warn, todayIso, useCrm } from "@/components/admin/crm/crmShared";

const Field = ({ label, children, hint }) => (
  <label className="block text-xs text-muted-foreground">{label}{children}{hint && <span className="mt-1 block text-[11px]">{hint}</span>}</label>
);

/** Records that look like the one being typed, from a list endpoint, after a short pause. */
const useSimilar = (fetcher, term, enabled = true) => {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    const t = (term || "").trim();
    if (!enabled || t.length < 3) { setRows([]); return undefined; }
    const h = setTimeout(() => fetcher(t).then(setRows).catch(() => setRows([])), 350);
    return () => clearTimeout(h);
  }, [term, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return rows;
};
const similarAccounts = (q) => fetchCrmCompanies({ q, per_page: 5 }).then((r) => r.companies || []);
const similarOrgs = (q) => fetchCrmOrganizations({ q }).then((r) => (r.organizations || r.items || []).slice(0, 5));
const similarContacts = (q) => fetchCrmContacts({ q, per_page: 5 }).then((r) => r.contacts || []);

const Similar = ({ rows, kind, onClose }) => (rows.length ? (
  <Warn>
    <p>{rows.length === 1 ? "A similar record already exists:" : "Similar records already exist:"}</p>
    <ul className="mt-1 space-y-0.5">{rows.map((r) => (
      <li key={r.id}>
        <Link className="underline" onClick={onClose} to={kind === "contact" ? `/admin/crm/contacts/${r.id}` : kind === "organization" ? `/admin/crm/companies/${r.id}` : `/admin/crm/accounts/${r.id}`}>{r.name || r.email}</Link>
        <span className="text-amber-100/70"> {[r.country, r.domain, r.email, r.company_name].filter(Boolean).join(" · ")}</span>
      </li>
    ))}</ul>
  </Warn>
) : null);

/** A 409 from the server: its duplicates, so the person can open one or create anyway. */
const dupsOf = (e) => (e?.response?.status === 409 ? e.response.data?.detail?.duplicates || [] : null);

const Shell = ({ open, onOpenChange, title, sub, children, onSave, busy, ok, saveLabel = "Create", testId }) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-lg border-line/10 bg-background text-foreground" data-testid={testId}>
      <DialogHeader><DialogTitle className="font-display">{title}</DialogTitle>{sub && <DialogDescription>{sub}</DialogDescription>}</DialogHeader>
      <div className="grid gap-3">{children}</div>
      <DialogFooter>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button onClick={onSave} disabled={busy || !ok} data-testid={`${testId}-save`}>{busy && <Loader2 className="animate-spin" />} {saveLabel}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);

// --- Pickers ----------------------------------------------------------------------------------------------------------

/** Search and pick an account. `value` is the picked account ({id, name, country}) or null. */
export const AccountPicker = ({ value, onChange, autoFocus, testId = "crm-account-picker" }) => {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState(null);
  useEffect(() => {
    if (value) return undefined;
    const h = setTimeout(() => fetchCrmCompanies({ q: q.trim() || undefined, per_page: 8, status: q.trim() ? "" : "has_deals" }).then((r) => setRows(r.companies || [])).catch(() => setRows([])), 250);
    return () => clearTimeout(h);
  }, [q, value]);
  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border border-teal/40 bg-teal/5 px-3 py-2 text-sm" data-testid={`${testId}-picked`}>
        <span className="flex min-w-0 items-center gap-2"><Building2 className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="truncate">{value.name}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{[value.country, value.domain].filter(Boolean).join(" · ")}</span></span>
        <Button size="sm" variant="ghost" onClick={() => onChange(null)}>Change</Button>
      </div>
    );
  }
  return (
    <div data-testid={testId}>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input autoFocus={autoFocus} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search accounts by name or domain" className={cn(inputCls, "pl-9")} data-testid={`${testId}-q`} />
      </div>
      <ul className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-line/10">
        {rows === null ? <li className="p-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /></li>
          : !rows.length ? <li className="p-3 text-sm text-muted-foreground">No accounts match.</li>
            : rows.map((c) => (
              <li key={c.id}><button type="button" onClick={() => onChange(c)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-line/5">
                <span className="min-w-0"><span className="block truncate">{c.name}{c.placeholder ? <span className="ml-1 text-xs text-amber-300">(to check)</span> : null}</span>
                  <span className="block truncate text-xs text-muted-foreground">{[c.country, c.domain, c.owner].filter(Boolean).join(" · ") || "No details"}</span></span>
                <span className="shrink-0 font-mono text-xs text-muted-foreground">{c.open_amount ? `${money(c.open_amount)} open` : ""}</span>
              </button></li>
            ))}
      </ul>
    </div>
  );
};

/** Pick a contact of an account, or create one inline. `onChange(contact)`. */
export const ContactPicker = ({ account, value, onChange, start, testId = "crm-contact-picker" }) => {
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(!!start); // `start`: the person to add (the lead a deal is made from), filled in and ready to check
  const [form, setForm] = useState({ name: "", email: "", title: "", ...start });
  const [busy, setBusy] = useState(false);
  const [dups, setDups] = useState(null);
  useEffect(() => {
    if (!account) return;
    setRows(null);
    fetchCrmContacts({ company_id: account.id, per_page: 100 }).then((r) => setRows(r.contacts || [])).catch(() => setRows([]));
  }, [account]);
  const shown = (rows || []).filter((c) => !q.trim() || `${c.name} ${c.email} ${c.title}`.toLowerCase().includes(q.trim().toLowerCase()));
  const create = async (force = false) => {
    setBusy(true);
    try {
      const c = await createCrmContact({ ...form, email: form.email || undefined, title: form.title || undefined, company_id: account.id, force });
      setRows((r) => [c, ...(r || [])]);
      onChange(c);
      setAdding(false);
      setDups(null);
      setForm({ name: "", email: "", title: "" });
    } catch (e) {
      const d = dupsOf(e);
      if (d) setDups(d); else toast.error(formatApiError(e));
    } finally { setBusy(false); }
  };
  return (
    <div data-testid={testId}>
      {!adding && (
        <>
          {(rows || []).length > 6 && <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter people" className={cn(inputCls, "mb-2")} />}
          <ul className="max-h-56 overflow-y-auto rounded-xl border border-line/10">
            {rows === null ? <li className="p-3"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></li>
              : !shown.length ? <li className="p-3 text-sm text-muted-foreground">No people on this account yet. Add the person you are talking to.</li>
                : shown.map((c) => (
                  <li key={c.id}><button type="button" onClick={() => onChange(c)} className={cn("flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-line/5", value?.id === c.id && "bg-teal/10")}>
                    <UserRound className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1"><span className="block truncate">{c.name || c.email}</span><span className="block truncate text-xs text-muted-foreground">{[c.title, c.email].filter(Boolean).join(" · ")}</span></span>
                    {value?.id === c.id && <Check className="h-4 w-4 text-teal" />}
                  </button></li>
                ))}
          </ul>
          <Button size="sm" variant="outline" className="mt-2" onClick={() => setAdding(true)} data-testid={`${testId}-add`}>Add a new person</Button>
        </>
      )}
      {adding && (
        <div className="grid gap-2 rounded-xl border border-line/10 p-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Full name" className={inputCls} data-testid={`${testId}-name`} />
            <Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Email" className={inputCls} />
          </div>
          <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Job title (optional)" className={inputCls} />
          {dups?.length > 0 && <Warn>Someone with this email already exists: {dups.map((d) => d.name || d.email).join(", ")}. Pick them from the list, or add anyway.</Warn>}
          <div className="flex gap-2">
            <Button size="sm" disabled={busy || !form.name.trim()} onClick={() => create(!!dups)} data-testid={`${testId}-create`}>{busy && <Loader2 className="animate-spin" />} {dups ? "Add anyway" : "Add person"}</Button>
            <Button size="sm" variant="ghost" onClick={() => { setAdding(false); setDups(null); }}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
};

// --- Dialogs ----------------------------------------------------------------------------------------------------------

export const NewCompanyDialog = ({ open, onOpenChange }) => {
  const navigate = useNavigate();
  const [f, setF] = useState({ name: "", domain: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setF({ name: "", domain: "" }); }, [open]);
  const similar = useSimilar(similarOrgs, f.name, open);
  const save = async () => {
    setBusy(true);
    try {
      const o = await createCrmOrganization({ name: f.name.trim(), domain: f.domain.trim() || undefined });
      toast.success("Company created. Add its accounts by geography.");
      onOpenChange(false);
      const id = o?.organization?.id || o?.id;
      if (id) navigate(`/admin/crm/companies/${id}`);
    } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(false); }
  };
  return (
    <Shell open={open} onOpenChange={onOpenChange} title="New company" sub="A company groups its accounts in different countries." onSave={save} busy={busy} ok={f.name.trim()} testId="crm-new-company">
      <Field label="Name"><Input autoFocus className={cn(inputCls, "mt-1")} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Website domain (optional)"><Input className={cn(inputCls, "mt-1")} value={f.domain} placeholder="example.com" onChange={(e) => setF({ ...f, domain: e.target.value })} /></Field>
      <Similar rows={similar} kind="organization" onClose={() => onOpenChange(false)} />
    </Shell>
  );
};

export const NewAccountDialog = ({ open, onOpenChange, prefill }) => {
  const navigate = useNavigate();
  const { meta } = useCrm();
  const [f, setF] = useState({});
  const [orgs, setOrgs] = useState([]);
  const [dups, setDups] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setF({ name: prefill?.name || "", domain: "", country: "", owner: "", organization_id: prefill?.organization_id || "" });
    setDups(null);
    fetchCrmOrganizations({}).then((r) => setOrgs(r.organizations || r.items || [])).catch(() => setOrgs([]));
  }, [open, prefill]);
  const similar = useSimilar(similarAccounts, f.name, open && !dups);
  const save = async () => {
    setBusy(true);
    try {
      let org = f.organization_id;
      if (org === "__new") org = (await createCrmOrganization({ name: (f.new_org || f.name).trim(), domain: f.domain?.trim() || undefined })).organization?.id;
      const body = Object.fromEntries(Object.entries({ ...f, organization_id: org, new_org: undefined, force: !!dups }).filter(([, v]) => v !== "" && v !== undefined));
      const a = await createCrmCompany(body);
      toast.success("Account created");
      onOpenChange(false);
      if (prefill?.onCreated) prefill.onCreated(a); else if (a?.id) navigate(`/admin/crm/accounts/${a.id}`);
    } catch (e) {
      const d = dupsOf(e);
      if (d) setDups(d); else toast.error(formatApiError(e));
    } finally { setBusy(false); }
  };
  return (
    <Shell open={open} onOpenChange={onOpenChange} title="New account" sub="An account is one company in one geography: it holds deals and people." onSave={save} busy={busy}
      ok={f.name?.trim() && (!f.organization_id || f.country?.trim())} saveLabel={dups ? "Create anyway" : "Create"} testId="crm-new-account">
      <Field label="Name"><Input autoFocus className={cn(inputCls, "mt-1")} value={f.name || ""} onChange={(e) => { setF({ ...f, name: e.target.value }); setDups(null); }} data-testid="crm-new-account-name" /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Website domain"><Input className={cn(inputCls, "mt-1")} value={f.domain || ""} placeholder="example.com" onChange={(e) => setF({ ...f, domain: e.target.value })} /></Field>
        <Field label={f.organization_id ? "Country (required)" : "Country"}>
          <Input className={cn(inputCls, "mt-1")} list="crm-countries" value={f.country || ""} onChange={(e) => setF({ ...f, country: e.target.value })} />
          <datalist id="crm-countries">{(meta?.countries || []).map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Company (optional)">
          <select className={cn(selectCls, "mt-1 w-full")} value={f.organization_id || ""} onChange={(e) => setF({ ...f, organization_id: e.target.value })}>
            <option value="">Not part of a company</option>
            <option value="__new">+ New company…</option>
            {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          {f.organization_id === "__new" && <Input className={cn(inputCls, "mt-1")} placeholder="Company name" value={f.new_org ?? f.name ?? ""} onChange={(e) => setF({ ...f, new_org: e.target.value })} />}
        </Field>
        <Field label="Owner">
          <select className={cn(selectCls, "mt-1 w-full")} value={f.owner || ""} onChange={(e) => setF({ ...f, owner: e.target.value })}>
            <option value="">Me</option>
            {(meta?.owners || []).map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </Field>
      </div>
      {dups ? <Similar rows={dups} kind="company" onClose={() => onOpenChange(false)} /> : <Similar rows={similar} kind="company" onClose={() => onOpenChange(false)} />}
    </Shell>
  );
};

export const NewContactDialog = ({ open, onOpenChange, prefill }) => {
  const navigate = useNavigate();
  const [account, setAccount] = useState(null);
  const [f, setF] = useState({});
  const [dups, setDups] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setAccount(prefill?.account || null); setF({ name: "", email: "", title: "", phone: "" }); setDups(null); } }, [open, prefill]);
  const similar = useSimilar(similarContacts, f.email || f.name, open && !dups);
  const save = async () => {
    setBusy(true);
    try {
      const body = Object.fromEntries(Object.entries({ ...f, company_id: account?.id, force: !!dups }).filter(([, v]) => v !== "" && v !== undefined));
      const c = await createCrmContact(body);
      toast.success("Contact added");
      onOpenChange(false);
      if (c?.id) navigate(`/admin/crm/contacts/${c.id}`);
    } catch (e) {
      const d = dupsOf(e);
      if (d) setDups(d); else toast.error(formatApiError(e));
    } finally { setBusy(false); }
  };
  return (
    <Shell open={open} onOpenChange={onOpenChange} title="New contact" sub="Every person belongs to an account." onSave={save} busy={busy} ok={f.name?.trim() && account}
      saveLabel={dups ? "Add anyway" : "Add contact"} testId="crm-new-contact">
      <Field label="Account"><div className="mt-1"><AccountPicker value={account} onChange={setAccount} /></div></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name"><Input className={cn(inputCls, "mt-1")} value={f.name || ""} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Email"><Input className={cn(inputCls, "mt-1")} value={f.email || ""} onChange={(e) => { setF({ ...f, email: e.target.value }); setDups(null); }} /></Field>
        <Field label="Job title"><Input className={cn(inputCls, "mt-1")} value={f.title || ""} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Phone"><Input className={cn(inputCls, "mt-1")} value={f.phone || ""} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
      </div>
      {dups ? <Similar rows={dups} kind="contact" onClose={() => onOpenChange(false)} /> : <Similar rows={similar} kind="contact" onClose={() => onOpenChange(false)} />}
    </Shell>
  );
};

const TASK_TYPES = [{ key: "call", label: "Call" }, { key: "email", label: "Email" }, { key: "meeting", label: "Meeting" }, { key: "todo", label: "To-do" }];

/** Search deals and contacts to link a task or meeting to; `value` is { obj, id, name } or null. */
/** Search a deal or a person to link something to; `value` is { obj, id, name } or null. */
export const RecordSearch = ({ value, onChange, placeholder = "Search a deal or a person (optional)" }) => {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState([]);
  useEffect(() => {
    const t = q.trim();
    if (value || t.length < 2) { setRows([]); return undefined; }
    const h = setTimeout(async () => {
      const [d, c] = await Promise.all([
        fetchCrmDeals({ q: t, per_page: 5, sort: "-amount" }).then((r) => r.deals || []).catch(() => []),
        fetchCrmContacts({ q: t, per_page: 5 }).then((r) => r.contacts || []).catch(() => []),
      ]);
      setRows([...d.map((x) => ({ obj: "deal", id: x.id, name: x.name, sub: [x.company_name, x.stage_label].filter(Boolean).join(" · ") })),
        ...c.map((x) => ({ obj: "contact", id: x.id, name: x.name || x.email, sub: [x.title, x.company_name].filter(Boolean).join(" · ") }))]);
    }, 250);
    return () => clearTimeout(h);
  }, [q, value]);
  if (value) {
    return (
      <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-teal/40 bg-teal/5 px-3 py-2 text-sm">
        <span className="truncate">{value.obj === "deal" ? "Deal" : "Contact"}: {value.name}</span>
        <Button size="sm" variant="ghost" onClick={() => onChange(null)}>Change</Button>
      </div>
    );
  }
  return (
    <div className="mt-1">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className={inputCls} data-testid="crm-task-record-q" />
      {rows.length > 0 && (
        <ul className="mt-1 max-h-48 overflow-y-auto rounded-xl border border-line/10">{rows.map((r) => (
          <li key={`${r.obj}:${r.id}`}><button type="button" onClick={() => onChange(r)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-line/5">
            <span className="w-14 shrink-0 font-mono text-[10px] uppercase text-muted-foreground">{r.obj === "deal" ? "Deal" : "Person"}</span>
            <span className="min-w-0"><span className="block truncate">{r.name}</span>{r.sub && <span className="block truncate text-xs text-muted-foreground">{r.sub}</span>}</span>
          </button></li>
        ))}</ul>
      )}
    </div>
  );
};

/**
 * A task or meeting. `prefill`: { type?, title?, due_at? (YYYY-MM-DD or YYYY-MM-DDTHH:MM), deal_id?, contact_id?, company_id?, label?, onCreated? }.
 * Without a record in the prefill, the person can link it to a deal or contact here.
 */
export const NewTaskDialog = ({ open, onOpenChange, prefill }) => {
  const [f, setF] = useState({});
  const [rec, setRec] = useState(null);
  const [busy, setBusy] = useState(false);
  const fixed = prefill?.deal_id || prefill?.contact_id || prefill?.company_id;
  useEffect(() => {
    if (!open) return;
    const due = prefill?.due_at || todayIso();
    setF({ type: prefill?.type || "call", title: prefill?.title || "", due_at: due.slice(0, 10), time: due.length > 10 ? due.slice(11, 16) : "", priority: "medium", notes: "" });
    setRec(null);
  }, [open, prefill]);
  const save = async () => {
    setBusy(true);
    try {
      const target = fixed ? { ...(prefill?.deal_id ? { deal_id: prefill.deal_id } : {}), ...(prefill?.contact_id ? { contact_id: prefill.contact_id } : {}),
        ...(prefill?.company_id ? { company_id: prefill.company_id } : {}) } : rec ? { [`${rec.obj}_id`]: rec.id } : {};
      const t = await createCrmTask({ type: f.type, title: f.title.trim(), priority: f.priority, ...(f.due_at ? { due_at: f.time ? `${f.due_at}T${f.time}:00` : f.due_at } : {}),
        ...(f.notes?.trim() ? { notes: f.notes.trim() } : {}), ...target });
      toast.success(f.type === "meeting" ? "Meeting booked" : "Task added");
      onOpenChange(false);
      prefill?.onCreated?.(t);
    } catch (e) {
      toast.error(e?.response?.status === 404 ? "Tasks are not switched on yet." : formatApiError(e));
    } finally { setBusy(false); }
  };
  const meeting = f.type === "meeting";
  return (
    <Shell open={open} onOpenChange={onOpenChange} title={meeting ? "Book a meeting" : "New task"} sub={prefill?.label} onSave={save} busy={busy} ok={f.title?.trim()}
      saveLabel={meeting ? "Book it" : "Add task"} testId="crm-new-task">
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Type"><select className={cn(selectCls, "mt-1 w-full")} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{TASK_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select></Field>
        <Field label={meeting ? "Day" : "Due"}><Input type="date" className={cn(inputCls, "mt-1")} value={f.due_at || ""} onChange={(e) => setF({ ...f, due_at: e.target.value })} /></Field>
        <Field label={meeting ? "Time" : "Time (optional)"}><Input type="time" className={cn(inputCls, "mt-1")} value={f.time || ""} onChange={(e) => setF({ ...f, time: e.target.value })} /></Field>
        <Field label="Priority"><select className={cn(selectCls, "mt-1 w-full")} value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></Field>
      </div>
      <Field label={meeting ? "What the meeting is about" : "What to do"}><Input autoFocus className={cn(inputCls, "mt-1")} value={f.title || ""} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder={meeting ? "e.g. Demo for the IT team" : "e.g. Send the proposal"} /></Field>
      {!fixed && <Field label="Linked to"><RecordSearch value={rec} onChange={setRec} /></Field>}
      <Field label="Notes (optional)"><Input className={cn(inputCls, "mt-1")} value={f.notes || ""} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
    </Shell>
  );
};
