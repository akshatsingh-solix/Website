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
const pages = {
  Layout: () => import("@/pages/admin/AdminLayout"),
  Dashboard: () => import("@/pages/admin/AdminDashboard"),
  Home: () => import("@/pages/admin/AdminHome"),
  Leads: () => import("@/pages/admin/AdminLeads"),
  Submissions: () => import("@/pages/admin/AdminSubmissions"),
  Content: () => import("@/pages/admin/AdminContent"),
  ContentEditor: () => import("@/pages/admin/AdminContentEditor"),
  Settings: () => import("@/pages/admin/AdminSettings"),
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
const AdminEvents = lazy(pages.Events);
const AdminMigrate = lazy(pages.Migrate);
const AdminWebsite = lazy(pages.Website);
const AdminSeo = lazy(pages.Seo);
const AdminConversations = lazy(pages.Conversations);
const AdminRadar = lazy(pages.Radar);
const AdminOutbound = lazy(pages.Outbound);
const AdminTools = lazy(pages.Tools);
const AdminPipeline = lazy(pages.Pipeline);
const AdminCrm = lazy(pages.Crm);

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
          <Route element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
            <Route index element={<AdminHome />} />
            <Route path="pipeline" element={<AdminPipeline />} />
            <Route path="leads" element={<AdminLeads />} />
            <Route path="crm" element={<AdminCrm />} />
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
            <Route path="*" element={<AdminNotFound />} />
          </Route>
        </Routes>
      </Suspense>
      <ServerWakeNotice />
    </AdminAuthProvider>
    </AdminThemeProvider>
  );
}
