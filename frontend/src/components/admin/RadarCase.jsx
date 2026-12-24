// The case for an account: every theory Radar has on it, argued both ways, with the sentence behind each one.
import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ChevronDown, ExternalLink, Loader2, Minus, Plus, Search, Target, ThumbsDown, ThumbsUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatApiError, investigateRadarAccount, voteRadarTheory } from "@/lib/adminApi";
import { Badge, fmtDate } from "@/components/admin/kit";
import { GradeBadge } from "@/components/admin/ProspectKit";
import { cn } from "@/lib/utils";

const DECISION = {
  call: ["Contact now", "border-emerald-400/40 bg-emerald-400/10 text-emerald-200"],
  check: ["Check one thing first", "border-sky-400/40 bg-sky-400/10 text-sky-200"],
  watch: ["Watch", "border-amber-400/40 bg-amber-400/10 text-amber-200"],
  drop: ["Dropped", "border-line/15 bg-line/5 text-muted-foreground"],
};
export const DecisionBadge = ({ decision }) => (DECISION[decision] ? <Badge className={DECISION[decision][1]}>{DECISION[decision][0]}</Badge> : null);

const STATE = {
  leaving: ["Leaving", "text-amber-200"], left: ["Left", "text-muted-foreground"], coming: ["Moving to", "text-emerald-200"], live: ["Live on", "text-emerald-200"], stays: ["Staying on", "text-sky-200"], runs: ["Runs", "text-foreground"],
};

