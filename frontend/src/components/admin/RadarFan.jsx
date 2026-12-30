// The Radar's picture: every account with a reason now, on a half circle.
//   where    its main reason (one slice per reason), and how far out = Timing, 0 at the hub to 100 at the rim
//   size     how many signals it carries
//   colour   its grade: contact now, check one thing first, watch, weak
//   marks    a ring = deep dive 6 or higher, a dot inside = new for you
// Pick a slice and it opens to fill the half circle; the same dots glide to their new places. The dots are the same
// accounts as the list below, so nothing here is out of reach for people who don't use the picture.
import { useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { CountUp } from "@/components/admin/motion";
import { useWidth } from "@/components/admin/charts";

export const GRADES = [["A", "Contact now", "A named system and a fresh source"], ["B", "Check one thing first", "Promising, something still open"], ["C", "Watch", "Early or thin evidence"], ["D-", "Weak or no recent event", "Found by Radar, nothing fresh to call about"]];
const FILL = { A: "#beee33", B: "#4aa8dc", C: "none", D: "none" };
const EDGE = { A: "none", B: "none", C: "#a3b3c8", D: "#5d718c" };
const RIM = { A: "#beee33", B: "#4aa8dc", C: "#8496ae", D: "#4a5c76" };
const SLICES = 10;
const OTHER = "other";
const rad = (d) => (d * Math.PI) / 180;
const gradeOf = (a) => (["A", "B", "C"].includes(a.prospect?.grade) ? a.prospect.grade : "D");
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
export const leadReason = (a) => a.prospect?.reasons?.[0]?.key || a.prospect?.keys?.[0] || null;

/** The reasons that get a slice of their own; the rest share "Other reasons". Ranked by the server's count of every account
 * drawn under each reason (facets.lead) when there is one, so the slices don't depend on how many accounts are loaded. */
export const topSlices = (accounts, leads) => {
  const by = leads ? { ...leads } : {};
  if (!leads) accounts.forEach((a) => { const k = leadReason(a); if (k) by[k] = (by[k] || 0) + 1; });
  const keys = Object.keys(by).sort((a, b) => by[b] - by[a]);
  return keys.length > SLICES ? keys.slice(0, SLICES - 1) : keys;
};

/** The grade's mark, used in the key, the list and the account's side panel. */
export const GradeDot = ({ grade, className }) => (
  <svg viewBox="-7 -7 14 14" width="14" height="14" aria-hidden="true" className={cn("shrink-0", className)}>
    <circle r={grade === "D" || grade === "-" || !grade ? 3.5 : 5} strokeWidth="1.5"
      fill={grade === "A" ? "var(--lime-dot, #beee33)" : grade === "B" ? "var(--s1)" : "none"} stroke={grade === "A" ? "var(--lime-edge, transparent)" : grade === "B" ? "none" : "var(--s-mute)"} />
  </svg>
);

/** Slices, dots and names for one width. Pure, so it only runs again when the accounts or the width change. */
function plan(accounts, { W, zoom, labels, leads }) {
  const small = W < 760;
  const side = small ? 6 : W < 1000 ? 150 : 176;
  const R = Math.min((W - side * 2) / 2, 430);
  const inner = R * 0.33;
  const top = small ? 14 : 70;
  const cx = W / 2;
  const cy = R + top;
  const at = (r, deg) => [cx + r * Math.cos(rad(deg)), cy - r * Math.sin(rad(deg))];
  const radius = (t) => inner + (Math.max(0, Math.min(100, t || 0)) / 100) * (R - inner - 14);

  const by = new Map();
  accounts.forEach((a) => { const k = leadReason(a); if (k) by.set(k, [...(by.get(k) || []), a]); });
  let groups = [...by.entries()].map(([key, list]) => ({ key, list })).sort((a, b) => b.list.length - a.list.length);
  const sliced = topSlices(accounts, leads);
  // Every account drawn under a reason outside the top slices, counted over the whole tab when the server sent the counts.
  const otherCount = leads ? Object.entries(leads).reduce((n, [k, v]) => n + (sliced.includes(k) ? 0 : v), 0) : null;
  if (zoom === OTHER) groups = groups.filter((g) => !sliced.includes(g.key));
  if (zoom) groups = groups.length ? [{ key: zoom, list: groups.flatMap((g) => g.list) }] : [];
  else if (groups.some((g) => !sliced.includes(g.key))) groups = [...groups.filter((g) => sliced.includes(g.key)), { key: OTHER, list: groups.filter((g) => !sliced.includes(g.key)).flatMap((g) => g.list) }];
  // A slice's share of the half circle follows its size, but a small one stays wide enough to read and press.
  const share = groups.map((g) => 5 + Math.sqrt(g.list.length) * 4);
  const sum = share.reduce((n, x) => n + x, 0) || 1;
  let from = 180;
  const dots = [];
  const slices = groups.map((g, gi) => {
    const a0 = from;
    const a1 = from - (share[gi] / sum) * 180;
    from = a1;
    const list = [...g.list].sort((x, y) => (y.prospect?.priority || 0) - (x.prospect?.priority || 0));
    const placed = [];
    list.forEach((a) => {
      const signals = a.signal_count || 1;
      const z = (small ? 2.6 : 3.8) + Math.min(small ? 2 : 4.4, Math.sqrt(signals) * (small ? 0.7 : 1.35));
      const ringed = (a.research_score ?? -1) >= 6;
      const need = z + (ringed ? 4 : 0);
      const want = radius(a.prospect?.timing);
      const seed = hash(a.id);
      let best = null;
      // Look outwards from the account's true Timing: a crowded spot moves it a few points at most.
      for (let ring = 0; ring < 9 && !(best && best.gap >= 1.5); ring++) {
        const r = Math.min(R - need - 4, Math.max(inner + need, want + (ring % 2 ? -1 : 1) * Math.ceil(ring / 2) * (small ? 5 : 8)));
        const pad = ((need + 5) / r) * (180 / Math.PI);
        const room = Math.max(0.1, a0 - a1 - 2 * pad);
        for (let i = 0; i < 26; i++) {
          const deg = a0 - pad - (((seed % 97) / 97 + i * 0.618034) % 1) * room;
          const [x, y] = at(r, deg);
          let gap = 99;
          for (const o of placed) gap = Math.min(gap, Math.hypot(o.x - x, o.y - y) - o.need - need);
          const score = gap - ring * 1.2;
          if (!best || score > best.score) best = { x, y, deg, gap, score };
          if (gap > 14) break;
        }
      }
      placed.push({ ...best, need });
      dots.push({ id: a.id, name: a.name, grade: gradeOf(a), z, need, ringed, isNew: a.fresh === "new", x: best.x, y: best.y, deg: best.deg, a });
    });
    const mix = ["A", "B", "C", "D"].map((k) => [k, list.filter((a) => gradeOf(a) === k).length]).filter(([, n]) => n);
    let cur = a0 - 0.5;
    const span = Math.max(0.5, a0 - a1 - 1);
    const rim = mix.map(([k, n]) => { const w = (n / list.length) * span; const seg = [k, cur - 0.12, cur - w + 0.12]; cur -= w; return seg; });
    return { ...g, a0, a1, rim, n: g.key === OTHER ? otherCount ?? g.list.length : labels?.[g.key]?.count ?? g.list.length, label: g.key === OTHER ? "Other reasons" : labels?.[g.key]?.label || list[0]?.prospect?.reasons?.[0]?.label || g.key };
  });

  // Names go on the accounts to contact now (all of them once a slice is open), wherever there is clear space.
  const boxes = [];
  const clear = (b) => b.x0 > 4 && b.x1 < W - 4 && b.y0 > 2 && b.y1 < cy - 2 && !boxes.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0)
    && !dots.some((d) => d.id !== b.id && d.x + d.need + 2 > b.x0 && d.x - d.need - 2 < b.x1 && d.y + d.need > b.y0 && d.y - d.need < b.y1);
  if (!small || zoom) {
    dots.filter((d) => zoom || d.grade === "A").sort((x, y) => (y.a.prospect?.priority || 0) - (x.a.prospect?.priority || 0)).slice(0, zoom ? 40 : 26).forEach((d) => {
      const words = d.name.split(" ");
      const lines = d.name.length > 11 && words.length > 1 ? [words.slice(0, Math.ceil(words.length / 2)).join(" "), words.slice(Math.ceil(words.length / 2)).join(" ")] : [d.name];
      if (lines.some((l) => l.length > 18)) return;
      const w = Math.max(...lines.map((l) => l.length)) * 6.9 + 4;
      const h = lines.length * 15;
      const o = d.need + 5;
      const [, ry] = at(R - 2, d.deg);
      const tries = [["start", d.x + o, d.y - h / 2], ["end", d.x - o - w, d.y - h / 2], ["middle", d.x - w / 2, d.y + o - 1], ["middle", d.x - w / 2, d.y - o - h + 1], ["start", d.x + o - 5, d.y + 4], ["end", d.x - o + 5 - w, d.y + 4], ["start", d.x + o - 5, d.y - h - 2], ["end", d.x - o + 5 - w, d.y - h - 2]];
      for (const [anchor, x0, y0] of tries) {
        const b = { id: d.id, x0, x1: x0 + w, y0, y1: y0 + h };
        const far = Math.max(Math.hypot(x0 - cx, y0 - cy), Math.hypot(b.x1 - cx, y0 - cy));
        if (far > R - 4 || ry > cy || !clear(b)) continue;
        boxes.push(b);
        d.text = { anchor, lines, x: (anchor === "start" ? x0 : anchor === "end" ? b.x1 : x0 + w / 2) - d.x, y: y0 + 11.5 - d.y };
        break;
      }
    });
  }
  return { W, H: cy + (small ? 8 : 30), R, inner, cx, cy, at, radius, slices, dots, small };
}

