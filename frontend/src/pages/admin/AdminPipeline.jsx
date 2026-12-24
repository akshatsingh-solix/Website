// Journey: the EchoLocate pipeline end to end (GET /admin/pipeline).
//
// One screen answers the three questions people kept asking across Radar, Outbound and Leads:
//   1. Where is every lead, and is every safety gate holding?   the band on the stage, with its gates (G1–G11)
//   2. What is waiting on me?            "Needs you", most urgent first, each opening the exact tab
//   3. Is MarkHub in sync with everything it talks to?           the sync map: sources in, channels and CRM out
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, CheckCircle2, Loader2, Lock, Repeat } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { fetchPipeline, formatApiError } from "@/lib/adminApi";
import { Button } from "@/components/ui/button";
import { Stage, StageHead } from "@/components/admin/Stage";
import { useWidth } from "@/components/admin/charts";
import { Figures, ago, Panel, useLiveRefresh } from "@/components/admin/kit";
import { CountUp, EASE, LiveDot } from "@/components/admin/motion";
import { MarkHubMark } from "@/components/admin/MarkHubBrand";
import { useAdmin } from "@/components/admin/AdminAuth";
import { LearningReview, Readiness } from "@/components/admin/GoLive";

const TONE = {
  ok: { dot: "bg-[var(--t-green)]", text: "text-emerald-300", line: "#beee33", label: "Holding" },
  warn: { dot: "bg-[var(--s2)]", text: "text-amber-300", line: "#ffb45c", label: "Needs a look" },
  block: { dot: "bg-[var(--t-red)]", text: "text-red-300", line: "#ff7a70", label: "Blocking" },
  fail: { dot: "bg-[var(--t-red)]", text: "text-red-300", line: "#ff7a70", label: "Urgent" },
  off: { dot: "bg-line/30", text: "text-muted-foreground", line: "#5d718c", label: "Not enforced" },
  info: { dot: "bg-[var(--s1)]", text: "text-sky-300", line: "#4aa8dc", label: "For info" },
};
const MODE = {
  live: { label: "Sending live", dot: "bg-[#beee33]" },
  dry_run: { label: "Dry run", dot: "bg-[#ffb45c]" },
  off: { label: "Sending off", dot: "bg-line/40" },
  paused: { label: "Paused", dot: "bg-[#ff7a70]" },
};
const CONNECTOR = {
  live: { label: "In sync", dot: "bg-[var(--t-green)]" },
  ready: { label: "Connected, no traffic yet", dot: "bg-[var(--s1)]" },
  error: { label: "Failing", dot: "bg-[var(--t-red)]" },
  off: { label: "Not connected", dot: "bg-line/30" },
};
const Dot = ({ className }) => <i className={cn("h-2 w-2 shrink-0 rounded-full", className)} aria-hidden="true" />;
const h3 = "text-sm text-muted-foreground";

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
      <Stage order={10} testId="pipeline-funnel">
        <Funnel stages={flow} focus={focus} onSelect={setSelected} />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5" role="tablist" aria-label="Journey stages">
          {flow.map((s, i) => <StageCard key={s.key} stage={s} index={i} active={focus === s.key} onSelect={() => setSelected(s.key)} />)}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <Legend />
          {learn && <LearnLoop stage={learn} active={focus === learn.key} onSelect={() => setSelected(learn.key)} />}
        </div>
      </Stage>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        {current && !current.locked ? <StageDetail key={current.key} stage={current} /> : <div />}
        <NeedsYou items={data.todo} />
      </div>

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
    <StageHead title="Journey" sub="From first signal to a rep's desk, in one view." actions={
      <div className="text-right text-sm">
        {mode && (
          <Link to="/admin/outbound?tab=compliance" className="group block" data-testid="pipeline-mode">
            <span className="inline-flex items-center gap-2 text-[15px] group-hover:underline group-hover:underline-offset-4"><Dot className={mode.dot} />{mode.label}</span>
            <span className="block text-muted-foreground">
              {control.mode === "paused" ? control.pause_reason || "paused by hand" : control.mode === "off" ? "drafts queue until sending is on" : control.mode === "dry_run" ? `records only, nothing leaves, up to ${control.daily_cap} a day` : `via ${String(control.provider || "").replace(/_/g, " ")}, up to ${control.daily_cap} a day`}
            </span>
          </Link>
        )}
        <span className="inline-flex items-center gap-1.5 text-muted-foreground"><LiveDot className="h-1.5 w-1.5 [&>span]:h-1.5 [&>span]:w-1.5" /> updated {ago(generatedAt)}</span>
      </div>} />
  );
}

