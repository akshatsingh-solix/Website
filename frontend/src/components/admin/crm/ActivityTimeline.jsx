// Activities: logging a call, email, meeting or note, and the timeline of a deal, account or contact (MarkHub activities
// plus the EchoLocate emails and replies to its people, which are read-only).
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDownLeft, ArrowUpRight, CheckSquare, Loader2, Mail, Phone, StickyNote, Video } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createCrmActivity, fetchCrmActivities, formatApiError } from "@/lib/adminApi";
import { fmtDate, fmtDateTime, inputCls } from "@/components/admin/kit";
import { todayIso } from "@/components/admin/crm/crmShared";
import { pathFor } from "@/components/admin/crm/LinkTools";
import { RecordSearch } from "@/components/admin/crm/CreateDialogs";

export const ACT_TYPES = [
  { key: "call", label: "Call", icon: Phone }, { key: "email", label: "Email", icon: Mail }, { key: "meeting", label: "Meeting", icon: Video },
  { key: "note", label: "Note", icon: StickyNote },
];
export const ACT_ICON = { call: Phone, email: Mail, meeting: Video, note: StickyNote, todo: CheckSquare };
const label = (t) => (ACT_TYPES.find((x) => x.key === t) || { label: t ? t.charAt(0).toUpperCase() + t.slice(1) : "Activity" }).label;
const nowTime = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

/**
 * Log a call, email, meeting or note. `target` is { deal_id?, company_id?, contact_id? } (at least one).
 * With no `target` the dialog asks which deal or person it is about. `onLogged(activity)` after it is saved.
 */
