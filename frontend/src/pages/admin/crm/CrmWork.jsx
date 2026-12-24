// Tasks (a list by due date, or a week calendar where you book meetings) and Activity (a feed of calls, emails,
// meetings and notes, with who did what). Both need the CRM work endpoints; until the server has them the page says so.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarClock, CalendarPlus, CheckCircle2, ChevronLeft, ChevronRight, Circle, Loader2, MessageSquare, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { deleteCrmTask, fetchCrmActivities, fetchCrmActivitySummary, fetchCrmTasks, formatApiError, patchCrmTask } from "@/lib/adminApi";
import { Panel, fmtDate, selectCls } from "@/components/admin/kit";
import { DoneCheck, Segmented } from "@/components/admin/motion";
import { Avatar, EmptyState, undoToast } from "@/components/admin/ui";
import { useChartInk } from "@/components/admin/theme";
import { ACT_ICON, ACT_TYPES, ActivityList, LogActivityDialog } from "@/components/admin/crm/ActivityTimeline";
import { addDays, dealPath, todayIso, useCrm } from "@/components/admin/crm/crmShared";

const BUCKETS = [["overdue", "Overdue"], ["today", "Today"], ["week", "Next 7 days"], ["later", "Later"], ["none", "No date"]];
// Tasks made before priorities existed have none and count as medium.
const priorityOf = (t) => (!t.priority || t.priority === "medium" ? "normal" : t.priority);
const TASK_TYPES = [{ key: "", label: "All" }, { key: "call", label: "Calls" }, { key: "email", label: "Emails" }, { key: "meeting", label: "Meetings" }, { key: "todo", label: "To-dos" }];
const TYPE_COLOR = { call: "var(--s1)", email: "var(--s2)", meeting: "var(--s3)", note: "var(--s4)" };
const HOURS = Array.from({ length: 11 }, (_, i) => 8 + i); // 08:00 to 18:00
const Off = ({ what }) => (
  <EmptyState icon={CalendarClock} title={`${what} are not switched on yet`} body="They appear here once the CRM work features are on the server. Deals, accounts and contacts work as usual." />
);
const Spinner = () => <div className="grid h-40 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>;
const recordOf = (t) => (t.deal_id ? [dealPath(t.deal_id), t.deal_name] : t.contact_id ? [`/admin/crm/contacts/${t.contact_id}`, t.contact_name] : t.company_id ? [`/admin/crm/accounts/${t.company_id}`, t.company_name] : null);
const timeOf = (v) => (v && v.length > 10 ? v.slice(11, 16) : "");
const monday = (iso) => { const d = new Date(`${iso}T00:00:00`); return addDays(iso, -((d.getDay() + 6) % 7)); };
const dayLabel = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

