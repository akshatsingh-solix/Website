// Pipeline: Board (drag deals between stages, with Undo and the weighted change), List (edit in place, bulk changes)
// and Forecast (commit, best case, weighted and what is left to target, by month, rep and product line).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Download, Keyboard, Loader2, Trophy, XCircle } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { crmExport, fetchCrmAnalytics, fetchCrmDeals, fetchCrmForecast, fetchCrmQuotas, fetchTeam, formatApiError, patchCrmDeal, putCrmForecastCall } from "@/lib/adminApi";
import { Panel, SERIES, fmtDate, inputCls, selectCls } from "@/components/admin/kit";
import { CountUp, GrowBar, Rise, Segmented } from "@/components/admin/motion";
import { useChartInk } from "@/components/admin/theme";
import { Avatar, AvatarStack, EmptyState, KpiCard, PaceBar, undoToast } from "@/components/admin/ui";
import { DealFlags, downloadBlob, money, num, pct } from "@/components/admin/crmKit";
import {
  RiskIcons, dealPath, emailFor, fetchAllDeals, openStages, quotaTarget, stagesOf, sum, todayIso, addDays, useCrm,
} from "@/components/admin/crm/crmShared";
import { QualityNote } from "@/components/admin/crm/QualityNote";
import { useDealMover } from "@/components/admin/crm/dealMover";

const VIEWS = [{ key: "board", label: "Board" }, { key: "list", label: "List" }, { key: "forecast", label: "Forecast" }];
const C = { won: "var(--s3)", commit: SERIES.leads, best: "var(--s4)", pipeline: "var(--s-mute)", weighted: "var(--s2)", target: "#e0a43a" };
const Spinner = () => <div className="grid h-40 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>;

// --- Filters shared by the board and the list ---------------------------------------------------------------------------

const useDealFilters = () => {
  const [params, setParams] = useSearchParams();
  const get = (k) => params.get(k) || "";
  const set = (patch) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next, { replace: true });
  };
  return { owners: get("owners") ? get("owners").split("|") : [], family: get("family"), region: get("region"), when: get("when"), set, params };
};

const FilterBar = ({ f, people, meta, me, showWhen = true }) => {
  const toggle = (name) => {
    const on = new Set(f.owners);
    if (on.has(name)) on.delete(name); else on.add(name);
    f.set({ owners: [...on].join("|") });
  };
  const mine = me && f.owners.length === 1 && f.owners[0] === me;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="crm-board-filters">
      <Segmented layoutId="crm-board-who" value={!f.owners.length ? "all" : mine ? "mine" : "some"} onChange={(v) => f.set({ owners: v === "mine" && me ? me : "" })}
        options={[{ key: "all", label: "Everyone" }, ...(me ? [{ key: "mine", label: "Mine" }] : []), ...(f.owners.length && !mine ? [{ key: "some", label: `${f.owners.length} picked` }] : [])]} />
      {people.length > 1 && (
        <AvatarStack people={people.map((p) => ({ name: p.name, email: p.name }))} max={10} size={30} onSelect={(p) => toggle(p.name)} selected={f.owners} testId="crm-owner-avatars" />
      )}
      <select aria-label="Product line" value={f.family} onChange={(e) => f.set({ family: e.target.value })} className={cn(selectCls, "max-w-[190px]")} data-testid="crm-filter-family">
        <option value="">All product lines</option>{(meta?.product_lines || []).map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
      <select aria-label="Region" value={f.region} onChange={(e) => f.set({ region: e.target.value })} className={cn(selectCls, "max-w-[160px]")}>
        <option value="">All regions</option>{(meta?.regions || []).map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
      {showWhen && (
        <select aria-label="Close date" value={f.when} onChange={(e) => f.set({ when: e.target.value })} className={cn(selectCls, "max-w-[190px]")}>
          <option value="">Any close date</option><option value="period">Closing in the period</option><option value="overdue">Close date passed</option><option value="next90">Next 90 days</option>
        </select>
      )}
    </div>
  );
};

const whenOk = (d, when, range) => {
  if (!when) return true;
  if (when === "overdue") return !!d.overdue;
  if (when === "period") return !!d.close_date && d.close_date >= range.start && d.close_date <= range.end;
  if (when === "next90") return !!d.close_date && d.close_date >= todayIso() && d.close_date <= addDays(todayIso(), 90);
  return true;
};

// --- Board ------------------------------------------------------------------------------------------------------------

/** The card that follows the pointer: a tilted, lifted copy (the browser draws the drag picture from it once). */
const tiltedCopy = (e) => {
  const el = e.currentTarget;
  const box = el.getBoundingClientRect();
  const wrap = document.createElement("div");
  wrap.style.cssText = `position:fixed;top:-1000px;left:0;padding:24px;width:${box.width + 48}px;pointer-events:none`;
  const copy = el.cloneNode(true);
  copy.removeAttribute("data-testid");
  copy.removeAttribute("data-deal");
  copy.classList.add("admin-drag-copy");
  wrap.appendChild(copy);
  document.body.appendChild(wrap);
  e.dataTransfer.setDragImage(wrap, e.clientX - box.left + 24, e.clientY - box.top + 24);
  setTimeout(() => wrap.remove(), 0);
};

const Card = ({ d, focused, landed, held, onOpen, onFocus, onDragStart, onDragEnd }) => {
  const reduce = useReducedMotion();
  // Product chips with their values when the row carries them (line_values), else the product names.
  const lines = (d.line_values || []).length ? d.line_values.map((x) => `${x.product} ${money(x.value_usd)}`) : d.line_products || [];
  return (
    <motion.div layout={!reduce ? "position" : false} initial={false} transition={{ type: "spring", stiffness: 500, damping: 40 }}>
    <div
      draggable
      onDragStart={(e) => { e.dataTransfer.setData("text/plain", d.id); e.dataTransfer.effectAllowed = "move"; tiltedCopy(e); onDragStart(d); }}
      onDragEnd={onDragEnd}
      onClick={() => onOpen(d)}
      onFocus={() => onFocus(d.id)}
      onKeyDown={(e) => { if (e.key === "Enter") onOpen(d); }}
      tabIndex={0}
      role="button"
      aria-label={`${d.name}, ${money(d.amount)}`}
      data-deal={d.id}
      data-testid={`crm-card-${d.id}`}
      className={cn("group cursor-grab rounded-xl border bg-background/70 p-3 text-left shadow-sm outline-none transition-colors active:cursor-grabbing",
        focused ? "border-teal/60 ring-2 ring-teal/30" : "border-line/10 hover:border-line/30", held && "border-dashed opacity-40", landed && "admin-landed")}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-sm font-medium leading-snug">{d.name}</p>
        {d.owner && <Avatar name={d.owner} size={22} />}
      </div>
      <p className="mt-0.5 truncate text-xs text-muted-foreground">{d.company_name || "No account"}{d.country ? ` · ${d.country}` : ""}</p>
      {lines.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">{lines.slice(0, 3).map((p) => <span key={p} className="max-w-full truncate rounded-full border border-line/10 bg-line/5 px-2 py-0.5 text-[10px]">{p}</span>)}
          {lines.length > 3 && <span className="text-[10px] text-muted-foreground">+{lines.length - 3}</span>}</div>
      )}
      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
        <span className="font-mono tabular-nums">{money(d.amount)}<span className="text-muted-foreground"> · {money(d.weighted_amount)} w</span></span>
        <RiskIcons deal={d} />
      </div>
      <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
        <span className={cn(d.overdue && "text-red-300")}>{d.close_date ? fmtDate(d.close_date) : "No close date"}</span>
        {d.days_in_stage != null && <span>{d.days_in_stage} d in stage</span>}
      </div>
    </div>
    </motion.div>
  );
};

