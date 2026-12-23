// Prospect finding: the companies Radar found that the CRM doesn't have, why now, which product, and how to open.
import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Copy, ExternalLink, Lightbulb, Loader2, Target, ThumbsUp, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { addOpenerExample, deleteOpenerExample, fetchOpenerStyle, formatApiError, saveOpenerStyle } from "@/lib/adminApi";
import { useAdmin } from "@/components/admin/AdminAuth";
import { Badge, Panel, canAccess, fmtDate } from "@/components/admin/kit";
import { CountUp, GrowBar } from "@/components/admin/motion";
import { cn } from "@/lib/utils";

const GRADE_TONE = {
  A: "border-emerald-400/40 bg-emerald-400/10 text-emerald-200",
  B: "border-sky-400/40 bg-sky-400/10 text-sky-200",
  C: "border-amber-400/40 bg-amber-400/10 text-amber-200",
  D: "border-line/15 bg-line/5 text-muted-foreground",
};
export const GRADE_HELP = "A: contact now. B: worth a deep dive. C: watch. D: weak. Built from how well the company fits and how strong and recent the events are.";
export const GradeBadge = ({ prospect }) => (prospect ? <Badge className={GRADE_TONE[prospect.grade]} title={`${GRADE_HELP} Fit ${prospect.fit}, timing ${prospect.timing}.`}>Grade {prospect.grade}</Badge> : null);

const copy = (text) => navigator.clipboard.writeText(text).then(() => toast.success("Copied")).catch(() => toast.error("Couldn't copy. Select the text and copy it by hand."));

export const MaybeInCrm = ({ match }) => (match ? <Badge className="border-amber-400/40 bg-amber-400/10 text-amber-200" title="The CRM has an account with nearly the same name. Check before you reach out.">Check CRM: {match.name}</Badge> : null);

/** One line on a card: why now, what to lead with, who to ask for. */
export function WhyNowLine({ prospect }) {
  if (!prospect) return null;
  return (
    <p className="mt-1.5 text-sm" data-testid="why-now">
      <span className="text-foreground">{prospect.why_now}</span>
      <span className="text-muted-foreground">{prospect.product_label && <> · Lead with {prospect.product_label}</>}{prospect.who?.[0] && <> · Ask for the {prospect.who[0]}</>}</span>
    </p>
  );
}

// Every account is in exactly one group, so the numbers add up to Everything.
const SCOPES = [["prospects", "New prospects", "Radar has them, the CRM doesn't"], ["both", "In both", "In the CRM, and Radar found them too or has signals on them"], ["crm_only", "CRM only", "In the CRM. Radar hasn't found anything on them yet"],
  ["aside", "Set aside", "Not in the CRM, but a competitor, excluded, not a fit or already closed"], ["all", "Everything", "All the groups together"]];
export const SCOPE_HINT = Object.fromEntries(SCOPES.map(([k, , tip]) => [k, tip]));
export function ScopeSwitch({ scope, onChange, discovery }) {
  const reduce = useReducedMotion();
  const counts = discovery || {};
  // "known" is the older name for every CRM account; links that use it still work.
  const shown = [...SCOPES.filter(([k]) => k !== "aside" || counts.aside > 0 || scope === "aside"), ...(scope === "known" ? [["known", "In the CRM", "In both, and CRM only"]] : [])];
  return (
    <div className="inline-flex flex-wrap rounded-2xl border border-line/15 bg-card p-1" role="group" aria-label="Which accounts" data-testid="radar-scope">
      {shown.map(([k, label, tip]) => (
        <button key={k} type="button" title={tip} aria-pressed={scope === k} onClick={() => onChange(k)} className={cn("relative rounded-xl px-4 py-2 text-sm transition-colors", scope === k ? "text-white" : "text-muted-foreground hover:text-foreground")}>
          {scope === k && <motion.span layoutId={reduce ? undefined : "radar-scope-pill"} className="absolute inset-0 rounded-xl bg-primary" transition={{ type: "spring", stiffness: 420, damping: 36 }} />}
          <span className="relative">{label}{counts[k] != null && <CountUp value={counts[k]} className="ml-2 font-mono text-xs opacity-80" />}</span>
        </button>
      ))}
    </div>
  );
}

