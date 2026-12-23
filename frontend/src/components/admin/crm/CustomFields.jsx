// Custom CRM fields. FieldsAdmin (CRM settings > Fields): admins add fields to deals, accounts and contacts, rename
// them, and remove them; a removed field's values are kept 30 days and can be put back. CustomFieldsBox: the fields
// on one record, filled in by anyone who can work it.
import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel, inputCls, selectCls } from "@/components/admin/kit";
import { cn } from "@/lib/utils";
import {
  addCrmField, fetchCrmFieldBackups, fetchCrmFields, formatApiError, removeCrmField, restoreCrmField, saveCustomValues,
} from "@/lib/adminApi";

const fail = (e) => toast.error(formatApiError(e));
const EMPTY = { label: "", type: "text", options: "" };

function AddField({ obj, types, onAdded }) {
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    try {
      await addCrmField({ object: obj, label: f.label, type: f.type, options: f.type === "select" ? f.options.split(",").map((o) => o.trim()).filter(Boolean) : undefined });
      toast.success(`Added "${f.label}"`);
      setF(EMPTY);
      onAdded();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <div className="mt-3 flex flex-wrap items-end gap-2" data-testid={`crm-field-add-${obj}`}>
      <Input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="New field name" maxLength={60} className={cn(inputCls, "h-9 w-56")} />
      <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} className={cn(selectCls, "h-9")} aria-label="Field type">
        {Object.entries(types).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      {f.type === "select" && <Input value={f.options} onChange={(e) => setF({ ...f, options: e.target.value })} placeholder="Options, comma separated" className={cn(inputCls, "h-9 w-64")} />}
      <Button size="sm" onClick={add} disabled={busy || !f.label.trim()}>{busy ? <Loader2 className="animate-spin" /> : <Plus />} Add field</Button>
    </div>
  );
}

export function FieldsAdmin() {
  const [data, setData] = useState(null);
  const [backups, setBackups] = useState(null);
  const load = useCallback(() => Promise.all([fetchCrmFields(), fetchCrmFieldBackups()]).then(([d, b]) => { setData(d); setBackups(b); }).catch(fail), []);
  useEffect(() => { load(); }, [load]);
  if (!data) return <div className="grid h-40 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>;

  const remove = async (f) => {
    if (!window.confirm(`Remove "${f.label}"? Its values come off every record. A copy is kept for ${backups?.days || 30} days and you can put it back.`)) return;
    try {
      const r = await removeCrmField(f.object, f.key);
      toast.success(`Removed "${r.removed}" from ${r.records} record(s). Kept until ${r.kept_until}.`);
      load();
    } catch (e) { fail(e); }
  };
  const restore = async (b) => {
    try {
      const r = await restoreCrmField(b.id);
      toast.success(`Put "${r.restored}" back on ${r.records} record(s).`);
      load();
    } catch (e) { fail(e); }
  };

  return (
    <div className="space-y-6" data-testid="crm-fields-admin">
      {Object.entries(data.objects).map(([obj, label]) => (
        <Panel key={obj} title={`${label}: your fields`} sub={`Extra details to capture on ${label.toLowerCase()}. Anyone who works a record can fill them in. Up to ${data.max_per_object}.`}>
          {data.fields[obj].length === 0 ? <p className="text-sm text-muted-foreground">No fields yet.</p> : (
            <ul className="divide-y divide-line/10">
              {data.fields[obj].map((f) => (
                <li key={f.key} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="font-medium">{f.label}</span>
                    <span className="ml-2 text-xs text-muted-foreground">{data.types[f.type]}{f.options ? `: ${f.options.join(", ")}` : ""}</span>
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => remove(f)} aria-label={`Remove ${f.label}`}><Trash2 /> Remove</Button>
                </li>
              ))}
            </ul>
          )}
          <AddField obj={obj} types={data.types} onAdded={load} />
        </Panel>
      ))}
      <Panel title="Removed fields" sub={`Kept for ${backups?.days || 30} days with their values, then deleted for good.`}>
        {!backups?.items.length ? <p className="text-sm text-muted-foreground">Nothing removed in the last {backups?.days || 30} days.</p> : (
          <ul className="divide-y divide-line/10">
            {backups.items.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span><span className="font-medium">{b.label}</span> <span className="text-xs text-muted-foreground">{data.objects[b.object]} · removed by {b.removed_by} · {b.days_left} day(s) left</span></span>
                <Button variant="outline" size="sm" onClick={() => restore(b)}><RotateCcw /> Put back</Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function FieldInput({ field, value, onChange, disabled }) {
  const common = { disabled, "aria-label": field.label };
  if (field.type === "select") {
    return (
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value)} className={cn(selectCls, "h-9 w-full")} {...common}>
        <option value="">Not set</option>
        {field.options.map((o) => <option key={o} value={o}>{o}</option>)}
        {value && !field.options.includes(value) && <option value={value}>{value} (no longer an option)</option>}
      </select>
    );
  }
  if (field.type === "yesno") {
    return (
      <select value={value === true ? "yes" : value === false ? "no" : ""} onChange={(e) => onChange(e.target.value === "" ? "" : e.target.value === "yes")} className={cn(selectCls, "h-9 w-full")} {...common}>
        <option value="">Not set</option><option value="yes">Yes</option><option value="no">No</option>
      </select>
    );
  }
  return <Input type={field.type === "number" ? "number" : field.type === "date" ? "date" : "text"} value={value ?? ""} onChange={(e) => onChange(e.target.value)} className={cn(inputCls, "h-9")} {...common} />;
}

// The custom fields on one record. `obj` is deal, company or contact; nothing shows when there are no fields.
export function CustomFieldsBox({ obj, record, canEdit, onSaved }) {
  const [defs, setDefs] = useState(null);
  const [saved, setSaved] = useState(record?.custom || {});
  const [vals, setVals] = useState(record?.custom || {});
  const [busy, setBusy] = useState(false);
  useEffect(() => { fetchCrmFields().then((d) => setDefs(d.fields[obj] || [])).catch(() => setDefs([])); }, [obj]);
  useEffect(() => { setSaved(record?.custom || {}); setVals(record?.custom || {}); }, [record?.id, record?.custom]);
  if (!defs || defs.length === 0 || !record) return null;
  const same = (a, b) => String(a ?? "") === String(b ?? "");
  const dirty = defs.some((f) => !same(vals[f.key], saved[f.key]));
  const save = async () => {
    setBusy(true);
    try {
      const out = Object.fromEntries(defs.filter((f) => !same(vals[f.key], saved[f.key])).map((f) => [f.key, vals[f.key] ?? ""]));
      const r = await saveCustomValues(obj, record.id, out);
      setSaved(r.custom);
      setVals(r.custom);
      toast.success("Saved");
      onSaved?.(r.custom);
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <section className="rounded-2xl border border-line/10 bg-card p-4" data-testid={`crm-custom-${obj}`}>
      <p className="eyebrow mb-3">More fields</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {defs.map((f) => (
          <label key={f.key} className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            {f.label}
            <div className="mt-1 normal-case tracking-normal"><FieldInput field={f} value={vals[f.key]} disabled={!canEdit} onChange={(v) => setVals((x) => ({ ...x, [f.key]: v }))} /></div>
          </label>
        ))}
      </div>
      {canEdit && (
        <div className="mt-3 flex justify-end">
          <Button size="sm" onClick={save} disabled={busy || !dirty}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save</Button>
        </div>
      )}
    </section>
  );
}
