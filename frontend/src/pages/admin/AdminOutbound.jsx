import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { fetchOutboundSettings, formatApiError } from "@/lib/adminApi";
import { canAccess, outboundOverviewOnly, useCan } from "@/components/admin/kit";
import { Tabs } from "@/components/admin/motion";
import { Stage, StageHead } from "@/components/admin/Stage";
import { useAdmin } from "@/components/admin/AdminAuth";
import { ApprovalsPanel, ContactsPanel, OverviewPanel, RepliesPanel, SequencesPanel } from "@/components/admin/OutboundPanels";
import { CompliancePanel, HealthPanel } from "@/components/admin/OutboundOps";
import { CountryPolicyPanel, DeliverabilityPanel, RetentionPanel, ReviewPanel } from "@/components/admin/OutboundControls";

// The tabs follow the journey's stages, in the order a lead travels: source (1, Contacts), compose & approve
// (3, Approvals), send (4, Sequences, Deliverability), respond & hand off (5, Replies, Review); Compliance and
// Health sit across all of them. The number is the stage on the journey bar above.
const SUB = {
  overview: "Signal-led outreach, gated and measured. Contacts from Radar accounts pass a compliance gate, get an opener written from their account's real signal, wait for approval, then send within your caps.",
  contacts: "Business contacts on Radar accounts, with where they were found (GDPR Art. 14) and email verification.",
  approvals: "Every email is written from the account's signal. Check it reads right, then approve. Nothing sends while sending is off.",
  sequences: "EU sequences are 3 touches (the playbook's rule); the US one is 4. A/B variants alternate until each has 50 first sends, then the winner takes over.",
  deliverability: "Whether our sending domains are healthy, and who has already been reached on which channel.",
  replies: "Instantly replies arrive by webhook and are classified automatically. Replies stop every other touch and land in the lead funnel.",
  review: "Replies that need a person. Every sequence for that person is paused until you decide.",
  compliance: "Who we must not contact, and whether sending is healthy.",
  health: "The watchdog, the scheduled jobs and the connections they use.",
};

const TABS = [["overview", "Overview"], ["contacts", "Contacts", 1], ["approvals", "Approvals", 3], ["sequences", "Sequences", 4], ["deliverability", "Deliverability & channels", 4],
  ["replies", "Replies", 5], ["review", "Reply review", 5], ["compliance", "Compliance"], ["health", "Health"]];

export default function AdminOutbound() {
  const can = useCan();
  const { user } = useAdmin();
  const [params, setParams] = useSearchParams();
  // The access grid: Leadership sees the overview only (unless given more); Compliance shows to people with
  // compliance access (reps don't, managers read it).
  const overviewOnly = outboundOverviewOnly(user);
  const tabs = TABS.filter(([k]) => (overviewOnly ? k === "overview" : k !== "compliance" || canAccess(user, "compliance")));
  const [settings, setSettings] = useState(null);
  const wanted = params.get("tab") || (can("editLeads") || can("manage") || !canAccess(user, "compliance") ? "overview" : "compliance");
  const tab = tabs.some(([k]) => k === wanted) ? wanted : "overview";

  const loadSettings = useCallback(() => fetchOutboundSettings().then(setSettings).catch((e) => toast.error(formatApiError(e))), []);
  useEffect(() => { loadSettings(); }, [loadSettings]);

  const state = !settings ? null : settings.paused ? { label: "Paused", dot: "bg-[#ff7a70]", detail: settings.pause_reason || "Paused by hand" }
    : settings.sending_enabled ? { label: settings.provider === "dry_run" ? "Dry run" : "Sending", dot: settings.provider === "dry_run" ? "bg-[#ffb45c]" : "bg-[#beee33]", detail: `via ${settings.provider.replace("_", " ")}, up to ${settings.daily_cap} a day` }
      : { label: "Sending off", dot: "bg-line/40", detail: "Enrollments queue up until sending is turned on in Compliance" };

  return (
    <div data-testid="admin-outbound-page">
      <StageHead title={tab === "overview" ? "Outbound" : TABS.find(([k]) => k === tab)[1]} sub={SUB[tab]} actions={state && (
        <div className="text-sm sm:text-right" data-testid="outbound-state">
          <p className="inline-flex items-center gap-2 text-[15px]"><i className={cn("h-2 w-2 rounded-full", state.dot)} />{state.label}</p>
          <p className="max-w-[320px] text-muted-foreground">{state.detail}</p>
        </div>
      )} />
      <Stage order={5}>
        <Tabs label="Outbound sections" layoutId="outbound-tab" value={tab} onChange={(k) => setParams(k === "overview" ? {} : { tab: k })} tabs={tabs.map(([key, label, n]) => ({ key, label, n }))} />
      </Stage>
      <div>
        {tab === "overview" && <OverviewPanel />}
        {tab === "approvals" && <ApprovalsPanel />}
        {tab === "contacts" && <ContactsPanel />}
        {tab === "sequences" && <SequencesPanel />}
        {tab === "replies" && <RepliesPanel />}
        {tab === "review" && <ReviewPanel />}
        {tab === "deliverability" && <DeliverabilityPanel />}
        {tab === "compliance" && (
          <CompliancePanel settings={settings} onSaved={setSettings}
            country={<CountryPolicyPanel />} retention={<RetentionPanel settings={settings} onSaved={(r) => setSettings({ ...settings, ...r })} />} />
        )}
        {tab === "health" && <HealthPanel />}
      </div>
    </div>
  );
}
