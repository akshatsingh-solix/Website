// MarkHub's left-hand navigation. Sections are grouped by the journey (Pipeline · EchoLocate, then Inbound,
// Content & web, Workspace); the active section opens its sub-links straight into the tab where work happens,
// with a count wherever something is waiting on a person.
//
// Desktop: a sticky rail that collapses to icons (remembered per browser). Below lg the same contents open in a
// sheet from the hamburger in the top bar.
import { Link, NavLink, useLocation } from "react-router-dom";
import { LayoutGroup, motion } from "framer-motion";
import { ChevronsLeft, ChevronsRight, LogOut } from "lucide-react";
import { cn } from "@/lib/utils";
import { MarkHubLockup, MarkHubMark } from "@/components/admin/MarkHubBrand";
import { ROLE_LABELS } from "@/components/admin/kit";
import { badgeCount, childActive, childHref, isActive } from "@/components/admin/nav";

const initials = (user) => {
  const src = (user?.name || user?.email || "?").trim();
  const parts = src.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
};

const Count = ({ n, tone = "primary", dot = false }) =>
  n > 0 ? (
    dot ? (
      <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary ring-2 ring-background" aria-hidden="true" />
    ) : (
      <span className={cn("ml-auto min-w-[20px] rounded-full px-1.5 py-px text-center font-mono text-[10px] tabular-nums",
        tone === "primary" ? "bg-primary/90 text-white" : "bg-line/10 text-muted-foreground")}>{n > 99 ? "99+" : n}</span>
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
          "group relative flex h-9 items-center gap-2.5 rounded-xl text-sm transition-colors",
          collapsed ? "w-10 justify-center" : "px-2.5",
          active ? "text-foreground" : "text-muted-foreground hover:bg-line/[0.05] hover:text-foreground",
        )}
      >
        {active && (
          <motion.span layoutId="admin-side-pill" className="absolute inset-0 rounded-xl border border-line/10 bg-line/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
            transition={{ type: "spring", stiffness: 380, damping: 32 }} />
        )}
        {active && <span className="absolute -left-3 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-primary" aria-hidden="true" />}
        <item.icon className={cn("relative h-4 w-4 shrink-0", active && "text-primary")} strokeWidth={1.6} />
        {!collapsed && <span className="relative truncate">{item.label}</span>}
        {!collapsed && item.stage && !n && <span className="relative ml-auto rounded border border-line/10 px-1 font-mono text-[9px] tracking-wider text-muted-foreground/60" title={`Journey stage ${item.stage}`}>stage {item.stage}</span>}
        {!collapsed && <span className="relative ml-auto flex"><Count n={n} /></span>}
        {collapsed && <Count n={n} dot />}
      </NavLink>
      {open && (
        <ul className="relative mb-1 ml-[18px] mt-1 space-y-0.5 border-l border-line/10 pl-3" data-testid={`admin-subnav-${item.testId}`}>
          {item.children.map((c) => {
            const on = childActive(pathname, search, item, c);
            const cn_ = c.badge ? badges?.[c.badge] || 0 : 0;
            return (
              <li key={c.label}>
                <Link
                  to={childHref(item, c)}
                  onClick={onNavigate}
                  aria-current={on ? "page" : undefined}
                  className={cn("relative flex h-7 items-center gap-2 rounded-lg px-2 text-[13px] transition-colors",
                    on ? "bg-line/[0.06] text-foreground" : "text-muted-foreground hover:text-foreground")}
                >
                  {on && <span className="absolute -left-[13px] top-1/2 h-3.5 w-px -translate-y-1/2 bg-primary" aria-hidden="true" />}
                  {c.stage && <span className={cn("grid h-4 w-4 shrink-0 place-items-center rounded-full border font-mono text-[9px]", on ? "border-primary/60 text-primary-ink" : "border-line/15 text-muted-foreground/80")}>{c.stage}</span>}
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

export function SidebarContents({ nav, badges, user, collapsed = false, onToggle, onNavigate, logout }) {
  return (
    <div className="flex h-full flex-col">
      <div className={cn("flex h-16 shrink-0 items-center", collapsed ? "justify-center" : "px-5")}>
        <Link to="/admin" onClick={onNavigate} aria-label="MarkHub for Solix: admin home" className="flex items-center">
          {collapsed ? <MarkHubMark className="h-8 w-8" /> : <MarkHubLockup compact className="[&_.font-markhub]:text-[22px]" />}
        </Link>
      </div>

      <LayoutGroup id="admin-side">
        <nav className={cn("min-h-0 flex-1 overflow-y-auto pb-4 [scrollbar-width:thin]", collapsed ? "px-4" : "px-4")} aria-label="Admin sections">
          {nav.map((g, gi) => (
            <div key={g.key} className={cn(gi > 0 && "mt-5")}>
              {g.label && (collapsed
                ? <div className="mx-auto mb-2 h-px w-6 bg-line/10" aria-hidden="true" />
                : <p className="mb-1.5 px-2.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">{g.label}</p>)}
              <ul className={cn("space-y-0.5", collapsed && "flex flex-col items-center")}>
                {g.items.map((item) => <Item key={item.to} item={item} collapsed={collapsed} badges={badges} onNavigate={onNavigate} />)}
              </ul>
            </div>
          ))}
        </nav>
      </LayoutGroup>

      <div className={cn("shrink-0 border-t border-line/[0.06] p-3", collapsed && "flex flex-col items-center gap-2")}>
        <div className={cn("flex items-center gap-2 rounded-xl", !collapsed && "p-1.5")}>
          <span className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#0088cf] to-[#ee2424] p-[1.5px]" title={user?.email}>
            <span className="grid h-full w-full place-items-center rounded-full bg-background font-display text-[10px] font-semibold">{initials(user)}</span>
          </span>
          {!collapsed && (
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate font-mono text-[11px] text-foreground/90" data-testid="admin-user-email">{user?.email}</span>
              <span className="block text-[10px] uppercase tracking-[0.14em] text-muted-foreground/80">{ROLE_LABELS[user?.role] || user?.role}</span>
            </span>
          )}
          {!collapsed && (
            <button type="button" onClick={logout} className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-line/10 hover:text-foreground" aria-label="Sign out" data-testid="admin-logout-button">
              <LogOut className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        {collapsed && (
          <button type="button" onClick={logout} className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-line/10 hover:text-foreground" aria-label="Sign out" title="Sign out">
            <LogOut className="h-3.5 w-3.5" />
          </button>
        )}
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            className={cn("mt-1 flex h-8 items-center gap-2 rounded-lg text-xs text-muted-foreground transition-colors hover:bg-line/[0.05] hover:text-foreground", collapsed ? "w-8 justify-center" : "w-full px-2.5")}
            aria-label={collapsed ? "Expand the sidebar" : "Collapse the sidebar"}
            title={collapsed ? "Expand ( [ )" : "Collapse ( [ )"}
            data-testid="admin-sidebar-toggle"
          >
            {collapsed ? <ChevronsRight className="h-4 w-4" /> : <><ChevronsLeft className="h-4 w-4" /> Collapse</>}
          </button>
        )}
      </div>
    </div>
  );
}
