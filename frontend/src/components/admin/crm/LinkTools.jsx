// Link tools for every CRM record: link chips that say who made each link (Digiprise, you, someone, MarkHub's matching),
// pin / unlink / accept / reject, "change account", "link a person", "group under a company", and merging duplicates.
// Merging never deletes: the merged records stay, marked as merged, and their links and Digiprise IDs move to the kept one.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Building, Building2, Check, Loader2, Merge, Pin, PinOff, Search, Unlink, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  createCrmOrganization, deleteCrmLink, fetchCrmCompanies, fetchCrmContacts, fetchCrmOrganizations, formatApiError, mergeCrmCompanies, mergeCrmContacts,
  mergeCrmOrganizations, patchCrmLink, reviewCrmLink,
} from "@/lib/adminApi";
import { inputCls, selectCls } from "@/components/admin/kit";
import { Chip, undoToast } from "@/components/admin/ui";
import { money } from "@/components/admin/crmKit";
import { Warn } from "@/components/admin/crm/crmShared";
import { AccountPicker } from "@/components/admin/crm/CreateDialogs";

export const ROLE_LABEL = {
  primary: "Primary", champion: "Champion", economic_buyer: "Economic buyer", decision_maker: "Decision maker", technical_buyer: "Technical buyer",
  influencer: "Influencer", user: "User", blocker: "Blocker", other: "Other",
};
export const roleText = (r) => (r ? ROLE_LABEL[r] || r.replace(/_/g, " ") : null);
export const KIND_LABEL = { deal_account: "Deal → account", deal_contact: "Deal → person", contact_account: "Person → account", account_org: "Account → company" };
export const pathFor = (obj, id) => (obj === "deal" ? `/admin/crm/deals/${id}` : obj === "contact" ? `/admin/crm/contacts/${id}`
  : obj === "organization" ? `/admin/crm/companies/${id}` : `/admin/crm/accounts/${id}`);
const OBJ_ICON = { company: Building2, contact: UserRound, organization: Building };

/** Who made a link, in words: Digiprise, you, a colleague, or MarkHub's matching. */
export const linkedByText = (l) => (l?.linked_by === "Digiprise" ? "Digiprise" : l?.linked_by === "you" ? "a person" : l?.linked_by === "manual" ? "a person" : "MarkHub's matching");

/** A link as a chip: the other record's name, who linked it and how sure. */
export const LinkChip = ({ link, side = "to", className }) => {
  const other = link[side] || {};
  const Icon = OBJ_ICON[other.obj];
  return (
    <Chip icon={Icon} origin={link.linked_by} confidence={link.origin === "manual" ? null : link.confidence} className={className}
      tone={link.status === "suggested" ? "amber" : link.origin === "manual" ? "violet" : undefined}
      title={`Linked by ${linkedByText(link)}${link.confidence != null && link.origin !== "manual" ? ` · ${Math.round(link.confidence * 100)}% sure` : ""}${link.pinned ? " · pinned" : ""}${(link.evidence || []).length ? ` · ${link.evidence.join(", ").replace(/_/g, " ")}` : ""}`}>
      <Link to={pathFor(other.obj, other.id)} className="hover:underline">{other.name || other.email || "Unnamed"}</Link>
    </Chip>
  );
};

/**
 * Every link of a record, grouped by kind, with the actions a person can take: pin (keep it whatever imports say),
 * unlink (a Digiprise or matched link is remembered as wrong), and accept or reject a suggestion.
 */
