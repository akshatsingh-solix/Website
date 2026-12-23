// Shared admin pieces for the CRM and the rest of MarkHub: stage stepper, KPI card with delta and
// sparkline, quota pace bar, undo toast, avatar stack, confidence chip and empty state.
// They use the same glass panels, tokens and motion as kit.jsx, and read in both the day and night theme
// (the light-theme colour overrides for the *-200/300 text classes live in index.css).
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { Check, Inbox } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { SERIES } from "@/components/admin/kit";
import { CountUp, EASE, Sparkline } from "@/components/admin/motion";

const pctText = (p) => (p == null ? "" : `${Math.round(p <= 1 ? p * 100 : p)}%`);
const usd = (v) => {
  const n = Number(v) || 0;
  const a = Math.abs(n);
  if (a >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `$${Math.round(n / 1e3)}k`;
  return `$${Math.round(n)}`;
};

// --- StageStepper ---------------------------------------------------------------------------------------------------

/**
 * Clickable stage stepper. `stages`: [{ key, label, pct (0..1 or 0..100), group: open|won|lost|no_opp, note?, slow? }]
 * (`note` is a short line such as the date the deal entered the stage; `slow` shows it amber).
 * Open stages are the steps; won and lost/no-opp stages show as two end buttons. `onSelect(key)` is called
 * when a stage is clicked (leave it out for a read-only stepper).
 */
export const StageStepper = ({ stages = [], current, onSelect, disabled, className, testId = "stage-stepper" }) => {
  const reduce = useReducedMotion();
  const open = stages.filter((s) => (s.group || "open") === "open");
  const ends = stages.filter((s) => s.group && s.group !== "open");
  const at = open.findIndex((s) => s.key === current);
  const cur = stages.find((s) => s.key === current);
  const closed = cur && cur.group && cur.group !== "open";
  const click = (s) => !disabled && onSelect && s.key !== current && onSelect(s.key);
  // On a narrow screen the track scrolls sideways: bring the current stage into view rather than the first one.
  const track = useRef(null);
  useEffect(() => {
    const ol = track.current;
    const here = ol?.querySelector('[aria-current="step"]');
    if (ol && here && ol.scrollWidth > ol.clientWidth) {
      ol.scrollLeft += here.getBoundingClientRect().left - ol.getBoundingClientRect().left - (ol.clientWidth - here.clientWidth) / 2;
    }
  }, [current]);
  return (
    <div className={cn("flex flex-wrap items-stretch gap-2", className)} data-testid={testId}>
      <ol ref={track} className="flex min-w-0 flex-1 items-stretch overflow-x-auto rounded-xl border border-line/10 bg-line/[0.03] p-1 [scrollbar-width:none]" aria-label="Stages">
        {open.map((s, i) => {
          const done = !closed && at >= 0 && i < at;
          const here = s.key === current;
          const reached = closed ? cur.group === "won" : at >= 0 && i <= at;
          return (
            <li key={s.key} className="relative min-w-[96px] flex-1">
              <button
                type="button"
                onClick={() => click(s)}
                disabled={disabled || !onSelect}
                aria-current={here ? "step" : undefined}
                title={s.pct != null ? `${s.label}: ${pctText(s.pct)} of the value is weighted` : s.label}
                data-testid={`${testId}-${s.key}`}
                className={cn(
                  "relative flex w-full flex-col items-start rounded-lg px-3 py-2 text-left transition-colors",
                  onSelect && !disabled ? "hover:bg-line/[0.06]" : "cursor-default",
                  here ? "text-foreground" : reached ? "text-foreground/90" : "text-muted-foreground",
                )}
              >
                {here && (
                  <motion.span layoutId={reduce ? undefined : `${testId}-here`} className="absolute inset-0 rounded-lg border border-teal/40 bg-teal/10" transition={{ type: "spring", stiffness: 420, damping: 36 }} />
                )}
                <span className="relative flex w-full min-w-0 items-center gap-1.5 text-xs font-medium">
                  <span className={cn("grid h-4 w-4 shrink-0 place-items-center rounded-full border text-[9px]",
                    done || (closed && cur.group === "won") ? "border-teal bg-teal text-white" : here ? "border-teal text-teal" : "border-line/20")}>
                    {done || (closed && cur.group === "won") ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : i + 1}
                  </span>
                  <span className="min-w-0 truncate">{s.label}</span>
                </span>
                {s.pct != null && <span className="relative mt-0.5 pl-[22px] font-mono text-[10px] tabular-nums text-muted-foreground">{pctText(s.pct)}</span>}
                {s.note && <span className={cn("relative block max-w-full truncate pl-[22px] text-[10px]", s.slow ? "text-amber-300" : "text-muted-foreground")} title={s.slow ? "Took longer than usual in this stage" : undefined}>{s.note}</span>}
              </button>
            </li>
          );
        })}
      </ol>
      {ends.length > 0 && (
        <div className="flex items-stretch gap-1.5">
          {ends.map((s) => {
            const here = s.key === current;
            const won = s.group === "won";
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => click(s)}
                disabled={disabled || !onSelect}
                aria-pressed={here}
                data-testid={`${testId}-${s.key}`}
                className={cn(
                  "rounded-xl border px-3 text-xs font-medium transition-colors",
                  here
                    ? won ? "border-emerald-400/50 bg-emerald-400/15 text-emerald-300" : "border-red-400/40 bg-red-400/10 text-red-300"
                    : "border-line/10 text-muted-foreground",
                  onSelect && !disabled && !here && (won ? "hover:border-emerald-400/40 hover:text-emerald-300" : "hover:border-red-400/40 hover:text-red-300"),
                )}
              >
                {s.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

// --- KpiCard --------------------------------------------------------------------------------------------------------

/**
 * KPI card: a counting value, its change against the comparison period and an optional sparkline.
 * `delta` is a percent change (e.g. 12.5 or -4); `invert` when a fall is good (cycle time, slipped deals).
 * `hero` fills the card with colour: one per row, for the number that matters most.
 * `deltaLabel` says what the change is against ("vs last quarter").
 */
export const KpiCard = ({ label, value, sub, delta, deltaLabel, invert, spark, accent = SERIES.leads, icon: Icon, onClick, to, testId, className, hero }) => {
  const good = delta == null ? null : invert ? delta < 0 : delta > 0;
  const body = (
    <>
      <span className="admin-tile-glow" style={{ background: accent }} aria-hidden="true" />
      <div className="relative flex items-start justify-between gap-2">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">{label}</p>
        {Icon && (
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-line/10 bg-line/5" style={{ color: accent }}>
            <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
          </span>
        )}
      </div>
      <div className="relative mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <CountUp value={value} className="font-display text-3xl font-medium tracking-tight text-foreground" />
        {delta != null && Number.isFinite(delta) && (
          <span
            className={cn("rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums",
              delta === 0 ? "bg-line/5 text-muted-foreground" : good ? "bg-emerald-400/10 text-emerald-300" : "bg-red-400/10 text-red-300")}
            title={deltaLabel}
            data-testid={testId ? `${testId}-delta` : undefined}
          >
            {delta > 0 ? "▲" : delta < 0 ? "▼" : "•"} {Math.abs(Math.round(delta * 10) / 10)}%
          </span>
        )}
      </div>
      {(sub || deltaLabel) && <p className="relative mt-1 text-xs text-muted-foreground">{sub}{sub && deltaLabel ? " · " : ""}{deltaLabel}</p>}
      {spark && spark.length > 1 && <Sparkline data={spark} color={hero ? "#ffffff" : accent} height={30} className="relative mt-3" />}
    </>
  );
  const cls = cn(hero && "admin-hero", "spot admin-glass admin-lift relative block h-full overflow-hidden rounded-2xl p-5 text-left", className);
  if (to) return <Link to={to} className={cls} data-testid={testId}>{body}</Link>;
  if (onClick) return <button type="button" onClick={onClick} className={cn(cls, "w-full")} data-testid={testId}>{body}</button>;
  return <div className={cls} data-testid={testId}>{body}</div>;
};

// --- PaceBar --------------------------------------------------------------------------------------------------------

const PACE_TONE = { won: SERIES.sqls, commit: SERIES.leads, best: "#8b7cf6" };

/**
 * Quota pace: won, then commit, then best case stacked against the target, with a marker where the team
 * should be by now (`pace`, 0..1 = share of the period gone) and the gap left to target.
 */
export const PaceBar = ({ target = 0, won = 0, commit = 0, best = 0, pace, format = usd, label = "Quota", className, testId = "pace-bar" }) => {
  const reduce = useReducedMotion();
  const top = Math.max(target || 0, won + commit + best, 1);
  const w = (v) => `${Math.max(0, (v / top) * 100)}%`;
  const gap = Math.max(0, (target || 0) - won);
  const expected = pace != null && target ? target * Math.min(1, Math.max(0, pace)) : null;
  const ahead = expected != null ? won >= expected : null;
  const parts = [
    { key: "won", v: won, label: "Won" },
    { key: "commit", v: commit, label: "Commit" },
    { key: "best", v: best, label: "Best case" },
  ];
  return (
    <div className={cn("w-full", className)} data-testid={testId}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
        <span className="text-muted-foreground">
          {label} <span className="font-mono tabular-nums text-foreground">{format(target)}</span>
          {target > 0 && <span> · {Math.round((won / target) * 100)}% won</span>}
        </span>
        {expected != null && (
          <span className={cn("font-medium", ahead ? "text-emerald-300" : "text-amber-300")} data-testid={`${testId}-status`}>
            {ahead ? `Ahead of pace by ${format(won - expected)}` : `Behind pace by ${format(expected - won)}`}
          </span>
        )}
      </div>
      <div className="relative mt-2 h-3 rounded-full bg-line/[0.07]" role="img"
        aria-label={`${label} ${format(target)}: won ${format(won)}, commit ${format(commit)}, best case ${format(best)}, gap ${format(gap)}`}>
        <div className="absolute inset-0 flex overflow-hidden rounded-full">
          {parts.map((p, i) => (
            <motion.span
              key={p.key}
              className="h-full"
              style={{ background: PACE_TONE[p.key], opacity: p.key === "won" ? 1 : p.key === "commit" ? 0.75 : 0.45 }}
              initial={reduce ? false : { width: 0 }}
              animate={{ width: w(p.v) }}
              transition={{ duration: 0.9, ease: EASE, delay: 0.08 * i }}
            />
          ))}
        </div>
        {target > 0 && top > target && <span className="absolute inset-y-[-3px] w-px bg-foreground/40" style={{ left: w(target) }} title={`Target ${format(target)}`} />}
        {expected != null && (
          <span className="absolute inset-y-[-5px] w-0.5 rounded-full bg-foreground" style={{ left: w(expected) }} title={`Where we should be by now: ${format(expected)}`} data-testid={`${testId}-marker`} />
        )}
      </div>
      <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        {parts.map((p) => (
          <div key={p.key} className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: PACE_TONE[p.key], opacity: p.key === "won" ? 1 : p.key === "commit" ? 0.75 : 0.45 }} aria-hidden="true" />
            <dt>{p.label}</dt><dd className="font-mono tabular-nums text-foreground">{format(p.v)}</dd>
          </div>
        ))}
        <div className="flex items-center gap-1.5"><dt>Gap</dt><dd className="font-mono tabular-nums text-foreground">{format(gap)}</dd></div>
      </dl>
    </div>
  );
};

// --- Undo toast -----------------------------------------------------------------------------------------------------

/**
 * A toast with an Undo button. `onUndo` runs when it is pressed (it may return a promise; a failure shows an
 * error toast). Returns the toast id. Use for optimistic moves: apply first, then offer the way back.
 */
export const undoToast = (message, { onUndo, description, duration = 8000, undoneMessage = "Undone" } = {}) =>
  toast.success(message, {
    description,
    duration,
    action: onUndo
      ? {
          label: "Undo",
          onClick: () => {
            Promise.resolve()
              .then(onUndo)
              .then(() => undoneMessage && toast.message(undoneMessage))
              .catch((e) => toast.error(e?.response?.data?.detail && typeof e.response.data.detail === "string" ? e.response.data.detail : "Could not undo that."));
          },
        }
      : undefined,
  });

/**
 * Optimistic change with undo: `apply()` updates the screen at once, `commit()` saves it, `revert()` puts the
 * screen back. If saving fails the screen is reverted and the error shown; if it works an Undo toast is shown,
 * whose button runs `undo()` (or `revert()` when there's nothing to save to undo).
 */
export const withUndo = async ({ apply, commit, revert, undo, message, description, formatError }) => {
  apply?.();
  try {
    const res = await commit?.();
    undoToast(typeof message === "function" ? message(res) : message, {
      description: typeof description === "function" ? description(res) : description,
      onUndo: async () => {
        revert?.();
        if (undo) await undo(res);
      },
    });
    return res;
  } catch (e) {
    revert?.();
    toast.error(formatError ? formatError(e) : "Could not save that change.");
    throw e;
  }
};

// --- AvatarStack ----------------------------------------------------------------------------------------------------

const AVATAR_TONES = ["#3987e5", "#d95926", "#199e70", "#8b7cf6", "#c2410c", "#0e7490", "#be185d", "#4d7c0f"];
const hash = (s) => [...String(s || "")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
export const initials = (name, email) => {
  const src = (name || email || "?").replace(/@.*/, "").replace(/[._-]+/g, " ").trim();
  const parts = src.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
};

/** One round avatar with initials; `selected` rings it. */
export const Avatar = ({ name, email, size = 28, selected, className, title }) => (
  <span
    className={cn("relative inline-grid shrink-0 place-items-center rounded-full border-2 border-background font-medium text-white", selected && "ring-2 ring-teal ring-offset-1 ring-offset-background", className)}
    style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.38)), background: AVATAR_TONES[hash(email || name) % AVATAR_TONES.length] }}
    title={title ?? (name && email ? `${name} (${email})` : name || email)}
    aria-label={name || email}
  >
    {initials(name, email)}
  </span>
);

/**
 * Overlapping avatars for owners or contacts. `people`: [{ name, email }]. With `onSelect(person)` each avatar
 * is a filter button (`selected`: a set or array of emails that are on).
 */
export const AvatarStack = ({ people = [], max = 5, size = 28, onSelect, selected, className, testId = "avatar-stack" }) => {
  const on = new Set(selected ? [...selected] : []);
  const shown = people.slice(0, max);
  const more = people.length - shown.length;
  return (
    <div className={cn("flex items-center", className)} data-testid={testId}>
      {shown.map((p, i) => {
        const key = p.email || p.name || i;
        const a = <Avatar name={p.name} email={p.email} size={size} selected={on.has(p.email)} />;
        return (
          <span key={key} className={cn(i > 0 && "-ml-2", "transition-transform hover:z-10 hover:-translate-y-0.5")}>
            {onSelect ? (
              <button type="button" onClick={() => onSelect(p)} aria-pressed={on.has(p.email)} className="rounded-full" data-testid={`${testId}-${p.email || i}`}>{a}</button>
            ) : a}
          </span>
        );
      })}
      {more > 0 && (
        <span className="-ml-2 inline-grid place-items-center rounded-full border-2 border-background bg-line/10 font-mono text-muted-foreground"
          style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.34)) }} title={people.slice(max).map((p) => p.name || p.email).join(", ")}>
          +{more}
        </span>
      )}
    </div>
  );
};

