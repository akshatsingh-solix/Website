// Journey: the EchoLocate pipeline end to end (GET /admin/pipeline).
//
// One screen answers the three questions people kept asking across Radar, Outbound and Leads:
//   1. What is waiting on me?            "Needs you", most urgent first, each opening the exact tab
//   2. Where is every lead, and is every safety gate holding?   the five stages with their gates (G1–G11)
//   3. Is MarkHub in sync with everything it talks to?           the sync map: sources in, channels and CRM out
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, CheckCircle2, CircleDashed, Loader2, Lock, OctagonAlert, Repeat, ShieldCheck, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { fetchPipeline, formatApiError } from "@/lib/adminApi";
import { ago, Panel, useLiveRefresh } from "@/components/admin/kit";
import { EASE, LiveDot } from "@/components/admin/motion";
import { MarkHubMark } from "@/components/admin/MarkHubBrand";
import { useAdmin } from "@/components/admin/AdminAuth";
import { LearningReview, Readiness } from "@/components/admin/GoLive";

const TONE = {
  ok: { dot: "bg-emerald-400", text: "text-emerald-300", ring: "border-emerald-400/30 bg-emerald-400/[0.06]", label: "Holding" },
  warn: { dot: "bg-amber-400", text: "text-amber-300", ring: "border-amber-400/35 bg-amber-400/[0.07]", label: "Needs a look" },
  block: { dot: "bg-red-400", text: "text-red-300", ring: "border-red-400/40 bg-red-400/[0.08]", label: "Blocking" },
  fail: { dot: "bg-red-400", text: "text-red-300", ring: "border-red-400/40 bg-red-400/[0.08]", label: "Urgent" },
  off: { dot: "bg-line/30", text: "text-muted-foreground", ring: "border-line/15 bg-line/[0.03]", label: "Not enforced" },
  info: { dot: "bg-sky-400", text: "text-sky-300", ring: "border-sky-400/30 bg-sky-400/[0.06]", label: "For info" },
};
const MODE = {
  live: { label: "Sending live", tone: "border-emerald-400/40 bg-emerald-400/10 text-emerald-200" },
  dry_run: { label: "Dry run", tone: "border-sky-400/40 bg-sky-400/10 text-sky-200" },
  off: { label: "Sending off", tone: "border-line/20 bg-line/5 text-muted-foreground" },
  paused: { label: "Paused", tone: "border-red-400/40 bg-red-400/10 text-red-200" },
};
const CONNECTOR = {
  live: { label: "In sync", tone: "text-emerald-300", dot: "bg-emerald-400" },
  ready: { label: "Connected, no traffic yet", tone: "text-sky-300", dot: "bg-sky-400" },
  error: { label: "Failing", tone: "text-red-300", dot: "bg-red-400" },
  off: { label: "Not connected", tone: "text-muted-foreground", dot: "bg-line/30" },
};

const worst = (gates) => (gates.some((g) => g.state === "block" || g.state === "fail") ? "block" : gates.some((g) => g.state === "warn") ? "warn" : gates.length ? "ok" : "off");

