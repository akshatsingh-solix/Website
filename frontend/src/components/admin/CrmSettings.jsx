// Settings for the CRM: importing Digiprise exports, the live Digiprise connection, CRM rules, and the owner's core controls.
// Each card shows only to people the server lets in (the owner, or admins the owner delegated it to); everyone else never sees it.
import { useEffect, useRef, useState } from "react";
import { Database, Link2, Loader2, RefreshCw, Save, ShieldCheck, Upload } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  cancelCrmImport, fetchCore, fetchCrmImports, fetchCrmSettings, formatApiError, importCrmUpload, previewCrmUpload, relinkCrm,
  approveCrmImport, rejectCrmImport, resumeCrmImport, saveCore, saveCrmSettings, setCoreOwner, uploadCrmFile,
} from "@/lib/adminApi";
import { Badge, ago, fmtDateTime, hasCore, inputCls, isManagerUser, selectCls } from "@/components/admin/kit";
import { useAdmin } from "@/components/admin/AdminAuth";

export { hasCore } from "@/components/admin/kit";

const Card = ({ id, icon: Icon, title, sub, children, testId }) => (
  <section id={id} className="scroll-mt-24 rounded-2xl border border-line/10 bg-card p-6" data-testid={testId}>
    <div className="flex items-center gap-3">
      <span className="grid h-10 w-10 place-items-center rounded-xl border border-line/10 bg-accent/50 text-primary-ink"><Icon className="h-5 w-5" strokeWidth={1.5} /></span>
      <div><p className="font-display text-lg font-medium">{title}</p>{sub && <p className="text-xs text-muted-foreground">{sub}</p>}</div>
    </div>
    <div className="mt-5">{children}</div>
  </section>
);

const OBJ_LABEL = { deal: "Deals", company: "Companies", contact: "Contacts", links: "Links" };
// What an import file can hold. "Links" is only a job label (a relink run), never a file type.
const IMPORT_OBJECTS = ["deal", "company", "contact"];
const STATUS_TONE = { awaiting_approval: "border-amber-400/40 bg-amber-400/10 text-amber-200", rejected: "border-line/15 bg-line/5 text-muted-foreground", done: "border-emerald-400/40 bg-emerald-400/10 text-emerald-200", failed: "border-red-400/40 bg-red-400/10 text-red-200", running: "border-sky-400/40 bg-sky-400/10 text-sky-200", linking: "border-sky-400/40 bg-sky-400/10 text-sky-200", queued: "border-line/15 bg-line/5 text-muted-foreground", cancelled: "border-line/15 bg-line/5 text-muted-foreground", stalled: "border-amber-400/40 bg-amber-400/10 text-amber-200" };
const STATUS_LABEL = { awaiting_approval: "Waiting for approval", rejected: "Declined", done: "Done", failed: "Failed", running: "Importing", linking: "Linking", queued: "Waiting", cancelled: "Stopped", stalled: "Stopped: server restarted" };
const ACTIVE = ["queued", "running", "linking"];

// --- Import ----------------------------------------------------------------------------------------------------------

