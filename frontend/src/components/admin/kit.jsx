// Shared admin building blocks: labels, badges, score bars, tiles, role checks.
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";
import { useAdmin } from "@/components/admin/AdminAuth";
import { CountUp, EASE, Reveal, Sparkline } from "@/components/admin/motion";

export const STAGE_LABELS = {
  lead: "Lead", mql: "MQL", sal: "SAL", sql: "SQL", opportunity: "Opportunity", won: "Won", lost: "Lost", disqualified: "Disqualified",
};
export const STAGE_HELP = {
  lead: "Known contact, not yet qualified",
  mql: "Marketing qualified: hand-raise or score over threshold",
  sal: "Sales accepted: a rep has picked it up",
  sql: "Sales qualified: budget, need and timing confirmed",
  opportunity: "Active deal in the pipeline",
  won: "Closed won", lost: "Closed lost", disqualified: "Not a fit / spam",
};
const STAGE_TONE = {
  lead: "border-line/15 bg-line/5 text-muted-foreground",
  mql: "border-sky-400/40 bg-sky-400/10 text-sky-200",
  sal: "border-indigo-400/40 bg-indigo-400/10 text-indigo-200",
  sql: "border-amber-400/40 bg-amber-400/10 text-amber-200",
  opportunity: "border-orange-400/40 bg-orange-400/10 text-orange-200",
  won: "border-emerald-400/40 bg-emerald-400/10 text-emerald-200",
  lost: "border-line/15 bg-line/5 text-muted-foreground line-through",
  disqualified: "border-line/15 bg-line/5 text-muted-foreground",
};

export const LINE_SHORT = { platform: "Platform", archiving: "Archiving", governance: "Governance & Privacy", ai: "Enterprise AI", ecs: "ECS", services: "Services" };
export const CHANNEL_LABELS = { paid: "Paid", organic_search: "Organic search", social: "Social", email: "Email", referral: "Referral", chat: "Concierge chat", outbound: "Outbound (Radar)", direct: "Direct" };

// Chart series: tokens in markhub.css, checked for colour-blind readers on the sheet and on the stage.
export const SERIES = { leads: "var(--s1)", mqls: "var(--s2)", sqls: "var(--s3)" };

export const selectCls = "h-9 rounded-lg border border-line/20 bg-card px-3 text-sm text-foreground outline-none transition-colors hover:border-line/40 focus:border-teal [@media(pointer:coarse)]:h-11";
export const inputCls = "h-9 rounded-lg border-line/20 bg-card px-3 text-sm hover:border-line/40 focus-visible:ring-2 focus-visible:ring-teal/70 focus-visible:ring-offset-0 [@media(pointer:coarse)]:h-11";

