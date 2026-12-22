import { Suspense, useEffect } from "react";
import { Route, Routes } from "react-router-dom";
import { AdminAuthProvider, RequireAdmin } from "@/components/admin/AdminAuth";
import { ServerWakeNotice } from "@/components/admin/ServerWakeNotice";
import { AdminThemeProvider } from "@/components/admin/theme";
import { AdminBackdrop } from "@/components/admin/Backdrop";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import { EmptyState } from "@/components/admin/ui";

// Everything under /admin lives in this chunk, so public visitors never
// download the admin sign-in, API client or pages.
const AdminLogin = lazy(() => import("@/pages/admin/AdminLogin"));
const AdminResetPassword = lazy(() => import("@/pages/admin/AdminResetPassword"));
const pages = {
  Layout: () => import("@/pages/admin/AdminLayout"),
  Dashboard: () => import("@/pages/admin/AdminDashboard"),
  Home: () => import("@/pages/admin/AdminHome"),
  Leads: () => import("@/pages/admin/AdminLeads"),
  Submissions: () => import("@/pages/admin/AdminSubmissions"),
  Content: () => import("@/pages/admin/AdminContent"),
  ContentEditor: () => import("@/pages/admin/AdminContentEditor"),
  Settings: () => import("@/pages/admin/AdminSettings"),
  Owner: () => import("@/pages/admin/AdminOwner"),
  Events: () => import("@/pages/admin/AdminEvents"),
  Migrate: () => import("@/pages/admin/AdminMigrate"),
  Website: () => import("@/pages/admin/AdminWebsite"),
  Seo: () => import("@/pages/admin/AdminSeo"),
  Conversations: () => import("@/pages/admin/AdminConversations"),
  Radar: () => import("@/pages/admin/AdminRadar"),
  Outbound: () => import("@/pages/admin/AdminOutbound"),
  Tools: () => import("@/pages/admin/AdminTools"),
  Pipeline: () => import("@/pages/admin/AdminPipeline"),
  Crm: () => import("@/pages/admin/AdminCrm"),
  CrmShell: () => import("@/pages/admin/crm/CrmShell"),
  CrmHome: () => import("@/pages/admin/crm/CrmHome"),
  CrmPipeline: () => import("@/pages/admin/crm/CrmPipeline"),
  CrmDeal: () => import("@/pages/admin/crm/CrmDeal"),
  CrmAccounts: () => import("@/pages/admin/crm/CrmAccounts"),
  CrmContacts: () => import("@/pages/admin/crm/CrmContacts"),
  CrmRecord: () => import("@/pages/admin/crm/CrmRecord"),
  CrmWork: () => import("@/pages/admin/crm/CrmWork"),
  CrmReports: () => import("@/pages/admin/crm/CrmReports"),
  CrmCompare: () => import("@/pages/admin/crm/CrmCompare"),
  CrmCopilot: () => import("@/pages/admin/crm/CrmCopilot"),
  CrmData: () => import("@/pages/admin/crm/CrmData"),
  CrmConfig: () => import("@/pages/admin/crm/CrmConfig"),
};
const AdminLayout = lazy(pages.Layout);
// An admin address that matches no page (an old link, a typo): say so, inside the normal chrome.
const AdminNotFound = () => (
  <EmptyState title="This page doesn't exist" body="The link may be old or mistyped." action={{ label: "Go to Home", to: "/admin" }} testId="admin-not-found" />
);
const AdminHome = lazy(pages.Home);
const AdminLeads = lazy(pages.Leads);
const AdminSubmissions = lazy(pages.Submissions);
const AdminContent = lazy(pages.Content);
const AdminContentEditor = lazy(pages.ContentEditor);
const AdminSettings = lazy(pages.Settings);
const AdminOwner = lazy(pages.Owner);
const AdminEvents = lazy(pages.Events);
const AdminMigrate = lazy(pages.Migrate);
const AdminWebsite = lazy(pages.Website);
const AdminSeo = lazy(pages.Seo);
const AdminConversations = lazy(pages.Conversations);
const AdminRadar = lazy(pages.Radar);
const AdminOutbound = lazy(pages.Outbound);
const AdminTools = lazy(pages.Tools);
const AdminPipeline = lazy(pages.Pipeline);
// Sales CRM: one shell (header, pipeline switcher, search, + New) around its pages.
const CrmShell = lazy(pages.CrmShell);
const CrmHome = lazy(pages.CrmHome);
const CrmPipeline = lazy(pages.CrmPipeline);
const CrmDeal = lazy(pages.CrmDeal);
const CrmAccounts = lazy(pages.CrmAccounts);
const CrmContacts = lazy(pages.CrmContacts);
const CrmRecord = lazy(pages.CrmRecord);
const CrmWork = lazy(pages.CrmWork);
const CrmReports = lazy(pages.CrmReports);
const CrmCompare = lazy(pages.CrmCompare);
const CrmCopilot = lazy(pages.CrmCopilot);
const CrmData = lazy(pages.CrmData);
const CrmConfig = lazy(pages.CrmConfig);