const Importer = ({ onDone }) => {
  const fileRef = useRef(null);
  const [step, setStep] = useState("pick"); // pick | uploading | preview | importing
  const [progress, setProgress] = useState(0);
  const [upload, setUpload] = useState(null);
  const [preview, setPreview] = useState(null);
  const [obj, setObj] = useState("");
  const [overrides, setOverrides] = useState({});
  const [fullList, setFullList] = useState(false);

  const pick = async (file) => {
    if (!file) return;
    setStep("uploading");
    setProgress(0);
    try {
      const id = await uploadCrmFile(file, setProgress);
      setUpload({ id, name: file.name });
      const pv = await previewCrmUpload(id);
      setPreview(pv);
      setObj(pv.object || "");
      setFullList(pv.object === "deal");
      setStep("preview");
    } catch (e) {
      toast.error(formatApiError(e));
      setStep("pick");
    }
  };
  const repreview = async (o, map = overrides) => {
    try { setPreview(await previewCrmUpload(upload.id, { object: o || undefined, mapping: map })); } catch (e) { toast.error(formatApiError(e)); }
  };
  const start = async () => {
    setStep("importing");
    try {
      await importCrmUpload(upload.id, { object: obj, full_list: fullList, mapping: Object.keys(overrides).length ? overrides : undefined });
      toast.success("Import started. It runs in the background.");
      setStep("pick"); setUpload(null); setPreview(null); setOverrides({});
      onDone?.();
    } catch (e) {
      toast.error(formatApiError(e));
      setStep("preview");
    }
  };

  if (step === "uploading") {
    return (
      <div className="rounded-xl border border-line/10 p-4">
        <p className="text-sm">Uploading… {Math.round(progress * 100)}%</p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line/10"><div className="h-full bg-primary transition-all" style={{ width: `${progress * 100}%` }} /></div>
      </div>
    );
  }
  if (step === "preview" && preview) {
    return (
      <div className="space-y-4 rounded-xl border border-line/10 p-4" data-testid="crm-import-preview">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm font-medium">{upload.name}</p>
          <span className="text-xs text-muted-foreground">{preview.rows?.toLocaleString()} rows</span>
          <select aria-label="This file holds" value={obj} onChange={(e) => { setObj(e.target.value); setFullList(e.target.value === "deal"); repreview(e.target.value); }} className={selectCls}>
            <option value="">This file holds…</option>{IMPORT_OBJECTS.map((k) => <option key={k} value={k}>{OBJ_LABEL[k]}</option>)}
          </select>
        </div>
        {obj && (
          <>
            <p className="text-sm">{preview.mapped_count} columns matched, {preview.unmapped_count} kept as extra details.</p>
            {preview.missing_critical?.length > 0 && <p className="rounded-lg border border-amber-400/30 bg-amber-400/5 p-2 text-sm text-amber-100">Not found in this file: {preview.missing_critical.join(", ")}. Match a column below, or import anyway.</p>}
            <details className="rounded-lg border border-line/10 p-3">
              <summary className="cursor-pointer text-sm">Column matching</summary>
              <div className="mt-3 grid max-h-72 gap-1 overflow-y-auto">
                {(preview.mapping || []).map((m) => (
                  <div key={m.column} className="grid grid-cols-2 items-center gap-2 text-xs">
                    <span className="truncate text-muted-foreground" title={m.column}>{m.column}</span>
                    <select className={cn(selectCls, "h-8 text-xs")} value={overrides[m.column] ?? m.field ?? ""} onChange={(e) => { const next = { ...overrides, [m.column]: e.target.value }; setOverrides(next); repreview(obj, next); }}>
                      <option value="">Keep as extra detail</option>{(preview.fields || []).map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                    </select>
                  </div>
                ))}
              </div>
            </details>
            {(preview.sample || []).length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead><tr className="text-left text-muted-foreground">{Object.keys(preview.sample[0]).filter((k) => k !== "gaps").map((k) => <th key={k} className="py-1 pr-3 font-normal">{k.replace(/_/g, " ")}</th>)}</tr></thead>
                  <tbody>{preview.sample.slice(0, 5).map((r, i) => <tr key={i} className="border-t border-line/5">{Object.entries(r).filter(([k]) => k !== "gaps").map(([k, v]) => <td key={k} className="max-w-[160px] truncate py-1 pr-3">{v == null ? "—" : String(v)}</td>)}</tr>)}</tbody>
                </table>
              </div>
            )}
            {obj === "deal" && (
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={fullList} onChange={(e) => setFullList(e.target.checked)} />
                <span>This is the full deal list. Deals missing from it are marked “no longer in Digiprise” (never deleted).</span></label>
            )}
          </>
        )}
        <div className="flex gap-2">
          <Button disabled={!obj} onClick={start} data-testid="crm-import-start"><Upload /> Import</Button>
          <Button variant="ghost" onClick={() => { setStep("pick"); setPreview(null); }}>Cancel</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-dashed border-line/20 p-6 text-center">
      <p className="text-sm">Upload a Digiprise export (CSV): deals, companies or contacts.</p>
      <p className="mt-1 text-xs text-muted-foreground">Import companies and contacts first, then deals. Importing the same file again only applies changes.</p>
      <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} data-testid="crm-file-input" />
      <Button className="mt-4" disabled={step === "importing"} onClick={() => fileRef.current?.click()}>{step === "importing" ? <Loader2 className="animate-spin" /> : <Upload />} Choose file</Button>
    </div>
  );
};

const n = (v) => (v || 0).toLocaleString();

