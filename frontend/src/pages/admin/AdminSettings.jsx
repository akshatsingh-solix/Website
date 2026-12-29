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
import { StageHead } from "@/components/admin/Stage";

const STATUS = { sent: "bg-[var(--t-green)]", failed: "bg-[var(--t-red)]", skipped: "bg-[var(--t-amber)]" };

const TABS = [
  { key: "account", label: "My account" },
  { key: "team", label: "Team" },
  { key: "workspace", label: "Workspace" },
];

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
            {settings?.email_connected === false && <p className="text-xs text-amber-200" data-testid="alert-email-off">No email service is connected yet, so alerts are recorded but not sent.</p>}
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
                  <span className="inline-flex w-20 items-center gap-2"><i className={cn("h-2 w-2 rounded-full", STATUS[n.status] || STATUS.skipped)} />{n.status[0].toUpperCase() + n.status.slice(1)}</span>
                  <span className="capitalize text-muted-foreground">{n.type}</span>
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
      <StageHead title="Settings" sub="People, access and the sales roster."
        actions={user?.owner && (
          <Button asChild variant="outline" size="sm"><Link to="/admin/owner" data-testid="settings-owner-link"><ShieldCheck strokeWidth={1.5} /> Owner console</Link></Button>
        )}>
        {tabs.length > 1 && <div className="mt-5"><Segmented layoutId="settings-tab" label="Settings sections" value={tab} onChange={setTab} options={tabs} testIdPrefix="settings" /></div>}
      </StageHead>

      {tab === "account" && (
        <div className="space-y-6" data-testid="settings-account">
          <ProfileCard />
          <PasswordCard />
          <SecurityCard />
        </div>
      )}

      {tab === "team" && (
        <div className="space-y-6" data-testid="settings-team">
          <UsersCard />
          {hasCore(user, "access") && <AccessCard />}
          <SalesPeople />
        </div>
      )}

      {tab === "workspace" && (
        <div className="space-y-6" data-testid="settings-workspace">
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