export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" }) : "—");
export const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—");
export const ago = (iso) => {
  if (!iso) return "—";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return fmtDate(iso);
};
export const productName = (slug) => (slug || "").split("-").map((w) => (w === "ai" ? "AI" : w === "sap" ? "SAP" : w === "ecs" ? "ECS" : w === "oebs" ? "OEBS" : w === "eai" ? "EAI" : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");

// Tags carry their tone in the text only: a row of tinted boxes would shout louder than the account's name.
const quiet = (c) => (typeof c === "string" ? c.split(" ").filter((x) => !/^(border|bg)-/.test(x)).join(" ") : c);
export const Badge = ({ className, children, title, testId }) => (
  <span title={title} data-testid={testId} className={cn("inline-flex items-center whitespace-nowrap rounded-md bg-line/[0.07] px-2 text-[13px] leading-[22px]", quiet(className))}>{children}</span>
);

export const StageBadge = ({ stage = "lead" }) => (
  <Badge className={STAGE_TONE[stage] || STAGE_TONE.lead} title={STAGE_HELP[stage]} testId={`stage-${stage}`}>{STAGE_LABELS[stage] || stage}</Badge>
);

export const LineBadge = ({ line }) =>
  line ? <Badge className="border-teal/30 bg-teal/10 text-teal">{LINE_SHORT[line] || line}</Badge> : <span className="text-xs text-muted-foreground">No signal yet</span>;

/** Score as a number plus a bar against the MQL threshold. */
export const ScoreBar = ({ score = 0, threshold = 45 }) => {
  const reduce = useReducedMotion();
  const pct = Math.min(100, (score / Math.max(threshold * 1.6, 1)) * 100);
  const mark = Math.min(100, (threshold / Math.max(threshold * 1.6, 1)) * 100);
  const hot = score >= threshold;
  return (
    <div className="flex min-w-[110px] items-center gap-2" title={`Score ${Math.round(score)} (MQL at ${threshold})`}>
      <span className="w-8 text-right font-mono text-xs tabular-nums text-foreground">{Math.round(score)}</span>
      <span className="relative h-2 flex-1 rounded bg-line/10">
        <motion.span className="absolute inset-0 origin-left rounded" style={{ background: hot ? "var(--bar-hi)" : "var(--s-best)", width: `${pct}%` }}
          initial={reduce ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.6, ease: EASE }} />
        <span className="absolute inset-y-[-3px] w-0.5 bg-foreground/70" style={{ left: `${mark}%` }} />
      </span>
    </div>
  );
};

/** Change against the last period, as a sign and a word-free arrow. */
export const Delta = ({ value, good, title, testId }) => (
  <span title={title} data-testid={testId} className={cn("whitespace-nowrap text-sm tabular-nums", value === 0 || good == null ? "text-muted-foreground" : good ? "text-emerald-300" : "text-red-300")}>
    {value > 0 ? "+" : value < 0 ? "−" : ""}{Math.abs(value)}%
  </span>
);

/** A number with its label: counts up, shows its change, and can carry a trend line. `accent` colours the line. */
export const StatTile = ({ label, value, sub, testId, spark, accent = SERIES.leads, delta }) => (
  <div className="admin-glass admin-lift flex h-full flex-col rounded-2xl p-5" data-testid={testId}>
    <p className="text-sm text-muted-foreground">{label}</p>
    <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
      <CountUp value={value} className="font-display text-[28px] leading-9 text-foreground" />
      {delta != null && delta !== 0 && <Delta value={delta} good={delta > 0} />}
    </div>
    {sub && <p className="text-sm text-muted-foreground">{sub}</p>}
    {spark && <div className="mt-auto pt-3"><Sparkline data={spark} color={accent} height={30} /></div>}
  </div>
);

/** Plain numbers in a row, for the stage or inside a panel. `items`: [{ label, value, after, sub, to, testId }] */
export const Figures = ({ items, className, size = "text-[28px] leading-9" }) => (
  <dl className={cn("grid grid-cols-2 gap-x-6 gap-y-5 sm:flex sm:flex-wrap sm:gap-x-10", className)}>
    {items.filter(Boolean).map((f) => {
      const body = (
        <>
          <dt className="text-sm text-muted-foreground transition-colors group-hover:text-foreground">{f.label}</dt>
          <dd className={cn("font-display !normal-nums", size, f.tone)}><CountUp value={f.value} />{f.after && <span className="ml-2 align-middle tracking-normal">{f.after}</span>}</dd>
          {f.sub && <dd className="text-sm text-muted-foreground">{f.sub}</dd>}
        </>
      );
      return f.to ? <Link key={f.label} to={f.to} className="group min-w-0 rounded-lg" data-testid={f.testId}>{body}</Link> : <div key={f.label} className="min-w-0" data-testid={f.testId}>{body}</div>;
    })}
  </dl>
);

export const Panel = ({ title, sub, action, children, className, testId }) => (
  <Reveal as="section" className={cn("admin-glass min-w-0 rounded-2xl p-5 sm:p-6", className)} data-testid={testId}>
    {(title || action) && <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="font-display text-lg leading-6 text-foreground">{title}</h2>
        {sub && <p className="mt-1 text-sm text-muted-foreground">{sub}</p>}
      </div>
      {action}
    </div>}
    {children}
  </Reveal>
);

/** Horizontal single-series bar list with values; readable as a table too. Bars grow in. */
export const BarList = ({ rows, valueKey, labelKey, color = SERIES.leads, format = (v) => v, testId, linkFor }) => {
  const reduce = useReducedMotion();
  const max = Math.max(1, ...rows.map((r) => r[valueKey] || 0));
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted-foreground">No data in this period yet.</p>;
  return (
    <ul className="space-y-1" data-testid={testId}>
      {rows.map((r, i) => {
        const label = r[labelKey];
        const inner = (
          <span className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto]">
            <span className="truncate text-foreground" title={typeof label === "string" ? label : undefined}>{label}</span>
            <span className="h-3">
              <motion.span className="block h-full origin-left rounded-r" style={{ background: color, width: `${((r[valueKey] || 0) / max) * 100}%` }}
                initial={reduce ? false : { scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={{ once: true }} transition={{ duration: 0.7, ease: EASE, delay: 0.04 * i }} />
            </span>
            <span className="min-w-[2ch] text-right tabular-nums">{format(r[valueKey] || 0, r)}</span>
          </span>
        );
        const to = linkFor?.(r);
        return <li key={label}>{to ? <Link to={to} className="-mx-2 block rounded-lg px-2 py-1 transition-colors hover:bg-line/[0.05]">{inner}</Link> : <span className="block py-1">{inner}</span>}</li>;
      })}
    </ul>
  );
};

// Each action: the roles that do it by default, and the feature whose access level the admin controls
// (Settings > Access). Mirrors the server: "full" on the feature grants the action to anyone, and a role's
// action also needs "edit" on it, so an admin can take it away. The server enforces; this only shapes the UI.
const PERMS = {
  editLeads: [["admin", "sales"], "leads"],
  editRadar: [["admin", "sales"], "radar"],
  editContent: [["admin", "editor"], "content"],
  manage: [["admin"], "settings"],
  comply: [["admin", "compliance"], "compliance"],
  suppress: [["admin", "compliance", "sales"], "compliance"],
  flagInbox: [["admin", "sales"], "inbox"],
  flagChats: [["admin", "sales", "editor"], "sol"],
};
export const LEVEL_RANK = { none: 0, view: 1, edit: 2, full: 3 };
export const levelOf = (user, feature) => (user?.role === "admin" ? "full" : user?.access?.[feature] || (user?.access ? "none" : "view"));
export const canAccess = (user, feature, level = "view") => !!user && LEVEL_RANK[levelOf(user, feature)] >= LEVEL_RANK[level];
export const allowedTo = (user, action) => {
  if (!user) return false;
  const [roles, feature] = PERMS[action] || [[], null];
  if (user.role === "admin") return true;
  if (!user.access) return roles.includes(user.role); // an older server without access levels
  const level = LEVEL_RANK[levelOf(user, feature)];
  return level >= LEVEL_RANK.full || (roles.includes(user.role) && level >= LEVEL_RANK.edit);
};
export const useCan = () => {
  const { user } = useAdmin();
  return (action) => allowedTo(user, action);
};
// Leadership reads Outbound as an overview only, unless an admin gave them more (the access grid).
export const outboundOverviewOnly = (user) => user?.role === "viewer" && !canAccess(user, "outbound", "edit");

// Sol chats: what visitors wrote is for admins and sales; what Sol knows and how well it answers is also for Leadership
// and content editors (the same rules as the server's admin.py and sol_admin.py).
const solAs = (user, roles) => canAccess(user, "sol") && (roles.includes(user.role) || canAccess(user, "sol", "full"));
export const readsChats = (user) => solAs(user, ["admin", "sales"]);
export const readsSol = (user) => solAs(user, ["admin", "sales", "editor", "viewer"]);

// A sales user marked Manager or Executive (Settings > Team > Access): the server's permissions.is_manager.
export const isManagerUser = (user) => user?.role === "sales" && ["manager", "executive"].includes(user?.seniority);

export const ROLE_LABELS = { admin: "Admin", sales: "Sales", editor: "Content editor", viewer: "Leadership", compliance: "Compliance" };

// Re-runs `refresh` every `ms` while this admin tab is visible, and as soon as
// it becomes visible again, so new leads (e.g. from Sol chats) appear without
// reloading. `refresh` should update data silently (no loading state).
export const LIVE_REFRESH_MS = 15000;
export const useLiveRefresh = (refresh, ms = LIVE_REFRESH_MS) => {
  const ref = useRef(refresh);
  ref.current = refresh;
  useEffect(() => {
    const run = () => document.visibilityState === "visible" && Promise.resolve(ref.current()).catch(() => {});
    const id = setInterval(run, ms);
    document.addEventListener("visibilitychange", run);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", run);
    };
  }, [ms]);
};

/** Owner-only settings (Settings > Core controls): the owner, or an admin the owner shared that control with. */
export const hasCore = (user, key) => !!user && (!!user.owner || (user.core_controls || []).includes(key));
export const OWNER_ONLY_NOTE = "Only the MarkHub owner can change this";
