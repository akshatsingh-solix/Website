// Settings > CRM: pipelines and stage %, the product catalogue and product lines, weighting (product-line overrides
// and rep factors), quotas, rules (approval threshold, signal thresholds) and your notification preferences.
// Everything but notifications is for admins. The section lives in the URL (?tab=).
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Loader2, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  createCrmProduct, fetchCrmProductsAll, fetchCrmQuotas, fetchCrmWeighting, fetchInboxPrefs, formatApiError, patchCrmProduct, saveCrmPipelines,
  saveCrmProductLines, saveCrmQuotas, saveCrmSettings, saveCrmWeighting, saveInboxPrefs,
} from "@/lib/adminApi";
import { Badge, Panel, inputCls, selectCls } from "@/components/admin/kit";
import { Segmented } from "@/components/admin/motion";
import { money } from "@/components/admin/crmKit";
import { useCrm } from "@/components/admin/crm/crmShared";
import { FieldsAdmin } from "@/components/admin/crm/CustomFields";

const TABS = [
  { key: "pipelines", label: "Pipelines" }, { key: "products", label: "Products" }, { key: "weighting", label: "Weighting" },
  { key: "quotas", label: "Quotas" }, { key: "fields", label: "Fields" }, { key: "rules", label: "Rules" }, { key: "notifications", label: "Notifications" },
];
const FORECAST = [["", "From the stage"], ["commit", "Commit"], ["best_case", "Best case"], ["pipeline", "Pipeline"], ["omitted", "Omitted"]];
const MODES = [["off", "Off"], ["manual", "Set by hand"], ["learned", "Learned from history"]];
const Spinner = () => <div className="grid h-40 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>;
const toPct = (v) => (v === null || v === undefined || v === "" ? "" : String(Math.round(Number(v) * 1000) / 10));
const fromPct = (v) => (v === "" || v === null || v === undefined ? null : Math.min(100, Math.max(0, Number(v))) / 100);
const fail = (e) => toast.error(formatApiError(e));
const cellCls = cn(inputCls, "h-8 px-2 text-sm");

// --- Pipelines ----------------------------------------------------------------------------------------------------------