export const LinksPanel = ({ obj, id, links, canEdit, onChanged }) => {
  const [busy, setBusy] = useState(null);
  const rows = (links || []).filter((l) => l.status !== "rejected");
  const act = async (l, fn, ok) => {
    setBusy(l.id);
    try { await fn(); if (ok) toast.success(ok); onChanged?.(); } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(null); }
  };
  if (!rows.length) return <p className="text-sm text-muted-foreground">No links yet.</p>;
  const groups = {};
  rows.forEach((l) => { (groups[l.kind] = groups[l.kind] || []).push(l); });
  return (
    <div className="space-y-4" data-testid="crm-links-panel">
      {Object.entries(groups).map(([kind, ls]) => (
        <div key={kind}>
          <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{KIND_LABEL[kind] || kind}</p>
          <ul className="space-y-1.5">{ls.map((l) => {
            const side = l.from?.id === id && l.from?.obj === obj ? "to" : "from";
            return (
              <li key={l.id} className="flex flex-wrap items-center gap-2 text-sm">
                <LinkChip link={l} side={side} />
                {l.role && <span className="text-xs text-muted-foreground">{roleText(l.role)}</span>}
                {l.primary && <span className="text-xs text-emerald-300">primary</span>}
                {l.status === "suggested" && <span className="text-xs text-amber-300">suggested</span>}
                {l.pinned && <Pin className="h-3 w-3 text-muted-foreground" aria-label="Pinned" />}
                {canEdit && (
                  <span className="ml-auto flex items-center gap-1">
                    {busy === l.id && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                    {l.status === "suggested" ? (
                      <>
                        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => act(l, () => reviewCrmLink(l.id, { action: "accept" }), "Link accepted")}><Check className="h-3.5 w-3.5" /> Accept</Button>
                        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => act(l, () => reviewCrmLink(l.id, { action: "reject" }), "Suggestion rejected")}><X className="h-3.5 w-3.5" /> Reject</Button>
                      </>
                    ) : (
                      <>
                        <Button size="sm" variant="ghost" className="h-7 px-2" title={l.pinned ? "Let imports and matching change this link again" : "Keep this link whatever imports or matching say"}
                          onClick={() => act(l, () => patchCrmLink(l.id, { pinned: !l.pinned }), l.pinned ? "Unpinned" : "Pinned")}>
                          {l.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}<span className="sr-only">{l.pinned ? "Unpin" : "Pin"}</span>
                        </Button>
                        <Button size="sm" variant="ghost" className="h-7 px-2" title="Unlink"
                          onClick={() => act(l, () => deleteCrmLink(l.id), l.origin === "manual" ? "Unlinked" : "Unlinked. MarkHub won't make this link again.")}>
                          <Unlink className="h-3.5 w-3.5" /><span className="sr-only">Unlink</span>
                        </Button>
                      </>
                    )}
                  </span>
                )}
              </li>
            );
          })}</ul>
        </div>
      ))}
      <p className="text-[11px] text-muted-foreground">Green links are sure, amber ones less so. Pin a link to keep it whatever later imports say.</p>
    </div>
  );
};

const DialogShell = ({ open, onOpenChange, title, description, children, footer, wide, testId }) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className={cn("border-line/10 bg-background text-foreground", wide ? "max-w-2xl" : "max-w-lg")} data-testid={testId}>
      <DialogHeader><DialogTitle className="font-display">{title}</DialogTitle>{description && <DialogDescription>{description}</DialogDescription>}</DialogHeader>
      {children}
      {footer && <DialogFooter>{footer}</DialogFooter>}
    </DialogContent>
  </Dialog>
);

/** Pick an account (search), then `onPick(account)`; used for "change account" on deals and people. */
export const PickAccountDialog = ({ open, onOpenChange, title = "Change account", description, onPick }) => {
  const [acc, setAcc] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setAcc(null); }, [open]);
  const save = async () => {
    setBusy(true);
    try { await onPick(acc); onOpenChange(false); } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(false); }
  };
  return (
    <DialogShell open={open} onOpenChange={onOpenChange} title={title} description={description} testId="crm-pick-account"
      footer={<><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button disabled={!acc || busy} onClick={save}>{busy && <Loader2 className="animate-spin" />} Save</Button></>}>
      <AccountPicker value={acc} onChange={setAcc} autoFocus />
    </DialogShell>
  );
};

/** Pick a company (the group above accounts) or make a new one; `onPick(company)`. */
export const PickCompanyDialog = ({ open, onOpenChange, title = "Group under a company", description, defaultName = "", onPick }) => {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState(null);
  const [pick, setPick] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setQ(defaultName); setPick(null); } }, [open, defaultName]);
  useEffect(() => {
    if (!open) return undefined;
    const h = setTimeout(() => fetchCrmOrganizations({ q: q.trim() || undefined, per_page: 20 }).then((r) => setRows(r.organizations || [])).catch(() => setRows([])), 250);
    return () => clearTimeout(h);
  }, [q, open]);
  const save = async (org) => {
    setBusy(true);
    try {
      const o = org || (await createCrmOrganization({ name: q.trim() })).organization;
      await onPick(o);
      onOpenChange(false);
    } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(false); }
  };
  const exact = (rows || []).some((o) => o.name.toLowerCase() === q.trim().toLowerCase());
  return (
    <DialogShell open={open} onOpenChange={onOpenChange} title={title} description={description || "A company groups its accounts in different countries."} testId="crm-pick-company"
      footer={<><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button disabled={!pick || busy} onClick={() => save(pick)}>{busy && <Loader2 className="animate-spin" />} Save</Button></>}>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setPick(null); }} placeholder="Search companies" className={cn(inputCls, "pl-9")} />
      </div>
      <ul className="max-h-60 overflow-y-auto rounded-xl border border-line/10">
        {rows === null ? <li className="p-3"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></li>
          : !rows.length ? <li className="p-3 text-sm text-muted-foreground">No companies match.</li>
            : rows.map((o) => (
              <li key={o.id}><button type="button" onClick={() => setPick(o)} className={cn("flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-line/5", pick?.id === o.id && "bg-teal/10")}>
                <span className="min-w-0"><span className="block truncate">{o.name}</span><span className="block truncate text-xs text-muted-foreground">{[o.domain, `${o.accounts || 0} account${o.accounts === 1 ? "" : "s"}`, (o.countries || []).join(", ")].filter(Boolean).join(" · ")}</span></span>
                {pick?.id === o.id && <Check className="h-4 w-4 shrink-0 text-teal" />}
              </button></li>
            ))}
      </ul>
      {q.trim().length >= 2 && !exact && (
        <Button variant="outline" size="sm" disabled={busy} onClick={() => save(null)}>Create “{q.trim()}” and group under it</Button>
      )}
    </DialogShell>
  );
};

