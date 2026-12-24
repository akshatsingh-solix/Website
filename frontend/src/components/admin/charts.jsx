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

/**
 * Every lead as a dot, stacked over its score, with the line where a lead becomes an MQL. `scores`: [{ score, n }].
 * When there are more leads than room, one dot stands for several (it says so). Choosing a column calls `onPick(score)`.
 */
export const ScoreDots = ({ scores = [], threshold, from, onPick, testId }) => {
  const [ref, w] = useWidth();
  const [at, setAt] = useState(null);
  const rows = 9;
  const step = 12;
  const base = 34 + rows * step;
  const max = Math.max(100, ...scores.map((s) => s.score));
  const per = Math.max(1, Math.ceil(((max + 1) * step) / Math.max(200, w - 12))); // scores in one column
  const n = Math.ceil((max + 1) / per);
  const colW = w / n;
  const cols = Array.from({ length: n }, (_, i) => ({ from: i * per, to: i * per + per - 1, n: 0 }));
  scores.forEach((s) => { cols[Math.min(n - 1, Math.floor(Math.max(0, s.score) / per))].n += s.n; });
  const each = Math.max(1, Math.ceil(Math.max(0, ...cols.map((c) => c.n)) / rows));
  const lineX = (threshold / per) * colW;
  const above = scores.reduce((t, s) => t + (s.score >= threshold ? s.n : 0), 0);
  const total = scores.reduce((t, s) => t + s.n, 0);
  const right = lineX > w - 150;
  const cur = at == null ? null : cols[at];
  return (
    <div ref={ref} className="relative" data-testid={testId}>
      <svg width={w} height={base + 30} className="block max-w-full overflow-visible" role="img" aria-label={`${total} leads by score. ${above} are at ${threshold} or above, where a lead becomes an MQL.`}
        onPointerLeave={() => setAt(null)}>
        {cols.map((c, i) => c.n > 0 && (
          <g key={c.from} onPointerEnter={() => setAt(i)} onClick={() => onPick?.(c.from)} className={onPick ? "cursor-pointer" : undefined}
            opacity={from != null && c.to < from ? 0.3 : at != null && at !== i ? 0.55 : 1} style={{ transition: "opacity .2s" }}>
            <rect x={i * colW} width={colW} y={20} height={base - 14} fill="transparent" />
            {Array.from({ length: Math.ceil(c.n / each) }, (_, k) => (
              <circle key={k} cx={(i + 0.5) * colW} cy={base - 8 - k * step} r={Math.min(5, colW / 2 - 0.5)} className="mh-pop"
                style={{ "--i": i * 0.35 + k * 0.8, transformBox: "fill-box", transformOrigin: "center" }} fill={c.from >= threshold ? "var(--bar-hi)" : "var(--s1)"} />
            ))}
          </g>
        ))}
        <line x1="0" x2={w} y1={base} y2={base} stroke="rgb(var(--line) / 0.25)" />
        <line className="mh-grow-y" x1={lineX} x2={lineX} y1="4" y2={base} stroke="hsl(var(--foreground))" strokeWidth="1.5" />
        <text x={lineX + (right ? -8 : 8)} y="14" textAnchor={right ? "end" : "start"} fontSize="14" fill="hsl(var(--foreground))">MQL at {threshold}</text>
        <text x={lineX + (right ? -8 : 8)} y="31" textAnchor={right ? "end" : "start"} fontSize="13" fill="hsl(var(--muted-foreground))">{above.toLocaleString()} at or above</text>
        {ticks(max, w < 560 ? 3 : 5).filter((t) => t <= max).map((t) => <text key={t} x={Math.min(w, (t / per) * colW)} y={base + 20} fontSize="13" textAnchor={t === 0 ? "start" : t >= max * 0.97 ? "end" : "middle"} fill="hsl(var(--muted-foreground))">{t === 0 ? "Score 0" : t}</text>)}
      </svg>
      {each > 1 && <p className="mt-1 text-[13px] text-muted-foreground">Each dot is up to {each} leads</p>}
      {cur && <Tip x={(at + 0.5) * colW} y={base - 40} width={w}><p className="font-medium">{per > 1 ? `Score ${cur.from} to ${cur.to}` : `Score ${cur.from}`}</p><p>{cur.n.toLocaleString()} lead{cur.n === 1 ? "" : "s"}</p></Tip>}
    </div>
  );
};

const smooth = (list, sign, mid) => list.map(([x, h], i) => {
  const y = (mid + (sign * h) / 2).toFixed(1);
  if (!i) return `${x.toFixed(1)} ${y}`;
  const [px, ph] = list[i - 1];
  const m = ((px + x) / 2).toFixed(1);
  return `C${m} ${(mid + (sign * ph) / 2).toFixed(1)} ${m} ${y} ${x.toFixed(1)} ${y}`;
}).join(" ");

/**
 * Value flowing through the stages: the outer band is the full value at each stage, the bright band inside it is the
 * weighted value, both on one scale. `stages`: [{ key, label, value, weighted, count, note }]. It moves when a deal moves.
 */
