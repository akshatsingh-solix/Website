import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { ArrowLeft, Check, Download, ExternalLink, FlaskConical, Loader2, MailCheck, Phone, Plus, Search, Send, ShieldAlert, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { OwnerHistory } from "@/components/admin/OwnerHistory";
import { CrmContext } from "@/components/admin/crmKit";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  addRadarSignal, createContact, deleteRadarSignal, findAccountPhones, findContactPhone, enrichRadarAccount, enrollContacts, fetchGate, fetchRadarAccount, fetchSequences, findContactEmail, findRadarPeople, formatApiError,
  patchContact, patchRadarAccount, promoteToLead, requestResearch, reviewResearch, verifyContact,
} from "@/lib/adminApi";
import { buildBrief, saveBrief } from "@/lib/radarBrief";
import { CHANNEL_LABELS, Figures, StageBadge, canAccess, fmtDate, fmtDateTime, inputCls, selectCls, useCan } from "@/components/admin/kit";
import { useAdmin } from "@/components/admin/AdminAuth";
import { EASE } from "@/components/admin/motion";
import { GradeDot, MiniFan, leadReason } from "@/components/admin/RadarFan";
import { CaseCard } from "@/components/admin/RadarCase";
import { GradeBadge, OpenerIdeas, WhyNowCard } from "@/components/admin/ProspectKit";
import { TwinsCard } from "@/components/admin/LookalikeKit";
import { CommitteeCard, FirstTouchButton, JourneyCard, PitchPlan, QualityCard } from "@/components/admin/RadarIntel";
import { AccountStatus, BASIS_LABELS, DiveBadge, Highlight, RepRule, SCORE_PART_LABELS, SEGMENT_LABELS, SegmentBadge, SIGNAL_LABELS, SIZE_SOURCE_LABELS, SIZE_STATUS_LABELS, STATUS_LABELS, StrengthBadge, useHighlighter } from "@/components/admin/radarKit";
import { cn } from "@/lib/utils";

const Row = ({ label, children }) => (children || children === 0 ? (
  <div className="grid grid-cols-3 gap-3 border-b border-line/5 py-2 text-sm">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="col-span-2 break-words text-foreground">{children}</dd>
  </div>
) : null);

const EMAIL_TONE = { valid: "text-emerald-300", mx_only: "text-amber-300", catch_all: "text-amber-300", risky: "text-amber-300", invalid: "text-red-300", unknown: "text-muted-foreground", unchecked: "text-muted-foreground", missing: "text-muted-foreground" };

// The other accounts beside the open one: the Radar in small, and the list it was opened from.
const Beside = ({ id, accounts, fan, labels, onOpen, onClose }) => {
  const open = accounts.find((x) => x.id === id) || fan.find((x) => x.id === id);
  const reason = open && leadReason(open);
  const same = useMemo(() => accounts.filter((x) => !reason || leadReason(x) === reason).sort((x, y) => (y.prospect?.timing || 0) - (x.prospect?.timing || 0)), [accounts, reason]);
  const list = same.length ? same : accounts;
  const row = useRef(null);
  useEffect(() => { row.current?.scrollIntoView({ block: "nearest" }); }, [id]);
  return (
    <div className="dark mh-top hidden min-h-0 flex-col border-r border-line/10 px-4 pt-6 text-foreground xl:flex">
      <MiniFan accounts={fan} selected={id} labels={labels} />
      <button type="button" onClick={onClose} className="mt-6 flex min-h-[40px] shrink-0 items-center gap-2 rounded-lg px-3 text-left font-medium transition-colors hover:bg-line/10"><ArrowLeft className="h-4 w-4 shrink-0" strokeWidth={1.5} />{labels?.[reason]?.label || "All accounts"}</button>
      <ul className="mt-1 min-h-0 flex-1 overflow-y-auto pb-6" aria-label="More accounts">
        {list.slice(0, 80).map((x) => (
          <li key={x.id}><button type="button" ref={x.id === id ? row : undefined} aria-current={x.id === id ? "true" : undefined} onClick={() => onOpen(x.id)}
            className={cn("grid min-h-[36px] w-full grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-3 text-left transition-colors", x.id === id ? "bg-line/15 font-medium" : "text-muted-foreground hover:bg-line/10 hover:text-foreground")}>
            <GradeDot grade={x.prospect?.grade} /><span className="truncate">{x.name}</span><span className="text-sm tabular-nums" title="Timing">{x.prospect?.timing ?? ""}</span></button></li>
        ))}
      </ul>
    </div>
  );
};

// How far the account has got. "Excluded" and other side states show as plain text instead.
const PATH = ["new", "researching", "ready", "contacted", "replied", "meeting_booked", "opportunity", "won"];
const StatusPath = ({ status }) => {
  const steps = PATH.filter((k) => STATUS_LABELS[k]);
  const at = steps.indexOf(status);
  if (at < 0) return <p className="mt-5 text-sm text-muted-foreground">{STATUS_LABELS[status] || status}</p>;
  return (
    <ol className="mt-5 grid grid-flow-col gap-1 [grid-auto-columns:minmax(0,1fr)]" aria-label={`Status: ${STATUS_LABELS[status]}`}>
      {steps.map((k, i) => (
        <li key={k} aria-current={i === at ? "step" : undefined} className={cn("text-[13px] leading-[18px]", i === at ? "font-medium" : "text-muted-foreground")}>
          <span className="block h-1 overflow-hidden rounded-sm bg-line/10">{i <= at && <i className="mh-grow-x block h-full bg-[var(--s1)]" style={{ "--i": i * 1.6 }} />}</span>
          <span className={cn("mt-2 block", i !== at && "hidden sm:block")}>{STATUS_LABELS[k]}</span>
        </li>
      ))}
    </ol>
  );
};

