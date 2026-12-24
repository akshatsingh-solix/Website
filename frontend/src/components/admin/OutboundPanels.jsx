import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, ChevronDown, Loader2, MailCheck, Pause, Play, Plus, Search, Send, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  createContact, createSequence, enrollContacts, fetchContacts, fetchEnrollments, fetchOutboundKpis, fetchReplies, fetchSequences, formatApiError, importContacts,
  enrichSeamless, logReply, patchContact, patchEnrollment, updateSequence, verifyContact,
} from "@/lib/adminApi";
import { CountUp, EASE } from "@/components/admin/motion";
import { Stage } from "@/components/admin/Stage";
import { Avatar } from "@/components/admin/ui";
import { Panel, ago, fmtDateTime, inputCls, selectCls, useCan, useLiveRefresh } from "@/components/admin/kit";
import { BounceTrack, GroundingNote } from "@/components/admin/OutboundControls";

const REPLY_LABELS = { needs_review: "Needs a person", interested: "Interested", meeting: "Meeting", objection: "Not now (90 days)", referral: "Referral", forward: "Forwarded", ooo: "Out of office", not_interested: "Not interested", unsubscribe: "Unsubscribe", neutral: "Neutral" };
const REPLY_TONE = { needs_review: "text-amber-300", interested: "text-emerald-300", meeting: "text-emerald-300", objection: "text-amber-300", referral: "text-sky-300", forward: "text-sky-300", ooo: "text-muted-foreground", not_interested: "text-red-300", unsubscribe: "text-red-300", neutral: "text-muted-foreground" };
const ENR_STATUS = { pending_approval: "Waiting for approval", scheduled: "Scheduled", active: "Sending", paused: "Paused", replied: "Replied", completed: "Finished", stopped: "Stopped", bounced: "Bounced",
  needs_review: "Reply needs a person" };
const ENR_DOT = { pending_approval: "bg-[var(--s2)]", needs_review: "bg-[var(--s2)]", scheduled: "bg-[var(--s1)]", active: "bg-[var(--t-green)]", replied: "bg-[var(--t-green)]", bounced: "bg-[var(--t-red)]" };
const EMAIL_TONE = { valid: "text-emerald-300", mx_only: "text-amber-300", catch_all: "text-amber-300", risky: "text-amber-300", invalid: "text-red-300" };

const errDetail = (e) => {
  const d = e?.response?.data?.detail;
  return d?.reasons ? `${d.message} ${d.reasons.join("; ")}` : formatApiError(e);
};

// --- Overview ------------------------------------------------------------------------------

// Sent, answered, positive, meeting: each bar is drawn on the same scale, so the drop between steps is the real one.
const SendFlow = ({ k, pct }) => {
  const replies = k.reply_rate == null ? null : Math.round((k.sends * k.reply_rate) / 100);
  const steps = [
    ["Emails sent", k.sends, `${k.contacts} contacts`], ["Reply rate", pct(k.reply_rate), replies == null ? "no sends yet" : `${replies} replies`, replies],
    ["Positive replies", k.positive, k.positive_rate !== null ? `${k.positive_rate}% of sends` : "Target 0.64%+"], ["Meetings", k.meetings, "booked from a reply"],
  ];
  const max = Math.max(1, k.sends);
  return (
    <div className="mt-5 grid grid-cols-2 gap-x-3 gap-y-6 lg:grid-cols-5">
      {steps.map(([label, value, sub, n = value], i) => (
        <div key={label} className="flex min-w-0 flex-col justify-end">
          <span className="flex h-28 items-end" aria-hidden="true"><i className="mh-grow-y block w-full rounded-t-md" style={{ "--i": i * 3, height: `max(3px, ${((n || 0) / max) * 100}%)`, background: i === 2 ? "#beee33" : "#4aa8dc" }} /></span>
          <span className="border-t border-line/20 pt-3 text-sm text-muted-foreground">{label}</span>
          <CountUp value={value} className="font-display text-[28px] leading-9" />
          <span className="text-sm text-muted-foreground">{sub}</span>
        </div>
      ))}
      <Link to="/admin/outbound?tab=approvals" className="group flex min-w-0 flex-col justify-end rounded-xl bg-line/[0.07] p-4 transition-colors hover:bg-line/[0.12]">
        <span className="text-sm text-muted-foreground">Waiting for approval</span>
        <CountUp value={k.pending_approval} className="font-display text-[28px] leading-9" />
        <span className="flex items-center gap-1 text-sm">Open approvals <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" strokeWidth={1.5} /></span>
      </Link>
    </div>
  );
};

