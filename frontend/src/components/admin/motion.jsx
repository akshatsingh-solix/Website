// Motion primitives for the admin: counting numbers, sparklines, reveal on
// scroll, a sliding segmented control and the live pulse. All of them fall
// back to the final state when the visitor prefers reduced motion.
import { useEffect, useId, useRef, useState } from "react";
import { animate, motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

export const EASE = [0.22, 1, 0.36, 1];

// "1,284" / "42.5%" / "$1.2M" / "64 days" / 17 -> { n, decimals, prefix, suffix }; null when not a plain number.
const parse = (v) => {
  if (typeof v === "number" && Number.isFinite(v)) return { n: v, decimals: Number.isInteger(v) ? 0 : 1, prefix: "", suffix: "" };
  if (typeof v !== "string") return null;
  const m = v.match(/^([^\d-]*)(-?[\d,]+(?:\.(\d+))?)(\s*(?:%|[kKMB]|×|x|days?)?)$/);
  if (!m) return null;
  return { n: Number(m[2].replace(/,/g, "")), decimals: m[3]?.length || 0, prefix: m[1], suffix: m[4] };
};

/** Counts from the last shown value to the new one; non-numbers render as-is. */
export const CountUp = ({ value, duration = 1.1, className }) => {
  const p = parse(value);
  const reduce = useReducedMotion();
  const from = useRef(0);
  const unit = useRef(p?.suffix);
  const [shown, setShown] = useState(p && !reduce ? 0 : p?.n);

  useEffect(() => {
    if (!p) return undefined;
    if (unit.current !== p.suffix) { from.current = 0; unit.current = p.suffix; } // $950k -> $1.2M: count up afresh
    if (reduce) {
      setShown(p.n);
      from.current = p.n;
      return undefined;
    }
    const ctl = animate(from.current, p.n, { duration, ease: EASE, onUpdate: setShown });
    from.current = p.n;
    return () => ctl.stop();
  }, [p?.n, p?.suffix, reduce, duration]); // eslint-disable-line react-hooks/exhaustive-deps

  const text = p
    ? `${p.prefix}${Number(shown || 0).toLocaleString(undefined, { minimumFractionDigits: p.decimals, maximumFractionDigits: p.decimals })}${p.suffix}`
    : value ?? "—";
  return (
    <span className={cn("tabular-nums", className)} aria-label={p ? String(value) : undefined}>
      {text}
    </span>
  );
};

/** Tiny area sparkline that draws itself in. */
export const Sparkline = ({ data = [], color = "var(--s1)", height = 36, className }) => {
  const id = useId().replace(/:/g, "");
  const reduce = useReducedMotion();
  if (data.length < 2) return <div style={{ height }} className={className} />;
  const w = 120;
  const max = Math.max(1, ...data);
  const pts = data.map((v, i) => [(i / (data.length - 1)) * w, height - 3 - (v / max) * (height - 6)]);
  // Smooth with simple midpoint quadratic curves.
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    d += ` Q${x0},${y0} ${(x0 + x1) / 2},${(y0 + y1) / 2}`;
  }
  d += ` T${pts[pts.length - 1][0]},${pts[pts.length - 1][1]}`;
  const area = `${d} L${w},${height} L0,${height} Z`;
  const last = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className={cn("w-full overflow-visible", className)} style={{ height }} aria-hidden="true">
      <defs>
        <linearGradient id={`sg${id}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.16" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <motion.path d={area} fill={`url(#sg${id})`} initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.9, delay: 0.35 }} />
      <motion.path d={d} fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" vectorEffect="non-scaling-stroke"
        initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.2, ease: EASE }} />
      <circle cx={last[0]} cy={last[1]} r="2.4" fill={color} className="admin-spark-dot" />
    </svg>
  );
};

