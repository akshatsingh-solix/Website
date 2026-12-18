// The notification bell in the admin header: MarkHub's own inbox for the signed-in person (deals assigned or
// moved, mentions, tasks due, stalled deals, approvals, quota pace, Radar signals, imports and syncs).
// The unread count is polled every 30 seconds while the tab is visible; the list loads when the panel opens.
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, CheckCheck, ChevronLeft, Loader2, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { fetchInbox, fetchInboxCount, fetchInboxPrefs, formatApiError, markInboxRead, saveInboxPrefs } from "@/lib/adminApi";
import { ago, useLiveRefresh } from "@/components/admin/kit";
import { EmptyState } from "@/components/admin/ui";

const POLL_MS = 30000;

// The kinds from the build spec (§5), in the order people think about them. The server's own list wins when it sends one.
export const INBOX_KINDS = [
  { key: "deal_assigned", label: "A deal is assigned to you" },
  { key: "deal_moved", label: "Someone else moves your deal" },
  { key: "mention", label: "You're mentioned in a note" },
  { key: "task_due", label: "A task is due today or overdue" },
  { key: "deal_stalled", label: "Your deal stalls or goes untouched" },
  { key: "close_date_passed", label: "A close date passes" },
  { key: "approval", label: "An approval is requested or decided" },
  { key: "quota_pace", label: "Weekly quota pace warning" },
  { key: "radar_signal", label: "Radar signal on your account with an open deal" },
  { key: "sync", label: "An import or sync finishes or fails" },
];

const countOf = (r) => (typeof r === "number" ? r : r?.unread ?? r?.count ?? 0);
const itemsOf = (r) => (Array.isArray(r) ? r : r?.items || []);
// Inbox links are app paths ("/admin/crm/deals/…"); anything else opens in a new tab.
const isAppLink = (l) => typeof l === "string" && l.startsWith("/");

const useInboxCount = (enabled) => {
  const [count, setCount] = useState(0);
  const [available, setAvailable] = useState(true);
  const load = useCallback(() => {
    if (!enabled || !available) return Promise.resolve();
    return fetchInboxCount().then((r) => setCount(countOf(r))).catch((e) => {
      // An older server without the inbox: hide the bell instead of polling a missing route.
      if (e?.response?.status === 404) setAvailable(false);
    });
  }, [enabled, available]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    window.addEventListener("solix:admin-refresh", load);
    window.addEventListener("solix:inbox-refresh", load);
    return () => {
      window.removeEventListener("solix:admin-refresh", load);
      window.removeEventListener("solix:inbox-refresh", load);
    };
  }, [load]);
  useLiveRefresh(load, POLL_MS);
  return { count, setCount, available, reload: load };
};

const Prefs = ({ onBack }) => {
  const [data, setData] = useState(null);
  const [saving, setSaving] = useState(null);
  useEffect(() => {
    fetchInboxPrefs().then(setData).catch((e) => { toast.error(formatApiError(e)); setData({ prefs: {} }); });
  }, []);
  const prefs = data?.prefs || {};
  const kinds = data?.kinds?.length ? data.kinds.map((k) => (typeof k === "string" ? INBOX_KINDS.find((d) => d.key === k) || { key: k, label: k.replace(/_/g, " ") } : k)) : INBOX_KINDS;
  const flip = async (key, on) => {
    const next = { ...prefs, [key]: on ? "on" : "off" };
    setData((d) => ({ ...d, prefs: next }));
    setSaving(key);
    try {
      const saved = await saveInboxPrefs(next);
      if (saved?.prefs) setData((d) => ({ ...d, prefs: saved.prefs }));
    } catch (e) {
      setData((d) => ({ ...d, prefs }));
      toast.error(formatApiError(e));
    } finally {
      setSaving(null);
    }
  };
  return (
    <div data-testid="inbox-prefs">
      <div className="flex items-center gap-2 border-b border-line/10 px-3 py-2.5">
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onBack} aria-label="Back to notifications"><ChevronLeft className="h-4 w-4" /></Button>
        <p className="text-sm font-medium">Notify me when</p>
      </div>
      {!data ? <div className="grid h-40 place-items-center"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div> : (
        <ul className="max-h-[60vh] divide-y divide-line/5 overflow-y-auto">
          {kinds.map((k) => (
            <li key={k.key} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <label htmlFor={`inbox-pref-${k.key}`} className="min-w-0 flex-1">{k.label}</label>
              {saving === k.key && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
              <Switch id={`inbox-pref-${k.key}`} checked={prefs[k.key] !== "off"} onCheckedChange={(v) => flip(k.key, v)} data-testid={`inbox-pref-${k.key}`} />
            </li>
          ))}
        </ul>
      )}
      <p className="border-t border-line/10 px-4 py-2.5 text-[11px] text-muted-foreground">Turned-off kinds still show on their pages; they just don't land here.</p>
    </div>
  );
};

