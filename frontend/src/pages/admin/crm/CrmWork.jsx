// Tasks (calls, emails, meetings, to-dos by due date) and Activity (what happened on deals). Both need the CRM work
// endpoints; until the server has them the page says so.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, CheckCircle2, Circle, Loader2, Mail, MessageSquare, Phone, Plus, StickyNote, Video } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { fetchCrmActivities, fetchCrmTasks, formatApiError, patchCrmTask } from "@/lib/adminApi";
import { Panel, fmtDate } from "@/components/admin/kit";
import { Segmented } from "@/components/admin/motion";
import { Avatar, EmptyState, undoToast } from "@/components/admin/ui";
import { dealPath, useCrm } from "@/components/admin/crm/crmShared";

const ICON = { call: Phone, email: Mail, meeting: Video, note: StickyNote, todo: Circle };
const BUCKETS = [["overdue", "Overdue"], ["today", "Today"], ["week", "This week"], ["later", "Later"], ["none", "No date"]];
const Off = ({ what }) => (
  <EmptyState icon={CalendarClock} title={`${what} are not switched on yet`} body="They appear here once the CRM work features are on the server. Deals, accounts and contacts work as usual." />
);

const Tasks = () => {
  const { meta, newRecord, nonce } = useCrm();
  const [who, setWho] = useState("mine");
  const [status, setStatus] = useState("open");
  const [data, setData] = useState(undefined);
  const me = meta?.scope?.me;
  const load = useCallback(() => fetchCrmTasks({ status, owner: who === "mine" ? "me" : "all" }).then(setData).catch((e) => { toast.error(formatApiError(e)); setData({ tasks: [] }); }), [status, who]);
  useEffect(() => { setData(undefined); load(); }, [load, nonce]);
  if (data === null) return <Off what="Tasks" />;
  const toggle = async (t) => {
    const next = t.status === "done" ? "open" : "done";
    setData((d) => ({ ...d, tasks: d.tasks.filter((x) => x.id !== t.id) }));
    try {
      await patchCrmTask(t.id, { status: next });
      undoToast(next === "done" ? `Done: ${t.title}` : `Reopened: ${t.title}`, { onUndo: async () => { await patchCrmTask(t.id, { status: t.status }); load(); } });
    } catch (e) { toast.error(formatApiError(e)); load(); }
  };
  const tasks = data?.tasks || [];
  const groups = status === "open" ? BUCKETS.map(([k, l]) => [k, l, tasks.filter((t) => (t.bucket || "later") === k)]).filter(([, , ts]) => ts.length) : [["all", "Done", tasks]];
  return (
    <div data-testid="crm-tasks">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {me && <Segmented layoutId="crm-task-who" value={who} onChange={setWho} options={[{ key: "mine", label: "Mine" }, { key: "all", label: "Everyone I can see" }]} />}
          <Segmented layoutId="crm-task-status" value={status} onChange={setStatus} options={[{ key: "open", label: "To do" }, { key: "done", label: "Done" }]} />
        </div>
        <Button size="sm" onClick={() => newRecord("task", { onCreated: load })}><Plus /> Task</Button>
      </div>
      {data === undefined ? <div className="grid h-40 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div> : !tasks.length ? (
        <EmptyState icon={CheckCircle2} title={status === "open" ? "Nothing to do" : "Nothing done yet"} body="Add a task from a deal, a contact or the + New menu." />
      ) : (
        <div className="space-y-6">{groups.map(([k, label, ts]) => (
          <Panel key={k} title={label} sub={`${ts.length} task${ts.length === 1 ? "" : "s"}`}>
            <ul className="divide-y divide-line/5">{ts.map((t) => {
              const I = ICON[t.type] || Circle;
              return (
                <li key={t.id} className="flex items-center gap-3 py-2 text-sm">
                  <button type="button" aria-label={t.status === "done" ? "Reopen" : "Mark done"} onClick={() => toggle(t)} className="text-muted-foreground hover:text-teal">
                    {t.status === "done" ? <CheckCircle2 className="h-4 w-4 text-teal" /> : <Circle className="h-4 w-4" />}
                  </button>
                  <I className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate", t.status === "done" && "text-muted-foreground line-through")}>{t.title}</span>
                    {(t.deal_name || t.contact_name || t.company_name) && (
                      <Link to={t.deal_id ? dealPath(t.deal_id) : t.contact_id ? `/admin/crm/contacts/${t.contact_id}` : `/admin/crm/accounts/${t.company_id}`} className="block truncate text-xs text-muted-foreground hover:underline">
                        {t.deal_name || t.contact_name || t.company_name}
                      </Link>
                    )}
                  </span>
                  {t.priority === "high" && <span className="rounded-full bg-red-400/10 px-1.5 text-[10px] text-red-300">High</span>}
                  {who === "all" && t.owner_email && <Avatar name={t.owner_name || t.owner_email} email={t.owner_email} size={22} />}
                  <span className={cn("w-24 shrink-0 text-right text-xs", t.bucket === "overdue" ? "text-red-300" : "text-muted-foreground")}>{t.due_at ? fmtDate(t.due_at) : "No date"}</span>
                </li>
              );
            })}</ul>
          </Panel>
        ))}</div>
      )}
    </div>
  );
};

const Activity = () => {
  const { nonce } = useCrm();
  const [type, setType] = useState("");
  const [data, setData] = useState(undefined);
  useEffect(() => {
    setData(undefined);
    fetchCrmActivities({ type: type || undefined, limit: 200 }).then(setData).catch((e) => { toast.error(formatApiError(e)); setData({ activities: [] }); });
  }, [type, nonce]);
  if (data === null) return <Off what="Activities" />;
  const rows = data?.activities || [];
  let last = "";
  return (
    <div data-testid="crm-activity">
      <div className="mb-5">
        <Segmented layoutId="crm-activity-type" value={type} onChange={setType}
          options={[{ key: "", label: "All" }, { key: "call", label: "Calls" }, { key: "email", label: "Emails" }, { key: "meeting", label: "Meetings" }, { key: "note", label: "Notes" }]} />
      </div>
      {data === undefined ? <div className="grid h-40 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div> : !rows.length ? (
        <EmptyState icon={MessageSquare} title="Nothing logged yet" body="Calls, emails, meetings and notes on deals show here." />
      ) : (
        <Panel title="Latest first">
          <ol className="relative space-y-3 border-l border-line/10 pl-5">{rows.map((a) => {
            const I = ICON[a.type] || StickyNote;
            const day = (a.at || "").slice(0, 10);
            const head = day !== last;
            last = day;
            return (
              <li key={a.id} className="relative">
                {head && <p className="-ml-5 mb-2 mt-4 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground first:mt-0">{fmtDate(day)}</p>}
                <span className="absolute -left-[27px] grid h-4 w-4 place-items-center rounded-full border border-line/15 bg-background"><I className="h-2.5 w-2.5 text-muted-foreground" /></span>
                <p className="text-sm">{a.text || a.subject || (a.type ? a.type.charAt(0).toUpperCase() + a.type.slice(1) : "Activity")}</p>
                <p className="text-xs text-muted-foreground">
                  {[a.by_name || a.by, a.outcome].filter(Boolean).join(" · ")}
                  {a.deal_id && <> · <Link to={dealPath(a.deal_id)} className="hover:underline">{a.deal_name || "Deal"}</Link></>}
                </p>
              </li>
            );
          })}</ol>
        </Panel>
      )}
    </div>
  );
};

export default function CrmWork({ kind }) {
  return kind === "activity" ? <Activity /> : <Tasks />;
}