export default function AdminPipeline() {
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(null);
  const [params] = useSearchParams();
  const { user } = useAdmin();
  const load = useCallback((silent) => fetchPipeline({ fresh: silent }).then(setData).catch((e) => !silent && toast.error(formatApiError(e))), []);
  useEffect(() => { load(); }, [load]);
  useLiveRefresh(() => load(true), 30000);
  useEffect(() => {
    const onRefresh = () => load(true);
    window.addEventListener("solix:admin-refresh", onRefresh);
    return () => window.removeEventListener("solix:admin-refresh", onRefresh);
  }, [load]);

  const stages = data?.stages || [];
  const flow = stages.filter((s) => !s.loop);
  const learn = stages.find((s) => s.loop);
  // Open on the first stage with something urgent, else the first one this person can see.
  const focus = useMemo(() => selected || (data?.todo?.[0]?.stage) || flow.find((s) => !s.locked)?.key || "detect", [selected, data, flow]);
  const current = stages.find((s) => s.key === focus);

  if (!data) return <div className="grid min-h-[50vh] place-items-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div data-testid="admin-pipeline-page">
      <Header control={data.control} generatedAt={data.generated_at} />
      <NeedsYou items={data.todo} />

      <section className="mt-10" aria-labelledby="journey-h">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="journey-h" className="font-display text-xl font-medium">The journey, stage by stage</h2>
            <p className="mt-1 text-sm text-muted-foreground">Every lead travels left to right. Each stage shows its numbers and the safety gates it must pass; choose one for detail.</p>
          </div>
          <Legend />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" role="tablist" aria-label="Journey stages">
          {flow.map((s, i) => (
            <StageCard key={s.key} stage={s} index={i} last={i === flow.length - 1} active={focus === s.key} onSelect={() => setSelected(s.key)} />
          ))}
        </div>
        {learn && <LearnLoop stage={learn} active={focus === learn.key} onSelect={() => setSelected(learn.key)} />}
        {current && <StageDetail stage={current} />}
      </section>

      {learn && !learn.locked && <LearningReview isAdmin={user?.role === "admin"} focus={params.get("learn") === "1"} />}
      <Readiness />
      <SyncMap connectors={data.connectors} control={data.control} />
      {data.control && <ControlPlane control={data.control} />}
    </div>
  );
}

function Header({ control, generatedAt }) {
  const mode = control ? MODE[control.mode] || MODE.off : null;
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div>
        <p className="eyebrow mb-2">Pipeline · EchoLocate</p>
        <h1 className="font-display text-3xl font-medium tracking-tight sm:text-4xl">From first signal to a rep's desk, in one view.</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Radar detects and qualifies accounts, Outbound composes, approves and sends, replies come back and qualified people are handed to sales.
          This page joins them up: what is waiting on a person, whether every gate is holding, and whether MarkHub is in sync with the tools around it.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {mode && (
          <Link to="/admin/outbound?tab=compliance" className={cn("rounded-2xl border px-4 py-2.5 text-sm transition-opacity hover:opacity-90", mode.tone)} data-testid="pipeline-mode">
            <span className="block font-medium">{mode.label}</span>
            <span className="block text-xs opacity-80">
              {control.mode === "paused" ? control.pause_reason || "paused by hand" : control.mode === "off" ? "drafts queue until sending is on" : control.mode === "dry_run" ? `records only, nothing leaves · up to ${control.daily_cap} a day` : `via ${String(control.provider || "").replace("_", " ")}, up to ${control.daily_cap} a day`}
            </span>
          </Link>
        )}
        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground"><LiveDot className="h-1.5 w-1.5 [&>span]:h-1.5 [&>span]:w-1.5" /> updated {ago(generatedAt)}</span>
      </div>
    </div>
  );
}

