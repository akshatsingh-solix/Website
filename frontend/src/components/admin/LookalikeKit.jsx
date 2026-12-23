// Prospects beside the companies Solix sold to and the ones it lost (the server's twins.py), and Radar's health in numbers.
import { useEffect, useState } from "react";
import { Check, Copy, HeartPulse, Loader2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { fetchRadarHealth, fetchRadarLookalikes, formatApiError } from "@/lib/adminApi";
import { Badge, Panel, ago } from "@/components/admin/kit";
import { CountUp, GrowBar, Ring, Rise } from "@/components/admin/motion";
import { cn } from "@/lib/utils";

const STRONG = 60; // keep in step with twins.STRONG
const WON = "#199e70";
const LOST = "#d95926";
const Spinner = () => <div className="grid place-items-center py-16"><Loader2 className="h-6 w-6 animate-spin text-primary-ink" /></div>;

export function LooksLikeBadge({ twins }) {
  if (!twins) return null;
  if (twins.lean === "lose") return <Badge className="border-orange-400/40 bg-orange-400/10 text-orange-200" title="Its industry and size are closer to accounts you lost than to your customers.">Like lost accounts</Badge>;
  if (twins.like_customers >= STRONG) return <Badge className="border-emerald-400/40 bg-emerald-400/10 text-emerald-200" title={`${twins.like_customers} of 100: how much it has in common with your customers.`}>Like your customers</Badge>;
  return null;
}

/** On an account: how alike, to whom, what they bought, and why similar ones were lost. */
export function TwinsCard({ twins, onOpen }) {
  if (!twins) return null;
  const { record } = twins;
  const verdict = twins.lean === "win" ? "Closer to your customers than to the accounts you lost." : twins.lean === "lose" ? "Closer to accounts you lost than to your customers." : "No clear lean towards won or lost.";
  const Name = ({ r }) => <button type="button" onClick={() => onOpen?.(r.id)} className="text-left font-medium hover:text-teal">{r.name}</button>;
  return (
    <section className="rounded-2xl border border-line/10 bg-card p-4" data-testid="twins-card">
      <p className="flex items-center gap-2 text-sm font-medium"><Users className="h-4 w-4 text-primary-ink" /> Compared with past accounts</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-3">
        <span className="flex items-center gap-3 text-sm"><Ring value={twins.like_customers} color={WON} label="Like your customers" /> Like your<br />customers</span>
        <span className="flex items-center gap-3 text-sm"><Ring value={twins.like_lost} color={LOST} label="Like lost accounts" /> Like accounts<br />you lost</span>
        <p className="min-w-[180px] flex-1 text-sm text-muted-foreground">{verdict}{record && ` Of similar companies, ${record.won} became customers and ${record.lost} were lost.`}</p>
      </div>
      <div className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
        {twins.nearest?.length > 0 && (
          <div><p className="text-[11px] uppercase tracking-[0.1em] text-muted-foreground">Most similar customers</p>
            <ul className="mt-1 space-y-1">{twins.nearest.map((r) => <li key={r.id}><Name r={r} />{r.products?.length > 0 && <span className="text-xs text-muted-foreground"> · bought {r.products.join(", ")}</span>}</li>)}</ul></div>
        )}
        {twins.nearest_lost?.length > 0 && (
          <div><p className="text-[11px] uppercase tracking-[0.1em] text-muted-foreground">Most similar lost accounts</p>
            <ul className="mt-1 space-y-1">{twins.nearest_lost.map((r) => <li key={r.id}><Name r={r} />{r.reason && <span className="text-xs text-muted-foreground"> · lost: {r.reason}</span>}</li>)}</ul></div>
        )}
      </div>
    </section>
  );
}

/** The Lookalikes view: where Solix wins and loses, and the prospects that match. */
export function LookalikePanel({ looksLike, setParam, onOpen }) {
  const [d, setD] = useState(null);
  useEffect(() => { fetchRadarLookalikes().then(setD).catch((e) => toast.error(formatApiError(e))); }, []);
  if (!d) return <Spinner />;
  if (!d.ready) return (
    <Panel title="Lookalikes are still learning" sub={`They start once ${d.need} customers have a known industry or size.`} testId="lookalike-panel">
      <p className="text-sm text-muted-foreground">Radar has {d.customers} customers and {d.lost} lost accounts from the CRM, and knows the industry or size of {d.known} of them. The daily run looks up more each day.</p>
    </Panel>
  );
  const p = d.prospects;
  const pick = (k) => setParam({ tab: "", scope: "prospects", looks_like: looksLike === k ? "" : k });
  const max = Math.max(1, ...d.segments.map((s) => s.won + s.lost));
  return (
    <div className="grid gap-6 lg:grid-cols-12" data-testid="lookalike-panel">
      <div className="grid content-start gap-3 sm:grid-cols-2 lg:col-span-4 lg:grid-cols-1">
        {[["customers", "Like your customers", `Compared with ${d.customers} customers`, p.like_customers, WON], ["lost", "Like accounts you lost", `Compared with ${d.lost} lost accounts`, p.like_lost, LOST]].map(([k, label, sub, n, color], i) => (
          <Rise key={k} index={i}>
            <button type="button" onClick={() => pick(k)} aria-pressed={looksLike === k} className={cn("admin-lift flex w-full items-center justify-between gap-3 rounded-2xl border bg-card p-4 text-left", looksLike === k ? "border-primary" : "border-line/10 hover:border-line/30")}>
              <span><span className="flex items-center gap-2 font-medium"><i className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />{label}</span><span className="block text-xs text-muted-foreground">{sub}</span></span>
              <CountUp value={n} className="font-display text-3xl" />
            </button>
          </Rise>
        ))}
        <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-1">{p.scored} new prospects compared. {p.waiting > 0 && `${p.waiting} wait until their industry or size is known.`}</p>
        {d.loss_reasons?.length > 0 && (
          <div className="rounded-2xl border border-line/10 bg-card p-4 sm:col-span-2 lg:col-span-1">
            <p className="text-sm font-medium">Why accounts were lost</p>
            <ul className="mt-2 space-y-1.5 text-sm">{d.loss_reasons.map((r) => <li key={r.reason} className="flex justify-between gap-3"><span className="truncate text-muted-foreground" title={r.reason}>{r.reason}</span><span className="font-mono text-xs tabular-nums">{r.n}</span></li>)}</ul>
          </div>
        )}
      </div>
      <Panel title="Where you win and where you lose" sub="Customers and lost accounts by industry and size." className="lg:col-span-8">
        <p className="mb-3 flex gap-4 text-xs text-muted-foreground"><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ background: WON }} />Won</span><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ background: LOST }} />Lost</span></p>
        <ul className="space-y-3">
          {d.segments.map((s, i) => (
            <li key={s.key} className="text-sm">
              <div className="flex items-baseline justify-between gap-3"><span className="truncate">{s.label}</span><span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">{s.won} won, {s.lost} lost</span></div>
              <div className="mt-1.5 flex gap-0.5" style={{ width: `${Math.max(12, (100 * (s.won + s.lost)) / max)}%` }}>
                {s.won > 0 && <div style={{ flex: s.won }}><GrowBar value={100} color={WON} delay={i * 0.05} /></div>}
                {s.lost > 0 && <div style={{ flex: s.lost }}><GrowBar value={100} color={LOST} delay={i * 0.05 + 0.1} /></div>}
              </div>
            </li>
          ))}
          {!d.segments.length && <li className="text-sm text-muted-foreground">Not enough customers and lost accounts share an industry and a size yet.</li>}
        </ul>
        {d.top?.length > 0 && (
          <div className="mt-5 border-t border-line/10 pt-4">
            <p className="text-sm font-medium">Closest new prospects</p>
            <ul className="mt-2 grid gap-2 sm:grid-cols-2">
              {d.top.map((t, i) => (
                <Rise as="li" key={t.id} index={i}>
                  <button type="button" onClick={() => onOpen(t.id)} className="flex w-full items-center gap-3 rounded-xl border border-line/10 p-3 text-left hover:border-line/30">
                    <Ring value={t.score} size={46} stroke={5} color={WON} label="Like your customers" />
                    <span className="min-w-0"><span className="block truncate text-sm font-medium">{t.name}</span><span className="block truncate text-xs text-muted-foreground">{t.nearest.length ? `Like ${t.nearest.join(" and ")}` : t.grade ? `Grade ${t.grade}` : ""}</span></span>
                  </button>
                </Rise>
              ))}
            </ul>
          </div>
        )}
      </Panel>
    </div>
  );
}