const Source = ({ f }) => (
  <span className="text-xs text-muted-foreground">
    {f.at ? fmtDate(f.at) : "No date on the page"}
    {f.url && <a href={f.url} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-1 text-teal hover:underline">Open source <ExternalLink className="h-3 w-3" /></a>}
  </span>
);

const Row = ({ icon: Icon, tone, children }) => (
  <li className="flex gap-2.5 text-sm"><Icon className={cn("mt-0.5 h-4 w-4 shrink-0", tone)} aria-hidden /><div className="min-w-0">{children}</div></li>
);

function Theory({ t, open, onToggle, vote, onVote, busy, canVote }) {
  const reduce = useReducedMotion();
  const dropped = t.decision === "drop";
  return (
    <li className={cn("rounded-xl border", open ? "border-line/25" : "border-line/10")} data-testid="theory">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-start gap-3 p-3 text-left">
        <span className="min-w-0 flex-1">
          <span className={cn("block text-sm font-medium", dropped && "text-muted-foreground line-through")}>{t.title}</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5"><DecisionBadge decision={t.decision} />
            <span className="text-xs text-muted-foreground"><span title="Our estimate from the sources, what speaks against it, and what your team marked right or wrong">{Math.round((t.confidence || 0) * 100)}% sure</span>{t.product_label ? ` · ${t.product_label}` : ""}</span>
            {t.trial && <Badge className="border-violet-400/40 bg-violet-400/10 text-violet-200" title="A new kind of theory suggested by AI from public pages. It stays on trial until people have confirmed enough of them.">On trial</Badge>}</span>
        </span>
        <ChevronDown className={cn("mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={reduce ? false : { height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={reduce ? undefined : { height: 0, opacity: 0 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
            <div className="space-y-3 border-t border-line/10 p-3">
              <p className="text-sm">{t.claim}</p>
              <ul className="space-y-2">
                {t.for.map((f, i) => <Row key={`f${i}`} icon={Plus} tone="text-emerald-300"><span>“{f.quote}”</span><br /><Source f={f} /></Row>)}
                {t.against.map((a) => <Row key={a.text} icon={Minus} tone="text-red-300">{a.text}</Row>)}
                {t.unknown.map((u) => <Row key={u.ask} icon={Search} tone="text-sky-300"><span className="text-muted-foreground">Not known yet:</span> {u.ask}</Row>)}
              </ul>
              {t.sensitive ? <p className="text-xs text-amber-200">Don't mention this event in a message. It only raises the priority.</p>
                : t.ask && <p className="rounded-lg bg-line/5 p-2.5 text-sm"><span className="block text-xs text-muted-foreground">Ask them</span>{t.ask}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>{t.who?.length > 0 && <>Best person: {t.who[0]}</>}
                  {t.proof && <><br />Solix story, {t.proof.match}: <a href={t.proof.url} target="_blank" rel="noreferrer" className="text-teal hover:underline">{t.proof.title}</a></>}</span>
                {canVote && (
                  <span className="flex gap-1.5" role="group" aria-label="Is this theory right?">
                    <Button size="sm" variant={vote?.vote === "right" ? "default" : "outline"} aria-pressed={vote?.vote === "right"} disabled={!!busy} onClick={() => onVote(t, vote?.vote === "right" ? null : "right")}>{busy === `${t.id}right` ? <Loader2 className="animate-spin" /> : <ThumbsUp />} Right</Button>
                    <Button size="sm" variant={vote?.vote === "wrong" ? "default" : "outline"} aria-pressed={vote?.vote === "wrong"} disabled={!!busy} onClick={() => onVote(t, vote?.vote === "wrong" ? null : "wrong")}>{busy === `${t.id}wrong` ? <Loader2 className="animate-spin" /> : <ThumbsDown />} Wrong</Button>
                  </span>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

function Investigation({ log }) {
  const [open, setOpen] = useState(false);
  if (!log) return null;
  const found = log.facts === 1 ? "1 new fact" : `${log.facts} new facts`;
  return (
    <div className="mt-3 border-t border-line/10 pt-3 text-xs text-muted-foreground">
      <button type="button" className="hover:text-foreground" aria-expanded={open} onClick={() => setOpen(!open)}>Radar last looked into this on {fmtDate(log.at)}: {log.pages} pages read, {found}. {open ? "Hide" : "Show"} what it asked</button>
      {open && <ul className="mt-2 space-y-1">{log.log.map((l, i) => <li key={i} className="flex gap-2">{l.found ? <Check className="h-3.5 w-3.5 shrink-0 text-emerald-300" /> : <Minus className="h-3.5 w-3.5 shrink-0" />}<span>{l.did} {l.found ? "Answered." : "Nothing found."}</span></li>)}</ul>}
    </div>
  );
}

export function CaseCard({ account, stageLabels, canWork, onChanged }) {
  const p = account.prospect;
  const live = p.theories.filter((t) => t.decision !== "drop");
  const [open, setOpen] = useState(live[0]?.id);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(null);
  const [looking, setLooking] = useState(false);
  const shown = all ? p.theories : live.slice(0, 4);
  const vote = async (t, v) => {
    setBusy(`${t.id}${v || account.theory_votes?.[t.id]?.vote}`);
    try {
      await voteRadarTheory(account.id, t.id, v);
      toast.success(v ? "Noted. Radar learns from this." : "Your answer was taken back");
      await onChanged?.();
    } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(null); }
  };
  const look = async () => {
    setLooking(true);
    try {
      await investigateRadarAccount(account.id);
      toast.success("Radar is looking into it. Come back to this account in a minute or two.");
    } catch (e) { toast.error(formatApiError(e)); setLooking(false); }
  };
  return (
    <section className="rounded-2xl border border-line/10 bg-card p-4" data-testid="case-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-medium"><Target className="h-4 w-4 text-primary-ink" /> Why this company needs Solix</p>
          <p className="mt-1 text-xs text-muted-foreground">Fit {p.fit} · Timing {p.timing}{stageLabels?.[p.stage] ? ` · ${stageLabels[p.stage]}` : ""}</p>
        </div>
        <span className="flex flex-wrap items-center gap-1.5"><GradeBadge prospect={p} /><DecisionBadge decision={p.decision} /></span>
      </div>
      {p.systems?.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Their systems">
          {p.systems.map((s) => (
            <li key={s.key} className="rounded-full border border-line/15 px-2.5 py-1 text-xs"><span className={cn(STATE[s.state]?.[1])}>{STATE[s.state]?.[0]}</span> {s.label}</li>
          ))}
        </ul>
      )}
      <ol className="mt-3 space-y-2">
        {shown.map((t) => <Theory key={t.id} t={t} open={open === t.id} onToggle={() => setOpen(open === t.id ? null : t.id)} vote={account.theory_votes?.[t.id]} onVote={vote} busy={busy} canVote={canWork} />)}
        {!shown.length && <li className="text-sm text-muted-foreground">Nothing left to argue: every theory on this company was dropped.</li>}
      </ol>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        {p.theories.length > shown.length || all
          ? <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? "Show the best ones" : `Show all ${p.theories.length}, dropped ones too`}</Button> : <span />}
        {canWork && <Button size="sm" variant="outline" disabled={looking} onClick={look} title="Radar searches public pages for what isn't known yet">{looking ? <Loader2 className="animate-spin" /> : <Search />} {looking ? "Looking into it" : "Look into it now"}</Button>}
      </div>
      {(p.why_fit?.length > 0 || p.gaps?.length > 0) && <p className="mt-3 border-t border-line/10 pt-3 text-xs text-muted-foreground">{p.why_fit?.length > 0 && <>Fit: {p.why_fit.join(". ")}. </>}{p.gaps?.length > 0 && <>Company facts still missing: {p.gaps.join(", ")}.</>}</p>}
      <Investigation log={account.investigation} />
    </section>
  );
}
