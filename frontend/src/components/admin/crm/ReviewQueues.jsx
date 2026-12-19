// The two review queues in Data and sync: "Needs linking" (deals, people and accounts MarkHub could not link for sure)
// and "Needs product lines" (deals whose products or values were guessed). Both are built for fast triage with the
// keyboard: J/K or arrows move, A accepts, R rejects, E edits or picks, O opens the record.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ExternalLink, Keyboard, Loader2, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { fetchCrmLinkReview, fetchCrmProductReview, formatApiError, reviewCrmLink, reviewCrmProducts } from "@/lib/adminApi";
import { Panel, selectCls } from "@/components/admin/kit";
import { Chip, EmptyState } from "@/components/admin/ui";
import { DealStage, money } from "@/components/admin/crmKit";
import { LinesDialog, errorCode } from "@/components/admin/crm/crmShared";
import { KIND_LABEL, PickAccountDialog, PickCompanyDialog, PickContactDialog, linkedByText, pathFor } from "@/components/admin/crm/LinkTools";

const typing = (e) => /input|textarea|select/i.test(e.target.tagName) || e.target.isContentEditable;

/** Keyboard triage over a list: J/K or arrows move; other keys call handlers[key](item). */
const useTriage = (items, handlers, enabled) => {
  const [at, setAt] = useState(0);
  const ref = useRef({ items, handlers, at });
  ref.current = { items, handlers, at };
  useEffect(() => { if (at >= items.length) setAt(Math.max(0, items.length - 1)); }, [items.length, at]);
  useEffect(() => {
    if (!enabled) return undefined;
    const onKey = (e) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector("[role=dialog]")) return;
      const { items: list, handlers: h, at: i } = ref.current;
      const k = e.key.toLowerCase();
      if (k === "j" || e.key === "ArrowDown") { e.preventDefault(); setAt(Math.min(list.length - 1, i + 1)); return; }
      if (k === "k" || e.key === "ArrowUp") { e.preventDefault(); setAt(Math.max(0, i - 1)); return; }
      const fn = h[k];
      if (fn && list[i]) { e.preventDefault(); fn(list[i], e); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
  useEffect(() => { document.querySelector(`[data-triage-index="${at}"]`)?.scrollIntoView({ block: "nearest" }); }, [at]);
  return [at, setAt];
};

const KeyHelp = ({ keys }) => (
  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"><Keyboard className="h-3.5 w-3.5" />
    {keys.map(([k, l]) => <span key={k}><kbd className="rounded border border-line/20 px-1 font-mono text-[10px]">{k}</kbd> {l}</span>)}
  </p>
);

const Pager = ({ page, total, per, onPage }) => (total > per ? (
  <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
    <span>{(page - 1) * per + 1}–{Math.min(total, page * per)} of {total}</span>
    <span className="flex gap-1"><Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button><Button size="sm" variant="ghost" disabled={page * per >= total} onClick={() => onPage(page + 1)}>Next</Button></span>
  </div>
) : null);

// --- Needs linking ----------------------------------------------------------------------------------------------------

const LINK_KINDS = [["", "Everything"], ["deal_account", "Deals without a sure account"], ["deal_contact", "People on deals"], ["account_org", "Accounts to group"], ["contact_account", "People without a sure account"]];
const fromLabel = (f) => [f.company_name, f.stage_label, f.amount != null ? money(f.amount) : null, f.email, f.country, f.domain].filter(Boolean).join(" · ");
const toLabel = (t) => [t.country, t.domain, t.owner, t.email, t.company_name].filter(Boolean).join(" · ");
const PER = 50;

export const LinkQueue = ({ kind: initialKind = "", canEdit }) => {
  const [kind, setKind] = useState(initialKind);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(null);
  const [pick, setPick] = useState(null); // the item being picked for
  const load = useCallback(() => fetchCrmLinkReview({ kind: kind || undefined, page, per_page: PER }).then(setData).catch((e) => { toast.error(formatApiError(e)); setData({ items: [], total: 0 }); }), [kind, page]);
  useEffect(() => { setData(null); load(); }, [load]);
  const items = data?.items || [];
  const drop = (it) => setData((d) => ({ ...d, items: d.items.filter((x) => x !== it), total: Math.max(0, d.total - 1) }));
  const act = async (it, fn, ok, after) => {
    if (!canEdit) return;
    setBusy(it.id);
    try { await fn(); toast.success(ok); after(); } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(null); }
  };
  const accept = (it, s = it.suggestions[0]) => s && act(it, () => reviewCrmLink(s.id, { action: "accept" }), `Linked to ${s.to.name || "the suggestion"}`, () => drop(it));
  const reject = (it, s = it.suggestions[0]) => {
    if (!s) { setPick(it); return; }
    act(it, () => reviewCrmLink(s.id, { action: "reject" }), "Suggestion rejected", () => {
      const rest = it.suggestions.filter((x) => x.id !== s.id);
      if (!rest.length && !it.current) drop(it);
      else setData((d) => ({ ...d, items: d.items.map((x) => (x === it ? { ...x, suggestions: rest } : x)) }));
    });
  };
  const choose = async (rec) => {
    const it = pick;
    await reviewCrmLink(it.id, { action: "pick", to_id: rec.id });
    toast.success(`Linked to ${rec.name || rec.email}`);
    drop(it);
  };
  const [at, setAt] = useTriage(items, {
    a: (it) => accept(it), r: (it) => reject(it), e: (it) => setPick(it), o: (it) => window.open(pathFor(it.from.obj, it.from.id), "_blank"),
    ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [String(n), (it) => it.suggestions[n - 1] && accept(it, it.suggestions[n - 1])])),
  }, canEdit && !pick);
  const target = pick ? (pick.kind === "account_org" ? "organization" : pick.kind === "deal_contact" ? "contact" : "company") : null;
  return (
    <Panel title="Needs linking" sub={data ? `${data.total} record${data.total === 1 ? "" : "s"} to check · deals first` : "Loading"}
      action={<select aria-label="What to check" className={cn(selectCls, "h-9")} value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }}>{LINK_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
      testId="crm-link-queue">
      {canEdit && <div className="mb-3"><KeyHelp keys={[["J/K", "move"], ["A", "accept the first"], ["1–5", "accept that one"], ["R", "reject"], ["E", "pick another"], ["O", "open"]]} /></div>}
      {!data ? <div className="grid h-32 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>
        : !items.length ? <EmptyState compact icon={Check} title="Nothing to check" body="Every deal, person and account here is linked with confidence." /> : (
          <ul className="divide-y divide-line/5">{items.map((it, i) => (
            <li key={`${it.kind}:${it.from.id}`} data-triage-index={i} onClick={() => setAt(i)}
              className={cn("rounded-lg px-2 py-3 transition-colors", i === at && "bg-line/[0.06] ring-1 ring-teal/30")}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{KIND_LABEL[it.kind]}</p>
                  <Link to={pathFor(it.from.obj, it.from.id)} className="block truncate font-medium hover:underline">{it.from.name || it.from.email || "Unnamed"}</Link>
                  <p className="truncate text-xs text-muted-foreground">{fromLabel(it.from)}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {busy === it.id && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                  {canEdit && <Button size="sm" variant="outline" onClick={() => setPick(it)}><Pencil className="h-3.5 w-3.5" /> Pick another</Button>}
                </div>
              </div>
              {it.current && (
                <p className="mt-2 text-xs text-amber-200">Now on {it.current.to?.placeholder || it.current.to?.created_from === "deal" ? "a placeholder account" : ""} <Link className="underline" to={pathFor(it.current.to.obj, it.current.to.id)}>{it.current.to.name}</Link>{it.current.confidence != null ? ` · ${Math.round(it.current.confidence * 100)}% sure` : ""}</p>
              )}
              {it.suggestions.length > 0 && (
                <ul className="mt-2 space-y-1.5">{it.suggestions.slice(0, 5).map((s, n) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="w-4 font-mono text-[10px] text-muted-foreground">{n + 1}</span>
                    <Chip confidence={s.confidence} title={`Suggested by ${linkedByText(s)}${(s.evidence || []).length ? ` · ${s.evidence.join(", ").replace(/_/g, " ")}` : ""}`}>
                      <Link to={pathFor(s.to.obj, s.to.id)} className="hover:underline">{s.to.name || s.to.email || "Unnamed"}</Link>
                    </Chip>
                    <span className="min-w-0 truncate text-xs text-muted-foreground">{toLabel(s.to)}{(s.evidence || []).length ? ` · ${s.evidence.slice(0, 3).join(", ").replace(/_/g, " ")}` : ""}</span>
                    {canEdit && (
                      <span className="ml-auto flex gap-1">
                        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => accept(it, s)}><Check className="h-3.5 w-3.5" /> Accept</Button>
                        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => reject(it, s)}><X className="h-3.5 w-3.5" /> Reject</Button>
                      </span>
                    )}
                  </li>
                ))}</ul>
              )}
              {!it.suggestions.length && <p className="mt-2 text-xs text-muted-foreground">No suggestion. Pick the right record.</p>}
            </li>
          ))}</ul>
        )}
      <Pager page={page} total={data?.total || 0} per={PER} onPage={setPage} />
      <PickAccountDialog open={target === "company"} onOpenChange={(o) => !o && setPick(null)} title={pick ? `Account for ${pick.from.name || "this record"}` : ""} onPick={choose} />
      <PickContactDialog open={target === "contact"} onOpenChange={(o) => !o && setPick(null)} title={pick ? `Person on ${pick.from.name || "this deal"}` : ""} onPick={choose} />
      <PickCompanyDialog open={target === "organization"} onOpenChange={(o) => !o && setPick(null)} title={pick ? `Company for ${pick.from.name || "this account"}` : ""} onPick={choose} />
    </Panel>
  );
};

