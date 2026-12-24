// New deal: account → primary contact (pick or add) → pipeline and stage → product lines with values ("Suggest
// products" reads the name and notes) → close date and owner. Warns when the account already has a deal like it.
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createCrmCompany, createCrmDeal, fetchCrmDeals, fetchCrmSearch, formatApiError } from "@/lib/adminApi";
import { inputCls, productName, selectCls } from "@/components/admin/kit";
import { useAdmin } from "@/components/admin/AdminAuth";
import { money, pct } from "@/components/admin/crmKit";
import {
  LinesEditor, Warn, addDays, draftValue, draftsOk, fromDraft, openStages, stagesOf, suggestDrafts, sum, todayIso, useCrm,
} from "@/components/admin/crm/crmShared";
import { AccountPicker, ContactPicker } from "@/components/admin/crm/CreateDialogs";

const STEPS = ["Account", "Contact", "Pipeline", "Products", "Close"];

const norm = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Open deals on the same account whose name looks like this one: the server's search first, else the account's deals. */
const findLikeDeals = async (account, name) => {
  const key = norm(name).split(" ").filter((w) => w.length > 2);
  const res = await fetchCrmSearch(name).catch(() => null);
  let rows = res ? (res.deals || (res.results || []).filter((r) => (r.obj || r.type) === "deal")) : null;
  if (!rows) rows = (await fetchCrmDeals({ company_id: account.id, per_page: 50 }).catch(() => ({ deals: [] }))).deals || [];
  return rows.filter((d) => (!d.company_id || d.company_id === account.id) && d.stage_group !== "lost" && d.stage_group !== "no_opp"
    && (norm(d.name) === norm(name) || (key.length && key.filter((w) => norm(d.name).includes(w)).length >= Math.min(2, key.length)))).slice(0, 5);
};

const InlineAccount = ({ onCreated, start }) => {
  const [f, setF] = useState({ name: "", country: "", domain: "", ...start });
  const [dups, setDups] = useState(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      onCreated(await createCrmCompany({ name: f.name.trim(), country: f.country.trim() || undefined, domain: f.domain.trim() || undefined, force: !!dups }));
    } catch (e) {
      if (e?.response?.status === 409) setDups(e.response.data?.detail?.duplicates || []); else toast.error(formatApiError(e));
    } finally { setBusy(false); }
  };
  return (
    <div className="mt-3 grid gap-2 rounded-xl border border-line/10 p-3">
      <p className="text-xs text-muted-foreground">{start ? "Not in the Sales CRM yet. Check these details, then add the account." : "Not in the list? Add the account."}</p>
      <div className="grid gap-2 sm:grid-cols-3">
        <Input className={inputCls} placeholder="Account name" value={f.name} onChange={(e) => { setF({ ...f, name: e.target.value }); setDups(null); }} />
        <Input className={inputCls} placeholder="Country" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })} />
        <Input className={inputCls} placeholder="Domain" value={f.domain} onChange={(e) => setF({ ...f, domain: e.target.value })} />
      </div>
      {dups && <Warn>This looks like {dups.map((d) => `${d.name}${d.country ? ` (${d.country})` : ""}`).join(", ")}. Search for it above, or add anyway.</Warn>}
      <Button size="sm" variant="outline" className="w-fit" disabled={busy || !f.name.trim()} onClick={save}>{busy && <Loader2 className="animate-spin" />} {dups ? "Add anyway" : "Add account"}</Button>
    </div>
  );
};

