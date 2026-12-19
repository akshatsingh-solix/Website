// The one Digiprise connection card (spec section 6): the mode (off, shadow, pull, two-way) and the first-connect steps,
// the address and keys, the maps (owners, pipelines, stages, sources, extra fields), the shadow reconciliation report
// and claim, health, conflicts, and pushes that failed for good (dead letters) with replay.
import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle, CheckCircle2, Copy, KeyRound, Loader2, PlugZap, Plus, RefreshCw, RotateCcw, Save, ShieldCheck, Sprout, Trash2, XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  claimDigiprise, fetchDigiprise, fetchDigipriseConflicts, fetchDigipriseDeadLetters, fetchDigipriseHealth, fetchDigipriseLog, fetchDigipriseMaps,
  fetchDigipriseReconcile, formatApiError, replayDigiprise, saveDigiprise, saveDigipriseMaps, seedDigipriseMaps, syncDigiprise, testDigiprise,
} from "@/lib/adminApi";
import { Badge, ago, fmtDateTime, hasCore, inputCls, selectCls } from "@/components/admin/kit";
import { Segmented } from "@/components/admin/motion";
import { useAdmin } from "@/components/admin/AdminAuth";
import { human } from "@/components/admin/crm/crmShared";

const OBJ_LABEL = { deal: "Deals", company: "Accounts", contact: "Contacts" };
const MODES = [
  { key: "off", label: "Off", text: "MarkHub uses the imported files only. Nothing is read from or sent to Digiprise." },
  { key: "shadow", label: "Shadow", text: "Reads Digiprise and compares it with MarkHub, writing nothing. Use the report below to check matches, then claim." },
  { key: "pull", label: "Pull", text: "Digiprise changes flow into MarkHub. MarkHub's own changes wait here and are not sent." },
  { key: "two_way", label: "Two-way", text: "Changes flow both ways. MarkHub sends new and changed accounts, contacts and deals to Digiprise." },
];
const STEPS = ["Connect", "Test", "Shadow", "Review", "Claim", "Pull", "Two-way"];

const Field = ({ label, children, className }) => <label className={cn("text-xs text-muted-foreground", className)}>{label}{children}</label>;

// --- Health ----------------------------------------------------------------------------------------------------------

