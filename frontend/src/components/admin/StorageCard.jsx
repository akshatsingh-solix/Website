// Database storage (owner only). MarkHub keeps the database under a target share of the size set on the server by clearing
// old logs, caches and raw page events; business records are never removed here. Also shows the server's disk and the
// last nightly backup (written by `solix backup` on the server).
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, CloudUpload, DatabaseBackup, HardDrive, Loader2, PlugZap, Save, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cleanStorage, deleteCrmData, fetchFileStore, fetchStorage, formatApiError, moveFilesNow, saveFileStore, testFileStore } from "@/lib/adminApi";
import { ago, hasCore } from "@/components/admin/kit";
import { useAdmin } from "@/components/admin/AdminAuth";
import { CountUp } from "@/components/admin/motion";
import { Stage } from "@/components/admin/Stage";

const LABELS = {
  crm_companies: "CRM companies", crm_contacts: "CRM contacts", crm_deals: "CRM deals", crm_deal_events: "CRM deal history", crm_upload_parts: "CRM uploads in progress",
  events: "Website page events", visitors: "Visitor profiles", leads: "Leads", companies: "Radar accounts", contacts: "Outbound contacts", llm_calls: "AI model call log",
  tool_audit: "AI tool audit log", ops_runs: "Background job history", site_pages: "solix.com pages (Sol's knowledge)", files: "Uploaded files", content: "Content",
  company_signals: "Radar signals", radar_research: "Deep dives", chat_messages: "Chat messages", web_cache: "Web lookups cache", seo_cache: "SEO data cache",
  sends: "Emails sent", enrollments: "Sequence enrollments", notifications: "Alert history", submissions: "Form submissions", content_versions: "Content history",
};

const size = (mb) => (mb >= 1024 ? [(mb / 1024).toFixed(1), "GB"] : [Math.round(mb * 10) / 10, "MB"]);
const PARTS = ["#beee33", "#4aa8dc", "#8ecdf0", "#2f6f98", "#cfdbe8", "#7d90a8"];

/** The database as one bar: what fills it, how full it is, and where clean-up (target) and the import pause (ceiling) sit. */
const StorageBar = ({ data }) => {
  const u = data.usage;
  const top = [...data.collections].filter((c) => c.mb > 0).sort((a, b) => b.mb - a.mb).slice(0, PARTS.length);
  const parts = top.map((c, i) => ({ key: c.name, label: LABELS[c.name] || c.name, mb: c.mb, color: PARTS[i] }));
  const rest = Math.round((u.used_mb - parts.reduce((t, p) => t + p.mb, 0)) * 10) / 10;
  if (rest > 0) parts.push({ key: "_rest", label: "Everything else", mb: rest, color: "#47597a" });
  const [used, unit] = size(u.used_mb);
  const diskPct = u.disk_total_mb ? Math.round((u.disk_used_mb * 100) / u.disk_total_mb) : null;
  const facts = [
    diskPct !== null && ["Server disk", `${diskPct}%`, `of ${(u.disk_total_mb / 1024).toFixed(0)} GB`],
    ["Last backup", data.backup?.at ? ago(data.backup.at) : "None yet", data.backup?.at ? (data.backup.offsite ? "encrypted, copied to Backblaze" : "encrypted, on the server only") : "made every night at 17:30 UTC"],
    ["Room before ceiling", size(Math.max(0, u.room_mb)).join(" "), u.pct > u.ceiling_pct ? "imports are paused" : ""],
  ].filter(Boolean);
  const mark = (pct, label, right) => (
    <span className="absolute -bottom-1.5 -top-1.5 w-0.5 bg-foreground" style={{ left: `${pct}%` }}>
      <span className={cn("absolute bottom-full mb-1 whitespace-nowrap text-[13px] leading-[18px]", right ? "left-0" : "right-0")}>{label} {pct}%</span>
    </span>
  );
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
        <div>
          <p className="text-sm text-muted-foreground">Database storage</p>
          <p className="font-display text-[52px] leading-[56px] tracking-[-0.03em]"><CountUp value={used} /><span className="ml-1.5 text-2xl tracking-normal">{unit}</span></p>
          <p className="text-sm text-muted-foreground">{u.pct}% of {size(u.limit_mb).join(" ")} set on the server</p>
        </div>
        <dl className="flex flex-wrap gap-x-10 gap-y-4">
          {facts.map(([k, v, sub]) => <div key={k}><dt className="text-sm text-muted-foreground">{k}</dt><dd className="font-display text-2xl leading-8">{v}</dd>{sub && <dd className="text-sm text-muted-foreground">{sub}</dd>}</div>)}
        </dl>
      </div>
      <div className="relative mt-12 h-10">
        <div className="mh-grow-x flex h-full gap-0.5 overflow-hidden rounded-lg" role="img" aria-label={`${u.pct}% full. ${parts.map((p) => `${p.label} ${p.mb} MB`).join(", ")}.`}>
          {parts.map((p) => <span key={p.key} title={`${p.label}: ${p.mb} MB`} className="h-full min-w-[2px]" style={{ width: `${(p.mb / u.limit_mb) * 100}%`, background: p.color }} />)}
          <span className="h-full flex-1 bg-line/[0.09]" />
        </div>
        {mark(u.target_pct, "Target")}{mark(u.ceiling_pct, "Ceiling", true)}
      </div>
      <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
        {parts.map((p, i) => <li key={p.key} className="mh-fade flex items-center gap-2" style={{ "--i": i + 6 }}><i className="h-2.5 w-2.5 rounded-[3px]" style={{ background: p.color }} />{p.label} <span className="font-medium text-foreground">{size(p.mb).join(" ")}</span></li>)}
      </ul>
    </div>
  );
};