const ImportRow = ({ j, onChange }) => {
  const { user } = useAdmin();
  const [busy, setBusy] = useState("");
  const canApprove = hasCore(user, "crm_data") && user?.role === "admin";
  const status = j.stalled ? "stalled" : j.status;
  const c = j.counts || {};
  const total = j.total_rows || 0;
  const read = j.rows_done || c.read || 0;
  const pct = total ? Math.min(100, Math.round((read / total) * 100)) : null;
  const act = async (kind) => {
    setBusy(kind);
    try {
      if (kind === "resume") { await resumeCrmImport(j.id); toast.success("Continuing from where it stopped"); }
      else if (kind === "approve") { await approveCrmImport(j.id); toast.success("Approved: it runs now"); }
      else if (kind === "reject") {
        const note = window.prompt("Why decline it? (optional, the uploader sees this)");
        if (note === null) return;
        await rejectCrmImport(j.id, note || undefined); toast.success("Declined: nothing from the file was applied");
      } else { await cancelCrmImport(j.id); toast.success("Stopped"); }
      onChange();
    } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(""); }
  };
  return (
    <li className="py-2.5" data-testid={`crm-import-${j.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0"><span className="font-medium">{OBJ_LABEL[j.object] || j.object}</span> <span className="text-muted-foreground">· {j.filename} · {ago(j.created_at)}</span></span>
        <span className="flex items-center gap-2">
          {c.rows ? <span className="font-mono text-xs text-muted-foreground">{n(c.rows)} rows · {n(c.added)} new · {n(c.updated)} changed</span> : null}
          <Badge className={STATUS_TONE[status] || STATUS_TONE.queued} title={j.error || j.warning}>{STATUS_LABEL[status] || status}</Badge>
          {j.can_resume && canApprove && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => act("resume")} data-testid="crm-import-resume">{busy === "resume" ? <Loader2 className="animate-spin" /> : <RefreshCw />} Resume</Button>}
          {["queued", "running"].includes(j.status) && !j.stalled && canApprove && <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => act("cancel")}>Stop</Button>}
          {j.status === "awaiting_approval" && canApprove && <>
            <Button size="sm" disabled={!!busy} onClick={() => act("approve")} data-testid="crm-import-approve">{busy === "approve" ? <Loader2 className="animate-spin" /> : null} Approve</Button>
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => act("reject")} data-testid="crm-import-reject">Decline</Button>
          </>}
        </span>
      </div>
      {j.status === "running" && pct !== null && (
        <div className="mt-2 flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line/10"><div className={cn("h-full rounded-full", j.stalled ? "bg-amber-400" : "bg-sky-400")} style={{ width: `${pct}%` }} /></div>
          <span className="font-mono text-xs text-muted-foreground">{n(read)} / {n(total)}</span>
        </div>
      )}
      {j.status === "linking" && !j.stalled && <p className="mt-1 text-xs text-muted-foreground">Rows are in. Connecting companies, contacts, deals, Radar and leads: this can take a few minutes.</p>}
      {j.stalled && <p className="mt-1 text-xs text-amber-200">The server restarted during this import. It continues on its own within a few minutes, or press Resume. Rows already in are kept.</p>}
      {j.status === "awaiting_approval" && <p className="mt-1 text-xs text-muted-foreground">Uploaded by {j.by}. Nothing from it is applied until the owner, or an admin they gave imports to, approves it.</p>}
      {j.status === "rejected" && j.review_note && <p className="mt-1 text-xs text-muted-foreground">Declined by {j.approved_by}: {j.review_note}</p>}
      {j.status === "failed" && j.error && <p className="mt-1 text-xs text-red-200">{j.error}</p>}
      {j.warning && <p className="mt-1 text-xs text-amber-200">{j.warning}</p>}
      {j.resumed_from ? <p className="mt-1 text-xs text-muted-foreground">Continued from row {n(j.resumed_from)}.</p> : null}
    </li>
  );
};

const ImportHistory = ({ items, onChange }) => (
  <ul className="divide-y divide-line/5 text-sm">{items.slice(0, 8).map((j) => <ImportRow key={j.id} j={j} onChange={onChange} />)}</ul>
);

export const CrmDataCard = () => {
  const { user } = useAdmin();
  const [imports, setImports] = useState([]);
  const [cfg, setCfg] = useState(null);
  const [busy, setBusy] = useState("");
  const admin = hasCore(user, "crm_data") && user?.role === "admin";
  const manager = isManagerUser(user);  // uploads files; each import waits for approval
  const canEdit = admin || manager;
  const load = () => Promise.all([fetchCrmImports(), admin ? fetchCrmSettings() : Promise.resolve(null)]).then(([i, s]) => { setImports(Array.isArray(i) ? i : i.items || []); setCfg(s); }).catch(() => {});
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!imports.some((j) => ACTIVE.includes(j.status))) return undefined;
    const t = setInterval(() => fetchCrmImports().then((i) => setImports(Array.isArray(i) ? i : i.items || [])).catch(() => {}), 4000);
    return () => clearInterval(t);
  }, [imports]);
  if (!canEdit) return null;
  const set = (k, v) => setCfg({ ...cfg, [k]: v });
  const save = async () => {
    setBusy("save");
    try {
      setCfg({ ...cfg, ...(await saveCrmSettings({ exclude_open_deals: cfg.exclude_open_deals, exclude_customers: cfg.exclude_customers, cooling_off_days: Number(cfg.cooling_off_days), owner_routing: cfg.owner_routing, stalled_days: Number(cfg.stalled_days), legacy_before: cfg.legacy_before, scopes: cfg.scopes, manager_scope: cfg.manager_scope, radar_accounts: cfg.radar_accounts || "deals", radar_contacts: cfg.radar_contacts !== false })) });
      toast.success("CRM rules saved");
    } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(""); }
  };
  const relink = async () => { setBusy("relink"); try { await relinkCrm(); toast.success("Rebuilding links: progress shows in the list above"); load(); } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(""); } };
  return (
    <Card id="crm-data" icon={Database} title="CRM data" sub={admin ? "Digiprise exports, and the rules Radar and EchoLocate follow" : "Digiprise exports"} testId="crm-data-card">
      {manager && <p className="mb-3 text-sm text-muted-foreground">Your imports run once the owner, or an admin they gave imports to, approves them. You'll get a note in your CRM inbox either way.</p>}
      <Importer onDone={load} />
      {imports.length > 0 && <div className="mt-4"><ImportHistory items={imports} onChange={load} /></div>}
      {cfg && (
        <div className="mt-6 grid gap-4 border-t border-line/10 pt-5">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Rules for Radar and EchoLocate</p>
          {[["exclude_open_deals", "Never email a company with an open Digiprise deal"], ["exclude_customers", "Never email existing customers"], ["owner_routing", "Give accounts to their Digiprise owner (when that person is active)"]].map(([k, label]) => (
            <label key={k} className="flex items-center justify-between gap-4 text-sm"><span>{label}</span><Switch checked={!!cfg[k]} onCheckedChange={(v) => set(k, v)} /></label>
          ))}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs text-muted-foreground">Wait after a lost deal (days)<Input type="number" min="0" className={cn(inputCls, "mt-1")} value={cfg.cooling_off_days ?? 90} onChange={(e) => set("cooling_off_days", e.target.value)} /></label>
            <label className="text-xs text-muted-foreground">Stalled after (days in a stage)<Input type="number" min="7" className={cn(inputCls, "mt-1")} value={cfg.stalled_days ?? 120} onChange={(e) => set("stalled_days", e.target.value)} /></label>
            <label className="text-xs text-muted-foreground">Old records are before<Input type="date" className={cn(inputCls, "mt-1")} value={cfg.legacy_before || ""} onChange={(e) => set("legacy_before", e.target.value)} /></label>
          </div>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">CRM in Radar</p>
          <label className="flex items-center justify-between gap-4 text-sm">
            <span>CRM accounts in Radar<span className="block text-xs text-muted-foreground">Radar watches them for signals, finds people and suggests cross-sell and win-back plays. Open deals and customers still get no cold outreach.</span></span>
            <select className={cn(selectCls, "w-56")} value={cfg.radar_accounts || "deals"} onChange={(e) => set("radar_accounts", e.target.value)} data-testid="crm-radar-accounts">
              <option value="deals">Accounts with deals, and customers</option><option value="all">Every CRM account</option><option value="off">Only link accounts Radar found</option>
            </select>
          </label>
          <label className="flex items-center justify-between gap-4 text-sm">
            <span>CRM contacts in Radar<span className="block text-xs text-muted-foreground">The people sales already knows appear on the account, in the buying committee and in Outbound.</span></span>
            <Switch checked={cfg.radar_contacts !== false} onCheckedChange={(v) => set("radar_contacts", v)} data-testid="crm-radar-contacts" />
          </label>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Who sees which deals</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {["sales", "viewer", "editor", "compliance"].map((role) => (
              <label key={role} className="text-xs capitalize text-muted-foreground">{role === "viewer" ? "Leadership" : role}
                <select className={cn(selectCls, "mt-1 w-full")} value={cfg.scopes?.[role] || "own"} onChange={(e) => set("scopes", { ...cfg.scopes, [role]: e.target.value })}>
                  <option value="own">Own deals</option><option value="team">Their team</option><option value="all">All deals</option>
                </select>
              </label>
            ))}
            <label className="text-xs text-muted-foreground">Sales managers
              <select className={cn(selectCls, "mt-1 w-full")} value={cfg.manager_scope || "team"} onChange={(e) => set("manager_scope", e.target.value)}>
                <option value="team">Their team</option><option value="all">All deals</option>
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={save} disabled={busy === "save"}>{busy === "save" ? <Loader2 className="animate-spin" /> : <Save />} Save rules</Button>
            <Button variant="outline" onClick={relink} disabled={busy === "relink"}>{busy === "relink" ? <Loader2 className="animate-spin" /> : <Link2 />} Rebuild links</Button>
          </div>
        </div>
      )}
    </Card>
  );
};

// --- Digiprise connection ----------------------------------------------------------------------------------------------
// One card for the whole connection (mode, maps, shadow report and claim, health, dead letters): see crm/DigipriseConnection.

export { DigipriseCard } from "@/components/admin/crm/DigipriseConnection";

// --- Owner's core controls -------------------------------------------------------------------------------------------

export const CoreControlsCard = () => {
  const { user } = useAdmin();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (user?.owner) fetchCore().then(setData).catch(() => {}); }, [user?.owner]);
  if (!user?.owner || !data) return null;
  const toggle = async (key, on) => {
    setBusy(true);
    const delegated = data.controls.filter((c) => (c.key === key ? on : c.delegated)).map((c) => c.key);
    try { setData(await saveCore({ delegated })); toast.success(on ? "Admins can now use this" : "Only you can use this now"); } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(false); }
  };
  const owner = async (u, on) => {
    if (on && !window.confirm(`Make ${u.email} an owner? Owners can change every core setting, including this list.`)) return;
    try { setData(await setCoreOwner(u.id, on)); } catch (e) { toast.error(formatApiError(e)); }
  };
  return (
    <Card id="core" icon={ShieldCheck} title="Core controls" sub="Only owners see this. Other admins don't see these settings at all, unless you share one below." testId="core-controls-card">
      <ul className="divide-y divide-line/5">{data.controls.map((c) => (
        <li key={c.key} className="flex items-center justify-between gap-4 py-3">
          <div className="min-w-0"><p className="text-sm font-medium">{c.label}</p><p className="text-xs text-muted-foreground">{c.covers}</p></div>
          <label className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">{c.delegated ? "Admins too" : "Owner only"}<Switch disabled={busy} checked={c.delegated} onCheckedChange={(v) => toggle(c.key, v)} /></label>
        </li>
      ))}</ul>
      <div className="mt-5 border-t border-line/10 pt-4">
        <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Owners</p>
        <ul className="space-y-2">{data.admins.map((u) => (
          <li key={u.id} className="flex items-center justify-between gap-3 text-sm">
            <span>{u.name || u.email} <span className="text-muted-foreground">{u.email}</span></span>
            {u.owner_from_env ? <Badge className="border-line/15 bg-line/5 text-muted-foreground">Owner (server)</Badge>
              : <label className="flex items-center gap-2 text-xs text-muted-foreground">Owner<Switch checked={u.owner} disabled={u.email === data.me} onCheckedChange={(v) => owner(u, v)} /></label>}
          </li>
        ))}</ul>
      </div>
      {data.audit?.length > 0 && (
        <details className="mt-4 text-xs"><summary className="cursor-pointer text-muted-foreground">History</summary>
          <ul className="mt-2 space-y-1">{data.audit.slice(0, 30).map((a, i) => <li key={i} className="text-muted-foreground">{fmtDateTime(a.at)} · {a.event} · {a.by}</li>)}</ul>
        </details>
      )}
    </Card>
  );
};