const Board = () => {
  const { meta, pipelines, pipeline, pipelineFilter, range, openDeal, approvalPct, canEdit, nonce } = useCrm();
  const f = useDealFilters();
  const [deals, setDeals] = useState(null);
  const [capped, setCapped] = useState(false);
  const [dragging, setDragging] = useState(null);
  const [over, setOver] = useState(null);
  const [focus, setFocus] = useState(null);
  const [landed, setLanded] = useState(null); // the deal that just changed stage glows for a moment
  const [more, setMore] = useState({});
  const boardRef = useRef(null);
  const stages = useMemo(() => stagesOf(pipelines, pipeline === "all" ? "commercial" : pipeline), [pipelines, pipeline]);
  const cols = useMemo(() => openStages(stages), [stages]);
  const won = stages.find((s) => s.group === "won");
  const lost = stages.find((s) => s.group === "lost");

  useEffect(() => {
    setDeals(null);
    fetchAllDeals({ ...pipelineFilter, stage_group: "open", family: f.family || undefined, region: f.region || undefined, sort: "-amount" })
      .then((r) => { setDeals(r.deals); setCapped(r.capped); }).catch((e) => { toast.error(formatApiError(e)); setDeals([]); });
  }, [pipelineFilter, f.family, f.region, nonce]);

  const apply = useCallback((id, patch) => { if (patch.stage) setLanded(id); setDeals((ds) => (ds || []).map((d) => (d.id === id ? { ...d, ...patch } : d))); }, []);
  useEffect(() => { if (!landed) return undefined; const t = setTimeout(() => setLanded(null), 1400); return () => clearTimeout(t); }, [landed]);
  const onSaved = useCallback((row) => row && setDeals((ds) => (ds || []).map((d) => (d.id === row.id ? { ...d, ...row } : d))), []);
  const mover = useDealMover({ apply, onSaved, stages, approvalPct });

  const people = useMemo(() => {
    const by = {};
    (deals || []).forEach((d) => { if (d.owner) by[d.owner] = (by[d.owner] || 0) + (d.amount || 0); });
    return Object.entries(by).sort((a, b) => b[1] - a[1]).map(([name]) => ({ name }));
  }, [deals]);
  const shown = useMemo(() => (deals || []).filter((d) => d.stage_group === "open" && (!f.owners.length || f.owners.includes(d.owner)) && whenOk(d, f.when, range)), [deals, f.owners, f.when, range]);
  const byStage = useMemo(() => {
    const g = Object.fromEntries(cols.map((s) => [s.key, []]));
    shown.forEach((d) => { if (g[d.stage]) g[d.stage].push(d); });
    return g;
  }, [shown, cols]);
  const offBoard = shown.filter((d) => !cols.some((s) => s.key === d.stage)).length;

  // Keyboard: J/K (or ↓/↑) move the focus through the cards, ←/→ to the next column, Shift+←/→ move the deal a stage.
  const flat = useMemo(() => cols.flatMap((s) => (byStage[s.key] || []).slice(0, more[s.key] ? undefined : 40)), [cols, byStage, more]);
  useEffect(() => {
    const onKey = (e) => {
      if (/input|textarea|select/i.test(e.target.tagName) || e.target.isContentEditable || e.metaKey || e.ctrlKey || e.altKey) return;
      if (!boardRef.current || document.querySelector("[role=dialog]")) return;
      const i = flat.findIndex((d) => d.id === focus);
      const cur = flat[i];
      const focusTo = (d) => { if (!d) return; setFocus(d.id); boardRef.current.querySelector(`[data-deal="${d.id}"]`)?.focus(); };
      if (e.key === "j" || e.key === "J" || e.key === "ArrowDown") { e.preventDefault(); focusTo(flat[Math.min(flat.length - 1, i + 1)] || flat[0]); }
      else if (e.key === "k" || e.key === "K" || e.key === "ArrowUp") { e.preventDefault(); focusTo(flat[Math.max(0, i - 1)] || flat[0]); }
      else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && cur) {
        e.preventDefault();
        const ci = cols.findIndex((s) => s.key === cur.stage);
        const ni = ci + (e.key === "ArrowRight" ? 1 : -1);
        if (ni < 0 || ni >= cols.length) return;
        if (e.shiftKey) { if (canEdit) mover.move(cur, cols[ni].key); }
        else focusTo((byStage[cols[ni].key] || [])[0]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [flat, focus, cols, byStage, canEdit, mover]);

  const drop = (stageKey) => (e) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain");
    const d = (deals || []).find((x) => x.id === id);
    setOver(null);
    setDragging(null);
    if (d && canEdit) mover.move(d, stageKey);
  };
  const zone = (key) => ({
    onDragOver: (e) => { if (canEdit) { e.preventDefault(); setOver(key); } },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: drop(key),
  });

  if (!deals) return <Spinner />;
  const totalW = sum(shown, "weighted_amount");
  const biggest = Math.max(1, ...cols.map((s) => sum(byStage[s.key] || [], "amount")));
  return (
    <div ref={boardRef}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterBar f={f} people={people} meta={meta} me={meta?.scope?.me} />
        <p className="text-xs text-muted-foreground">
          {num(shown.length)} open deals · <CountUp value={money(sum(shown, "amount"))} className="font-medium text-foreground" /> · weighted <CountUp value={money(totalW)} className="font-medium text-foreground" />
          <span className="ml-2 hidden items-center gap-1 lg:inline-flex" title="J/K move between cards, ←/→ between columns, Shift+←/→ moves the deal, Enter opens it"><Keyboard className="h-3.5 w-3.5" /> J K ← → Shift</span>
        </p>
      </div>
      {pipeline === "all" && <p className="mt-2 text-xs text-muted-foreground">Showing every pipeline on Commercial's stages. Pick a pipeline above to see its own stage percentages.</p>}
      {capped && <p className="mt-2 text-xs text-amber-300">Only the biggest 3,000 deals are on the board. Narrow it with the filters.</p>}
      {offBoard > 0 && <p className="mt-2 text-xs text-muted-foreground">{offBoard} deal{offBoard > 1 ? "s are" : " is"} at a stage this pipeline doesn't use (see the List view).</p>}
      {!shown.length ? <EmptyState title="No open deals here" body="Change the filters, or add a deal from the + New menu." compact /> : (
        <div className="mt-4 flex gap-3 overflow-x-auto pb-4 [scrollbar-width:thin]" data-testid="crm-board">
          {cols.map((s, ci) => {
            const ds = byStage[s.key] || [];
            const limit = more[s.key] ? ds.length : 40;
            return (
              <Rise as="section" index={ci} key={s.key} {...zone(s.key)} className={cn("flex w-[272px] shrink-0 flex-col rounded-2xl border p-2 transition-[background-color,border-color,box-shadow] duration-200",
                over === s.key ? "border-teal/60 bg-teal/[0.08] shadow-[0_0_0_4px_rgb(20_184_166/0.12)]" : "border-line/[0.07] bg-line/[0.025]")} data-testid={`crm-col-${s.key}`}>
                <header className="px-1.5 pb-2 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="truncate text-sm font-medium">{s.label}</h3>
                    <span className="rounded-full border border-line/15 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground" title="Share of the value counted as weighted at this stage">{pct(s.pct)}</span>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">{ds.length} · {money(sum(ds, "amount"))} · <span className="text-foreground/80">{money(sum(ds, "weighted_amount"))} w</span></p>
                  <GrowBar className="mt-2 h-1" value={(100 * sum(ds, "amount")) / biggest} color={C.commit} delay={ci * 0.05} />
                </header>
                <div className="flex min-h-[80px] flex-col gap-2">
                  {ds.slice(0, limit).map((d) => (
                    <Card key={d.id} d={d} focused={focus === d.id} landed={landed === d.id} held={dragging?.id === d.id} onOpen={(x) => openDeal(x.id)} onFocus={setFocus} onDragStart={setDragging} onDragEnd={() => { setDragging(null); setOver(null); }} />
                  ))}
                  {ds.length > limit && <Button size="sm" variant="ghost" onClick={() => setMore({ ...more, [s.key]: true })}>Show {ds.length - limit} more</Button>}
                </div>
              </Rise>
            );
          })}
        </div>
      )}
      <AnimatePresence>
        {dragging && canEdit && (
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }} className="fixed inset-x-0 bottom-6 z-50 mx-auto flex w-fit gap-3" data-testid="crm-drop-zones">
            {won && <div {...zone("__won")} onDrop={drop(won.key)} className={cn("flex h-20 w-40 items-center justify-center gap-2 rounded-2xl border-2 border-dashed text-sm font-medium backdrop-blur",
              over === "__won" ? "border-emerald-400 bg-emerald-400/20 text-emerald-200" : "border-emerald-400/50 bg-background/80 text-emerald-300")}><Trophy className="h-4 w-4" /> Won</div>}
            {lost && <div {...zone("__lost")} onDrop={drop(lost.key)} className={cn("flex h-20 w-40 items-center justify-center gap-2 rounded-2xl border-2 border-dashed text-sm font-medium backdrop-blur",
              over === "__lost" ? "border-red-400 bg-red-400/20 text-red-200" : "border-red-400/50 bg-background/80 text-red-300")}><XCircle className="h-4 w-4" /> Lost</div>}
          </motion.div>
        )}
      </AnimatePresence>
      {mover.dialogs}
    </div>
  );
};

// --- List -------------------------------------------------------------------------------------------------------------

const SORTS = [{ key: "-amount", label: "Biggest first" }, { key: "close_date", label: "Closing soonest" }, { key: "-weighted_amount", label: "Most weighted" },
  { key: "-created_date", label: "Newest" }, { key: "-days_in_stage", label: "Longest in stage" }, { key: "name", label: "Name" }];

const InlineText = ({ value, onSave, placeholder, type = "text", className }) => {
  const [v, setV] = useState(value || "");
  useEffect(() => setV(value || ""), [value]);
  return (
    <Input type={type} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onClick={(e) => e.stopPropagation()}
      onBlur={() => { if ((v || "") !== (value || "")) onSave(v); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setV(value || ""); }}
      className={cn("h-8 border-transparent bg-transparent px-2 text-sm hover:border-line/15 focus-visible:border-line/30", className)} />
  );
};

const List = () => {
  const { meta, pipelines, pipeline, pipelineFilter, range, openDeal, approvalPct, canEdit, nonce } = useCrm();
  const f = useDealFilters();
  const [outcome, setOutcome] = useState(() => f.params.get("stage_group") ?? "open");
  const quality = f.params.get("quality") || undefined;
  const [sort, setSort] = useState("-amount");
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [sel, setSel] = useState(new Set());
  const [bulk, setBulk] = useState(false);
  const stages = useMemo(() => stagesOf(pipelines, pipeline === "all" ? "commercial" : pipeline), [pipelines, pipeline]);
  const query = useMemo(() => {
    const p = { ...pipelineFilter, stage_group: outcome || undefined, family: f.family || undefined, region: f.region || undefined, owner: f.owners.length ? f.owners : undefined,
      q: term || undefined, quality, sort, page, per_page: 50 };
    if (f.when === "period") Object.assign(p, { basis: "close_date", start: range.start, end: range.end });
    if (f.when === "next90") Object.assign(p, { basis: "close_date", start: todayIso(), end: addDays(todayIso(), 90) });
    return p;
  }, [pipelineFilter, outcome, f.family, f.region, f.owners, f.when, term, sort, page, range, quality]);
  const load = useCallback(() => fetchCrmDeals(query).then((r) => setData(f.when === "overdue" ? { ...r, deals: r.deals.filter((d) => d.overdue) } : r)).catch((e) => toast.error(formatApiError(e))), [query, f.when]);
  useEffect(() => { setData(null); load(); }, [load, nonce]);
  useEffect(() => { setPage(1); setSel(new Set()); }, [pipelineFilter, outcome, f.family, f.region, f.owners.join("|"), f.when, term, sort]); // eslint-disable-line react-hooks/exhaustive-deps

  const apply = useCallback((id, patch) => setData((r) => (r ? { ...r, deals: r.deals.map((d) => (d.id === id ? { ...d, ...patch } : d)) } : r)), []);
  const onSaved = useCallback((row) => row && apply(row.id, row), [apply]);
  const mover = useDealMover({ apply, onSaved, stages, approvalPct });
  const edit = async (d, body) => {
    apply(d.id, body);
    try { const r = await patchCrmDeal(d.id, body); onSaved({ ...r.deal, line_count: (r.deal?.lines || []).length }); toast.success("Saved"); }
    catch (e) { toast.error(formatApiError(e)); load(); }
  };
  const runBulk = async (body, label) => {
    const ids = [...sel];
    setBulk(true);
    let ok = 0;
    for (const id of ids) {
      // eslint-disable-next-line no-await-in-loop
      try { await patchCrmDeal(id, typeof body === "function" ? body((data?.deals || []).find((d) => d.id === id)) : body); ok += 1; } catch { /* counted below */ }
    }
    setBulk(false);
    setSel(new Set());
    if (ok === ids.length) toast.success(`${label} on ${ok} deal${ok > 1 ? "s" : ""}`); else toast.error(`${label} on ${ok} of ${ids.length} deals; the rest could not be changed`);
    load();
  };
  const exportCsv = () => crmExport("deals", query).then((b) => downloadBlob(b, "deals.csv")).catch((e) => toast.error(formatApiError(e)));
  const rows = data?.deals || [];
  const allOn = rows.length && rows.every((d) => sel.has(d.id));

  return (
    <div className="space-y-4">
      <FilterBar f={f} people={(meta?.owners || []).map((name) => ({ name }))} meta={meta} me={meta?.scope?.me} />
      <div className="flex flex-wrap items-center gap-2">
        <form onSubmit={(e) => { e.preventDefault(); setTerm(q); }}><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Deal or account" className={cn(inputCls, "w-[220px]")} data-testid="crm-list-search" /></form>
        <Segmented layoutId="crm-list-outcome" value={outcome} onChange={setOutcome} options={[{ key: "open", label: "Open" }, { key: "won", label: "Won" }, { key: "lost", label: "Lost" }, ...(outcome === "review" ? [{ key: "review", label: "No stage" }] : []), { key: "", label: "All" }]} />
        {quality && <button type="button" onClick={() => f.set({ quality: "" })} className="rounded-full border border-line/15 px-2.5 py-1 text-xs text-muted-foreground hover:bg-line/5">Missing details only ×</button>}
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)} className={selectCls}>{SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
        <Button variant="outline" size="sm" className="ml-auto" onClick={exportCsv}><Download /> CSV</Button>
      </div>
      {sel.size > 0 && canEdit && (
        <div className="admin-glass sticky top-20 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-teal/30 p-2 text-sm" data-testid="crm-bulk-bar">
          <span className="px-2">{sel.size} selected</span>
          <select aria-label="Reassign" className={cn(selectCls, "h-8")} value="" disabled={bulk} onChange={(e) => e.target.value && runBulk({ owner: e.target.value }, `Reassigned to ${e.target.value}`)}>
            <option value="">Reassign to…</option>{(meta?.owners || []).map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
          <select aria-label="Push close date" className={cn(selectCls, "h-8")} value="" disabled={bulk} onChange={(e) => {
            const n = Number(e.target.value);
            if (n) runBulk((d) => ({ close_date: addDays(d?.close_date && d.close_date > todayIso() ? d.close_date : todayIso(), n) }), `Close date pushed ${n} days`);
          }}>
            <option value="">Push close date…</option><option value="14">by 2 weeks</option><option value="30">by 30 days</option><option value="90">by 90 days</option>
          </select>
          <select aria-label="Forecast" className={cn(selectCls, "h-8")} value="" disabled={bulk} onChange={(e) => e.target.value && runBulk({ forecast_category: e.target.value }, "Forecast set")}>
            <option value="">Set forecast…</option>{Object.entries(meta?.forecast_categories || {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {bulk && <Loader2 className="h-4 w-4 animate-spin" />}
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSel(new Set())}>Clear</Button>
        </div>
      )}
      <Panel title={data ? `${num(data.total)} deals` : "Deals"} sub={data ? `${money(data.summary?.amount)} total · ${money(data.summary?.weighted_amount)} weighted` : "…"}>
        {!data ? <Spinner /> : !rows.length ? <EmptyState title="No deals match" body="Change the filters above." compact /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-sm" data-testid="crm-list-table">
              <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                {canEdit && <th className="w-8 py-2"><input type="checkbox" aria-label="Select all" checked={!!allOn} onChange={() => setSel(allOn ? new Set() : new Set(rows.map((d) => d.id)))} /></th>}
                <th className="py-2">Deal</th><th>Stage</th><th className="text-right">Amount</th><th className="text-right">Weighted</th><th>Close date</th><th>Forecast</th><th>Next step</th><th>Owner</th><th />
              </tr></thead>
              <tbody>{rows.map((d) => (
                <tr key={d.id} className={cn("border-t border-line/5 hover:bg-line/[0.03]", sel.has(d.id) && "bg-teal/[0.05]")}>
                  {canEdit && <td className="py-2"><input type="checkbox" aria-label={`Select ${d.name}`} checked={sel.has(d.id)} onChange={() => { const n = new Set(sel); if (n.has(d.id)) n.delete(d.id); else n.add(d.id); setSel(n); }} /></td>}
                  <td className="max-w-[260px] py-2">
                    <button type="button" className="block max-w-full truncate text-left font-medium hover:underline" onClick={() => openDeal(d.id)}>{d.name}</button>
                    <span className="block truncate text-xs text-muted-foreground">{d.company_name || "No account"} · <Link className="hover:underline" to={dealPath(d.id)}>open</Link></span>
                  </td>
                  <td>
                    {canEdit && d.stage_group !== "review" ? (
                      <select aria-label="Stage" className={cn(selectCls, "h-8 max-w-[170px] text-xs")} value={d.stage} onChange={(e) => mover.move(d, e.target.value)}>
                        {!stages.some((s) => s.key === d.stage) && <option value={d.stage}>{d.stage_label}</option>}
                        {stages.map((s) => <option key={s.key} value={s.key}>{s.label}{s.group === "open" ? ` (${pct(s.pct)})` : ""}</option>)}
                      </select>
                    ) : <span className="text-xs">{d.stage_label}</span>}
                  </td>
                  <td className="text-right font-mono tabular-nums">{money(d.amount)}</td>
                  <td className="text-right font-mono tabular-nums text-muted-foreground">{money(d.weighted_amount)}</td>
                  <td>{canEdit ? <InlineText type="date" value={d.close_date} onSave={(v) => edit(d, { close_date: v })} className={cn("w-[150px]", d.overdue && "text-red-300")} /> : fmtDate(d.close_date)}</td>
                  <td>{canEdit ? (
                    <select aria-label="Forecast" className={cn(selectCls, "h-8 text-xs")} value={d.forecast_category || ""} onChange={(e) => edit(d, { forecast_category: e.target.value })}>
                      {!d.forecast_category && <option value="">—</option>}{Object.entries(meta?.forecast_categories || {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>) : meta?.forecast_categories?.[d.forecast_category] || "—"}</td>
                  <td className="min-w-[180px]">{canEdit ? <InlineText value={d.next_step} placeholder="Add next step" onSave={(v) => edit(d, { next_step: v })} /> : d.next_step || "—"}</td>
                  <td className="whitespace-nowrap text-muted-foreground">{d.owner || "—"}</td>
                  <td><span className="inline-flex items-center gap-1"><RiskIcons deal={d} /><DealFlags deal={{ ...d, overdue: false, stalled: false }} /></span></td>
                </tr>
              ))}</tbody>
            </table>
            {data.total > data.per_page && (
              <div className="mt-4 flex items-center justify-end gap-2 text-sm">
                <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
                <span className="text-muted-foreground">Page {page} of {Math.ceil(data.total / data.per_page)}</span>
                <Button size="sm" variant="outline" disabled={page * data.per_page >= data.total} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            )}
          </div>
        )}
      </Panel>
      {mover.dialogs}
    </div>
  );
};

// --- Forecast ---------------------------------------------------------------------------------------------------------

const monthsIn = (r) => {
  const out = [];
  let [y, m] = r.start.split("-").map(Number);
  const [ey, em] = r.end.split("-").map(Number);
  while (y < ey || (y === ey && m <= em)) { out.push(`${y}-${String(m).padStart(2, "0")}`); m += 1; if (m > 12) { m = 1; y += 1; } }
  return out;
};
const monthLabel = (k) => new Date(`${k}-15T12:00:00`).toLocaleDateString(undefined, { month: "short", year: "2-digit" });

// A manager's call for one rep and quarter (PUT /forecast/call). Click to edit; Enter saves, Escape cancels; empty clears.
const CallCell = ({ row, period, onSaved }) => {
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState("");
  const save = async (amount) => {
    const before = row.call ?? null;
    setEdit(false);
    try {
      await putCrmForecastCall({ owner: row.owner, period, amount });
      onSaved(row.owner, amount);
      undoToast(amount == null ? `Call cleared for ${row.owner}` : `Call for ${row.owner}: ${money(amount, { short: false })}`, {
        onUndo: async () => { await putCrmForecastCall({ owner: row.owner, period, amount: before }); onSaved(row.owner, before); },
      });
    } catch (e) { toast.error(formatApiError(e)); }
  };
  if (edit) {
    return (
      <Input autoFocus type="number" min="0" value={val} onChange={(e) => setVal(e.target.value)} className={cn(inputCls, "h-7 w-28 text-right")} aria-label={`Forecast call for ${row.owner}`}
        onBlur={() => setEdit(false)} onKeyDown={(e) => { if (e.key === "Enter") save(val === "" ? null : Number(val)); if (e.key === "Escape") setEdit(false); }} />
    );
  }
  return (
    <button type="button" onClick={() => { setVal(row.call ?? ""); setEdit(true); }} title={row.call_by ? `Set by ${row.call_by}${row.call_note ? `: ${row.call_note}` : ""}` : "Set your call for this rep"}
      className="rounded px-1 font-mono tabular-nums hover:bg-line/10">{row.call != null ? money(row.call) : <span className="text-muted-foreground">Set</span>}</button>
  );
};

export const Forecast = () => {
  const { meta, pipelineFilter, pipeline, period, range, nonce, openDeal } = useCrm();
  const [calls, setCalls] = useState({});
  const ink = useChartInk();
  const [data, setData] = useState(null);
  useEffect(() => {
    setData(null);
    const span = { basis: "close_date", start: range.start, end: range.end };
    Promise.all([
      fetchAllDeals({ ...pipelineFilter, stage_group: "open", ...span }),
      fetchAllDeals({ ...pipelineFilter, stage_group: "won", basis: "closed_on", start: range.start, end: range.end }),
      fetchCrmQuotas({}).catch(() => ({ quotas: [] })),
      fetchTeam().catch(() => ({ members: [] })),
      fetchCrmAnalytics({ ...pipelineFilter, group: "family", basis: "close_date", preset: "custom", start: range.start, end: range.end, stage_group: "open", sort: "weighted_amount", limit: 50 }).catch(() => null),
      fetchCrmForecast({ period, pipeline: pipeline === "all" ? undefined : pipeline }).catch(() => null),
    ]).then(([open, won, q, team, fam, server]) => {
      setCalls(Object.fromEntries((server?.by_rep || []).map((r) => [r.owner, { call: r.call ?? null, call_by: r.call_by, call_note: r.call_note }])));
      setData({ open: open.deals, won: won.deals, quotas: q.quotas || [], team: team.members || [], fam, server });
    })
      .catch((e) => toast.error(formatApiError(e)));
  }, [pipelineFilter, range, nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const v = useMemo(() => {
    if (!data) return null;
    const { open, won, quotas, team } = data;
    const cat = (c) => open.filter((d) => d.forecast_category === c);
    const wonAmt = sum(won, "amount");
    const commit = sum(cat("commit"), "amount");
    const best = sum(cat("best_case"), "amount");
    const weighted = sum(open, "weighted_amount");
    const reps = {};
    const row = (o) => (reps[o] = reps[o] || { owner: o, won: 0, commit: 0, best: 0, weighted: 0, open: 0, count: 0 });
    won.forEach((d) => { row(d.owner || "Not recorded").won += d.amount || 0; });
    open.forEach((d) => {
      const r = row(d.owner || "Not recorded");
      r.open += d.amount || 0; r.weighted += d.weighted_amount || 0; r.count += 1;
      if (d.forecast_category === "commit") r.commit += d.amount || 0;
      if (d.forecast_category === "best_case") r.best += d.amount || 0;
    });
    const repRows = Object.values(reps).map((r) => {
      const email = emailFor(r.owner, team, quotas);
      const quota = email ? quotaTarget(quotas, range.quotaKey, [email]) : null;
      return { ...r, quota, attainment: quota ? r.won / quota : null, coverage: quota && quota > r.won ? r.open / (quota - r.won) : null };
    }).sort((a, b) => (b.won + b.weighted) - (a.won + a.weighted));
    const target = pipelineFilter.pipeline ? null : quotaTarget(quotas, range.quotaKey);
    const months = monthsIn(range).map((m) => {
      const inM = (d) => (d.close_date || "").startsWith(m);
      return { month: monthLabel(m), won: sum(won.filter((d) => (d.closed_on || "").startsWith(m)), "amount"), commit: sum(cat("commit").filter(inM), "amount"),
        best: sum(cat("best_case").filter(inM), "amount"), pipeline: sum(open.filter((d) => inM(d) && !["commit", "best_case"].includes(d.forecast_category)), "amount"),
        weighted: sum(open.filter(inM), "weighted_amount"), target: target ? target / monthsIn(range).length : null };
    });
    const top = [...open].sort((a, b) => (b.weighted_amount || 0) - (a.weighted_amount || 0)).slice(0, 8);
    return { wonAmt, commit, best, weighted, repRows, target, months, top, openAmt: sum(open, "amount") };
  }, [data, range, pipelineFilter]);

  if (!v) return <Spinner />;
  // Calls are per rep and quarter, set by the rep's manager or an admin, once the server has the forecast endpoint.
  const callable = !!data.server && /^\d{4}-Q[1-4]$/.test(range.quotaKey || "") && meta?.scope?.scope !== "own";
  const saveCall = (owner, amount) => setCalls((c) => ({ ...c, [owner]: { ...(c[owner] || {}), call: amount } }));
  const left = v.target != null ? Math.max(0, v.target - v.wonAmt) : null;
  return (
    <div className="space-y-6" data-testid="crm-forecast">
      {data.server?.quality && <QualityNote quality={data.server.quality} testId="crm-forecast-quality" />}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Commit" value={money(v.wonAmt + v.commit)} sub={`Won ${money(v.wonAmt)} + commit ${money(v.commit)}`} accent={C.commit} testId="crm-fc-commit" />
        <KpiCard label="Best case" value={money(v.wonAmt + v.commit + v.best)} sub={`Adds best case ${money(v.best)}`} accent={C.best} />
        <KpiCard label="Weighted" value={money(v.wonAmt + v.weighted)} sub={`Won + ${money(v.weighted)} weighted open`} accent={C.weighted} />
        <KpiCard label="Left to target" value={left != null ? money(left) : "No target"} sub={v.target != null ? `Target ${money(v.target)} · ${range.daysLeft} days left` : "Set quotas in Settings > CRM"} accent={C.target} />
      </div>
      {v.target != null && (
        <Panel title={`${range.label} against target`}>
          <PaceBar target={v.target} won={v.wonAmt} commit={v.commit} best={v.best} pace={range.elapsed} format={(x) => money(x)} label="Target" />
        </Panel>
      )}
      <Panel title="What closes when" sub="Open deals by expected close month, stacked by forecast category; won by the month it closed.">
        <div className="h-72">
          <ResponsiveContainer>
            <ComposedChart data={v.months} margin={{ left: 8, right: 8, top: 8 }}>
              <CartesianGrid stroke={ink.grid} vertical={false} />
              <XAxis dataKey="month" tick={{ fill: ink.ink, fontSize: 11 }} tickLine={false} axisLine={false} />
              <YAxis tickFormatter={(x) => money(x)} tick={{ fill: ink.ink, fontSize: 11 }} tickLine={false} axisLine={false} width={60} />
              <Tooltip formatter={(x) => money(x, { short: false })} contentStyle={{ background: ink.ring, border: "none", borderRadius: 12 }} cursor={{ fill: ink.grid }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="won" name="Won" stackId="f" fill={C.won} />
              <Bar dataKey="commit" name="Commit" stackId="f" fill={C.commit} />
              <Bar dataKey="best" name="Best case" stackId="f" fill={C.best} />
              <Bar dataKey="pipeline" name="Pipeline" stackId="f" fill={C.pipeline} radius={[4, 4, 0, 0]} />
              <Line dataKey="weighted" name="Weighted" stroke={C.weighted} strokeWidth={2} dot={false} />
              {v.target != null && <Line dataKey="target" name="Target" stroke={C.target} strokeDasharray="5 4" strokeWidth={2} dot={false} />}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </Panel>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel title="By rep" sub={`Quota from Settings > CRM; coverage is open pipeline over what is left to win.${callable ? " Call is your own number for the rep this quarter." : ""}`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm" data-testid="crm-fc-reps">
              <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                <th className="py-2">Rep</th><th className="text-right">Quota</th><th className="text-right">Won</th><th className="w-28">Attainment</th><th className="text-right">Commit</th><th className="text-right">Best case</th><th className="text-right">Weighted</th><th className="text-right">Coverage</th>{callable && <th className="text-right">Call</th>}
              </tr></thead>
              <tbody>{v.repRows.map((r) => (
                <tr key={r.owner} className="border-t border-line/5">
                  <td className="py-2"><span className="inline-flex items-center gap-2"><Avatar name={r.owner} size={22} />{r.owner}</span></td>
                  <td className="text-right font-mono tabular-nums">{r.quota != null ? money(r.quota) : "—"}</td>
                  <td className="text-right font-mono tabular-nums">{money(r.won)}</td>
                  <td>{r.attainment != null ? (
                    <span className="flex items-center gap-2"><span className="h-1.5 flex-1 rounded-full bg-line/10"><span className="block h-full rounded-full" style={{ width: `${Math.min(100, r.attainment * 100)}%`, background: r.attainment >= range.elapsed ? C.won : C.target }} /></span><span className="font-mono text-xs">{pct(r.attainment)}</span></span>
                  ) : <span className="text-xs text-muted-foreground">No quota</span>}</td>
                  <td className="text-right font-mono tabular-nums">{money(r.commit)}</td>
                  <td className="text-right font-mono tabular-nums">{money(r.best)}</td>
                  <td className="text-right font-mono tabular-nums">{money(r.weighted)}</td>
                  <td className="text-right font-mono tabular-nums">{r.coverage != null ? `${r.coverage.toFixed(1)}×` : "—"}</td>
                  {callable && <td className="text-right"><CallCell row={{ owner: r.owner, ...(calls[r.owner] || {}) }} period={range.quotaKey} onSaved={saveCall} /></td>}
                </tr>
              ))}</tbody>
            </table>
          </div>
        </Panel>
        <div className="space-y-6">
          <Panel title="By product line" sub="Weighted open value from the deals' product lines.">
            {!data.fam?.rows?.length ? <p className="text-sm text-muted-foreground">No open deals in this period.</p> : (
              <ul className="space-y-2">{data.fam.rows.map((r) => {
                const max = Math.max(...data.fam.rows.map((x) => x.open_amount || 0), 1);
                return (
                  <li key={r.label} className="text-sm">
                    <div className="flex justify-between gap-2"><span className="truncate">{r.label}</span><span className="font-mono text-xs tabular-nums">{money(r.weighted_amount)} <span className="text-muted-foreground">of {money(r.open_amount)}</span></span></div>
                    <div className="relative mt-1 h-1.5 rounded-full bg-line/10">
                      <span className="absolute inset-y-0 left-0 rounded-full bg-line/25" style={{ width: `${((r.open_amount || 0) / max) * 100}%` }} />
                      <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${((r.weighted_amount || 0) / max) * 100}%`, background: C.weighted }} />
                    </div>
                  </li>
                );
              })}</ul>
            )}
          </Panel>
          <Panel title="Biggest weighted deals in the period">
            <ul className="space-y-1">{v.top.map((d) => (
              <li key={d.id}><button type="button" onClick={() => openDeal(d.id)} className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-line/5">
                <span className="min-w-0"><span className="block truncate">{d.name}</span><span className="text-xs text-muted-foreground">{d.stage_label} · {fmtDate(d.close_date)}</span></span>
                <span className="shrink-0 font-mono text-xs">{money(d.weighted_amount)}</span>
              </button></li>
            ))}</ul>
            {!v.top.length && <p className="text-sm text-muted-foreground">Nothing expected to close in this period.</p>}
          </Panel>
        </div>
      </div>
      {meta?.scope?.scope === "own" && <p className="text-xs text-muted-foreground">Your own deals only.</p>}
    </div>
  );
};

// --- Page -------------------------------------------------------------------------------------------------------------

export default function CrmPipeline() {
  const [params, setParams] = useSearchParams();
  const view = params.get("view") || "board";
  return (
    <div>
      <Segmented layoutId="crm-pipeline-view" value={view} size="md" onChange={(v) => { const n = new URLSearchParams(params); if (v === "board") n.delete("view"); else n.set("view", v); setParams(n, { replace: true }); }} options={VIEWS} testIdPrefix="crm-view" />
      <div className="mt-5">
        {view === "board" && <Board />}
        {view === "list" && <List />}
        {view === "forecast" && <Forecast />}
      </div>
    </div>
  );
}
