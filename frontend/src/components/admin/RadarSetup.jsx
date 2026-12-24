import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Play, Route, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { fetchRadarConfig, fetchTerritories, formatApiError, importRadar, importRadarIntent, previewRouting, recheckRadarSizes, runRadar, saveRadarConfig, saveTerritories } from "@/lib/adminApi";
import { OpenerStylePanel } from "@/components/admin/ProspectKit";
import { Panel, canAccess, hasCore, inputCls } from "@/components/admin/kit";
import { useAdmin } from "@/components/admin/AdminAuth";
import { RadarDataSources } from "@/components/admin/RadarDataSources";

// Plain-text editors: one row per line, so a whole territory plan can be pasted from a sheet.
const toLines = (rows, fn) => rows.map(fn).join("\n");
// A Workday board needs its whole career-site address: the host on its own can't be read.
const boardLine = (t) => [t.company, t.domain, t.ats, t.ats === "workday" ? t.workday_url || t.board : t.board || t.workday_url].map((x) => x || "").join(", ");
const parseLines = (text, fn) => text.split("\n").map((l) => l.trim()).filter(Boolean).map(fn).filter(Boolean);
const split2 = (line, sep) => { const i = line.indexOf(sep); return i < 0 ? null : [line.slice(0, i).trim(), line.slice(i + sep.length).trim()]; };