export const LogActivityDialog = ({ open, onOpenChange, type = "call", target, title, onLogged }) => {
  const [f, setF] = useState({});
  const [busy, setBusy] = useState(false);
  const [rec, setRec] = useState(null);
  useEffect(() => { if (open) { setF({ type, text: "", outcome: "", duration_min: "", day: todayIso(), time: nowTime() }); setRec(null); } }, [open, type]);
  const on = target || (rec ? { [`${rec.obj}_id`]: rec.id } : null);
  const save = async () => {
    setBusy(true);
    try {
      const body = { type: f.type, text: f.text.trim(), at: `${f.day}T${f.time || "12:00"}:00`, ...on };
      if (f.outcome.trim()) body.outcome = f.outcome.trim();
      if (f.duration_min) body.duration_min = Number(f.duration_min);
      const a = await createCrmActivity(body);
      toast.success(`${label(f.type)} logged`);
      onOpenChange(false);
      onLogged?.(a);
    } catch (e) {
      toast.error(e?.response?.status === 404 ? "Activities are not switched on yet." : formatApiError(e));
    } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg border-line/10 bg-background text-foreground" data-testid="crm-log-activity">
        <DialogHeader><DialogTitle className="font-display">Log {label(f.type).toLowerCase()}</DialogTitle>{title && <DialogDescription>{title}</DialogDescription>}</DialogHeader>
        <div className="flex flex-wrap gap-1">{ACT_TYPES.map((t) => (
          <button key={t.key} type="button" onClick={() => setF({ ...f, type: t.key })}
            className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs", f.type === t.key ? "border-teal/50 bg-teal/10" : "border-line/10 text-muted-foreground hover:text-foreground")}>
            <t.icon className="h-3.5 w-3.5" /> {t.label}
          </button>
        ))}</div>
        {!target && <label className="text-xs text-muted-foreground">About<RecordSearch value={rec} onChange={setRec} placeholder="Search a deal or a person" /></label>}
        <Textarea autoFocus rows={4} value={f.text || ""} onChange={(e) => setF({ ...f, text: e.target.value })}
          placeholder={f.type === "note" ? "What should the team know? Mention someone with @email" : "What was said, and what happens next"} data-testid="crm-log-text" />
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-xs text-muted-foreground">Day<Input type="date" className={cn(inputCls, "mt-1")} value={f.day || ""} onChange={(e) => setF({ ...f, day: e.target.value })} /></label>
          <label className="text-xs text-muted-foreground">Time<Input type="time" className={cn(inputCls, "mt-1")} value={f.time || ""} onChange={(e) => setF({ ...f, time: e.target.value })} /></label>
          {f.type !== "note" && <label className="text-xs text-muted-foreground">Minutes<Input type="number" min="0" className={cn(inputCls, "mt-1")} value={f.duration_min || ""} onChange={(e) => setF({ ...f, duration_min: e.target.value })} /></label>}
        </div>
        {f.type !== "note" && <label className="text-xs text-muted-foreground">Outcome (optional)<Input className={cn(inputCls, "mt-1")} value={f.outcome || ""} placeholder="e.g. Interested, call back next week" onChange={(e) => setF({ ...f, outcome: e.target.value })} /></label>}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy || !on || !(f.text || "").trim()} onClick={save} data-testid="crm-log-save">{busy && <Loader2 className="animate-spin" />} Log it</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** One list of activities, newest first, with day headers. `showRecord` adds the deal / contact / account each is on. */
export const ActivityList = ({ rows, showRecord, testId = "crm-activity-list" }) => {
  let last = "";
  return (
    <ol className="relative ml-2 border-l border-line/10" data-testid={testId}>{rows.map((a) => {
      const I = ACT_ICON[a.type] || StickyNote;
      const day = (a.at || "").slice(0, 10);
      const head = day !== last;
      last = day;
      const rec = a.deal_id ? ["deal", a.deal_id, a.deal_name] : a.contact_id ? ["contact", a.contact_id, a.contact_name] : a.company_id ? ["company", a.company_id, a.company_name] : null;
      return (
        <li key={a.id} className="relative pb-3 pl-5">
          {head && <p className="-ml-5 mb-2 mt-3 pl-5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{fmtDate(day)}</p>}
          <span className="absolute -left-[9px] mt-0.5 grid h-4 w-4 place-items-center rounded-full border border-line/15 bg-background"><I className="h-2.5 w-2.5 text-muted-foreground" /></span>
          <p className="text-sm">
            {a.source === "echolocate" && (a.direction === "in" ? <ArrowDownLeft className="mr-1 inline h-3.5 w-3.5 text-emerald-300" /> : <ArrowUpRight className="mr-1 inline h-3.5 w-3.5 text-sky-300" />)}
            {a.text || label(a.type)}
          </p>
          <p className="text-xs text-muted-foreground">
            {[label(a.type), a.by_name || a.by, a.outcome, a.duration_min ? `${a.duration_min} min` : null, a.source === "echolocate" ? (a.direction === "in" ? "reply (EchoLocate)" : "sent by EchoLocate") : null,
              (a.at || "").length > 10 ? fmtDateTime(a.at).split(", ").pop() : null].filter(Boolean).join(" · ")}
            {showRecord && rec && rec[2] && <> · <Link to={pathFor(rec[0], rec[1])} className="hover:underline">{rec[2]}</Link></>}
          </p>
        </li>
      );
    })}</ol>
  );
};

/**
 * The timeline of a record: `query` is { deal_id } | { company_id } | { contact_id }. Filter chips by type, and
 * buttons to log a call, email, meeting or note (`canEdit`).
 */
export const RecordTimeline = ({ query, canEdit, title, reloadKey }) => {
  const [rows, setRows] = useState(undefined);
  const [type, setType] = useState("");
  const [log, setLog] = useState(null);
  const key = JSON.stringify(query);
  const load = useCallback(() => fetchCrmActivities({ ...query, limit: 200 }).then((r) => setRows(r ? r.activities || [] : null)).catch(() => setRows([])), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load, reloadKey]);
  if (rows === null) return <p className="text-sm text-muted-foreground">The timeline is not switched on yet.</p>;
  const shown = (rows || []).filter((a) => !type || a.type === type);
  return (
    <div data-testid="crm-record-timeline">
      <div className="mb-3 flex flex-wrap items-center gap-1">
        {[{ key: "", label: "All" }, ...ACT_TYPES].map((t) => (
          <button key={t.key} type="button" onClick={() => setType(t.key)} className={cn("rounded-full border px-2.5 py-0.5 text-xs", type === t.key ? "border-teal/50 bg-teal/10" : "border-line/10 text-muted-foreground hover:text-foreground")}>{t.label}</button>
        ))}
        {canEdit && <span className="ml-auto flex gap-1">{ACT_TYPES.map((t) => (
          <Button key={t.key} size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setLog(t.key)} title={`Log ${t.label.toLowerCase()}`}><t.icon className="h-3.5 w-3.5" /> {t.label}</Button>
        ))}</span>}
      </div>
      {rows === undefined ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : !shown.length ? <p className="text-sm text-muted-foreground">Nothing logged yet.</p> : <ActivityList rows={shown} showRecord={!query.deal_id} />}
      <LogActivityDialog open={!!log} type={log || "call"} onOpenChange={(o) => !o && setLog(null)} target={query} title={title} onLogged={load} />
    </div>
  );
};