/** Search people anywhere (in scope) and pick one; `onPick(contact)`. */
export const PickContactDialog = ({ open, onOpenChange, title = "Link a person", description, exclude = [], onPick }) => {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(null);
  useEffect(() => { if (open) { setQ(""); setRows([]); } }, [open]);
  useEffect(() => {
    if (!open || q.trim().length < 2) { setRows([]); return undefined; }
    const h = setTimeout(() => fetchCrmContacts({ q: q.trim(), per_page: 20 }).then((r) => setRows(r.contacts || [])).catch(() => setRows([])), 250);
    return () => clearTimeout(h);
  }, [q, open]);
  const pick = async (c) => {
    setBusy(c.id);
    try { await onPick(c); onOpenChange(false); } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(null); }
  };
  return (
    <DialogShell open={open} onOpenChange={onOpenChange} title={title} description={description} testId="crm-pick-contact">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people by name or email" className={cn(inputCls, "pl-9")} />
      </div>
      <ul className="max-h-72 overflow-y-auto rounded-xl border border-line/10">
        {q.trim().length < 2 ? <li className="p-3 text-sm text-muted-foreground">Type at least two letters.</li>
          : !rows.length ? <li className="p-3 text-sm text-muted-foreground">Nobody matches.</li>
            : rows.filter((c) => !exclude.includes(c.id)).map((c) => (
              <li key={c.id}><button type="button" disabled={!!busy} onClick={() => pick(c)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-line/5">
                <UserRound className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1"><span className="block truncate">{c.name || c.email}</span><span className="block truncate text-xs text-muted-foreground">{[c.title, c.company_name, c.email].filter(Boolean).join(" · ")}</span></span>
                {busy === c.id && <Loader2 className="h-4 w-4 animate-spin" />}
              </button></li>
            ))}
      </ul>
    </DialogShell>
  );
};

const MERGE = {
  company: { word: "accounts", search: (q) => fetchCrmCompanies({ q, per_page: 20 }).then((r) => r.companies || []), merge: mergeCrmCompanies,
    sub: (r) => [r.country, r.domain, r.owner, r.open_amount ? `${money(r.open_amount)} open` : null].filter(Boolean).join(" · ") },
  contact: { word: "people", search: (q) => fetchCrmContacts({ q, per_page: 20 }).then((r) => r.contacts || []), merge: mergeCrmContacts,
    sub: (r) => [r.title, r.company_name, r.email].filter(Boolean).join(" · ") },
  organization: { word: "companies", search: (q) => fetchCrmOrganizations({ q, per_page: 20 }).then((r) => r.organizations || []), merge: mergeCrmOrganizations,
    sub: (r) => [r.domain, `${r.accounts || 0} accounts`].filter(Boolean).join(" · ") },
};

/**
 * Merge duplicates into `keep`. Search the same kind of record, tick the copies, confirm. The copies stay (marked as
 * merged), so nothing is lost; their deals, people, links and Digiprise IDs move to the kept record.
 */
