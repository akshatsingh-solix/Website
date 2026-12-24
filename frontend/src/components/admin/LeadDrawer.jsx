import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowUpRight, Ban, BriefcaseBusiness, Bot, CalendarCheck, Check, Crosshair, FileText, History, Loader2, Mail, MousePointerClick, RefreshCw, Send, Sparkles, UserRound } from "lucide-react";
import { toast } from "sonner";
import { OwnerHistory } from "@/components/admin/OwnerHistory";
import { CrmContext } from "@/components/admin/crmKit";
import { useAdmin } from "@/components/admin/AdminAuth";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { fetchLead, formatApiError, patchLead, rescoreLead, setLeadInternal } from "@/lib/adminApi";
import { InternalBadge, InternalToggle } from "@/components/admin/InternalTraffic";
import { CHANNEL_LABELS, LineBadge, SERIES, STAGE_HELP, STAGE_LABELS, StageBadge, canAccess, fmtDateTime, productName, selectCls, useCan } from "@/components/admin/kit";
import { cn } from "@/lib/utils";
import { AccountStatus, StrengthBadge } from "@/components/admin/radarKit";
import { CONTENT_LABELS, ContentChip, PageLink, STAGE_NAMES, SiteBadge } from "@/components/admin/SiteTracking";

const EVENT_LABELS = {
  page_view: "Viewed", engaged: "Read for a while", deep_scroll: "Read to the end", resource_view: "Opened resource",
  resource_download: "Downloaded", chat_topic: "Asked the concierge about", cta_click: "Clicked", pricing_intent: "Asked about pricing",
  search: "Searched", session_start: "Started a visit", form_view: "Saw the form", form_submit: "Pressed send on a form",
  chat_open: "Opened the Jessica assistant", chat_start: "Started a conversation with Jessica", chat_close: "Closed the Jessica assistant",
};
const FORM_LABELS = { demo: "Requested a demo", contact: "Contacted sales", trial: "Started the ECS trial", download: "Downloaded gated content", newsletter: "Subscribed to the newsletter", partner: "Applied to partner", career: "Applied for a job", event: "Registered for an event" };
const FIT_LABELS = { business_email: "Business email", seniority: "Seniority", company_size: "Company size", phone: "Phone provided" };
const OUTBOUND_LABELS = { enrolled: "Enrolled in", sent: "Outbound email sent:", bounced: "Outbound email bounced:" };
const REPLY_LABELS = { interested: "Interested", meeting: "Meeting", objection: "Objection", referral: "Referral", forward: "Forwarded", ooo: "Out of office", not_interested: "Not interested", unsubscribe: "Unsubscribe", neutral: "Neutral" };
const ENR_STATUS = { pending_approval: "waiting for approval", scheduled: "scheduled", active: "sending", paused: "paused", stopped: "stopped", replied: "replied", completed: "finished", bounced: "bounced" };

const Row = ({ label, children }) => (children ? (
  <div className="grid grid-cols-3 gap-3 border-b border-line/5 py-2 text-sm">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="col-span-2 break-words text-foreground">{children}</dd>
  </div>
) : null);

const DEAL_FROM = ["sql", "opportunity", "won"]; // a lead can become a deal from SQL on (the server's handoff.DEAL_FROM)
const SALES_STAGES = ["mql", "sal", "sql", "opportunity", "won"];
const KIND_ICON = { chat: Bot, form: FileText, stage: Sparkles, email: Mail, outbound: Send, activity: History, attended: CalendarCheck };

