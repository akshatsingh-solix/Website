// Data and sync (admins): what to check (Needs linking, Needs product lines), repair runs, data quality, imports and the
// one Digiprise connection. The section lives in the URL (?queue=) so data-quality links land on the right list.
import { Link, useSearchParams } from "react-router-dom";
import { useAdmin } from "@/components/admin/AdminAuth";
import { useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatApiError, syncDigiprise } from "@/lib/adminApi";
import { Panel, hasCore, isManagerUser } from "@/components/admin/kit";
import { Segmented } from "@/components/admin/motion";
import { EmptyState } from "@/components/admin/ui";
import { CrmDataCard } from "@/components/admin/CrmSettings";
import { DigipriseCard } from "@/components/admin/crm/DigipriseConnection";
import { LinkQueue, ProductQueue } from "@/components/admin/crm/ReviewQueues";
import { DataHealth, RepairRuns } from "@/components/admin/crm/RepairRuns";
import { useCrm } from "@/components/admin/crm/crmShared";

const TABS = [
  { key: "quality", label: "Data health" }, { key: "links", label: "Needs linking" }, { key: "products", label: "Needs product lines" },
  { key: "repair", label: "Repair" }, { key: "imports", label: "Imports" }, { key: "sync", label: "Digiprise" },
];
const FIXES = [
  ["Deals missing details", "/admin/crm/pipeline?view=list&quality=partial|sparse"],
  ["Deals with no stage", "/admin/crm/pipeline?view=list&stage_group=review"],
  ["Deals past their close date", "/admin/crm/pipeline?view=list&when=overdue"],
];

// Sync now for sales managers and admins without the connection control: one button, no connection settings.
const SyncNow = () => {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { await syncDigiprise(); toast.success("Pull from Digiprise queued"); } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(false); }
  };
  return (
    <Panel title="Digiprise" sub="Pull the latest deals, accounts and contacts now. It also runs on its own schedule.">
      <Button variant="outline" onClick={go} disabled={busy} data-testid="crm-sync-now">{busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sync now</Button>
    </Panel>
  );
};

export default function CrmData() {
  const { user } = useAdmin();
  const { nonce, isAdmin, canEdit, approvalPct } = useCrm();
  const [params, setParams] = useSearchParams();
  if (!isAdmin && isManagerUser(user)) {
    return (
      <div className="space-y-6" data-testid="crm-data" key={nonce}>
        <CrmDataCard />
        <SyncNow />
      </div>
    );
  }
  if (!isAdmin) return <EmptyState title="For admins" body="Data and sync settings are for MarkHub admins." action={{ label: "Back to the CRM", to: "/admin/crm" }} />;
  const tab = TABS.some((t) => t.key === params.get("queue")) ? params.get("queue") : "quality";
  const setTab = (k) => {
    const next = new URLSearchParams(params);
    if (k === "quality") next.delete("queue"); else next.set("queue", k);
    next.delete("kind");
    setParams(next, { replace: true });
  };
  return (
    <div data-testid="crm-data" key={nonce}>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Segmented layoutId="crm-data-tab" value={tab} onChange={setTab} options={TABS} testIdPrefix="crm-data" />
        <Link to="/admin/crm/settings" className="text-sm text-primary-ink hover:underline">CRM settings →</Link>
      </div>
      {tab === "quality" && (
        <div className="space-y-6">
          <DataHealth />
          <Panel title="Fix the gaps" sub="Lists of deals to tidy up">
            <ul className="flex flex-wrap gap-2">{FIXES.map(([label, to]) => (
              <li key={label}><Link to={to} className="inline-flex rounded-full border border-line/15 px-3 py-1.5 text-sm hover:bg-line/5">{label}</Link></li>
            ))}</ul>
          </Panel>
        </div>
      )}
      {tab === "links" && <LinkQueue kind={params.get("kind") || ""} canEdit={canEdit} />}
      {tab === "products" && <ProductQueue canEdit={canEdit} approvalPct={approvalPct} />}
      {tab === "repair" && <RepairRuns />}
      {tab === "imports" && (hasCore(user, "crm_data") ? <CrmDataCard /> : <EmptyState title="Imports are for the owner" body="Ask the MarkHub owner to import files, or to share CRM data with you in Core controls." />)}
      {tab === "sync" && (hasCore(user, "crm_connection") ? <DigipriseCard /> : <div className="space-y-6"><SyncNow /><EmptyState title="The connection settings are for the owner" body="Ask the MarkHub owner to change the Digiprise connection, or to share it with you in Core controls." /></div>)}
    </div>
  );
}