const Health = ({ health }) => {
  if (!health) return null;
  return (
    <div className="space-y-3" data-testid="digiprise-health">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {health.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : health.mode === "off" ? <PlugZap className="h-4 w-4 text-muted-foreground" /> : <AlertTriangle className="h-4 w-4 text-amber-400" />}
        <span>{health.mode === "off" ? "Switched off" : health.ok ? "Healthy" : "Needs attention"}</span>
        {health.last_pull?.at && <span className="text-muted-foreground">· last pull {ago(health.last_pull.at)}{health.partial ? " (stopped early, continues next run)" : ""}</span>}
        {health.running && <Badge className="border-sky-400/40 bg-sky-400/10 text-sky-200">Running</Badge>}
        {health.queued && <Badge className="border-line/15 bg-line/5 text-muted-foreground">Queued</Badge>}
      </div>
      {health.problems?.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-xs text-amber-200">{health.problems.map((p) => <li key={p}>{p.charAt(0).toUpperCase() + p.slice(1)}</li>)}</ul>}
      <div className="grid gap-2 text-xs sm:grid-cols-3">
        {Object.entries(health.objects || {}).map(([o, v]) => (
          <div key={o} className="rounded-lg border border-line/10 p-2.5">
            <p className="font-medium text-foreground">{OBJ_LABEL[o] || o}</p>
            <p className="text-muted-foreground">{v.last_complete ? `Caught up ${ago(v.last_complete)}` : "Not pulled yet"}{v.resuming ? " · resuming" : ""}</p>
            {v.lag_hours != null && <p className={cn(v.lag_hours > 48 ? "text-amber-200" : "text-muted-foreground")}>{v.lag_hours} h since last catch-up</p>}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <span>To send: <b className="text-foreground">{health.outbox?.pending ?? 0}</b></span>
        <span>Waiting for a Digiprise ID: <b className="text-foreground">{health.outbox?.held ?? 0}</b></span>
        <span>Failed for good: <b className={cn(health.outbox?.dead_letter ? "text-red-300" : "text-foreground")}>{health.outbox?.dead_letter ?? 0}</b></span>
        <span>Webhook (24 h): {health.webhook?.processed_24h ?? 0} saved{health.webhook?.failed_24h ? `, ${health.webhook.failed_24h} failed` : ""}</span>
        <span>Conflicts (7 days): {health.conflicts_7d ?? 0}</span>
        {Object.entries(health.unmapped || {}).filter(([, n]) => n).map(([k, n]) => <span key={k} className="text-amber-200">Unmapped {human(k).toLowerCase()}: {n}</span>)}
      </div>
      {(health.deprecated || []).length > 0 && <ul className="space-y-0.5 text-[11px] text-muted-foreground">{health.deprecated.map((d) => <li key={d}>Note: {d}.</li>)}</ul>}
    </div>
  );
};

// --- Maps ------------------------------------------------------------------------------------------------------------

const MAP_TABS = [{ key: "owners", label: "Owners" }, { key: "pipelines", label: "Pipelines and stages" }, { key: "sources", label: "Sources and statuses" }, { key: "fields", label: "Extra fields" }];
const SOURCE_KINDS = [["deal_sources", "Deal sources"], ["contact_sources", "Contact sources"], ["contact_statuses", "Contact statuses"]];

const Maps = ({ canEdit }) => {
  const [tab, setTab] = useState("owners");
  const [m, setM] = useState(null);
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState("");
  const [fieldObj, setFieldObj] = useState("deal");
  const load = useCallback(() => fetchDigipriseMaps().then((r) => { setM(r); setDraft({}); }).catch((e) => toast.error(formatApiError(e))), []);
  useEffect(() => { load(); }, [load]);
  const save = async (body, ok = "Maps saved") => {
    setBusy("save");
    try { setM(await saveDigipriseMaps(body)); setDraft({}); toast.success(ok); } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(""); }
  };
  if (!m) return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;
  const owners = [...(m.owners || []), ...(draft.newOwners || [])];
  const ownerEdits = draft.owners || {};
  const setOwner = (uid, k, v) => setDraft({ ...draft, owners: { ...ownerEdits, [uid]: { ...(ownerEdits[uid] || {}), [k]: v } } });
  const pls = m.pipelines || [];
  const plEdits = draft.pipelines || {};
  const stEdits = draft.stages || {};
  const srcEdits = draft.sources || {};
  const fields = m.fields?.[fieldObj] || { mapping: {}, markhub_fields: [] };
  const fEdits = (draft.fields || {})[fieldObj] || {};
  const fRows = [...Object.entries({ ...fields.mapping, ...fEdits })];
  return (
    <div data-testid="digiprise-maps">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented layoutId="dp-maps" value={tab} onChange={setTab} options={MAP_TABS} />
        {canEdit && tab === "owners" && <Button size="sm" variant="ghost" disabled={!!busy} onClick={async () => { setBusy("seed"); try { const r = await seedDigipriseMaps(); setM(r); toast.success(`${r.owners_added || 0} owners added from the imports`); } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(""); } }}>{busy === "seed" ? <Loader2 className="animate-spin" /> : <Sprout />} Fill from imports</Button>}
      </div>
      {tab === "owners" && (
        <>
          {m.owners_without_email > 0 && <p className="mb-2 text-xs text-amber-200">{m.owners_without_email} Digiprise owner{m.owners_without_email === 1 ? " has" : "s have"} no MarkHub email yet: their deals keep the owner they have now.</p>}
          <div className="max-h-80 overflow-y-auto">
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-1.5">Digiprise user ID</th><th>Name</th><th>MarkHub email</th><th /></tr></thead>
              <tbody>{owners.map((o) => {
                const e = ownerEdits[o.user_id] || {};
                return (
                  <tr key={o.user_id} className="border-t border-line/5">
                    <td className="py-1.5 pr-2 font-mono text-xs">{o.user_id}</td>
                    <td className="pr-2"><Input disabled={!canEdit} className={cn(inputCls, "h-8")} value={e.name ?? o.name ?? ""} onChange={(ev) => setOwner(o.user_id, "name", ev.target.value)} /></td>
                    <td className="pr-2"><Input disabled={!canEdit} className={cn(inputCls, "h-8", !(e.email ?? o.email) && "border-amber-400/50")} placeholder="name@company.com" value={e.email ?? o.email ?? ""} onChange={(ev) => setOwner(o.user_id, "email", ev.target.value)} /></td>
                    <td>{canEdit && <Button size="icon" variant="ghost" aria-label="Remove" onClick={() => save({ remove_owners: [o.user_id] }, "Owner removed")}><Trash2 className="h-3.5 w-3.5" /></Button>}</td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          </div>
          {canEdit && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => { const id = window.prompt("Digiprise user ID"); if (id?.trim()) setDraft({ ...draft, newOwners: [...(draft.newOwners || []), { user_id: id.trim() }] }); }}><Plus /> Add owner</Button>
              <Button size="sm" disabled={busy === "save" || !Object.keys(ownerEdits).length} onClick={() => save({ owners: Object.entries(ownerEdits).map(([uid, v]) => ({ user_id: uid, ...v })) })}><Save /> Save owners</Button>
            </div>
          )}
        </>
      )}
      {tab === "pipelines" && (
        <div className="space-y-4">
          {pls.map((p) => (
            <div key={p.key} className="rounded-lg border border-line/10 p-3">
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span className="font-medium">{p.name}</span>{p.active === false && <Badge className="border-line/15 bg-line/5 text-muted-foreground">Off</Badge>}
                <Field label="Digiprise pipeline ID" className="ml-auto flex items-center gap-2"><Input disabled={!canEdit} className={cn(inputCls, "h-8 w-24")} value={plEdits[p.key] ?? p.digiprise_id ?? ""} onChange={(e) => setDraft({ ...draft, pipelines: { ...plEdits, [p.key]: e.target.value } })} /></Field>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{(m.stages || []).filter((s) => s.pipeline === p.key).map((s) => {
                const k = `${s.pipeline}:${s.stage}`;
                return (
                  <Field key={k} label={s.label || s.stage} className="flex items-center justify-between gap-2">
                    <Input disabled={!canEdit} placeholder="Stage ID" className={cn(inputCls, "h-8 w-24")} value={stEdits[k] ?? s.digiprise_stage_id ?? ""} onChange={(e) => setDraft({ ...draft, stages: { ...stEdits, [k]: e.target.value } })} />
                  </Field>
                );
              })}</div>
            </div>
          ))}
          {canEdit && <Button size="sm" disabled={busy === "save" || (!Object.keys(plEdits).length && !Object.keys(stEdits).length)}
            onClick={() => save({ pipelines: Object.fromEntries(Object.entries(plEdits).map(([k, v]) => [k, v.trim() || null])),
              stages: Object.entries(stEdits).map(([k, v]) => { const [pipeline, stage] = k.split(":"); return { pipeline, stage, digiprise_stage_id: v.trim() || null }; }) })}><Save /> Save pipelines and stages</Button>}
        </div>
      )}
      {tab === "sources" && (
        <div className="grid gap-4 lg:grid-cols-3">
          {SOURCE_KINDS.map(([kind, label]) => {
            const rows = { ...(m[kind] || {}), ...(srcEdits[kind] || {}) };
            return (
              <div key={kind}>
                <p className="mb-1 text-sm font-medium">{label}</p>
                <ul className="space-y-1">{Object.entries(rows).map(([id, name]) => (
                  <li key={id} className="flex items-center gap-2"><span className="w-14 shrink-0 font-mono text-xs text-muted-foreground">{id}</span>
                    <Input disabled={!canEdit} className={cn(inputCls, "h-8")} value={name} onChange={(e) => setDraft({ ...draft, sources: { ...srcEdits, [kind]: { ...(srcEdits[kind] || {}), [id]: e.target.value } } })} /></li>
                ))}</ul>
                {!Object.keys(rows).length && <p className="text-xs text-muted-foreground">None yet. Test fills them from Digiprise.</p>}
                {canEdit && <Button size="sm" variant="ghost" className="mt-1" onClick={() => { const id = window.prompt(`${label}: Digiprise ID`); if (id?.trim()) setDraft({ ...draft, sources: { ...srcEdits, [kind]: { ...(srcEdits[kind] || {}), [id.trim()]: "" } } }); }}><Plus /> Add</Button>}
              </div>
            );
          })}
          {canEdit && <div className="lg:col-span-3"><Button size="sm" disabled={busy === "save" || !Object.keys(srcEdits).length}
            onClick={() => save(Object.fromEntries(Object.entries(srcEdits).map(([k, v]) => [k, { ...(m[k] || {}), ...v }])))}><Save /> Save sources and statuses</Button></div>}
        </div>
      )}
      {tab === "fields" && (
        <div>
          <p className="mb-2 text-xs text-muted-foreground">Digiprise fields MarkHub does not know by name. Map each to a MarkHub field, or leave it ignored.</p>
          <Segmented layoutId="dp-field-obj" value={fieldObj} onChange={setFieldObj} options={Object.entries(OBJ_LABEL).map(([key, label]) => ({ key, label }))} />
          <div className="overflow-x-auto"><table className="mt-3 w-full text-sm">
            <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-1.5">Digiprise field</th><th>MarkHub field</th></tr></thead>
            <tbody>{fRows.map(([src, dst]) => (
              <tr key={src} className="border-t border-line/5">
                <td className="py-1.5 pr-2 font-mono text-xs">{src}</td>
                <td><select disabled={!canEdit} className={cn(selectCls, "h-8 w-full")} value={dst || ""} onChange={(e) => setDraft({ ...draft, fields: { ...(draft.fields || {}), [fieldObj]: { ...fEdits, [src]: e.target.value } } })}>
                  <option value="">Ignore</option>{fields.markhub_fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</select></td>
              </tr>
            ))}</tbody>
          </table></div>
          {!fRows.length && <p className="text-xs text-muted-foreground">No extra fields mapped.</p>}
          {canEdit && (
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="outline" onClick={() => { const f = window.prompt("Digiprise field name (as the API sends it)"); if (f?.trim()) setDraft({ ...draft, fields: { ...(draft.fields || {}), [fieldObj]: { ...fEdits, [f.trim()]: "" } } }); }}><Plus /> Add field</Button>
              <Button size="sm" disabled={busy === "save" || !Object.keys(draft.fields || {}).length} onClick={() => save({ fields: draft.fields })}><Save /> Save fields</Button>
            </div>
          )}
        </div>
      )}
      {Object.values(m.unmapped || {}).some((v) => Object.keys(v || {}).length) && (
        <div className="mt-4 rounded-lg border border-amber-400/30 bg-amber-400/5 p-3 text-xs text-amber-100">
          <p className="font-medium">Seen in Digiprise but not mapped</p>
          {Object.entries(m.unmapped).map(([k, v]) => Object.keys(v || {}).length > 0 && <p key={k}>{human(k)}: {Object.entries(v).slice(0, 12).map(([id, n]) => `${id} (${n})`).join(", ")}</p>)}
        </div>
      )}
    </div>
  );
};

// --- Shadow report and claim ---------------------------------------------------------------------------------------------

const REC_STATUS = [
  ["claim", "Would be claimed", "Same record in both, matched by name or email: claiming writes the Digiprise ID onto it."],
  ["new", "Only in Digiprise", "The first pull adds these."], ["ambiguous", "More than one match", "Several MarkHub records look like it: merge the copies first."],
  ["markhub_only", "Only in MarkHub", "Not found in Digiprise."], ["conflicts", "Fields that differ", "Matched, with different values on each side."],
  ["claimed", "Claimed", "Digiprise IDs already written."], ["id", "Matched by ID", "Already linked by Digiprise ID."],
];

const Reconcile = ({ canEdit, onClaimed }) => {
  const [rep, setRep] = useState(null);
  const [status, setStatus] = useState("claim");
  const [obj, setObj] = useState("");
  const [busy, setBusy] = useState("");
  const load = useCallback(() => fetchDigipriseReconcile({ status, obj: obj || undefined, limit: 100 }).then(setRep).catch((e) => { toast.error(formatApiError(e)); setRep({ rows: [] }); }), [status, obj]);
  useEffect(() => { load(); }, [load]);
  const run = rep?.run || {};
  const claim = async (body, label) => {
    if (!window.confirm(`${label}? The Digiprise IDs are written onto the matched MarkHub records, so the first pull updates them instead of adding copies.`)) return;
    setBusy(label);
    try { const r = await claimDigiprise(body); toast.success(r?.queued ? "Claiming in the background" : "Claimed"); setTimeout(load, 1500); onClaimed?.(); }
    catch (e) { toast.error(formatApiError(e)); } finally { setBusy(""); }
  };
  if (!rep) return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;
  if (!run.run_id) return <p className="text-sm text-muted-foreground">No shadow pass yet. Switch the mode to Shadow and press “Run shadow pass”.</p>;
  const counts = run.counts || {};
  return (
    <div data-testid="digiprise-reconcile">
      <p className="mb-2 text-xs text-muted-foreground">{run.complete ? `Finished ${fmtDateTime(run.finished_at)}` : "Still running: it continues on the next run"} · started {fmtDateTime(run.started_at)}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-1">Status</th>{Object.keys(OBJ_LABEL).map((o) => <th key={o} className="text-right">{OBJ_LABEL[o]}</th>)}</tr></thead>
          <tbody>{REC_STATUS.map(([k, label, tip]) => (
            <tr key={k} className={cn("cursor-pointer border-t border-line/5 hover:bg-line/[0.04]", status === k && "bg-line/[0.06]")} onClick={() => setStatus(k)} title={tip}>
              <td className="py-1.5">{label}</td>{Object.keys(OBJ_LABEL).map((o) => <td key={o} className="text-right font-mono tabular-nums">{(counts[o] || {})[k] ?? "—"}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select aria-label="Object" className={cn(selectCls, "h-8")} value={obj} onChange={(e) => setObj(e.target.value)}><option value="">All objects</option>{Object.entries(OBJ_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <span className="text-xs text-muted-foreground">{(REC_STATUS.find((s) => s[0] === status) || [])[2]}</span>
        {canEdit && status === "claim" && <Button size="sm" className="ml-auto" disabled={!!busy || !run.complete} title={run.complete ? undefined : "Wait for the shadow pass to finish"} onClick={() => claim(obj ? { obj } : {}, obj ? `Claim all ${OBJ_LABEL[obj].toLowerCase()}` : "Claim all matches")}>{busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Claim all{obj ? ` ${OBJ_LABEL[obj].toLowerCase()}` : ""}</Button>}
      </div>
      <ul className="mt-2 max-h-80 divide-y divide-line/5 overflow-y-auto text-sm">{(rep.rows || []).map((r) => (
        <li key={`${r.obj}:${r.external_id}:${r.markhub_id}`} className="py-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-16 font-mono text-[10px] uppercase text-muted-foreground">{OBJ_LABEL[r.obj]}</span>
            <span className="min-w-0 flex-1 truncate">{r.name || "Unnamed"}</span>
            {r.external_id && <span className="font-mono text-xs text-muted-foreground">#{r.external_id}</span>}
            {canEdit && r.status === "claim" && <Button size="sm" variant="ghost" className="h-7" onClick={() => claim({ obj: r.obj, external_ids: [String(r.external_id)] }, `Claim ${r.name || r.external_id}`)}>Claim</Button>}
          </div>
          {(r.conflicts || []).length > 0 && (
            <ul className="mt-1 space-y-0.5 pl-[72px] text-xs text-muted-foreground">{r.conflicts.map((c) => (
              <li key={c.field}>{human(c.field)}: MarkHub <span className="text-foreground">{String(c.markhub)}</span> · Digiprise <span className="text-foreground">{String(c.digiprise)}</span></li>
            ))}</ul>
          )}
        </li>
      ))}</ul>
      {rep.total > (rep.rows || []).length && <p className="mt-1 text-xs text-muted-foreground">Showing {(rep.rows || []).length} of {rep.total}.</p>}
      {run.errors && <p className="mt-2 text-xs text-red-300">{Object.entries(run.errors).map(([o, e]) => `${OBJ_LABEL[o]}: ${e}`).join(" · ")}</p>}
    </div>
  );
};

const Conflicts = () => {
  const [rows, setRows] = useState(null);
  useEffect(() => { fetchDigipriseConflicts({ limit: 100 }).then((r) => setRows(r.conflicts || [])).catch(() => setRows([])); }, []);
  if (!rows) return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;
  if (!rows.length) return <p className="text-sm text-muted-foreground">No conflicts. When both sides change the same field, the decision shows here.</p>;
  return (
    <ul className="max-h-72 divide-y divide-line/5 overflow-y-auto text-xs">{rows.map((c, i) => (
      <li key={i} className="py-1.5">
        <span className="font-mono text-[10px] uppercase text-muted-foreground">{OBJ_LABEL[c.obj]}</span> · {human(c.field)}: MarkHub <b>{String(c.markhub ?? "—")}</b>, Digiprise <b>{String(c.digiprise ?? "—")}</b>
        <span className="text-muted-foreground"> → kept {c.winner === "digiprise" ? "Digiprise's" : "MarkHub's"} ({c.reason}) · {fmtDateTime(c.at)}</span>
      </li>
    ))}</ul>
  );
};

const DeadLetters = ({ canEdit, onChanged }) => {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState("");
  const load = useCallback(() => fetchDigipriseDeadLetters().then(setData).catch(() => setData({ items: [] })), []);
  useEffect(() => { load(); }, [load]);
  const replay = async (ids) => {
    setBusy(ids === "all" ? "all" : ids[0]);
    try { const r = await replayDigiprise(ids); toast.success(`${r.replayed} queued again`); load(); onChanged?.(); } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(""); }
  };
  if (!data) return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;
  const items = data.items || [];
  if (!items.length) return <p className="text-sm text-muted-foreground">Nothing failed. Pushes that keep failing land here so you can send them again.</p>;
  return (
    <div>
      <div className="mb-2 flex items-center gap-3 text-xs text-muted-foreground">
        <span>{data.dead_letter || 0} failed for good · {data.held || 0} waiting for a Digiprise ID</span>
        {canEdit && data.dead_letter > 0 && <Button size="sm" variant="outline" className="ml-auto" disabled={!!busy} onClick={() => replay("all")}>{busy === "all" ? <Loader2 className="animate-spin" /> : <RotateCcw />} Replay all</Button>}
      </div>
      <ul className="max-h-72 divide-y divide-line/5 overflow-y-auto text-xs">{items.map((it) => {
        const p = it.payload || {};
        return (
          <li key={it.id} className="flex flex-wrap items-center gap-2 py-1.5">
            <Badge className={it.status === "dead_letter" ? "border-red-400/40 bg-red-400/10 text-red-200" : "border-line/15 bg-line/5 text-muted-foreground"}>{it.status === "dead_letter" ? "Failed" : "Waiting"}</Badge>
            <span>{p.obj ? `${OBJ_LABEL[p.obj] || p.obj} ${p.op || ""}` : it.event || it.kind || "Event"}{p.fields ? ` · ${Object.keys(p.fields).slice(0, 4).join(", ")}` : ""}</span>
            <span className="text-muted-foreground">{fmtDateTime(it.created_at)}{it.attempts ? ` · ${it.attempts} tries` : ""}{it.error ? ` · ${String(it.error).slice(0, 120)}` : ""}</span>
            {canEdit && it.status === "dead_letter" && <Button size="sm" variant="ghost" className="ml-auto h-7" disabled={!!busy} onClick={() => replay([it.id])}>{busy === it.id ? <Loader2 className="animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />} Replay</Button>}
          </li>
        );
      })}</ul>
    </div>
  );
};

// --- The card ----------------------------------------------------------------------------------------------------------

const stepAt = (c) => {
  const st = c.state || {};
  if (c.mode === "two_way") return 7;
  if (c.mode === "pull") return 6;
  if (st.last_claim) return 5;
  if (st.shadow?.complete) return 4;
  if (st.shadow?.run_id) return 3;
  if (st.last_test?.ok) return 2;
  return c.base_url && (c.token_set || c.auth === "none") ? 1 : 0;
};

export const DigipriseCard = () => {
  const { user } = useAdmin();
  const allowed = hasCore(user, "crm_connection");
  const [c, setC] = useState(null);
  const [health, setHealth] = useState(null);
  const [token, setToken] = useState("");
  const [secret, setSecret] = useState(null);
  const [test, setTest] = useState(null);
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState("");
  const [tab, setTab] = useState("health");
  const load = useCallback(() => Promise.all([fetchDigiprise(), fetchDigipriseLog().catch(() => []), fetchDigipriseHealth().catch(() => null)]).then(([conn, l, h]) => {
    setC(conn); setTest(conn.state?.last_test || null); setLog(Array.isArray(l) ? l : l.items || []); setHealth(h);
  }).catch((e) => toast.error(formatApiError(e))), []);
  useEffect(() => { if (allowed) load(); }, [allowed, load]);
  useEffect(() => {
    if (!health?.running && !health?.queued) return undefined;
    const t = setInterval(() => fetchDigipriseHealth().then(setHealth).catch(() => {}), 5000);
    return () => clearInterval(t);
  }, [health?.running, health?.queued]);
  if (!allowed) return null;
  if (!c) return <section className="rounded-2xl border border-line/10 bg-card p-6"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></section>;
  const set = (k, v) => setC({ ...c, [k]: v });
  const act = async (key, fn, ok) => {
    setBusy(key);
    try { const r = await fn(); if (ok) toast.success(ok); return r; } catch (e) { toast.error(formatApiError(e)); return null; } finally { setBusy(""); }
  };
  const save = (extra = {}) => act("save", async () => {
    const out = await saveDigiprise({
      base_url: c.base_url || null, auth: c.auth, auth_header: c.auth_header, paths: c.paths, page_style: c.page_style, page_size: Number(c.page_size) || undefined,
      since_param: c.since_param, results_key: c.results_key, interval_minutes: Number(c.interval_minutes) || undefined, max_pages: Number(c.max_pages) || undefined,
      webhook_enabled: c.webhook_enabled, push: c.push, events_url: c.events_url || null, push_events: !!c.push_events, lines_to_notes: c.lines_to_notes,
      ...(token ? { token } : {}), ...extra,
    });
    if (out?.webhook_secret_once) setSecret(out.webhook_secret_once);
    setToken("");
    setC(out);
    fetchDigipriseHealth().then(setHealth).catch(() => {});
    return out;
  }, extra.mode ? `Mode: ${MODES.find((m) => m.key === extra.mode)?.label}` : "Connection saved");
  const setMode = (mode) => {
    if (mode === c.mode) return;
    if (mode === "two_way" && !window.confirm("Switch on two-way sync? MarkHub will start sending its changes to Digiprise, including any that were waiting.")) return;
    if (mode === "pull" && !(c.state?.last_claim || c.state?.shadow?.complete) && !window.confirm("Pull without a shadow pass and claim first? Records imported from files may be added again as copies.")) return;
    save({ mode });
  };
  const step = stepAt(c);
  const mode = MODES.find((m) => m.key === c.mode) || MODES[0];
  return (
    <section id="digiprise" className="min-w-0 scroll-mt-24 rounded-2xl border border-line/10 bg-card p-6" data-testid="digiprise-card">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-xl border border-line/10 bg-accent/50 text-primary-ink"><PlugZap className="h-5 w-5" strokeWidth={1.5} /></span>
        <div className="min-w-0 flex-1"><p className="font-display text-lg font-medium">Digiprise connection</p><p className="text-xs text-muted-foreground">One connection for reading and sending deals, accounts and contacts.</p></div>
        <Segmented layoutId="dp-mode" value={c.mode} onChange={setMode} options={MODES.map((m) => ({ key: m.key, label: m.label }))} testIdPrefix="dp-mode" />
      </div>
      <p className="mt-3 text-sm text-muted-foreground">{mode.text}</p>
      <ol className="mt-4 flex flex-wrap gap-1.5" aria-label="First connection steps">{STEPS.map((s, i) => (
        <li key={s} className={cn("rounded-full border px-2.5 py-0.5 text-[11px]", i < step ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-200" : i === step ? "border-teal/50 bg-teal/10 text-foreground" : "border-line/10 text-muted-foreground")}>
          {i + 1}. {s}
        </li>
      ))}</ol>

      <div className="mt-5 grid gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="API address" className="sm:col-span-2"><Input type="url" name="digiprise-api-address" autoComplete="off" data-lpignore="true" data-1p-ignore className={cn(inputCls, "mt-1")} placeholder="https://api.digiprise.example.com" value={c.base_url || ""} onChange={(e) => set("base_url", e.target.value)} /></Field>
          <Field label="Sign-in"><select className={cn(selectCls, "mt-1 w-full")} value={c.auth} onChange={(e) => set("auth", e.target.value)}>
            <option value="bearer">Bearer token</option><option value="header">Key in a header</option><option value="basic">User and password</option><option value="none">None</option></select></Field>
          <Field label={`Token${c.token_set ? ` (${c.token_source === "environment" ? "from the server environment" : `saved ${c.token_hint || ""}`})` : ""}`}>
            <Input type="password" name="digiprise-api-token" autoComplete="new-password" data-lpignore="true" data-1p-ignore className={cn(inputCls, "mt-1")} placeholder={c.token_set ? "Leave blank to keep" : "Paste the API token"} value={token} onChange={(e) => setToken(e.target.value)} /></Field>
        </div>
        <details className="rounded-lg border border-line/10 p-3">
          <summary className="cursor-pointer text-sm">What is read and sent</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {Object.keys(c.paths || {}).map((o) => (
              <Field key={o} label={`${OBJ_LABEL[o] || o}: read from`}><Input className={cn(inputCls, "mt-1")} value={c.paths[o] || ""} onChange={(e) => set("paths", { ...c.paths, [o]: e.target.value })} /></Field>
            ))}
            {c.auth === "header" && <Field label="Header name"><Input className={cn(inputCls, "mt-1")} value={c.auth_header || ""} onChange={(e) => set("auth_header", e.target.value)} /></Field>}
            <Field label="Paging"><select className={cn(selectCls, "mt-1 w-full")} value={c.page_style} onChange={(e) => set("page_style", e.target.value)}><option value="page">Page number</option><option value="offset">Offset</option><option value="cursor">Cursor</option></select></Field>
            <Field label="Records per page"><Input type="number" className={cn(inputCls, "mt-1")} value={c.page_size || ""} onChange={(e) => set("page_size", e.target.value)} /></Field>
            <Field label="Pages per run (a longer pull continues next run)"><Input type="number" className={cn(inputCls, "mt-1")} value={c.max_pages || ""} onChange={(e) => set("max_pages", e.target.value)} /></Field>
            <Field label="“Changed since” parameter"><Input className={cn(inputCls, "mt-1")} value={c.since_param || ""} onChange={(e) => set("since_param", e.target.value)} /></Field>
            <Field label="Results key in the response"><Input className={cn(inputCls, "mt-1")} placeholder="auto" value={c.results_key || ""} onChange={(e) => set("results_key", e.target.value)} /></Field>
            <Field label="Pull every (minutes)"><Input type="number" min="5" className={cn(inputCls, "mt-1")} value={c.interval_minutes || ""} onChange={(e) => set("interval_minutes", e.target.value)} /></Field>
          </div>
          <p className="mt-4 text-xs font-medium text-foreground">Sent to Digiprise in two-way mode</p>
          <div className="mt-2 flex flex-wrap gap-4 text-sm">{Object.keys(OBJ_LABEL).map((o) => (
            <label key={o} className="flex items-center gap-2"><Switch checked={c.push?.[o] !== false} onCheckedChange={(v) => set("push", { ...c.push, [o]: v })} />{OBJ_LABEL[o]}</label>
          ))}
            <label className="flex items-center gap-2"><Switch checked={!!c.lines_to_notes} onCheckedChange={(v) => set("lines_to_notes", v)} />Product lines into the deal's notes</label>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="Lead and reply events address"><Input className={cn(inputCls, "mt-1")} placeholder="https://…" value={c.events_url || ""} onChange={(e) => set("events_url", e.target.value)} /></Field>
            <label className="flex items-end gap-2 pb-2 text-sm"><Switch checked={!!c.push_events} onCheckedChange={(v) => set("push_events", v)} />Send lead, reply and unsubscribe events</label>
          </div>
        </details>
        <div className="rounded-lg border border-line/10 p-3">
          <label className="flex items-center justify-between gap-4 text-sm"><span>Accept instant updates from Digiprise (webhook)</span><Switch checked={!!c.webhook_enabled} onCheckedChange={(v) => set("webhook_enabled", v)} /></label>
          {c.webhook_enabled && (
            <div className="mt-3 space-y-2 text-xs">
              <p className="flex min-w-0 items-center gap-2 text-muted-foreground"><span className="shrink-0">Address for Digiprise:</span> <code className="min-w-0 truncate rounded bg-line/5 px-1.5 py-0.5 text-foreground" title={c.webhook_url}>{c.webhook_url}</code>
                <Button size="icon" variant="ghost" className="h-6 w-6 shrink-0" aria-label="Copy" onClick={() => { navigator.clipboard?.writeText(c.webhook_url); toast.success("Copied"); }}><Copy className="h-3 w-3" /></Button></p>
              <p className="text-muted-foreground">Signing secret: {c.webhook_secret_set ? "set" : "not set"} <Button size="sm" variant="link" className="h-auto p-0" onClick={() => save({ rotate_webhook_secret: true })}><KeyRound className="h-3 w-3" /> {c.webhook_secret_set ? "Replace" : "Create"}</Button></p>
              {secret && <p className="rounded-lg border border-amber-400/30 bg-amber-400/5 p-2 text-amber-100">Copy now, shown once: <code className="break-all">{secret}</code></p>}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => save()} disabled={busy === "save"}>{busy === "save" ? <Loader2 className="animate-spin" /> : <Save />} Save</Button>
          <Button variant="outline" disabled={!c.base_url || busy === "test"} onClick={() => act("test", testDigiprise).then((r) => { if (r) { setTest(r); load(); } })}>{busy === "test" ? <Loader2 className="animate-spin" /> : <PlugZap />} Test</Button>
          <Button variant="outline" disabled={c.mode === "off" || !c.ready || busy === "sync"} title={c.mode === "off" ? "Pick a mode first" : undefined}
            onClick={() => act("sync", () => syncDigiprise(), c.mode === "shadow" ? "Shadow pass queued: the report fills in as it runs" : "Pull queued").then(() => fetchDigipriseHealth().then(setHealth).catch(() => {}))}>
            {busy === "sync" ? <Loader2 className="animate-spin" /> : <RefreshCw />} {c.mode === "shadow" ? "Run shadow pass" : "Sync now"}
          </Button>
        </div>
        {(c.deprecated || []).length > 0 && <ul className="space-y-0.5 text-xs text-amber-200">{c.deprecated.map((d) => <li key={d}>{d}.</li>)}</ul>}
        {test && (
          <div className="rounded-lg border border-line/10 p-3 text-sm">
            <p className="flex items-center gap-2">{test.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <XCircle className="h-4 w-4 text-red-400" />} Test {fmtDateTime(test.checked_at)}</p>
            <ul className="mt-2 space-y-1 text-xs text-muted-foreground">{Object.entries(test.objects || {}).map(([o, r]) => (
              <li key={o}>{OBJ_LABEL[o] || o}: {r.ok ? `${r.records ?? 0} sample records, ${(r.mapped || []).length || Object.keys(r.mapped || {}).length} fields matched` : r.error || `error ${r.status}`}</li>
            ))}</ul>
            {Object.keys(test.maps || {}).length > 0 && <p className="mt-1 text-xs text-muted-foreground">Maps filled: {Object.entries(test.maps).map(([k, v]) => `${human(k).toLowerCase()} ${v?.filled ?? 0}`).join(", ")}</p>}
          </div>
        )}

        <div className="border-t border-line/10 pt-5">
          <Segmented layoutId="dp-tab" value={tab} onChange={setTab} options={[
            { key: "health", label: "Health" }, { key: "maps", label: "Maps" }, { key: "shadow", label: "Shadow report" }, { key: "conflicts", label: "Conflicts" },
            { key: "dead", label: `Failed pushes${health?.outbox?.dead_letter ? ` (${health.outbox.dead_letter})` : ""}` }, { key: "log", label: "Change log" },
          ]} testIdPrefix="dp-tab" />
          <div className="mt-4">
            {tab === "health" && (health ? <Health health={health} /> : <p className="text-sm text-muted-foreground">No health report yet.</p>)}
            {tab === "maps" && <Maps canEdit />}
            {tab === "shadow" && <Reconcile canEdit onClaimed={load} />}
            {tab === "conflicts" && <Conflicts />}
            {tab === "dead" && <DeadLetters canEdit onChanged={load} />}
            {tab === "log" && (log.length ? (
              <ul className="space-y-1 text-xs">{log.slice(0, 40).map((l, i) => <li key={i} className="text-muted-foreground">{fmtDateTime(l.at)} · {String(l.event || "").replace(/\./g, " ")} · {l.by}</li>)}</ul>
            ) : <p className="text-sm text-muted-foreground">No changes yet.</p>)}
          </div>
        </div>
      </div>
    </section>
  );
};

