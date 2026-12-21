// Database storage (owner only). MarkHub keeps usage under a target share of the database plan by clearing old logs,
// caches and raw page events; business records are never removed here.
import { useEffect, useState } from "react";
import { CheckCircle2, CloudUpload, HardDrive, Loader2, PlugZap, Save, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cleanStorage, deleteCrmData, deleteDatabase, fetchFileStore, fetchStorage, formatApiError, moveFilesNow, saveFileStore, saveStorage, testFileStore } from "@/lib/adminApi";
import { ago, hasCore } from "@/components/admin/kit";
import { useAdmin } from "@/components/admin/AdminAuth";

const LABELS = {
  crm_companies: "CRM companies", crm_contacts: "CRM contacts", crm_deals: "CRM deals", crm_deal_events: "CRM deal history", crm_upload_parts: "CRM uploads in progress",
  events: "Website page events", visitors: "Visitor profiles", leads: "Leads", companies: "Radar accounts", contacts: "Outbound contacts", llm_calls: "AI model call log",
  tool_audit: "AI tool audit log", ops_runs: "Background job history", site_pages: "solix.com pages (Sol's knowledge)", files: "Uploaded files", content: "Content",
  company_signals: "Radar signals", radar_research: "Deep dives", chat_messages: "Chat messages", web_cache: "Web lookups cache", seo_cache: "SEO data cache",
  sends: "Emails sent", enrollments: "Sequence enrollments", notifications: "Alert history", submissions: "Form submissions", content_versions: "Content history",
};

const Bar = ({ u }) => {
  const tone = u.pct > u.ceiling_pct ? "bg-red-400" : u.pct > u.target_pct ? "bg-amber-400" : "bg-emerald-400";
  return (
    <div>
      <div className="relative h-3 overflow-hidden rounded-full bg-line/10">
        <div className={cn("h-full rounded-full", tone)} style={{ width: `${Math.min(100, u.pct)}%` }} />
        <div className="absolute inset-y-0 border-l border-dashed border-white/60" style={{ left: `${u.target_pct}%` }} title={`Target ${u.target_pct}%`} />
        <div className="absolute inset-y-0 border-l-2 border-red-300/80" style={{ left: `${u.ceiling_pct}%` }} title={`Ceiling ${u.ceiling_pct}%`} />
      </div>
      <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
        <span><span className="font-mono text-foreground">{u.used_mb} MB</span> of {u.limit_mb} MB · <span className="font-mono text-foreground">{u.pct}%</span></span>
        <span>Target {u.target_pct}% · Ceiling {u.ceiling_pct}% · Room before ceiling <span className="font-mono">{Math.max(0, u.room_mb)} MB</span></span>
      </div>
    </div>
  );
};

