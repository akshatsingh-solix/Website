// MarkHub's left-hand navigation. Sections are grouped by the journey (Pipeline · EchoLocate, then Inbound,
// Content & web, Workspace); the active section opens its sub-links straight into the tab where work happens,
// with a count wherever something is waiting on a person.
//
// Desktop: a sticky rail that collapses to icons (remembered per browser). Below lg the same contents open in a
// sheet from the hamburger in the top bar. Groups fold away; the one you are in stays open, and a folded group still
// shows how much is waiting inside it.
import { useEffect, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "framer-motion";
import { ChevronDown, ChevronsLeft, ChevronsRight, LogOut } from "lucide-react";
import { cn } from "@/lib/utils";
import { MarkHubLockup, MarkHubMark } from "@/components/admin/MarkHubBrand";
import { ROLE_LABELS } from "@/components/admin/kit";
import { badgeCount, childActive, childHref, isActive } from "@/components/admin/nav";

const initials = (user) => {
  const src = (user?.name || user?.email || "?").trim();
  const parts = src.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
};

const OPEN_KEY = "markhub_nav_open";
const readOpen = () => {
  try { return JSON.parse(localStorage.getItem(OPEN_KEY)) || {}; } catch { return {}; }
};
const EASE = [0.22, 1, 0.36, 1];

const Count = ({ n, tone = "primary", dot = false }) =>
  n > 0 ? (
    dot ? (
      <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#beee33] ring-2 ring-background" aria-hidden="true" />
    ) : (
      <motion.span key={n} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: EASE }}
        className={cn("ml-auto min-w-[20px] text-right text-[13px] tabular-nums", tone === "primary" ? "text-foreground" : "text-muted-foreground")}>{n > 99 ? "99+" : n}</motion.span>
    )
  ) : null;

