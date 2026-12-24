// MarkHub navigation, grouped by the customer journey rather than by tool.
//
// The middle group is EchoLocate: a lead's path from signal to sales, in the order it travels (Radar finds and
// qualifies, Outbound composes, sends and handles replies, Leads is the hand-off). Sub-links open the exact tab
// where work happens, and `badge` names a count from GET /admin/pipeline/badges (work waiting on a person).
//
// `feature` is the access area (Settings > Access) that decides whether an item shows; Settings always shows,
// since everyone changes their own password there. `adminOnly` items show only to admins and the owner, and
// `ownerOnly` items only to the owner.
import {
  Activity, BarChart3, BriefcaseBusiness, Bot, Building2, CalendarDays, Columns3, Contact, Crosshair, DatabaseZap, FileText, Globe2, Inbox, LayoutDashboard, ListChecks,
  GitCompareArrows, MessagesSquare, ShieldCheck, MonitorCog, Radar, Route, Send, Settings, SlidersHorizontal, Sparkles, Users,
} from "lucide-react";
import { allowedTo, canAccess, isManagerUser, outboundOverviewOnly, readsSol } from "@/components/admin/kit";

// Items and sub-links that only some people can use (the access grid): `show(user)` decides.
const radarWork = (user) => allowedTo(user, "editRadar");
// Journey is built from Radar, Outbound and Leads: with none of them every stage in it is locked.
const journey = (user) => ["radar", "outbound", "leads"].some((f) => canAccess(user, f));
const outboundTab = (user) => !outboundOverviewOnly(user);

export const NAV = [
  {
    key: "home",
    items: [{ to: "/admin", label: "Dashboard", icon: LayoutDashboard, end: true, feature: "dashboard", testId: "dashboard" }],
  },
  {
    key: "pipeline",
    label: "Pipeline · EchoLocate",
    items: [
      { to: "/admin/pipeline", label: "Journey", icon: Route, badge: "pipeline", hint: "Signal to sales, end to end", testId: "pipeline", show: journey },
      {
        to: "/admin/radar", label: "Radar", icon: Crosshair, feature: "radar", stage: "1–2", badge: "dives", testId: "radar",
        hint: "Detect, source and qualify accounts",
        children: [
          { tab: null, label: "All accounts" },
          { tab: "todo", label: "To do", show: radarWork },
          { tab: "new", label: "New for you", show: radarWork },
          { tab: "ready", label: "Ready for outreach" },
          { tab: "review", label: "Deep-dive review", badge: "dives", show: radarWork },
          { tab: "territory", label: "Territories", show: radarWork },
          { tab: "setup", label: "Setup & sources", show: (user) => allowedTo(user, "manage") },
        ],
      },
      {
        to: "/admin/outbound", label: "Outbound", icon: Send, feature: "outbound", stage: "3–5", badge: ["approvals", "review"], testId: "outbound",
        hint: "Compose, approve, send and handle replies",
        children: [
          { tab: null, label: "Overview" },
          { tab: "contacts", label: "Contacts", stage: 1, show: outboundTab },
          { tab: "approvals", label: "Approvals", stage: 3, badge: "approvals", show: outboundTab },
          { tab: "sequences", label: "Sequences", stage: 4, show: outboundTab },
          { tab: "deliverability", label: "Deliverability & channels", stage: 4, show: outboundTab },
          { tab: "replies", label: "Replies", stage: 5, show: outboundTab },
          { tab: "review", label: "Reply review", stage: 5, badge: "review", show: outboundTab },
          { tab: "compliance", label: "Compliance", show: (user) => !outboundOverviewOnly(user) && canAccess(user, "compliance") },
          { tab: "health", label: "Health", show: outboundTab },
        ],
      },
      { to: "/admin/leads", label: "Leads", icon: Users, feature: "leads", stage: "5", badge: "needs_tagging", hint: "Hand-off: MQL, SAL, SQL and beyond", testId: "leads" },
    ],
  },
  {
    key: "crm",
    label: "Sales CRM",
    items: [
      { to: "/admin/crm", label: "Home", icon: BriefcaseBusiness, end: true, feature: "crm", hint: "My day, team and overview", testId: "crm" },
      {
        to: "/admin/crm/pipeline", label: "Pipeline", icon: Columns3, feature: "crm", hint: "Board, list and forecast", testId: "crm-pipeline",
        children: [
          { tab: null, label: "Board" },
          { tab: "list", label: "List", param: "view" },
          { tab: "forecast", label: "Forecast", param: "view" },
        ],
      },
      { to: "/admin/crm/accounts", label: "Accounts", icon: Building2, feature: "crm", hint: "Companies by geography", testId: "crm-accounts" },
      { to: "/admin/crm/contacts", label: "Contacts", icon: Contact, feature: "crm", testId: "crm-contacts" },
      { to: "/admin/crm/tasks", label: "Tasks", icon: ListChecks, feature: "crm", testId: "crm-tasks" },
      { to: "/admin/crm/activity", label: "Activity", icon: Activity, feature: "crm", testId: "crm-activity" },
      {
        to: "/admin/crm/reports", label: "Reports", icon: BarChart3, feature: "crm", hint: "Revenue, movement and comparisons", testId: "crm-reports",
        children: [
          { tab: null, label: "Revenue overview" },
          { tab: "builder", label: "Build a report" },
          { tab: "movement", label: "Pipeline movement" },
          { tab: "compare", label: "Compare" },
          { tab: "saved", label: "Saved reports" },
        ],
      },
      { to: "/admin/crm/compare", label: "Compare", icon: GitCompareArrows, feature: "crm", hint: "Side-by-side panes, any filter and period", testId: "crm-compare" },
      // Sol lives in the dock on every screen (Ctrl+J); its full page is opened from there, so it has no sidebar entry.
      { to: "/admin/crm/copilot", label: "Ask Sol", icon: Sparkles, feature: "crm", hidden: true, testId: "crm-copilot" },
      { to: "/admin/crm/data", label: "Data & sync", icon: DatabaseZap, feature: "crm", adminOnly: true, managerOk: true, hint: "Data quality and Digiprise", testId: "crm-data" },
      { to: "/admin/crm/settings", label: "CRM settings", icon: SlidersHorizontal, feature: "crm", hint: "Pipelines, products, quotas and notifications", testId: "crm-settings" },
    ],
  },
  {
    key: "inbound",
    label: "Inbound",
    items: [
      { to: "/admin/inbox", label: "Form inbox", icon: Inbox, feature: "inbox", badge: "inbox", testId: "form" },
      { to: "/admin/conversations", label: "Sol chats", icon: MessagesSquare, feature: "sol", testId: "sol", show: readsSol },
      { to: "/admin/events", label: "Events", icon: CalendarDays, feature: "events", testId: "events" },
    ],
  },
  {
    key: "content",
    label: "Content & web",
    items: [
      { to: "/admin/content", label: "Content", icon: FileText, feature: "content", testId: "content" },
      { to: "/admin/seo", label: "SEO", icon: Radar, feature: "seo", testId: "seo" },
      { to: "/admin/website", label: "Website", icon: MonitorCog, feature: "website", testId: "website" },
      { to: "/admin/migrate", label: "Migrate", icon: Globe2, feature: "migrate", testId: "migrate" },
    ],
  },
  {
    key: "workspace",
    label: "Workspace",
    items: [
      { to: "/admin/tools", label: "AI tools", icon: Bot, feature: "ai_tools", testId: "ai" },
      { to: "/admin/settings", label: "Settings", icon: Settings, testId: "settings" },
      { to: "/admin/owner", label: "Owner console", icon: ShieldCheck, ownerOnly: true, badge: "owner_alerts", hint: "Data, storage, connections, admin rights and the activity log", testId: "owner" },
    ],
  },
];