const TimelineItem = ({ t }) => {
  const Icon = KIND_ICON[t.kind] || (t.type === "chat_topic" ? Bot : t.type === "cta_click" ? MousePointerClick : UserRound);
  let text;
  if (t.kind === "outbound") text = t.type === "reply"
    ? <>Replied to outbound: <strong className="font-medium text-foreground">{REPLY_LABELS[t.meta?.label] || t.meta?.label}</strong>{t.detail ? ` · “${t.detail}”` : ""}</>
    : <>{OUTBOUND_LABELS[t.type] || t.type} <span className="text-foreground">{t.detail}</span>{t.meta?.step ? ` (step ${t.meta.step})` : ""}</>;
  else if (t.kind === "chat") text = <><SiteBadge site={t.site} className="mr-1.5 align-[1px]" /><strong className="font-medium text-foreground">Conversation with Jessica</strong>{t.detail ? ` · ${t.detail}` : ""}{t.url ? <> · <PageLink url={t.url}>page</PageLink></> : null}</>;
  else if (t.kind === "attended") text = <>Checked in at <span className="text-foreground">{t.detail}</span></>;
  else if (t.kind === "activity") text = <>{t.detail}{t.by && !["system", "radar"].includes(t.by) ? ` (${t.by})` : ""}</>;
  else if (t.kind === "email") text = <>{t.type === "asset_sent" ? "Emailed their copy of" : "Couldn't email"} <span className="text-foreground">{t.detail}</span>{t.meta?.attached ? " (file attached)" : ""}{t.type !== "asset_sent" && t.meta?.reason ? ` · ${t.meta.reason}` : ""}</>;
  else if (t.kind === "form") text = <><strong className="font-medium text-foreground">{FORM_LABELS[t.type] || t.type}</strong>{t.detail ? ` · ${t.detail}` : ""}</>;
  else if (t.kind === "stage") text = <>Stage → <strong className="font-medium text-foreground">{STAGE_LABELS[t.type] || t.type}</strong>{t.detail ? ` · ${t.detail}` : ""}{t.by && t.by !== "system" ? ` (${t.by})` : ""}</>;
  else {
    const what = t.type === "page_view" || t.type === "engaged" || t.type === "deep_scroll" ? t.path : t.meta?.title || t.path;
    const topics = (t.topics || []).map(productName).join(", ");
    // Steps about a page link to that page on the site it was read on (www.solix.com or the prototype).
    const subject = t.type === "chat_topic" || (t.type === "pricing_intent" && topics) ? topics
      : t.type === "search" ? `“${t.meta?.q || ""}”`
      : t.type === "cta_click" ? [t.meta?.cta, t.meta?.label].filter(Boolean).join(": ")
      : t.type === "form_view" || t.type === "form_submit" ? <>{t.meta?.form || "form"} on <PageLink url={t.url}>{t.path}</PageLink></>
      : <PageLink url={t.url}>{what}</PageLink>;
    text = <><SiteBadge site={t.site} className="mr-1.5 align-[1px]" />{EVENT_LABELS[t.type] || t.type} <span className="text-foreground">{subject}</span>{t.content_type && t.content_type !== "page" ? <ContentChip type={t.content_type} stage={t.stage} className="ml-1.5" /> : null}{t.points ? <span className="ml-1 font-mono text-[10px] text-teal">+{t.points}</span> : null}</>;
  }
  return (
    <li className="flex gap-3 py-2 text-xs text-muted-foreground">
      <Icon className={cn("mt-0.5 h-3.5 w-3.5 shrink-0", t.kind === "form" ? "text-primary-ink" : t.kind === "stage" ? "text-amber-300" : t.kind === "outbound" || t.kind === "attended" ? "text-teal" : "text-muted-foreground")} strokeWidth={1.75} />
      <div className="min-w-0 flex-1">
        <p className="break-words">{text}</p>
        <p className="mt-0.5 font-mono text-[10px] text-muted-foreground/80">{fmtDateTime(t.at)}</p>
      </div>
    </li>
  );
};

