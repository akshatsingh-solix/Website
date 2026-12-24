import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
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
import { defaultFilter } from "cmdk";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from "@/components/ui/command";
import { ALL_LINKS, childHref, isActive, stageFor, visibleNav } from "@/components/admin/nav";
import { SidebarContents } from "@/components/admin/Sidebar";
import { StageProvider } from "@/components/admin/Stage";
import { JourneyBar } from "@/components/admin/JourneyBar";
import { NotificationBell } from "@/components/admin/NotificationBell";
import { SolDock } from "@/components/admin/crm/SolDock";
import { ConfirmItsYou, TwoStepNotice, TwoStepWall } from "@/components/admin/TwoStep";

export { visibleLinks } from "@/components/admin/nav";

// Records that open from a list: the path shows, and access follows, the list they belong to.
const RECORD_HOME = [["/admin/crm/deals", "/admin/crm/pipeline"], ["/admin/crm/companies", "/admin/crm/accounts"]];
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

/** The sheet glides when the stage above it grows or shrinks (a new screen, a picture arriving), instead of jumping. */
const useGlide = (stage, sheet, reduce) => {
  const last = useRef(null);
  useLayoutEffect(() => {
    if (!stage || !window.ResizeObserver) return undefined;
    last.current = null;
    let anim;
    const ro = new ResizeObserver(() => {
      const now = { w: stage.offsetWidth, h: stage.offsetHeight };
      const was = last.current;
      last.current = now;
      const node = sheet.current;
      const d = was ? was.h - now.h : 0;
      if (!node?.animate || reduce || !was || was.w !== now.w || Math.abs(d) < 12 || Math.abs(d) > 900 || window.scrollY > stage.offsetHeight) return;
      const from = anim?.playState === "running" ? new DOMMatrixReadOnly(getComputedStyle(node).transform).m42 : 0;
      anim?.cancel();
      node.classList.add("is-gliding");
      anim = node.animate([{ transform: `translateY(${d + from}px)` }, { transform: "none" }], { duration: 560, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
      anim.onfinish = () => node.classList.remove("is-gliding");
    });
    ro.observe(stage);
    return () => ro.disconnect();
  }, [stage, sheet, reduce]);
};

/** True once, right after signing in: the shell slides into place around the stage the sign-in page left behind. */
const readEntering = () => {
  try {
    const on = sessionStorage.getItem("markhub_enter") === "1";
    sessionStorage.removeItem("markhub_enter");
    return on;
  } catch {
    return false;
  }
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

// A page whose own name starts with what was typed comes before one that only sits in a group of that name.
const jumpFilter = (value, search, keywords) => {
  const s = search.trim().toLowerCase();
  const score = defaultFilter(value, search, keywords);
  return s && value.toLowerCase().startsWith(`go ${s}`) ? score + 1 : score;
};

/** While typing, the groups that hold such a page come first; the search library leaves groups where they are. */
const jumpOrder = (groups, search) => {
  const s = search.trim().toLowerCase();
  if (!s) return groups;
  const hit = (g) => g.items.some((l) => l.label.toLowerCase().startsWith(s));
  return [...groups.filter(hit), ...groups.filter((g) => !hit(g))];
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
  const [jump, setJump] = useState("");
  useEffect(() => { if (!palette) setJump(""); }, [palette]);
  const [mobileNav, setMobileNav] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [internalView, setInternalView] = useInternalView();
  const badges = useBadges(user);
  const [stageEl, setStageEl] = useState(null);
  const sheetRef = useRef(null);
  const [entering] = useState(() => readEntering() && !reduce);
  useGlide(stageEl, sheetRef, reduce);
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
  const here = ALL_LINKS.find((l) => isActive(location.pathname, l)) || RECORD_HOME.map(([path, to]) => location.pathname.startsWith(path) && ALL_LINKS.find((l) => l.to === to)).find(Boolean);
  const blocked = here && ((here.feature && !canAccess(user, here.feature)) || (here.show && !here.show(user))) ? here : null;
  const stage = stageFor(location.pathname, location.search);
  const showJourney = stage && !blocked && links.some((l) => l.to === "/admin/radar" || l.to === "/admin/outbound");
  const sidebarProps = { nav, badges, user, logout };

  const child = here?.children?.find((c) => c.tab && new URLSearchParams(location.search).get(c.param || "tab") === c.tab);
  const iconBtn = "relative grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full border border-line/20 text-muted-foreground transition-colors hover:border-line/40 hover:text-foreground [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11";
  const slide = (x, y, delay) => (entering ? { initial: { opacity: 0, x, y }, animate: { opacity: 1, x: 0, y: 0 }, transition: { duration: 0.7, ease: EASE, delay } } : {});

  return (
    <div className="min-h-screen text-foreground lg:flex" data-testid="admin-layout">
      {/* Desktop: sticky left rail. */}
      <motion.aside {...slide(-48, 0, 0.05)}
        className={cn("mh-rail dark sticky top-0 z-40 hidden h-screen shrink-0 transition-[width] duration-300 lg:block", collapsed ? "w-[72px]" : "w-[232px]")}
        data-testid="admin-sidebar"
        data-collapsed={collapsed ? "true" : "false"}
      >
        <SidebarContents {...sidebarProps} collapsed={collapsed} onToggle={toggleCollapsed} />
      </motion.aside>

      {/* Phones and tablets: the same navigation in a sheet. */}
      <Sheet open={mobileNav} onOpenChange={setMobileNav}>
        <SheetContent side="left" className="mh-rail dark w-[290px] border-0 p-0 text-foreground sm:max-w-[290px]">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <div className="flex h-full flex-col">
            <div className="min-h-0 flex-1"><SidebarContents {...sidebarProps} onNavigate={() => setMobileNav(false)} /></div>
            <div className="border-t border-line/10 p-4 sm:hidden"><InternalViewSwitch /></div>
          </div>
        </SheetContent>
      </Sheet>

      <div className="mh-col flex min-w-0 flex-1 flex-col">
        <motion.header {...slide(0, -24, 0.15)} className="mh-top dark sticky top-0 z-30 border-b border-line/10 text-foreground">
          <div className="flex h-14 items-center gap-3 px-4 sm:px-6 lg:px-8">
            <button type="button" onClick={() => setMobileNav(true)} className={cn(iconBtn, "lg:hidden")} aria-label="Open navigation" data-testid="admin-mobile-nav">
              <Menu className="h-4 w-4" strokeWidth={1.5} />
            </button>

            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm" data-testid="admin-breadcrumb">
              {here?.group && <span className="hidden truncate text-muted-foreground sm:inline">{here.group}</span>}
              {here?.group && <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-muted-foreground sm:inline" strokeWidth={1.5} />}
              <span className="truncate font-medium">{here?.label || "MarkHub"}</span>
              {child && <><ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.5} /><span className="truncate text-muted-foreground">{child.label}</span></>}
            </nav>

            <button
              type="button"
              onClick={() => setPalette(true)}
              className="ml-auto hidden h-9 min-w-[200px] items-center gap-2 rounded-full border border-line/20 px-3 text-left text-sm text-muted-foreground transition-colors hover:border-line/40 hover:text-foreground md:flex xl:min-w-[280px]"
              data-testid="admin-command-open"
            >
              <Search className="h-4 w-4 shrink-0" strokeWidth={1.5} /> <span className="truncate">Jump to a section or action…</span>
              <kbd className="ml-auto font-sans text-[13px]">⌘K</kbd>
            </button>

            <div className="ml-auto flex shrink-0 items-center gap-2 md:ml-0">
              <InternalViewSwitch className="hidden xl:inline-flex" />
              <span className="mx-1 hidden items-center gap-2 text-[13px] text-muted-foreground 2xl:inline-flex">
                <LiveDot className="h-1.5 w-1.5 [&>span]:h-1.5 [&>span]:w-1.5" /> Live · {now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
              </span>
              <button type="button" onClick={() => setPalette(true)} className={cn(iconBtn, "md:hidden")} aria-label="Search sections">
                <Search className="h-4 w-4" strokeWidth={1.5} />
              </button>
              <NotificationBell user={user} />
              <button type="button" onClick={toggle} className={iconBtn} aria-label={theme === "dark" ? "Switch to day theme" : "Switch to night theme"} data-testid="admin-theme-toggle">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span key={theme} initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -12, opacity: 0 }} transition={{ duration: 0.2, ease: EASE }}>
                    {theme === "dark" ? <Moon className="h-4 w-4" strokeWidth={1.5} /> : <Sun className="h-4 w-4" strokeWidth={1.5} />}
                  </motion.span>
                </AnimatePresence>
              </button>
              <a href={`${process.env.PUBLIC_URL || ""}/`} target="_blank" rel="noreferrer" className="hidden h-9 items-center gap-2 rounded-full border border-line/20 px-3 text-sm text-muted-foreground transition-colors hover:border-line/40 hover:text-foreground sm:inline-flex">
                <ExternalLink className="h-4 w-4" strokeWidth={1.5} /> View site
              </a>
            </div>
          </div>
          {/* Between phone and desktop the internal-traffic switch gets its own row; on a phone it sits in the menu. */}
          <div className="hidden justify-end px-6 pb-2 sm:flex xl:hidden"><InternalViewSwitch /></div>
        </motion.header>

        <main className="flex w-full flex-1 flex-col">
          {/* The stage: each page fills it through <Stage> (components/admin/Stage.jsx). */}
          <div ref={setStageEl} className="mh-stage dark flex flex-col gap-6 px-4 pb-8 pt-5 sm:px-6 lg:px-8 [&>*]:mx-auto [&>*]:w-full [&>*]:max-w-[1520px]" data-testid="admin-stage">
            {showJourney && <div style={{ order: -1 }}><JourneyBar current={stage} badges={badges} /></div>}
          </div>
          <motion.div {...slide(0, 320, 0.1)} className="flex flex-1 flex-col">
          <div ref={sheetRef} className="mh-sheet flex-1 px-4 pt-6 sm:px-6 sm:pt-7 lg:px-8">
          <div className="mx-auto w-full max-w-[1520px]">
          <StageProvider value={stageEl}>
          {/* Only the page area waits for a page's code; the navigation stays put. */}
          {/* SafePresence: if a section's exit ever stalls, the next section still shows instead of a blank page. */}
          <SafePresence swapKey={section} mode="wait" initial={false}>
            <motion.div
              key={section}
              initial={reduce ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? undefined : { opacity: 0, transition: { duration: 0.14 } }}
              transition={{ duration: 0.42, ease: EASE }}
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
          </StageProvider>
          </div>
          </div>
          </motion.div>
        </main>
        <ConfirmItsYou />
      </div>

      <SolDock pageTitle={here?.label} />

      <CommandDialog open={palette} onOpenChange={setPalette} title="Jump to" filter={jumpFilter} contentClassName="max-w-xl rounded-2xl border-line/10 bg-popover shadow-[0_24px_64px_-16px_rgba(5,10,20,0.45)]">
        <CommandInput value={jump} onValueChange={setJump} placeholder="Where to? Type a section or action…" data-testid="admin-command-input" />
        <CommandList>
          <CommandEmpty>Nothing matches.</CommandEmpty>
          {jumpOrder(nav, jump).map((g) => (
            <CommandGroup key={g.key} heading={g.label || "Go to"}>
              {g.items.map((l) => (
                <CommandItem key={l.to} value={`go ${l.label} ${g.label || ""}`} onSelect={run(() => navigate(l.to))}>
                  <l.icon className="mr-2 h-4 w-4 text-muted-foreground" strokeWidth={1.5} /> {l.label}
                  {isActive(location.pathname, l) && <CommandShortcut>here</CommandShortcut>}
                </CommandItem>
              ))}
              {g.items.flatMap((l) => (l.children || []).filter((c) => c.tab).map((c) => (
                <CommandItem key={`${l.to}:${c.tab}`} value={`tab ${l.label} ${c.label}`} onSelect={run(() => navigate(childHref(l, c)))}>
                  <span className="mr-2 w-4 text-center text-[13px] text-muted-foreground">{c.stage || "·"}</span> {l.label} › {c.label}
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