export const StageRiver = ({ stages, format, onSelect, highlight, testId }) => {
  const [ref, real] = useWidth(1144);
  const reduce = useReducedMotion();
  const id = useId().replace(/:/g, "");
  const w = Math.max(real, stages.length * 112);
  const col = w / Math.max(1, stages.length);
  const maxH = 96;
  const mid = 56 + maxH / 2;
  const height = 56 + maxH + 58;
  const max = Math.max(1, ...stages.map((s) => s.value));
  const shape = (k) => {
    const hs = stages.map((s) => Math.max(2, ((s[k] || 0) / max) * maxH));
    const pts = [[0, hs[0]], ...hs.flatMap((h, i) => [[col * i + col * 0.3, h], [col * i + col * 0.7, h]]), [w, hs[hs.length - 1]]];
    return `M${smooth(pts, -1, mid)}L${smooth([...pts].reverse(), 1, mid)}Z`;
  };
  const move = { duration: reduce ? 0 : 0.6, ease: EASE };
  return (
    <div ref={ref} className="overflow-x-auto [scrollbar-width:none]" data-testid={testId}>
      <svg width={w} height={height} className="block" role="img" aria-label={stages.map((s) => `${s.label}: ${s.count} deals, ${format(s.value)}, ${format(s.weighted)} weighted`).join(". ")}>
        <defs><clipPath id={id}><motion.rect y="0" height={height} x="0" width={w} style={{ transformOrigin: "0 0" }} initial={reduce ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 1, ease: EASE }} /></clipPath></defs>
        {stages.map((s, i) => highlight === s.key && <rect key={s.key} x={i * col} y="0" width={col} height={height} rx="12" fill="rgb(var(--line) / 0.08)" />)}
        {stages.map((s, i) => i > 0 && <line key={s.key} x1={i * col} x2={i * col} y1="0" y2={height} stroke="rgb(var(--line) / 0.16)" />)}
        <g clipPath={`url(#${id})`}>
          <motion.path initial={false} animate={{ d: shape("value") }} transition={move} fill="var(--s-best)" />
          <motion.path initial={false} animate={{ d: shape("weighted") }} transition={move} fill="var(--bar-hi)" />
        </g>
        {stages.map((s, i) => (
          <foreignObject key={s.key} x={i * col} y="0" width={col} height={height}>
            <button type="button" onClick={() => onSelect?.(s.key)} className="flex h-full w-full flex-col justify-between rounded-xl px-2 pb-0.5 text-left transition-colors hover:bg-line/[0.06] sm:px-3" title={`${s.label}: ${format(s.weighted)} weighted`}>
              <span className="line-clamp-2 text-sm leading-[18px]">{s.label}</span>
              <span className="block"><span className="block font-display text-[18px] leading-6">{format(s.value)}</span><span className="block text-[13px] leading-[18px] text-muted-foreground">{s.count} deal{s.count === 1 ? "" : "s"}{s.note ? `, ${s.note}` : ""}</span></span>
            </button>
          </foreignObject>
        ))}
      </svg>
    </div>
  );
};

/**
 * One stacked column a month, with its total above it. `parts`: [{ key, label, color }] from the bottom up;
 * `marks`: [{ key, label, color, dashed? }] are drawn as a line across each column on the same scale.
 */
export const MonthStack = ({ rows = [], parts, marks = [], format, label, height = 220, testId }) => {
  const [ref, w] = useWidth();
  const [at, setAt] = useState(null);
  const total = (r) => parts.reduce((t, p) => t + (r[p.key] || 0), 0);
  const max = Math.max(1, ...rows.map(total), ...rows.flatMap((r) => marks.map((m) => r[m.key] || 0)));
  const h = (v) => `${((v || 0) / max) * 100}%`;
  const cur = at == null ? null : rows[at];
  return (
    <div ref={ref} className="relative" role="group" aria-label={label} data-testid={testId}>
      <ol className="flex items-stretch gap-1 sm:gap-3" onPointerLeave={() => setAt(null)}>
        {rows.map((r, i) => (
          <li key={r.month} className="min-w-0 flex-1">
            <div tabIndex={0} role="img" aria-label={`${r.month}: ${format(total(r))}. ${[...parts, ...marks].map((p) => `${p.label} ${r[p.key] == null ? "none" : format(r[p.key])}`).join(", ")}`} onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)}
              className={cn("rounded-lg pt-7 transition-colors", at === i && "bg-line/[0.06]")}>
              <div className="relative mx-auto flex max-w-[72px] flex-col-reverse gap-0.5" style={{ height }}>
                {parts.map((p, k) => r[p.key] > 0 && <span key={p.key} className="mh-grow-y w-full rounded-[3px]" style={{ height: h(r[p.key]), background: p.color, "--i": i * 1.6 + k * 2 }} />)}
                <span className="mh-fade absolute inset-x-[-12px] text-center text-sm tabular-nums" style={{ bottom: `calc(${h(total(r))} + 8px)`, "--i": i * 1.6 + 8 }}>{total(r) ? format(total(r)) : ""}</span>
                {marks.map((m) => r[m.key] != null && <span key={m.key} className="mh-fade absolute inset-x-[-8px]" style={{ bottom: h(r[m.key]), borderTop: `2px ${m.dashed ? "dashed" : "solid"} ${m.color}`, "--i": 14 }} />)}
              </div>
              <span className="block border-t border-line/20 pt-2 text-center text-sm text-muted-foreground">{r.month}</span>
            </div>
          </li>
        ))}
      </ol>
      {cur && (
        <Tip x={((at + 0.5) / rows.length) * w} y={height / 2} width={w}>
          <p className="font-medium">{cur.month}</p>
          {[...parts, ...marks].filter((p) => cur[p.key] != null).map((p) => <p key={p.key} className="flex items-center gap-2"><i className="h-2 w-2 rounded-full" style={{ background: p.color }} />{p.label}<span className="ml-auto pl-4 tabular-nums">{format(cur[p.key])}</span></p>)}
        </Tip>
      )}
    </div>
  );
};