/** What Radar found, by quality, reason and source. Every number filters the list below. */
export function DiscoveryPanel({ discovery, filters, setParam }) {
  if (!discovery) return null;
  const toggle = (k, v) => setParam({ [k]: filters[k] === v ? "" : v });
  const tile = "rounded-2xl border bg-card p-4 text-left transition-colors";
  const max = Math.max(1, ...discovery.hypotheses.map((h) => h.count));
  return (
    <div className="grid gap-6 lg:grid-cols-12" data-testid="radar-discovery">
      <div className="grid content-start gap-3 sm:grid-cols-2 lg:col-span-5 lg:grid-cols-1">
        {[["A", "Contact now", "Good fit, fresh reason"], ["B", "Worth a deep dive", "One strong side, check the other"], ["C", "Watch", "Early or thin evidence"], ["D-", "Weak or no recent event", "Found by Radar, nothing fresh to call about"]].map(([g, label, sub]) => (
          <button key={g} type="button" onClick={() => toggle("grade", g)} className={cn(tile, "flex items-center justify-between gap-3", filters.grade === g ? "border-primary" : "border-line/10 hover:border-line/30")}>
            <span><span className="block font-medium">{label}</span><span className="block text-xs text-muted-foreground">{g.length === 1 ? `Grade ${g} · ` : ""}{sub}</span></span>
            <CountUp value={[...g].reduce((n, x) => n + (discovery.grades[x] || 0), 0)} className="font-display text-3xl" />
          </button>
        ))}
        <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-1">
          {discovery.new_7d} found in the last 7 days. Size known for {discovery.size_known} of {discovery.prospects}: {discovery.segments.enterprise} enterprise, {discovery.segments.mid_market} mid-market, {discovery.segments.smb} small. The daily run looks up the rest.
        </p>
      </div>
      <Panel title="Why now" sub="The event that makes each company worth a call. Click one to see its companies." className="lg:col-span-7">
        <ul className="space-y-2">
          {discovery.hypotheses.slice(0, 10).map((h) => (
            <li key={h.key}>
              <button type="button" onClick={() => toggle("hypothesis", h.key)} aria-pressed={filters.hypothesis === h.key} className={cn("grid w-full grid-cols-[minmax(130px,240px)_1fr_auto] items-center gap-3 text-left text-sm", filters.hypothesis === h.key && "text-teal")}>
                <span className="truncate" title={h.label}>{h.label}</span>
                <GrowBar value={(h.count / max) * 100} />
                <span className="font-mono text-xs tabular-nums">{h.count}</span>
              </button>
            </li>
          ))}
          {!discovery.hypotheses.length && <li className="text-sm text-muted-foreground">{discovery.prospects ? "None of these companies has a recent event yet. They are listed below, and the daily run keeps checking them." : "Nothing found yet. New companies arrive with the daily run; an admin can also press Run now."}</li>}
        </ul>
        {discovery.sources.length > 0 && (
          <p className="mt-4 flex flex-wrap gap-2 border-t border-line/10 pt-3 text-xs text-muted-foreground">Found through
            {discovery.sources.slice(0, 6).map((s) => (
              <button key={s.key} type="button" onClick={() => toggle("found_by", s.key)} title={`${s.good} of them are grade A or B`} className={cn("rounded-full border px-2 py-0.5", filters.found_by === s.key ? "border-primary text-foreground" : "border-line/15 hover:text-foreground")}>{s.label} {s.found}</button>
            ))}
          </p>
        )}
      </Panel>
    </div>
  );
}