const Item = ({ n, onOpen }) => (
  <li>
    <button type="button" onClick={() => onOpen(n)} className={cn("flex w-full gap-3 px-4 py-3 text-left transition-colors hover:bg-line/[0.05]", !n.read_at && "bg-teal/[0.05]")} data-testid="inbox-item">
      <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-teal")} aria-label={n.read_at ? undefined : "Unread"} />
      <span className="min-w-0 flex-1">
        <span className={cn("block text-sm", n.read_at ? "text-muted-foreground" : "font-medium text-foreground")}>{n.title}</span>
        {n.body && <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{n.body}</span>}
        <span className="mt-1 block font-mono text-[10px] text-muted-foreground">{ago(n.at)}</span>
      </span>
    </button>
  </li>
);

export const NotificationBell = ({ user }) => {
  const navigate = useNavigate();
  const { count, setCount, available, reload } = useInboxCount(!!user);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState("list"); // list | prefs
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [items, setItems] = useState(null);
  const last = useRef(0);

  const loadList = useCallback(() => {
    fetchInbox(unreadOnly ? { unread: 1, limit: 50 } : { limit: 50 })
      .then((r) => { setItems(itemsOf(r)); last.current = Date.now(); })
      .catch((e) => { setItems((cur) => cur || []); toast.error(formatApiError(e)); });
  }, [unreadOnly]);

  useEffect(() => { if (open && view === "list") loadList(); }, [open, view, loadList]);
  // A new unread item while the panel is open shows up without reopening it.
  useEffect(() => { if (open && view === "list" && Date.now() - last.current > POLL_MS / 2) loadList(); }, [count]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!open) setView("list"); }, [open]);

  const markRead = async (ids) => {
    const now = new Date().toISOString();
    const all = ids === "all";
    const before = items;
    setItems((cur) => (cur || []).map((n) => (all || ids.includes(n.id) ? { ...n, read_at: n.read_at || now } : n)).filter((n) => !unreadOnly || !n.read_at || (!all && !ids.includes(n.id))));
    setCount((c) => (all ? 0 : Math.max(0, c - ids.length)));
    try {
      await markInboxRead(ids);
    } catch (e) {
      setItems(before);
      toast.error(formatApiError(e));
    } finally {
      reload();
    }
  };

  const openItem = (n) => {
    if (!n.read_at) markRead([n.id]);
    if (isAppLink(n.link)) {
      setOpen(false);
      navigate(n.link);
    } else if (n.link && /^https:\/\//.test(n.link)) {
      window.open(n.link, "_blank", "noopener");
    }
  };

  if (!available) return null;
  const label = count ? `Notifications, ${count} unread` : "Notifications";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className="relative grid h-9 w-9 place-items-center rounded-full border border-line/10 text-muted-foreground transition-colors hover:text-foreground"
          aria-label={label} title={label} data-testid="inbox-bell">
          <Bell className="h-4 w-4" />
          <AnimatePresence>
            {count > 0 && (
              <motion.span key="badge" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }}
                className="absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#e5322d] px-1 font-mono text-[10px] font-medium text-white shadow"
                data-testid="inbox-count">
                {count > 99 ? "99+" : count}
              </motion.span>
            )}
          </AnimatePresence>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="admin-glass w-[min(380px,calc(100vw-24px))] overflow-hidden rounded-2xl border-line/10 bg-popover/95 p-0" data-testid="inbox-panel">
        {view === "prefs" ? <Prefs onBack={() => setView("list")} /> : (
          <>
            <div className="flex items-center justify-between gap-2 border-b border-line/10 px-4 py-2.5">
              <p className="text-sm font-medium">Notifications</p>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setUnreadOnly((v) => !v)} aria-pressed={unreadOnly} data-testid="inbox-unread-only">
                  {unreadOnly ? "Show all" : "Unread only"}
                </Button>
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => markRead("all")} disabled={!count} data-testid="inbox-read-all">
                  <CheckCheck className="h-3.5 w-3.5" /> Mark all read
                </Button>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setView("prefs")} aria-label="Notification settings" data-testid="inbox-prefs-open">
                  <Settings2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            {!items ? <div className="grid h-40 place-items-center"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
              : !items.length ? (
                <EmptyState compact icon={Bell} title={unreadOnly ? "You're all caught up" : "Nothing here yet"}
                  body="Deals assigned to you, mentions, tasks due and approvals show up here." testId="inbox-empty" />
              ) : (
                <ul className="max-h-[60vh] divide-y divide-line/5 overflow-y-auto" data-testid="inbox-list">
                  {items.map((n) => <Item key={n.id} n={n} onOpen={openItem} />)}
                </ul>
              )}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
};