/** The deals made from this lead. Once there is one, the lead's stage follows it, so sales updates one place. */
const LeadDeal = ({ lead, deals, canCreate, dirty }) => {
  const navigate = useNavigate();
  const any = !!deals?.any;
  if (!any && !(canCreate && DEAL_FROM.includes(lead.stage))) return null;
  const missing = [!lead.product && "a product", !lead.owner && "an owner"].filter(Boolean).join(" and ");
  return (
    <section className="mt-6 rounded-2xl border border-line/10 bg-card p-4" data-testid="lead-deal">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">{any ? "Deal in the Sales CRM" : "No deal yet"}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {any ? "This lead's stage follows its deal. Move the deal to move the lead."
              : missing ? `Tag ${missing} below first.`
                : dirty ? "Save your changes first."
                  : "MarkHub fills in the account and contact. You check them and add the products."}
          </p>
        </div>
        {!any && (
          <Button size="sm" disabled={!!missing || dirty} onClick={() => navigate(`/admin/crm/pipeline?from_lead=${encodeURIComponent(lead.id)}`)} data-testid="lead-create-deal">
            <BriefcaseBusiness /> Create deal
          </Button>
        )}
      </div>
      {deals?.items?.length > 0 && (
        <ul className="mt-3 divide-y divide-line/5">
          {deals.items.map((d) => (
            <li key={d.id}><Link to={`/admin/crm/deals/${d.id}`} className="flex items-center justify-between gap-3 py-2 text-sm hover:underline">
              <span className="min-w-0 truncate">{d.name}</span><span className="shrink-0 text-xs text-muted-foreground">{d.stage_label}</span>
            </Link></li>
          ))}
        </ul>
      )}
    </section>
  );
};

