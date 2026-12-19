// Sol for CRM (spec §13): a chat that answers from the live CRM. The same chat is a slide-over on every CRM screen
// (Cmd/Ctrl+J) and a full page at /admin/crm/copilot. Answers stream in after short progress lines; charts come as
// specs built by the server from exact data, records as chips that open the page, and any change Sol proposes waits
// on a confirmation card.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Bar, BarChart, CartesianGrid, Cell, Funnel, FunnelChart, LabelList, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import {
  AlertTriangle, BarChart3, Check, CheckCircle2, Copy, Loader2, MessageSquarePlus, PanelLeft, Save, Send, Sparkles, ThumbsDown, ThumbsUp, Trash2, X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  confirmCopilotAction, deleteCopilotThread, fetchCopilotSuggestions, fetchCopilotThread, fetchCopilotThreads, formatApiError, sendCopilotFeedback,
  streamCopilotMessage,
} from "@/lib/adminApi";
import { ago } from "@/components/admin/kit";
import { useChartInk } from "@/components/admin/theme";
import { money, num, pct } from "@/components/admin/crmKit";
import { QualityNote } from "@/components/admin/crm/QualityNote";
import { CopilotSettings } from "@/components/admin/crm/CopilotSettings";
import { useAdmin } from "@/components/admin/AdminAuth";

const PALETTE = ["#3987e5", "#d95926", "#199e70", "#8b7cf6", "#c99a2e", "#db2777"];
const FALLBACK_SUGGESTIONS = [
  "Who is behind quota?", "What should I focus on this week?", "Which deals slipped this month and why?",
  "Compare Q4 vs Q3 bookings by product line", "Create a report of open Archiving deals in EMEA over $100k",
];

