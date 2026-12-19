// Repair runs for links and product lines: a dry run reports what would change, Apply makes the change, and the newest
// applied run can be undone. Runs happen on the server in the background; this card polls while one is going.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, ChevronDown, FlaskConical, Loader2, Play, Undo2, Wrench, XCircle } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { fetchCrmDataHealth, fetchCrmRepairRun, fetchCrmRepairRuns, formatApiError, startCrmRepair, undoCrmRepair } from "@/lib/adminApi";
import { Badge, Panel, ago, fmtDateTime } from "@/components/admin/kit";
import { EmptyState } from "@/components/admin/ui";
import { money } from "@/components/admin/crmKit";
import { Quality } from "@/pages/admin/AdminCrm";
import { fetchAllDeals, human, useCrm } from "@/components/admin/crm/crmShared";
import { QualityNote } from "@/components/admin/crm/QualityNote";
import { DealTable } from "@/components/admin/crm/DealTable";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

const ACTIVE = ["queued", "running", "undo_queued", "undoing"];
const STATUS = {
  queued: ["Waiting", "border-line/15 bg-line/5 text-muted-foreground"], running: ["Running", "border-sky-400/40 bg-sky-400/10 text-sky-200"],
  done: ["Done", "border-emerald-400/40 bg-emerald-400/10 text-emerald-200"], failed: ["Failed", "border-red-400/40 bg-red-400/10 text-red-200"],
  undo_queued: ["Undo waiting", "border-amber-400/40 bg-amber-400/10 text-amber-200"], undoing: ["Undoing", "border-amber-400/40 bg-amber-400/10 text-amber-200"],
  undone: ["Undone", "border-line/15 bg-line/5 text-muted-foreground"], undo_failed: ["Undo failed", "border-red-400/40 bg-red-400/10 text-red-200"],
};
const KIND = {
  links: { title: "Links", text: "Re-match deals, accounts, people and companies: claim Digiprise IDs, fold placeholder accounts into real ones, group accounts into companies." },
  products: { title: "Product lines", text: "Read each imported deal's products and values, fix the catalogue, and add the product lines it can be sure of. The rest go to Needs product lines." },
};
const fmt = (k, v) => (v == null ? "—" : typeof v === "number" ? (/amount/.test(k) ? money(v) : /pct/.test(k) ? `${v}%` : v.toLocaleString()) : typeof v === "object" ? null : String(v));