function NeedsYou({ items }) {
  return (
    <section className="mt-8" aria-labelledby="needs-h" data-testid="pipeline-needs-you">
      <h2 id="needs-h" className="mb-3 font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">Needs you</h2>
      {items?.length ? (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {items.map((t) => {
            const tone = TONE[t.tone] || TONE.warn;
            return (
              <li key={`${t.stage}:${t.label}`}>
                <Link to={t.link} className={cn("admin-lift group flex h-full items-center gap-3 rounded-2xl border p-4 transition-colors", tone.ring)}>
                  <span className={cn("font-display text-3xl font-medium tabular-nums", tone.text)}>{t.n}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm leading-snug text-foreground">{t.label}</span>
                    <span className="mt-0.5 block font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{t.stage_title}</span>
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="flex items-center gap-2 rounded-2xl border border-emerald-400/25 bg-emerald-400/[0.05] px-4 py-3 text-sm text-emerald-200">
          <CheckCircle2 className="h-4 w-4" /> Nothing is waiting on a person right now.
        </p>
      )}
    </section>
  );
}

const Legend = () => (
  <ul className="flex flex-wrap gap-3 text-[11px] text-muted-foreground" aria-label="Gate states">
    {["ok", "warn", "block", "off"].map((k) => (
      <li key={k} className="inline-flex items-center gap-1.5"><span className={cn("h-2 w-2 rounded-full", TONE[k].dot)} />{TONE[k].label}</li>
    ))}
  </ul>
);

function StageCard({ stage, index, last, active, onSelect }) {
  const reduce = useReducedMotion();
  const state = worst(stage.gates || []);
  const waiting = (stage.todo || []).reduce((n, t) => n + t.n, 0);
  const lead = (stage.metrics || []).slice(0, 2);
  return (
    <motion.div className="relative" initial={reduce ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: EASE, delay: 0.05 * index }}>
      <button
        type="button"
        role="tab"
        aria-selected={active}
        onClick={onSelect}
        disabled={stage.locked}
        data-testid={`pipeline-stage-${stage.key}`}
        className={cn("admin-glass flex h-full w-full flex-col rounded-2xl p-4 text-left transition-[box-shadow,transform] disabled:cursor-not-allowed disabled:opacity-50",
          active ? "ring-2 ring-primary/70" : "hover:-translate-y-0.5")}
      >
        <div className="flex items-center gap-2">
          <span className={cn("grid h-6 w-6 place-items-center rounded-full border font-mono text-[11px]", active ? "border-primary bg-primary text-white" : "border-line/20")}>{stage.n}</span>
          <span className="min-w-0 font-display text-[15px] font-medium leading-tight">{stage.title}</span>
          {stage.locked ? <Lock className="ml-auto h-3.5 w-3.5 text-muted-foreground" /> : <span className={cn("ml-auto h-2.5 w-2.5 rounded-full", TONE[state].dot)} title={`Gates: ${TONE[state].label}`} />}
        </div>
        <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Steps {stage.steps}</p>
        {stage.locked ? (
          <p className="mt-4 text-xs text-muted-foreground">You don't have access to this stage.</p>
        ) : (
          <>
            <dl className="mt-4 grid grid-cols-2 gap-3">
              {lead.map((m) => (
                <div key={m.key}>
                  <dt className="text-[11px] leading-tight text-muted-foreground">{m.label}</dt>
                  <dd className={cn("mt-0.5 font-display text-2xl font-medium tabular-nums", m.tone === "fail" && "text-red-300")}>{m.value}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-4">
              {(stage.gates || []).map((g) => (
                <span key={g.id} title={`${g.id} ${g.label}: ${g.detail}`} className={cn("rounded-md border px-1.5 py-0.5 font-mono text-[9px]", TONE[g.state]?.ring, TONE[g.state]?.text)}>{g.id}</span>
              ))}
              {waiting > 0 && <span className="ml-auto shrink-0 whitespace-nowrap rounded-full bg-primary/90 px-2 py-0.5 font-mono text-[10px] text-white">{waiting} waiting</span>}
            </div>
          </>
        )}
      </button>
      {!last && <ArrowRight className="absolute -right-[13px] top-1/2 z-10 hidden h-4 w-4 -translate-y-1/2 text-muted-foreground/50 xl:block" aria-hidden="true" />}
    </motion.div>
  );
}

function LearnLoop({ stage, active, onSelect }) {
  const m = stage.metrics?.[0];
  return (
    <button type="button" onClick={onSelect} disabled={stage.locked} data-testid="pipeline-stage-learn"
      className={cn("mt-3 flex w-full items-center gap-3 rounded-2xl border border-dashed px-4 py-3 text-left text-sm transition-colors disabled:opacity-50",
        active ? "border-primary/60 bg-primary/[0.04]" : "border-line/15 hover:border-line/30")}>
      <Repeat className="h-4 w-4 shrink-0 text-primary-ink" />
      <span className="font-medium">Learn</span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">Outcomes from stage 5 flow back into stage 2 scoring every Monday.</span>
      {m && <span className="shrink-0 font-mono text-xs text-muted-foreground">{m.value} outcome(s) · {m.sub}</span>}
    </button>
  );
}

function StageDetail({ stage }) {
  if (stage.locked) return null;
  return (
    <Panel
      className="mt-4"
      testId="pipeline-stage-detail"
      title={`${stage.loop ? "Feedback loop" : `Stage ${stage.n}`} · ${stage.title}`}
      sub={stage.summary}
      action={<Link to={stage.home} className="inline-flex items-center gap-1.5 rounded-full border border-line/15 px-3 py-1.5 text-xs transition-colors hover:border-primary/60">Open this stage <ArrowRight className="h-3.5 w-3.5" /></Link>}
    >
      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <div>
          <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Numbers</h3>
          <dl className="grid grid-cols-2 gap-3">
            {stage.metrics.map((m) => (
              <Link key={m.key} to={m.link || stage.home} className="rounded-xl border border-line/[0.07] p-3 transition-colors hover:border-line/20">
                <dt className="text-xs text-muted-foreground">{m.label}</dt>
                <dd className={cn("mt-1 font-display text-2xl font-medium tabular-nums", m.tone === "fail" && "text-red-300")}>{m.value}</dd>
                {m.sub && <dd className="mt-0.5 text-[11px] text-muted-foreground">{m.sub}</dd>}
              </Link>
            ))}
          </dl>
          <h3 className="mb-2 mt-5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Agents in this stage</h3>
          <ul className="flex flex-wrap gap-1.5">
            {stage.agents.map((a) => <li key={a} className="rounded-full border border-line/10 bg-line/[0.03] px-2.5 py-1 font-mono text-[11px] text-muted-foreground">{a}</li>)}
          </ul>
          {stage.last_run && <p className="mt-4 text-xs text-muted-foreground">Last run {ago(stage.last_run)}</p>}
        </div>
        <div>
          <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Gates</h3>
          <ul className="space-y-2">
            {stage.gates.map((g) => {
              const t = TONE[g.state] || TONE.off;
              const Icon = g.state === "block" || g.state === "fail" ? OctagonAlert : g.state === "warn" ? TriangleAlert : g.state === "off" ? CircleDashed : ShieldCheck;
              const body = (
                <>
                  <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", t.text)} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-mono text-[11px] text-muted-foreground">{g.id}</span>
                      <span className="text-sm font-medium">{g.label}</span>
                      <span className={cn("text-xs", t.text)}>{g.detail}</span>
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{g.rule}</span>
                  </span>
                  {g.link && <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                </>
              );
              return (
                <li key={g.id}>
                  {g.link
                    ? <Link to={g.link} className={cn("flex gap-3 rounded-xl border p-3 transition-opacity hover:opacity-90", t.ring)}>{body}</Link>
                    : <div className={cn("flex gap-3 rounded-xl border p-3", t.ring)}>{body}</div>}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </Panel>
  );
}

const DIR = { in: { icon: ArrowDownLeft, label: "into MarkHub" }, out: { icon: ArrowUpRight, label: "out of MarkHub" }, both: { icon: ArrowLeftRight, label: "both ways" } };

function Connector({ c }) {
  const s = CONNECTOR[c.status] || CONNECTOR.off;
  const D = DIR[c.direction] || DIR.both;
  const inner = (
    <>
      <span className="flex items-center gap-2">
        <span className={cn("h-2 w-2 shrink-0 rounded-full", s.dot)} />
        <span className="truncate text-sm font-medium">{c.name}</span>
        <D.icon className="ml-auto h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label={D.label} />
      </span>
      <span className="mt-1 block text-xs text-muted-foreground">{c.role}</span>
      <span className="mt-2 flex flex-wrap items-center gap-x-2 text-[11px]">
        <span className={s.tone}>{s.label}</span>
        {c.last_at && <span className="text-muted-foreground">· last {ago(c.last_at)}</span>}
        {c.failed_24h > 0 && <span className="text-red-300">· {c.failed_24h} failed in 24h</span>}
      </span>
      {c.detail && <span className="mt-0.5 block truncate text-[11px] text-muted-foreground/80" title={c.detail}>{c.detail}</span>}
    </>
  );
  const cls = "block rounded-xl border border-line/[0.08] bg-line/[0.02] p-3";
  return c.link && !c.locked ? <Link to={c.link} className={cn(cls, "transition-colors hover:border-line/25")} data-testid={`connector-${c.key}`}>{inner}</Link>
    : <div className={cls} data-testid={`connector-${c.key}`}>{inner}</div>;
}

function SyncMap({ connectors = [], control }) {
  const inbound = connectors.filter((c) => c.direction === "in");
  const both = connectors.filter((c) => c.direction === "both");
  const outbound = connectors.filter((c) => c.direction === "out");
  const live = connectors.filter((c) => c.status === "live" || c.status === "ready").length;
  return (
    <Panel className="mt-10" testId="pipeline-sync" title="Connectivity & sync" sub={`What MarkHub exchanges data with, and when each last spoke. ${live} of ${connectors.length} connected.`}>
      <div className="grid items-stretch gap-4 lg:grid-cols-[1fr_auto_1fr]">
        <div className="space-y-4">
          <div>
            <h3 className="mb-2 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground"><ArrowDownLeft className="h-3 w-3" /> Signals in</h3>
            <div className="grid gap-2 sm:grid-cols-2">{inbound.map((c) => <Connector key={c.key} c={c} />)}</div>
          </div>
          <div>
            <h3 className="mb-2 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground"><ArrowLeftRight className="h-3 w-3" /> Enrichment & channels (two-way)</h3>
            <div className="grid gap-2 sm:grid-cols-2">{both.map((c) => <Connector key={c.key} c={c} />)}</div>
          </div>
        </div>
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-line/[0.08] bg-gradient-to-b from-line/[0.04] to-transparent px-6 py-6 text-center lg:w-[220px]">
          <MarkHubMark className="h-12 w-12" />
          <p className="font-markhub text-xl font-semibold">MarkHub</p>
          <p className="text-xs text-muted-foreground">Silver layer: filters, enriches, gates and approves. One suppression list and one channel ledger for every tool.</p>
          {control && <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">{(MODE[control.mode] || MODE.off).label}</p>}
        </div>
        <div>
          <h3 className="mb-2 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground"><ArrowUpRight className="h-3 w-3" /> Hand-off out (golden layer & alerts)</h3>
          <div className="grid gap-2">{outbound.map((c) => <Connector key={c.key} c={c} />)}</div>
          <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
            The CRM record is written before any rep alert, and pushes queue with retries, so a DigiPrise or Slack outage delays the hand-off but never loses it.
          </p>
        </div>
      </div>
    </Panel>
  );
}

function ControlPlane({ control }) {
  const rows = [
    ["Sending", (MODE[control.mode] || MODE.off).label, control.mode === "paused" ? "block" : control.mode === "live" ? "ok" : "off"],
    ["Server live-send switch", control.live_sending_allowed ? "On: real email can leave" : "Off: SMTP and Instantly are held", control.live_sending_allowed ? "ok" : "off"],
    ["Human approval", control.approval_required ? "Every draft needs a person" : "Switched off", control.approval_required ? "ok" : "warn"],
    ["Signed LIAs", control.lias.filter((l) => l.signed).map((l) => l.region.toUpperCase()).join(", ") || "None: every send is held", control.lias.some((l) => l.signed) ? "ok" : "block"],
    ["Sender last ran", control.sender_at ? ago(control.sender_at) : "never", control.sender_at ? "ok" : "off"],
    ["Watchdog last ran", control.watchdog_at ? ago(control.watchdog_at) : "never", control.watchdog_at ? "ok" : "off"],
  ];
  return (
    <Panel className="mt-6" testId="pipeline-control" title="Control plane" sub="Across every stage: the switches that decide whether anything reaches a prospect, and the watchdog that checks them."
      action={<Link to="/admin/outbound?tab=health" className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">Health details</Link>}>
      <div className="grid gap-6 lg:grid-cols-2">
        <dl className="divide-y divide-line/5">
          {rows.map(([k, v, s]) => (
            <div key={k} className="flex items-center justify-between gap-4 py-2 text-sm">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="flex items-center gap-2 text-right"><span className={cn("h-2 w-2 rounded-full", TONE[s].dot)} />{v}</dd>
            </div>
          ))}
        </dl>
        <div>
          <h3 className="mb-2 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Alerts, last 24 hours</h3>
          {control.alerts_24h?.length ? (
            <ul className="space-y-2">
              {control.alerts_24h.map((a, i) => (
                <li key={i} className={cn("rounded-xl border p-2.5 text-xs", (TONE[a.severity === "fail" ? "fail" : "warn"]).ring)}>
                  <span className="block">{a.message}</span>
                  <span className="mt-0.5 block font-mono text-[10px] text-muted-foreground">{ago(a.created_at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 text-emerald-300" /> No alerts.</p>
          )}
        </div>
      </div>
    </Panel>
  );
}