export function LeadDrawer({ id, meta, onClose, onChanged }) {
  const can = useCan();
  const { user } = useAdmin();
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ stage: "lead", owner: "", product: "", notes: "", tags: "", reason: "" });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!id) return;
    setData(null);
    fetchLead(id)
      .then((d) => {
        setData(d);
        setForm({ stage: d.lead.stage || "lead", owner: d.lead.owner || "", product: d.lead.product || "", notes: d.lead.notes || "", tags: (d.lead.tags || []).join(", "), reason: "" });
      })
      .catch((e) => toast.error(formatApiError(e)));
  }, [id]);

  const lead = data?.lead;
  const threshold = meta?.settings?.mql_threshold ?? 45;
  const dirty = lead && (form.stage !== (lead.stage || "lead") || form.owner !== (lead.owner || "") || form.product !== (lead.product || "") || form.notes !== (lead.notes || "") || form.tags !== (lead.tags || []).join(", "));

  const save = async () => {
    setSaving(true);
    try {
      await patchLead(lead.id, { stage: form.stage, owner: form.owner, product: form.product, notes: form.notes, tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean), reason: form.reason || undefined });
      toast.success("Lead updated");
      const d = await fetchLead(lead.id);
      setData(d);
      setForm((f) => ({ ...f, reason: "" }));
      onChanged?.();
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setSaving(false);
    }
  };

  const rescore = async () => {
    try {
      await rescoreLead(lead.id);
      setData(await fetchLead(lead.id));
      onChanged?.();
    } catch (e) {
      toast.error(formatApiError(e));
    }
  };

  const maxLine = Math.max(1, ...(data?.breakdown.lines || []).map((l) => l.score));

  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto border-line/10 bg-background text-foreground sm:max-w-xl" data-testid="lead-drawer">
        {!lead ? (
          <div className="grid h-full place-items-center"><SheetTitle className="sr-only">Loading lead</SheetTitle><SheetDescription className="sr-only">The lead's details are loading.</SheetDescription><Loader2 className="h-6 w-6 animate-spin text-primary-ink" /></div>
        ) : (
          <>
            <SheetHeader className="text-left">
              <div className="flex flex-wrap items-center gap-2">
                <StageBadge stage={lead.stage} /><LineBadge line={lead.primary_line} />
                {(data.suppressed || lead.do_not_contact) && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-red-400/30 bg-red-500/10 px-2 py-0.5 text-[11px] text-red-200" data-testid="lead-dnc">
                    <Ban className="h-3 w-3" /> Do not contact ({String(data.suppressed?.reason || lead.do_not_contact).replace("_", " ")})
                  </span>
                )}
              </div>
              <SheetTitle className="font-display text-2xl font-medium">{lead.name || lead.email}</SheetTitle>
              <SheetDescription>{[lead.job_title, lead.company].filter(Boolean).join(" · ") || "No company given"} · <a href={`mailto:${lead.email}`} className="text-teal hover:underline">{lead.email}</a></SheetDescription>
              {lead.stage_reason && <p className="text-xs text-muted-foreground">{lead.stage_reason}</p>}
              {/* Internal traffic: one of our own people (or a test). Left out of every metric; can be corrected here. */}
              {(lead.internal || can("editLeads")) && (
                <div className={cn("mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs", lead.internal ? "border-violet-400/30 bg-violet-400/5" : "border-line/10")} data-testid="lead-internal">
                  <span className="flex items-center gap-2 text-muted-foreground">
                    {lead.internal ? <><InternalBadge reason={lead.internal_reason} /> {lead.internal_reason?.label}{lead.internal_reason?.detail ? `: ${lead.internal_reason.detail}` : ""}</> : "Counted as a prospect"}
                  </span>
                  {can("editLeads") && (
                    <InternalToggle internal={!!lead.internal} onSet={async (v) => { await setLeadInternal(lead.id, v); setData(await fetchLead(lead.id)); onChanged?.(); }} />
                  )}
                </div>
              )}
            </SheetHeader>

            <div className="mt-6 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-line/10 bg-card p-3"><p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Score</p><p className="mt-1 font-display text-2xl">{Math.round(lead.score || 0)}</p><p className="text-[10px] text-muted-foreground">MQL at {threshold}</p></div>
              <div className="rounded-xl border border-line/10 bg-card p-3"><p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Intent</p><p className="mt-1 font-display text-2xl">{Math.round(lead.behaviour_score || 0)}</p><p className="text-[10px] text-muted-foreground">top product line</p></div>
              <div className="rounded-xl border border-line/10 bg-card p-3"><p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Fit</p><p className="mt-1 font-display text-2xl">{lead.fit_score || 0}</p><p className="text-[10px] text-muted-foreground">of 40</p></div>
            </div>

            <section className="mt-6">
              <div className="flex items-center justify-between">
                <p className="eyebrow">Interest by product line</p>
                {can("editLeads") && <Button variant="ghost" size="sm" onClick={rescore} className="h-7 text-xs"><RefreshCw /> Rescore</Button>}
              </div>
              <ul className="mt-2 space-y-2" data-testid="lead-lines">
                {data.breakdown.lines.length === 0 && <li className="text-sm text-muted-foreground">No product signals yet.</li>}
                {data.breakdown.lines.map((l) => (
                  <li key={l.key}>
                    <div className="flex justify-between text-xs"><span>{l.label}</span><span className="font-mono text-muted-foreground">{Math.round(l.score)}</span></div>
                    <div className="mt-1 h-1.5 rounded-full bg-line/10"><div className="h-full rounded-full" style={{ width: `${(l.score / maxLine) * 100}%`, background: l.key === lead.primary_line ? SERIES.mqls : SERIES.leads }} /></div>
                  </li>
                ))}
              </ul>
              {data.breakdown.products.length > 0 && (
                <p className="mt-3 text-xs text-muted-foreground">Products: {data.breakdown.products.slice(0, 6).map((p) => `${productName(p.slug)} (${Math.round(p.score)})`).join(" · ")}</p>
              )}
              {Object.keys(data.breakdown.fit).length > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">Fit: {Object.entries(data.breakdown.fit).map(([k, v]) => `${FIT_LABELS[k] || k} +${v}`).join(" · ")}</p>
              )}
            </section>

            <LeadDeal lead={lead} deals={data.deals} dirty={!!dirty} canCreate={can("editLeads") && canAccess(user, "crm", "edit")} />

            {can("editLeads") ? (
              <section className="mt-6 rounded-2xl border border-line/10 bg-card p-4" data-testid="lead-workflow">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Stage
                    <select value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value })} className={cn(selectCls, "mt-1 w-full disabled:opacity-60")} disabled={!!data.deals?.any} data-testid="lead-stage-select">
                      {(meta?.stages || Object.keys(STAGE_LABELS)).map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
                    </select>
                  </label>
                  <label className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Owner
                    <select value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} className={cn(selectCls, "mt-1 w-full")} data-testid="lead-owner-select">
                      <option value="">Unassigned</option>
                      {meta?.owners?.map((o) => <option key={o.email} value={o.email}>{o.name}</option>)}
                      {form.owner && !meta?.owners?.some((o) => o.email === form.owner) && <option value={form.owner}>{form.owner}</option>}
                    </select>
                  </label>
                  <label className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground sm:col-span-2">Product
                    <select value={form.product} onChange={(e) => setForm({ ...form, product: e.target.value })} className={cn(selectCls, "mt-1 w-full")} data-testid="lead-product-select">
                      <option value="">Not tagged{lead.primary_product ? ` (suggested: ${productName(lead.primary_product)})` : ""}</option>
                      {meta?.lines?.map((l) => (
                        <optgroup key={l.key} label={l.label}>{l.products.map((p) => <option key={p} value={p}>{productName(p)}</option>)}</optgroup>
                      ))}
                    </select>
                  </label>
                </div>
                {SALES_STAGES.includes(form.stage) && (!form.product || !form.owner) && (
                  <p className="mt-1.5 text-[11px] text-amber-300" data-testid="lead-needs-tagging">
                    A lead reaches sales only with a product and an owner. Pick {[!form.product && "a product", !form.owner && "an owner"].filter(Boolean).join(" and ")}.
                  </p>
                )}
                <p className="mt-1.5 text-[11px] text-muted-foreground">{STAGE_HELP[form.stage]}</p>
                {lead.bdr && (
                  <p className="mt-1 text-[11px] text-muted-foreground" data-testid="lead-bdr">
                    BDR: {lead.bdr_email ? <a href={`mailto:${lead.bdr_email}`} className="underline-offset-2 hover:text-foreground hover:underline">{lead.bdr}</a> : lead.bdr} (from the territory roster)
                  </p>
                )}
                {form.stage !== (lead.stage || "lead") && (
                  <Input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Reason for the stage change (optional)" className="mt-2 h-9 border-line/15 bg-background text-sm" />
                )}
                <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={3} placeholder="Private notes: call summary, next step…" className="mt-3 border-line/15 bg-background text-sm" data-testid="lead-notes" />
                <Input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="Tags, comma separated" className="mt-2 h-9 border-line/15 bg-background text-sm" />
                <div className="mt-3 flex justify-end"><Button size="sm" onClick={save} disabled={!dirty || saving} data-testid="lead-save">{saving ? <Loader2 className="animate-spin" /> : <Check />} Save</Button></div>
                <div className="mt-4"><OwnerHistory entity="lead" id={lead.id} refreshKey={`${lead.owner}|${lead.bdr_email}`} /></div>
              </section>
            ) : (
              lead.notes && <p className="mt-6 whitespace-pre-wrap rounded-xl border border-line/10 bg-card p-4 text-sm text-muted-foreground">{lead.notes}</p>
            )}

            <Linked data={data} />

            <CrmContext email={lead.email} />

            <section className="mt-6">
              <p className="eyebrow mb-2">Profile & source</p>
              <dl>
                <Row label="Phone">{lead.phone}</Row>
                <Row label="Country">{lead.country}</Row>
                <Row label="Company size">{lead.company_size}</Row>
                <Row label="Industry">{lead.industry && productName(lead.industry)}</Row>
                <Row label="Source">{CHANNEL_LABELS[lead.channel] || lead.channel}</Row>
                <Row label="Campaign">{[lead.first_touch?.utm_source, lead.first_touch?.utm_medium, lead.first_touch?.utm_campaign].filter(Boolean).join(" / ")}</Row>
                <Row label="Landing page">{lead.first_touch?.landing}</Row>
                <Row label="Referrer">{lead.first_touch?.referrer}</Row>
                <Row label="Content read">{Object.keys(lead.content_types || {}).length ? Object.entries(lead.content_types).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `${n} × ${CONTENT_LABELS[k] || k}`).join(", ") : null}</Row>
                <Row label="Buying stage">{lead.buying_stage && `${STAGE_NAMES[lead.buying_stage] || lead.buying_stage} (furthest content read)`}</Row>
                <Row label="Visits">{lead.sessions ? `${lead.sessions} visits · ${lead.pages_viewed} pages` : null}</Row>
                <Row label="Created">{fmtDateTime(lead.created_at)}</Row>
                <Row label="Became MQL">{lead.mql_at && fmtDateTime(lead.mql_at)}</Row>
                <Row label="Tags">{(lead.tags || []).join(", ")}</Row>
              </dl>
            </section>

            <section className="mt-6 pb-6">
              <p className="eyebrow mb-1">Activity</p>
              <ul className="divide-y divide-line/5" data-testid="lead-timeline">
                {data.timeline.map((t, i) => <TimelineItem key={`${t.at}-${i}`} t={t} />)}
              </ul>
              {!lead.visitor_ids?.length && <p className="mt-2 text-[11px] text-muted-foreground">Browsing history appears for visitors who accepted analytics cookies before filling a form.</p>}
            </section>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

