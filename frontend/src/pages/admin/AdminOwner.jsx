// The Owner console: everything only the owner controls, in one place, away from the Settings page everyone uses.
// Non-owners get the same "doesn't exist" page as any unknown address, and the server refuses each of these
// controls to them anyway (it answers "not found"), so this page only gathers what the owner already had.
import { Link, useSearchParams } from "react-router-dom";
import { ChevronRight, DatabaseZap, HardDrive, History, PlugZap, ShieldCheck } from "lucide-react";
import { useAdmin } from "@/components/admin/AdminAuth";
import { Panel } from "@/components/admin/kit";
import { Segmented } from "@/components/admin/motion";
import { EmptyState } from "@/components/admin/ui";
import { CoreControlsCard, CrmDataCard } from "@/components/admin/CrmSettings";
import { DigipriseCard } from "@/components/admin/crm/DigipriseConnection";
import { StorageCard, StorageStage } from "@/components/admin/StorageCard";
import { ActivityLog, Alerts, RecentActivity } from "@/components/admin/ActivityLog";
import { TwoStepOwnerCard } from "@/components/admin/TwoStep";
import { StageHead } from "@/components/admin/Stage";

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
  <Link to={to} className="group -mx-3 flex items-center justify-between gap-4 rounded-lg px-3 py-3 transition-colors hover:bg-line/[0.05]">
    <span><span className="block font-medium">{title}</span><span className="block text-sm text-muted-foreground">{body}</span></span>
    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" strokeWidth={1.5} />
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
      <StageHead title="Owner console" sub="Only you can see this page. The server refuses these controls to anyone but an owner.">
        <div className="mt-5"><Segmented layoutId="owner-tab" label="Owner console sections" value={tab} onChange={setTab} options={TABS} testIdPrefix="owner" /></div>
      </StageHead>
      {tab === "overview" && <StorageStage />}

      <div>
        {tab === "overview" && (
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)]" data-testid="owner-overview">
            <div className="space-y-6"><Alerts /><RecentActivity onAll={() => setTab("activity")} /></div>
            <div className="space-y-6">
              <Panel title="Sections">
                <ul className="divide-y divide-line/5">{SECTIONS.map(({ key, icon: Icon, title, body }) => (
                  <li key={key}><button type="button" onClick={() => setTab(key)} className="group -mx-3 flex w-[calc(100%+24px)] items-start gap-3 rounded-lg px-3 py-3 text-left transition-colors hover:bg-line/[0.05]" data-testid={`owner-go-${key}`}>
                    <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-line/[0.07]"><Icon className="h-4 w-4" strokeWidth={1.5} /></span>
                    <span className="min-w-0 flex-1"><span className="block font-medium">{title}</span><span className="block text-sm text-muted-foreground">{body}</span></span>
                    <ChevronRight className="mt-2 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" strokeWidth={1.5} />
                  </button></li>
                ))}</ul>
              </Panel>
              <Panel title="Kept elsewhere" sub="Owner settings that stay next to the work they control">
                <OtherPlace to="/admin/tools" title="AI tools and the AI data policy" body="Which AI models MarkHub may use, and what data they may see." />
                <OtherPlace to="/admin/settings?tab=team" title="Team" body="Add people, set roles, and reset anyone's sign-in, admins included." />
              </Panel>
            </div>
          </div>
        )}
        {tab === "data" && <CrmDataCard />}
        {tab === "storage" && <StorageCard onStage />}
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