function Item({ item, collapsed, badges, onNavigate }) {
  const { pathname, search } = useLocation();
  const active = isActive(pathname, item);
  const n = item.badge ? badgeCount(badges, item.badge) : 0;
  const open = active && !collapsed && item.children?.length;
  return (
    <li>
      <NavLink
        to={item.to}
        end={item.end}
        onClick={onNavigate}
        title={collapsed ? `${item.label}${n ? ` (${n} waiting)` : ""}` : item.hint}
        aria-label={collapsed ? item.label : undefined}
        data-testid={`admin-nav-${item.testId || item.label.toLowerCase().split(" ")[0]}`}
        className={cn(
          "group relative flex h-9 items-center gap-3 rounded-lg text-[15px] transition-colors [@media(pointer:coarse)]:h-11",
          collapsed ? "w-10 justify-center" : "px-3",
          active ? "font-medium text-white" : "text-[#d6dfeb] hover:bg-white/[0.07] hover:text-white",
        )}
      >
        {active && (
          <motion.span layoutId="admin-side-pill" className="absolute inset-0 rounded-lg bg-white/[0.12]" transition={{ duration: 0.35, ease: EASE }} />
        )}
        <item.icon className="relative h-4 w-4 shrink-0" strokeWidth={1.5} />
        {!collapsed && <span className="relative truncate">{item.label}</span>}
        {!collapsed && item.stage && !n && <span className="relative ml-auto text-xs text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" title={`Journey stage ${item.stage}`}>stage {item.stage}</span>}
        {!collapsed && <span className="relative ml-auto flex"><Count n={n} /></span>}
        {collapsed && <Count n={n} dot />}
      </NavLink>
      {open && (
        <ul className="relative mb-1 mt-0.5 space-y-0.5" data-testid={`admin-subnav-${item.testId}`}>
          {item.children.map((c, i) => {
            const on = childActive(pathname, search, item, c);
            const cn_ = c.badge ? badges?.[c.badge] || 0 : 0;
            return (
              <li key={c.label} className="mh-rise" style={{ "--i": i * 0.6 }}>
                <Link
                  to={childHref(item, c)}
                  onClick={onNavigate}
                  aria-current={on ? "page" : undefined}
                  className={cn("relative flex h-8 items-center gap-2 rounded-lg pl-10 pr-3 text-sm transition-colors [@media(pointer:coarse)]:h-11",
                    on ? "bg-white/[0.12] font-medium text-white" : "text-muted-foreground hover:bg-white/[0.07] hover:text-white")}
                >
                  <span className="truncate">{c.label}</span>
                  <Count n={cn_} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

/** One group of sections. Folding is remembered; the group you are in is always open. */
function Group({ g, solo, collapsed, badges, onNavigate, folded, setFolded }) {
  const reduce = useReducedMotion();
  const { pathname } = useLocation();
  const inside = g.items.some((i) => isActive(pathname, i));
  const open = collapsed || !g.label || solo || inside || (folded[g.key] ?? g.key === "pipeline");
  const waiting = g.items.reduce((n, i) => n + (i.badge ? badgeCount(badges, i.badge) : 0), 0);
  const list = (
    <ul className={cn("space-y-1", collapsed && "flex flex-col items-center")}>
      {g.items.map((item) => <Item key={item.to} item={item} collapsed={collapsed} badges={badges} onNavigate={onNavigate} />)}
    </ul>
  );
  if (collapsed || !g.label) return list;
  return (
    <>
      <button type="button" onClick={() => setFolded(g.key, !open)} aria-expanded={open} disabled={inside || solo} data-testid={`admin-navgroup-${g.key}`}
        className="mb-1 flex h-9 w-full items-center gap-2 rounded-lg px-3 text-left text-[15px] text-muted-foreground transition-colors enabled:hover:bg-white/[0.05] enabled:hover:text-white">
        <span className="min-w-0 flex-1 truncate">{g.label}</span>
        {!open && <Count n={waiting} />}
        {!solo && !inside && <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 transition-transform duration-200", open && "rotate-180")} strokeWidth={1.5} aria-hidden="true" />}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={reduce ? false : { opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.08 } }} transition={{ duration: 0.25, ease: EASE }}>{list}</motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

export function SidebarContents({ nav, badges, user, collapsed = false, onToggle, onNavigate, logout }) {
  const [folded, setAll] = useState(readOpen);
  const setFolded = (key, on) => setAll((f) => ({ ...f, [key]: on }));
  useEffect(() => { try { localStorage.setItem(OPEN_KEY, JSON.stringify(folded)); } catch { /* private mode */ } }, [folded]);
  const labelled = nav.filter((g) => g.label);
  const few = nav.reduce((n, g) => n + g.items.length, 0) <= 8; // a short list needs no folding
  return (
    <div className="flex h-full flex-col">
      <div className={cn("flex h-16 shrink-0 items-center", collapsed ? "justify-center" : "px-6")}>
        <Link to="/admin" onClick={onNavigate} aria-label="MarkHub for Solix: admin home" className="flex items-center rounded-lg text-white">
          {collapsed ? <MarkHubMark className="h-7 w-7" /> : <MarkHubLockup compact />}
        </Link>
      </div>

      <LayoutGroup id="admin-side">
        <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 [scrollbar-width:thin]" aria-label="Admin sections">
          {nav.map((g, gi) => (
            <div key={g.key} className={cn(gi > 0 && "mt-3")}>
              {collapsed && g.label && <div className="mx-auto mb-3 h-px w-6 bg-line/15" aria-hidden="true" />}
              <Group g={g} solo={few || labelled.length === 1} collapsed={collapsed} badges={badges} onNavigate={onNavigate} folded={folded} setFolded={setFolded} />
            </div>
          ))}
        </nav>
      </LayoutGroup>

      <div className={cn("shrink-0 p-3", collapsed && "flex flex-col items-center gap-2")}>
        <div className={cn("flex items-center gap-3", !collapsed && "p-2")}>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#dcebb0] text-[13px] font-medium text-[#36430a]" title={user?.email}>{initials(user)}</span>
          {!collapsed && (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-white" data-testid="admin-user-email" title={user?.email}>{user?.name || user?.email}</span>
              <span className="block text-[13px] leading-[18px] text-muted-foreground">{ROLE_LABELS[user?.role] || user?.role}</span>
            </span>
          )}
          {!collapsed && (
            <button type="button" onClick={logout} className="sol-icon-btn shrink-0" aria-label="Sign out" title="Sign out" data-testid="admin-logout-button">
              <LogOut className="h-4 w-4" strokeWidth={1.5} />
            </button>
          )}
        </div>
        {collapsed && (
          <button type="button" onClick={logout} className="sol-icon-btn" aria-label="Sign out" title="Sign out">
            <LogOut className="h-4 w-4" strokeWidth={1.5} />
          </button>
        )}
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            className={cn("flex h-9 items-center gap-3 rounded-lg text-sm text-muted-foreground transition-colors hover:bg-white/[0.07] hover:text-white", collapsed ? "w-9 justify-center" : "w-full px-3")}
            aria-label={collapsed ? "Expand the sidebar" : "Collapse the sidebar"}
            title={collapsed ? "Expand ( [ )" : "Collapse ( [ )"}
            data-testid="admin-sidebar-toggle"
          >
            {collapsed ? <ChevronsRight className="h-4 w-4" strokeWidth={1.5} /> : <><ChevronsLeft className="h-4 w-4" strokeWidth={1.5} /> Collapse</>}
          </button>
        )}
      </div>
    </div>
  );
}