/** What the current CRM page is about, so Sol can answer "this deal" questions. */
export const focusFromPath = (path) => {
  const m = path.match(/^\/admin\/crm\/(deals|accounts|companies|contacts)\/([^/?#]+)/);
  if (!m) return null;
  return { obj: { deals: "deal", accounts: "company", companies: "organization", contacts: "contact" }[m[1]], id: decodeURIComponent(m[2]) };
};
const FOCUS_LABEL = { deal: "this deal", company: "this account", organization: "this company", contact: "this person" };

// --- Answer text: paragraphs, lists, bold, links and tables ------------------------------------------------------------------

const Inline = ({ text }) => {
  const parts = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|`([^`]+)`/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1]) parts.push(<strong key={m.index}>{m[1]}</strong>);
    else if (m[2]) {
      const href = m[3];
      parts.push(href.startsWith("/") ? <Link key={m.index} to={href} className="text-primary-ink underline">{m[2]}</Link>
        : /^https?:/.test(href) ? <a key={m.index} href={href} target="_blank" rel="noreferrer" className="text-primary-ink underline">{m[2]}</a> : m[2]);
    } else parts.push(<code key={m.index} className="rounded bg-line/10 px-1 text-[0.9em]">{m[4]}</code>);
    last = re.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
};

const AnswerText = ({ text }) => {
  const blocks = [];
  const lines = String(text || "").split("\n");
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (/^\s*\|/.test(l)) {
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) { rows.push(lines[i]); i += 1; }
      const cells = rows.filter((r) => !/^\s*\|?\s*:?-{2,}/.test(r)).map((r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
      blocks.push({ t: "table", rows: cells });
    } else if (/^\s*([-*]|\d+[.)])\s+/.test(l)) {
      const items = [];
      while (i < lines.length && /^\s*([-*]|\d+[.)])\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*([-*]|\d+[.)])\s+/, "")); i += 1; }
      blocks.push({ t: "list", items });
    } else if (/^#{1,4}\s/.test(l)) { blocks.push({ t: "h", text: l.replace(/^#+\s/, "") }); i += 1; }
    else if (!l.trim()) i += 1;
    else {
      const para = [];
      while (i < lines.length && lines[i].trim() && !/^\s*(\||[-*]\s|\d+[.)]\s|#{1,4}\s)/.test(lines[i])) { para.push(lines[i]); i += 1; }
      blocks.push({ t: "p", text: para.join(" ") });
    }
  }
  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {blocks.map((b, i) => (b.t === "table" ? (
        <div key={i} className="overflow-x-auto"><table className="w-full text-xs">
          <thead><tr>{(b.rows[0] || []).map((c, j) => <th key={j} className="border-b border-line/10 py-1 pr-3 text-left font-medium"><Inline text={c} /></th>)}</tr></thead>
          <tbody>{b.rows.slice(1).map((r, k) => <tr key={k} className="border-b border-line/5">{r.map((c, j) => <td key={j} className="py-1 pr-3 tabular-nums"><Inline text={c} /></td>)}</tr>)}</tbody>
        </table></div>
      ) : b.t === "list" ? <ul key={i} className="list-disc space-y-1 pl-5">{b.items.map((x, j) => <li key={j}><Inline text={x} /></li>)}</ul>
        : b.t === "h" ? <p key={i} className="font-medium"><Inline text={b.text} /></p>
          : <p key={i}><Inline text={b.text} /></p>))}
    </div>
  );
};

// --- Charts, records and actions ---------------------------------------------------------------------------------------------

const fmtFor = (s) => (v) => (v == null ? "—" : s?.rate ? pct(v) : s?.money ? money(v) : num(v));

// Movement waterfalls: the first and last points are totals, the ones between are signed changes.
const waterfallData = (data, key) => {
  let run = 0;
  return data.map((d, i) => {
    const v = Number(d[key]) || 0;
    if (i === 0 || i === data.length - 1) { run = i === 0 ? v : run; return { label: d.label, base: 0, up: i === 0 ? v : run, down: 0, total: true, value: i === 0 ? v : run }; }
    const next = run + v;
    const row = { label: d.label, base: Math.min(run, next), up: v >= 0 ? v : 0, down: v < 0 ? -v : 0, value: v };
    run = next;
    return row;
  });
};

const SolChartView = ({ chart }) => {
  const ink = useChartInk();
  const series = chart.series || [];
  const f = fmtFor(series[0]);
  const key = series[0]?.key;
  const tip = { background: ink.ring, border: "none", borderRadius: 12, fontSize: 12 };
  if ((chart.type === "funnel" || chart.type === "pie") && key) {
    const data = (chart.data || []).map((d, i) => ({ name: d[chart.x || "label"], value: Number(d[key]) || 0, fill: PALETTE[i % PALETTE.length] })).filter((d) => d.value > 0);
    return (
      <figure className="rounded-xl border border-line/10 p-3" data-testid="sol-chart">
        {chart.title && <figcaption className="mb-2 text-xs font-medium">{chart.title}</figcaption>}
        <div className="h-56">
          <ResponsiveContainer>
            {chart.type === "funnel" ? (
              <FunnelChart>
                <Tooltip formatter={(v) => f(v)} contentStyle={tip} />
                <Funnel dataKey="value" data={data} isAnimationActive={false}>
                  <LabelList position="right" dataKey="name" fill={ink.ink} stroke="none" fontSize={10} />
                </Funnel>
              </FunnelChart>
            ) : (
              <PieChart>
                <Tooltip formatter={(v) => f(v)} contentStyle={tip} />
                <Legend wrapperStyle={{ fontSize: 10 }} />
                <Pie data={data} dataKey="value" nameKey="name" innerRadius="45%" outerRadius="80%" isAnimationActive={false}>
                  {data.map((d) => <Cell key={d.name} fill={d.fill} />)}
                </Pie>
              </PieChart>
            )}
          </ResponsiveContainer>
        </div>
      </figure>
    );
  }
  if (chart.type === "waterfall" && key && (chart.data || []).length >= 3) {
    const data = waterfallData(chart.data, key);
    return (
      <figure className="rounded-xl border border-line/10 p-3" data-testid="sol-chart">
        {chart.title && <figcaption className="mb-2 text-xs font-medium">{chart.title}</figcaption>}
        <div className="h-56">
          <ResponsiveContainer>
            <BarChart data={data} margin={{ left: 4, right: 8, bottom: 4 }}>
              <CartesianGrid vertical={false} stroke={ink.grid} />
              <XAxis dataKey="label" tick={{ fill: ink.ink, fontSize: 10 }} axisLine={false} tickLine={false} interval={0} tickFormatter={(s) => (String(s).length > 10 ? `${String(s).slice(0, 9)}…` : s)} />
              <YAxis tickFormatter={f} tick={{ fill: ink.ink, fontSize: 10 }} axisLine={false} tickLine={false} width={56} />
              <Tooltip formatter={(v, name, item) => (name === "base" ? null : f(item?.payload?.value ?? v))} contentStyle={tip} cursor={{ fill: ink.grid }} />
              <Bar dataKey="base" stackId="w" fill="transparent" />
              <Bar dataKey="up" name={series[0]?.label || "Up"} stackId="w">{data.map((d) => <Cell key={d.label} fill={d.total ? PALETTE[0] : PALETTE[2]} />)}</Bar>
              <Bar dataKey="down" name="Down" stackId="w" fill={PALETTE[1]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </figure>
    );
  }
  const Plot = chart.type === "line" ? LineChart : BarChart;
  return (
    <figure className="rounded-xl border border-line/10 p-3" data-testid="sol-chart">
      {chart.title && <figcaption className="mb-2 text-xs font-medium">{chart.title}</figcaption>}
      <div className="h-56">
        <ResponsiveContainer>
          <Plot data={chart.data} margin={{ left: 4, right: 8, bottom: 4 }}>
            <CartesianGrid vertical={false} stroke={ink.grid} />
            <XAxis dataKey={chart.x || "label"} tick={{ fill: ink.ink, fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(s) => (String(s).length > 14 ? `${String(s).slice(0, 13)}…` : s)} />
            <YAxis tickFormatter={f} tick={{ fill: ink.ink, fontSize: 10 }} axisLine={false} tickLine={false} width={56} />
            <Tooltip formatter={(v, name, item) => fmtFor(series.find((s) => s.key === item?.dataKey))(v)} contentStyle={tip} cursor={{ fill: ink.grid }} />
            {series.length > 1 && <Legend wrapperStyle={{ fontSize: 10 }} />}
            {series.map((s, i) => (chart.type === "line"
              ? <Line key={s.key} dataKey={s.key} name={s.label} stroke={PALETTE[i % PALETTE.length]} strokeWidth={2} dot={false} type="monotone" />
              : <Bar key={s.key} dataKey={s.key} name={s.label} fill={PALETTE[i % PALETTE.length]} stackId={chart.type === "stacked" ? "a" : undefined} radius={chart.type === "stacked" ? 0 : [3, 3, 0, 0]} />))}
          </Plot>
        </ResponsiveContainer>
      </div>
    </figure>
  );
};

const RecordChip = ({ r }) => {
  const bits = [r.name, r.amount != null ? money(r.amount) : null, r.stage_label].filter(Boolean);
  return (
    <Link to={r.link || "#"} className="inline-flex max-w-full items-center gap-1 truncate rounded-full border border-line/15 px-2.5 py-1 text-xs hover:bg-line/5" data-testid="sol-record">
      <span className="font-mono text-[9px] uppercase text-muted-foreground">{r.obj === "company" ? "account" : r.obj === "organization" ? "company" : r.obj}</span>
      <span className="truncate">{bits.join(" · ")}</span>
    </Link>
  );
};

const Preview = ({ value }) => {
  if (value == null) return null;
  if (typeof value !== "object") return <p className="text-xs">{String(value)}</p>;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
      {Object.entries(value).filter(([, v]) => v != null && v !== "").slice(0, 12).map(([k, v]) => (
        <Fragment key={k}><dt className="text-muted-foreground">{k.replace(/_/g, " ")}</dt><dd className="break-words">{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd></Fragment>
      ))}
    </dl>
  );
};

const ActionCard = ({ action, threadId, onUpdate }) => {
  const [busy, setBusy] = useState("");
  if (action.type === "open") {
    return <Button asChild size="sm" variant="outline"><Link to={action.link}>{action.label || "Open"}</Link></Button>;
  }
  const decide = async (decision) => {
    setBusy(decision);
    try {
      const r = await confirmCopilotAction({ thread_id: threadId, action_id: action.id, decision });
      onUpdate({ ...action, ...r.action, link: r.link || r.action?.link });
      if (decision === "confirm") toast.success("Done");
    } catch (e) { toast.error(formatApiError(e)); } finally { setBusy(""); }
  };
  return (
    <div className="rounded-xl border border-teal/30 bg-teal/[0.04] p-3" data-testid="sol-action">
      <p className="text-sm font-medium">{action.label}</p>
      <div className="mt-1"><Preview value={action.preview} /></div>
      {action.problems?.length > 0 && <ul className="mt-2 list-disc pl-4 text-xs text-amber-500">{action.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {action.status === "pending" && <>
          <Button size="sm" onClick={() => decide("confirm")} disabled={!!busy} data-testid="sol-action-confirm">{busy === "confirm" ? <Loader2 className="animate-spin" /> : <Check />} Confirm</Button>
          <Button size="sm" variant="ghost" onClick={() => decide("cancel")} disabled={!!busy}>Cancel</Button>
        </>}
        {action.status === "done" && <span className="inline-flex items-center gap-1 text-xs text-emerald-500"><CheckCircle2 className="h-3.5 w-3.5" /> Done</span>}
        {action.status === "cancelled" && <span className="text-xs text-muted-foreground">Cancelled</span>}
        {action.status === "invalid" && <span className="text-xs text-muted-foreground">This can't be done as asked.</span>}
        {action.status === "expired" && <span className="text-xs text-muted-foreground">This has expired. Ask again.</span>}
        {action.link && action.status === "done" && <Link to={action.link} className="text-xs text-primary-ink hover:underline">Open →</Link>}
      </div>
    </div>
  );
};

// --- One message ------------------------------------------------------------------------------------------------------------------

const AssistantMessage = ({ m, threadId, onUpdate, onAsk, compact }) => {
  const navigate = useNavigate();
  const [comment, setComment] = useState(null);
  const compareLink = (m.actions || []).find((a) => a.type === "open" && String(a.link || "").startsWith("/admin/crm/compare"))?.link;
  const usedQuery = (m.tools || []).some((t) => String(t?.name || t) === "query_crm");
  const rate = async (rating, text) => {
    onUpdate({ rating });
    try { await sendCopilotFeedback({ thread_id: threadId, message_id: m.id, rating, ...(text ? { comment: text } : {}) }); if (text) toast.success("Thanks. That helps Sol get better."); }
    catch (e) { toast.error(formatApiError(e)); }
  };
  return (
    <div className="space-y-3" data-testid="sol-answer">
      {(m.progress || []).length > 0 && (
        <ul className="space-y-0.5 text-xs text-muted-foreground" data-testid="sol-progress">
          {m.progress.map((p, i) => (
            <li key={i} className="flex items-center gap-1.5">
              {p.ok === false ? <AlertTriangle className="h-3 w-3 text-amber-500" /> : p.done || !m.streaming ? <Check className="h-3 w-3 text-emerald-500" /> : <Loader2 className="h-3 w-3 animate-spin" />}
              {p.text}
            </li>
          ))}
        </ul>
      )}
      {m.text ? <AnswerText text={m.text} /> : m.streaming ? null : !m.error && <p className="text-sm text-muted-foreground">No answer.</p>}
      {m.error && <p className="text-sm text-red-400">{m.error}</p>}
      {(m.charts || []).map((c) => <SolChartView key={c.id} chart={c} />)}
      {(m.records || []).length > 0 && <div className="flex flex-wrap gap-1.5">{m.records.map((r) => <RecordChip key={`${r.obj}:${r.id}`} r={r} />)}</div>}
      {(m.actions || []).filter((a) => a.type !== "open" || !String(a.link || "").startsWith("/admin/crm/compare")).map((a) => (
        <ActionCard key={a.id} action={a} threadId={threadId} onUpdate={(next) => onUpdate({ actions: m.actions.map((x) => (x.id === a.id ? next : x)) })} />
      ))}
      {(m.caveats || []).length > 0 && (
        <ul className="space-y-0.5 text-xs text-muted-foreground">{m.caveats.map((c) => <li key={c} className="flex gap-1.5"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-500" /> {c}</li>)}</ul>
      )}
      {m.quality && <QualityNote quality={m.quality} />}
      {m.verified === false && <p className="text-xs text-amber-500">Some figures could not be checked against the data{m.unverified?.length ? `: ${m.unverified.join(", ")}` : ""}.</p>}
      {!m.streaming && m.text && (
        <div className={cn("flex flex-wrap items-center gap-1", compact && "gap-0.5")}>
          {compareLink ? <Button size="sm" variant="outline" onClick={() => navigate(compareLink)}><BarChart3 /> Open in Compare</Button>
            : usedQuery && <Button size="sm" variant="outline" onClick={() => onAsk("Open that in Compare")}><BarChart3 /> Open in Compare</Button>}
          {usedQuery && <Button size="sm" variant="outline" onClick={() => onAsk("Save that as a report")}><Save /> Save as report</Button>}
          <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Copy" title="Copy" onClick={() => navigator.clipboard.writeText(m.text).then(() => toast.success("Copied"), () => toast.error("Could not copy"))}><Copy className="h-4 w-4" /></Button>
          <Button size="icon" variant="ghost" className={cn("h-8 w-8", m.rating === "up" && "text-emerald-500")} aria-label="Good answer" title="Good answer" onClick={() => rate("up")}><ThumbsUp className="h-4 w-4" /></Button>
          <Button size="icon" variant="ghost" className={cn("h-8 w-8", m.rating === "down" && "text-red-400")} aria-label="Bad answer" title="Bad answer" onClick={() => { rate("down"); setComment(""); }}><ThumbsDown className="h-4 w-4" /></Button>
        </div>
      )}
      {comment !== null && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); rate("down", comment.trim()); setComment(null); }}>
          <Textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="What was wrong? (optional)" rows={2} maxLength={1000} className="min-h-0 text-sm" />
          <div className="flex flex-col gap-1"><Button size="sm" type="submit">Send</Button><Button size="sm" variant="ghost" type="button" onClick={() => setComment(null)}>Skip</Button></div>
        </form>
      )}
    </div>
  );
};

// --- The chat --------------------------------------------------------------------------------------------------------------------

const SETUP = {
  copilot_off: "Sol for CRM is switched off.",
  copilot_not_configured: "No AI provider may read CRM data yet. Choose which providers may answer below, or mark one private in Sol › Control.",
};

/** `focus`: {obj, id} of the record on screen (sent as context). `compact`: the slide-over layout. */
export const SolChat = ({ focus, compact, inputRef: outerRef }) => {
  const { user } = useAdmin();
  const isAdmin = user?.role === "admin" || !!user?.owner;
  const [threads, setThreads] = useState(null);
  const [threadId, setThreadId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [info, setInfo] = useState(null);
  const [setup, setSetup] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [useFocus, setUseFocus] = useState(true);
  const [showThreads, setShowThreads] = useState(!compact);
  const abort = useRef(null);
  const bottom = useRef(null);
  const ownRef = useRef(null);
  const inputRef = outerRef || ownRef;

  const loadThreads = useCallback(() => fetchCopilotThreads().then((r) => setThreads(r.threads || [])).catch(() => setThreads([])), []);
  useEffect(() => {
    loadThreads();
    fetchCopilotSuggestions().then((r) => {
      setInfo(r);
      if (r && r.ready === false) setSetup(r.message || SETUP[r.code] || SETUP.copilot_not_configured);
    }).catch((e) => { if (e?.response?.status === 404) setSetup("Sol for CRM is not available on this server yet."); });
    return () => abort.current?.abort();
  }, [loadThreads]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [messages]);

  const patchMsg = (id, patch) => setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, ...(typeof patch === "function" ? patch(m) : patch) } : m)));

  const openThread = async (id) => {
    abort.current?.abort();
    setThreadId(id);
    setMessages([]);
    if (compact) setShowThreads(false);
    try { const t = await fetchCopilotThread(id); setMessages(t.messages || []); } catch (e) { toast.error(formatApiError(e)); }
  };
  const newThread = () => { abort.current?.abort(); setThreadId(null); setMessages([]); setBusy(false); if (compact) setShowThreads(false); inputRef.current?.focus(); };
  const removeThread = async (id) => {
    try { await deleteCopilotThread(id); setThreads((ts) => ts.filter((t) => t.id !== id)); if (id === threadId) newThread(); } catch (e) { toast.error(formatApiError(e)); }
  };

  const ask = async (q) => {
    const question = (q ?? text).trim();
    if (!question || busy) return;
    setText("");
    setBusy(true);
    const tmp = `tmp-${Date.now()}`;
    setMessages((ms) => [...ms, { id: `${tmp}-q`, role: "user", text: question }, { id: tmp, role: "assistant", text: "", progress: [], actions: [], streaming: true }]);
    let mid = tmp;
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      await streamCopilotMessage({ message: question, ...(threadId ? { thread_id: threadId } : {}), ...(focus && useFocus ? { context: focus } : {}) }, (ev) => {
        if (ev.event === "thread") {
          setThreadId(ev.thread_id);
          if (ev.message_id) { const old = mid; mid = ev.message_id; patchMsg(old, { id: ev.message_id }); }
        } else if (ev.event === "status") {
          patchMsg(mid, (m) => {
            const prog = (m.progress || []).map((p) => (p.ref && p.ref === ev.ref ? p : { ...p, done: p.done || !p.ref }));
            return (prog[prog.length - 1]?.text === ev.text) ? { progress: prog } : { progress: [...prog, { text: ev.text, ref: ev.ref, tool: ev.tool }] };
          });
        } else if (ev.event === "tool") {
          patchMsg(mid, (m) => ({ progress: (m.progress || []).map((p) => (p.ref && p.ref === ev.ref ? { ...p, done: true, ok: ev.ok } : p)) }));
        } else if (ev.event === "action") {
          patchMsg(mid, (m) => ({ actions: [...(m.actions || []).filter((a) => a.id !== ev.action.id), ev.action] }));
        } else if (ev.delta) {
          patchMsg(mid, (m) => ({ text: (m.text || "") + ev.delta }));
        } else if (ev.event === "answer") {
          patchMsg(mid, { text: ev.text, charts: ev.charts, records: ev.records, caveats: ev.caveats, quality: ev.quality, verified: ev.verified, unverified: ev.unverified,
            tools: ev.tools, ...(ev.actions ? { actions: ev.actions } : {}) });
        } else if (ev.error) {
          patchMsg(mid, { error: ev.error });
        }
      }, ctl.signal);
    } catch (e) {
      if (e?.name === "AbortError") return;
      if (e?.status === 503 && (e.code === "copilot_off" || e.code === "copilot_not_configured")) {
        setSetup(e.message || SETUP[e.code]);
        setMessages((ms) => ms.filter((m) => m.id !== mid && m.id !== `${tmp}-q`));
      } else {
        patchMsg(mid, { error: e?.status === 429 || e?.status === 503 ? e.message : e?.message || "Sol for CRM could not answer. Try again." });
      }
    } finally {
      patchMsg(mid, { streaming: false });
      setBusy(false);
      loadThreads();
    }
  };

  const suggestions = info?.suggestions?.length ? info.suggestions : FALLBACK_SUGGESTIONS;
  const threadList = (
    <aside className={cn("flex min-h-0 flex-col", compact ? "max-h-64" : "w-60 shrink-0 border-r border-line/10 pr-3")} data-testid="sol-threads">
      <Button size="sm" variant="outline" onClick={newThread} className="mb-2 justify-start"><MessageSquarePlus /> New conversation</Button>
      <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
        {threads === null ? <li className="p-2"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></li>
          : !threads.length ? <li className="p-2 text-xs text-muted-foreground">No conversations yet.</li>
            : threads.map((t) => (
              <li key={t.id} className={cn("group flex items-center rounded-lg text-sm", t.id === threadId ? "bg-line/10" : "hover:bg-line/5")}>
                <button type="button" onClick={() => openThread(t.id)} className="min-w-0 flex-1 truncate px-2 py-1.5 text-left" title={t.title}>
                  <span className="block truncate">{t.title || "Conversation"}</span>
                  <span className="block text-[10px] text-muted-foreground">{ago(t.updated_at)}</span>
                </button>
                <button type="button" onClick={() => removeThread(t.id)} aria-label="Delete conversation" className="mr-1 rounded p-1 text-muted-foreground opacity-0 hover:text-red-400 group-hover:opacity-100 focus:opacity-100"><Trash2 className="h-3.5 w-3.5" /></button>
              </li>
            ))}
      </ul>
      <p className="mt-2 text-[10px] text-muted-foreground">Your conversations are private to you and kept for 90 days.</p>
    </aside>
  );

  return (
    <div className={cn("flex min-h-0 gap-4", compact ? "h-full flex-col" : "h-[calc(100vh-16rem)] min-h-[520px]")} data-testid="sol-chat">
      {!compact && threadList}
      <div className="flex min-h-0 flex-1 flex-col">
        {compact && (
          <div className="mb-2 flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setShowThreads(!showThreads)}><PanelLeft /> Conversations</Button>
            <Button size="sm" variant="ghost" onClick={newThread}><MessageSquarePlus /> New</Button>
          </div>
        )}
        {compact && showThreads && <div className="mb-3 rounded-xl border border-line/10 p-2">{threadList}</div>}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pr-1" data-testid="sol-messages">
          {setup ? (
            <div className="rounded-xl border border-amber-400/30 bg-amber-400/5 p-4 text-sm" data-testid="sol-setup">
              <p className="font-medium">Sol for CRM is not ready</p>
              <p className="mt-1 text-muted-foreground">{setup}</p>
              {isAdmin ? (
                <CopilotSettings canEdit compact onSaved={(r) => { if (r.ready) { setSetup(null); fetchCopilotSuggestions().then(setInfo).catch(() => {}); } }} />
              ) : <p className="mt-2 text-xs text-muted-foreground">Ask a MarkHub admin to switch it on.</p>}
              <Link to="/admin/conversations?tab=control" className="mt-3 inline-block text-xs text-primary-ink hover:underline">All Sol settings →</Link>
            </div>
          ) : !messages.length ? (
            <div className="pt-6">
              <p className="flex items-center gap-2 font-display text-lg"><Sparkles className="h-5 w-5 text-teal" /> Ask about your pipeline</p>
              <p className="mt-1 text-sm text-muted-foreground">Sol reads the live CRM with your access and shows where each figure comes from. It asks before it changes anything.</p>
              <div className="mt-4 flex flex-wrap gap-2" data-testid="sol-suggestions">
                {suggestions.map((s) => <button key={s} type="button" onClick={() => ask(s)} className="rounded-full border border-line/15 px-3 py-1.5 text-left text-sm hover:bg-line/5">{s}</button>)}
              </div>
            </div>
          ) : messages.map((m) => (m.role === "user" ? (
            <div key={m.id} className="ml-auto max-w-[85%] rounded-2xl bg-teal/10 px-3 py-2 text-sm">{m.text}</div>
          ) : (
            <AssistantMessage key={m.id} m={m} threadId={threadId} compact={compact} onAsk={ask} onUpdate={(patch) => patchMsg(m.id, patch)} />
          )))}
          <div ref={bottom} />
        </div>
        <form className="mt-3" onSubmit={(e) => { e.preventDefault(); ask(); }}>
          {focus && useFocus && (
            <span className="mb-1.5 inline-flex items-center gap-1 rounded-full border border-line/15 px-2 py-0.5 text-xs text-muted-foreground">
              About {FOCUS_LABEL[focus.obj] || "this record"}
              <button type="button" aria-label="Ask without this record" onClick={() => setUseFocus(false)}><X className="h-3 w-3" /></button>
            </span>
          )}
          <div className="flex items-end gap-2">
            <Textarea ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={2000} disabled={!!setup}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(); } }}
              placeholder="Ask Sol about deals, accounts, forecast or quota" className="min-h-0 resize-none text-sm" data-testid="sol-input" />
            {busy
              ? <Button type="button" variant="outline" size="icon" aria-label="Stop" onClick={() => abort.current?.abort()}><X /></Button>
              : <Button type="submit" size="icon" aria-label="Send" disabled={!text.trim() || !!setup} data-testid="sol-send"><Send /></Button>}
          </div>
        </form>
      </div>
    </div>
  );
};

/** The slide-over on every CRM screen. Cmd/Ctrl+J opens and closes it (except on the full Sol page). */
export const SolPanel = () => {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const inputRef = useRef(null);
  const onPage = location.pathname.startsWith("/admin/crm/copilot");
  const focus = useMemo(() => focusFromPath(location.pathname), [location.pathname]);
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "j") {
        e.preventDefault();
        if (onPage) document.querySelector("[data-testid=sol-input]")?.focus();
        else setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("solix:sol-open", onOpen);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("solix:sol-open", onOpen); };
  }, [onPage]);
  useEffect(() => { if (onPage) setOpen(false); }, [onPage]);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="right" className="flex w-full flex-col border-line/10 bg-background text-foreground sm:max-w-xl" data-testid="sol-panel"
        onOpenAutoFocus={(e) => { e.preventDefault(); setTimeout(() => inputRef.current?.focus(), 0); }}>
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2 font-display"><Sparkles className="h-4 w-4 text-teal" /> Sol for CRM</SheetTitle>
          <SheetDescription className="flex items-center justify-between gap-2">
            <span>Answers from the live CRM, with your access.</span>
            <Link to="/admin/crm/copilot" onClick={() => setOpen(false)} className="shrink-0 text-xs text-primary-ink hover:underline">Full page →</Link>
          </SheetDescription>
        </SheetHeader>
        <div className="mt-3 min-h-0 flex-1">{open && <SolChat compact focus={focus} inputRef={inputRef} />}</div>
      </SheetContent>
    </Sheet>
  );
};