// Fetch the other admin pages while the browser is idle, one at a time, so
// switching tabs later never waits on the network.
const prefetchAdmin = () => {
  const run = () => Object.values(pages).reduce((p, load) => p.then(() => load().catch(() => {})), Promise.resolve());
  if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 2000);
};

export default function AdminApp() {
  useEffect(prefetchAdmin, []);
  return (
    <AdminThemeProvider>
    <AdminAuthProvider>
      <AdminBackdrop />
      <Suspense fallback={<div className="min-h-screen" aria-busy="true" />}>
        <Routes>
          <Route path="login" element={<AdminLogin />} />
          <Route path="reset-password" element={<AdminResetPassword />} />
          <Route element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
            <Route index element={<AdminHome />} />
            <Route path="pipeline" element={<AdminPipeline />} />
            <Route path="leads" element={<AdminLeads />} />
            <Route path="crm" element={<CrmShell />}>
              <Route index element={<CrmHome />} />
              <Route path="pipeline" element={<CrmPipeline />} />
              <Route path="deals/:id" element={<CrmDeal />} />
              <Route path="accounts" element={<CrmAccounts />} />
              <Route path="accounts/:id" element={<CrmRecord kind="account" />} />
              <Route path="companies/:id" element={<CrmRecord kind="company" />} />
              <Route path="contacts" element={<CrmContacts />} />
              <Route path="contacts/:id" element={<CrmRecord kind="contact" />} />
              <Route path="tasks" element={<CrmWork kind="tasks" />} />
              <Route path="activity" element={<CrmWork kind="activity" />} />
              <Route path="reports" element={<CrmReports />} />
              <Route path="compare" element={<CrmCompare />} />
              <Route path="copilot" element={<CrmCopilot />} />
              <Route path="data" element={<CrmData />} />
              <Route path="settings" element={<CrmConfig />} />
              <Route path="*" element={<AdminNotFound />} />
            </Route>
            <Route path="radar" element={<AdminRadar />} />
            <Route path="outbound" element={<AdminOutbound />} />
            <Route path="inbox" element={<AdminSubmissions />} />
            <Route path="content" element={<AdminContent />} />
            <Route path="content/new" element={<AdminContentEditor />} />
            <Route path="content/:id" element={<AdminContentEditor />} />
            <Route path="events" element={<AdminEvents />} />
            <Route path="migrate" element={<AdminMigrate />} />
            <Route path="website" element={<AdminWebsite />} />
            <Route path="seo" element={<AdminSeo />} />
            <Route path="conversations" element={<AdminConversations />} />
            <Route path="tools" element={<AdminTools />} />
            <Route path="settings" element={<AdminSettings />} />
            <Route path="owner" element={<AdminOwner />} />
            <Route path="*" element={<AdminNotFound />} />
          </Route>
        </Routes>
      </Suspense>
      <ServerWakeNotice />
    </AdminAuthProvider>
    </AdminThemeProvider>
  );
}