const arc = (at, r, a0, a1) => { const [x0, y0] = at(r, a0); const [x1, y1] = at(r, a1); return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`; };

/**
 * `accounts`: what the current filters return, before the grade filter. `labels`: { reasonKey: { label, count } }.
 * `zoom`: the reason that is open. `lit(a)`: false for accounts outside the grade filter, which stay in place, dimmed.
 */
export function RadarFan({ accounts = [], leads, labels, zoom, grade, counts, total, hub, selected, onSelect, onReason, onGrade, scopeKey, className }) {
  const reduce = useReducedMotion();
  const [ref, W] = useWidth(1144);
  const [hov, setHov] = useState(null);
  const [opening, setOpening] = useState(true); // the first dots arrive with the sweep; later ones come in at once
  useEffect(() => { const t = setTimeout(() => setOpening(false), 1900); return () => clearTimeout(t); }, []);
  const box = useRef(null);
  const p = useMemo(() => plan(accounts, { W, zoom, labels, leads }), [accounts, W, zoom, labels, leads]);
  const lit = (d) => !grade || grade.includes(d.grade) || (grade.includes("-") && d.grade === "D");
  const live = p.dots.filter(lit);
  const hot = p.dots.find((d) => d.id === hov);
  const picked = p.dots.find((d) => d.id === selected);
  const near = (e) => {
    const b = box.current.getBoundingClientRect();
    const [x, y] = [e.clientX - b.left, e.clientY - b.top];
    let [m, h] = [p.small ? 24 : 26, null];
    live.forEach((d) => { const q = Math.hypot(d.x - x, d.y - y); if (q < m) { m = q; h = d.id; } });
    return h;
  };
  const step = (n) => { const list = [...live].sort((a, b) => b.deg - a.deg); if (!list.length) return; const i = list.findIndex((d) => d.id === hov); setHov(list[(i + n + list.length) % list.length].id); };
  const keys = (e) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); step(1); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); step(hov ? -1 : 0); }
    else if ((e.key === "Enter" || e.key === " ") && hov) { e.preventDefault(); onSelect?.(hov); }
    else if (e.key === "Escape") { if (hov) setHov(null); else if (zoom) onReason?.(null); }
  };
  const mark = hot || picked;
  const name = zoom === OTHER ? "Other reasons" : labels?.[zoom]?.label;
  // More accounts may match than are drawn: the numbers come from the full count when there is one.
  const contact = (!zoom && total != null && counts?.A) || p.dots.filter((d) => d.grade === "A").length;
  const shown = !zoom && !grade && total != null ? total : live.length;

  return (
    <div className={className}>
      <div ref={ref} className="relative">
        {!p.small && onGrade && (
          <div className={W > 1240 ? "absolute left-0 top-0 z-10 grid w-[250px] gap-0.5" : "mb-6 flex flex-wrap gap-x-4 [&>*]:w-auto"} role="group" aria-label="Grade" data-testid="radar-grades">
            {GRADES.map(([g, label, sub]) => <GradeKey key={g} g={g} label={label} sub={sub} n={counts?.[g] ?? 0} on={grade === g} onClick={() => onGrade(g)} />)}
          </div>
        )}
        {!p.small && W > 1000 && (
          <ul className="absolute right-0 top-0 z-10 w-[190px] space-y-2 text-[13px] leading-[18px] text-muted-foreground" aria-label="How to read the Radar">
            {[["Further out, higher Timing", <path key="p" d="M-9 0H7M3 -4L7 0L3 4" fill="none" stroke="currentColor" strokeWidth="1.5" />], ["Bigger, more signals", <g key="g" fill="currentColor"><circle cx="-7" r="3" /><circle cx="4" r="6" /></g>],
              ["Deep dive 6 or higher", <g key="r"><circle r="4.5" fill="currentColor" /><circle r="8" fill="none" stroke="#fff" strokeWidth="1.25" /></g>], ["New for you", <g key="n"><circle r="5.5" fill="currentColor" /><circle r="1.8" fill="#0d192d" /></g>]].map(([t, art]) => (
              <li key={t} className="grid grid-cols-[24px_1fr] items-center gap-2"><svg viewBox="-12 -10 24 20" width="24" height="20" aria-hidden="true">{art}</svg>{t}</li>
            ))}
          </ul>
        )}
        <div ref={box} tabIndex={0} role="application" data-testid="radar-scope" data-zoom={zoom || undefined}
          aria-label={`Radar: ${p.dots.length} accounts by reason and Timing. Arrow keys move between accounts, Enter opens one, Escape goes back. The list below holds the same accounts.`}
          className={cn("mh-fan relative mx-auto touch-manipulation rounded-xl", hot && "cursor-pointer")} style={{ height: p.H }}
          onMouseMove={(e) => { const h = near(e); if (h !== hov) setHov(h); }} onMouseLeave={() => setHov(null)} onBlur={() => setHov(null)} onKeyDown={keys}
          onClick={(e) => { if (e.target.closest("button")) return; const h = near(e); if (h) onSelect?.(h); }}>
          <svg width={p.W} height={p.H} className="block overflow-visible" aria-hidden="true">
            <path d={`${arc(p.at, p.R, 180, 0)}Z`} fill="#111f36" />
            {[0, 25, 50, 75, 100].map((t) => <path key={t} d={arc(p.at, p.radius(t) + (t === 100 ? 14 : 0), 180, 0)} fill="none" stroke="#a3b3c8" strokeOpacity={t === 100 ? 0.34 : 0.16} />)}
            {!p.small && [0, 25, 50, 75, 100].map((t) => <text key={t} className="ax" textAnchor="middle" x={p.cx + p.radius(t)} y={p.cy + 18}>{t ? t : "Timing 0"}</text>)}
            <g key={zoom || "all"} className="mh-fade">
              {p.slices.slice(1).map((s) => { const [x0, y0] = p.at(p.inner, s.a0); const [x1, y1] = p.at(p.R, s.a0); return <line key={s.key} x1={x0} y1={y0} x2={x1} y2={y1} stroke="#a3b3c8" strokeOpacity=".2" />; })}
              {p.slices.flatMap((s) => s.rim.map(([g, a0, a1]) => <path key={`${s.key}${g}`} d={arc(p.at, p.R + (p.small ? 5 : 8), a0, a1)} fill="none" stroke={RIM[g]} strokeWidth={p.small ? 4 : 6} opacity={!grade || grade.includes(g) || (g === "D" && grade.includes("-")) ? 1 : 0.2} style={{ transition: "opacity .3s" }} />))}
            </g>
            {[...p.dots].reverse().map((d) => (
                <g key={d.id} className="dot" style={{ transform: `translate(${d.x.toFixed(1)}px, ${d.y.toFixed(1)}px)`, opacity: lit(d) ? 1 : 0.1 }}>
                  <g className={cn("name", mark && mark.id !== d.id && "hush")}>{d.text && d.text.lines.map((l, i) => <text key={l + i} textAnchor={d.text.anchor} x={d.text.x} y={d.text.y + i * 15}>{l}</text>)}</g>
                  <g className={reduce ? undefined : "in"} style={{ animationDelay: `${Math.round(120 + ((180 - d.deg) / 180) * 1150 * (opening ? 1 : 0.2))}ms` }}>
                    {d.ringed && <circle r={d.z + 3.5} fill="none" stroke="#fff" strokeWidth="1.25" />}
                    <circle r={d.z} fill={FILL[d.grade]} stroke={EDGE[d.grade]} strokeWidth="1.4" />
                    {d.isNew && !p.small && <circle r="1.7" fill={d.grade === "A" || d.grade === "B" ? "#0d192d" : "#fff"} />}
                  </g>
                </g>
            ))}
            {mark && <circle className="halo" r={mark.need + 5} fill="none" stroke="#fff" strokeWidth="2" style={{ transform: `translate(${mark.x}px, ${mark.y}px)` }} />}
            {!reduce && (
              <g key={scopeKey} className="sweep" style={{ transformOrigin: `${p.cx}px ${p.cy}px` }}>
                <line x1={p.cx + p.inner} y1={p.cy} x2={p.cx + p.R} y2={p.cy} stroke="#beee33" strokeWidth="1.5" />
              </g>
            )}
          </svg>
          {!p.small && !zoom && p.slices.map((s, i) => {
            const m = (s.a0 + s.a1) / 2;
            const c = Math.cos(rad(m));
            const si = Math.sin(rad(m));
            const w = 136;
            const h = Math.ceil(s.label.length / 15) * 18 + 26; // its lines, the count and the padding: never over the arc
            const r = p.R + 18 + (Math.abs(c) * w) / 2 + (si * h) / 2;
            return (
              <button key={s.key} type="button" onClick={() => onReason?.(s.key)} data-testid={`radar-reason-${s.key}`} style={{ width: w, left: Math.max(0, Math.min(p.W - w, p.cx + r * c - w / 2)), top: Math.min(p.cy - r * si - h / 2, p.cy - h), "--i": i + 4 }}
                className={cn("mh-fade absolute rounded-lg p-1 text-sm leading-[18px] transition-colors hover:bg-line/10", c < -0.2 ? "text-right" : c > 0.2 ? "text-left" : "text-center")}>
                {s.label}<span className="block text-[13px] tabular-nums text-muted-foreground">{s.n}</span>
              </button>
            );
          })}
          <div className="pointer-events-none absolute inset-x-0 flex flex-col items-center justify-end text-center" style={{ bottom: p.H - p.cy + 6, height: p.inner - 12 }}>
            <div className="px-2" style={{ maxWidth: p.inner * 1.72 }} aria-live="polite">
              {hot ? (
                <><p className={cn("font-medium leading-tight", p.small ? "text-sm" : "text-lg")}>{hot.name}</p>
                  <p className="text-[13px] leading-[18px] text-muted-foreground">{GRADES.find(([g]) => g.includes(hot.grade))?.[1]}</p>
                  {!p.small && <p className="text-[13px] leading-[18px] tabular-nums text-muted-foreground">Fit {hot.a.prospect?.fit}, Timing {hot.a.prospect?.timing}, {hot.a.signal_count} signal{hot.a.signal_count === 1 ? "" : "s"}</p>}</>
              ) : (
                <><p className={cn("font-display leading-none tracking-tight text-[#beee33]", p.small ? "text-3xl" : "text-[44px]")}><CountUp value={shown} /></p>
                  <p className="mt-2 text-[13px] leading-[18px] text-muted-foreground">{hub || (zoom ? `accounts, ${contact} to contact now` : p.small ? "with a reason now" : "accounts with a reason now")}</p>
                  {!zoom && !p.small && !grade && <p className="text-[13px] leading-[18px] text-muted-foreground">{contact} to contact now</p>}</>
              )}
            </div>
          </div>
          {zoom && (
            <button type="button" onClick={() => onReason?.(null)} data-testid="radar-reason-back"
              className={cn("mh-fade absolute z-10 flex min-h-[40px] items-center gap-2 rounded-lg px-2 text-left text-base font-medium transition-colors hover:bg-line/10", p.small ? "left-0 top-0 text-sm" : "left-1/2 top-2 -translate-x-1/2")}>
              <ArrowLeft className="h-4 w-4 shrink-0" strokeWidth={1.5} />{name}
            </button>
          )}
        </div>
      </div>
      {p.small && onGrade && (
        <div className="mt-3 grid grid-cols-2 gap-2" role="group" aria-label="Grade" data-testid="radar-grades">
          {GRADES.map(([g, label, sub]) => (
            <button key={g} type="button" title={sub} aria-pressed={grade === g} onClick={() => onGrade(g)}
              className={cn("rounded-xl border px-4 py-3 text-left transition-colors", grade === g ? "border-transparent bg-[#beee33] text-[#1b2400]" : "border-line/20 active:bg-line/10")}>
              <CountUp value={counts?.[g] ?? 0} className="font-display text-[22px] leading-7" /><span className={cn("block text-sm leading-[18px]", grade !== g && "text-muted-foreground")}>{label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const GradeKey = ({ g, label, sub, n, on, onClick }) => (
  <button type="button" title={sub} aria-pressed={on} onClick={onClick} className={cn("grid min-h-[32px] w-full grid-cols-[16px_36px_1fr] items-center gap-2 rounded-lg px-2 text-left text-sm transition-colors", on ? "bg-line/15" : "hover:bg-line/10")}>
    <GradeDot grade={g[0]} /><span className="text-right font-medium tabular-nums"><CountUp value={n} /></span><span>{label}</span>
  </button>
);

/** The half circle in small, beside an open account: same places, no words. */
export function MiniFan({ accounts, selected, labels }) {
  const p = useMemo(() => plan(accounts, { W: 244, zoom: null, labels }), [accounts, labels]);
  return (
    <svg width={p.W} height={p.cy + 2} viewBox={`0 0 ${p.W} ${p.cy + 2}`} aria-hidden="true" className="mx-auto block">
      <path d={`${arc(p.at, p.R, 180, 0)}Z`} fill="#111f36" />
      {[0, 25, 50, 75, 100].map((t) => <path key={t} d={arc(p.at, p.radius(t) + (t === 100 ? 14 : 0), 180, 0)} fill="none" stroke="#a3b3c8" strokeOpacity=".14" />)}
      {p.dots.map((d) => <circle key={d.id} cx={d.x} cy={d.y} r={d.grade === "D" ? 0.9 : 1.6} fill={RIM[d.grade]} opacity={d.id === selected ? 1 : 0.75} />)}
      {p.dots.filter((d) => d.id === selected).map((d) => <circle key="sel" cx={d.x} cy={d.y} r="5.5" fill="none" stroke="#fff" strokeWidth="1.75" className="mh-pop" />)}
    </svg>
  );
}