// The same person in the Radar, Outbound and Events, each a click away.
function Linked({ data }) {
  const { account: a, outbound: o, events } = data;
  if (!a && !o?.contacts?.length && !events?.length) return null;
  return (
    <section className="mt-6 space-y-3" data-testid="lead-linked">
      {a && (
        <div className="rounded-2xl border border-line/10 bg-card p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="eyebrow flex items-center gap-1.5"><Crosshair className="h-3 w-3" /> Radar account</p>
              <p className="mt-1 truncate font-medium">{a.name}</p>
              <p className="text-xs text-muted-foreground">{a.territory || "Unrouted"} · {a.owner_name || "Unassigned"} · score {Math.round(a.score || 0)} · {a.signal_count || 0} signal(s){a.research_score != null ? ` · deep dive ${a.research_score}/10` : ""}</p>
              {a.competitors?.length > 0 && <p className="text-xs text-muted-foreground">Signals: {a.competitors.join(", ")}</p>}
              {a.excluded_reason && <p className="text-xs text-red-300">No automated outreach: {a.excluded_reason}</p>}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1"><StrengthBadge strength={a.strength} /><AccountStatus status={a.status} /></div>
          </div>
          <Link to={`/admin/radar?account=${a.id}`} className="mt-2 inline-flex items-center gap-1 text-xs text-teal hover:underline">Open in Radar <ArrowUpRight className="h-3 w-3" /></Link>
        </div>
      )}
      {o?.contacts?.length > 0 && (
        <div className="rounded-2xl border border-line/10 bg-card p-4">
          <p className="eyebrow flex items-center gap-1.5"><Send className="h-3 w-3" /> Outbound</p>
          <p className="mt-1 text-xs text-muted-foreground">Contact since {fmtDateTime(o.contacts[0].created_at)} ({o.contacts[0].source || "added by hand"}) · email {String(o.contacts[0].email_status || "unchecked").replace("_", " ")} · {o.sends} email(s) sent</p>
          <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
            {o.enrollments.map((e) => <li key={e.id}>{e.sequence_name} · <span className="text-foreground">{ENR_STATUS[e.status] || e.status}</span> · {e.step_index} sent</li>)}
            {o.replies.map((r, i) => <li key={i}>Reply: <span className="text-foreground">{REPLY_LABELS[r.label] || r.label}</span> · {fmtDateTime(r.received_at)}</li>)}
          </ul>
          <Link to="/admin/outbound?tab=contacts" className="mt-2 inline-flex items-center gap-1 text-xs text-teal hover:underline">Open in Outbound <ArrowUpRight className="h-3 w-3" /></Link>
        </div>
      )}
      {events?.length > 0 && (
        <div className="rounded-2xl border border-line/10 bg-card p-4">
          <p className="eyebrow flex items-center gap-1.5"><CalendarCheck className="h-3 w-3" /> Events</p>
          <ul className="mt-1 space-y-1 text-xs text-muted-foreground">
            {events.map((r, i) => <li key={i}><span className="text-foreground">{r.event}</span> · {r.ticket_name || "pass"} · {String(r.status || "").replace("_", " ")}{r.checked_in ? " · attended" : ""}</li>)}
          </ul>
        </div>
      )}
    </section>
  );
}