/** The same picture on its own, for the Owner console's overview. */
export const StorageStage = () => {
  const [data, setData] = useState(null);
  useEffect(() => { fetchStorage().then(setData).catch(() => {}); }, []);
  return data ? <Stage testId="owner-storage"><StorageBar data={data} /></Stage> : null;
};

// Uploaded files kept in Backblaze B2 (any S3-compatible bucket works), with only a small record of each in the database.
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
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Uploaded PDFs and images are kept in a private Backblaze B2 bucket, not in the database.
            A file that lands in the database moves across on its own (25 a minute, each checked before its database copy is removed). Links stay the same.</p>
        </div>
      </div>
      <div className="mt-3 text-sm text-muted-foreground">
        <div className="h-2 overflow-hidden rounded-full bg-line/10"><div className="h-full rounded-full bg-emerald-400" style={{ width: `${pct}%` }} /></div>
        <p className="mt-1.5"><span className="font-mono text-foreground">{st.in_storage}</span> files in file storage ({st.in_storage_mb} MB) ·{" "}
          <span className="font-mono text-foreground">{st.in_database}</span> still in the database ({st.in_database_mb} MB)
          {moving && " · moving"}</p>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {[["endpoint", "Endpoint", "https://s3.us-west-004.backblazeb2.com"], ["bucket", "Bucket", "solix-markhub-files"],
          ["region", "Region (blank for Backblaze)", ""], ["access_key", "Access key ID (Backblaze: keyID)", ""],
          ["secret", "Secret (Backblaze: applicationKey)", d.config.has_secret ? "Saved. Type to replace" : ""]].map(([k, label, ph]) => (
          <label key={k} className="text-sm text-muted-foreground">{label}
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

// The server's disk and the last backup: the two things that matter on a self-hosted database.
const ServerHealth = ({ u, backup, brief }) => {
  const diskPct = u.disk_total_mb ? Math.round((u.disk_used_mb * 100) / u.disk_total_mb) : null;
  const ageH = backup?.at ? (Date.now() - new Date(backup.at).getTime()) / 3600000 : null;
  const stale = ageH === null || ageH > 36;
  // The picture above already shows both numbers: only a late or missing backup still needs saying.
  if (brief) return !stale ? null : (
    <p className="flex items-start gap-2 rounded-lg bg-[var(--t-amber)]/10 p-3 text-sm" data-testid="server-health"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--t-amber)]" />
      {backup?.at ? "The last backup is older than a day: check the server (sudo solix backup)." : "No backup recorded yet. The server makes one every night at 17:30 UTC."}</p>
  );
  return (
    <div className="mt-4 grid gap-3 sm:grid-cols-2" data-testid="server-health">
      {diskPct !== null && (
        <div className="rounded-xl border border-line/10 p-4 text-sm text-muted-foreground">
          <p className="flex items-center gap-2 text-sm font-medium text-foreground"><HardDrive className="h-4 w-4 text-primary" /> Server disk</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-line/10"><div className={cn("h-full rounded-full", diskPct > 85 ? "bg-red-400" : diskPct > 70 ? "bg-amber-400" : "bg-emerald-400")} style={{ width: `${diskPct}%` }} /></div>
          <p className="mt-1.5"><span className="font-mono text-foreground">{(u.disk_used_mb / 1024).toFixed(1)} GB</span> of {(u.disk_total_mb / 1024).toFixed(0)} GB used · {diskPct}%</p>
        </div>
      )}
      <div className={cn("rounded-xl border p-4 text-sm text-muted-foreground", stale ? "border-amber-400/30" : "border-line/10")}>
        <p className="flex items-center gap-2 text-sm font-medium text-foreground">
          {stale ? <AlertTriangle className="h-4 w-4 text-amber-300" /> : <DatabaseBackup className="h-4 w-4 text-primary" />} Nightly backup</p>
        {backup?.at ? (
          <p className="mt-2">Last one {ago(backup.at)} · <span className="font-mono">{backup.size_mb} MB</span>, encrypted ·{" "}
            {backup.offsite ? <span className="text-emerald-300">copied to Backblaze</span> : <span className="text-amber-200">on the server only</span>}</p>
        ) : <p className="mt-2">No backup recorded yet. The server makes one every night at 17:30 UTC.</p>}
        {backup?.at && stale && <p className="mt-1 text-amber-200">Older than a day: check the server (sudo solix backup).</p>}
      </div>
    </div>
  );
};

export const StorageCard = ({ onStage = false }) => {
  const { user } = useAdmin();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState("");
  const allowed = hasCore(user, "storage");
  const load = () => fetchStorage().then(setData).catch(() => {});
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
      {onStage ? <Stage testId="owner-storage"><StorageBar data={data} /></Stage> : <div className="dark rounded-xl bg-[#0d192d] p-5 text-white"><StorageBar data={data} /></div>}
      {data.writes_blocked && (
        <p className="mt-3 rounded-lg border border-red-400/30 bg-red-400/10 p-3 text-sm text-red-200" data-testid="writes-blocked">
          The database is refusing writes, most likely because the server disk is full. Press Clean up now below; if that isn't enough,
          the server needs a bigger disk.</p>
      )}
      {data.files_rescue?.error && <p className="mt-3 rounded-lg border border-red-400/30 bg-red-400/10 p-3 text-sm text-red-200">File move stopped: {data.files_rescue.error}</p>}
      <ServerHealth u={u} backup={data.backup} brief={onStage} />
      {u.pct > u.ceiling_pct && <p className="mt-3 rounded-lg border border-red-400/30 bg-red-400/10 p-3 text-sm text-red-200">Above the ceiling. Imports are paused until there is room.</p>}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-medium text-foreground">Largest</h3>
          <ul className="divide-y divide-line/5 text-sm">{data.collections.slice(0, onStage ? 14 : 10).map((c) => (
            <li key={c.name} className="flex justify-between gap-2 py-1.5">
              <span className="truncate">{LABELS[c.name] || c.name}</span>
              <span className="text-sm tabular-nums text-muted-foreground">{c.mb} MB · {(c.count || 0).toLocaleString()}</span>
            </li>
          ))}</ul>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-medium text-foreground">Kept for</h3>
          <ul className="divide-y divide-line/5 text-sm">{data.rules.map((r) => (
            <li key={r.coll} className="flex justify-between gap-2 py-1.5"><span>{r.label}</span><span className="text-sm tabular-nums text-muted-foreground">{r.days} days · at least {r.floor}</span></li>
          ))}</ul>
        </div>
      </div>

      <FileStorage onChange={load} />

      <div className="mt-6 flex flex-wrap items-end gap-3">
        <Button disabled={!!busy} onClick={() => run("clean", cleanStorage, (r) => `Clean-up done: ${r.before_mb} MB → ${r.after_mb} MB`)} data-testid="storage-clean">
          {busy === "clean" ? <Loader2 className="animate-spin" /> : <Sparkles />} Clean up now</Button>
      </div>

      {data.log?.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-2 text-sm font-medium text-foreground">Recent clean-ups</h3>
          <ul className="space-y-1 text-sm text-muted-foreground">{data.log.slice(0, 5).map((l) => (
            <li key={l.at}>{ago(l.at)} · {l.reason}{l.freed_mb !== undefined ? ` · freed ${l.freed_mb} MB` : ` · ${l.before_mb} → ${l.after_mb} MB`}</li>
          ))}</ul>
        </div>
      )}

      <div className="mt-6 rounded-xl border border-red-400/20 p-4">
        <p className="text-sm font-medium">Delete all CRM data</p>
        <p className="mt-1 text-sm text-muted-foreground">Removes imported deals, companies, contacts and their history, and what the CRM sync added to Radar: accounts made from Digiprise that Radar hasn't worked on (no signals, leads, deep dive or notes) and contacts copied from Digiprise. CRM rules, field matching, saved reports and the Digiprise connection stay. Type DELETE CRM DATA to confirm.</p>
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