export function OverviewPanel() {
  const [k, setK] = useState(null);
  const [days, setDays] = useState(30);
  const load = useCallback((silent) => fetchOutboundKpis(days, { fresh: !!silent }).then(setK).catch((e) => !silent && toast.error(formatApiError(e))), [days]);
  useEffect(() => { load(); }, [load]);
  useLiveRefresh(() => load(true), 30000);
  if (!k) return <Loader2 className="mx-auto my-16 h-6 w-6 animate-spin text-primary-ink" />;
  const pct = (v) => (v === null || v === undefined ? "—" : `${v}%`);
  const dod = [
    ["Autonomous daily runs", `${k.dod.autonomous_streak_days} of ${k.dod.target_streak} days`, k.dod.autonomous_streak_days >= k.dod.target_streak],
    ["Hard bounce under 3%", k.bounce_rate === null ? "No sends yet" : `${k.bounce_rate}%`, k.dod.bounce_ok === true],
    ["Qualified reply this week", k.qualified_replies_7d ? `${k.qualified_replies_7d} this week` : "None yet", k.dod.qualified_reply_this_week],
  ];
  return (
    <div className="space-y-6">
      <Stage order={10}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg">From send to meeting</h2>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">Window
            <select className={selectCls} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90].map((d) => <option key={d} value={d}>{d} days</option>)}</select></label>
        </div>
        <SendFlow k={k} pct={pct} />
      </Stage>
      <Panel title="Bounce rate" sub="Holds new enrollments at 1%, pauses at 2%">
        <BounceTrack value={k.bounce_rate} warn={1} pause={2} label={pct(k.bounce_rate)} />
      </Panel>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Day-30 definition of done" sub="From the EchoLocate requirements">
          <ul className="divide-y divide-line/10">
            {dod.map(([label, value, ok]) => (
              <li key={label} className="flex min-h-[44px] items-center justify-between gap-3 py-2">
                <span className="flex items-center gap-3">{ok ? <Check className="h-4 w-4 text-emerald-300" /> : <X className="h-4 w-4 text-muted-foreground" />}{label}</span>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">{value}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="By sequence and variant">
          {k.by_sequence.length ? (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead><tr className="text-left text-[11px] uppercase tracking-[0.12em] text-muted-foreground"><th className="py-1 pr-2 font-normal">Sequence</th><th className="font-normal">Var.</th><th className="text-right font-normal">Sends</th><th className="text-right font-normal">Replies</th><th className="text-right font-normal">Positive</th></tr></thead>
              <tbody>{k.by_sequence.map((r, i) => <tr key={i} className="border-t border-line/10"><td className="py-1.5 pr-2">{r.sequence}</td><td>{r.variant || "—"}</td><td className="text-right tabular-nums">{r.sends}</td><td className="text-right tabular-nums">{r.replies}</td><td className="text-right tabular-nums">{r.positive}</td></tr>)}</tbody>
            </table></div>
          ) : <p className="text-sm text-muted-foreground">No sends in this window.</p>}
        </Panel>
      </div>
      <p className="text-xs text-muted-foreground">{k.contacts} contacts · {k.suppressed} on the suppression list · enrollments: {Object.entries(k.enrollments || {}).map(([s, n]) => `${ENR_STATUS[s] || s} ${n}`).join(", ") || "none yet"}</p>
    </div>
  );
}

// --- Approvals -------------------------------------------------------------------------------

export function ApprovalsPanel() {
  const can = useCan();
  const [status, setStatus] = useState("pending_approval");
  const [data, setData] = useState({ items: [], total: 0 });
  const [open, setOpen] = useState(null);
  const [edit, setEdit] = useState({});
  const [busy, setBusy] = useState(null);
  const load = useCallback(() => fetchEnrollments({ status, page_size: 100 }, { fresh: true }).then(setData).catch((e) => toast.error(formatApiError(e))), [status]);
  useEffect(() => { load(); }, [load]);

  const act = async (e, body, msg) => {
    setBusy(e.id);
    try {
      await patchEnrollment(e.id, body);
      toast.success(msg);
      if (["approve", "reject"].includes(body.action)) { // go on to the next one in the list
        const at = data.items.findIndex((x) => x.id === e.id);
        setOpen((data.items[at + 1] || data.items[at - 1])?.id || null);
      }
      await load();
      return true;
    } catch (err) {
      toast.error(errDetail(err));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const current = data.items.find((e) => e.id === open) || data.items[0];
  const picked = data.items.some((e) => e.id === open); // on a phone the list shows until someone is picked
  const steps = current ? edit[current.id] || current.steps : [];
  const editable = current?.status === "pending_approval" && can("editLeads");
  const setStep = (i, patch) => setEdit({ ...edit, [current.id]: steps.map((x, j) => (j === i ? { ...x, ...patch } : x)) });

  return (
    <div data-testid="enrollments">
      <Stage order={8}>
        <select aria-label="Enrollments to show" className={selectCls} value={status} onChange={(e) => { setStatus(e.target.value); setOpen(null); }}>
          {[["pending_approval", "Waiting for approval"], ["scheduled,active", "Scheduled and sending"], ["paused", "Paused"], ["replied", "Replied"], ["completed,stopped", "Finished or stopped"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <span className="ml-3 text-sm tabular-nums text-muted-foreground">{data.total ?? data.items.length} enrollments</span>
      </Stage>
      {!current ? <Panel title="Enrollments"><p className="text-muted-foreground">Nothing here. Enroll contacts from a Radar account (Contacts tab) or from Outbound → Contacts.</p></Panel> : (
        <div className="grid items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
          <ul className={cn("space-y-1 lg:sticky lg:top-20 lg:block lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto", picked && "hidden")}>
            <AnimatePresence initial={false}>
              {data.items.map((e) => {
                const bad = e.grounding && !e.grounding.ok;
                const on = e.id === current.id;
                return (
                  <motion.li key={e.id} layout="position" exit={{ opacity: 0, x: 24 }} transition={{ duration: 0.25, ease: EASE }}>
                    <button type="button" aria-current={on ? "true" : undefined} onClick={() => setOpen(e.id)} className={cn("grid w-full grid-cols-[36px_minmax(0,1fr)] gap-3 rounded-xl px-4 py-3 text-left transition-colors", on ? "lg:bg-card lg:shadow-[0_1px_2px_rgb(16_28_48/0.08)]" : "hover:bg-line/[0.05]")}>
                      <Avatar name={e.contact_name} size={36} />
                      <span className="min-w-0"><span className="block truncate font-medium">{e.contact_name}</span><span className="block truncate text-sm text-muted-foreground">{e.company_name}</span>
                        <span className="mt-0.5 flex items-center gap-2 text-sm text-muted-foreground"><i className={cn("h-2 w-2 shrink-0 rounded-full", bad ? "bg-[var(--t-red)]" : ENR_DOT[e.status] || "bg-line/40")} />{bad ? "Unsupported claim" : ENR_STATUS[e.status] || e.status}</span></span>
                    </button>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
          <motion.article key={current.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: EASE }} className={cn("admin-glass min-w-0 rounded-2xl p-5 sm:p-6 lg:block", !picked && "hidden")}>
            <button type="button" className="mb-3 flex min-h-[44px] items-center gap-2 text-sm lg:hidden" onClick={() => setOpen(null)}><ArrowLeft className="h-4 w-4" /> All enrollments</button>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-lg">{current.contact_name}, {current.company_name}</h2>
                <p className="text-sm text-muted-foreground">{current.sequence_name} (variant {current.variant}){current.status !== "pending_approval" ? `, step ${current.step_index} of ${current.steps.length}` : ""}{current.opener_provider ? `, opener by ${current.opener_provider}` : ""}</p>
              </div>
              {can("editLeads") && (
                <div className="flex flex-wrap gap-2">
                  {current.status === "pending_approval" && <Button size="sm" variant="outline" disabled={busy === current.id} onClick={() => act(current, { action: "reject", reason: "Rejected at review" }, "Rejected")}><X /> Reject</Button>}
                  {current.status === "pending_approval" && <Button size="sm" disabled={busy === current.id} onClick={() => act(current, { action: "approve" }, "Approved: it sends at the next window")}>{busy === current.id ? <Loader2 className="animate-spin" /> : <Check />} Approve</Button>}
                  {["scheduled", "active"].includes(current.status) && <Button size="sm" variant="outline" onClick={() => act(current, { action: "pause" }, "Paused")}><Pause /> Pause</Button>}
                  {current.status === "paused" && <Button size="sm" variant="outline" onClick={() => act(current, { action: "resume" }, "Resumed")}><Play /> Resume</Button>}
                </div>
              )}
            </div>
            <blockquote className="mt-4 max-w-[60ch] font-display text-[22px] font-normal leading-[1.45]">“{current.opener}”</blockquote>
            <GroundingNote e={current} />
            <ol className="mt-5 space-y-5 border-t border-line/10 pt-5">
              {steps.map((s, i) => (
                <li key={`${current.id}-${i}`}>
                  <details open={i === 0} className="group/mail">
                    <summary className="flex cursor-pointer list-none items-center gap-2 text-sm text-muted-foreground"><ChevronDown className="h-4 w-4 -rotate-90 transition-transform group-open/mail:rotate-0" strokeWidth={1.5} />Email {i + 1}, day {s.day}<span className="min-w-0 truncate text-foreground group-open/mail:hidden">{s.subject}</span></summary>
                    <div className="mt-2">
                      {editable ? (
                        <>
                          <Input aria-label={`Email ${i + 1} subject`} className="bg-card font-medium" value={s.subject} onChange={(ev) => setStep(i, { subject: ev.target.value })} />
                          <Textarea aria-label={`Email ${i + 1} text`} rows={9} className="mt-2 bg-card text-[15px] leading-[22px]" value={s.body} onChange={(ev) => setStep(i, { body: ev.target.value })} />
                        </>
                      ) : <><p className="font-medium">{s.subject}</p><pre className="mt-1 max-w-[72ch] whitespace-pre-wrap font-sans text-[15px] leading-[22px]">{s.body}</pre></>}
                    </div>
                  </details>
                </li>
              ))}
            </ol>
            {edit[current.id] && <Button size="sm" variant="outline" className="mt-4" onClick={async () => { const { id } = current; if (await act(current, { action: "edit", steps: edit[id] }, "Emails updated")) setEdit((x) => ({ ...x, [id]: undefined })); }}>Save edits</Button>}
            <p className="mt-4 text-sm text-muted-foreground">An unsubscribe link and the postal address are added to every email when it's sent.</p>
            {(current.history || []).length > 0 && <p className="mt-1 text-sm text-muted-foreground">{current.history.slice(-4).map((h) => `${h.action}${h.detail ? ` (${h.detail})` : ""} ${ago(h.at)}`).join(", ")}</p>}
          </motion.article>
        </div>
      )}
    </div>
  );
}

// --- Contacts ---------------------------------------------------------------------------------

export function ContactsPanel() {
  const can = useCan();
  const [q, setQ] = useState("");
  const [data, setData] = useState({ items: [], total: 0 });
  const [selected, setSelected] = useState(new Set());
  const [sequences, setSequences] = useState([]);
  const [seq, setSeq] = useState("");
  const [add, setAdd] = useState({ name: "", email: "", title: "", company: "", domain: "", country: "" });
  const [csv, setCsv] = useState("");
  const [busy, setBusy] = useState(null);
  const [blocked, setBlocked] = useState([]);

  const load = useCallback(() => fetchContacts({ q, page_size: 200 }, { fresh: true }).then(setData).catch((e) => toast.error(formatApiError(e))), [q]);
  useEffect(() => { const t = setTimeout(load, 300); return () => clearTimeout(t); }, [load]);
  useEffect(() => { fetchSequences().then((s) => { setSequences(s); setSeq(s.find((x) => x.active)?.id || ""); }).catch(() => {}); }, []);

  const run = async (key, fn, msg) => {
    setBusy(key);
    try {
      const r = await fn();
      if (msg) toast.success(typeof msg === "function" ? msg(r) : msg);
      load();
      return r;
    } catch (e) {
      toast.error(errDetail(e));
      return null;
    } finally {
      setBusy(null);
    }
  };
  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  return (
    <div className="space-y-6">
      <Panel title="Contacts" action={
        <div className="relative"><Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="h-8 w-48 border-line/15 bg-background pl-8 text-xs" /></div>}>
        {can("editLeads") && selected.size > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-teal/30 bg-teal/5 p-2 text-sm">
            <span>{selected.size} selected</span>
            <select className={cn(selectCls, "h-8 text-xs")} value={seq} onChange={(e) => setSeq(e.target.value)}>{sequences.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <Button size="sm" disabled={!seq || busy === "enroll"} onClick={async () => { const r = await run("enroll", () => enrollContacts({ contact_ids: [...selected], sequence_id: seq }), (r) => `${r.created.length} enrolled, ${r.blocked.length} blocked by the gate`); if (r) { setBlocked(r.blocked); setSelected(new Set()); } }}><Send /> Enroll</Button>
          </div>
        )}
        {blocked.length > 0 && (
          <ul className="mb-3 space-y-1 rounded-xl border border-red-400/20 bg-red-400/5 p-3 text-xs text-red-200">
            {blocked.map((b) => <li key={b.contact_id}><b>{b.name}</b>: {b.reasons.join("; ")}</li>)}
            <li><button className="underline" onClick={() => setBlocked([])}>Dismiss</button></li>
          </ul>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-[11px] uppercase tracking-[0.12em] text-muted-foreground"><th className="w-6" /><th className="py-1 font-normal">Name</th><th className="font-normal">Company</th><th className="font-normal">Email</th><th className="font-normal">Source</th><th /></tr></thead>
            <tbody>
              {data.items.map((c) => (
                <tr key={c.id} className="border-t border-line/10 align-top">
                  <td className="py-2">{can("editLeads") && c.email && !c.suppressed && <input type="checkbox" aria-label={`Select ${c.name}`} checked={selected.has(c.id)} onChange={() => toggle(c.id)} />}</td>
                  <td className="py-2 pr-2">
                    <p className="font-medium">{c.lead_id ? <Link to={`/admin/leads?lead=${c.lead_id}`} className="hover:underline" title="Also a website lead">{c.name}</Link> : c.name}</p>
                    <p className="text-xs text-muted-foreground">{c.title || "—"}{c.persona === "target" && <span className="ml-1 text-teal">· target</span>}{c.lead_id && <span className="ml-1 text-teal">· lead</span>}</p>
                  </td>
                  <td className="py-2 pr-2 text-xs">{c.company_id ? <Link to={`/admin/radar?account=${c.company_id}`} className="hover:underline">{c.company || "Account"}</Link> : c.company || "—"}<p className="text-muted-foreground">{c.country}</p></td>
                  <td className="py-2 pr-2 text-xs">{c.email || "—"}<p className={EMAIL_TONE[c.email_status] || "text-muted-foreground"}>{(c.email_status || "").replace("_", " ")}{c.suppressed ? ` · suppressed (${c.suppressed})` : ""}</p></td>
                  <td className="py-2 pr-2 text-xs text-muted-foreground">{c.source}{c.source_url && <> · <a className="text-teal hover:underline" href={c.source_url} target="_blank" rel="noopener noreferrer">where</a></>}</td>
                  <td className="whitespace-nowrap py-2 text-right">{can("editLeads") && c.email && <>
                    <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={busy === c.id} onClick={() => run(c.id, () => verifyContact(c.id), (r) => `Email ${String(r.email_status).replace("_", " ")}`)}><MailCheck /> Verify</Button>
                    <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={busy === c.id} title="Research on Seamless.AI (keeps only what the gate needs)" onClick={() => run(c.id, () => enrichSeamless(c.id), (r) => (r.pending ? "Seamless is still researching: try again in a minute" : "Enriched from Seamless.AI"))}>Seamless</Button>
                    {!["valid", "invalid"].includes(c.email_status) && <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={busy === `m${c.id}`} onClick={() => run(`m${c.id}`, () => patchContact(c.id, { mark_verified: true }), "Marked verified")}><Check /> Mark verified</Button>}
                  </>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.items.length && <p className="py-4 text-sm text-muted-foreground">No contacts yet.</p>}
        </div>
      </Panel>
      {can("editLeads") && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel title="Add a contact" sub="The company is matched to its Radar account by name or email domain.">
            <div className="grid gap-2 sm:grid-cols-2">
              {[["name", "Full name"], ["title", "Title"], ["email", "Business email"], ["company", "Company"], ["domain", "Company domain"], ["country", "Country"]].map(([k, p]) => <Input key={k} className={inputCls} placeholder={p} value={add[k]} onChange={(e) => setAdd({ ...add, [k]: e.target.value })} />)}
            </div>
            <div className="mt-3 flex justify-end"><Button size="sm" disabled={!add.name.trim() || busy === "add"} onClick={async () => { const r = await run("add", () => createContact({ ...Object.fromEntries(Object.entries(add).map(([k, v]) => [k, v || null])), name: add.name }), "Contact added"); if (r) setAdd({ name: "", email: "", title: "", company: "", domain: "", country: "" }); }}><Plus /> Add</Button></div>
          </Panel>
          <Panel title="Import from CSV" sub="Columns: name (or first_name, last_name), email, title, company, domain, country, linkedin_url, source_url.">
            <Textarea rows={5} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={"name,email,title,company,domain,country\nJordan Smith,jordan@acme.com,CIO,Acme,acme.com,United States"} className="bg-card font-mono text-sm" />
            <div className="mt-3 flex justify-end"><Button size="sm" disabled={csv.length < 5 || busy === "csv"} onClick={async () => { const r = await run("csv", () => importContacts(csv), (r) => `${r.created} added, ${r.skipped} skipped`); if (r) setCsv(""); }}><Upload /> Import</Button></div>
          </Panel>
        </div>
      )}
    </div>
  );
}

// --- Sequences ---------------------------------------------------------------------------------

const blankStep = (day) => ({ day, subject_a: "", body_a: "", subject_b: "", body_b: "" });

// Mirrors outbound.lint_sequence on the server, so the editor warns before saving.
const lintSequence = (seq) => {
  const out = [];
  const steps = seq?.steps || [];
  if (steps.length && ["body_a", "body_b", "body"].some((k) => /https?:\/\/|\{resource_link\}|<a\s/i.test(steps[0]?.[k] || ""))) {
    out.push("The first email has a link: plain text with no links in the first touch reaches more inboxes.");
  }
  steps.slice(1).forEach((b, i) => {
    const a = steps[i];
    const gap = (Number(b.day) || 0) - (Number(a.day) || 0);
    if (gap < 3) out.push(`Touches on day ${a.day || 0} and day ${b.day || 0} are ${gap} day(s) apart: space them 3-5 days.`);
  });
  return out;
};

export function SequencesPanel() {
  const can = useCan();
  const [seqs, setSeqs] = useState([]);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => fetchSequences().then(setSeqs).catch((e) => toast.error(formatApiError(e))), []);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setBusy(true);
    try {
      const body = { name: editing.name, region: editing.region, steps: editing.steps, active: editing.active, provider: editing.provider || null, instantly_campaign_id: editing.instantly_campaign_id || null,
        channel: editing.channel || "email", dripify_campaign_id: editing.dripify_campaign_id || null };
      await (editing.id ? updateSequence(editing.id, body) : createSequence(body));
      toast.success("Sequence saved");
      setEditing(null);
      load();
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setBusy(false);
    }
  };

  if (editing) {
    const set = (patch) => setEditing({ ...editing, ...patch });
    const setStep = (i, patch) => set({ steps: editing.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
    return (
      <Panel title={editing.id ? `Edit: ${editing.name}` : "New sequence"} sub="Placeholders: {first_name} {company} {title} {opener} {rep_name}. {opener} is written per contact from the account's signal. Never name a competitor.">
        <div className="grid gap-2 sm:grid-cols-4">
          <Input className={cn(inputCls, "sm:col-span-2")} placeholder="Name" value={editing.name} onChange={(e) => set({ name: e.target.value })} />
          <select className={selectCls} value={editing.region} onChange={(e) => set({ region: e.target.value })}>{["eu", "uk", "us", "global"].map((r) => <option key={r} value={r}>{r.toUpperCase()}</option>)}</select>
          <select className={selectCls} value={editing.channel || "email"} onChange={(e) => set({ channel: e.target.value })} aria-label="Channel"><option value="email">Channel: email</option><option value="linkedin">Channel: LinkedIn (Dripify)</option></select>
          {editing.channel === "linkedin" ? <Input className={cn(inputCls, "sm:col-span-2")} placeholder="Dripify campaign ID (built and switched on in Dripify)" value={editing.dripify_campaign_id || ""} onChange={(e) => set({ dripify_campaign_id: e.target.value })} /> : (
                    <select className={selectCls} value={editing.provider || ""} onChange={(e) => set({ provider: e.target.value || null })}><option value="">Provider: use the default</option><option value="dry_run">Dry run</option><option value="smtp">SMTP</option><option value="instantly">Instantly</option></select>)}
          {editing.provider === "instantly" && <Input className={cn(inputCls, "sm:col-span-2")} placeholder="Instantly campaign ID" value={editing.instantly_campaign_id || ""} onChange={(e) => set({ instantly_campaign_id: e.target.value })} />}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editing.active} onChange={(e) => set({ active: e.target.checked })} /> Active</label>
        </div>
        <div className="mt-4 space-y-4">
          {editing.steps.map((s, i) => (
            <div key={i} className="rounded-xl border border-line/10 p-3">
              <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">Email {i + 1}, day <Input type="number" className={cn(inputCls, "h-8 w-20")} value={s.day} onChange={(e) => setStep(i, { day: Number(e.target.value) })} />
                {editing.steps.length > 1 && <Button size="sm" variant="ghost" className="ml-auto h-7 text-xs" onClick={() => set({ steps: editing.steps.filter((_, j) => j !== i) })}>Remove</Button>}</div>
              <div className="grid gap-3 lg:grid-cols-2">
                {["a", "b"].map((v) => (
                  <div key={v}><p className="mb-1 text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Variant {v.toUpperCase()}{v === "b" ? " (optional)" : ""}</p>
                    <Input className={inputCls} placeholder="Subject" value={s[`subject_${v}`]} onChange={(e) => setStep(i, { [`subject_${v}`]: e.target.value })} />
                    <Textarea rows={7} className="mt-2 bg-card text-sm" placeholder="Body" value={s[`body_${v}`]} onChange={(e) => setStep(i, { [`body_${v}`]: e.target.value })} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        {lintSequence(editing).length > 0 && (
          <ul className="mt-4 space-y-1 rounded-xl border border-amber-400/30 bg-amber-400/[0.06] p-3 text-xs text-amber-200" data-testid="sequence-lint">
            {lintSequence(editing).map((w) => <li key={w}>{w}</li>)}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap justify-between gap-2">
          <Button size="sm" variant="outline" onClick={() => set({ steps: [...editing.steps, blankStep((editing.steps.at(-1)?.day || 0) + 4)] })}><Plus /> Add email</Button>
          <div className="flex gap-2"><Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button size="sm" disabled={busy} onClick={save}>{busy ? <Loader2 className="animate-spin" /> : <Check />} Save sequence</Button></div>
        </div>
      </Panel>
    );
  }
  const lastDay = Math.max(1, ...seqs.flatMap((s) => s.steps.map((x) => Number(x.day) || 0)));
  return (
    <Panel title="Sequences" action={can("editLeads") && <Button size="sm" onClick={() => setEditing({ name: "", region: "eu", steps: [blankStep(0)], active: true })}><Plus /> New sequence</Button>}>
      <ul className="divide-y divide-line/10">
        {seqs.map((s, i) => (
          <li key={s.id} className={cn("grid items-center gap-x-8 gap-y-3 py-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto]", !s.active && "opacity-60")}>
            <div className="min-w-0"><p className="font-medium">{s.name} {!s.active && <span className="font-normal text-muted-foreground">(inactive)</span>}</p>
              <p className="text-sm text-muted-foreground">{s.region.toUpperCase()}, {s.enrolled} enrolled{s.provider ? `, ${s.provider}` : ""}{s.ab_winner ? `, variant ${s.ab_winner} won` : ""}</p>
              {s.warnings?.length > 0 && <p className="mt-1 text-sm text-amber-300" data-testid="sequence-warning">{s.warnings.join(" ")}</p>}</div>
            <DayTrack days={s.steps.map((x) => Number(x.day) || 0)} last={lastDay} i={i} />
            {can("editLeads") && <Button size="sm" variant="outline" className="justify-self-start" onClick={() => setEditing(JSON.parse(JSON.stringify(s)))}>Edit</Button>}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

// When each email goes out, on one scale for every sequence so their pace can be compared.
const DayTrack = ({ days, last, i }) => (
  <div className="relative mx-3 h-11" role="img" aria-label={`${days.length} emails on days ${days.join(", ")}`}>
    <i className="mh-grow-x absolute left-0 top-[9px] h-0.5 bg-[var(--s1)]" style={{ width: `${(Math.max(...days) / last) * 100}%`, "--i": i * 2 }} />
    {days.map((d, n) => (
      <span key={n} className="absolute top-0 w-12 -translate-x-1/2 text-center" style={{ left: `${(d / last) * 100}%` }}>
        <i className="mh-pop mx-auto block h-5 w-5 rounded-full border-4 border-card bg-[var(--s1)]" style={{ "--i": i * 2 + n * 3 }} />
        <span className="mt-0.5 block whitespace-nowrap text-[13px] text-muted-foreground">Day {d}</span>
      </span>
    ))}
  </div>
);

// --- Replies ------------------------------------------------------------------------------------

export function RepliesPanel() {
  const can = useCan();
  const [label, setLabel] = useState("");
  const [data, setData] = useState({ items: [] });
  const [form, setForm] = useState({ email: "", text: "", label: "" });
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => fetchReplies({ label, page_size: 100 }, { fresh: true }).then(setData).catch((e) => toast.error(formatApiError(e))), [label]);
  useEffect(() => { load(); }, [load]);
  useLiveRefresh(load, 30000);

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <Panel title="Replies" className="lg:col-span-8" action={
        <select className={cn(selectCls, "h-8 text-xs")} value={label} onChange={(e) => setLabel(e.target.value)}><option value="">All labels</option>{Object.entries(REPLY_LABELS).filter(([k]) => k !== "needs_review").map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}>
        {data.items.length ? (
          <ul className="divide-y divide-line/10">
            {data.items.map((r) => (
              <li key={r.id} className="grid gap-x-4 gap-y-1 py-4 sm:grid-cols-[36px_minmax(0,1fr)_auto]">
                <Avatar name={r.contact?.name || r.email} size={36} className="hidden sm:inline-grid" />
                <div className="min-w-0">
                  <p><span className="font-medium">{r.contact?.lead_id ? <Link to={`/admin/leads?lead=${r.contact.lead_id}`} className="hover:underline">{r.contact?.name || r.email}</Link> : r.contact?.name || r.email}</span>{" "}
                    <span className="text-muted-foreground">{r.company_id ? <Link to={`/admin/radar?account=${r.company_id}`} className="hover:underline">{r.contact?.company || "account"}</Link> : r.contact?.company || ""}</span></p>
                  {r.text && <p className="mt-1 line-clamp-3 max-w-[70ch]">{r.text}</p>}
                  <p className="mt-1 text-sm text-muted-foreground">{fmtDateTime(r.received_at)}, {r.source}, classified by {r.classified_by}{r.reason ? `, ${r.reason}` : ""}</p>
                </div>
                <span className={cn("text-sm font-medium", REPLY_TONE[r.label])}>{REPLY_LABELS[r.label] || r.label}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">No replies yet.</p>}
      </Panel>
      {can("editLeads") && (
        <Panel title="Log a reply" sub="For replies that came in by hand (e.g. with SMTP sending). Leave the label empty to classify automatically." className="lg:col-span-4">
          <Input className={inputCls} placeholder="Their email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <Textarea rows={6} className="mt-2 bg-card text-sm" placeholder="Paste the reply" value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
          <select className={cn(selectCls, "mt-2 w-full")} value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })}><option value="">Classify automatically</option>{Object.entries(REPLY_LABELS).filter(([k]) => k !== "needs_review").map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <div className="mt-3 flex justify-end"><Button size="sm" disabled={busy || !form.email || !form.text} onClick={async () => {
            setBusy(true);
            try {
              const r = await logReply({ email: form.email, text: form.text, label: form.label || undefined });
              toast.success(`Logged as ${REPLY_LABELS[r.label] || r.label}`);
              setForm({ email: "", text: "", label: "" });
              load();
            } catch (e) {
              toast.error(formatApiError(e));
            } finally {
              setBusy(false);
            }
          }}><Check /> Log reply</Button></div>
        </Panel>
      )}
    </div>
  );
}
