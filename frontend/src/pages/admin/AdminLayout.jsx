import { Suspense, useCallback, useEffect, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Building2, ChevronRight, ExternalLink, LogOut, Menu, Moon, RefreshCw, Search, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { useMarkHubChrome } from "@/components/admin/MarkHubBrand";
import { useAdmin } from "@/components/admin/AdminAuth";
import { canAccess, useLiveRefresh } from "@/components/admin/kit";
import { useAdminTheme } from "@/components/admin/theme";
import { EASE, LiveDot } from "@/components/admin/motion";
import { clearAdminCache, fetchPipelineBadges } from "@/lib/adminApi";
import { InternalViewSwitch } from "@/components/admin/InternalTraffic";
import { INTERNAL_VIEWS, useInternalView } from "@/lib/internalTraffic";
import { SafePresence } from "@/components/motion/SafePresence";
import { RouteErrorBoundary } from "@/components/shared/ErrorBoundary";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from "@/components/ui/command";
import { ALL_LINKS, childHref, isActive, stageFor, visibleNav } from "@/components/admin/nav";
import { SidebarContents } from "@/components/admin/Sidebar";
import { JourneyBar } from "@/components/admin/JourneyBar";
import { NotificationBell } from "@/components/admin/NotificationBell";
import { SolDock } from "@/components/admin/crm/SolDock";
import { ConfirmItsYou, TwoStepNotice, TwoStepWall } from "@/components/admin/TwoStep";

export { visibleLinks } from "@/components/admin/nav";

const COLLAPSE_KEY = "markhub_sidebar_collapsed";
const readCollapsed = () => {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
};

const useClock = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);
  return now;
};

/** Work waiting on a person (approvals, reply review, deep dives, form inbox), for the sidebar and the journey bar. */
const useBadges = (user) => {
  const [badges, setBadges] = useState({});
  const load = useCallback(() => fetchPipelineBadges().then(setBadges).catch(() => {}), []);
  useEffect(() => { if (user) load(); }, [user, load]);
  useEffect(() => {
    window.addEventListener("solix:admin-refresh", load);
    return () => window.removeEventListener("solix:admin-refresh", load);
  }, [load]);
  useLiveRefresh(load, 60000);
  return badges;
};

// Journey shortcuts for the command palette: the places a person most often needs to act.
const JOURNEY_ACTIONS = [
  { label: "Approve drafted openers", to: "/admin/outbound?tab=approvals", feature: "outbound", keywords: "approve drafts review queue compose" },
  { label: "Classify replies waiting on a person", to: "/admin/outbound?tab=review", feature: "outbound", keywords: "reply review classify opt out" },
  { label: "Review deep dives", to: "/admin/radar?tab=review", feature: "radar", keywords: "deep dive research approve" },
  { label: "Accounts ready for outreach", to: "/admin/radar?tab=ready", feature: "radar", keywords: "ready qualify accounts" },
  { label: "Unassigned MQLs", to: "/admin/leads?stage=mql&owner=unassigned", feature: "leads", keywords: "new lead view mql unassigned hand off" },
  { label: "Compliance: LIAs, suppression, country rules", to: "/admin/outbound?tab=compliance", feature: "outbound", keywords: "lia kill switch suppression gdpr country" },
];