/** Radar's health: counts and percentages only, so it can be copied out to get help. */
export function RadarHealthPanel() {
  const [d, setD] = useState(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { fetchRadarHealth().then(setD).catch((e) => toast.error(formatApiError(e))); }, []);
  if (!d) return <Spinner />;
  const copyReport = () => navigator.clipboard.writeText(JSON.stringify(d, null, 1)).then(() => { setCopied(true); toast.success("Report copied"); }).catch(() => toast.error("Couldn't copy the report. Allow clipboard access and try again."));
  const cols = [["industry", "Industry"], ["size", "Size"], ["country", "Country"], ["website", "Website"], ["looked_up", "Looked up"]];
  return (
    <div className="space-y-6" data-testid="radar-health">
      <Panel title="How Radar is doing" sub="Counts and percentages only. No company, person or key is in this report, so it is safe to copy and share."
        action={<Button size="sm" onClick={copyReport} data-testid="copy-health">{copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy report"}</Button>}>
        {d.advice.length > 0
          ? <ul className="space-y-2 text-sm">{d.advice.map((a, i) => <Rise as="li" key={a} index={i} className="flex gap-2"><HeartPulse className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />{a}</Rise>)}</ul>
          : <p className="text-sm text-muted-foreground">Nothing needs fixing right now.</p>}
        <p className="mt-3 text-xs text-muted-foreground">Last run {d.last_run.at ? `${ago(d.last_run.at)} (${d.last_run.status})` : "not recorded"}. Average confidence in the facts shown: {d.facts.average_confidence ?? "not known yet"}{d.facts.average_confidence != null && "%"}.</p>
      </Panel>
      <div className="grid gap-6 lg:grid-cols-3">
        {Object.entries(d.groups).map(([name, g]) => (
          <Panel key={name} title={name} sub={`${g.accounts.toLocaleString()} accounts`}>
            <ul className="space-y-3 text-sm">
              {cols.map(([k, label], i) => <li key={k}><div className="flex justify-between"><span>{label}</span><span className="font-mono text-xs tabular-nums text-muted-foreground">{g[k]}%</span></div><GrowBar value={g[k]} className="mt-1.5" color={g[k] >= 70 ? WON : g[k] >= 40 ? "#c98a1b" : LOST} delay={i * 0.05} /></li>)}
            </ul>
          </Panel>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="What each source finds" sub="New prospects, and how many are grade A or B.">
          <ul className="space-y-2 text-sm">{d.found_by.map((s) => <li key={s.source} className="flex justify-between gap-3"><span>{s.source.replace(/_/g, " ")}</span><span className="font-mono text-xs tabular-nums text-muted-foreground">{s.found} found, {s.good} good</span></li>)}
            {!d.found_by.length && <li className="text-muted-foreground">No new prospects yet.</li>}</ul>
        </Panel>
        <Panel title="Data sources" sub="Set up, and ready to answer right now.">
          <ul className="space-y-2 text-sm">{d.providers.map((c) => <li key={c.what} className="flex justify-between gap-3"><span>{c.what}</span><span className={cn("font-mono text-xs tabular-nums", c.ready ? "text-emerald-300" : "text-orange-300")}>{c.ready} of {c.set_up} ready</span></li>)}</ul>
        </Panel>
      </div>
    </div>
  );
}
