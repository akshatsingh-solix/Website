import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Info, Loader2, Mail, MailWarning, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { fetchTerritoryAtlas, formatApiError } from "@/lib/adminApi";
import { Panel } from "@/components/admin/kit";

// Who covers where, from the live territory table (Radar → Setup → Territories edits it).
// The US is a tile map colored by the rep who owns each state; every other region is a card of its people.

const COLORS = ["#2F6DB5", "#C2410C", "#0F8A6A", "#7C3AED", "#B7791F", "#DB2777", "#0E7490", "#4D7C0F", "#8A6D3B", "#475569"];
const OPEN = "#8A94A3";

// 12 x 8 tile grid: [state, row, col]
const GRID = [
  ["AK", 0, 0], ["ME", 0, 11],
  ["WI", 1, 6], ["VT", 1, 10], ["NH", 1, 11],
  ["WA", 2, 1], ["ID", 2, 2], ["MT", 2, 3], ["ND", 2, 4], ["MN", 2, 5], ["IL", 2, 6], ["MI", 2, 7], ["NY", 2, 9], ["MA", 2, 10],
  ["OR", 3, 1], ["NV", 3, 2], ["WY", 3, 3], ["SD", 3, 4], ["IA", 3, 5], ["IN", 3, 6], ["OH", 3, 7], ["PA", 3, 8], ["NJ", 3, 9], ["CT", 3, 10], ["RI", 3, 11],
  ["CA", 4, 1], ["UT", 4, 2], ["CO", 4, 3], ["NE", 4, 4], ["MO", 4, 5], ["KY", 4, 6], ["WV", 4, 7], ["VA", 4, 8], ["MD", 4, 9], ["DE", 4, 10],
  ["AZ", 5, 2], ["NM", 5, 3], ["KS", 5, 4], ["AR", 5, 5], ["TN", 5, 6], ["NC", 5, 7], ["SC", 5, 8], ["DC", 5, 9],
  ["OK", 6, 4], ["LA", 6, 5], ["MS", 6, 6], ["AL", 6, 7], ["GA", 6, 8],
  ["HI", 7, 0], ["TX", 7, 4], ["FL", 7, 9],
];

const ROLE = { gvp: "GVP", vp: "VP", ae: "Rep", named: "Named accounts", overlay: "Overlay", bdr: "BDR" };

const Chip = ({ children, open, title }) => (
  <span title={title} className={cn("rounded-full px-2 py-0.5 text-[11.5px]", open ? "border border-dashed border-red-400/70 text-red-300" : "bg-foreground/[0.06] text-foreground/90")}>{children}</span>
);