export default function AdminLayout() {
  const { user, logout } = useAdmin();
  const { theme, toggle } = useAdminTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const now = useClock();
  const [palette, setPalette] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [internalView, setInternalView] = useInternalView();
  const badges = useBadges(user);
  useMarkHubChrome();

  const toggleCollapsed = useCallback(() => setCollapsed((c) => {
    try {
      localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
    } catch {
      /* private mode: still collapses for this visit */
    }
    return !c;
  }), []);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((v) => !v);
      } else if (e.key === "[" && !e.metaKey && !e.ctrlKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) && !e.target?.isContentEditable) {
        toggleCollapsed();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleCollapsed]);
  useEffect(() => setMobileNav(false), [location.pathname, location.search]);

  const run = (fn) => () => {
    setPalette(false);
    fn();
  };
  const section = location.pathname.split("/").slice(0, 3).join("/");
  const nav = visibleNav(user);
  const links = nav.flatMap((g) => g.items);
  const here = ALL_LINKS.find((l) => isActive(location.pathname, l));
  const blocked = here && ((here.feature && !canAccess(user, here.feature)) || (here.show && !here.show(user))) ? here : null;
  const stage = stageFor(location.pathname, location.search);
  const showJourney = stage && !blocked && links.some((l) => l.to === "/admin/radar" || l.to === "/admin/outbound");
  const sidebarProps = { nav, badges, user, logout };

  return (
    <div className="min-h-screen text-foreground lg:flex" data-testid="admin-layout">
      {/* Desktop: sticky left rail. */}
      <aside
        className={cn("sticky top-0 z-40 hidden h-screen shrink-0 border-r border-line/[0.06] bg-background/60 backdrop-blur-2xl backdrop-saturate-150 transition-[width] duration-300 lg:block",
          collapsed ? "w-[76px]" : "w-[264px]")}
        data-testid="admin-sidebar"
        data-collapsed={collapsed ? "true" : "false"}
      >
        <SidebarContents {...sidebarProps} collapsed={collapsed} onToggle={toggleCollapsed} />
        <div className="admin-header-rim absolute inset-y-0 right-0 w-px opacity-40 [background-size:100%_200%]" aria-hidden="true" />
      </aside>

      {/* Phones and tablets: the same navigation in a sheet. */}
      <Sheet open={mobileNav} onOpenChange={setMobileNav}>
        <SheetContent side="left" className="admin-glass w-[290px] border-line/10 bg-background/95 p-0 sm:max-w-[290px]">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SidebarContents {...sidebarProps} onNavigate={() => setMobileNav(false)} />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30">
          <div className="border-b border-line/[0.06] bg-background/55 backdrop-blur-2xl backdrop-saturate-150">
            <div className="flex h-14 items-center gap-3 px-4 sm:px-6 lg:px-8">
              <button type="button" onClick={() => setMobileNav(true)} className="grid h-9 w-9 place-items-center rounded-full border border-line/10 text-muted-foreground transition-colors hover:text-foreground lg:hidden"
                aria-label="Open navigation" data-testid="admin-mobile-nav">
                <Menu className="h-4 w-4" />
              </button>

              <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm" data-testid="admin-breadcrumb">
                {here?.group && <span className="hidden truncate text-muted-foreground sm:inline">{here.group}</span>}
                {here?.group && <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-muted-foreground/50 sm:inline" />}
                <span className="truncate font-medium">{here?.label || "MarkHub"}</span>
                {(() => {
                  const q = new URLSearchParams(location.search);
                  const child = here?.children?.find((c) => c.tab && q.get(c.param || "tab") === c.tab);
                  return child ? (<><ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/50" /><span className="truncate text-muted-foreground">{child.label}</span></>) : null;
                })()}
              </nav>

              <button
                type="button"
                onClick={() => setPalette(true)}
                className="group ml-auto hidden h-9 min-w-[220px] items-center gap-2 rounded-full border border-line/10 bg-line/[0.04] px-3 text-left text-xs text-muted-foreground transition-colors hover:border-line/20 hover:text-foreground md:flex"
                data-testid="admin-command-open"
              >
                <Search className="h-3.5 w-3.5" /> Jump to a section or action…
                <kbd className="ml-auto rounded-md border border-line/10 bg-line/5 px-1.5 py-0.5 font-mono text-[10px]">⌘K</kbd>
              </button>

              <div className="ml-auto flex shrink-0 items-center gap-1.5 md:ml-0">
                <InternalViewSwitch className="hidden xl:inline-flex" />
                <span className="mx-1 hidden items-center gap-1.5 font-mono text-[10px] text-muted-foreground 2xl:inline-flex">
                  <LiveDot className="h-1.5 w-1.5 [&>span]:h-1.5 [&>span]:w-1.5" /> Live · {now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
                </span>
                <button type="button" onClick={() => setPalette(true)} className="grid h-9 w-9 place-items-center rounded-full border border-line/10 text-muted-foreground transition-colors hover:text-foreground md:hidden" aria-label="Search sections">
                  <Search className="h-4 w-4" />
                </button>
                <NotificationBell user={user} />
                <button
                  type="button"
                  onClick={toggle}
                  className="relative grid h-9 w-9 place-items-center overflow-hidden rounded-full border border-line/10 text-muted-foreground transition-colors hover:text-foreground"
                  aria-label={theme === "dark" ? "Switch to day theme" : "Switch to night theme"}
                  data-testid="admin-theme-toggle"
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span key={theme} initial={{ y: 14, rotate: -40, opacity: 0 }} animate={{ y: 0, rotate: 0, opacity: 1 }} exit={{ y: -14, rotate: 40, opacity: 0 }} transition={{ duration: 0.3, ease: EASE }}>
                      {theme === "dark" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
                    </motion.span>
                  </AnimatePresence>
                </button>
                <a href={`${process.env.PUBLIC_URL || ""}/`} target="_blank" rel="noreferrer" className="hidden h-9 items-center gap-1.5 rounded-full border border-line/10 px-3 text-xs text-muted-foreground transition-colors hover:text-foreground sm:inline-flex">
                  <ExternalLink className="h-3.5 w-3.5" /> View site
                </a>
              </div>
            </div>
            {/* Below xl the internal-traffic switch gets its own row, so it is always one tap away. */}
            <div className="flex justify-end px-4 pb-2 sm:px-6 xl:hidden"><InternalViewSwitch /></div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1520px] flex-1 px-4 py-8 sm:px-6 sm:py-10 lg:px-8 xl:px-10">
          {showJourney && <JourneyBar current={stage} badges={badges} />}
          {/* Only the page area waits for a page's code; the navigation stays put. */}
          {/* SafePresence: if a section's exit ever stalls, the next section still shows instead of a blank page. */}
          <SafePresence swapKey={section} mode="wait" initial={false}>
            <motion.div
              key={section}
              initial={reduce ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? undefined : { opacity: 0, y: -8 }}
              transition={{ duration: 0.34, ease: EASE }}
            >
              <RouteErrorBoundary>
                {/* Keyed on the internal-traffic view: the page remounts and reloads its numbers, whose reads carry the view. */}
                <Suspense key={internalView} fallback={<div className="min-h-[50vh]" aria-busy="true" />}>
                  {user?.two_step?.required && !user.two_step.has ? <TwoStepWall /> : blocked ? (
                    <div className="mx-auto max-w-md py-24 text-center" data-testid="admin-no-access">
                      <p className="font-display text-lg">You don't have access to {blocked.label}</p>
                      <p className="mt-2 text-sm text-muted-foreground">An admin can give you access in Settings, under Access.</p>
                      <Link to={links[0]?.to || "/admin/settings"} className="mt-4 inline-block text-sm text-primary-ink underline">Go to {links[0]?.label || "Settings"}</Link>
                    </div>
                  ) : (
                    <><TwoStepNotice /><Outlet /></>
                  )}
                </Suspense>
              </RouteErrorBoundary>
            </motion.div>
          </SafePresence>
        </main>
        <ConfirmItsYou />
      </div>

      <SolDock pageTitle={here?.label} />

      <CommandDialog open={palette} onOpenChange={setPalette} title="Jump to" contentClassName="admin-glass max-w-xl rounded-2xl border-line/10 bg-popover/80 shadow-[0_40px_120px_-30px_rgba(0,0,0,0.8)]">
        <CommandInput placeholder="Where to? Type a section or action…" data-testid="admin-command-input" />
        <CommandList>
          <CommandEmpty>Nothing matches.</CommandEmpty>
          {nav.map((g) => (
            <CommandGroup key={g.key} heading={g.label || "Go to"}>
              {g.items.map((l) => (
                <CommandItem key={l.to} value={`go ${l.label} ${g.label || ""}`} onSelect={run(() => navigate(l.to))}>
                  <l.icon className="mr-2 h-4 w-4 text-muted-foreground" strokeWidth={1.5} /> {l.label}
                  {isActive(location.pathname, l) && <CommandShortcut>here</CommandShortcut>}
                </CommandItem>
              ))}
              {g.items.flatMap((l) => (l.children || []).filter((c) => c.tab).map((c) => (
                <CommandItem key={`${l.to}:${c.tab}`} value={`go ${l.label} ${c.label}`} onSelect={run(() => navigate(childHref(l, c)))}>
                  <span className="mr-2 w-4 text-center font-mono text-[10px] text-muted-foreground">{c.stage || "·"}</span> {l.label} › {c.label}
                </CommandItem>
              )))}
            </CommandGroup>
          ))}
          <CommandSeparator />
          <CommandGroup heading="Do next">
            {JOURNEY_ACTIONS.filter((a) => canAccess(user, a.feature)).map((a) => (
              <CommandItem key={a.to} value={`${a.label} ${a.keywords}`} onSelect={run(() => navigate(a.to))}>
                <ChevronRight className="mr-2 h-4 w-4 text-muted-foreground" strokeWidth={1.5} /> {a.label}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Actions">
            {INTERNAL_VIEWS.filter((m) => m.value !== internalView).map((m) => (
              <CommandItem key={m.value} value={`internal traffic staff solix ${m.label}`} onSelect={run(() => setInternalView(m.value))}>
                <Building2 className="mr-2 h-4 w-4 text-muted-foreground" strokeWidth={1.5} /> {m.label} traffic in metrics
              </CommandItem>
            ))}
            <CommandItem value="refresh data reload" onSelect={run(() => { clearAdminCache(); window.dispatchEvent(new CustomEvent("solix:admin-refresh")); })}>
              <RefreshCw className="mr-2 h-4 w-4 text-muted-foreground" strokeWidth={1.5} /> Refresh data
            </CommandItem>
            <CommandItem value="collapse expand sidebar navigation" onSelect={run(toggleCollapsed)}>
              <Menu className="mr-2 h-4 w-4 text-muted-foreground" strokeWidth={1.5} /> {collapsed ? "Expand" : "Collapse"} the sidebar <CommandShortcut>[</CommandShortcut>
            </CommandItem>
            <CommandItem value="theme toggle day night light dark" onSelect={run(toggle)}>
              {theme === "dark" ? <Sun className="mr-2 h-4 w-4 text-muted-foreground" /> : <Moon className="mr-2 h-4 w-4 text-muted-foreground" />} Switch to {theme === "dark" ? "day" : "night"} theme
            </CommandItem>
            <CommandItem value="view public site" onSelect={run(() => window.open(`${process.env.PUBLIC_URL || ""}/`, "_blank", "noopener"))}>
              <ExternalLink className="mr-2 h-4 w-4 text-muted-foreground" strokeWidth={1.5} /> View site
            </CommandItem>
            <CommandItem value="sign out logout" onSelect={run(logout)}>
              <LogOut className="mr-2 h-4 w-4 text-muted-foreground" strokeWidth={1.5} /> Sign out
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </div>
  );
}
