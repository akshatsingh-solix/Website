// MarkHub's own pictures, drawn in SVG so they can animate with transforms and carry direct labels. Each one answers
// the pointer and the keyboard, and shows its final state at once when a person prefers reduced motion.
import { useEffect, useId, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";
import { EASE } from "@/components/admin/motion";

/** The width an element really has, so text in a chart keeps its size on every screen. */
export const useWidth = (initial = 960) => {
  const ref = useRef(null);
  const [w, setW] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => el.clientWidth && setW(el.clientWidth);
    read();
    if (!window.ResizeObserver) return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
};

/** Round steps for an axis from zero: 0, 20, 40 … */
export const ticks = (max, n = 4) => {
  const top = Math.max(1, max);
  const raw = top / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw));
  return Array.from({ length: Math.ceil(top / step) + 1 }, (_, i) => i * step);
};

/** Text that sits in a small dark box beside a mark. */
export const Tip = ({ x, y, width, children }) => (
  <div className="admin-tip pointer-events-none absolute z-20 whitespace-nowrap rounded-lg px-3 py-2 text-[13px] leading-[18px]"
    style={{ left: x, top: y, transform: `translate(${x > width - 180 ? "calc(-100% - 12px)" : "12px"}, -50%)` }}>{children}</div>
);

/**
 * Lines over time with a direct label at each end, a crosshair and a tooltip. `rows`: one object per point;
 * `series`: [{ key, label, color }]; `x(row)` is the point's label.
 */
export const TrendLines = ({ rows = [], series, x, height = 240, format = (v) => Number(v).toLocaleString(), label, testId }) => {
  const [ref, w] = useWidth();
  const reduce = useReducedMotion();
  const id = useId().replace(/:/g, "");
  const [at, setAt] = useState(null);
  if (rows.length < 2) return <p className="py-10 text-center text-sm text-muted-foreground">Nothing to draw for this period yet.</p>;
  const narrow = w < 560;
  const m = { l: 36, r: narrow ? 12 : 104, t: 12, b: 28 };
  const top = ticks(Math.max(1, ...rows.flatMap((r) => series.map((s) => r[s.key] || 0))), 4);
  const max = top[top.length - 1];
  const px = (i) => m.l + (i / (rows.length - 1)) * (w - m.l - m.r);
  const py = (v) => m.t + (1 - (v || 0) / max) * (height - m.t - m.b);
  const every = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor((w - m.l - m.r) / 88))));
  const pick = (e) => {
    const box = ref.current.getBoundingClientRect();
    setAt(Math.max(0, Math.min(rows.length - 1, Math.round(((e.clientX - box.left - m.l) / (w - m.l - m.r)) * (rows.length - 1)))));
  };
  const key = (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (d) { e.preventDefault(); setAt((i) => Math.max(0, Math.min(rows.length - 1, (i ?? rows.length - 1) + d))); }
  };
  // End labels keep a line's height apart, whatever the values.
  const ends = series.map((s) => ({ ...s, v: rows[rows.length - 1][s.key] || 0 })).map((s) => ({ ...s, y: py(s.v) })).sort((a, b) => a.y - b.y);
  ends.forEach((e, i) => { if (i && e.y - ends[i - 1].y < 20) e.y = ends[i - 1].y + 20; });
  const cur = at == null ? null : rows[at];
  return (
    <div ref={ref} className="relative" data-testid={testId}>
      <svg width={w} height={height} className="block max-w-full touch-pan-y overflow-visible" role="img" tabIndex={0} aria-label={`${label}. ${ends.map((e) => `${e.label}, latest ${format(e.v)}`).join(". ")}. Use the arrow keys to read each point.`}
        onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} onKeyDown={key}>
        <defs><clipPath id={id}><motion.rect x={0} y={-10} height={height + 20} width={w} style={{ transformOrigin: "0 0" }} initial={reduce ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 1.1, ease: EASE }} /></clipPath></defs>
        {top.map((t) => (
          <g key={t}><line x1={m.l} x2={w - m.r} y1={py(t)} y2={py(t)} stroke="rgb(var(--line) / 0.12)" /><text x={0} y={py(t) + 4} fontSize="13" fill="hsl(var(--muted-foreground))">{t.toLocaleString()}</text></g>
        ))}
        {rows.map((r, i) => i % every === 0 && <text key={i} x={px(i)} y={height - 6} fontSize="13" textAnchor={i ? "middle" : "start"} fill="hsl(var(--muted-foreground))">{x(r)}</text>)}
        <g clipPath={`url(#${id})`}>
          {series.map((s) => <polyline key={s.key} points={rows.map((r, i) => `${px(i)},${py(r[s.key])}`).join(" ")} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />)}
        </g>
        {cur && <line x1={px(at)} x2={px(at)} y1={m.t} y2={height - m.b} stroke="rgb(var(--line) / 0.5)" />}
        {series.map((s) => {
          const i = at ?? rows.length - 1;
          return <circle key={s.key} cx={px(i)} cy={py(rows[i][s.key])} r="4.5" fill={s.color} stroke="hsl(var(--background))" strokeWidth="2" className={at == null ? "mh-fade" : undefined} style={{ "--i": 18 }} />;
        })}
        {!narrow && ends.map((e) => (
          <text key={e.key} x={w - m.r + 14} y={e.y + 5} fontSize="14" fill="hsl(var(--foreground))" className="mh-fade" style={{ "--i": 18 }}>{e.label} <tspan fontWeight="600">{format(e.v)}</tspan></text>
        ))}
      </svg>
      {narrow && <Key items={series} className="mt-2" />}
      {cur && (
        <Tip x={px(at)} y={height / 2} width={w}>
          <p className="font-medium">{x(cur)}</p>
          {series.map((s) => <p key={s.key} className="flex items-center gap-2"><i className="h-2 w-2 rounded-full" style={{ background: s.color }} />{s.label}<span className="ml-auto pl-4 tabular-nums">{format(cur[s.key] || 0)}</span></p>)}
        </Tip>
      )}
    </div>
  );
};

/** A chart's key. `items`: [{ key?, label, color, value?, shape? }] */
export const Key = ({ items, className }) => (
  <ul className={cn("flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground", className)}>
    {items.map((i) => (
      <li key={i.key || i.label} className="inline-flex items-center gap-2">
        <i className={cn("h-3 w-3 shrink-0", i.shape === "dot" ? "rounded-full" : "rounded-[3px]")} style={{ background: i.color }} />{i.label}
        {i.value != null && <b className="!font-medium tabular-nums text-foreground">{i.value}</b>}
      </li>
    ))}
  </ul>
);