// --- Chip -----------------------------------------------------------------------------------------------------------

const CHIP_TONE = {
  neutral: "border-line/15 bg-line/5 text-foreground",
  blue: "border-sky-400/40 bg-sky-400/10 text-sky-200",
  green: "border-emerald-400/40 bg-emerald-400/10 text-emerald-200",
  amber: "border-amber-400/40 bg-amber-400/10 text-amber-200",
  red: "border-red-400/40 bg-red-400/10 text-red-200",
  violet: "border-violet-400/40 bg-violet-400/10 text-violet-200",
};
// Who made a link or a tag: Digiprise, a person, or MarkHub's matching (with its confidence).
const ORIGIN_LABEL = { digiprise: "Digiprise", manual: "you", auto: "auto", inferred: "suggested", import: "import" };
export const confidenceTone = (c) => (c == null ? "neutral" : c >= 0.9 ? "green" : c >= 0.7 ? "amber" : "red");

/**
 * A small pill for a link or a tag. `confidence` (0..1) adds a percent and colours it (green ≥ 90%,
 * amber ≥ 70%, red below); `origin` adds a "linked by" note. `onClick` makes it a button, `onRemove` adds ×.
 */
export const Chip = ({ children, tone, confidence, origin, title, onClick, onRemove, icon: Icon, className, testId }) => {
  const t = tone || (confidence != null ? confidenceTone(confidence) : "neutral");
  const by = origin ? ORIGIN_LABEL[origin] || origin : null;
  const tip = title || [by && `Linked by ${by}`, confidence != null && `${Math.round(confidence * 100)}% sure`].filter(Boolean).join(" · ") || undefined;
  const inner = (
    <>
      {Icon && <Icon className="h-3 w-3 shrink-0" strokeWidth={2} />}
      <span className="truncate">{children}</span>
      {(by || confidence != null) && (
        <span className="shrink-0 font-mono text-[10px] opacity-75">
          {[by, confidence != null && `${Math.round(confidence * 100)}%`].filter(Boolean).join(" ")}
        </span>
      )}
    </>
  );
  const cls = cn("inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs", CHIP_TONE[t] || CHIP_TONE.neutral, className);
  return (
    <span className={cls} title={tip} data-testid={testId}>
      {onClick ? <button type="button" onClick={onClick} className="inline-flex min-w-0 items-center gap-1.5 hover:underline">{inner}</button> : inner}
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label="Remove" className="-mr-1 ml-0.5 grid h-4 w-4 place-items-center rounded-full opacity-70 hover:bg-line/10 hover:opacity-100">×</button>
      )}
    </span>
  );
};

