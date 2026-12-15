// Settings → Sales people (GET/POST/PATCH/DELETE /admin/people, POST /admin/people/{email}/handover).
//
// The people accounts and leads are routed to. A person can be added (with their role, region and BDR from the
// territory roster), corrected (email or name; their work follows them), handed over (when they leave, change role
// or a book is rebalanced: every account, lead, BDR link and territory entry they hold moves to an existing rep or to
// a new person added in the same step) or removed (only once they hold nothing). Everyone who left stays listed with
// who took over, and every change of owner is kept in the owner history.
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, History, Loader2, Pencil, Plus, Trash2, UserMinus, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { addPerson, editPerson, fetchSalesPeople, formatApiError, handOverPerson, removePerson } from "@/lib/adminApi";
import { ago, inputCls, Panel, selectCls, useCan } from "@/components/admin/kit";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HOLD_LABELS = [["accounts", "account", "accounts"], ["leads", "lead", "leads"], ["bdr_leads", "lead as BDR", "leads as BDR"], ["regions", "region", "regions"],
  ["states", "state", "states"], ["countries", "country", "countries"], ["named_accounts", "named account", "named accounts"],
  ["open_seats", "open seat", "open seats"], ["supports", "rep supported", "reps supported"], ["roster_links", "roster link", "roster links"]];
const holdText = (h) => HOLD_LABELS.filter(([k]) => h?.[k]).map(([k, one, many]) => `${h[k]} ${h[k] === 1 ? one : many}`).join(" · ");
const REASONS = { left: "Left Solix", role_change: "Changed role", rebalance: "Rebalance the book (stays on the team)" };