export function AccountDrawer({ id, meta, accounts = [], fan = [], labels, onClose, onChanged, onOpen }) {
  const can = useCan();
  const { user } = useAdmin();
  const hl = useHighlighter(meta?.highlight);
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ owner: "", status: "new", notes: "", reason: "" });
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(null);
  const [sequences, setSequences] = useState([]);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const d = await fetchRadarAccount(id, { fresh: true });
      setData(d);
      setForm({ owner: d.account.owner || "", status: d.account.status || "new", notes: d.account.notes || "", reason: "" });
    } catch (e) {
      toast.error(formatApiError(e));
    }
  }, [id]);

  useEffect(() => { setData(null); load(); }, [load]);
  useEffect(() => { if (id && can("editLeads")) fetchSequences().then(setSequences).catch(() => {}); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const a = data?.account;
  // Company-level fields belong to the account owner; admins and people with full Radar access can change any account,
  // and anyone working the Radar can claim an unassigned one. The server enforces the same rule.
  const me = (user?.email || "").toLowerCase();
  const isOwner = !!a?.owner && a.owner.toLowerCase() === me;
  const canEditAccount = !!a && can("editRadar") && (user?.role === "admin" || canAccess(user, "radar", "full") || isOwner);
  const canClaim = !!a && can("editRadar") && !a.owner && !canEditAccount;
  const dirty = a && (form.owner !== (a.owner || "") || form.status !== a.status || form.notes !== (a.notes || ""));

  const act = async (key, fn, ok) => {
    setBusy(key);
    try {
      const r = await fn();
      if (ok) toast.success(typeof ok === "function" ? ok(r) : ok);
      await load();
      onChanged?.();
      return r;
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(d?.reasons ? `${d.message} ${d.reasons.join("; ")}` : formatApiError(e));
      return null;
    } finally {
      setBusy(null);
    }
  };

  const save = () => act("save", () => patchRadarAccount(a.id, { owner: form.owner, status: form.status, notes: form.notes, reason: form.reason || undefined }), "Account updated");

  const download = async () => {
    setBusy("brief");
    try {
      saveBrief(await buildBrief([data], { terms: meta?.highlight }), `Lead brief - ${a.name}`);
    } catch (e) {
      toast.error(`Couldn't build the brief: ${e.message}`);
    } finally {
      setBusy(null);
    }
  };

  const signalsBy = (types) => (data?.signals || []).filter((s) => types.includes(s.type));
  const dive = data?.research?.find((r) => ["approved", "draft"].includes(r.status));
  const queued = data?.research?.find((r) => ["queued", "running"].includes(r.status));

  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="grid w-full max-w-none grid-cols-1 gap-0 overflow-hidden border-0 bg-background p-0 text-foreground sm:max-w-3xl xl:w-[calc(100vw-232px)] xl:max-w-[1400px] xl:grid-cols-[328px_minmax(0,1fr)]" data-testid="account-drawer">
        <Beside id={id} accounts={accounts} fan={fan} labels={labels} onOpen={onOpen} onClose={onClose} />
        <div className="min-h-0 overflow-y-auto px-4 pb-24 pt-6 sm:px-8" key={id}>
        {!a ? (
          <div className="grid h-full place-items-center"><SheetTitle className="sr-only">Loading account</SheetTitle><SheetDescription className="sr-only">The account's details are loading.</SheetDescription><Loader2 className="h-6 w-6 animate-spin text-primary-ink" /></div>
        ) : (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: EASE }}>
            <SheetHeader className="pr-12 text-left">
              <div className="order-2 flex flex-wrap items-center gap-1.5"><GradeBadge prospect={a.prospect} /><StrengthBadge strength={a.strength} /><SegmentBadge segment={a.segment} employees={a.employees} status={a.size_status} flags={a.size_flags} /><AccountStatus status={a.status} /><DiveBadge score={a.research_score} verdictClass={a.verdict_class} />{a.surge && <span className="text-[11px] text-red-300">Surging</span>}</div>
              <SheetTitle className="font-display text-[28px] font-medium leading-9">{a.name}</SheetTitle>
              <SheetDescription>
                {a.territory} · {a.owner_name || "Unassigned"}{(a.owner_basis || a.route_basis) ? ` (${BASIS_LABELS[a.owner_basis || a.route_basis] || a.owner_basis})` : ""}{a.domains?.length ? ` · ${a.domains.join(", ")}` : ""}
              </SheetDescription>
              {a.route_note && <p className="flex items-center gap-1.5 text-xs text-amber-200" data-testid="account-route-note"><ShieldAlert className="h-3.5 w-3.5 shrink-0" /> {a.route_note}</p>}
              {a.excluded_reason && <p className="flex items-center gap-1.5 text-xs text-red-300"><ShieldAlert className="h-3.5 w-3.5" /> No automated outreach: {a.excluded_reason}</p>}
            </SheetHeader>

            <div className="mt-4 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={download} disabled={busy === "brief"} data-testid="download-brief">{busy === "brief" ? <Loader2 className="animate-spin" /> : <Download />} Download the full brief</Button>
              {can("editLeads") && (
                <Button size="sm" variant="outline" onClick={() => act("research", () => requestResearch(a.id), "Deep dive requested; it drafts in a minute or two")} disabled={!!queued || busy === "research"}>
                  {busy === "research" || queued ? <Loader2 className="animate-spin" /> : <FlaskConical />} {queued ? "Deep dive running" : dive ? "Refresh deep dive" : "Request deep dive"}
                </Button>
              )}
            </div>

            <StatusPath status={a.status} />
            {a.next_action && (
              <div className="mt-5 rounded-[20px] bg-[#beee33] px-6 py-5 text-[#1b2400]" data-testid="account-next-step">
                <p className="text-sm text-[#36430a]">Next step</p>
                <p className="font-display text-[22px] leading-7">{a.next_action.label}</p>
                <p className="text-[#36430a]">{a.next_action.why}</p>
              </div>
            )}
            <Figures className="mt-6" size="text-[22px] leading-8" items={[["Score", Math.round(a.score || 0)], ["Signals", a.signal_count || 0], ["Last 30 days", a.signals_30d || 0], ["Latest", a.latest_signal_at ? fmtDate(a.latest_signal_at) : "—"]].map(([label, value]) => ({ label, value }))} />

            <Tabs defaultValue={dive ? "dive" : "overview"} className="mt-5">
              <TabsList className="flex h-auto justify-start gap-5 overflow-x-auto rounded-none border-b border-line/10 bg-transparent p-0">
                {[["overview", "Overview"], ["signals", `Signals (${data.signals.length})`], ["dive", "Deep dive"], ["contacts", `Contacts (${data.contacts.length})`], ["website", `Website (${data.leads.length})`], ["history", "History"]].map(([v, l]) => (
                  <TabsTrigger key={v} value={v} className="min-h-[44px] shrink-0 rounded-none border-b-2 border-transparent px-0 text-[15px] font-normal text-muted-foreground shadow-none transition-colors hover:text-foreground data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:font-medium data-[state=active]:text-foreground data-[state=active]:shadow-none">{l}</TabsTrigger>
                ))}
              </TabsList>

              <TabsContent value="overview" className="mt-4 space-y-5">
                <CrmContext radarCompanyId={a.id} />
                {a.prospect?.theories ? <CaseCard key={`case-${a.id}`} account={a} stageLabels={meta?.stage_labels} canWork={can("editRadar")} onChanged={async () => { await load(); onChanged?.(); }} /> : <WhyNowCard prospect={a.prospect} stageLabels={meta?.stage_labels} />}
                <TwinsCard twins={a.twins} onOpen={onOpen} />
                <OpenerIdeas key={a.id} ideas={data.openers?.ideas} forRole={data.openers?.for} company={a.name} hypothesis={a.prospect?.keys?.[0]} />
                <ScoreBreakdown account={a} />
                <JourneyCard account={a} />
                <CommitteeCard committee={a.committee} />
                <PitchPlan fit={data.fit} products={meta?.products} canEdit={canEditAccount} busy={busy === "owned"}
                  onSaveOwned={(owned) => act("owned", () => patchRadarAccount(a.id, { products_owned: owned }), "Products saved")} />
                <QualityCard accountId={a.id} quality={data.quality} canConfirm={canEditAccount} onChanged={load} />
                {!canEditAccount && (canClaim || (can("editRadar") && a.owner)) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/10 bg-card p-3 text-xs text-muted-foreground" data-testid="account-owner-lock">
                    <span>{canClaim ? "Nobody owns this account yet. Claim it to work it and edit its details." : `Owned by ${a.owner_name || a.owner}. Only the owner or an admin can change this account.`}</span>
                    {canClaim && <Button size="sm" variant="outline" disabled={busy === "claim"} onClick={() => act("claim", () => patchRadarAccount(a.id, { owner: me }), "You now own this account")}>{busy === "claim" ? <Loader2 className="animate-spin" /> : <Check />} Claim it</Button>}
                  </div>
                )}
                {canEditAccount ? (
                  <section className="rounded-2xl border border-line/10 bg-card p-4" data-testid="account-workflow">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Owner
                        <select value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} className={cn(selectCls, "mt-1 w-full")}>
                          <option value="">Unassigned</option>
                          {meta?.team?.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}
                          {form.owner && !meta?.team?.some((m) => m.email === form.owner) && <option value={form.owner}>{form.owner}</option>}
                        </select>
                      </label>
                      <label className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Status
                        <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={cn(selectCls, "mt-1 w-full")}>
                          {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                      </label>
                    </div>
                    {form.status !== a.status && <Input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Why (optional)" className="mt-2 h-9 border-line/15 bg-background text-sm" />}
                    <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={3} placeholder="Notes: who you spoke to, next step…" className="mt-3 border-line/15 bg-background text-sm" />
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <p className="text-[11px] text-muted-foreground">Choosing an owner here overrides territory routing for this account.</p>
                      <Button size="sm" onClick={save} disabled={!dirty || busy === "save"}>{busy === "save" ? <Loader2 className="animate-spin" /> : <Check />} Save</Button>
                    </div>
                  </section>
                ) : a.notes ? <p className="whitespace-pre-wrap rounded-xl border border-line/10 bg-card p-4 text-sm text-muted-foreground">{a.notes}</p> : null}
                <dl>
                  <Row label="Competitors">{(a.competitors || []).join(", ")}</Row>
                  <Row label="Signal types">{(a.signal_types || []).map((t) => SIGNAL_LABELS[t] || t).join(", ")}</Row>
                  <Row label="Product fit">{a.primary_product && `${a.primary_product.replace(/-/g, " ")} (${a.primary_line})`}</Row>
                  <Row label="Countries">{(a.countries || []).join(", ")}</Row>
                  <Row label="States">{(a.states || []).join(", ")}</Row>
                  <Row label="Size">{(a.segment || a.employees || a.size_status) && <SizeDetail a={a} />}</Row>
                  <Row label="HQ">{[a.hq?.location || a.hq?.city, a.hq?.state, a.hq?.country].filter(Boolean).join(", ")}</Row>
                  <Row label="Industry">{a.industry}</Row>
                  <Row label="Existing customer">{a.is_customer ? "Yes" : null}</Row>
                  <Row label="First seen">{a.first_seen_at && fmtDateTime(a.first_seen_at)}</Row>
                </dl>
                {canEditAccount && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/10 bg-card p-3 text-xs text-muted-foreground">
                    <span>Size, HQ and website from public registers (Wikidata, GLEIF, SEC, Companies House) and any company-data key set up. Never overwrites what you typed.{a.firmographics?.at ? ` Last looked up ${fmtDate(a.firmographics.at)}.` : ""}</span>
                    <Button size="sm" variant="outline" disabled={busy === "enrich"} onClick={() => act("enrich", () => enrichRadarAccount(a.id), "Company details looked up")}>{busy === "enrich" ? <Loader2 className="animate-spin" /> : <Search />} Look up size and HQ</Button>
                  </div>
                )}
                {canEditAccount && <AccountDetails account={a} onSave={(body) => act("details", () => patchRadarAccount(a.id, body), "Details saved")} busy={busy === "details"} />}
                <RepRule />
              </TabsContent>

              <TabsContent value="signals" className="mt-4 space-y-5">
                {[["Competitor job postings", ["competitor_job"]], ["Problem signals (no competitor named)", ["problem_job"]], ["Hiring for a project", ["project_job"]], ["Researching competitors (intent data)", ["intent"]], ["Website visits by this organisation", ["visit"]], ["DNS and certificates", ["dns", "cert"]], ["Filings, tenders, public spend and news", ["filing", "tender", "spend", "news"]], ["LinkedIn", ["linkedin"]]].map(([title, types]) => {
                  const rows = signalsBy(types);
                  if (!rows.length) return null;
                  return (
                    <section key={title}>
                      <p className="eyebrow mb-2">{title} · {rows.length}</p>
                      <ul className="divide-y divide-line/5 rounded-xl border border-line/10 bg-card">
                        {rows.map((s) => (
                          <li key={s.id} className="p-3 text-sm">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <p className="font-medium text-foreground">
                                  <Highlight text={s.role_title || s.title || s.person || s.record_value} hl={hl} />
                                  {s.action === "added" && <span className="ml-2 rounded-full border border-red-400/30 bg-red-500/10 px-2 py-0.5 text-[10px] text-red-200">New since the last scan</span>}
                                  {s.action === "removed" && <span className="ml-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[10px] text-amber-200">No longer in use</span>}
                                </p>
                                {s.evidence_text && <p className="mt-1 text-xs text-muted-foreground"><span className="text-foreground/70">Why it matched: </span><Highlight text={s.evidence_text} hl={hl} /></p>}
                                <p className="mt-1 text-[11px] text-muted-foreground">{[s.competitor_product || s.problem_term, s.role_strength, s.location || s.country, s.posted_at && fmtDate(s.posted_at), `first seen ${fmtDate(s.first_seen_at)}`, s.source].filter(Boolean).join(" · ")}</p>
                              </div>
                              <div className="flex items-center gap-1">
                                {s.evidence_url && <a href={s.evidence_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-teal hover:underline">Open <ExternalLink className="h-3 w-3" /></a>}
                                {can("manage") && <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Remove signal" onClick={() => window.confirm("Remove this signal?") && act("del", () => deleteRadarSignal(s.id), "Signal removed")}><Trash2 className="h-3.5 w-3.5" /></Button>}
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })}
                {!data.signals.length && <p className="text-sm text-muted-foreground">No signals yet.</p>}
                {can("editLeads") && <AddSignal meta={meta} onAdd={(body) => act("signal", () => addRadarSignal(a.id, body), "Signal added")} busy={busy === "signal"} />}
              </TabsContent>

              <TabsContent value="dive" className="mt-4">
                {dive ? <DeepDive r={dive} hl={hl} can={can} onReview={(body) => act("review", () => reviewResearch(dive.id, body), body.action === "approve" ? "Deep dive approved" : body.action === "reject" ? "Deep dive rejected" : "Saved")} busy={busy === "review"} />
                  : <p className="text-sm text-muted-foreground">{queued ? "A deep dive is being drafted. It appears here for review when it's done." : "No deep dive yet. Request one above; it gathers the account's signals and fresh news and drafts a cited brief for review."}</p>}
                {data.research.filter((r) => r.status === "rejected" || r.status === "stale" || r.status === "failed").length > 0 && (
                  <p className="mt-4 text-[11px] text-muted-foreground">Older versions: {data.research.filter((r) => ["rejected", "stale", "failed"].includes(r.status)).map((r) => `v${r.version} ${r.status}`).join(", ")}</p>
                )}
              </TabsContent>

              <TabsContent value="contacts" className="mt-4 space-y-4">
                <Contacts account={a} contacts={data.contacts} enrollments={data.enrollments} sequences={sequences} can={can} busy={busy} act={act} />
              </TabsContent>

              <TabsContent value="website" className="mt-4">
                {data.leads.length ? (
                  <ul className="divide-y divide-line/5 rounded-xl border border-line/10 bg-card">
                    {data.leads.map((l) => (
                      <li key={l.id}>
                        <Link to={`/admin/leads?lead=${l.id}`} className="flex items-center justify-between gap-3 p-3 text-sm hover:bg-line/5" data-testid="account-lead-link">
                          <div className="min-w-0">
                            <p className="truncate font-medium">{l.name || l.email}</p>
                            <p className="truncate text-xs text-muted-foreground">{[l.job_title, l.email, l.owner ? `owner ${l.owner}` : "unassigned", CHANNEL_LABELS[l.channel]].filter(Boolean).join(" · ")}</p>
                          </div>
                          <div className="flex items-center gap-2"><span className="font-mono text-xs tabular-nums">{Math.round(l.score || 0)}</span><StageBadge stage={l.stage} /></div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">No website leads from this account yet. Leads link here automatically when their business email matches one of the account's domains.</p>}
              </TabsContent>

              <TabsContent value="history" className="mt-4 space-y-5">
                <OwnerHistory entity="company" id={a.id} refreshKey={a.owner} />
                <ul className="divide-y divide-line/5">
                  {[...(a.history || [])].reverse().map((h, i) => (
                    <li key={i} className="py-2 text-xs"><p className="text-foreground">{h.detail || h.action}</p><p className="mt-0.5 font-mono text-[10px] text-muted-foreground">{fmtDateTime(h.at)} · {h.by}</p></li>
                  ))}
                  {!a.history?.length && <li className="py-2 text-xs text-muted-foreground">No changes yet.</li>}
                </ul>
              </TabsContent>
            </Tabs>
          </motion.div>
        )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

// Where the size came from and how far to trust it, so nobody plans on a number the system only guessed.
function SizeDetail({ a }) {
  const src = a.employees_source || {};
  const how = src.match === "manual" ? "" : src.match === "domain" ? "matched by the company's website" : src.match === "name" ? "matched by name only" : "";
  return (
    <span>
      {[a.segment ? SEGMENT_LABELS[a.segment] : "Size unverified", a.employees && `${Number(a.employees).toLocaleString()} employees`, a.revenue_band].filter(Boolean).join(" · ")}
      {a.employees && src.via && <span className="block text-[11px] text-muted-foreground">{src.match === "manual"
        ? `Entered by ${src.by || "a person"}${src.at ? ` on ${fmtDate(src.at)}` : ""}: no lookup replaces it`
        : `From ${SIZE_SOURCE_LABELS[src.via] || (src.via === "web:own" ? "the company's website" : String(src.via || "").replace(/^web:/, ""))}${how ? `, ${how}` : ""}${a.size_status ? ` · ${SIZE_STATUS_LABELS[a.size_status] || a.size_status}` : ""}`}</span>}
      {(a.size_flags || []).map((f) => <span key={f} className="block text-[11px] text-amber-200">{f}: not used for the segment until confirmed.</span>)}
      {a.size_status === "unverified" && !(a.size_flags || []).length && <span className="block text-[11px] text-amber-200">Only one unconfirmed source: not used for the segment until confirmed.</span>}
    </span>
  );
}

function AccountDetails({ account, onSave, busy }) {
  const manualSize = account.employees_source?.match === "manual";
  const [v, setV] = useState({ domains: (account.domains || []).join(", "), country: account.hq?.country || "", state: account.hq?.state || "", zip: account.hq?.zip || "", revenue_band: account.revenue_band || "", industry: account.industry || "", is_customer: !!account.is_customer, manual_exclusion: account.manual_exclusion || "", employees: manualSize ? String(account.employees || "") : "" });
  return (
    <details className="rounded-xl border border-line/10 bg-card p-3 text-sm">
      <summary className="cursor-pointer text-xs uppercase tracking-[0.12em] text-muted-foreground">Account details, HQ and exclusions</summary>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <Input className={inputCls} placeholder="Web domains, comma separated" value={v.domains} onChange={(e) => setV({ ...v, domains: e.target.value })} />
        <Input className={inputCls} placeholder="Revenue band (e.g. $1B+)" value={v.revenue_band} onChange={(e) => setV({ ...v, revenue_band: e.target.value })} />
        <Input className={cn(inputCls, "sm:col-span-2")} placeholder="Industry (e.g. Commercial banking)" value={v.industry} onChange={(e) => setV({ ...v, industry: e.target.value })} />
        <label className="text-xs text-muted-foreground sm:col-span-2">Employees, if you know them (overrides every lookup; clear it to hand the size back to the lookups)
          <Input className={cn(inputCls, "mt-1")} type="number" min="0" placeholder={account.employees ? `Lookups say ${Number(account.employees).toLocaleString()}` : "e.g. 8500"} value={v.employees} onChange={(e) => setV({ ...v, employees: e.target.value })} />
        </label>
        <Input className={inputCls} placeholder="HQ country" value={v.country} onChange={(e) => setV({ ...v, country: e.target.value })} />
        <div className="flex gap-2"><Input className={inputCls} placeholder="HQ state" value={v.state} onChange={(e) => setV({ ...v, state: e.target.value })} /><Input className={inputCls} placeholder="ZIP" value={v.zip} onChange={(e) => setV({ ...v, zip: e.target.value })} /></div>
        <Input className={cn(inputCls, "sm:col-span-2")} placeholder="Exclude from outreach because… (leave empty to allow)" value={v.manual_exclusion} onChange={(e) => setV({ ...v, manual_exclusion: e.target.value })} />
        <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={v.is_customer} onChange={(e) => setV({ ...v, is_customer: e.target.checked })} /> Existing customer (blocks automated outreach)</label>
      </div>
      <div className="mt-3 flex justify-end"><Button size="sm" disabled={busy} onClick={() => onSave({ domains: v.domains.split(",").map((d) => d.trim()).filter(Boolean), hq: { country: v.country, state: v.state, zip: v.zip }, revenue_band: v.revenue_band || null, industry: v.industry.trim() || null, is_customer: v.is_customer, manual_exclusion: v.manual_exclusion, ...(v.employees.trim() ? { employees: Math.round(Number(v.employees)) } : manualSize ? { employees: 0 } : {}) })}>{busy ? <Loader2 className="animate-spin" /> : <Check />} Save details</Button></div>
    </details>
  );
}

function AddSignal({ meta, onAdd, busy }) {
  const [v, setV] = useState({ type: "linkedin", title: "", person: "", person_title: "", evidence_url: "", competitor_key: "" });
  return (
    <details className="rounded-xl border border-line/10 bg-card p-3 text-sm">
      <summary className="cursor-pointer text-xs uppercase tracking-[0.12em] text-muted-foreground">Log a signal by hand (e.g. a LinkedIn engager)</summary>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <select className={selectCls} value={v.type} onChange={(e) => setV({ ...v, type: e.target.value })}>{["linkedin", "news", "filing", "tender", "competitor_job", "problem_job", "project_job"].map((t) => <option key={t} value={t}>{SIGNAL_LABELS[t]}</option>)}</select>
        <select className={selectCls} value={v.competitor_key} onChange={(e) => setV({ ...v, competitor_key: e.target.value })}><option value="">No competitor</option>{meta?.competitors?.map((c) => <option key={c.key} value={c.key}>{c.product}</option>)}</select>
        <Input className={cn(inputCls, "sm:col-span-2")} placeholder="What happened (e.g. 'Liked an OpenText post about InfoArchive')" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
        {v.type === "linkedin" && <><Input className={inputCls} placeholder="Person" value={v.person} onChange={(e) => setV({ ...v, person: e.target.value })} /><Input className={inputCls} placeholder="Their title" value={v.person_title} onChange={(e) => setV({ ...v, person_title: e.target.value })} /></>}
        <Input className={cn(inputCls, "sm:col-span-2")} placeholder="Evidence link (https://…)" value={v.evidence_url} onChange={(e) => setV({ ...v, evidence_url: e.target.value })} />
      </div>
      <div className="mt-3 flex justify-end"><Button size="sm" disabled={busy || !v.title.trim()} onClick={() => onAdd({ ...v, competitor_key: v.competitor_key || null, evidence_url: v.evidence_url || null, person: v.person || null, person_title: v.person_title || null })}><Plus /> Add signal</Button></div>
    </details>
  );
}

function DeepDive({ r, hl, can, onReview, busy }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState({ headline: r.headline || "", summary: r.summary || "", trigger: r.trigger || "", why_solix_wins: r.why_solix_wins || "", subject: r.first_touch?.subject || "", body: r.first_touch?.body || "", score: r.score ?? 0 });
  const blocks = (r.checks || []).filter((c) => c.level === "block");
  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("rounded-full border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em]", r.status === "approved" ? "border-emerald-400/40 text-emerald-200" : "border-amber-400/40 text-amber-200")}>{r.status === "approved" ? `Approved by ${r.reviewed_by}` : "Draft, waiting for review"}</span>
        <span className="text-xs text-muted-foreground">Score {r.score}/10 · {r.verdict} · {fmtDate(r.created_at)} · {r.provider === "rules" ? "rules-based (no AI model)" : r.model || r.provider}</span>
      </div>
      {(r.checks || []).length > 0 && (
        <ul className="space-y-1 rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-xs">
          {r.checks.map((c, i) => <li key={i} className={c.level === "block" ? "text-red-300" : "text-amber-200"}>{c.level === "block" ? "Must fix: " : "Check: "}{c.message}</li>)}
        </ul>
      )}
      {(r.source_notes || []).length > 0 && (
        <ul className="space-y-1 text-xs text-amber-200">{r.source_notes.map((n) => <li key={n}>{n}</li>)}</ul>
      )}
      {edit ? (
        <div className="space-y-2">
          <Input className={inputCls} value={v.headline} onChange={(e) => setV({ ...v, headline: e.target.value })} placeholder="Headline" />
          <Textarea rows={4} className="border-line/15 bg-background text-sm" value={v.summary} onChange={(e) => setV({ ...v, summary: e.target.value })} placeholder="What we found (cite sources as [1])" />
          <Textarea rows={3} className="border-line/15 bg-background text-sm" value={v.trigger} onChange={(e) => setV({ ...v, trigger: e.target.value })} placeholder="Trigger" />
          <Textarea rows={3} className="border-line/15 bg-background text-sm" value={v.why_solix_wins} onChange={(e) => setV({ ...v, why_solix_wins: e.target.value })} placeholder="Why Solix wins" />
          <Input className={inputCls} value={v.subject} onChange={(e) => setV({ ...v, subject: e.target.value })} placeholder="First touch subject" />
          <Textarea rows={7} className="border-line/15 bg-background font-mono text-xs" value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} />
          <label className="flex items-center gap-2 text-xs text-muted-foreground">Score <input type="number" min={0} max={10} value={v.score} onChange={(e) => setV({ ...v, score: Number(e.target.value) })} className={cn(selectCls, "h-8 w-20")} /></label>
          <div className="flex gap-2"><Button size="sm" disabled={busy} onClick={() => { onReview({ action: "save", headline: v.headline, summary: v.summary, trigger: v.trigger, why_solix_wins: v.why_solix_wins, score: v.score, first_touch: { subject: v.subject, body: v.body } }); setEdit(false); }}>Save edits</Button><Button size="sm" variant="ghost" onClick={() => setEdit(false)}>Cancel</Button></div>
        </div>
      ) : (
        <>
          {r.headline && <p className="border-l-2 border-emerald-400/60 pl-3 font-medium text-foreground"><Highlight text={r.headline} hl={hl} /></p>}
          {r.summary && <section><p className="eyebrow mb-1">What we found</p><p className="text-muted-foreground"><Highlight text={r.summary} hl={hl} /></p></section>}
          {r.trigger && <section><p className="eyebrow mb-1">Trigger</p><p className="text-muted-foreground"><Highlight text={r.trigger} hl={hl} /></p></section>}
          {r.why_solix_wins && <section><p className="eyebrow mb-1">Why Solix wins</p><p className="text-muted-foreground">{r.why_solix_wins}</p></section>}
          {(r.evidence || []).length > 0 && (
            <section><p className="eyebrow mb-1">Evidence</p>
              <ol className="space-y-1.5 text-xs">{r.evidence.map((e) => (
                <li key={e.n}>
                  <span className="font-mono text-muted-foreground">[{e.n}]</span> {e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer" className="text-teal hover:underline">{e.title || e.url}</a> : e.title} {e.date && <span className="text-muted-foreground">({e.date})</span>}
                  {String(e.kind || "").startsWith("web") && <span className="ml-1 rounded border border-line/15 px-1 text-[10px] text-muted-foreground">web</span>}
                  {e.excerpt && <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">{e.excerpt}</p>}
                </li>
              ))}</ol>
            </section>
          )}
          {(r.contacts || []).length > 0 && (
            <section>
              <p className="eyebrow mb-1">People to reach</p>
              <ul className="space-y-1 text-xs">
                {r.contacts.map((c) => (
                  <li key={c.name}>
                    <span className="text-foreground">{c.name}</span> · <span className="text-muted-foreground">{c.title}</span>
                    {c.source_url && <a href={c.source_url} target="_blank" rel="noopener noreferrer" className="ml-2 text-teal hover:underline">named in {c.source_title || "source"}</a>}
                  </li>
                ))}
              </ul>
              {r.status === "draft" && <p className="mt-1 text-[11px] text-muted-foreground">Approving this deep dive adds these people to Contacts with the page that named them.</p>}
            </section>
          )}
          {(r.first_touch?.subject || r.first_touch?.body) && (
            <section><p className="eyebrow mb-1">Suggested opener</p>
              <div className="rounded-xl border border-line/10 bg-card p-3"><p className="text-xs font-medium">Subject: {r.first_touch.subject}</p><pre className="mt-2 whitespace-pre-wrap font-sans text-xs text-muted-foreground">{r.first_touch.body}</pre></div>
            </section>
          )}
          {r.gaps && <section><p className="eyebrow mb-1">Still to confirm</p><p className="text-xs text-muted-foreground">{r.gaps}</p></section>}
        </>
      )}
      {can("editLeads") && !edit && (
        <div className="flex flex-wrap gap-2 border-t border-line/10 pt-3">
          {r.status === "draft" && <Button size="sm" disabled={busy || blocks.length > 0} onClick={() => onReview({ action: "approve" })} title={blocks.length ? "Fix the 'must fix' items first" : ""}><Check /> Approve</Button>}
          <Button size="sm" variant="outline" onClick={() => setEdit(true)}>Edit</Button>
          {r.status === "draft" && <Button size="sm" variant="ghost" disabled={busy} onClick={() => { const reason = window.prompt("Why reject this deep dive?"); if (reason !== null) onReview({ action: "reject", reason }); }}>Reject</Button>}
        </div>
      )}
      <RepRule />
    </div>
  );
}

function Contacts({ account, contacts, enrollments, sequences, can, busy, act }) {
  const [add, setAdd] = useState({ name: "", email: "", title: "", linkedin_url: "" });
  const [seq, setSeq] = useState("");
  const [gates, setGates] = useState({});
  const [promote, setPromote] = useState(null);

  useEffect(() => { if (!seq && sequences.length) setSeq(sequences.find((s) => s.active)?.id || ""); }, [sequences, seq]);
  // A gate result only holds for the contact as it was checked; any edit (verify, suppress, country) hides it.
  const gateSig = (c) => [c.email, c.email_status, c.suppressed, c.country, c.updated_at].join("|");
  const checkGate = async (c) => {
    try {
      setGates((g) => ({ ...g, [c.id]: { loading: true } }));
      const g = await fetchGate(c.id);
      setGates((x) => ({ ...x, [c.id]: { ...g, sig: gateSig(c) } }));
      const forRegion = sequences.find((s) => s.active && s.region === g.region);
      if (forRegion) setSeq(forRegion.id);
    } catch (e) {
      toast.error(formatApiError(e));
    }
  };
  const active = (cid) => enrollments.find((e) => e.contact_id === cid && ["pending_approval", "scheduled", "active", "paused"].includes(e.status));

  return (
    <>
      {can("editLeads") && <PeopleFinder account={account} act={act} busy={busy} />}
      <CompanyPhones account={account} act={act} busy={busy} />
      {contacts.length === 0 && <p className="text-sm text-muted-foreground">No contacts yet. Find people, add the ones from the deep dive, or anyone you know at {account.name}.</p>}
      <ul className="divide-y divide-line/5 rounded-xl border border-line/10 bg-card">
        {contacts.map((c) => {
          const e = active(c.id);
          const g = gates[c.id]?.sig === gateSig(c) ? gates[c.id] : null;
          return (
            <li key={c.id} className="p-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium">{c.name} {c.persona === "target" && <span className="ml-1 text-[10px] uppercase tracking-[0.12em] text-teal">target persona</span>}</p>
                  <p className="text-xs text-muted-foreground">{c.title || "No title"} · {c.email || "no email"} <span className={EMAIL_TONE[c.email_status]}>({(c.email_status || "").replace("_", " ")})</span>{c.suppressed && <span className="text-red-300"> · suppressed ({c.suppressed})</span>}</p>
                  {c.phone && <p className="text-xs"><a href={`tel:${c.phone}`} className="font-mono text-teal hover:underline">{c.phone}</a> <span className="text-muted-foreground">({c.phone_type === "mobile" ? "their mobile" : c.phone_type === "direct" ? "their direct line" : c.phone_type || "phone"}{c.phone_source ? `, ${PHONE_SOURCE[c.phone_source] || c.phone_source}` : ""})</span>{c.phone_dnc && <span className="ml-1 text-red-300">on a Do Not Call list: don't cold-call</span>}</p>}
                  {!c.phone && c.phone_pending && <p className="text-[11px] text-sky-200">Mobile requested from Apollo; it appears here within a few minutes.</p>}
                  {c.job_change_at && <p className="text-[11px] text-amber-200">Job change detected {fmtDate(c.job_change_at)}: confirm they're still in this role.</p>}
                  {c.lead_id && <Link to={`/admin/leads?lead=${c.lead_id}`} className="mt-1 inline-block text-xs text-teal hover:underline">Also a website lead: open it</Link>}
                  {e && <p className="mt-1 text-xs text-teal">In "{e.sequence_name}" · {e.status.replace("_", " ")} · {e.step_index} of {e.steps_total ?? e.steps?.length ?? "?"} sent</p>}
                </div>
                {can("editLeads") && (
                  <div className="flex flex-wrap gap-1">
                    {c.email ? <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={busy === `v${c.id}`} onClick={() => act(`v${c.id}`, () => verifyContact(c.id), (r) => `Email ${String(r.email_status).replace("_", " ")}`)}><MailCheck /> Verify</Button>
                      : <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={busy === `f${c.id}`} onClick={() => act(`f${c.id}`, () => findContactEmail(c.id), (r) => (r.found ? `Found ${r.found}` : "No verified address found"))}><Search /> Find email</Button>}
                    {c.email && !["valid", "invalid"].includes(c.email_status) && <Button size="sm" variant="ghost" className="h-7 text-xs" title="You've confirmed this address another way (e.g. Seamless or a reply)" disabled={busy === `m${c.id}`} onClick={() => act(`m${c.id}`, () => patchContact(c.id, { mark_verified: true }), "Marked verified")}><Check /> Mark verified</Button>}
                    {!c.phone && <Button size="sm" variant="ghost" className="h-7 text-xs" title="Their own number only: a direct line the company lists next to their name (free), else a verified mobile from Prospeo, Tomba or Apollo. Never the switchboard." disabled={busy === `ph${c.id}`} onClick={() => act(`ph${c.id}`, () => findContactPhone(c.id), (r) => (r.found ? `Found their ${r.type}: ${r.found}${r.notes?.length ? ` (${r.notes.join(", ")})` : ""}` : r.detail))}><Phone /> Find phone</Button>}
                    {c.email && <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setPromote({ email: c.email, name: c.name, job_title: c.title })}><UserPlus /> To lead</Button>}
                    {!e && c.email && <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => checkGate(c)}><ShieldAlert /> Check gate</Button>}
                    <FirstTouchButton contact={c} />
                  </div>
                )}
              </div>
              {g && !e && !g.loading && (
                <div className={cn("mt-2 rounded-lg border p-2 text-xs", g.ok ? "border-emerald-400/30 text-emerald-200" : "border-red-400/30 text-red-200")}>
                  {g.ok ? "Clear to enroll." : <>Blocked: {g.reasons.join("; ")}</>}
                  {g.warnings?.length > 0 && <p className="mt-1 text-amber-200">Note: {g.warnings.join("; ")}</p>}
                  {g.ok && can("editLeads") && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <select className={cn(selectCls, "h-8 text-xs")} value={seq} onChange={(ev) => setSeq(ev.target.value)}>{sequences.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
                      <Button size="sm" className="h-8 text-xs" disabled={!seq || busy === `e${c.id}`} onClick={() => act(`e${c.id}`, () => enrollContacts({ contact_ids: [c.id], sequence_id: seq }), (r) => (r.created.length ? "Enrolled; waiting in Outbound → Approvals" : `Blocked: ${(r.blocked[0]?.reasons || []).join("; ")}`))}><Send /> Enroll</Button>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {can("editLeads") && (
        <div className="rounded-xl border border-line/10 bg-card p-3">
          <p className="mb-2 text-xs uppercase tracking-[0.12em] text-muted-foreground">Add a contact</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input className={inputCls} placeholder="Full name" value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} />
            <Input className={inputCls} placeholder="Title" value={add.title} onChange={(e) => setAdd({ ...add, title: e.target.value })} />
            <Input className={inputCls} placeholder="Business email (optional)" value={add.email} onChange={(e) => setAdd({ ...add, email: e.target.value })} />
            <Input className={inputCls} placeholder="LinkedIn URL (optional)" value={add.linkedin_url} onChange={(e) => setAdd({ ...add, linkedin_url: e.target.value })} />
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">Where you found them is recorded for GDPR Art. 14. Business addresses only.</p>
          <div className="mt-2 flex justify-end"><Button size="sm" disabled={!add.name.trim() || busy === "addc"} onClick={async () => { const r = await act("addc", () => createContact({ ...add, email: add.email || null, linkedin_url: add.linkedin_url || null, company_id: account.id, source: "manual" }), "Contact added"); if (r) setAdd({ name: "", email: "", title: "", linkedin_url: "" }); }}><Plus /> Add</Button></div>
        </div>
      )}
      {promote && (
        <div className="rounded-xl border border-teal/30 bg-teal/5 p-3 text-sm">
          <p>Create an MQL lead for <b>{promote.name}</b> ({promote.email}) in the lead funnel, owned by {account.owner_name || "nobody yet"}?</p>
          <div className="mt-2 flex gap-2"><Button size="sm" onClick={async () => { await act("promote", () => promoteToLead(account.id, promote), "Lead created as MQL"); setPromote(null); }}>Create lead</Button><Button size="sm" variant="ghost" onClick={() => setPromote(null)}>Cancel</Button></div>
        </div>
      )}
    </>
  );
}

// Why the account scores what it does: signals by type (decayed), website visits and the deep dive.
function ScoreBreakdown({ account: a }) {
  const parts = Object.entries(a.score_parts || {});
  if (!parts.length) return null;
  const max = Math.max(1, ...parts.map(([, v]) => v));
  return (
    <section className="rounded-2xl border border-line/10 bg-card p-4" data-testid="score-breakdown">
      <p className="eyebrow">Why it scores {Math.round(a.score || 0)}</p>
      <ul className="mt-2 space-y-1.5">
        {parts.map(([k, v]) => (
          <li key={k} className="grid grid-cols-[minmax(120px,170px)_1fr_40px] items-center gap-3 text-xs">
            <span className="truncate text-muted-foreground">{SCORE_PART_LABELS[k] || k}</span>
            <span className="h-1.5 overflow-hidden rounded-full bg-line/10"><span className="block h-full rounded-full bg-teal/70" style={{ width: `${(v / max) * 100}%` }} /></span>
            <span className="text-right font-mono tabular-nums">{Math.round(v)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-muted-foreground">Most signals lose half their weight every 30 days; projects fade more slowly. An approved deep dive of 6 or more adds enough to clear the outreach floor of 30.</p>
    </section>
  );
}

// Live people search: leadership pages, public LinkedIn profiles found through search engines, and every contact-data
// source set up (Hunter, Tomba, Snov.io, People Data Labs, Apollo, Companies House), each with its source. Nothing is saved until "Add".
const VIA_LABELS = { hunter: "Hunter", linkedin_xray: "LinkedIn", tomba: "Tomba", snov: "Snov.io", pdl: "People Data Labs", apollo: "Apollo", companies_house: "Companies House", web: "Web",
  sec_officers: "SEC filings", prospeo: "Prospeo" };
const PHONE_SOURCE = { site_phones: "listed by the company", prospeo_mobile: "Prospeo (verified)", apollo_mobile: "Apollo", tomba_phone: "Tomba", sec_phone: "SEC filing", wikidata_phone: "Wikidata", site_switchboard: "company website" };
const PHONE_LABEL = { switchboard: "Switchboard", direct: "Direct line", media: "Media", investors: "Investor relations", sales: "Sales", support: "Support" };

function CompanyPhones({ account, act, busy }) {
  const [phones, setPhones] = useState(account.phones || null);
  const look = async () => {
    const r = await act("phones", () => findAccountPhones(account.id), (x) => `${x.phones.length} published number${x.phones.length === 1 ? "" : "s"}${x.contacts_updated ? `, ${x.contacts_updated} direct line(s) added to contacts` : ""}`);
    if (r) setPhones(r.phones);
  };
  return (
    <div className="rounded-xl border border-line/10 bg-card p-3 text-sm" data-testid="company-phones">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p><span className="font-medium">Company phone numbers</span> <span className="text-xs text-muted-foreground">Published on {account.domains?.[0] || "their site"}: switchboard, media, investor and direct lines. Free.</span></p>
        <Button size="sm" variant="outline" disabled={busy === "phones" || !account.domains?.length} onClick={look}>{busy === "phones" ? <Loader2 className="animate-spin" /> : <Phone />} {phones ? "Look again" : "Find numbers"}</Button>
      </div>
      {phones && (phones.length ? (
        <ul className="mt-2 grid gap-1 sm:grid-cols-2">
          {phones.map((p) => (
            <li key={p.e164} className="flex items-center justify-between gap-2 rounded-lg border border-line/10 px-2.5 py-1.5 text-xs">
              <span className="truncate">{p.person ? `${p.person} (direct)` : PHONE_LABEL[p.label] || p.label}</span>
              <a href={`tel:${p.e164}`} className="shrink-0 font-mono text-teal hover:underline">{p.number}</a>
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-xs text-muted-foreground">No numbers published on their contact, investor or press pages.</p>)}
    </div>
  );
}
function PeopleFinder({ account, act, busy }) {
  const [found, setFound] = useState(null);
  const [loading, setLoading] = useState(false);
  const search = async () => {
    setLoading(true);
    try {
      setFound(await findRadarPeople(account.id));
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setLoading(false);
    }
  };
  const add = (p) => act(`p:${p.name}`, () => createContact({
    company_id: account.id, name: p.name, title: p.title || undefined, email: p.email || undefined, linkedin_url: p.linkedin_url || undefined,
    source: p.via && p.via !== "linkedin_xray" ? p.via : "web_research", source_url: p.source_url || undefined,
  }), `${p.name} added`).then((created) => created && setFound((f) => f && { ...f, people: f.people.filter((x) => x.name !== p.name) }));
  return (
    <section className="rounded-xl border border-line/10 bg-card p-3" data-testid="people-finder">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm"><span className="font-medium">Find people</span> <span className="text-xs text-muted-foreground">Live search of the web, public LinkedIn profiles and every contact source set up, for who owns IT, data, architecture and records at {account.name} now.</span></p>
        <Button size="sm" variant="outline" onClick={search} disabled={loading}>{loading ? <Loader2 className="animate-spin" /> : <Search />} {found ? "Search again" : "Find people"}</Button>
      </div>
      {loading && <p className="mt-2 text-xs text-muted-foreground">Searching live sources, about 10 to 30 seconds…</p>}
      {found && (
        <div className="mt-3">
          <p className="text-[11px] text-muted-foreground">
            {found.sources_used.web_pages} web page(s){found.available.hunter ? `, ${found.sources_used.hunter} from Hunter` : ""}
            {found.sources_used.linkedin_xray ? `, ${found.sources_used.linkedin_xray} public LinkedIn profile(s)` : ""}{found.sources_used.other ? `, ${found.sources_used.other} from other contact sources` : ""}
            {!found.available.hunter && !found.available.contacts ? " (add a contact-data key such as HUNTER_API_KEY or TOMBA_KEY for work emails)" : ""}
            {found.hunter_domain && !(account.domains || []).includes(found.hunter_domain) ? ` (matched ${found.hunter_domain})` : ""}
            {found.email_pattern ? ` · email pattern ${found.email_pattern}` : ""}. Everyone listed is named in the linked source.
          </p>
          {(found.problems || []).map((p) => <p key={p} className="mt-1 text-xs text-amber-200">{p}</p>)}
          {found.people.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No new people named in the sources.</p> : (
            <ul className="mt-2 divide-y divide-line/5">
              {found.people.map((p) => (
                <li key={p.name} className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium">{p.name} {p.fills === "missing" && <span className="ml-1 rounded-full border border-amber-400/40 px-1.5 text-[10px] text-amber-200" title="Fills a buying-committee role you have nobody for">fills a gap: {p.persona_label}</span>}{p.fills === "committee" && <span className="ml-1 text-[10px] text-sky-200">{p.persona_label}</span>}{p.relevant && <span className="ml-1 text-[10px] uppercase tracking-[0.12em] text-teal">relevant</span>}{p.current && <span className="ml-1 text-[10px] uppercase tracking-[0.12em] text-emerald-300" title="A source shows they work there now">works there now</span>}</p>
                    <p className="text-xs text-muted-foreground">{p.title || "Title not given"}{p.email ? ` · ${p.email}${p.email_confidence ? ` (${p.email_confidence}%)` : ""}` : ""}</p>
                    {p.source_url && <a href={p.source_url} target="_blank" rel="noopener noreferrer" className="text-[11px] text-teal hover:underline">Source: {p.source_title || p.source_url}</a>}
                    {(p.also_via || []).length > 0 && <span className="ml-2 text-[11px] text-muted-foreground">also found by {p.also_via.map((v) => VIA_LABELS[v] || v).join(", ")}</span>}
                  </div>
                  <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={busy === `p:${p.name}`} onClick={() => add(p)}><UserPlus /> Add</Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