// Uploaded files kept in Cloudflare R2 or Amazon S3, with only a small record of each in the database.
const FileStorage = ({ onChange }) => {
  const [d, setD] = useState(null);
  const [form, setForm] = useState({ endpoint: "", bucket: "", region: "", access_key: "", secret: "" });
  const [busy, setBusy] = useState("");
  const load = () => fetchFileStore().then((r) => {
    setD(r);
    setForm((f) => ({ ...f, endpoint: r.config.endpoint, bucket: r.config.bucket, region: r.config.region === "auto" ? "" : r.config.region, access_key: r.config.access_key }));
  }).catch(() => {});
  useEffect(() => { load(); }, []);
  // While files are moving (25 a minute), refresh the counts.
  const moving = d?.config.ready && d.status.in_database > 0;
  useEffect(() => {
    if (!moving) return undefined;
    const id = setInterval(() => { fetchFileStore().then(setD).catch(() => {}); }, 30000);
    return () => clearInterval(id);
  }, [moving]);
  if (!d) return null;
  const st = d.status;
  const total = st.in_database + st.in_storage;
  const pct = total ? Math.round((st.in_storage / total) * 100) : 0;
  const act = async (kind, fn, ok) => {
    setBusy(kind);
    try { const r = await fn(); const msg = ok(r); if (msg) toast.success(msg); load(); onChange(); } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(""); }
  };
  const save = () => act("save", () => {
    const body = { endpoint: form.endpoint, bucket: form.bucket, region: form.region.trim(), access_key: form.access_key };
    if (form.secret) body.secret = form.secret;
    return saveFileStore(body).then((r) => { setForm((f) => ({ ...f, secret: "" })); return r; });
  }, (r) => (r.config.ready ? "Saved. Files start moving within a minute." : "Saved"));
  const test = () => act("test", testFileStore, (r) => { if (!r.ok) throw new Error(r.error); return "Connected: a test file was written, read back and removed"; });
  return (
    <div className="mt-6 rounded-xl border border-line/10 p-4" data-testid="file-storage">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-2 text-sm font-medium"><CloudUpload className="h-4 w-4 text-primary" /> File storage
            {d.config.ready && <span className="inline-flex items-center gap-1 text-xs text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" /> Connected</span>}</p>
          <p className="mt-1 max-w-2xl text-xs text-muted-foreground">Uploaded PDFs and images belong in file storage, not in the database. Connect a private bucket in
            Backblaze B2 (free up to 10 GB, no card needed), Supabase Storage, Cloudflare R2 or Amazon S3. Existing files move across on their own, 25 a minute, each checked before its database copy is removed. Links stay the same.</p>
        </div>
      </div>
      <div className="mt-3 text-xs text-muted-foreground">
        <div className="h-2 overflow-hidden rounded-full bg-line/10"><div className="h-full rounded-full bg-emerald-400" style={{ width: `${pct}%` }} /></div>
        <p className="mt-1.5"><span className="font-mono text-foreground">{st.in_storage}</span> files in file storage ({st.in_storage_mb} MB) ·{" "}
          <span className="font-mono text-foreground">{st.in_database}</span> still in the database ({st.in_database_mb} MB)
          {moving && " · moving"}</p>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {[["endpoint", "Endpoint", "https://s3.us-west-004.backblazeb2.com"], ["bucket", "Bucket", "solix-markhub-files"],
          ["region", "Region (blank for Backblaze)", ""], ["access_key", "Access key ID (Backblaze: keyID)", ""],
          ["secret", "Secret (Backblaze: applicationKey)", d.config.has_secret ? "Saved. Type to replace" : ""]].map(([k, label, ph]) => (
          <label key={k} className="text-xs text-muted-foreground">{label}
            <Input className="mt-1" type={k === "secret" ? "password" : "text"} autoComplete="off" value={form[k]} placeholder={ph}
              onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
          </label>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" disabled={!!busy} onClick={save}>{busy === "save" ? <Loader2 className="animate-spin" /> : <Save />} Save</Button>
        <Button variant="outline" disabled={!!busy || !(d.config.endpoint && d.config.bucket && d.config.has_secret)} onClick={test}>
          {busy === "test" ? <Loader2 className="animate-spin" /> : <PlugZap />} Test</Button>
        <Button disabled={!!busy || !moving} onClick={() => act("move", moveFilesNow, (r) => `Moved ${r.moved} files (${r.freed_mb} MB freed)${r.failed ? `, ${r.failed} left in the database` : ""}`)}>
          {busy === "move" ? <Loader2 className="animate-spin" /> : <CloudUpload />} Move now</Button>
      </div>
    </div>
  );
};

// Atlas counts every database on the cluster. Others (old copies, test databases) can be deleted here.
const Databases = ({ u, busy, run }) => {
  const [confirm, setConfirm] = useState({});
  const others = (u.databases || []).filter((d) => !d.current);
  if (!others.length) return null;
  return (
    <div className="mt-4 rounded-xl border border-line/10 p-4" data-testid="other-databases">
      <p className="text-sm font-medium">Other databases on this cluster · {u.other_databases_mb} MB</p>
      <p className="mt-1 text-xs text-muted-foreground">Atlas counts these against the same plan. MarkHub doesn't use them. Delete one only if you know it isn't needed: type its name to confirm.</p>
      <ul className="mt-3 space-y-2 text-sm">{others.map((d) => (
        <li key={d.name} className="flex flex-wrap items-center gap-2">
          <span className="min-w-40 font-mono">{d.name}</span><span className="w-20 font-mono text-xs text-muted-foreground">{d.mb} MB</span>
          <Input className="w-48" value={confirm[d.name] || ""} placeholder={d.name} onChange={(e) => setConfirm({ ...confirm, [d.name]: e.target.value })} />
          <Button size="sm" variant="destructive" disabled={!!busy || (confirm[d.name] || "").trim() !== d.name}
            onClick={() => run(`db-${d.name}`, () => deleteDatabase(d.name, confirm[d.name]), () => `Database ${d.name} deleted`)}>
            {busy === `db-${d.name}` ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete</Button>
        </li>
      ))}</ul>
    </div>
  );
};

export const StorageCard = () => {
  const { user } = useAdmin();
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState("");
  const allowed = hasCore(user, "storage");
  const load = () => fetchStorage().then((d) => { setData(d); setForm({ limit_mb: d.usage.limit_mb, target_pct: d.usage.target_pct, ceiling_pct: d.usage.ceiling_pct }); }).catch(() => {});
  useEffect(() => { if (allowed) load(); }, [allowed]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!allowed || !data) return null;
  const u = data.usage;
  const run = async (kind, fn, ok) => {
    setBusy(kind);
    try { const r = await fn(); toast.success(ok(r)); load(); } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(""); }
  };
  return (
    <section id="storage" className="scroll-mt-24 rounded-2xl border border-line/10 bg-card p-6" data-testid="storage-card">
      <header className="mb-5 flex items-start gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-xl border border-line/10 bg-line/5"><HardDrive className="h-5 w-5 text-primary" /></span>
        <div>
          <h2 className="font-display text-lg">Database storage</h2>
          <p className="text-sm text-muted-foreground">Old logs, caches and raw page events are cleared on their own to stay under the target. Leads, accounts, CRM and content are never removed.</p>
        </div>
      </header>
      <Bar u={u} />
      {data.writes_blocked && (
        <p className="mt-3 rounded-lg border border-red-400/30 bg-red-400/10 p-3 text-sm text-red-200" data-testid="writes-blocked">
          MongoDB Atlas is refusing writes because the plan is full. With file storage connected, MarkHub moves all uploaded files out in one step
          and Atlas allows writes again shortly after. Nothing to do here.</p>
      )}
      {data.files_rescue?.phase === "restoring" && (
        <p className="mt-3 rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-100">
          Files are in file storage. {data.files_rescue.waiting} file records are waiting for Atlas to allow writes; they are put back every minute until it does. Files keep working meanwhile.</p>
      )}
      {data.files_rescue?.error && <p className="mt-3 rounded-lg border border-red-400/30 bg-red-400/10 p-3 text-sm text-red-200">File move stopped: {data.files_rescue.error}</p>}
      <Databases u={u} busy={busy} run={run} />
      {u.pct > u.ceiling_pct && <p className="mt-3 rounded-lg border border-red-400/30 bg-red-400/10 p-3 text-sm text-red-200">Above the ceiling. Imports are paused until there is room.</p>}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 font-mono text-[11px] uppercase tracking-widest text-muted-foreground">Largest</h3>
          <ul className="divide-y divide-line/5 text-sm">{data.collections.slice(0, 10).map((c) => (
            <li key={c.name} className="flex justify-between gap-2 py-1.5">
              <span className="truncate">{LABELS[c.name] || c.name}</span>
              <span className="font-mono text-xs text-muted-foreground">{c.mb} MB · {(c.count || 0).toLocaleString()}</span>
            </li>
          ))}</ul>
        </div>
        <div>
          <h3 className="mb-2 font-mono text-[11px] uppercase tracking-widest text-muted-foreground">Kept for</h3>
          <ul className="divide-y divide-line/5 text-sm">{data.rules.map((r) => (
            <li key={r.coll} className="flex justify-between gap-2 py-1.5"><span>{r.label}</span><span className="font-mono text-xs text-muted-foreground">{r.days} days · at least {r.floor}</span></li>
          ))}</ul>
        </div>
      </div>

      <FileStorage onChange={load} />

      <div className="mt-6 flex flex-wrap items-end gap-3">
        {[["limit_mb", "Plan size (MB)"], ["target_pct", "Target %"], ["ceiling_pct", "Ceiling %"]].map(([k, label]) => (
          <label key={k} className="text-xs text-muted-foreground">{label}
            <Input type="number" className="mt-1 w-28" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
          </label>
        ))}
        <Button variant="outline" disabled={!!busy} onClick={() => run("save", () => saveStorage({ limit_mb: Number(form.limit_mb), target_pct: Number(form.target_pct), ceiling_pct: Number(form.ceiling_pct) }), () => "Saved")}>
          {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />} Save</Button>
        <Button disabled={!!busy} onClick={() => run("clean", cleanStorage, (r) => `Clean-up done: ${r.before_mb} MB → ${r.after_mb} MB`)} data-testid="storage-clean">
          {busy === "clean" ? <Loader2 className="animate-spin" /> : <Sparkles />} Clean up now</Button>
      </div>

      {data.log?.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-2 font-mono text-[11px] uppercase tracking-widest text-muted-foreground">Recent clean-ups</h3>
          <ul className="space-y-1 text-xs text-muted-foreground">{data.log.slice(0, 5).map((l) => (
            <li key={l.at}>{ago(l.at)} · {l.reason}{l.freed_mb !== undefined ? ` · freed ${l.freed_mb} MB` : ` · ${l.before_mb} → ${l.after_mb} MB`}</li>
          ))}</ul>
        </div>
      )}

      <div className="mt-6 rounded-xl border border-red-400/20 p-4">
        <p className="text-sm font-medium">Delete all CRM data</p>
        <p className="mt-1 text-xs text-muted-foreground">Removes imported deals, companies, contacts and their history, and what the CRM sync added to Radar: accounts made from Digiprise that Radar hasn't worked on (no signals, leads, deep dive or notes) and contacts copied from Digiprise. CRM rules, field matching, saved reports and the Digiprise connection stay. If it fails right after freeing space, the database is still unblocking: try again in a few minutes. Type DELETE CRM DATA to confirm.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Input className="w-56" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="DELETE CRM DATA" />
          <Button variant="destructive" disabled={!!busy || confirm.trim().toUpperCase() !== "DELETE CRM DATA"}
            onClick={() => run("purge", () => deleteCrmData(confirm), (r) => `CRM data deleted (${r.freed_mb} MB freed; ${r.radar_accounts_removed ?? 0} Radar accounts and ${r.radar_contacts_removed ?? 0} contacts removed)`).then(() => setConfirm(""))}>
            {busy === "purge" ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete</Button>
        </div>
      </div>
    </section>
  );
};