/** The reasoning, spelled out: events, what they usually mean, fit, product, people, and what isn't known yet. */
export function WhyNowCard({ prospect, stageLabels }) {
  if (!prospect) return null;
  return (
    <section className="rounded-2xl border border-line/10 bg-card p-4" data-testid="why-now-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-medium"><Target className="h-4 w-4 text-primary-ink" /> Why this company, why now</p>
        <span className="flex items-center gap-2 text-xs text-muted-foreground"><GradeBadge prospect={prospect} /> Fit {prospect.fit} · Timing {prospect.timing}</span>
      </div>
      <ol className="mt-3 space-y-3">
        {prospect.reasons.map((r) => (
          <li key={r.key} className="rounded-xl border border-line/10 p-3">
            <p className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium">{r.label}<span className="text-xs font-normal text-muted-foreground">{r.at ? fmtDate(r.at) : ""}</span></p>
            {r.evidence && <p className="mt-1 text-sm">{r.evidence}{r.url && <a href={r.url} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-1 text-xs text-teal hover:underline">Source <ExternalLink className="h-3 w-3" /></a>}</p>}
            <p className="mt-1 text-xs text-muted-foreground"><b className="font-medium">Our theory:</b> {r.because}</p>
            {r.sensitive && <p className="mt-1 text-xs text-amber-200">Don't mention this event in a message. It only raises the priority.</p>}
          </li>
        ))}
      </ol>
      <dl className="mt-3 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
        {[["Lead with", prospect.product_label && `${prospect.product_label}${prospect.product_why ? `: ${prospect.product_why}` : ""}`], ["Ask for", (prospect.who || []).join(", ")], ["When", stageLabels?.[prospect.stage]],
          ["Fit", (prospect.why_fit || []).join(". ")], ["Not known yet", (prospect.gaps || []).join(", ")]].filter(([, v]) => v).map(([k, v]) => (
          <div key={k}><dt className="text-[11px] uppercase tracking-[0.1em] text-muted-foreground">{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
    </section>
  );
}

/** Ready first messages to copy; "Sounds like us" teaches the writer (company and person names are removed first). */
export function OpenerIdeas({ ideas, forRole, company, person, hypothesis, persona }) {
  const { user } = useAdmin();
  const canTeach = canAccess(user, "outbound", "edit");
  const [i, setI] = useState(0);
  const [saved, setSaved] = useState({});
  if (!ideas?.length) return null;
  const idea = ideas[Math.min(i, ideas.length - 1)];
  const teach = async () => {
    try {
      await addOpenerExample({ text: idea.body, company, person, hypothesis, persona });
      setSaved({ ...saved, [idea.angle]: true });
      toast.success("Saved. New messages will follow this style.");
    } catch (e) {
      toast.error(formatApiError(e));
    }
  };
  return (
    <section className="rounded-2xl border border-line/10 bg-card p-4" data-testid="opener-ideas">
      <p className="flex items-center gap-2 text-sm font-medium"><Lightbulb className="h-4 w-4 text-primary-ink" /> First message{forRole ? ` for the ${forRole}` : " ideas"}</p>
      {ideas.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {ideas.map((x, n) => <button key={x.angle} type="button" aria-pressed={n === i} onClick={() => setI(n)} className={cn("rounded-full border px-3 py-1 text-xs", n === i ? "border-primary bg-primary text-white" : "border-line/15 text-muted-foreground hover:text-foreground")}>{x.angle}</button>)}
        </div>
      )}
      {idea.why && <p className="mt-2 text-xs text-muted-foreground">{idea.why}</p>}
      <p className="mt-3 text-sm font-medium">{idea.subject}</p>
      <p className="mt-1 whitespace-pre-wrap text-sm">{idea.body}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => copy(idea.body)}><Copy /> Copy message</Button>
        <Button size="sm" variant="ghost" onClick={() => copy(idea.subject)}><Copy /> Copy subject</Button>
        {canTeach && <Button size="sm" variant="ghost" disabled={saved[idea.angle]} onClick={teach}><ThumbsUp /> {saved[idea.angle] ? "Saved as our style" : "Sounds like us"}</Button>}
      </div>
    </section>
  );
}

/** Setup: how messages should sound, and the examples learned so far. */
export function OpenerStylePanel() {
  const [style, setStyle] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { fetchOpenerStyle().then((s) => { setStyle(s); setText(s.guidance); }).catch((e) => toast.error(formatApiError(e))); }, []);
  const save = async () => {
    setBusy(true);
    try { setStyle(await saveOpenerStyle(text)); toast.success("Saved"); } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(false); }
  };
  const remove = async (id) => {
    try { await deleteOpenerExample(id); setStyle({ ...style, examples: style.examples.filter((x) => x.id !== id) }); } catch (e) { toast.error(formatApiError(e)); }
  };
  return (
    <Panel title="How our first messages should sound" sub="The writer follows this. It also learns from every opener a rep edits or marks as good. Company names, people's names and contact details are removed before an example is kept." className="lg:col-span-2">
      <label className="text-xs text-muted-foreground" htmlFor="opener-style">Guidance</label>
      <Textarea id="opener-style" value={text} onChange={(e) => setText(e.target.value)} maxLength={800} rows={3} placeholder="Short and plain. Start with what we noticed. End on one question." className="mt-1 border-line/15 bg-background text-sm" />
      <div className="mt-2 flex justify-end"><Button size="sm" onClick={save} disabled={busy || !style || text === style.guidance}>{busy && <Loader2 className="animate-spin" />} Save guidance</Button></div>
      <ul className="mt-3 divide-y divide-line/5">
        {[...(style?.examples || [])].reverse().map((x) => (
          <li key={x.id} className="flex items-start justify-between gap-3 py-2 text-sm"><span>{x.text}<span className="ml-2 text-xs text-muted-foreground">{x.how === "edited" ? "edited by a rep" : "marked as good"} · {fmtDate(x.at)}</span></span>
            <Button size="sm" variant="ghost" className="h-7" aria-label="Remove example" onClick={() => remove(x.id)}><Trash2 /></Button></li>
        ))}
        {style && !style.examples.length && <li className="py-2 text-sm text-muted-foreground">No examples yet. Edit an opener in Outbound, or press "Sounds like us" on one.</li>}
      </ul>
    </Panel>
  );
}