const isAdminUser = (user) => !!user && (!!user.owner || user.role === "admin");

export const ALL_LINKS = NAV.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label })));

/** The nav as this user may see it: items they can't access are dropped, and so are emptied groups. */
export const visibleNav = (user) =>
  NAV.map((g) => ({
    ...g,
    items: g.items
      .filter((l) => !l.hidden && (!l.feature || canAccess(user, l.feature)) && (!l.show || l.show(user)) && (!l.adminOnly || isAdminUser(user) || (l.managerOk && isManagerUser(user))) && (!l.ownerOnly || !!user?.owner))
      .map((l) => (l.children ? { ...l, children: l.children.filter((c) => !c.show || c.show(user)) } : l)),
  })).filter((g) => g.items.length);
export const visibleLinks = (user) => visibleNav(user).flatMap((g) => g.items);

export const isActive = (pathname, l) => (l.end ? pathname === l.to || pathname === `${l.to}/` : pathname === l.to || pathname.startsWith(`${l.to}/`));

/** A sub-link's URL and whether it's the one showing. The untabbed child matches the page's default view. A sub-link
 * opens a tab (?tab=), or another query parameter when it names one (`param`, e.g. ?view=). */
export const childHref = (parent, child) => (child.tab ? `${parent.to}?${child.param || "tab"}=${child.tab}` : parent.to);
export const childActive = (pathname, search, parent, child) => {
  if (!isActive(pathname, parent)) return false;
  const tab = new URLSearchParams(search).get(child.param || parent.children?.find((c) => c.param)?.param || "tab");
  return child.tab ? tab === child.tab : !tab || tab === "all" || tab === "overview";
};

/** Sum one or more badge keys. */
export const badgeCount = (badges, key) => (Array.isArray(key) ? key.reduce((n, k) => n + (badges?.[k] || 0), 0) : badges?.[key] || 0);

// The five stages of the EchoLocate journey (spec section 3), and where each lives in MarkHub.
export const STAGES = [
  { n: 1, key: "detect", title: "Detect & source", short: "Detect", to: "/admin/radar" },
  { n: 2, key: "qualify", title: "Qualify", short: "Qualify", to: "/admin/radar?tab=ready" },
  { n: 3, key: "compose", title: "Compose & approve", short: "Approve", to: "/admin/outbound?tab=approvals", badge: "approvals" },
  { n: 4, key: "send", title: "Gate & send", short: "Send", to: "/admin/outbound?tab=sequences" },
  { n: 5, key: "respond", title: "Respond & hand off", short: "Hand off", to: "/admin/outbound?tab=replies", badge: "review" },
];

const RADAR_QUALIFY = new Set(["ready", "dives", "review", "lookalikes", "accuracy"]);
const OUTBOUND_STAGE = { contacts: "detect", approvals: "compose", sequences: "send", deliverability: "send", replies: "respond", review: "respond" };

/** Which journey stage a screen belongs to: null off the journey, "all" on the Journey page and journey overviews. */
export const stageFor = (pathname, search) => {
  const tab = new URLSearchParams(search).get("tab");
  if (pathname.startsWith("/admin/pipeline")) return "all";
  if (pathname.startsWith("/admin/radar")) return tab === "setup" || tab === "territory" ? null : RADAR_QUALIFY.has(tab) ? "qualify" : "detect";
  if (pathname.startsWith("/admin/outbound")) return OUTBOUND_STAGE[tab] || (tab === "compliance" || tab === "health" ? null : "all");
  if (pathname.startsWith("/admin/leads")) return "respond";
  return null;
};