export const MergeDialog = ({ open, onOpenChange, obj, keep, onMerged }) => {
  const cfg = MERGE[obj];
  const [q, setQ] = useState("");
  const [rows, setRows] = useState([]);
  const [picked, setPicked] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setQ(keep?.name || keep?.email || ""); setPicked({}); } }, [open, keep]);
  useEffect(() => {
    if (!open || q.trim().length < 2) { setRows([]); return undefined; }
    const h = setTimeout(() => cfg.search(q.trim()).then((r) => setRows(r.filter((x) => x.id !== keep?.id))).catch(() => setRows([])), 250);
    return () => clearTimeout(h);
  }, [q, open]); // eslint-disable-line react-hooks/exhaustive-deps
  const ids = Object.keys(picked).filter((k) => picked[k]);
  const save = async () => {
    setBusy(true);
    try {
      const r = await cfg.merge({ keep_id: keep.id, merge_ids: ids });
      toast.success(`Merged ${ids.length} into ${keep.name || keep.email}${r?.links_moved ? ` · ${r.links_moved} links moved` : ""}`);
      onOpenChange(false);
      onMerged?.(r);
    } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(false); }
  };
  if (!cfg || !keep) return null;
  return (
    <DialogShell open={open} onOpenChange={onOpenChange} wide title={`Merge duplicate ${cfg.word}`} testId="crm-merge"
      description={`Pick the copies of ${keep.name || keep.email}. They are folded into it: deals, people, links and Digiprise IDs move over. Nothing is deleted.`}
      footer={<><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button disabled={!ids.length || busy} onClick={save} data-testid="crm-merge-confirm">{busy ? <Loader2 className="animate-spin" /> : <Merge />} Merge {ids.length || ""}</Button></>}>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${cfg.word}`} className={cn(inputCls, "pl-9")} />
      </div>
      <ul className="max-h-72 overflow-y-auto rounded-xl border border-line/10">
        {!rows.length ? <li className="p-3 text-sm text-muted-foreground">{q.trim().length < 2 ? "Type at least two letters." : "No other records match."}</li>
          : rows.map((r) => (
            <li key={r.id}><label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-line/5">
              <input type="checkbox" checked={!!picked[r.id]} onChange={(e) => setPicked({ ...picked, [r.id]: e.target.checked })} />
              <span className="min-w-0 flex-1"><span className="block truncate">{r.name || r.email}{r.placeholder && <span className="ml-1 text-xs text-amber-300">(to check)</span>}</span>
                <span className="block truncate text-xs text-muted-foreground">{cfg.sub(r) || "No details"}</span></span>
            </label></li>
          ))}
      </ul>
      {ids.length > 0 && <Warn>Merging {ids.length} record{ids.length > 1 ? "s" : ""} into <b>{keep.name || keep.email}</b>. You can't split them apart from here afterwards.</Warn>}
    </DialogShell>
  );
};

/**
 * A small edit form for a record's own fields. `fields`: [{ key, label, type?: "text"|"select", options?, hint? }].
 * `onSave(changed)` gets only the fields that changed.
 */
export const EditDialog = ({ open, onOpenChange, title, description, fields, value, onSave, testId = "crm-edit" }) => {
  const [f, setF] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setF(Object.fromEntries(fields.map((x) => [x.key, value?.[x.key] ?? ""]))); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = Object.fromEntries(Object.entries(f).filter(([k, v]) => (v ?? "") !== (value?.[k] ?? "")));
  const save = async () => {
    setBusy(true);
    try { await onSave(changed); onOpenChange(false); } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(false); }
  };
  return (
    <DialogShell open={open} onOpenChange={onOpenChange} title={title} description={description} testId={testId}
      footer={<><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button disabled={busy || !Object.keys(changed).length} onClick={save}>{busy && <Loader2 className="animate-spin" />} Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">{fields.map((x) => (
        <label key={x.key} className={cn("text-xs text-muted-foreground", x.wide && "sm:col-span-2")}>{x.label}
          {x.type === "select" ? (
            <select className={cn(selectCls, "mt-1 w-full")} value={f[x.key] ?? ""} onChange={(e) => setF({ ...f, [x.key]: e.target.value })}>
              <option value="">Not set</option>{(x.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          ) : <Input className={cn(inputCls, "mt-1")} list={x.list} value={f[x.key] ?? ""} onChange={(e) => setF({ ...f, [x.key]: e.target.value })} />}
          {x.hint && <span className="mt-1 block text-[11px]">{x.hint}</span>}
        </label>
      ))}</div>
    </DialogShell>
  );
};

/** Unlink with an undo: `remove()` now, `restore()` if the person clicks Undo. */
export const unlinkWithUndo = async ({ remove, restore, message, onChanged }) => {
  try {
    await remove();
    onChanged?.();
    undoToast(message, { onUndo: async () => { await restore(); onChanged?.(); } });
  } catch (e) { toast.error(formatApiError(e)); }
};