/**
 * The journey as one narrowing band. Its height at each stage follows that stage's first number (square root, so a
 * small stage stays visible), and every safety gate stands across the band where people must pass it.
 */
function Funnel({ stages, focus, onSelect }) {
  const reduce = useReducedMotion();
  const [ref, W] = useWidth(1144);
  const small = W < 720;
  const mid = small ? 60 : 92;
  const maxH = small ? 44 : 104;
  const col = W / Math.max(1, stages.length);
  const vals = stages.map((s) => (s.locked ? null : Number(s.metrics?.[0]?.value) || 0));
  const top = Math.sqrt(Math.max(1, ...vals.map((v) => v || 0)));
  const hs = vals.map((v, i) => 10 + (Math.sqrt(v ?? vals[i - 1] ?? 0) / top) * (maxH - 10));
  const pts = [[0, hs[0]], ...hs.map((h, i) => [col * i + col * 0.42, h]), [W, hs[hs.length - 1] || 10]];
  const edge = (sign, list) => list.map(([x, h], i) => { if (!i) return `${x.toFixed(1)} ${(mid + (sign * h) / 2).toFixed(1)}`; const [px, ph] = list[i - 1]; const m = (px + x) / 2; return `C${m.toFixed(1)} ${(mid + (sign * ph) / 2).toFixed(1)} ${m.toFixed(1)} ${(mid + (sign * h) / 2).toFixed(1)} ${x.toFixed(1)} ${(mid + (sign * h) / 2).toFixed(1)}`; }).join(" ");
  const back = [...pts].reverse();
  const band = pts.length > 1 ? `M${edge(-1, pts)}L${edge(1, back)}Z` : "";
  const loop = stages.length > 2 ? { x0: col * 1.42, x1: W - 6 } : null;
  const floor = mid + maxH / 2;
  const H = small ? mid + maxH / 2 + 14 : floor + 108;
  return (
    <div ref={ref} className="relative mb-4 mt-2">
      <svg width={W} height={H} className="block overflow-visible" role="img" aria-label={stages.filter((s) => !s.locked).map((s) => `${s.title}: ${s.metrics?.[0]?.value} ${s.metrics?.[0]?.label}`).join(". ")}>
        <defs><clipPath id="journey-reveal"><motion.rect x="0" y="0" height={H} initial={reduce ? false : { width: 0 }} animate={{ width: W + 10 }} transition={{ duration: 1.1, ease: EASE }} /></clipPath></defs>
        <g clipPath="url(#journey-reveal)"><motion.path animate={{ d: band }} initial={false} transition={{ duration: 0.6, ease: EASE }} fill="#22658d" /></g>
        {!reduce && !small && [0, 1, 2].map((n) => <circle key={n} r="3" cy={mid} fill="#e6f3fb" className="mh-flow" style={{ "--w": `${W}px`, animationDelay: `${0.7 + n * 0.45}s` }} />)}
        {stages.map((s, i) => {
          const gates = s.gates || [];
          const gap = Math.min(small ? 9 : 34, (col * 0.9) / Math.max(1, gates.length));
          const from = col * i + col * (small ? 0.5 : 0.42) - (gap * (gates.length - 1)) / 2;
          return gates.map((g, k) => {
            const x = from + k * gap;
            const bad = g.state !== "ok" && g.state !== "off" && g.state !== "info";
            return (
              <g key={g.id} className="mh-fade" style={{ "--i": 10 + i * 3 + k, cursor: "pointer" }} onClick={() => onSelect(s.key)} opacity={focus === s.key || bad ? 1 : 0.72}>
                <title>{`${g.id} ${g.label}: ${g.detail}`}</title>
                <rect x={x - gap / 2} y={small ? 0 : 0} width={gap} height={floor + 12} fill="transparent" />
                <line className="mh-grow-y" style={{ "--i": 8 + i * 3 + k }} x1={x} x2={x} y1={small ? 22 : 30} y2={floor + 14} stroke={(TONE[g.state] || TONE.off).line} strokeWidth={bad ? 4 : 2} strokeLinecap="round" />
                {!small && <text x={x} y="16" textAnchor="middle" fontSize="13" fill="#c3cfde">{g.id}</text>}
              </g>
            );
          });
        })}
        {loop && !small && (
          <g className="mh-fade" style={{ "--i": 28 }}>
            <path d={`M${loop.x1} ${mid + 8}q22 20 0 ${floor + 58 - mid - 28}q-10 20 -40 20H${loop.x0 + 40}q-40 0 -40 -40V${floor - 8}`} fill="none" stroke="#beee33" strokeWidth="2" strokeDasharray="1 7" strokeLinecap="round" />
            <text x={(loop.x0 + loop.x1) / 2} y={floor + 84} textAnchor="middle" fontSize="14" fill="#e6edf5">Outcomes from stage 5 flow back into stage 2 scoring every Monday.</text>
          </g>
        )}
      </svg>
    </div>
  );
}