/** Before and after side by side (numbers only), then the run's counts. */
const Report = ({ run }) => {
  const r = run.report || {};
  const before = r.before || {};
  const after = r.after || {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => typeof (before[k] ?? after[k]) !== "object");
  const counts = Object.entries(r.counts || {}).filter(([, v]) => typeof v === "number");
  const nested = [...Object.entries(before), ...Object.entries(after), ...Object.entries(r)].filter(([k, v]) => v && typeof v === "object" && !Array.isArray(v) && !["before", "after", "counts"].includes(k));
  return (
    <div className="mt-3 grid gap-4 text-xs lg:grid-cols-2">
      {keys.length > 0 && (
        <div className="overflow-x-auto"><table className="w-full">
          <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-1">Measure</th><th className="text-right">Before</th><th className="text-right">{run.dry_run ? "" : "After"}</th></tr></thead>
          <tbody>{keys.map((k) => (
            <tr key={k} className="border-t border-line/5"><td className="py-1 pr-2">{human(k)}</td><td className="text-right font-mono tabular-nums">{fmt(k, before[k])}</td>
              <td className={cn("text-right font-mono tabular-nums", !run.dry_run && after[k] !== before[k] && "text-teal")}>{run.dry_run ? "" : fmt(k, after[k])}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {counts.length > 0 && (
        <div className="overflow-x-auto"><table className="w-full">
          <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-1">{run.dry_run ? "Would change" : "Changed"}</th><th className="text-right">Count</th></tr></thead>
          <tbody>{counts.sort((a, b) => b[1] - a[1]).map(([k, v]) => <tr key={k} className="border-t border-line/5"><td className="py-1 pr-2">{human(k)}</td><td className="text-right font-mono tabular-nums">{fmt(k, v)}</td></tr>)}</tbody>
        </table></div>
      )}
      {nested.slice(0, 2).map(([k, v]) => (
        <div key={k}><p className="mb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{human(k)}</p>
          <ul className="space-y-0.5">{Object.entries(v).slice(0, 12).map(([a, b]) => <li key={a} className="flex justify-between gap-2"><span className="truncate">{a}</span><span className="font-mono">{typeof b === "number" ? fmt(k, b) : ""}</span></li>)}</ul></div>
      ))}
      {!keys.length && !counts.length && <p className="text-muted-foreground">{run.error || "No report yet."}</p>}
    </div>
  );
};

const Run = ({ run, onUndo }) => {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(null);
  const [label, tone] = STATUS[run.status] || [run.status, ""];
  const toggle = () => { setOpen(!open); if (!open && !full) fetchCrmRepairRun(run.id).then(setFull).catch(() => setFull(run)); };
  return (
    <li className="py-2.5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge className={tone}>{label}</Badge>
        <span className="font-medium">{KIND[run.kind || "links"]?.title || run.kind}</span>
        <span className="text-muted-foreground">{run.dry_run ? "Dry run" : "Applied"} · {fmtDateTime(run.created_at)} · {run.by}</span>
        <span className="ml-auto flex items-center gap-1">
          {run.can_undo && <Button size="sm" variant="outline" onClick={() => onUndo(run)}><Undo2 className="h-3.5 w-3.5" /> Undo</Button>}
          {["done", "failed", "undone"].includes(run.status) && <Button size="sm" variant="ghost" onClick={toggle}>Report <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} /></Button>}
        </span>
      </div>
      {run.error && <p className="mt-1 text-xs text-red-300">{run.error}</p>}
      {open && (full ? <Report run={full} /> : <Loader2 className="mt-2 h-4 w-4 animate-spin text-muted-foreground" />)}
    </li>
  );
};

export const RepairRuns = () => {
  const [runs, setRuns] = useState(null);
  const [busy, setBusy] = useState("");
  const load = useCallback(() => fetchCrmRepairRuns().then((r) => setRuns(r.runs || [])).catch((e) => { toast.error(formatApiError(e)); setRuns([]); }), []);
  useEffect(() => { load(); }, [load]);
  const going = (runs || []).some((r) => ACTIVE.includes(r.status));
  useEffect(() => {
    if (!going) return undefined;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [going, load]);
  const start = async (kind, dry) => {
    if (!dry && !window.confirm(`Apply the ${KIND[kind].title.toLowerCase()} repair? Every change is logged, and you can undo this run afterwards.`)) return;
    setBusy(`${kind}:${dry}`);
    try { await startCrmRepair(kind, { dry_run: dry }); toast.success(dry ? "Dry run started. The report shows below when it finishes." : "Repair started"); load(); }
    catch (e) { toast.error(formatApiError(e)); } finally { setBusy(""); }
  };
  const undo = async (run) => {
    if (!window.confirm("Undo this run? Everything it changed is put back.")) return;
    try { await undoCrmRepair(run.id); toast.success("Undo started"); load(); } catch (e) { toast.error(formatApiError(e)); }
  };
  const lastDry = (kind) => (runs || []).find((r) => (r.kind || "links") === kind && r.dry_run && r.status === "done");
  return (
    <div className="space-y-6" data-testid="crm-repair">
      <div className="grid gap-6 lg:grid-cols-2">{Object.entries(KIND).map(([k, v]) => (
        <Panel key={k} title={`Repair ${v.title.toLowerCase()}`} sub={v.text}>
          <ol className="mb-4 space-y-1 text-xs text-muted-foreground">
            <li className="flex items-center gap-2">{lastDry(k) ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> : <span className="grid h-3.5 w-3.5 place-items-center rounded-full border border-line/30 text-[9px]">1</span>} Dry run: see what would change{lastDry(k) ? ` (last ${ago(lastDry(k).finished_at || lastDry(k).created_at)})` : ""}</li>
            <li className="flex items-center gap-2"><span className="grid h-3.5 w-3.5 place-items-center rounded-full border border-line/30 text-[9px]">2</span> Apply: make the changes, all logged</li>
            <li className="flex items-center gap-2"><span className="grid h-3.5 w-3.5 place-items-center rounded-full border border-line/30 text-[9px]">3</span> Undo the newest run if the result looks wrong</li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={going || !!busy} onClick={() => start(k, true)} data-testid={`crm-repair-${k}-dry`}>{busy === `${k}:true` ? <Loader2 className="animate-spin" /> : <FlaskConical />} Dry run</Button>
            <Button disabled={going || !!busy || !lastDry(k)} title={lastDry(k) ? undefined : "Run a dry run first"} onClick={() => start(k, false)} data-testid={`crm-repair-${k}-apply`}>{busy === `${k}:false` ? <Loader2 className="animate-spin" /> : <Play />} Apply</Button>
          </div>
        </Panel>
      ))}</div>
      <Panel title="Runs" sub={going ? "A run is going. This list updates by itself." : "Newest first"} action={going && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}>
        {runs === null ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : !runs.length ? <EmptyState compact icon={Wrench} title="No runs yet" body="Start with a dry run: it changes nothing." />
          : <ul className="divide-y divide-line/5">{runs.map((r) => <Run key={r.id} run={r} onUndo={undo} />)}</ul>}
      </Panel>
    </div>
  );
};

// Fix lists the deal list page cannot filter by: shown here as a sortable, filterable list of the deals concerned.
const LOCAL_FIXES = {
  currency_assumed: (deals) => deals.filter((d) => d.currency_assumed),
  inactive_owner: (deals) => deals.filter((d) => d.owner_active === false),
  duplicates: (deals) => {
    const key = (d) => `${String(d.name || "").trim().toLowerCase()}|${d.created_date || ""}`;
    const n = {};
    deals.forEach((d) => { if (d.name) n[key(d)] = (n[key(d)] || 0) + 1; });
    return deals.filter((d) => d.name && n[key(d)] > 1);
  },
};
// Links into the pipeline open its list (with the filter), not the board.
const fixLink = (link) => (link.startsWith("/admin/crm/pipeline") && !/[?&]view=/.test(link) ? link.replace(/\?|$/, (m) => (m ? "?view=list&" : "?view=list")) : link);

const FixList = ({ item, onClose }) => {
  const { openDeal } = useCrm();
  const [deals, setDeals] = useState(undefined);
  useEffect(() => {
    if (!item) return;
    setDeals(undefined);
    fetchAllDeals({ stage_group: "open|won|lost|no_opp|review" }, 6000).then((r) => setDeals(LOCAL_FIXES[item.key](r.deals))).catch((e) => { toast.error(formatApiError(e)); setDeals(null); });
  }, [item]);
  return (
    <Sheet open={!!item} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto border-line/10 bg-background text-foreground sm:max-w-5xl">
        <SheetHeader><SheetTitle className="font-display">{item?.fix?.label || item?.label}</SheetTitle><SheetDescription>{item?.label}. Open a deal to fix it.</SheetDescription></SheetHeader>
        <div className="mt-4">{deals === undefined ? <div className="grid h-32 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>
          : deals === null ? <p className="text-sm text-muted-foreground">The deals could not be loaded.</p> : <DealTable deals={deals} onOpen={openDeal} />}</div>
      </SheetContent>
    </Sheet>
  );
};

/**
 * Data health: how complete and well linked the deals you see are (confirmed account, contact, confirmed
 * product lines, assumed currency, ambiguous links, duplicates), each figure with the queue or list that fixes it.
 */
export const DataHealth = () => {
  const [data, setData] = useState(undefined);
  const [fix, setFix] = useState(null);
  useEffect(() => { fetchCrmDataHealth().then(setData).catch(() => setData(null)); }, []);
  if (data === undefined) return <div className="grid h-32 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>;
  if (data === null) return <Quality />;
  return (
    <div className="space-y-6" data-testid="crm-data-health">
      <Panel title="Data health" sub={`${(data.deals || 0).toLocaleString()} deals counted${data.as_of ? ` · checked ${ago(data.as_of)}` : ""}`}
        action={data.quality ? <QualityNote quality={data.quality} testId="crm-data-health-quality" /> : null}>
        <ul className="divide-y divide-line/5">{(data.items || []).map((it) => {
          const share = Math.round((it.pct || 0) * 100);
          const ok = it.good ? share >= 90 : share <= 5;
          const showFix = it.fix && it.value > 0 && !(it.good && share === 100);
          return (
            <li key={it.key} className="grid items-center gap-2 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_200px_auto]" data-testid={`crm-health-${it.key}`}>
              <span className="flex items-center gap-2">{ok ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" /> : <XCircle className="h-4 w-4 shrink-0 text-amber-400" />}{it.label}</span>
              <span className="flex items-center gap-2">
                <span className="h-1.5 flex-1 rounded-full bg-line/10"><span className={cn("block h-1.5 rounded-full", ok ? "bg-emerald-400/70" : "bg-amber-400/70")} style={{ width: `${Math.max(1, share)}%` }} /></span>
                <span className="w-24 text-right font-mono text-xs tabular-nums">{it.value.toLocaleString()} · {share}%</span>
              </span>
              {!showFix ? <span />
                : LOCAL_FIXES[it.key] ? <button type="button" onClick={() => setFix(it)} className="text-left text-xs text-primary-ink hover:underline sm:text-right">{it.fix.label} →</button>
                  : <Link to={fixLink(it.fix.link)} className="text-xs text-primary-ink hover:underline sm:text-right">{it.fix.label} →</Link>}
            </li>
          );
        })}</ul>
      </Panel>
      <Quality />
      <FixList item={fix} onClose={() => setFix(null)} />
    </div>
  );
};
