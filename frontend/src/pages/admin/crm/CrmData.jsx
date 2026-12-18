// Data and sync (admins): how complete the CRM data is, the Digiprise import and connection, and shortcuts to fix gaps.
import { Link } from "react-router-dom";
import { useAdmin } from "@/components/admin/AdminAuth";
import { Panel, hasCore } from "@/components/admin/kit";
import { EmptyState } from "@/components/admin/ui";
import { CrmDataCard, DigipriseCard } from "@/components/admin/CrmSettings";
import { Quality } from "@/pages/admin/AdminCrm";
import { useCrm } from "@/components/admin/crm/crmShared";

const FIXES = [
  ["Deals missing details", "/admin/crm/pipeline?view=list&quality=partial|sparse"],
  ["Deals with no stage", "/admin/crm/pipeline?view=list&stage_group=review"],
  ["Deals past their close date", "/admin/crm/pipeline?view=list&when=overdue"],
];

export default function CrmData() {
  const { user } = useAdmin();
  const { nonce, isAdmin } = useCrm();
  if (!isAdmin) return <EmptyState title="For admins" body="Data and sync settings are for MarkHub admins." action={{ label: "Back to the CRM", to: "/admin/crm" }} />;
  const cards = hasCore(user, "crm_data") || hasCore(user, "crm_connection");
  return (
    <div className="space-y-6" data-testid="crm-data" key={nonce}>
      {cards && (
        <div className="grid gap-6 lg:grid-cols-2">
          <CrmDataCard />
          <DigipriseCard />
        </div>
      )}
      <Panel title="Fix the gaps" sub="Lists of deals to tidy up">
        <ul className="flex flex-wrap gap-2">{FIXES.map(([label, to]) => (
          <li key={label}><Link to={to} className="inline-flex rounded-full border border-line/15 px-3 py-1.5 text-sm hover:bg-line/5">{label}</Link></li>
        ))}</ul>
      </Panel>
      <Quality />
    </div>
  );
}