export function RadarSetup({ meta, onChanged }) {
  const { user } = useAdmin();
  const [cfg, setCfg] = useState(null);
  const [terr, setTerr] = useState(null);
  const [text, setText] = useState({});
  const [busy, setBusy] = useState(null);
  const [preview, setPreview] = useState({ company: "", country: "United States", location: "" });
  const [route, setRoute] = useState(null);
  const file = useRef(null);
  const intentFile = useRef(null);
  const [intentSource, setIntentSource] = useState("G2 Buyer Intent");

  useEffect(() => {
    Promise.all([fetchRadarConfig(), fetchTerritories()]).then(([c, t]) => {
      setCfg(c);
      setTerr(t);
      setText({
        targets: toLines(c.targets || [], boardLine),
        dns: (c.dns_domains || []).join("\n"),
        named: toLines(t.named_accounts || [], (n) => `${n.match} -> ${n.rep}`),
        states: toLines(Object.entries(t.us_states || {}), ([s, r]) => `${s} -> ${r}`),
        owners: toLines(Object.entries(t.territory_owners || {}), ([k, r]) => `${k} -> ${r}`),
        countries: toLines(Object.entries(t.countries || {}), ([k, r]) => `${k} -> ${r}`),
        emails: toLines(Object.entries(t.rep_emails || {}), ([k, e]) => `${k} = ${e}`),
      });
    }).catch((e) => toast.error(formatApiError(e)));
  }, []);

  const doImport = async (f) => {
    if (!f) return;
    setBusy("import");
    try {
      const r = await importRadar(f);
      toast.success(`Imported: ${r.touched} accounts, ${r.signals_new} new signals, ${r.research} deep dives, ${r.contacts} contacts.`);
      onChanged?.();
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setBusy(null);
      if (file.current) file.current.value = "";
    }
  };

  const doIntent = async (f) => {
    if (!f) return;
    setBusy("intent");
    try {
      const r = await importRadarIntent(await f.text(), intentSource || "Intent data");
      toast.success(`Intent imported: ${r.signals_new} new research signal(s) on ${r.accounts} account(s)${r.signals_seen ? `, ${r.signals_seen} already known` : ""}${r.skipped ? `, ${r.skipped} row(s) without a company or topic skipped` : ""}.`);
      onChanged?.();
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setBusy(null);
      if (intentFile.current) intentFile.current.value = "";
    }
  };

  const saveSources = async () => {
    setBusy("sources");
    try {
      // A line nobody edited keeps everything saved with it. Lists nobody edited aren't sent, so boards a run adds meanwhile stay.
      const saved = new Map((cfg.targets || []).map((t) => [boardLine(t).trim(), t]));
      const targets = parseLines(text.targets || "", (l) => {
        if (saved.has(l)) return saved.get(l);
        const [company, domain, ats, board] = l.split(",").map((x) => x.trim());
        return company ? { company, domain: domain || null, ats: (ats || "").toLowerCase() || null, ...(ats?.toLowerCase() === "workday" ? { workday_url: board } : { board: board || null }) } : null;
      });
      const c = await saveRadarConfig({
        ...cfg,
        targets: (text.targets || "") === toLines(cfg.targets || [], boardLine) ? undefined : targets,
        dns_domains: (text.dns || "") === (cfg.dns_domains || []).join("\n") ? undefined : parseLines(text.dns || "", (l) => l),
      });
      setCfg(c);
      setText((t) => ({ ...t, targets: toLines(c.targets || [], boardLine), dns: (c.dns_domains || []).join("\n") }));
      toast.success(`Sources saved: ${c.targets.length} job boards, ${c.dns_domains.length} domains`);
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setBusy(null);
    }
  };

  const saveTerr = async () => {
    setBusy("terr");
    try {
      const map = (t) => Object.fromEntries(parseLines(t || "", (l) => split2(l, "->")));
      const t = await saveTerritories({
        ...terr,
        named_accounts: parseLines(text.named || "", (l) => { const p = split2(l, "->"); return p ? { match: p[0], rep: p[1] } : null; }),
        us_states: Object.fromEntries(Object.entries(map(text.states)).map(([k, v]) => [k.toUpperCase(), v])),
        territory_owners: map(text.owners),
        countries: map(text.countries),
        rep_emails: Object.fromEntries(parseLines(text.emails || "", (l) => split2(l, "="))),
      });
      setTerr(t);
      toast.success("Territories saved. Every account is being re-routed now (manual owners are kept).");
      onChanged?.();
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setBusy(null);
    }
  };

  const run = async (steps) => {
    setBusy("run");
    try {
      await runRadar(steps);
      toast.success(`Started: ${steps.join(", ")}`);
    } catch (e) {
      toast.error(formatApiError(e));
    } finally {
      setBusy(null);
    }
  };

  if (!cfg || !terr) return <div className="grid place-items-center py-16"><Loader2 className="h-6 w-6 animate-spin text-primary-ink" /></div>;
  const area = (k, rows = 8, placeholder) => <Textarea rows={rows} value={text[k] || ""} onChange={(e) => setText({ ...text, [k]: e.target.value })} placeholder={placeholder} className="border-line/15 bg-background font-mono text-xs" />;

  return (
    <div className="grid gap-6 lg:grid-cols-2" data-testid="radar-setup">
      <LiveSources live={meta?.live_sources} />
      <RadarDataSources />
      {hasCore(user, "data_admin") && (user?.role === "admin" || canAccess(user, "radar", "full")) && <Panel title="Import from the Leads Radar" sub="Upload radar.html (the page itself) or its JSON. Owner, Status and Notes are kept; running it again never duplicates.">
        <input ref={file} type="file" accept=".html,.htm,.json" className="hidden" onChange={(e) => doImport(e.target.files?.[0])} />
        <Button onClick={() => file.current?.click()} disabled={busy === "import"}>{busy === "import" ? <Loader2 className="animate-spin" /> : <Upload />} Choose file</Button>
      </Panel>}

      <Panel title="Companies researching competitors (intent data)" sub="Only a competitor can see who visits its own website. Intent providers collect who researches a competitor or a topic across their networks, lawfully: import their CSV export here. Each row becomes a Researching signal on the account (re-importing never duplicates)." className="lg:col-span-2" testId="intent-import">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-muted-foreground">Source<Input className={inputCls} value={intentSource} onChange={(e) => setIntentSource(e.target.value)} placeholder="G2 Buyer Intent, Bombora, TrustRadius…" /></label>
          <input ref={intentFile} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => doIntent(e.target.files?.[0])} />
          <Button variant="outline" onClick={() => intentFile.current?.click()} disabled={busy === "intent"}>{busy === "intent" ? <Loader2 className="animate-spin" /> : <Upload />} Import CSV export</Button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Needs a header row with a <b>company</b> (or <b>domain</b>) column and a <b>topic</b> (or product, keyword, activity) column; score, date, country and employees are used when present. A topic that names a competitor product (e.g. &ldquo;OpenText Documentum&rdquo;) becomes that competitor&rsquo;s signal. Sources: G2 Buyer Intent (companies viewing competitor and comparison pages on G2), Bombora Company Surge, TrustRadius, Gartner Digital Markets, 6sense, Demandbase, ZoomInfo. Visitors to <i>your</i> site who read about a competitor show up on their own, on the Website intent tab.</p>
      </Panel>

      <Panel title="Run" sub="The daily run also happens automatically at 05:00 UTC inside the API.">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={busy === "run"} onClick={() => run(["collect", "enrich", "score", "research"])}><Play /> Collect, size, score, research</Button>
          <Button variant="outline" size="sm" disabled={busy === "run"} onClick={() => run(["enrich", "score"])}>Size and locate accounts</Button>
          <Button variant="outline" size="sm" disabled={busy === "run"} title="Look up again every account whose size is doubtful or unverified (sizes a person entered are kept)"
            onClick={() => recheckRadarSizes().then((r) => toast.success(`Re-checking ${r.queued} account size(s) in the background.`)).catch((e) => toast.error(formatApiError(e)))}>Re-check doubtful sizes</Button>
          <Button variant="outline" size="sm" disabled={busy === "run"} onClick={() => run(["score"])}>Rescore only</Button>
          <Button variant="outline" size="sm" disabled={busy === "run"} onClick={() => run(["research"])}>Deep dives only</Button>
          <Button variant="outline" size="sm" disabled={busy === "run"} onClick={() => run(["digest"])}>Send digests</Button>
        </div>
      </Panel>

      <Panel title="Sources" sub="Free sources first, each paced to its allowance (see Data sources). Crustdata is optional and capped per run." className="lg:col-span-2">
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-1 text-xs text-muted-foreground">Job boards, one per line: <code>Company, domain, ats, board</code>. ats is greenhouse, lever, ashby, smartrecruiters, recruitee, workable, personio or workday (board = the career site URL for workday). Boards found by the ATS X-ray are added here automatically.</p>
            {area("targets", 9, "Acme Mutual, acmemutual.com, greenhouse, acmemutual\nGlobex Bank, globex.com, workday, https://globex.wd5.myworkdayjobs.com/Careers")}
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">Domains to fingerprint (DNS + certificates), one per line. Account domains are scanned automatically.</p>
            {area("dns", 9, "acmemutual.com")}
          </div>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries(cfg.collectors).map(([k, on]) => (
            <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={on} onChange={(e) => setCfg({ ...cfg, collectors: { ...cfg.collectors, [k]: e.target.checked } })} /> {({ contract_ends: "UK public contracts that end soon", bank_mergers: "US bank mergers (official register)", hospital_sales: "Hospitals that changed owner (official register)", press: "Trade press stories", web_hunt: "Web research on system changes", job_details: "What job ads say in their text", open_jobs: "Open jobs at every employer (finds new companies)", filing_events: "SEC filings: company events (finds new companies)", news_events: "News: company events (finds new companies)", ats: "Job boards", crustdata: "Crustdata (paid)", dns: "DNS + certificates", news: "News", filings: "SEC filings", tenders: "EU tenders", jobs_api: "Job market (free job APIs)", ats_xray: "ATS X-ray (find new boards)", subdomains: "Subdomains + passive DNS", public_sector: "US/UK tenders + public spend", visitors: "Website visitor companies" })[k] || k}</label>
          ))}
          <label className="text-xs text-muted-foreground">Crustdata credit cap per run<Input type="number" className={inputCls} value={cfg.credit_cap} onChange={(e) => setCfg({ ...cfg, credit_cap: Number(e.target.value) })} /></label>
          <label className="text-xs text-muted-foreground">Deep dives per run<Input type="number" className={inputCls} value={cfg.research_per_run} onChange={(e) => setCfg({ ...cfg, research_per_run: Number(e.target.value) })} /></label>
          <label className="text-xs text-muted-foreground" title="How many promising accounts Radar goes and researches on its own each day, to find what is still unknown.">Accounts looked into per run<Input type="number" min={0} max={200} className={inputCls} value={cfg.investigate_per_run ?? 30} onChange={(e) => setCfg({ ...cfg, investigate_per_run: Number(e.target.value) })} /></label>
          <label className="text-xs text-muted-foreground">Re-research after (days)<Input type="number" className={inputCls} value={cfg.refresh_days} onChange={(e) => setCfg({ ...cfg, refresh_days: Number(e.target.value) })} /></label>
          <label className="text-xs text-muted-foreground">Min. employees (job sources)<Input type="number" className={inputCls} value={cfg.min_employees} onChange={(e) => setCfg({ ...cfg, min_employees: Number(e.target.value) })} /></label>
          <label className="text-xs text-muted-foreground">Mid-market from (employees)<Input type="number" className={inputCls} value={cfg.segments?.mid_market_min ?? 200} onChange={(e) => setCfg({ ...cfg, segments: { ...cfg.segments, mid_market_min: Number(e.target.value) } })} /></label>
          <label className="text-xs text-muted-foreground">Enterprise from (employees)<Input type="number" className={inputCls} value={cfg.segments?.enterprise_min ?? 1000} onChange={(e) => setCfg({ ...cfg, segments: { ...cfg.segments, enterprise_min: Number(e.target.value) } })} /></label>
          <label className="text-xs text-muted-foreground">Accounts sized per run<Input type="number" className={inputCls} value={cfg.enrich_per_run ?? 40} onChange={(e) => setCfg({ ...cfg, enrich_per_run: Number(e.target.value) })} /></label>
          <label className="text-xs text-muted-foreground" title="Company facts found by web search are saved on their own only from this confidence. Anything lower is kept as a suggestion to check.">Save web facts from (% sure)<Input type="number" min={60} max={99} className={inputCls} value={Math.round((cfg.enrich_confidence ?? 0.8) * 100)} onChange={(e) => setCfg({ ...cfg, enrich_confidence: Number(e.target.value) / 100 })} /></label>
          <label className="text-xs text-muted-foreground">ATS X-ray phrases per run<Input type="number" className={inputCls} value={cfg.xray_terms_per_run ?? 5} onChange={(e) => setCfg({ ...cfg, xray_terms_per_run: Number(e.target.value) })} /></label>
          <div className="flex flex-wrap items-center gap-3 text-sm sm:col-span-2">
            <span className="text-xs text-muted-foreground">Deep dives first for</span>
            {[["enterprise", "Enterprise"], ["mid_market", "Mid-market"], ["smb", "Small business"]].map(([k, label]) => (
              <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={(cfg.target_segments || []).includes(k)} onChange={(e) => setCfg({ ...cfg, target_segments: e.target.checked ? [...(cfg.target_segments || []), k] : (cfg.target_segments || []).filter((x) => x !== k) })} /> {label}</label>
            ))}
          </div>
          <label className="text-xs text-muted-foreground sm:col-span-2">Extra job-search phrases, comma separated<Input className={inputCls} value={(cfg.job_terms || []).join(", ")} onChange={(e) => setCfg({ ...cfg, job_terms: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} placeholder="records retention, SAP decommissioning" /></label>
          <label className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-4">Extra news feeds to read, one per line<Textarea rows={2} className={inputCls} value={(cfg.news_feeds || []).join("\n")} onChange={(e) => setCfg({ ...cfg, news_feeds: e.target.value.split("\n").map((x) => x.trim()) })} placeholder="https://www.example.com/feed" /></label>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={!!cfg.reps_see_own_only} onChange={(e) => setCfg({ ...cfg, reps_see_own_only: e.target.checked })} /> Sales users see only their own accounts</label>
        </div>
        <div className="mt-4 flex justify-end"><Button size="sm" onClick={saveSources} disabled={busy === "sources"}>{busy === "sources" ? <Loader2 className="animate-spin" /> : <Check />} Save sources</Button></div>
      </Panel>

      <OpenerStylePanel />

      <Panel title="Territories" sub="Named account first, then US state (California splits by ZIP), then country, then the region owner." className="lg:col-span-2">
        <div className="grid gap-4 lg:grid-cols-3">
          <div><p className="mb-1 text-xs text-muted-foreground">Named accounts: <code>name contains -&gt; Rep</code></p>{area("named", 12)}</div>
          <div><p className="mb-1 text-xs text-muted-foreground">US states: <code>TX -&gt; Rep</code></p>{area("states", 12)}</div>
          <div className="space-y-3">
            <div><p className="mb-1 text-xs text-muted-foreground">Region owners: <code>Europe &amp; UK -&gt; Rep</code></p>{area("owners", 5)}</div>
            <div><p className="mb-1 text-xs text-muted-foreground">Country overrides: <code>Germany -&gt; Rep</code></p>{area("countries", 6, "France -> Pat Rep")}</div>
          </div>
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2"><p className="mb-1 text-xs text-muted-foreground">Rep emails: <code>Rep Name = email</code>. Reps whose name matches someone in Settings → Team are linked automatically.</p>{area("emails", 4, "Pat Rep = pat.rep@example.com")}</div>
          <div className="space-y-2 text-xs text-muted-foreground">
            <p>California split</p>
            <div className="grid grid-cols-3 gap-2">
              <Input className={inputCls} type="number" value={terr.ca_split?.zip || 93600} onChange={(e) => setTerr({ ...terr, ca_split: { ...terr.ca_split, zip: Number(e.target.value) } })} aria-label="California split ZIP" />
              <Input className={inputCls} value={terr.ca_split?.north || ""} onChange={(e) => setTerr({ ...terr, ca_split: { ...terr.ca_split, north: e.target.value } })} aria-label="North rep" placeholder="North rep" />
              <Input className={inputCls} value={terr.ca_split?.south || ""} onChange={(e) => setTerr({ ...terr, ca_split: { ...terr.ca_split, south: e.target.value } })} aria-label="South rep" placeholder="South rep" />
            </div>
            <p>ZIPs at or above the split go north.</p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-line/10 pt-4">
          <div className="flex flex-wrap items-end gap-2">
            <Input className={inputCls} placeholder="Company" value={preview.company} onChange={(e) => setPreview({ ...preview, company: e.target.value })} />
            <Input className={inputCls} placeholder="Country" value={preview.country} onChange={(e) => setPreview({ ...preview, country: e.target.value })} />
            <Input className={inputCls} placeholder="City, ST or ZIP" value={preview.location} onChange={(e) => setPreview({ ...preview, location: e.target.value })} />
            <Button size="sm" variant="outline" onClick={() => previewRouting(preview).then(setRoute).catch((e) => toast.error(formatApiError(e)))}><Route /> Who gets it?</Button>
            {route && <span className="text-sm">{route.rep || "nobody"} <span className="text-muted-foreground">({route.territory}, {route.basis}{route.owner ? `, ${route.owner}` : ", no email linked"})</span></span>}
          </div>
          <Button size="sm" onClick={saveTerr} disabled={busy === "terr"}>{busy === "terr" ? <Loader2 className="animate-spin" /> : <Check />} Save territories</Button>
        </div>
      </Panel>
    </div>
  );
}