function UsMap({ usa, focus, setFocus }) {
  // state -> person, from the US region's people
  const { owner, color, reps } = useMemo(() => {
    const owner = {}, color = {}, reps = [];
    let i = 0;
    (usa?.people || []).filter((p) => p.states?.length).forEach((p) => {
      // A region lead holding states is covering an open seat: those tiles are grey.
      color[p.name] = p.role === "vp" ? OPEN : COLORS[i++ % COLORS.length];
      reps.push(p);
      p.states.forEach((s) => { owner[s] = p; });
    });
    return { owner, color, reps };
  }, [usa]);

  const cells = [];
  for (let row = 0; row < 8; row++) for (let col = 0; col < 12; col++) {
    const g = GRID.find((x) => x[1] === row && x[2] === col);
    if (!g) { cells.push(<div key={`${row}-${col}`} aria-hidden="true" />); continue; }
    const s = g[0];
    if (s === "CA") {
      const n = owner["N. CA"], so = owner["S. CA"];
      const hit = !focus || focus === n?.name || focus === so?.name;
      cells.push(<div key={s} title={`California: north ${n?.name || "?"}, south ${so?.name || "?"}`} className="grid aspect-square place-items-center rounded-md font-mono text-[10px] text-white transition-opacity sm:text-xs"
        style={{ background: `linear-gradient(135deg, ${color[n?.name] || OPEN} 0 50%, ${color[so?.name] || OPEN} 50% 100%)`, opacity: hit ? 1 : 0.18 }}>{s}</div>);
      continue;
    }
    const p = owner[s];
    const hit = !focus || focus === p?.name;
    cells.push(<div key={s} title={`${s}: ${p?.name || "nobody"}${p?.role === "vp" ? " (open seat, interim cover)" : ""}`} className="grid aspect-square place-items-center rounded-md font-mono text-[10px] text-white transition-opacity sm:text-xs"
      style={{ background: color[p?.name] || OPEN, opacity: hit ? 1 : 0.18 }}>{s}</div>);
  }
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <div className="grid max-w-[620px] grid-cols-12 gap-1" role="img" aria-label="Tile map of US states colored by owning sales rep">{cells}</div>
      <div className="grid content-start gap-1">
        {reps.map((p) => (
          <button key={p.name} type="button" onClick={() => setFocus(focus === p.name ? null : p.name)}
            className={cn("grid grid-cols-[14px_minmax(0,1fr)] gap-x-2.5 rounded-lg border px-2.5 py-1.5 text-left", focus === p.name ? "border-line/20 bg-foreground/[0.06]" : "border-transparent hover:bg-foreground/[0.04]")}>
            <span className="mt-1 h-3.5 w-3.5 rounded" style={{ background: color[p.name] }} />
            <span className="flex flex-wrap justify-between gap-x-3"><b className="text-sm font-medium">{p.name}</b><span className="text-xs text-muted-foreground">{p.role === "vp" ? "VP · interim cover" : p.bdr ? `BDR: ${p.bdr}` : p.role === "ae" ? "BDR: to be named" : ""}</span></span>
            <span className="col-start-2 font-mono text-[11px] text-muted-foreground">{p.states.join(" · ")}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Person({ p, onPickOwner }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="grid gap-1.5 border-t border-line/10 pt-3 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-2">
          <b className="text-sm font-medium">{p.name}</b>
          <span className="rounded-full border border-line/15 px-1.5 py-px text-[10.5px] uppercase tracking-wide text-muted-foreground">{p.title || ROLE[p.role] || p.role}</span>
          {p.product && <span className="rounded-full bg-teal/15 px-1.5 py-px text-[10.5px] text-teal">{p.product} only</span>}
        </span>
        {p.role !== "bdr" && p.role !== "overlay" && (
          p.email
            ? <button type="button" className="text-xs text-muted-foreground hover:text-teal" onClick={() => onPickOwner?.(p.email)} title={p.email}><Mail className="mr-1 inline h-3 w-3" />{p.accounts} account{p.accounts === 1 ? "" : "s"}{p.strong ? `, ${p.strong} strong` : ""}</button>
            : <span className="text-xs text-amber-300" title="Add their email in Settings → Sales people"><MailWarning className="mr-1 inline h-3 w-3" />no email linked</span>
        )}
      </div>
      {(p.covers?.length || p.countries?.length || (p.states?.length && p.role === "vp")) ? (
        <div className="flex flex-wrap gap-1">
          {[...new Set([...(p.covers || []), ...(p.countries || [])])].map((c) => <Chip key={c}>{c}</Chip>)}
          {p.role === "vp" && p.states?.length ? <Chip title="Open seat, covered for now">{p.states.join(", ")} (interim)</Chip> : null}
        </div>
      ) : null}
      {p.bdr && p.role !== "ae" && <p className="text-xs text-muted-foreground">BDR: {p.bdr}</p>}
      {p.supports?.length ? <p className="text-xs text-muted-foreground">Supports {p.supports.join(", ")}</p> : null}
      {p.reports_to && p.role !== "vp" && <p className="text-xs text-muted-foreground">Reports to {p.reports_to}</p>}
      {p.note && <p className="text-xs text-muted-foreground">{p.note}</p>}
      {p.named?.length ? (
        <div className="text-xs">
          <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Hide" : "Show"} {p.named.length} named account{p.named.length === 1 ? "" : "s"}</button>
          {open && <div className="mt-1.5 flex flex-wrap gap-1">{p.named.map((n) => <Chip key={n}>{n}</Chip>)}</div>}
        </div>
      ) : null}
    </li>
  );
}

export function TerritoryAtlas({ onPickOwner }) {
  const [atlas, setAtlas] = useState(null);
  const [error, setError] = useState(null);
  const [focus, setFocus] = useState(null);
  useEffect(() => { fetchTerritoryAtlas().then(setAtlas).catch((e) => setError(formatApiError(e))); }, []);

  if (error) return <p className="rounded-2xl border border-line/10 bg-card p-6 text-sm text-muted-foreground">{error}</p>;
  if (!atlas) return <div className="grid place-items-center py-16"><Loader2 className="h-6 w-6 animate-spin text-primary-ink" /></div>;
  const usa = atlas.regions.find((r) => r.key === "USA");
  const others = atlas.regions.filter((r) => r.key !== "USA");
  const usaOthers = (usa?.people || []).filter((p) => !p.states?.length || p.role === "vp");
  const fails = atlas.warnings.filter((w) => w.level === "fail");

  return (
    <div className="space-y-5" data-testid="territory-atlas">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-red-300">Territory atlas</p>
          <h2 className="font-display text-xl text-foreground">Who covers where, worldwide</h2>
        </div>
        <p className="max-w-md text-xs text-muted-foreground">
          {atlas.as_of ? <>Current as of <b className="text-foreground">{new Date(`${atlas.as_of}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</b>. </> : null}
          Routing uses exactly this table: named account first, then US state, then country, then the region lead.
          {atlas.gvp ? <> Questions on an account or state: {atlas.gvp.name}, {atlas.gvp.title}.</> : null}
        </p>
      </div>

      {atlas.warnings.length > 0 && (
        <ul className={cn("grid gap-1 rounded-2xl border p-4 text-sm", fails.length ? "border-amber-400/40 bg-amber-400/[0.06]" : "border-line/10 bg-card")}>
          {atlas.warnings.map((w, i) => (
            <li key={i} className="flex gap-2">
              {w.level === "info" ? <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" /> : <AlertTriangle className={cn("mt-0.5 h-4 w-4 shrink-0", w.level === "fail" ? "text-amber-300" : "text-muted-foreground")} />}
              <span className={w.level === "info" ? "text-muted-foreground" : ""}>{w.text}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {atlas.regions.map((r) => (
          <div key={r.key} className="grid content-start gap-0.5 rounded-xl border border-line/10 bg-card px-3.5 py-3">
            <span className="font-mono text-[10.5px] uppercase tracking-wider text-muted-foreground">{r.label}</span>
            <span className="font-display text-base text-foreground">{r.lead || "No lead"}</span>
            <span className="text-xs text-muted-foreground">{r.people.filter((p) => ["vp", "ae", "named"].includes(p.role)).length} carrying accounts{r.open_seats.length ? `, ${r.open_seats.length} open` : ""}</span>
          </div>
        ))}
      </div>

      {usa && (
        <Panel title="United States by state" sub="Each tile is a state, colored by the rep who owns it. Grey is an open seat covered for now. Click a rep to light up their states.">
          <UsMap usa={usa} focus={focus} setFocus={setFocus} />
          <div className="mt-5 grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-dashed border-line/15 p-3.5">
              <p className="mb-2 font-mono text-[10.5px] uppercase tracking-wider text-muted-foreground">Leads, named accounts and overlay</p>
              <ul className="grid gap-3">{usaOthers.filter((p) => p.role !== "bdr").map((p) => <Person key={p.name} p={p} onPickOwner={onPickOwner} />)}</ul>
            </div>
            <div className="rounded-xl border border-dashed border-line/15 p-3.5">
              <p className="mb-2 font-mono text-[10.5px] uppercase tracking-wider text-muted-foreground">BDR coverage</p>
              <ul className="grid gap-2 text-sm">
                {atlas.bdrs.map((b) => (
                  <li key={b.name}><UserRound className="mr-1.5 inline h-3.5 w-3.5 text-muted-foreground" /><b className="font-medium">{b.name}</b>{b.title ? ` (${b.title.toLowerCase()})` : ""}: {b.supports?.length ? b.supports.join(", ") : [b.region, ...(b.also || [])].join(" and ")}</li>
                ))}
                {usa.people.filter((p) => p.role === "ae" && !p.bdr).map((p) => <li key={p.name} className="text-muted-foreground">{p.name}: BDR to be named</li>)}
              </ul>
            </div>
          </div>
        </Panel>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {others.map((r) => (
          <Panel key={r.key} title={r.label} sub={r.lead ? `Lead: ${r.lead}` : "No lead"}>
            <ul className="grid gap-3">{r.people.filter((p) => p.role !== "bdr" || r.key !== "USA").map((p) => <Person key={p.name} p={p} onPickOwner={onPickOwner} />)}</ul>
            {r.open_seats.length > 0 && (
              <div className="mt-3 grid gap-1.5 border-t border-line/10 pt-3">
                <b className="text-sm font-medium">Open seats</b>
                <div className="flex flex-wrap gap-1">{r.open_seats.map((s) => <Chip key={s.seat} open title={s.note}>{s.seat}{s.pending ? ": decision pending" : `: ${s.covered_by} covers`}</Chip>)}</div>
                {r.open_seats.filter((s) => s.note).map((s) => <p key={s.seat} className="text-xs text-muted-foreground">{s.note}</p>)}
              </div>
            )}
          </Panel>
        ))}
      </div>

      {atlas.departed?.length > 0 && (
        <p className="text-xs text-muted-foreground">Since the last alignment: {atlas.departed.map((d) => `${d.name}'s accounts moved to ${d.covered_by}`).join("; ")}. Edit any of this in Setup → Territories; accounts re-route on save (manual owners are kept). When someone leaves, use Settings → Sales people → Hand over.</p>
      )}
    </div>
  );
}
