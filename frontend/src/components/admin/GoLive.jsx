// Go-live readiness and the weekly signal-weight review, shown on the Journey page.
//
// Readiness (GET /admin/pipeline/readiness): three short checklists, platform, sandbox and live, each check with its
// state, what was found and the exact fix. The sandbox list must be clear before anyone tests with real accounts;
// the live list must be clear before the server's live-sending switch is turned on.
//
// Learning (GET /admin/outbound/learn): every Monday the signal weights are re-learned from real outcomes. The spec
// asks for a person to review a weight change before it applies, so the change waits here as a proposal.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Check, CheckCircle2, ChevronDown, CircleDashed, Info, Loader2, OctagonAlert, RefreshCw, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { decideLearning, fetchLearning, fetchReadiness, formatApiError, saveLearningSettings } from "@/lib/adminApi";
import { OWNER_ONLY_NOTE, ago, hasCore, Panel } from "@/components/admin/kit";
import { useAdmin } from "@/components/admin/AdminAuth";

const STATE = {
  ok: { icon: CheckCircle2, text: "text-emerald-300", ring: "border-emerald-400/25 bg-emerald-400/[0.04]", label: "Ready" },
  warn: { icon: TriangleAlert, text: "text-amber-300", ring: "border-amber-400/30 bg-amber-400/[0.06]", label: "Recommended" },
  fail: { icon: OctagonAlert, text: "text-red-300", ring: "border-red-400/35 bg-red-400/[0.07]", label: "Required" },
  info: { icon: Info, text: "text-sky-300", ring: "border-sky-400/25 bg-sky-400/[0.05]", label: "For info" },
};
const GROUPS = [
  { key: "platform", title: "Platform", sub: "Secrets, AI and the watchdog." },
  { key: "sandbox", title: "Sandbox", sub: "Safe to test with real accounts: nothing leaves." },
  { key: "live", title: "Live", sub: "Before the live-sending switch goes on." },
];

