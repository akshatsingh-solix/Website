// Owner console > Activity log: export alerts first, then everyone's sign-ins, changes and exports, newest first.
// The server keeps the log (activity.py); nobody, the owner included, can edit or delete an entry.
import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Panel, fmtDateTime, ROLE_LABELS, selectCls, inputCls } from "@/components/admin/kit";
import { fetchActivity, fetchActivityAlerts, formatApiError, markActivityAlertsSeen } from "@/lib/adminApi";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/admin/ui";

const KINDS = {
  sign_in: { label: "Signed in", cls: "text-foreground" },
  sign_in_failed: { label: "Failed sign-in", cls: "text-amber-300" },
  export: { label: "Exported", cls: "text-foreground" },
  change: { label: "Changed", cls: "text-muted-foreground" },
};
const VERBS = { POST: "Created or ran", PUT: "Updated", PATCH: "Updated", DELETE: "Deleted" };

/** "PUT /api/crm/deals/abc" → "Updated · crm › deals › abc". Plain enough to scan, exact enough to follow up. */
const describe = (e) => {
  if (e.kind !== "change") return e.action || "";
  const [method, path = ""] = (e.action || "").split(" ");
  const parts = path.replace(/^\/api\/(admin\/)?/, "").split("/").filter(Boolean);
  return `${VERBS[method] || method} · ${parts.join(" › ")}`;
};

export function Alerts() {
  const [data, setData] = useState(null);
  const load = () => fetchActivityAlerts().then(setData).catch(() => {});
  useEffect(() => { load(); }, []);
  if (!data) return null;
  const seen = async () => {
    try { await markActivityAlertsSeen(); load(); } catch (e) { toast.error(formatApiError(e)); }
  };
  return (
    <Panel
      title="Export alerts"
      sub={`An export of ${data.rules.rows.toLocaleString()} rows or more, or more than ${data.rules.per_hour} exports by one person in an hour`}
      action={data.unseen > 0 && <Button size="sm" variant="secondary" onClick={seen} data-testid="activity-alerts-seen"><Check /> Mark all as seen</Button>}
      testId="activity-alerts"
    >
      {data.items.length === 0 ? <p className="text-sm text-muted-foreground">No large exports yet.</p> : (
        <ul className="divide-y divide-line/5">{data.items.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
            <span className="flex items-center gap-2">
              <ShieldAlert className={cn("h-4 w-4 shrink-0", a.seen ? "text-muted-foreground" : "text-amber-300")} strokeWidth={1.5} />
              <span className={cn(!a.seen && "font-medium")}>{a.by}</span>
              <span className="text-muted-foreground">{a.text}</span>
            </span>
            <span className="text-sm tabular-nums text-muted-foreground">{fmtDateTime(a.at)}</span>
          </li>
        ))}</ul>
      )}
    </Panel>
  );
}

/** One line per entry: who, what, when. */
const Entry = ({ e, short }) => {
  const k = KINDS[e.kind] || KINDS.change;
  return (
    <li className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3 py-2.5">
      <Avatar name={e.by || "?"} email={e.by} size={28} />
      <span className="min-w-0">
        <span className="font-medium">{e.by || "Unknown"}</span>
        {!short && e.role && <span className="text-muted-foreground"> · {e.owner ? "Owner" : ROLE_LABELS[e.role] || e.role}</span>}
        <span className={cn("block text-sm text-muted-foreground", short ? "truncate" : "break-words")}>
          {e.kind === "change" ? describe(e) : <><span className={k.cls}>{k.label}</span>{e.action ? `: ${e.action}` : ""}</>}
          {e.rows != null && <> · <span className={cn(e.rows >= 1000 && "text-amber-300")}>{e.rows.toLocaleString()} rows</span></>}
        </span>
      </span>
      <span className="text-right text-sm tabular-nums text-muted-foreground">{fmtDateTime(e.at)}{!short && e.ip && <span className="block text-[13px]">{e.ip}</span>}</span>
    </li>
  );
};

/** The last few entries, for the Owner console's overview. */
export function RecentActivity({ onAll }) {
  const [items, setItems] = useState(null);
  useEffect(() => { fetchActivity({ limit: 6 }).then((d) => setItems(d.items)).catch(() => setItems([])); }, []);
  if (!items?.length) return null;
  return (
    <Panel title="Everyone's activity" sub="Sign-ins, changes and exports, newest first" action={<Button size="sm" variant="outline" onClick={onAll}>Activity log</Button>} testId="owner-recent-activity">
      <ul className="divide-y divide-line/5">{items.map((e) => <Entry key={e.id} e={e} short />)}</ul>
    </Panel>
  );
}

export function ActivityLog() {
  const [filters, setFilters] = useState({ by: "", kind: "", since: "", until: "" });
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);

  const params = useCallback((extra = {}) => Object.fromEntries(Object.entries({ ...filters, ...extra }).filter(([, v]) => v)), [filters]);
  useEffect(() => {
    setBusy(true);
    fetchActivity(params()).then(setData).catch((e) => toast.error(formatApiError(e))).finally(() => setBusy(false));
  }, [params]);

  const more = async () => {
    setBusy(true);
    try {
      const next = await fetchActivity(params({ before: data.items[data.items.length - 1].at }));
      setData({ ...next, items: [...data.items, ...next.items] });
    } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(false); }
  };
  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="space-y-6" data-testid="owner-activity">
      <Alerts />
      <Panel
        title="Everyone's activity"
        sub={`Sign-ins, changes and exports, newest first. Kept for ${data?.days_kept || 365} days. Nobody can edit or delete an entry, including you.`}
        testId="activity-log"
      >
        <div className="mb-4 grid gap-2 sm:grid-cols-4">
          <select value={filters.by} onChange={set("by")} className={selectCls} aria-label="Person" data-testid="activity-filter-person">
            <option value="">Everyone</option>
            {(data?.people || []).map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select value={filters.kind} onChange={set("kind")} className={selectCls} aria-label="Kind" data-testid="activity-filter-kind">
            <option value="">All kinds</option>
            {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <input type="date" value={filters.since} onChange={set("since")} className={cn(inputCls, "border")} aria-label="From" />
          <input type="date" value={filters.until} onChange={set("until")} className={cn(inputCls, "border")} aria-label="To" />
        </div>
        {!data ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : data.items.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nothing matches these filters.</p>
        ) : (
          <ul className="divide-y divide-line/5" data-testid="activity-rows">{data.items.map((e) => <Entry key={e.id} e={e} />)}</ul>
        )}
        {data?.more && <Button size="sm" variant="secondary" className="mt-4" onClick={more} disabled={busy}>{busy && <Loader2 className="animate-spin" />} Show older</Button>}
      </Panel>
    </div>
  );
}