// Which live data sources are switched on, and what each one adds. Keys are set on the server (/opt/solix/app.env).
const LIVE = [
  ["web_search", "Web research", "any web-search key (FIRECRAWL_API_KEY, TAVILY_API_KEY, SERPER_API_KEY, BRAVE_API_KEY…)", "Searches the web and reads leadership pages in full; deep dives cite them, Find people names leaders from them and the ATS X-ray finds new job boards. Up to ten search providers take over from each other. Repeat searches within a day cost nothing."],
  ["ai_model", "AI model", "any model key (GEMINI_API_KEY, GROQ_API_KEY… free) or OPENAI_API_KEY", "Writes deep dives, persona openers and reads replies. On free tiers, names, emails, phone numbers and profile links are removed before anything is sent, and leadership pages never leave the server. Without a model, briefs are rules-based."],
  ["hunter", "Work emails", "HUNTER_API_KEY", "Decision makers with work emails and the company's email pattern; Find email asks Hunter first."],
  ["contacts", "More contact sources", "TOMBA_KEY, SNOV_CLIENT_ID, PDL_API_KEY, APOLLO_API_KEY or COMPANIES_HOUSE_API_KEY", "People who work at the account now, merged with Hunter and public LinkedIn profiles; finders take over when Hunter's searches run out."],
  ["crustdata", "Job index", "CRUSTDATA_API_KEY", "The Leads Radar's main job-posting source (paid credits). Without it, only the job boards you list are read."],
];