/** Fades and lifts children in once they scroll into view. */
export const Reveal = ({ as = "div", delay = 0, className, children, ...rest }) => {
  const reduce = useReducedMotion();
  const Tag = motion[as] || motion.div;
  return (
    <Tag
      className={className}
      initial={reduce ? false : { opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: 0.5, ease: EASE, delay }}
      {...rest}
    >
      {children}
    </Tag>
  );
};

/** Radio group whose active step slides between options. */
export const Segmented = ({ options, value, onChange, layoutId, label, size = "sm", testIdPrefix }) => (
  <div role="radiogroup" aria-label={label} className="relative inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-[10px] border border-line/15 p-[3px] [scrollbar-width:none]">
    {options.map((o) => {
      const active = o.key === value;
      return (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={active}
          onClick={() => onChange(o.key)}
          data-testid={testIdPrefix ? `${testIdPrefix}-${o.key}` : undefined}
          className={cn(
            "relative shrink-0 whitespace-nowrap rounded-[7px] text-sm transition-colors [@media(pointer:coarse)]:min-h-[40px]",
            size === "sm" ? "h-[30px] px-3" : "h-9 px-4",
            active ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {active && <motion.span layoutId={layoutId} className="absolute inset-0 rounded-[7px] bg-line/[0.11]" transition={{ duration: 0.35, ease: EASE }} />}
          <span className="relative">{o.label}</span>
        </button>
      );
    })}
  </div>
);

/** A page's tabs. `tabs`: [{ key, label, n?, count? }]; the underline slides to the open one. */
export const Tabs = ({ tabs, value, onChange, layoutId, label, className, testIdPrefix }) => {
  const box = useRef(null);
  // On a narrow screen the row scrolls sideways: keep the open tab in view.
  useEffect(() => {
    const row = box.current;
    const on = row?.querySelector("[aria-current=page]");
    if (row && on && row.scrollWidth > row.clientWidth) row.scrollLeft = on.offsetLeft - (row.clientWidth - on.clientWidth) / 2;
  }, [value]);
  return (
    <nav ref={box} aria-label={label} className={cn("relative flex gap-6 overflow-x-auto border-b border-line/15 [scrollbar-width:none]", className)}>
      {tabs.map((t) => {
        const on = t.key === value;
        return (
          <button key={t.key} type="button" onClick={() => onChange(t.key)} aria-current={on ? "page" : undefined} data-testid={testIdPrefix ? `${testIdPrefix}-${t.key}` : undefined}
            className={cn("relative inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap text-[15px] transition-colors", on ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}>
            {t.icon && <t.icon className="h-4 w-4" strokeWidth={1.5} />}
            {t.n && <span className="text-[13px] tabular-nums text-muted-foreground">{t.n}</span>}
            {t.label}
            {t.count > 0 && <span className="rounded-full bg-line/10 px-2 text-[13px] leading-5 tabular-nums">{t.count}</span>}
            {on && <motion.span layoutId={layoutId} className="absolute inset-x-0 -bottom-px h-0.5 bg-foreground" transition={{ duration: 0.35, ease: EASE }} />}
          </button>
        );
      })}
    </nav>
  );
};

/** Dot for anything live. It breathes three times when it appears, then rests. */
export const LiveDot = ({ className, color = "bg-emerald-400" }) => (
  <span className={cn("relative inline-flex h-2 w-2", className)} aria-hidden="true">
    <span className={cn("absolute inset-0 animate-ping rounded-full opacity-60 [animation-fill-mode:forwards] [animation-iteration-count:3] motion-reduce:hidden", color)} />
    <span className={cn("relative inline-flex h-2 w-2 rounded-full", color)} />
  </span>
);

/** A bar that grows to its share. `value` is 0-100. */
export const GrowBar = ({ value = 0, color = "hsl(var(--primary))", delay = 0, className }) => {
  const reduce = useReducedMotion();
  const pct = Math.max(0, Math.min(100, value));
  return (
    <span className={cn("block h-2 overflow-hidden rounded-full bg-line/10", className)} aria-hidden="true">
      <motion.span className="block h-full origin-left rounded-full" style={{ background: color, width: `${pct}%` }} initial={reduce ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.8, ease: EASE, delay }} />
    </span>
  );
};

/** A 0-100 score as a ring that draws itself round, with the number counting up inside. */
export const Ring = ({ value, size = 64, stroke = 6, color = "var(--s3)", label, className, numClassName = "text-base" }) => {
  const reduce = useReducedMotion();
  const known = typeof value === "number";
  return (
    <span className={cn("relative inline-grid shrink-0 place-items-center", className)} style={{ width: size, height: size }} role="img" aria-label={`${label || "Score"}: ${known ? `${value} of 100` : "not known yet"}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={(size - stroke) / 2} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-line/10" />
        {known && value > 0 && <motion.circle cx={size / 2} cy={size / 2} r={(size - stroke) / 2} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: Math.min(100, value) / 100 }} transition={{ duration: 1.1, ease: EASE }} />}
      </svg>
      <CountUp value={known ? value : "?"} className={cn("absolute font-display font-medium", numClassName)} />
    </span>
  );
};

/** One item of a list that arrives one after another. Only the first dozen are staggered, so long lists never lag. */
export const Rise = ({ index = 0, as = "div", className, children, ...rest }) => {
  const reduce = useReducedMotion();
  const Tag = motion[as] || motion.div;
  return (
    <Tag className={className} initial={reduce ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE, delay: Math.min(index, 11) * 0.045 }} {...rest}>
      {children}
    </Tag>
  );
};

/** Share of a goal as a fan of ticks that light up one after another. `value` is 0-1 and may pass 1. */
export const TickGauge = ({ value, label, size = 168, color = "var(--s3)", marker, className }) => {
  const reduce = useReducedMotion();
  const TICKS = 41;
  const share = Math.max(0, value || 0);
  const lit = Math.round(Math.min(1, share) * TICKS);
  const at = marker == null ? -1 : Math.round(Math.min(1, Math.max(0, marker)) * (TICKS - 1));
  const text = `${Math.round(share * 100)}%`;
  return (
    <div className={cn("relative shrink-0", className)} style={{ width: size, height: size * 0.58 }} role="img" aria-label={`${label || "Goal"}: ${text}`}>
      <svg viewBox="0 0 200 116" className="h-full w-full overflow-visible" aria-hidden="true">
        {Array.from({ length: TICKS }, (_, i) => {
          const a = Math.PI * (1 - i / (TICKS - 1));
          const [x, y] = [Math.cos(a), -Math.sin(a)];
          const on = i < lit;
          const here = i === at;
          return (
            <motion.line key={i} x1={100 + x * (here ? 62 : 70)} y1={106 + y * (here ? 62 : 70)} x2={100 + x * 96} y2={106 + y * 96} strokeWidth={here ? 3 : 2.6} strokeLinecap="round"
              stroke={here ? "currentColor" : on ? color : "rgb(var(--line) / 0.14)"}
              initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25, delay: i * 0.018 }} />
          );
        })}
      </svg>
      <div className="absolute inset-x-0 bottom-0 text-center">
        <CountUp value={text} className="font-display text-2xl font-medium" />
        {label && <p className="text-[11px] leading-tight text-muted-foreground">{label}</p>}
      </div>
    </div>
  );
};

/** Months as bars in tall tracks. The latest month is lit; hover or tab to a month for its numbers. `rows`: [{ key, label, value, target }] */
export const MonthBars = ({ rows = [], format = (v) => v, color = "var(--s-best)", valueLabel = "Won", targetLabel = "Target", height = 240, lit, litLabel = "This month so far", testId = "month-bars" }) => {
  const reduce = useReducedMotion();
  const [hot, setHot] = useState(null);
  const top = Math.max(1, ...rows.map((r) => Math.max(r.value || 0, r.target || 0))) * 1.14;
  const share = (v) => `${Math.max(0, ((v || 0) / top) * 100)}%`;
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted-foreground">Nothing to show for these months yet.</p>;
  return (
    <div data-testid={testId}>
      <ol className="flex items-end gap-1 sm:gap-2" onMouseLeave={() => setHot(null)}>
        {rows.map((r, i) => {
          const now = lit ? lit(r) : i === rows.length - 1;
          const open = hot === i;
          return (
            <li key={r.key} className="relative min-w-0 flex-1">
              <button type="button" onMouseEnter={() => setHot(i)} onFocus={() => setHot(i)} onBlur={() => setHot(null)} onClick={() => setHot(i)}
                aria-label={`${r.label}: ${valueLabel} ${format(r.value || 0)}${r.target ? `, ${targetLabel} ${format(r.target)}` : ""}`}
                className="relative block w-full rounded-lg transition-colors hover:bg-line/[0.05]" style={{ height }}>
                {r.value > 0 && <span className="mh-fade absolute inset-x-0 z-10 hidden text-center text-sm tabular-nums lg:block" style={{ bottom: `calc(${share(r.value)} + 6px)`, "--i": 6 + i }}>{format(r.value)}</span>}
                <motion.span className="absolute inset-x-[8%] bottom-0 block rounded" style={{ height: share(r.value), transformOrigin: "bottom", background: now ? "var(--bar-hi)" : color, opacity: hot == null || open || now ? 1 : 0.55 }}
                  initial={reduce ? false : { scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ duration: 0.7, ease: EASE, delay: i * 0.035 }} />
                {r.target > 0 && <span className="absolute inset-x-0 border-t-2 border-dashed border-foreground/40" style={{ bottom: share(r.target) }} />}
              </button>
              <p className={cn("mt-1.5 truncate text-center text-[13px]", now ? "font-medium text-foreground" : "text-muted-foreground")}>{r.label}</p>
              {open && (
                <motion.div initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}
                  className={cn("admin-tip pointer-events-none absolute top-2 z-20 whitespace-nowrap rounded-lg px-3 py-2 text-xs", i < 2 ? "left-0" : i > rows.length - 3 ? "right-0" : "left-1/2 -translate-x-1/2")}>
                  <p className="font-medium">{r.label}</p>
                  <p className="mt-0.5 flex justify-between gap-4"><span className="opacity-70">{valueLabel}</span><span className="tabular-nums">{format(r.value || 0)}</span></p>
                  {r.target > 0 && <p className="flex justify-between gap-4"><span className="opacity-70">{targetLabel}</span><span className="tabular-nums">{format(r.target)}</span></p>}
                </motion.div>
              )}
            </li>
          );
        })}
      </ol>
      <p className="mt-4 flex flex-wrap gap-6 text-sm text-muted-foreground">
        <span className="flex items-center gap-1.5"><i className="h-3 w-3 rounded-[3px]" style={{ background: color }} />{valueLabel}</span>
        <span className="flex items-center gap-1.5"><i className="h-3 w-3 rounded-[3px] bg-[var(--bar-hi)]" />{litLabel}</span>
        {rows.some((r) => r.target > 0) && <span className="flex items-center gap-1.5"><i className="w-4 border-t-2 border-dashed border-foreground/40" />{targetLabel}</span>}
      </p>
    </div>
  );
};

/** Round tick box that fills and draws its check. */
export const DoneCheck = ({ done, onClick, label }) => {
  const reduce = useReducedMotion();
  return (
    <button type="button" role="checkbox" aria-checked={!!done} aria-label={label} onClick={onClick}
      className={cn("grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border-2 transition-colors duration-200", done ? "border-teal bg-teal" : "border-line/30 hover:border-teal")}>
      {done && (
        <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" aria-hidden="true">
          <motion.path d="M2 6.4 4.8 9 10 3.2" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.25, ease: EASE }} />
        </svg>
      )}
    </button>
  );
};