export function Readiness() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(null);
  const load = useCallback(() => {
    setBusy(true);
    return fetchReadiness().then(setData).catch((e) => toast.error(formatApiError(e))).finally(() => setBusy(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  const checks = data?.checks || [];
  const count = (g, s) => checks.filter((c) => c.group === g && c.state === s).length;
  const groupState = (g) => (count(g, "fail") ? "fail" : count(g, "warn") ? "warn" : "ok");
  const shown = open || (data && (GROUPS.find((g) => groupState(g.key) === "fail") || GROUPS.find((g) => groupState(g.key) === "warn") || GROUPS[1]).key);

  return (
    <Panel className="mt-10" testId="pipeline-readiness" title="Go-live readiness"
      sub={data ? `${data.mode === "live" ? "Live mode: real email can leave." : "Sandbox mode: drafts and sends are recorded only."} Checked ${ago(data.generated_at)}.` : "Checking secrets, compliance records, DNS and the sending path…"}
      action={<button type="button" onClick={load} disabled={busy} className="inline-flex items-center gap-1.5 rounded-full border border-line/15 px-3 py-1.5 text-xs transition-colors hover:border-primary/60 disabled:opacity-50" data-testid="readiness-recheck">
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Check again
      </button>}>
      {!data ? (
        <div className="grid h-24 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3" role="tablist" aria-label="Readiness checklists">
            {GROUPS.map((g) => {
              const s = STATE[groupState(g.key)];
              const total = checks.filter((c) => c.group === g.key).length;
              const ready = count(g.key, "ok") + count(g.key, "info");
              return (
                <button key={g.key} type="button" role="tab" aria-selected={shown === g.key} onClick={() => setOpen(g.key)} data-testid={`readiness-${g.key}`}
                  className={cn("rounded-2xl border p-4 text-left transition-[box-shadow]", s.ring, shown === g.key && "ring-2 ring-primary/60")}>
                  <span className="flex items-center gap-2">
                    <s.icon className={cn("h-4 w-4", s.text)} />
                    <span className="font-display text-[15px] font-medium">{g.title}</span>
                    <span className="ml-auto font-mono text-xs tabular-nums text-muted-foreground">{ready}/{total}</span>
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">{g.sub}</span>
                  <span className={cn("mt-2 block text-xs font-medium", s.text)}>
                    {count(g.key, "fail") ? `${count(g.key, "fail")} required step(s) left` : count(g.key, "warn") ? `Ready · ${count(g.key, "warn")} recommendation(s)` : "Ready"}
                  </span>
                </button>
              );
            })}
          </div>
          <p className={cn("mt-4 rounded-xl border px-3 py-2 text-sm", data.live_ready ? STATE.ok.ring : data.sandbox_ready ? STATE.info.ring : STATE.fail.ring)} data-testid="readiness-verdict">
            {data.live_ready ? "Ready to go live: every required check passes. Turn on the server's live-sending switch when the team is ready."
              : data.sandbox_ready ? "Ready for sandbox testing. Going live still needs the required steps in the Live list."
                : "Not ready yet: clear the required steps in Platform and Sandbox first."}
          </p>
          <ul className="mt-4 space-y-2">
            {checks.filter((c) => c.group === shown).map((c) => {
              const s = STATE[c.state] || STATE.info;
              return (
                <li key={c.key} className={cn("flex gap-3 rounded-xl border p-3", s.ring)} data-testid={`readiness-check-${c.key}`}>
                  <s.icon className={cn("mt-0.5 h-4 w-4 shrink-0", s.text)} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-sm font-medium">{c.label}</span>
                      <span className={cn("font-mono text-[10px] uppercase tracking-[0.12em]", s.text)}>{s.label}</span>
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{c.detail}</span>
                    {c.fix && <span className="mt-1 block text-xs text-foreground/90">{c.fix}</span>}
                  </span>
                  {c.link && <Link to={c.link} className="self-center text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">Open</Link>}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Panel>
  );
}

const pretty = (t) => String(t).replace(/_/g, " ");

export function LearningReview({ isAdmin, focus }) {
  const { user } = useAdmin();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const load = useCallback(() => fetchLearning().then(setData).catch(() => setData(false)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (focus && data) document.getElementById("learning-review")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focus, data]);
  if (!data) return null;

  const prop = data.proposal;
  const pending = prop?.status === "pending";
  const rows = prop ? Object.keys({ ...(prop.previous || {}), ...(prop.weights || {}) }).sort().map((t) => {
    const before = prop.previous?.[t] ?? data.defaults?.[t];
    const after = prop.weights?.[t] ?? data.defaults?.[t];
    return { t, before, after, delta: before ? (after - before) / before : 0 };
  }).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)) : [];
  const decide = async (approve) => {
    setBusy(true);
    try {
      await decideLearning(prop.id, approve);
      toast.success(approve ? "Weights applied. Accounts are being re-scored." : "Change rejected. Current weights stay.");
      await load();
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setBusy(false);
    }
  };
  const toggleAuto = async () => {
    if (!hasCore(user, "sending")) { toast.info(OWNER_ONLY_NOTE); return; }
    setBusy(true);
    try {
      setData(await saveLearningSettings({ auto_apply: !data.auto_apply }));
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="learning-review" className="scroll-mt-24">
      <Panel className="mt-6" testId="pipeline-learning" title="Signal-weight review"
        sub={`Each Monday the scoring re-learns how much each signal type predicts a reply, from ${data.outcomes ?? 0} closed outcome(s). ${data.last_run ? `Last run ${ago(data.last_run)}.` : "Not run yet."}`}
        action={isAdmin && (
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={!!data.auto_apply} onChange={toggleAuto} disabled={busy} className="accent-primary" data-testid="learning-auto-apply" />
            Apply without review
          </label>
        )}>
        {!prop ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><CircleDashed className="h-4 w-4" /> No change proposed yet: learning needs 20 closed outcomes.</p>
        ) : (
          <>
            <p className={cn("mb-3 rounded-xl border px-3 py-2 text-sm", pending ? STATE.warn.ring : STATE.info.ring)} data-testid="learning-status">
              {pending ? `${rows.length} weight change(s) from ${prop.outcomes} outcomes, proposed ${ago(prop.at)}. Nothing changes until someone approves.`
                : `Proposal ${prop.status} by ${prop.decided_by || "someone"} ${ago(prop.decided_at)}.`}
            </p>
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead><tr className="text-left font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground"><th className="py-1.5 font-normal">Signal type</th><th className="py-1.5 text-right font-normal">Now</th><th className="py-1.5 text-right font-normal">Proposed</th><th className="py-1.5 text-right font-normal">Change</th></tr></thead>
              <tbody className="divide-y divide-line/5">
                {(showAll ? rows : rows.slice(0, 6)).map((r) => (
                  <tr key={r.t}>
                    <td className="py-1.5 capitalize">{pretty(r.t)}</td>
                    <td className="py-1.5 text-right font-mono tabular-nums text-muted-foreground">{r.before != null ? Number(r.before).toFixed(2) : "–"}</td>
                    <td className="py-1.5 text-right font-mono tabular-nums">{r.after != null ? Number(r.after).toFixed(2) : "–"}</td>
                    <td className={cn("py-1.5 text-right font-mono tabular-nums", r.delta > 0 ? "text-emerald-300" : r.delta < 0 ? "text-amber-300" : "text-muted-foreground")}>
                      {r.delta ? `${r.delta > 0 ? "+" : ""}${Math.round(r.delta * 100)}%` : "–"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            {rows.length > 6 && (
              <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", showAll && "rotate-180")} /> {showAll ? "Fewer" : `All ${rows.length}`}
              </button>
            )}
            {pending && (isAdmin ? (
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" onClick={() => decide(true)} disabled={busy} data-testid="learning-approve"
                  className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Approve and re-score
                </button>
                <button type="button" onClick={() => decide(false)} disabled={busy} data-testid="learning-reject"
                  className="inline-flex items-center gap-1.5 rounded-full border border-line/20 px-4 py-2 text-sm transition-colors hover:border-red-400/60 disabled:opacity-50">
                  <X className="h-4 w-4" /> Keep current weights
                </button>
              </div>
            ) : <p className="mt-3 text-xs text-muted-foreground">An admin approves or rejects weight changes.</p>)}
          </>
        )}
        {data.history?.length > 0 && (
          <p className="mt-4 text-xs text-muted-foreground">
            Last applied {ago(data.history[data.history.length - 1].at)} by {data.history[data.history.length - 1].by}.
          </p>
        )}
      </Panel>
    </div>
  );
}