function LiveSources({ live }) {
  if (!live) return null;
  return (
    <div className="rounded-2xl border border-line/10 bg-card p-5 lg:col-span-2" data-testid="live-sources">
      <p className="font-medium">Live sources</p>
      <p className="text-xs text-muted-foreground">Everything the Radar shows comes from these. Nothing is made up: people are kept only if a source names them.</p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {LIVE.map(([k, label, env, what]) => (
          <li key={k} className="rounded-xl border border-line/10 p-3 text-xs">
            <p className="flex items-center gap-2 text-sm font-medium"><span className={live[k] ? "h-2 w-2 rounded-full bg-emerald-400" : "h-2 w-2 rounded-full bg-line/30"} />{label}<span className="text-xs font-normal text-muted-foreground">{live[k] ? (k === "web_search" && live.chains?.web_search ? `on · ${live.chains.web_search} provider${live.chains.web_search === 1 ? "" : "s"}`
              : k === "ai_model" && live.ai_mode ? `on · ${live.ai_mode.mode === "redacted" ? "free, personal data removed" : "cleared for personal data"} · ${live.ai_mode.providers.join(", ")}` : "on")
              : k === "ai_model" && live.ai_mode?.detail && live.ai_mode.detail !== "No model configured" ? `off · ${live.ai_mode.detail}` : `off · set ${env}`}</span></p>
            <p className="mt-1 text-muted-foreground">{what}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