// --- EmptyState -----------------------------------------------------------------------------------------------------

/**
 * What to show when a list or page has nothing yet: what it is, why it's empty, and the one thing to do.
 * `action`: { label, to } for a link or { label, onClick } for a button.
 */
export const EmptyState = ({ icon: Icon = Inbox, title, body, action, compact, className, testId = "empty-state" }) => (
  <div className={cn("mx-auto flex max-w-md flex-col items-center text-center", compact ? "py-6" : "py-16", className)} data-testid={testId}>
    <span className={cn("grid place-items-center rounded-2xl border border-line/10 bg-line/[0.04] text-muted-foreground", compact ? "h-10 w-10" : "h-14 w-14")}>
      <Icon className={compact ? "h-5 w-5" : "h-6 w-6"} strokeWidth={1.5} />
    </span>
    {title && <p className={cn("mt-4 font-display text-foreground", compact ? "text-sm" : "text-lg")}>{title}</p>}
    {body && <p className="mt-1.5 text-sm text-muted-foreground">{body}</p>}
    {action && (
      action.to ? (
        <Button asChild size="sm" variant="outline" className="mt-4"><Link to={action.to}>{action.label}</Link></Button>
      ) : (
        <Button size="sm" variant="outline" className="mt-4" onClick={action.onClick}>{action.label}</Button>
      )
    )}
  </div>
);
