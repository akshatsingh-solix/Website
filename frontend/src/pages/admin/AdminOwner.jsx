// The Owner console: everything only the owner controls, in one place, away from the Settings page everyone uses.
// Non-owners get the same "doesn't exist" page as any unknown address, and the server refuses each of these
// controls to them anyway (it answers "not found"), so this page only gathers what the owner already had.
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, DatabaseZap, HardDrive, History, PlugZap, ShieldCheck } from "lucide-react";
import { useAdmin } from "@/components/admin/AdminAuth";
import { Panel } from "@/components/admin/kit";
import { Segmented } from "@/components/admin/motion";
import { EmptyState } from "@/components/admin/ui";
import { CoreControlsCard, CrmDataCard } from "@/components/admin/CrmSettings";
import { DigipriseCard } from "@/components/admin/crm/DigipriseConnection";
import { StorageCard } from "@/components/admin/StorageCard";
import { ActivityLog } from "@/components/admin/ActivityLog";
import { TwoStepOwnerCard } from "@/components/admin/TwoStep";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "data", label: "Data & uploads" },
  { key: "storage", label: "Storage & backups" },
  { key: "connections", label: "Connections" },
  { key: "admins", label: "Admins & hand-over" },
  { key: "activity", label: "Activity log" },
];

const SECTIONS = [
  { key: "data", icon: DatabaseZap, title: "Data & uploads", body: "Import CRM files up to 2 GB, map their columns, and delete CRM data." },
  { key: "storage", icon: HardDrive, title: "Storage & backups", body: "How much space the database uses, clean-up, and backups." },
  { key: "connections", icon: PlugZap, title: "Connections", body: "The Digiprise sync, plus where Radar sources and sending channels are set up." },
  { key: "admins", icon: ShieldCheck, title: "Admins & hand-over", body: "Which owner controls admins may also use, and who else is an owner." },
  { key: "activity", icon: History, title: "Activity log", body: "Everyone's sign-ins, changes and exports, and alerts on large exports." },
];

const OtherPlace = ({ to, title, body }) => (
  <Link to={to} className="group flex items-start justify-between gap-4 rounded-xl border border-line/10 p-4 hover:bg-line/5">
    <span><span className="block text-sm font-medium">{title}</span><span className="mt-0.5 block text-xs text-muted-foreground">{body}</span></span>
    <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground group-hover:text-foreground" strokeWidth={1.5} />
  </Link>
);

export default function AdminOwner() {
  const { user } = useAdmin();
  const [params, setParams] = useSearchParams();
  if (!user?.owner) {
    return <EmptyState title="This page doesn't exist" body="The link may be old or mistyped." action={{ label: "Go to Home", to: "/admin" }} testId="admin-not-found" />;
  }
  const tab = TABS.some((t) => t.key === params.get("tab")) ? params.get("tab") : "overview";
  const setTab = (k) => {
    const next = new URLSearchParams(params);
    if (k === "overview") next.delete("tab"); else next.set("tab", k);
    setParams(next, { replace: true });
  };

  return (
    <div data-testid="admin-owner-page">
      <p className="eyebrow mb-2">Owner console</p>
      <h1 className="font-display text-3xl font-medium tracking-tight sm:text-4xl">Only you can see this page.</h1>
      <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
        Data, storage, connections, admin rights and the activity log. Nobody else sees this page in their menu, and the server refuses these controls to anyone but an owner.
      </p>

      <div className="mt-8"><Segmented layoutId="owner-tab" value={tab} onChange={setTab} options={TABS} testIdPrefix="owner" /></div>

      <div className="mt-8">
        {tab === "overview" && (
          <div className="space-y-6" data-testid="owner-overview">
            <div className="grid gap-4 sm:grid-cols-2">{SECTIONS.map(({ key, icon: Icon, title, body }) => (
              <button key={key} type="button" onClick={() => setTab(key)} className="group rounded-2xl border border-line/10 bg-card p-5 text-left hover:bg-line/5" data-testid={`owner-go-${key}`}>
                <span className="flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-xl border border-line/10 bg-accent/50 text-teal"><Icon className="h-5 w-5" strokeWidth={1.5} /></span>
                  <span className="font-display text-lg font-medium">{title}</span>
                </span>
                <span className="mt-3 block text-sm text-muted-foreground">{body}</span>
              </button>
            ))}</div>
            <Panel title="Kept elsewhere" sub="Owner settings that stay next to the work they control">
              <div className="grid gap-3 sm:grid-cols-2">
                <OtherPlace to="/admin/tools" title="AI tools and the AI data policy" body="Which AI models MarkHub may use, and what data they may see." />
                <OtherPlace to="/admin/settings?tab=team" title="Team" body="Add people, set roles, and reset anyone's sign-in, admins included." />
              </div>
            </Panel>
          </div>
        )}
        {tab === "data" && <CrmDataCard />}
        {tab === "storage" && <StorageCard />}
        {tab === "connections" && (
          <div className="space-y-6">
            <DigipriseCard />
            <Panel title="Other connections" sub="Set up on the page that uses them">
              <div className="grid gap-3 sm:grid-cols-2">
                <OtherPlace to="/admin/radar?tab=setup" title="Radar sources" body="Where Radar finds and qualifies accounts." />
                <OtherPlace to="/admin/outbound?tab=deliverability" title="Sending channels" body="Mailboxes and channels Outbound sends from." />
              </div>
            </Panel>
          </div>
        )}
        {tab === "admins" && <div className="space-y-6"><TwoStepOwnerCard /><CoreControlsCard /></div>}
        {tab === "activity" && <ActivityLog />}
      </div>
    </div>
  );
}