export function SalesPeople() {
  const can = useCan();
  const admin = can("manage");
  const [data, setData] = useState(null);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [handing, setHanding] = useState(null);
  const [showLog, setShowLog] = useState(false);

  const load = useCallback(() => fetchSalesPeople().then(setData).catch((e) => toast.error(formatApiError(e))), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { // links from readiness and the territory atlas land here
    if (data && window.location.hash === "#sales-people") document.getElementById("sales-people")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [data]);

  const members = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data?.members || []).filter((m) => !t || `${m.name} ${m.email} ${m.region || ""} ${m.role_label || ""}`.toLowerCase().includes(t));
  }, [data, q]);
  const unconfirmed = (data?.members || []).filter((m) => !m.email_confirmed);

  const remove = async (m) => {
    if (!window.confirm(`Remove ${m.name} from the sales team? They hold nothing, and they'll stay listed under former team members.`)) return;
    try {
      setData(await removePerson(m.email));
      toast.success(`${m.name} removed`);
    } catch (e) {
      toast.error(formatApiError(e));
    }
  };

  return (
    <Panel testId="sales-people" title="Sales people"
      sub="Who accounts and leads are routed to. When someone leaves, hand their work over: accounts, leads, BDR links and territory move together, and the history of who owned what is kept."
      action={admin && <Button size="sm" onClick={() => setAdding(true)} data-testid="people-add"><Plus /> Add a person</Button>}>
      <div id="sales-people" className="scroll-mt-24" />
      {!data ? <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin text-muted-foreground" /> : (
        <>
          {unconfirmed.length > 0 && (
            <p className="mb-3 rounded-xl border border-amber-400/30 bg-amber-400/[0.06] px-3 py-2 text-xs text-amber-200" data-testid="people-unconfirmed">
              Email not confirmed yet (still the first.last guess): {unconfirmed.map((m) => m.name).join(", ")}. Use the pencil to correct it.
            </p>
          )}
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, email, region or role" className={cn(inputCls, "mb-2 max-w-sm")} aria-label="Search sales people" />
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="people-table">
              <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                <th className="py-2 pr-3 font-normal">Person</th><th className="py-2 pr-3 font-normal">Role</th><th className="py-2 pr-3 font-normal">Holds</th><th className="py-2 font-normal" />
              </tr></thead>
              <tbody className="divide-y divide-line/5">
                {members.map((m) => (
                  <tr key={m.email} data-testid={`person-${m.email.replace(/[^a-z0-9]/gi, "-")}`}>
                    <td className="py-2.5 pr-3 align-top">
                      <p className="font-medium">{m.name}</p>
                      <p className="text-xs text-muted-foreground">{m.email}{!m.email_confirmed && <span className="ml-1.5 rounded-full border border-amber-400/40 px-1.5 text-[10px] text-amber-300">unconfirmed</span>}</p>
                    </td>
                    <td className="py-2.5 pr-3 align-top text-xs text-muted-foreground">
                      <span className="text-foreground/90">{m.title || m.role_label || "—"}</span>
                      {m.region && <span className="block">{m.region}</span>}
                      {m.bdr && <span className="block">BDR: {m.bdr}</span>}
                    </td>
                    <td className="py-2.5 pr-3 align-top text-xs text-muted-foreground">{holdText(m.holds) || "Nothing yet"}</td>
                    <td className="py-2.5 align-top">
                      {admin && (
                        <div className="flex justify-end gap-1">
                          <button type="button" onClick={() => setEditing(m)} aria-label={`Edit ${m.name}`} className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-line/5 hover:text-foreground"><Pencil className="h-3.5 w-3.5" /></button>
                          <button type="button" onClick={() => setHanding(m)} aria-label={`Hand over ${m.name}'s work`} data-testid="person-handover"
                            className="inline-flex h-8 items-center gap-1 rounded-full border border-line/15 px-2.5 text-xs transition-colors hover:border-primary/60"><UserMinus className="h-3.5 w-3.5" /> Hand over</button>
                          <button type="button" onClick={() => remove(m)} disabled={m.holds?.total > 0} data-testid="person-remove"
                            title={m.holds?.total > 0 ? "Hand their work over first, so nothing is left unassigned" : `Remove ${m.name}`} aria-label={`Remove ${m.name}`}
                            className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-30"><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {!members.length && <tr><td colSpan={4} className="py-4 text-center text-sm text-muted-foreground">No one matches.</td></tr>}
              </tbody>
            </table>
          </div>

          {data.former?.length > 0 && (
            <div className="mt-6" data-testid="people-former">
              <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Former team members</h3>
              <ul className="divide-y divide-line/5 text-sm">
                {data.former.map((f, i) => (
                  <li key={`${f.email || f.name}-${i}`} className="flex flex-wrap items-baseline gap-x-2 py-2">
                    <span className="font-medium">{f.name}</span>
                    {f.email && <span className="text-xs text-muted-foreground">{f.email}</span>}
                    <span className="text-xs text-muted-foreground">
                      {f.reason === "removed" ? "removed" : f.reason === "role_change" ? "changed role" : "left"}{f.left_at ? ` ${ago(f.left_at)}` : f.note ? ` (${f.note})` : ""}
                    </span>
                    {f.successor?.name && <span className="inline-flex items-center gap-1 text-xs"><ArrowRight className="h-3 w-3" /> {f.successor.name}</span>}
                    {f.moved && <span className="text-xs text-muted-foreground">· moved {holdText(f.moved) || "nothing"}</span>}
                    {f.left_at && f.note && <span className="w-full text-xs text-muted-foreground">{f.note}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {data.events?.length > 0 && (
            <div className="mt-5">
              <button type="button" onClick={() => setShowLog((v) => !v)} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground" data-testid="people-log-toggle">
                <History className="h-3.5 w-3.5" /> {showLog ? "Hide" : "Show"} recent team changes ({data.events.length})
              </button>
              {showLog && (
                <ul className="mt-2 space-y-1 text-xs text-muted-foreground" data-testid="people-log">
                  {data.events.map((e) => <li key={e.id}><span className="text-foreground/90">{eventText(e)}</span> · {e.by} · {ago(e.at)}</li>)}
                </ul>
              )}
            </div>
          )}
        </>
      )}
      {adding && <AddDialog data={data} onClose={() => setAdding(false)} onSaved={(d) => { setData(d); setAdding(false); }} />}
      {editing && <EditDialog person={editing} onClose={() => setEditing(null)} onSaved={(d) => { setData(d); setEditing(null); }} />}
      {handing && <HandoverDialog person={handing} data={data} onClose={() => setHanding(null)} onSaved={(d) => { setData(d); setHanding(null); }} />}
    </Panel>
  );
}

function eventText(e) {
  if (e.event === "added") return `${e.name} added${e.reason && e.reason !== "added" ? ` (${e.reason})` : ""}`;
  if (e.event === "removed") return `${e.name} removed`;
  if (e.event === "edited") return `${e.previous?.name || e.name} updated${e.previous?.email !== e.email ? `: email ${e.previous?.email} → ${e.email}` : ""}${e.previous?.name !== e.name ? `: name → ${e.name}` : ""}`;
  if (e.event === "handover") return `${e.name}'s work → ${e.to?.name}${e.removed ? " (left the team)" : ""}: ${holdText(e.moved) || "nothing to move"}`;
  if (e.event === "mailboxes_confirmed") return `Confirmed mailboxes applied (${(e.changed || []).length} corrected, ${(e.added || []).length} added)`;
  return e.event;
}

function PersonFields({ value, onChange, data, withRole = true }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  const names = (data?.members || []).map((m) => m.name);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-xs text-muted-foreground">Full name<Input className={cn(inputCls, "mt-1")} value={value.name} onChange={set("name")} data-testid="person-name" /></label>
      <label className="text-xs text-muted-foreground">Work email<Input type="email" className={cn(inputCls, "mt-1")} value={value.email} onChange={set("email")} placeholder="first.last@solix.com" data-testid="person-email" /></label>
      {withRole && (
        <>
          <label className="text-xs text-muted-foreground">Role
            <select className={cn(selectCls, "mt-1 w-full")} value={value.role} onChange={set("role")} data-testid="person-role">
              <option value="">Not in the roster</option>
              {Object.entries(data?.roles || {}).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <label className="text-xs text-muted-foreground">Region
            <select className={cn(selectCls, "mt-1 w-full")} value={value.region} onChange={set("region")}>
              <option value="">—</option>
              {(data?.regions || []).map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
          <label className="text-xs text-muted-foreground">Reports to
            <select className={cn(selectCls, "mt-1 w-full")} value={value.reports_to} onChange={set("reports_to")}><option value="">—</option>{names.map((n) => <option key={n} value={n}>{n}</option>)}</select>
          </label>
          <label className="text-xs text-muted-foreground">BDR
            <select className={cn(selectCls, "mt-1 w-full")} value={value.bdr} onChange={set("bdr")}><option value="">—</option>{(data?.members || []).filter((m) => m.role === "bdr").map((m) => <option key={m.email} value={m.name}>{m.name}</option>)}</select>
          </label>
        </>
      )}
    </div>
  );
}

const blank = { name: "", email: "", role: "", region: "", reports_to: "", bdr: "" };
const clean = (p) => Object.fromEntries(Object.entries({ ...p, name: p.name.trim(), email: p.email.trim().toLowerCase() }).filter(([, v]) => v));

function AddDialog({ data, onClose, onSaved }) {
  const [p, setP] = useState(blank);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!p.name.trim() || !EMAIL.test(p.email.trim())) return toast.error("Enter a name and a valid email.");
    setBusy(true);
    try {
      const d = await addPerson(clean(p));
      toast.success(`${p.name.trim()} added`);
      onSaved(d);
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg border-line/10 bg-background">
        <DialogHeader><DialogTitle>Add a person</DialogTitle><DialogDescription>They can own accounts and leads straight away. Give them states, countries or named accounts in Radar → Setup → Territories, or hand someone's book to them.</DialogDescription></DialogHeader>
        <PersonFields value={p} onChange={setP} data={data} />
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy} data-testid="person-save">{busy ? <Loader2 className="animate-spin" /> : <Check />} Add</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditDialog({ person, onClose, onSaved }) {
  const [p, setP] = useState({ name: person.name, email: person.email });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!p.name.trim() || !EMAIL.test(p.email.trim())) return toast.error("Enter a name and a valid email.");
    setBusy(true);
    try {
      const d = await editPerson(person.email, { name: p.name.trim(), email: p.email.trim().toLowerCase() });
      toast.success("Saved: their accounts, leads and territory follow the change");
      onSaved(d);
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg border-line/10 bg-background">
        <DialogHeader><DialogTitle>Edit {person.name}</DialogTitle><DialogDescription>A corrected email or name follows the person onto every account, lead, territory entry and BDR link. It is not a change of owner.</DialogDescription></DialogHeader>
        <PersonFields value={p} onChange={setP} withRole={false} />
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={busy} data-testid="person-edit-save">{busy ? <Loader2 className="animate-spin" /> : <Check />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HandoverDialog({ person, data, onClose, onSaved }) {
  const others = (data?.members || []).filter((m) => m.email !== person.email);
  const [mode, setMode] = useState("existing");
  const [to, setTo] = useState("");
  const [np, setNp] = useState({ name: "", email: "" });
  const [reason, setReason] = useState("left");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const target = mode === "existing" ? others.find((m) => m.email === to)?.name : np.name.trim();
  const save = async () => {
    if (mode === "existing" && !to) return toast.error("Choose who takes over.");
    if (mode === "new" && (!np.name.trim() || !EMAIL.test(np.email.trim()))) return toast.error("Enter the new person's name and a valid email.");
    if (reason !== "rebalance" && !window.confirm(`Move everything ${person.name} holds to ${target} and take ${person.name} off the team?`)) return;
    setBusy(true);
    try {
      const d = await handOverPerson(person.email, {
        ...(mode === "existing" ? { to_email: to } : { new_person: { name: np.name.trim(), email: np.email.trim().toLowerCase() } }),
        reason, note: note.trim() || null, remove: reason !== "rebalance",
      });
      const moved = holdText(d.result?.moved);
      toast.success(`${person.name}'s work is now ${target}'s${moved ? `: ${moved}` : ""}`);
      onSaved(d);
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg border-line/10 bg-background" data-testid="handover-dialog">
        <DialogHeader>
          <DialogTitle>Hand over {person.name}'s work</DialogTitle>
          <DialogDescription>{holdText(person.holds) ? `Moves ${holdText(person.holds)}.` : "They hold nothing yet."} Accounts routed by territory follow on the next scoring pass. Every move is kept in the owner history.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <label className="block text-xs text-muted-foreground">Why
            <select className={cn(selectCls, "mt-1 w-full")} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="handover-reason">
              {Object.entries(REASONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <div className="flex gap-2" role="radiogroup" aria-label="Who takes over">
            {[["existing", "An existing rep"], ["new", "Someone new"]].map(([k, l]) => (
              <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => setMode(k)}
                className={cn("flex-1 rounded-xl border px-3 py-2 text-left text-sm transition-colors", mode === k ? "border-primary/60 bg-primary/[0.06]" : "border-line/15 hover:border-line/30")}>{l}</button>
            ))}
          </div>
          {mode === "existing" ? (
            <select className={cn(selectCls, "w-full")} value={to} onChange={(e) => setTo(e.target.value)} data-testid="handover-to" aria-label="Takes over">
              <option value="">Choose who takes over…</option>
              {others.map((m) => <option key={m.email} value={m.email}>{m.name}{m.region ? ` · ${m.region}` : ""}{m.title || m.role_label ? ` · ${m.title || m.role_label}` : ""}</option>)}
            </select>
          ) : (
            <>
              <PersonFields value={np} onChange={setNp} withRole={false} />
              <p className="text-xs text-muted-foreground">They join the team and take {person.name}'s place in the roster: role, region, BDR and reporting line.</p>
            </>
          )}
          <Input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional), e.g. last day 12 Dec" maxLength={300} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}><X /> Cancel</Button>
          <Button onClick={save} disabled={busy} data-testid="handover-save">{busy ? <Loader2 className="animate-spin" /> : <ArrowRight />} Hand over{target ? ` to ${target}` : ""}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