const PipelineCard = ({ p, onSaved }) => {
  const [d, setD] = useState(p);
  const [busy, setBusy] = useState(false);
  useEffect(() => setD(p), [p]);
  const dirty = JSON.stringify(d) !== JSON.stringify(p);
  const setStage = (key, patch) => setD({ ...d, stages: d.stages.map((s) => (s.key === key ? { ...s, ...patch } : s)) });
  const save = async () => {
    setBusy(true);
    try {
      const body = { key: p.key };
      ["name", "active", "open_cap", "require_lines_from", "rep_factor_mode"].forEach((k) => { if (d[k] !== p[k] && d[k] !== undefined && d[k] !== "") body[k] = d[k]; });
      if (body.open_cap !== undefined) body.open_cap = body.open_cap === null ? undefined : Math.min(1, Math.max(0.5, body.open_cap));
      const stages = d.stages.filter((s, i) => JSON.stringify(s) !== JSON.stringify(p.stages[i])).map((s) => {
        const out = { key: s.key, label: s.label };
        if (s.group === "open" && s.pct !== null && s.pct !== undefined) out.pct = s.pct;
        if (s.forecast_category_default) out.forecast_category_default = s.forecast_category_default;
        return out;
      });
      if (stages.length) body.stages = stages;
      await saveCrmPipelines([body]);
      toast.success(`${d.name} saved. Deals are re-weighed in the background.`);
      onSaved();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const open = (d.stages || []).filter((s) => s.group === "open");
  return (
    <Panel title={p.name} sub={`${p.deals ?? 0} deals${p.unmapped ? " · made from an unknown name in the import" : ""}`} testId={`crm-pipeline-${p.key}`}
      action={<div className="flex items-center gap-3">
        <label className="flex items-center gap-2 text-xs text-muted-foreground"><Switch checked={d.active !== false} onCheckedChange={(v) => setD({ ...d, active: v })} /> In use</label>
        <Button size="sm" disabled={!dirty || busy} onClick={save}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save</Button>
      </div>}>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs text-muted-foreground">Name<Input className={cn(inputCls, "mt-1")} value={d.name || ""} onChange={(e) => setD({ ...d, name: e.target.value })} /></label>
        <label className="text-xs text-muted-foreground">Product lines required from
          <select className={cn(selectCls, "mt-1 block w-full")} value={d.require_lines_from || ""} onChange={(e) => setD({ ...d, require_lines_from: e.target.value })}>
            <option value="">Not required</option>{open.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">Open deals count at most (%)
          <Input type="number" min="50" max="100" className={cn(inputCls, "mt-1")} value={d.open_cap === null ? "" : toPct(d.open_cap ?? 0.95)} onChange={(e) => setD({ ...d, open_cap: fromPct(e.target.value) })} />
        </label>
        <label className="text-xs text-muted-foreground">Rep factors
          <select className={cn(selectCls, "mt-1 block w-full")} value={d.rep_factor_mode || "manual"} onChange={(e) => setD({ ...d, rep_factor_mode: e.target.value })}>
            {MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-2">Stage</th><th>Chance to win (%)</th><th>Forecast category</th><th>Digiprise stage</th></tr></thead>
          <tbody>{(d.stages || []).map((s) => (
            <tr key={s.key} className="border-t border-line/5">
              <td className="py-1.5 pr-2"><Input className={cellCls} value={s.label || ""} onChange={(e) => setStage(s.key, { label: e.target.value })} /></td>
              <td className="pr-2">{s.group === "open"
                ? <Input type="number" min="0" max="100" className={cn(cellCls, "w-24")} value={toPct(s.pct)} onChange={(e) => setStage(s.key, { pct: fromPct(e.target.value) })} />
                : <span className="text-muted-foreground">{s.group === "won" ? "100 (won)" : "0 (closed)"}</span>}</td>
              <td className="pr-2">{s.group === "open" && (
                <select className={cn(selectCls, "h-8")} value={s.forecast_category_default || ""} onChange={(e) => setStage(s.key, { forecast_category_default: e.target.value || undefined })}>
                  {FORECAST.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              )}</td>
              <td className="text-xs text-muted-foreground">{s.digiprise_stage_id || "—"}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Panel>
  );
};

const Pipelines = () => {
  const { pipelines, refresh } = useCrm();
  if (!pipelines?.length) return <Spinner />;
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">Weighted value of a line = its USD value × the stage chance (or the product line's override) × the rep factor, capped for open deals. Won counts 100%, lost 0%.</p>
      {pipelines.map((p) => <PipelineCard key={p.key} p={p} onSaved={refresh} />)}
    </div>
  );
};

// --- Products and product lines -----------------------------------------------------------------------------------------

const ProductRow = ({ p, families, onSaved }) => {
  const [d, setD] = useState(p);
  const [busy, setBusy] = useState(false);
  useEffect(() => setD(p), [p]);
  const dirty = ["name", "family", "kind", "list_price", "unit", "active", "aliases"].some((k) => JSON.stringify(d[k]) !== JSON.stringify(p[k]));
  const save = async (patch) => {
    setBusy(true);
    const body = patch || Object.fromEntries(["name", "family", "kind", "list_price", "unit", "active", "aliases"].filter((k) => JSON.stringify(d[k]) !== JSON.stringify(p[k])).map((k) => [k, d[k]]));
    try { await patchCrmProduct(p.id, body); toast.success(`${d.name} saved`); onSaved(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <tr className={cn("border-t border-line/5", d.active === false && "opacity-60")}>
      <td className="py-1.5 pr-2"><Input className={cellCls} value={d.name || ""} onChange={(e) => setD({ ...d, name: e.target.value })} /></td>
      <td className="pr-2"><select className={cn(selectCls, "h-8")} value={d.family || ""} onChange={(e) => setD({ ...d, family: e.target.value })}>{families.map((f) => <option key={f.name} value={f.name}>{f.name}</option>)}</select></td>
      <td className="pr-2"><select className={cn(selectCls, "h-8")} value={d.kind || "license"} onChange={(e) => setD({ ...d, kind: e.target.value })}><option value="license">Licence</option><option value="service">Service</option><option value="support">Support</option></select></td>
      <td className="pr-2"><Input type="number" min="0" className={cn(cellCls, "w-28")} value={d.list_price ?? ""} onChange={(e) => setD({ ...d, list_price: e.target.value === "" ? null : Number(e.target.value) })} /></td>
      <td className="pr-2"><Input className={cn(cellCls, "w-48")} value={(d.aliases || []).join(", ")} placeholder="Other names" onChange={(e) => setD({ ...d, aliases: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} /></td>
      <td className="pr-2 text-right tabular-nums text-muted-foreground">{p.deals || 0}</td>
      <td className="whitespace-nowrap text-right">
        {dirty && <Button size="sm" variant="ghost" disabled={busy} onClick={() => save()}>{busy ? <Loader2 className="animate-spin" /> : <Save />}</Button>}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => save({ active: d.active === false })}>{d.active === false ? "Switch on" : "Switch off"}</Button>
      </td>
    </tr>
  );
};

const Products = () => {
  const [data, setData] = useState(undefined);
  const [add, setAdd] = useState({ name: "", family: "", kind: "license", list_price: "" });
  const [line, setLine] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => fetchCrmProductsAll().then(setData).catch((e) => { fail(e); setData({ products: [], families: [] }); }), []);
  useEffect(() => { load(); }, [load]);
  if (!data) return <Spinner />;
  const fams = data.families || [];
  const activeFams = fams.filter((f) => f.active !== false);
  const create = async () => {
    setBusy(true);
    try {
      await createCrmProduct({ name: add.name.trim(), family: add.family || activeFams[0]?.name, kind: add.kind, ...(add.list_price !== "" ? { list_price: Number(add.list_price) } : {}) });
      toast.success("Product added");
      setAdd({ name: "", family: add.family, kind: "license", list_price: "" });
      load();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const saveLines = async (lines) => {
    try { await saveCrmProductLines(lines); load(); } catch (e) { fail(e); }
  };
  return (
    <div className="space-y-6">
      <Panel title="Product lines" sub="Every product belongs to one line. The default lines can be switched off but not removed.">
        <ul className="flex flex-wrap gap-2" data-testid="crm-product-lines">{fams.map((f) => (
          <li key={f.name} className={cn("inline-flex items-center gap-2 rounded-full border border-line/15 px-3 py-1 text-sm", f.active === false && "opacity-60")}>
            {f.name}<span className="text-xs text-muted-foreground">{f.products || 0}</span>
            <Switch checked={f.active !== false} onCheckedChange={(v) => saveLines([{ name: f.name, active: v }])} aria-label={`${f.name} in use`} />
          </li>
        ))}</ul>
        <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (line.trim()) { saveLines([{ name: line.trim(), active: true }]); setLine(""); } }}>
          <Input className={cn(inputCls, "max-w-xs")} value={line} onChange={(e) => setLine(e.target.value)} placeholder="New product line" maxLength={80} />
          <Button type="submit" size="sm" variant="outline" disabled={!line.trim()}><Plus /> Add line</Button>
        </form>
      </Panel>
      <Panel title="Product catalogue" sub={`${data.products.length} products. Deal lines use these names; other names help match imported text.`}>
        <div className="mb-4 flex flex-wrap items-end gap-2">
          <Input className={cn(inputCls, "w-56")} value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} placeholder="New product name" />
          <select className={selectCls} value={add.family || activeFams[0]?.name || ""} onChange={(e) => setAdd({ ...add, family: e.target.value })}>{activeFams.map((f) => <option key={f.name} value={f.name}>{f.name}</option>)}</select>
          <select className={selectCls} value={add.kind} onChange={(e) => setAdd({ ...add, kind: e.target.value })}><option value="license">Licence</option><option value="service">Service</option><option value="support">Support</option></select>
          <Input type="number" min="0" className={cn(inputCls, "w-32")} value={add.list_price} onChange={(e) => setAdd({ ...add, list_price: e.target.value })} placeholder="List price" />
          <Button size="sm" disabled={busy || !add.name.trim() || !activeFams.length} onClick={create}>{busy ? <Loader2 className="animate-spin" /> : <Plus />} Add product</Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm" data-testid="crm-product-table">
            <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-2">Product</th><th>Line</th><th>Kind</th><th>List price</th><th>Other names</th><th className="text-right">Deals</th><th /></tr></thead>
            <tbody>{data.products.map((p) => <ProductRow key={p.id} p={p} families={fams} onSaved={load} />)}</tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
};

// --- Weighting: product-line overrides, rep factors, mode per pipeline ---------------------------------------------------

const Weighting = () => {
  const { settings } = useCrm();
  const [w, setW] = useState(undefined);
  const [d, setD] = useState(null);
  const [pl, setPl] = useState("");
  const [owner, setOwner] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => fetchCrmWeighting().then((r) => {
    setW(r);
    setD({ family_overrides: r.family_overrides || {}, rep_factors: r.rep_factors || {}, rep_factor_mode: r.rep_factor_mode || {} });
    setPl((cur) => cur || r.pipelines?.[0]?.key || "");
  }).catch((e) => { fail(e); setW(null); }), []);
  useEffect(() => { load(); }, [load]);
  if (w === null) return <p className="text-sm text-muted-foreground">Weighting is not available.</p>;
  if (!w || !d) return <Spinner />;
  const pipe = w.pipelines.find((p) => p.key === pl) || w.pipelines[0];
  const open = (pipe?.stages || []).filter((s) => s.group === "open");
  const dirty = JSON.stringify(d) !== JSON.stringify({ family_overrides: w.family_overrides || {}, rep_factors: w.rep_factors || {}, rep_factor_mode: w.rep_factor_mode || {} });
  const setOverride = (fam, stage, val) => {
    const fo = JSON.parse(JSON.stringify(d.family_overrides));
    const p = (fo[pipe.key] = fo[pipe.key] || {});
    const f = (p[fam] = p[fam] || {});
    if (val === null) delete f[stage]; else f[stage] = val;
    if (!Object.keys(f).length) delete p[fam];
    setD({ ...d, family_overrides: fo });
  };
  const setFactor = (o, fam, val) => {
    const rf = JSON.parse(JSON.stringify(d.rep_factors));
    rf[o] = rf[o] || {};
    if (val === null) delete rf[o][fam]; else rf[o][fam] = val;
    setD({ ...d, rep_factors: rf });
  };
  const save = async () => {
    setBusy(true);
    try {
      const factors = Object.fromEntries(Object.entries(d.rep_factors).map(([o, per]) => [o, Object.fromEntries(Object.entries(per).filter(([, v]) => v >= 0.5 && v <= 2))]));
      await saveCrmWeighting({ family_overrides: d.family_overrides, rep_factors: factors, rep_factor_mode: d.rep_factor_mode });
      toast.success("Weighting saved. Deals are re-weighed in the background.");
      load();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const owners = Object.keys(d.rep_factors).sort();
  const seen = (settings?.owners_seen || []).filter((o) => !owners.includes(o));
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-sm text-muted-foreground">{w.rule}</p>
        <Button disabled={!dirty || busy} onClick={save} data-testid="crm-weighting-save">{busy ? <Loader2 className="animate-spin" /> : <Save />} Save weighting</Button>
      </div>
      <Panel title="Rep factors by pipeline" sub="Off: no rep factor. Set by hand: the factors below. Learned: from each rep's past win rate.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{w.pipelines.map((p) => (
          <label key={p.key} className="text-xs text-muted-foreground">{p.name}
            <select className={cn(selectCls, "mt-1 block w-full")} value={d.rep_factor_mode[p.key] || "manual"} onChange={(e) => setD({ ...d, rep_factor_mode: { ...d.rep_factor_mode, [p.key]: e.target.value } })}>
              {MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
        ))}</div>
      </Panel>
      <Panel title="Product-line overrides" sub="A different chance to win for one product line at a stage. Leave blank to use the stage's own %."
        action={<select className={selectCls} value={pipe?.key || ""} onChange={(e) => setPl(e.target.value)} aria-label="Pipeline">{w.pipelines.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select>}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="crm-overrides">
            <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-2">Product line</th>{open.map((s) => <th key={s.key} className="px-1">{s.label}</th>)}</tr></thead>
            <tbody>{w.families.map((fam) => (
              <tr key={fam} className="border-t border-line/5">
                <td className="py-1.5 pr-2">{fam}</td>
                {open.map((s) => (
                  <td key={s.key} className="px-1"><Input type="number" min="0" max="100" className={cn(cellCls, "w-20")} placeholder={toPct(s.pct)}
                    value={toPct(d.family_overrides[pipe.key]?.[fam]?.[s.key])} onChange={(e) => setOverride(fam, s.key, fromPct(e.target.value))} /></td>
                ))}
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Panel>
      <Panel title="Rep factors" sub="Multiply a rep's weighted value per product line, from 0.5 to 2. Blank or 1 means no change.">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-2">Rep</th>{w.families.map((f) => <th key={f} className="px-1">{f}</th>)}<th /></tr></thead>
            <tbody>{owners.map((o) => (
              <tr key={o} className="border-t border-line/5">
                <td className="py-1.5 pr-2">{o}</td>
                {w.families.map((f) => (
                  <td key={f} className="px-1"><Input type="number" step="0.05" min="0.5" max="2" className={cn(cellCls, "w-20")} placeholder="1"
                    value={d.rep_factors[o]?.[f] ?? ""} onChange={(e) => setFactor(o, f, e.target.value === "" ? null : Number(e.target.value))} /></td>
                ))}
                <td><Button size="icon" variant="ghost" aria-label={`Remove ${o}`} onClick={() => { const rf = { ...d.rep_factors }; delete rf[o]; setD({ ...d, rep_factors: rf }); }}><Trash2 className="h-4 w-4" /></Button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (owner.trim()) { setD({ ...d, rep_factors: { ...d.rep_factors, [owner.trim()]: {} } }); setOwner(""); } }}>
          <Input list="crm-owner-list" className={cn(inputCls, "max-w-xs")} value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Rep name as on deals" />
          <datalist id="crm-owner-list">{seen.map((o) => <option key={o} value={o} />)}</datalist>
          <Button type="submit" size="sm" variant="outline" disabled={!owner.trim()}><Plus /> Add rep</Button>
        </form>
        {w.learned && Object.keys(w.learned).length > 0 && <p className="mt-3 text-xs text-muted-foreground">Learned factors last updated {w.learned.updated_at ? w.learned.updated_at.slice(0, 10) : "—"}.</p>}
      </Panel>
    </div>
  );
};

// --- Quotas -------------------------------------------------------------------------------------------------------------

const qkey = (q) => `${(q.owner_email || "").toLowerCase()}|${q.period}|${q.family || ""}`;
const thisQuarter = () => { const d = new Date(); return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`; };

const Quotas = () => {
  const [data, setData] = useState(undefined);
  const [rows, setRows] = useState([]);
  const [fams, setFams] = useState([]);
  const [busy, setBusy] = useState(false);
  const [period, setPeriod] = useState("");
  const load = useCallback(() => fetchCrmQuotas().then((r) => { setData(r); setRows((r.quotas || []).map((q) => ({ ...q, _k: qkey(q) }))); }).catch((e) => { fail(e); setData({ quotas: [], team: [] }); }), []);
  useEffect(() => { load(); fetchCrmProductsAll().then((r) => setFams((r.families || []).filter((f) => f.active !== false).map((f) => f.name))).catch(() => {}); }, [load]);
  const periods = useMemo(() => [...new Set(rows.map((r) => r.period).filter(Boolean))].sort().reverse(), [rows]);
  if (!data) return <Spinner />;
  const shown = rows.filter((r) => !period || r.period === period || r._new);
  const set = (i, patch) => setRows(rows.map((r) => (r === shown[i] ? { ...r, ...patch } : r)));
  const save = async () => {
    const before = new Map((data.quotas || []).map((q) => [qkey(q), q]));
    const now = rows.filter((r) => !r._gone && r.owner_email && r.period);
    const nowKeys = new Set(now.map(qkey));
    const out = now.filter((r) => { const b = before.get(qkey(r)); return !b || Number(b.amount_usd) !== Number(r.amount_usd || 0); })
      .map((r) => ({ owner_email: r.owner_email.trim().toLowerCase(), period: r.period.trim(), amount_usd: Number(r.amount_usd || 0), ...(r.family ? { family: r.family } : {}) }));
    // A row removed, or whose owner, period or line changed: clear the old one (0 removes).
    before.forEach((b, k) => { if (!nowKeys.has(k)) out.push({ owner_email: b.owner_email, period: b.period, amount_usd: 0, ...(b.family ? { family: b.family } : {}) }); });
    if (!out.length) { toast("Nothing changed"); return; }
    setBusy(true);
    try { await saveCrmQuotas(out); toast.success("Quotas saved"); load(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const team = (data.team || []).filter((t) => !period || t.period === period);
  return (
    <Panel title="Quotas" sub="Per rep and period (2026-Q1, 2026-03 or 2026), optionally per product line. Amounts in USD."
      action={<div className="flex items-center gap-2">
        <select className={selectCls} value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Period"><option value="">All periods</option>{periods.map((p) => <option key={p} value={p}>{p}</option>)}</select>
        <Button size="sm" variant="outline" onClick={() => setRows([...rows, { owner_email: "", period: period || thisQuarter(), amount_usd: "", family: "", _new: true }])}><Plus /> Add</Button>
        <Button size="sm" disabled={busy} onClick={save} data-testid="crm-quotas-save">{busy ? <Loader2 className="animate-spin" /> : <Save />} Save</Button>
      </div>}>
      {team.length > 0 && <p className="mb-3 text-sm text-muted-foreground">Team: {team.map((t) => `${t.period} ${money(t.amount_usd)}`).join(" · ")}</p>}
      {!shown.length ? <p className="text-sm text-muted-foreground">No quotas yet. Add one per rep and period.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm" data-testid="crm-quota-table">
            <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><th className="py-2">Rep email</th><th>Period</th><th>Product line</th><th>Amount (USD)</th><th /></tr></thead>
            <tbody>{shown.map((r, i) => (
              <tr key={r._k || `new${i}`} className={cn("border-t border-line/5", r._gone && "opacity-40 line-through")}>
                <td className="py-1.5 pr-2"><Input type="email" className={cellCls} value={r.owner_email} onChange={(e) => set(i, { owner_email: e.target.value })} /></td>
                <td className="pr-2"><Input className={cn(cellCls, "w-28")} value={r.period} onChange={(e) => set(i, { period: e.target.value })} placeholder="2026-Q1" /></td>
                <td className="pr-2"><select className={cn(selectCls, "h-8")} value={r.family || ""} onChange={(e) => set(i, { family: e.target.value })}><option value="">All lines</option>{fams.map((f) => <option key={f} value={f}>{f}</option>)}</select></td>
                <td className="pr-2"><Input type="number" min="0" className={cn(cellCls, "w-36")} value={r.amount_usd} onChange={(e) => set(i, { amount_usd: e.target.value })} /></td>
                <td><Button size="icon" variant="ghost" aria-label={r._gone ? "Keep" : "Remove"} onClick={() => set(i, { _gone: !r._gone })}><Trash2 className="h-4 w-4" /></Button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Panel>
  );
};

// --- Rules: approval threshold and signal thresholds --------------------------------------------------------------------

const RULES = [
  ["approval_discount_pct", "Discount that needs approval (%)", 0, 100, 15, "A deal whose lines are discounted by more than this asks a manager to approve."],
  ["no_touch_days", "No activity for (days)", 1, 365, 14, "An open deal with nothing logged for this long shows as untouched."],
  ["stalled_days", "Stuck in a stage for (days)", 7, 1000, 120, "An open deal in the same stage for this long shows as stalled."],
];

const Rules = () => {
  const { settings, refresh } = useCrm();
  const [d, setD] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (settings) setD(Object.fromEntries(RULES.map(([k, , , , def]) => [k, settings[k] ?? def]))); }, [settings]);
  if (!settings) return <Spinner />;
  const bad = RULES.some(([k, , min, max]) => d[k] === "" || Number(d[k]) < min || Number(d[k]) > max);
  const save = async () => {
    setBusy(true);
    try {
      await saveCrmSettings(Object.fromEntries(RULES.map(([k]) => [k, k === "approval_discount_pct" ? Number(d[k]) : Math.round(Number(d[k]))])));
      toast.success("Rules saved");
      refresh();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <Panel title="Rules" sub="The approval threshold and when a deal is flagged" action={<Button size="sm" disabled={busy || bad} onClick={save}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save</Button>}>
      <div className="grid gap-4 md:grid-cols-3">{RULES.map(([k, label, min, max, , help]) => (
        <label key={k} className="text-xs text-muted-foreground">{label}
          <Input type="number" min={min} max={max} className={cn(inputCls, "mt-1")} value={d[k] ?? ""} onChange={(e) => setD({ ...d, [k]: e.target.value })} data-testid={`crm-rule-${k}`} />
          <span className="mt-1 block">{help}</span>
        </label>
      ))}</div>
    </Panel>
  );
};

// --- Notifications (everyone) -------------------------------------------------------------------------------------------

const Notifications = () => {
  const [data, setData] = useState(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => { fetchInboxPrefs().then(setData).catch(() => setData(null)); }, []);
  if (data === null) return <p className="text-sm text-muted-foreground">Notification settings are not available yet.</p>;
  if (!data) return <Spinner />;
  const save = async (prefs, digest) => {
    setBusy(true);
    try { setData(await saveInboxPrefs(prefs, digest)); toast.success("Saved"); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const kinds = Array.isArray(data.kinds) ? data.kinds : [];
  return (
    <Panel title="Your notifications" sub="What shows in the bell. These are yours only.">
      <ul className="divide-y divide-line/5" data-testid="crm-notify-prefs">{kinds.map((k) => (
        <li key={k.key} className="flex items-center justify-between gap-3 py-2 text-sm">
          <span>{k.label}</span>
          <Switch disabled={busy} checked={data.prefs?.[k.key] !== "off"} onCheckedChange={(v) => save({ ...data.prefs, [k.key]: v ? "on" : "off" })} aria-label={k.label} />
        </li>
      ))}</ul>
      <label className="mt-4 flex items-center justify-between gap-3 border-t border-line/10 pt-4 text-sm">
        <span>A daily email digest of what you missed<span className="block text-xs text-muted-foreground">Sent once a day when you have unread items.</span></span>
        <Switch disabled={busy} checked={!!data.digest} onCheckedChange={(v) => save(data.prefs, v)} aria-label="Daily digest" />
      </label>
    </Panel>
  );
};

export default function CrmConfig() {
  const { isAdmin, nonce } = useCrm();
  const [params, setParams] = useSearchParams();
  const tabs = isAdmin ? TABS : TABS.filter((t) => t.key === "notifications");
  const tab = tabs.some((t) => t.key === params.get("tab")) ? params.get("tab") : tabs[0].key;
  const setTab = (k) => { const n = new URLSearchParams(params); n.set("tab", k); setParams(n, { replace: true }); };
  return (
    <div data-testid="crm-config" key={nonce}>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Segmented layoutId="crm-config-tab" value={tab} onChange={setTab} options={tabs} testIdPrefix="crm-config" />
        {!isAdmin && <Badge>Other CRM settings are for admins</Badge>}
      </div>
      {tab === "pipelines" && <Pipelines />}
      {tab === "products" && <Products />}
      {tab === "weighting" && <Weighting />}
      {tab === "quotas" && <Quotas />}
      {tab === "fields" && <FieldsAdmin />}
      {tab === "rules" && <Rules />}
      {tab === "notifications" && <Notifications />}
    </div>
  );
}
