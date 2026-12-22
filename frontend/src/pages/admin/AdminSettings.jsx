// Settings, split by who needs what. Everyone gets My account. Admins also get Team and Workspace. The owner's
// controls (storage, backups, connections, hand-over) live on their own page, the Owner console (/admin/owner).
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { BellRing, Check, Loader2, Mail, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { fetchNotifications, fetchSettings, formatApiError, saveSettings } from "@/lib/adminApi";
import { SalesPeople } from "@/components/admin/SalesPeople";
import { PasswordCard, ProfileCard, ScoringCard, SecurityCard, UsersCard } from "@/components/admin/SettingsCards";
import { hasCore, useCan } from "@/components/admin/kit";
import { Segmented } from "@/components/admin/motion";
import { useAdmin } from "@/components/admin/AdminAuth";
import { AccessCard } from "@/components/admin/AccessCard";
import { StorageCard } from "@/components/admin/StorageCard";
import { InternalTrafficCard } from "@/components/admin/InternalTraffic";

const STATUS = { sent: "text-emerald-300 border-emerald-500/30 bg-emerald-500/10", failed: "text-red-300 border-red-500/30 bg-red-500/10", skipped: "text-amber-300 border-amber-500/30 bg-amber-500/10" };

const TABS = [
  { key: "account", label: "My account" },
  { key: "team", label: "Team" },
  { key: "workspace", label: "Workspace" },
];
const TITLES = {
  account: "Your profile, password and sign-in.",
  team: "People, access and the sales roster.",
  workspace: "Lead scoring, lead alerts and internal traffic.",
};

/** The sales alert inbox and its recent deliveries. */
function AlertInbox() {
  const [settings, setSettings] = useState(null);
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [log, setLog] = useState([]);

  useEffect(() => {
    Promise.all([fetchSettings(), fetchNotifications()]).then(([s, n]) => { setSettings(s); setEmail(s.alert_email || ""); setLog(n); }).catch((e) => toast.error(formatApiError(e)));
  }, []);

  const onSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const s = await saveSettings({ alert_email: email.trim() || null });
      setSettings(s);
      toast.success("Alert recipient saved");
    } catch (err) {
      toast.error(formatApiError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="space-y-6 lg:col-span-5">
        <form onSubmit={onSave} className="rounded-2xl border border-line/10 bg-card p-6" data-testid="admin-alert-form">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl border border-line/10 bg-accent/50 text-primary-ink"><BellRing className="h-5 w-5" strokeWidth={1.5} /></span>
            <div>
              <p className="font-display text-lg font-medium">Sales alert inbox</p>
              <p className="text-xs text-muted-foreground">Instant email for every new lead</p>
            </div>
          </div>
          <div className="mt-6 space-y-2">
            <Label htmlFor="alert-email" className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">Recipient email</Label>
            <Input id="alert-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="sales@yourcompany.com" className="h-11 rounded-lg border-line/15 bg-background px-4 focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-0" data-testid="admin-alert-email-input" />
            <p className="text-xs text-muted-foreground">Alerts are sent for: {settings?.alert_types?.join(", ") || "…"}. Newsletter sign-ups never trigger email.</p>
          </div>
          <Button type="submit" className="mt-6" disabled={saving || !settings} data-testid="admin-alert-save">{saving ? <Loader2 className="animate-spin" /> : <Check />} Save recipient</Button>
        </form>
        </div>

        <div className="rounded-2xl border border-line/10 bg-card p-6 lg:col-span-7">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl border border-line/10 bg-accent/50 text-teal"><Mail className="h-5 w-5" strokeWidth={1.5} /></span>
            <div>
              <p className="font-display text-lg font-medium">Recent alert deliveries</p>
              <p className="text-xs text-muted-foreground">Last {log.length} notifications</p>
            </div>
          </div>
          <ul className="mt-6 divide-y divide-line/5" data-testid="admin-notifications-list">
            {log.length === 0 && <li className="py-8 text-center text-sm text-muted-foreground">No alerts yet. Submit a form on the site to see one here.</li>}
            {log.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm" data-testid="admin-notification-row">
                <div className="flex items-center gap-3">
                  <span className={cn("rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em]", STATUS[n.status] || STATUS.skipped)}>{n.status}</span>
                  <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">{n.type}</span>
                  <span className="text-muted-foreground">{n.lead_email}</span>
                </div>
                <div className="text-right text-xs text-muted-foreground">
                  <p>{n.recipient ? `→ ${n.recipient}` : n.detail}</p>
                  <p className="font-mono">{new Date(n.created_at).toLocaleString()}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
    </div>
  );
}

export default function AdminSettings() {
  const can = useCan();
  const { user } = useAdmin();
  const [params, setParams] = useSearchParams();
  const admin = can("manage");
  const tabs = admin ? TABS : TABS.slice(0, 1);
  const tab = tabs.some((t) => t.key === params.get("tab")) ? params.get("tab") : "account";
  const setTab = (k) => {
    const next = new URLSearchParams(params);
    if (k === "account") next.delete("tab"); else next.set("tab", k);
    setParams(next, { replace: true });
  };
  // Parts the owner handed to admins. The owner manages these in the Owner console instead.
  const handedStorage = !user?.owner && hasCore(user, "storage");
  const handedCrm = !user?.owner && (hasCore(user, "crm_data") || hasCore(user, "crm_connection"));

  return (
    <div data-testid="admin-settings-page">
      <p className="eyebrow mb-2">Settings</p>
      <h1 className="font-display text-3xl font-medium tracking-tight sm:text-4xl">{TITLES[tab]}</h1>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        {tabs.length > 1 && <Segmented layoutId="settings-tab" value={tab} onChange={setTab} options={tabs} testIdPrefix="settings" />}
        {user?.owner && (
          <Link to="/admin/owner" className="inline-flex items-center gap-1.5 text-sm text-primary-ink hover:underline" data-testid="settings-owner-link">
            <ShieldCheck className="h-4 w-4" strokeWidth={1.5} /> Owner console
          </Link>
        )}
      </div>

      {tab === "account" && (
        <div className="mt-8 space-y-6" data-testid="settings-account">
          <ProfileCard />
          <PasswordCard />
          <SecurityCard />
        </div>
      )}

      {tab === "team" && (
        <div className="mt-8 space-y-6" data-testid="settings-team">
          <UsersCard />
          {hasCore(user, "access") && <AccessCard />}
          <SalesPeople />
        </div>
      )}

      {tab === "workspace" && (
        <div className="mt-8 space-y-6" data-testid="settings-workspace">
          <ScoringCard />
          <AlertInbox />
          <InternalTrafficCard />
          {handedStorage && <StorageCard />}
          {handedCrm && (
            <p className="text-sm text-muted-foreground">
              The owner shared CRM data with you. Imports and the Digiprise connection are in{" "}
              <Link to="/admin/crm/data?queue=imports" className="text-primary-ink hover:underline">CRM, Data & sync</Link>.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