export const NewDealWizard = ({ open, onOpenChange, prefill }) => {
  const navigate = useNavigate();
  const { user } = useAdmin();
  const { meta, pipelines, pipeline: shellPipeline, approvalPct } = useCrm();
  const [step, setStep] = useState(0);
  const [account, setAccount] = useState(null);
  const [contact, setContact] = useState(null);
  // The shell keeps the wizard mounted while it is closed, so the form starts filled with its defaults: every field the
  // render reads (f.name.trim(), f.next_step.trim()) is a string from the first render, not only once the wizard opens.
  const blank = () => ({ name: "", pipeline: shellPipeline && shellPipeline !== "all" ? shellPipeline : "commercial", stage: "qualified",
    close_date: addDays(todayIso(), 90), owner: "", next_step: "", notes: "", forecast_category: "" });
  const [f, setF] = useState(blank);
  const [lines, setLines] = useState([]);
  const [likes, setLikes] = useState([]);
  const [suggesting, setSuggesting] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = (pipelines || []).filter((p) => p.active !== false);

  useEffect(() => {
    if (!open) return;
    setStep(prefill?.account ? (prefill.contact ? 2 : 1) : 0);
    setAccount(prefill?.account || null);
    setContact(prefill?.contact || null);
    setLines([]);
    setLikes([]);
    setF(blank());
  }, [open, prefill]); // eslint-disable-line react-hooks/exhaustive-deps

  const stages = useMemo(() => openStages(stagesOf(pipelines, f.pipeline)), [pipelines, f.pipeline]);
  const pl = active.find((p) => p.key === f.pipeline);
  const stage = stages.find((s) => s.key === f.stage) || stages[0];
  const total = sum(lines, draftValue);
  const weighted = total * Math.min(pl?.open_cap ?? 0.95, stage?.pct ?? 0);

  useEffect(() => { if (stages.length && !stages.some((s) => s.key === f.stage)) setF((x) => ({ ...x, stage: stages[0].key })); }, [stages]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!account || norm(f.name).length < 3) { setLikes([]); return undefined; }
    const t = setTimeout(() => findLikeDeals(account, f.name).then(setLikes).catch(() => setLikes([])), 400);
    return () => clearTimeout(t);
  }, [account, f.name]);
  useEffect(() => { if (account && !f.name) setF((x) => ({ ...x, name: `${account.name} – ` })); }, [account]); // eslint-disable-line react-hooks/exhaustive-deps

  const suggest = async () => {
    setSuggesting(true);
    try {
      const r = await suggestDrafts({ name: f.name, text: f.notes, pipeline: f.pipeline });
      if (!r.lines.length) toast.message("No products found in the name or notes. Pick them from the list.");
      else setLines((cur) => [...cur.filter((l) => l.product_id || l.product || draftValue(l)), ...r.lines.filter((n) => !cur.some((c) => c.product_id && c.product_id === n.product_id))]);
      r.unknown.forEach((u) => toast.message(`“${u}” is not in the product catalogue`));
    } catch (e) { toast.error(formatApiError(e)); } finally { setSuggesting(false); }
  };

  const canNext = [!!account, !!contact, !!((f.name || "").trim() && norm(f.name) !== norm(`${account?.name || ""} –`) && f.pipeline && f.stage),
    lines.length > 0 && draftsOk(lines), true][step]; // every new deal needs each product with its revenue

  const create = async () => {
    setBusy(true);
    try {
      const body = {
        ...(prefill?.lead ? { lead_id: prefill.lead.id } : {}),
        name: f.name.trim(), company_id: account.id, primary_contact_id: contact.id, pipeline: f.pipeline, stage: f.stage, lines: lines.map(fromDraft),
        ...(f.close_date ? { close_date: f.close_date } : {}), ...(f.owner ? { owner: f.owner } : {}), ...(f.next_step.trim() ? { next_step: f.next_step.trim() } : {}),
        ...(f.notes.trim() ? { note: f.notes.trim() } : {}), ...(f.forecast_category ? { forecast_category: f.forecast_category } : {}),
      };
      const r = await createCrmDeal(body);
      const id = r?.deal?.id || r?.id;
      toast.success(r?.deal?.approval?.status === "pending" ? "Deal created. The discount waits for approval." : "Deal created");
      onOpenChange(false);
      if (id) navigate(`/admin/crm/deals/${id}`);
    } catch (e) {
      const code = e?.response?.data?.detail?.code;
      if (code === "lines_required") setStep(3);
      toast.error(formatApiError(e));
    } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto border-line/10 bg-background text-foreground" data-testid="crm-new-deal">
        <DialogHeader>
          <DialogTitle className="font-display">New deal</DialogTitle>
          <DialogDescription>On an account, with the person you are talking to and a value for each product.</DialogDescription>
        </DialogHeader>
        {prefill?.lead && (
          <p className="rounded-xl border border-line/10 bg-card px-3 py-2 text-sm" data-testid="crm-wizard-lead">
            From the lead {prefill.lead.name || prefill.lead.email}{prefill.lead.product ? `, interested in ${productName(prefill.lead.product)}` : ""}. The lead's stage will follow this deal.
          </p>
        )}
        <ol className="flex flex-wrap gap-1" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button type="button" disabled={i > step} onClick={() => setStep(i)}
                className={cn("flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors",
                  i === step ? "border-teal/50 bg-teal/10 text-foreground" : i < step ? "border-line/15 text-foreground hover:bg-line/5" : "border-line/10 text-muted-foreground")}>
                <span className={cn("grid h-4 w-4 place-items-center rounded-full text-[9px]", i < step ? "bg-teal text-white" : "border border-current")}>{i < step ? <Check className="h-2.5 w-2.5" /> : i + 1}</span>{s}
              </button>
            </li>
          ))}
        </ol>

        <div className="min-h-[260px]">
          {step === 0 && (
            <div>
              <p className="mb-2 text-sm">Which account is the deal with?</p>
              <AccountPicker value={account} onChange={(a) => { setAccount(a); setContact(null); if (a) setStep(1); }} autoFocus testId="crm-wizard-account" />
              {!account && <InlineAccount key={prefill?.lead?.id || "new"} start={prefill?.newAccount} onCreated={(a) => { setAccount(a); setStep(1); }} />}
            </div>
          )}
          {step === 1 && account && (
            <div>
              <p className="mb-2 text-sm">Who is the primary contact at {account.name}?</p>
              <ContactPicker account={account} value={contact} start={contact ? undefined : prefill?.newContact} onChange={(c) => { setContact(c); if (c) setStep(2); }} testId="crm-wizard-contact" />
            </div>
          )}
          {step === 2 && (
            <div className="grid gap-3">
              <label className="text-xs text-muted-foreground">Deal name
                <Input autoFocus className={cn(inputCls, "mt-1")} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} data-testid="crm-wizard-name" />
              </label>
              {likes.length > 0 && (
                <Warn>
                  <p>{account.name} already has {likes.length === 1 ? "a deal" : "deals"} like this. Check it is not the same one:</p>
                  <ul className="mt-1">{likes.map((d) => <li key={d.id}><button type="button" className="underline" onClick={() => { onOpenChange(false); navigate(`/admin/crm/deals/${d.id}`); }}>{d.name}</button> <span className="text-amber-100/70">{[d.stage_label, d.amount != null && money(d.amount)].filter(Boolean).join(" · ")}</span></li>)}</ul>
                </Warn>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs text-muted-foreground">Pipeline
                  <select className={cn(selectCls, "mt-1 w-full")} value={f.pipeline} onChange={(e) => setF({ ...f, pipeline: e.target.value })} data-testid="crm-wizard-pipeline">
                    {active.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
                  </select>
                </label>
                <label className="text-xs text-muted-foreground">Stage
                  <select className={cn(selectCls, "mt-1 w-full")} value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })} data-testid="crm-wizard-stage">
                    {stages.map((s) => <option key={s.key} value={s.key}>{s.label} ({pct(s.pct)})</option>)}
                  </select>
                </label>
              </div>
              <label className="text-xs text-muted-foreground">What the customer needs (optional; helps suggest products)
                <Textarea rows={3} className="mt-1 text-sm" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="e.g. Archive the old ERP and retire it; 3 years of support" />
              </label>
            </div>
          )}
          {step === 3 && (
            <div>
              <p className="mb-2 text-sm">Add each product in this deal with its revenue. Every new deal needs them.</p>
              <LinesEditor lines={lines} onChange={setLines} onSuggest={suggest} suggesting={suggesting} approvalPct={approvalPct} testId="crm-wizard-lines" />
              {total > 0 && <p className="mt-3 text-sm text-muted-foreground">Weighted at {stage?.label}: <span className="font-mono text-foreground">{money(weighted, { short: false })}</span> ({pct(Math.min(pl?.open_cap ?? 0.95, stage?.pct ?? 0))} of {money(total)})</p>}
            </div>
          )}
          {step === 4 && (
            <div className="grid gap-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-xs text-muted-foreground">Expected close date<Input type="date" className={cn(inputCls, "mt-1")} value={f.close_date} onChange={(e) => setF({ ...f, close_date: e.target.value })} data-testid="crm-wizard-close" /></label>
                <label className="text-xs text-muted-foreground">Owner
                  <select className={cn(selectCls, "mt-1 w-full")} value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })}>
                    <option value="">{user?.name ? `Me (${user.name})` : "Me"}</option>
                    {(meta?.owners || []).filter((o) => o !== user?.name).map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </label>
                <label className="text-xs text-muted-foreground">Forecast
                  <select className={cn(selectCls, "mt-1 w-full")} value={f.forecast_category} onChange={(e) => setF({ ...f, forecast_category: e.target.value })}>
                    <option value="">From the stage</option>
                    {Object.entries(meta?.forecast_categories || {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
              </div>
              <label className="text-xs text-muted-foreground">Next step (optional)<Input className={cn(inputCls, "mt-1")} value={f.next_step} onChange={(e) => setF({ ...f, next_step: e.target.value })} placeholder="e.g. Demo with the IT team on Tuesday" /></label>
              <div className="rounded-xl border border-line/10 p-4 text-sm">
                <p className="font-medium">{f.name}</p>
                <p className="mt-1 text-muted-foreground">{account?.name} · {contact?.name || contact?.email} · {pl?.name} · {stage?.label}</p>
                <p className="mt-2">{lines.length ? `${lines.length} product line${lines.length > 1 ? "s" : ""}: ` : "No product lines yet: "}<span className="font-mono">{money(total, { short: false })}</span>
                  {total > 0 && <span className="text-muted-foreground"> · weighted {money(weighted)}</span>}</p>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-line/10 pt-4">
          <Button variant="ghost" onClick={() => (step ? setStep(step - 1) : onOpenChange(false))}>{step ? "Back" : "Cancel"}</Button>
          {step < 4
            ? <Button onClick={() => setStep(step + 1)} disabled={!canNext} data-testid="crm-wizard-next">Next</Button>
            : <Button onClick={create} disabled={busy} data-testid="crm-wizard-create">{busy && <Loader2 className="animate-spin" />} Create deal</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
};