/** One task row: done toggle, type, title, the record it is on, priority, owner and due date. */
const TaskRow = ({ t, showOwner, onToggle, onDelete }) => {
  const I = ACT_ICON[t.type] || Circle;
  const rec = recordOf(t);
  const [flip, setFlip] = useState(false); // show the tick being drawn before the row moves
  const done = (t.status === "done") !== flip;
  const press = () => { if (flip) return; setFlip(true); setTimeout(() => { setFlip(false); onToggle(t); }, 550); };
  return (
    <li className="group flex items-center gap-3 py-2 text-sm" data-testid="crm-task-row">
      <DoneCheck done={done} label={`${t.status === "done" ? "Reopen" : "Mark done"}: ${t.title}`} onClick={press} />
      <I className="h-4 w-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="block truncate"><span className={cn("admin-strike", done && "is-done text-muted-foreground")}>{t.title}</span></span>
        {rec && rec[1] && <Link to={rec[0]} className="block truncate text-xs text-muted-foreground hover:underline">{rec[1]}</Link>}
      </span>
      {t.priority === "high" && <span className="rounded-full bg-red-400/10 px-1.5 text-[10px] text-red-300">High</span>}
      {showOwner && t.owner_email && <Avatar name={t.owner_name || t.owner_email} email={t.owner_email} size={22} />}
      <span className={cn("w-28 shrink-0 text-right text-xs", t.bucket === "overdue" ? "text-red-300" : "text-muted-foreground")}>
        {t.due_at ? `${fmtDate(t.due_at)}${timeOf(t.due_at) ? ` ${timeOf(t.due_at)}` : ""}` : "No date"}
      </span>
      {onDelete && (
        <button type="button" aria-label="Delete task" onClick={() => onDelete(t)} className="text-muted-foreground opacity-0 hover:text-red-300 focus:opacity-100 group-hover:opacity-100">
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </li>
  );
};

/** The week calendar: tasks with a time sit in their hour, tasks with only a date sit on top. Click an empty hour to book a meeting. */
const Week = ({ tasks, start, setStart, onBook, onToggle }) => {
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const today = todayIso();
  const at = (day, hour) => tasks.filter((t) => t.due_at && t.due_at.slice(0, 10) === day && timeOf(t.due_at) && Number(timeOf(t.due_at).slice(0, 2)) === hour);
  const early = (day) => tasks.filter((t) => t.due_at && t.due_at.slice(0, 10) === day && (!timeOf(t.due_at) || Number(timeOf(t.due_at).slice(0, 2)) < HOURS[0] || Number(timeOf(t.due_at).slice(0, 2)) > HOURS[HOURS.length - 1]));
  const Item = ({ t }) => {
    const I = ACT_ICON[t.type] || Circle;
    const rec = recordOf(t);
    return (
      <div className={cn("mb-1 rounded-md border px-1.5 py-1 text-[11px] leading-tight", t.type === "meeting" ? "border-emerald-400/30 bg-emerald-400/10" : "border-line/10 bg-line/5", t.status === "done" && "opacity-50")}>
        <button type="button" onClick={() => onToggle(t)} className="flex w-full items-start gap-1 text-left" title={t.status === "done" ? "Reopen" : "Mark done"}>
          <I className="mt-0.5 h-3 w-3 shrink-0" />
          <span className={cn("min-w-0 flex-1 truncate", t.status === "done" && "line-through")}>{timeOf(t.due_at) && `${timeOf(t.due_at)} `}{t.title}</span>
        </button>
        {rec && rec[1] && <Link to={rec[0]} className="block truncate text-muted-foreground hover:underline">{rec[1]}</Link>}
      </div>
    );
  };
  return (
    <Panel title={`Week of ${fmtDate(start)}`} sub="Click an empty hour to book a meeting"
      action={<div className="flex items-center gap-1">
        <Button size="sm" variant="ghost" aria-label="Previous week" onClick={() => setStart(addDays(start, -7))}><ChevronLeft /></Button>
        <Button size="sm" variant="outline" onClick={() => setStart(monday(today))}>This week</Button>
        <Button size="sm" variant="ghost" aria-label="Next week" onClick={() => setStart(addDays(start, 7))}><ChevronRight /></Button>
      </div>}>
      <div className="overflow-x-auto" data-testid="crm-task-week">
        <div className="grid min-w-[760px] grid-cols-[48px_repeat(7,minmax(0,1fr))] text-xs">
          <div />
          {days.map((d) => <div key={d} className={cn("border-b border-line/10 px-1 pb-1 font-medium", d === today && "text-teal")}>{dayLabel(d)}</div>)}
          <div className="pr-1 pt-1 text-right text-[10px] text-muted-foreground">Any time</div>
          {days.map((d) => <div key={d} className="min-h-[34px] border-b border-l border-line/10 p-1">{early(d).map((t) => <Item key={t.id} t={t} />)}</div>)}
          {HOURS.map((h) => (
            <div key={h} className="contents">
              <div className="pr-1 pt-1 text-right text-[10px] text-muted-foreground">{String(h).padStart(2, "0")}:00</div>
              {days.map((d) => {
                const ts = at(d, h);
                return (
                  <div key={d} className="group relative min-h-[40px] border-b border-l border-line/10 p-1">
                    {ts.map((t) => <Item key={t.id} t={t} />)}
                    {!ts.length && (
                      <button type="button" onClick={() => onBook(`${d}T${String(h).padStart(2, "0")}:00`)} aria-label={`Book a meeting ${dayLabel(d)} ${h}:00`}
                        className="absolute inset-0 grid place-items-center text-muted-foreground opacity-0 hover:bg-line/5 group-hover:opacity-100">
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </Panel>
  );
};

const Tasks = () => {
  const { meta, newRecord, nonce } = useCrm();
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "week" ? "week" : "list";
  const setView = (v) => { const n = new URLSearchParams(params); if (v === "list") n.delete("view"); else n.set("view", v); setParams(n, { replace: true }); };
  const [who, setWho] = useState("mine");
  const [status, setStatus] = useState("open");
  const [type, setType] = useState("");
  const [priority, setPriority] = useState("");
  const [start, setStart] = useState(() => monday(todayIso()));
  const [data, setData] = useState(undefined);
  const me = meta?.scope?.me;
  const st = view === "week" ? "all" : status;
  const load = useCallback(() => fetchCrmTasks({ status: st, owner: who === "mine" ? "me" : "all", limit: 500 })
    .then(setData).catch((e) => { toast.error(formatApiError(e)); setData({ tasks: [] }); }), [st, who]);
  useEffect(() => { setData(undefined); load(); }, [load, nonce]);
  if (data === null) return <Off what="Tasks" />;
  const toggle = async (t) => {
    const next = t.status === "done" ? "open" : "done";
    setData((d) => ({ ...d, tasks: view === "week" ? d.tasks.map((x) => (x.id === t.id ? { ...x, status: next } : x)) : d.tasks.filter((x) => x.id !== t.id) }));
    try {
      await patchCrmTask(t.id, { status: next });
      undoToast(next === "done" ? `Done: ${t.title}` : `Reopened: ${t.title}`, { onUndo: async () => { await patchCrmTask(t.id, { status: t.status }); load(); } });
    } catch (e) { toast.error(formatApiError(e)); load(); }
  };
  const remove = async (t) => {
    if (!window.confirm(`Delete the task "${t.title}"?`)) return;
    try {
      await deleteCrmTask(t.id);
      toast.success("Task deleted");
      load();
    } catch (e) { toast.error(formatApiError(e)); }
  };
  const book = (due) => newRecord("task", { type: "meeting", due_at: due, onCreated: load });
  const tasks = (data?.tasks || []).filter((t) => (!type || t.type === type) && (!priority || priorityOf(t) === priority));
  const groups = status === "open" ? BUCKETS.map(([k, l]) => [k, l, tasks.filter((t) => (t.bucket || "later") === k)]).filter(([, , ts]) => ts.length) : [["all", "Done", tasks]];
  const counts = data?.counts || {};
  return (
    <div data-testid="crm-tasks">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented layoutId="crm-task-view" value={view} onChange={setView} options={[{ key: "list", label: "List" }, { key: "week", label: "Week" }]} testIdPrefix="crm-task-view" />
          {me && <Segmented layoutId="crm-task-who" value={who} onChange={setWho} options={[{ key: "mine", label: "Mine" }, { key: "all", label: "Everyone I can see" }]} />}
          {view === "list" && <Segmented layoutId="crm-task-status" value={status} onChange={setStatus} options={[{ key: "open", label: "To do" }, { key: "done", label: "Done" }]} />}
          <select className={selectCls} value={type} onChange={(e) => setType(e.target.value)} aria-label="Task type">
            {TASK_TYPES.map((t) => <option key={t.key} value={t.key}>{t.key ? t.label : "All types"}</option>)}
          </select>
          <select className={selectCls} value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority">
            <option value="">Any priority</option><option value="high">High</option><option value="normal">Medium</option><option value="low">Low</option>
          </select>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => book("")} data-testid="crm-book-meeting"><CalendarPlus /> Book a meeting</Button>
          <Button size="sm" onClick={() => newRecord("task", { onCreated: load })}><Plus /> Task</Button>
        </div>
      </div>
      {view === "list" && status === "open" && data && (
        <p className="mb-4 text-sm text-muted-foreground">
          {[["overdue", "overdue"], ["today", "due today"], ["week", "in the next 7 days"]].map(([k, l]) => `${counts[k] || 0} ${l}`).join(" · ")}
        </p>
      )}
      {data === undefined ? <Spinner /> : view === "week" ? (
        <Week tasks={tasks} start={start} setStart={setStart} onBook={book} onToggle={toggle} />
      ) : !tasks.length ? (
        <EmptyState icon={CheckCircle2} title={status === "open" ? "Nothing to do" : "Nothing done yet"} body="Add a task from a deal, a contact or the + New menu." />
      ) : (
        <div className="space-y-6">{groups.map(([k, label, ts]) => (
          <Panel key={k} title={label} sub={`${ts.length} task${ts.length === 1 ? "" : "s"}`}>
            <ul className="divide-y divide-line/5">{ts.map((t) => <TaskRow key={t.id} t={t} showOwner={who === "all"} onToggle={toggle} onDelete={remove} />)}</ul>
          </Panel>
        ))}</div>
      )}
    </div>
  );
};

/** Who logged what in the last N days, by type and by person. */
const Insights = ({ days, reloadKey }) => {
  const ink = useChartInk();
  const [data, setData] = useState(undefined);
  useEffect(() => {
    setData(undefined);
    fetchCrmActivitySummary({ days }).then(setData).catch(() => setData(null));
  }, [days, reloadKey]);
  const people = useMemo(() => (data?.by_person || []).slice(0, 12).map((p) => ({ ...p, name: p.person === "system" ? "System" : (p.person || "").split("@")[0] })), [data]);
  if (data === null) return null;
  if (data === undefined) return <Panel title="Insights"><Spinner /></Panel>;
  const total = Object.values(data.by_type || {}).reduce((s, n) => s + n, 0);
  return (
    <Panel title="Insights" sub={`Last ${days} days`} testId="crm-activity-insights">
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div><p className="text-xs text-muted-foreground">All</p><p className="text-xl font-semibold">{total}</p></div>
        {ACT_TYPES.map((t) => (
          <div key={t.key}><p className="flex items-center gap-1 text-xs text-muted-foreground"><span className="h-2 w-2 rounded-full" style={{ background: TYPE_COLOR[t.key] }} />{t.label}</p>
            <p className="text-xl font-semibold">{data.by_type?.[t.key] || 0}</p></div>
        ))}
      </div>
      {people.length ? (
        <div style={{ height: Math.max(160, people.length * 30 + 40) }}>
          <ResponsiveContainer>
            <BarChart data={people} layout="vertical" margin={{ left: 8, right: 16 }}>
              <CartesianGrid horizontal={false} stroke={ink.grid} />
              <XAxis type="number" allowDecimals={false} tick={{ fill: ink.ink, fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="name" width={110} tick={{ fill: ink.ink, fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ background: ink.ring, border: "none", borderRadius: 12 }} cursor={{ fill: ink.grid }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {ACT_TYPES.map((t) => <Bar key={t.key} dataKey={t.key} name={t.label} stackId="a" fill={TYPE_COLOR[t.key]} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : <p className="text-sm text-muted-foreground">Nothing logged in this period.</p>}
    </Panel>
  );
};

const Activity = () => {
  const { nonce, canEdit } = useCrm();
  const [type, setType] = useState("");
  const [by, setBy] = useState("");
  const [on, setOn] = useState("");
  const [days, setDays] = useState(30);
  const [log, setLog] = useState(null);
  const [data, setData] = useState(undefined);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    setData(undefined);
    fetchCrmActivities({ type: type || undefined, by: by || undefined, since: addDays(todayIso(), -days), limit: 500 })
      .then(setData).catch((e) => { toast.error(formatApiError(e)); setData({ activities: [] }); });
  }, [type, by, days, nonce, reload]);
  if (data === null) return <Off what="Activities" />;
  const all = data?.activities || [];
  const rows = all.filter((a) => !on || (on === "deal" ? a.deal_id : on === "contact" ? a.contact_id && !a.deal_id : a.company_id && !a.deal_id && !a.contact_id));
  const people = [...new Set(all.map((a) => a.by).filter(Boolean))].sort();
  return (
    <div data-testid="crm-activity" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented layoutId="crm-activity-type" value={type} onChange={setType} options={[{ key: "", label: "All" }, ...ACT_TYPES.map((t) => ({ key: t.key, label: t.label }))]} />
          <select className={selectCls} value={by} onChange={(e) => setBy(e.target.value)} aria-label="Person">
            <option value="">Everyone</option>
            {(by && !people.includes(by) ? [by, ...people] : people).map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select className={selectCls} value={on} onChange={(e) => setOn(e.target.value)} aria-label="Logged on">
            <option value="">On anything</option><option value="deal">On deals</option><option value="contact">On contacts</option><option value="company">On accounts</option>
          </select>
          <select className={selectCls} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
            {[7, 30, 90, 365].map((d) => <option key={d} value={d}>Last {d} days</option>)}
          </select>
        </div>
        {canEdit && <Button size="sm" onClick={() => setLog("note")}><Plus /> Log activity</Button>}
      </div>
      <Insights days={days} reloadKey={`${nonce}-${reload}`} />
      {data === undefined ? <Spinner /> : !rows.length ? (
        <EmptyState icon={MessageSquare} title="Nothing logged yet" body="Calls, emails, meetings and notes on deals, contacts and accounts show here." />
      ) : (
        <Panel title="Latest first" sub={`${rows.length} item${rows.length === 1 ? "" : "s"}`}>
          <ActivityList rows={rows} showRecord testId="crm-activity-feed" />
        </Panel>
      )}
      <LogActivityDialog open={!!log} type={log || "note"} onOpenChange={(o) => !o && setLog(null)} target={null} onLogged={() => setReload((n) => n + 1)} />
    </div>
  );
};

export default function CrmWork({ kind }) {
  return kind === "activity" ? <Activity /> : <Tasks />;
}