// --- Needs product lines ----------------------------------------------------------------------------------------------

const GROUPS = [["", "All deals"], ["open", "Open"], ["won", "Won"], ["lost|no_opp", "Lost"]];

export const ProductQueue = ({ canEdit, approvalPct }) => {
  const [group, setGroup] = useState("open");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(null);
  const [edit, setEdit] = useState(null);
  const load = useCallback(() => fetchCrmProductReview({ stage_group: group || undefined, page, per_page: PER }).then(setData).catch((e) => { toast.error(formatApiError(e)); setData({ items: [], total: 0 }); }), [group, page]);
  useEffect(() => { setData(null); load(); }, [load]);
  const items = data?.items || [];
  const drop = (it) => setData((d) => ({ ...d, items: d.items.filter((x) => x !== it), total: Math.max(0, d.total - 1) }));
  const linesOf = (it) => (it.proposal?.length ? it.proposal : it.lines || []);
  const accept = async (it) => {
    if (!canEdit) return;
    setBusy(it.deal.id);
    try { await reviewCrmProducts(it.deal.id, { action: "accept" }); toast.success(`Product lines confirmed: ${it.deal.name}`); drop(it); }
    catch (e) { if (errorCode(e) === "lines_required") { toast.message("Some lines have no value yet. Add them, then save."); setEdit(it); } else toast.error(formatApiError(e)); }
    finally { setBusy(null); }
  };
  const reject = async (it) => {
    if (!canEdit) return;
    setBusy(it.deal.id);
    try { await reviewCrmProducts(it.deal.id, { action: "reject" }); toast.success("Suggestion rejected. It won't be proposed again."); drop(it); }
    catch (e) { toast.error(formatApiError(e)); } finally { setBusy(null); }
  };
  const [at, setAt] = useTriage(items, { a: accept, r: reject, e: (it) => canEdit && setEdit(it), o: (it) => window.open(pathFor("deal", it.deal.id), "_blank") }, canEdit && !edit);
  const editDeal = useMemo(() => (edit ? { ...edit.deal, lines: linesOf(edit), products: edit.products_text ? edit.products_text.split("; ") : [] } : null), [edit]);
  return (
    <Panel title="Needs product lines" sub={data ? `${data.total} deal${data.total === 1 ? "" : "s"} whose products or values were guessed` : "Loading"}
      action={<select aria-label="Which deals" className={cn(selectCls, "h-9")} value={group} onChange={(e) => { setGroup(e.target.value); setPage(1); }}>{GROUPS.map(([k, l]) => <option key={k} value={k}>{l}{data?.by_group && k && !k.includes("|") ? ` (${data.by_group[k] || 0})` : ""}</option>)}</select>}
      testId="crm-product-queue">
      {canEdit && <div className="mb-3"><KeyHelp keys={[["J/K", "move"], ["A", "accept as proposed"], ["E", "edit values"], ["R", "reject"], ["O", "open the deal"]]} /></div>}
      {!data ? <div className="grid h-32 place-items-center"><Loader2 className="animate-spin text-muted-foreground" /></div>
        : !items.length ? <EmptyState compact icon={Check} title="Nothing to check" body="Every deal here has confirmed product lines." /> : (
          <ul className="divide-y divide-line/5">{items.map((it, i) => {
            const lines = linesOf(it);
            const total = lines.reduce((n, l) => n + (Number(l.value_usd ?? l.value) || 0), 0);
            return (
              <li key={it.deal.id} data-triage-index={i} onClick={() => setAt(i)} className={cn("rounded-lg px-2 py-3 transition-colors", i === at && "bg-line/[0.06] ring-1 ring-teal/30")}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link to={pathFor("deal", it.deal.id)} className="flex items-center gap-1 truncate font-medium hover:underline">{it.deal.name}<ExternalLink className="h-3 w-3 text-muted-foreground" /></Link>
                    <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><DealStage deal={it.deal} />{[it.deal.company_name, it.deal.owner].filter(Boolean).join(" · ")}<span className="font-mono">{money(it.deal.amount)}</span></p>
                    {it.products_text && <p className="mt-1 text-xs text-muted-foreground">Digiprise says: “{it.products_text}”</p>}
                  </div>
                  {canEdit && (
                    <span className="flex shrink-0 items-center gap-1">
                      {busy === it.deal.id && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                      <Button size="sm" onClick={() => accept(it)} disabled={!lines.length}><Check className="h-3.5 w-3.5" /> Accept</Button>
                      <Button size="sm" variant="outline" onClick={() => setEdit(it)}><Pencil className="h-3.5 w-3.5" /> Edit values</Button>
                      <Button size="sm" variant="ghost" onClick={() => reject(it)}><X className="h-3.5 w-3.5" /> Reject</Button>
                    </span>
                  )}
                </div>
                {lines.length > 0 ? (
                  <div className="overflow-x-auto"><table className="mt-2 w-full text-xs">
                    <tbody>{lines.map((l, n) => (
                      <tr key={l.id || n} className="border-t border-line/5">
                        <td className="py-1 pr-2">{l.product || "Unknown product"}</td>
                        <td className="pr-2 text-muted-foreground">{l.family}{l.kind && l.kind !== "license" ? ` · ${l.kind}` : ""}</td>
                        <td className="pr-2">{l.confidence != null && <Chip confidence={l.confidence}>{l.source === "inferred" ? "suggested" : "set"}</Chip>}</td>
                        <td className="text-right font-mono tabular-nums">{money(l.value_usd ?? l.value)}</td>
                      </tr>
                    ))}
                      <tr className="border-t border-line/10"><td colSpan={3} className="py-1 text-muted-foreground">Lines total{it.deal.amount != null && Math.abs(total - it.deal.amount) > 1 ? ` · deal amount ${money(it.deal.amount)}` : ""}</td><td className="text-right font-mono tabular-nums">{money(total)}</td></tr>
                    </tbody>
                  </table></div>
                ) : <p className="mt-2 text-xs text-muted-foreground">No product could be found. Edit to add the lines.</p>}
                {(it.flags || []).length > 0 && <ul className="mt-1 list-disc pl-5 text-xs text-amber-200">{it.flags.map((f) => <li key={f}>{f}</li>)}</ul>}
              </li>
            );
          })}</ul>
        )}
      <Pager page={page} total={data?.total || 0} per={PER} onPage={setPage} />
      <LinesDialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} deal={editDeal} approvalPct={approvalPct} title={edit ? `Product lines: ${edit.deal.name}` : ""}
        description="Check each product and its value. Saving confirms them." saveLabel="Confirm lines"
        onSave={async (lines) => { await reviewCrmProducts(edit.deal.id, { action: "accept", lines }); toast.success("Product lines confirmed"); drop(edit); }} />
    </Panel>
  );
};