function NeedsYou({ items }) {
  return (
    <Panel title="Needs you" testId="pipeline-needs-you">
      {items?.length ? (
        <ul className="divide-y divide-line/10">
          {items.map((t) => (
            <li key={`${t.stage}:${t.label}`}>
              <Link to={t.link} className="group -mx-2 grid min-h-[64px] grid-cols-[8px_minmax(0,1fr)_auto_16px] items-center gap-4 rounded-lg px-2 py-2 transition-colors hover:bg-line/[0.04]">
                <Dot className={(TONE[t.tone] || TONE.warn).dot} />
                <span className="min-w-0"><span className="block font-medium leading-snug">{t.label}</span><span className="block text-sm text-muted-foreground">{t.stage_title}</span></span>
                <span className="font-display text-[22px] tabular-nums"><CountUp value={t.n} /></span>
                <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" strokeWidth={1.5} />
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="flex items-center gap-2 text-muted-foreground"><CheckCircle2 className="h-4 w-4 text-emerald-300" /> Nothing is waiting on a person right now.</p>}
    </Panel>
  );
}

const Legend = () => (
  <ul className="flex flex-wrap gap-6 text-sm text-muted-foreground" aria-label="Gate states">
    {["ok", "warn", "block", "off"].map((k) => <li key={k} className="inline-flex items-center gap-2"><i className="h-3 w-3 rounded-[3px]" style={{ background: TONE[k].line }} />{TONE[k].label}</li>)}
  </ul>
);

function StageCard({ stage, index, active, onSelect }) {
  const state = worst(stage.gates || []);
  const waiting = (stage.todo || []).reduce((n, t) => n + t.n, 0);
  const lead = stage.metrics?.[0];
  return (
    <button type="button" role="tab" aria-selected={active} onClick={onSelect} disabled={stage.locked} data-testid={`pipeline-stage-${stage.key}`} style={{ "--i": index + 6 }} title={stage.locked ? undefined : `Gates: ${TONE[state].label}`}
      className={cn("mh-rise relative flex min-h-[122px] flex-col items-stretch justify-start rounded-xl p-4 text-left ring-1 ring-inset transition-[background-color,box-shadow] duration-200 last:col-span-2 disabled:cursor-not-allowed disabled:opacity-50 lg:last:col-span-1",
        active ? "bg-line/[0.12] ring-2 ring-[#beee33]" : "ring-line/15 hover:bg-line/[0.06]")}>
      <span className="flex items-start justify-between gap-2 text-sm font-medium"><span>{stage.n}. {stage.title}</span>{stage.locked && <Lock className="h-3.5 w-3.5 shrink-0" />}</span>
      {stage.locked ? <span className="mt-3 block text-sm text-muted-foreground">You don't have access to this stage.</span> : (
        <>
          <span className={cn("mt-1 block font-display text-[32px] leading-10", lead?.tone === "fail" && "text-red-300")}><CountUp value={lead?.value ?? "—"} /></span>
          <span className="block text-sm leading-[18px] text-muted-foreground">{lead?.label}{waiting > 0 && lead?.value !== waiting && <span className="text-foreground">, {waiting} waiting</span>}</span>
        </>
      )}
    </button>
  );
}

function LearnLoop({ stage, active, onSelect }) {
  const m = stage.metrics?.[0];
  return (
    <button type="button" onClick={onSelect} disabled={stage.locked} aria-pressed={active} data-testid="pipeline-stage-learn"
      className={cn("inline-flex min-h-[36px] items-center gap-2 rounded-lg px-3 text-sm transition-colors disabled:opacity-50", active ? "bg-line/[0.12]" : "hover:bg-line/[0.06]")}>
      <Repeat className="h-4 w-4" strokeWidth={1.5} /><span className="font-medium">Learn</span>{m && <span className="text-muted-foreground">{m.value} outcome(s), {m.sub}</span>}
    </button>
  );
}

function StageDetail({ stage }) {
  return (
    <Panel
      testId="pipeline-stage-detail"
      title={stage.loop ? stage.title : `${stage.n}. ${stage.title}`}
      sub={stage.summary}
      action={<Button asChild size="sm" variant="outline"><Link to={stage.home}>Open this stage <ArrowRight /></Link></Button>}
    >
      <Figures size="text-[28px] leading-9" items={stage.metrics.map((m) => ({ label: m.label, value: m.value, sub: m.sub, to: m.link || stage.home, tone: m.tone === "fail" ? "text-red-300" : undefined }))} />
      <ul className="mt-5 divide-y divide-line/10 border-t border-line/10">
        {stage.gates.map((g, i) => {
          const t = TONE[g.state] || TONE.off;
          const body = (
            <>
              <span className="text-muted-foreground">{g.id}</span>
              <span className="min-w-0"><span className="block font-medium">{g.label}</span><span className="block text-sm text-muted-foreground">{g.rule}</span></span>
              <span className="col-start-2 flex min-w-0 items-baseline gap-2 text-sm sm:col-start-3"><Dot className={cn("translate-y-[-1px]", t.dot)} /><span className="min-w-0">{t.label}<span className="block text-muted-foreground">{g.detail}</span></span></span>
            </>
          );
          const cls = "mh-rise -mx-2 grid grid-cols-[40px_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-lg px-2 py-3 sm:grid-cols-[40px_minmax(0,1.5fr)_minmax(0,1fr)]";
          return <li key={g.id}>{g.link ? <Link to={g.link} style={{ "--i": i }} className={cn(cls, "transition-colors hover:bg-line/[0.04]")}>{body}</Link> : <div style={{ "--i": i }} className={cls}>{body}</div>}</li>;
        })}
      </ul>
      <p className="mt-4 text-sm text-muted-foreground">Steps {stage.steps}. Agents in this stage: {stage.agents.join(", ")}.{stage.last_run && ` Last run ${ago(stage.last_run)}.`}</p>
    </Panel>
  );
}

const DIR = { in: { icon: ArrowDownLeft, label: "into MarkHub" }, out: { icon: ArrowUpRight, label: "out of MarkHub" }, both: { icon: ArrowLeftRight, label: "both ways" } };

function Connector({ c }) {
  const s = CONNECTOR[c.status] || CONNECTOR.off;
  const D = DIR[c.direction] || DIR.both;
  const inner = (
    <>
      <span className="flex items-center gap-2"><Dot className={s.dot} /><span className="truncate font-medium">{c.name}</span><D.icon className="ml-auto h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.5} aria-label={D.label} /></span>
      <span className="block pl-4 text-sm text-muted-foreground">{c.role}</span>
      <span className="block pl-4 text-sm">{s.label}{c.last_at && <span className="text-muted-foreground">, last {ago(c.last_at)}</span>}{c.failed_24h > 0 && <span className="text-red-300">, {c.failed_24h} failed in 24h</span>}</span>
      {c.detail && <span className="block truncate pl-4 text-[13px] text-muted-foreground" title={c.detail}>{c.detail}</span>}
    </>
  );
  const cls = "-mx-2 block rounded-lg px-2 py-3";
  return c.link && !c.locked ? <Link to={c.link} className={cn(cls, "transition-colors hover:bg-line/[0.04]")} data-testid={`connector-${c.key}`}>{inner}</Link>
    : <div className={cls} data-testid={`connector-${c.key}`}>{inner}</div>;
}

// What comes in, what goes both ways, what goes out: three columns joined to MarkHub by lines that are solid while in sync.
function SyncMap({ connectors = [], control }) {
  const live = connectors.filter((c) => c.status === "live" || c.status === "ready").length;
  const lists = [["in", "Signals in", ArrowDownLeft], ["both", "Enrichment & channels (two-way)", ArrowLeftRight], ["out", "Hand-off out (golden layer & alerts)", ArrowUpRight]];
  return (
    <Panel className="mt-6" testId="pipeline-sync" title="Connectivity & sync" sub={`What MarkHub exchanges data with, and when each last spoke. ${live} of ${connectors.length} connected.`}>
      <div className="dark relative mb-6 flex flex-col items-center gap-3 overflow-hidden rounded-2xl bg-[#0d192d] px-6 py-6 text-foreground sm:flex-row sm:gap-6">
        <span className="flex shrink-0 items-center gap-3"><MarkHubMark className="h-10 w-10" /><span className="font-markhub text-xl font-semibold">MarkHub</span></span>
        <span className="flex h-2 w-full min-w-0 flex-1 gap-1 sm:w-auto" role="img" aria-label={`${live} of ${connectors.length} connected`}>
          {connectors.map((c, i) => <i key={c.key} title={`${c.name}: ${(CONNECTOR[c.status] || CONNECTOR.off).label}`} className="mh-grow-x h-2 flex-1 rounded-sm" style={{ "--i": i, background: { live: "#beee33", ready: "#4aa8dc", error: "#ff7a70" }[c.status] || "rgb(var(--line) / 0.16)" }} />)}
        </span>
        <span className="text-center text-sm text-muted-foreground sm:max-w-[340px] sm:text-left">Silver layer: filters, enriches, gates and approves. One suppression list and one channel ledger for every tool.{control && ` ${(MODE[control.mode] || MODE.off).label}.`}</span>
      </div>
      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-3">
        {lists.map(([dir, title, Icon]) => (
          <div key={dir}>
            <h3 className={cn(h3, "flex items-center gap-2")}><Icon className="h-4 w-4" strokeWidth={1.5} /> {title}</h3>
            <div className="mt-1 divide-y divide-line/10">{connectors.filter((c) => c.direction === dir).map((c) => <Connector key={c.key} c={c} />)}</div>
          </div>
        ))}
      </div>
      <p className="mt-4 text-sm text-muted-foreground">The CRM record is written before any rep alert, and pushes queue with retries, so a DigiPrise or Slack outage delays the hand-off but never loses it.</p>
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
        <dl className="divide-y divide-line/10">
          {rows.map(([k, v, s]) => (
            <div key={k} className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="flex items-center gap-2 text-right"><Dot className={TONE[s].dot} />{v}</dd>
            </div>
          ))}
        </dl>
        <div>
          <h3 className={cn(h3, "mb-2")}>Alerts, last 24 hours</h3>
          {control.alerts_24h?.length ? (
            <ul className="divide-y divide-line/10">
              {control.alerts_24h.map((a, i) => (
                <li key={i} className="flex gap-3 py-2.5">
                  <Dot className={cn("mt-[7px]", TONE[a.severity === "fail" ? "fail" : "warn"].dot)} /><span>{a.message}<span className="block text-sm text-muted-foreground">{ago(a.created_at)}</span></span>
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
