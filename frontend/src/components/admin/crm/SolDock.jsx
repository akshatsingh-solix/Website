// Sol, always one click away: a launcher at the bottom right of every MarkHub screen that opens a chat panel.
// The conversation stays while people move between screens. Sol knows the screen and the record in view, and offers
// questions that fit it. Cmd/Ctrl+J toggles the panel; Esc closes it; other screens open it with the
// "solix:sol-open" event (detail: { text } asks straight away).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Maximize2, MessageSquarePlus, Minus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAdmin } from "@/components/admin/AdminAuth";
import { canAccess } from "@/components/admin/kit";
import { SolChat, focusFromPath } from "@/components/admin/crm/SolChat";

const SEEN_KEY = "solix_sol_greeted";
const SPRING = { type: "spring", stiffness: 420, damping: 34, mass: 0.8 };

/** Questions that fit where the person is. */
export const suggestionsFor = (path, focus) => {
  if (focus?.obj === "deal") return ["Summarise this deal and what happens next", "What could stop this deal from closing?", "Draft a follow-up note for this deal"];
  if (focus?.obj === "company") return ["Summarise this account", "Which open deals does this account have?", "Who are our contacts here and when did we last talk?"];
  if (focus?.obj === "organization") return ["Summarise this company across its geographies", "Where are we winning and losing in this company?"];
  if (focus?.obj === "contact") return ["What deals is this person on?", "When did we last talk to this person?"];
  if (path.startsWith("/admin/crm/pipeline")) return ["Which deals are stuck in their stage?", "What is closing this month?", "Show the weighted pipeline by stage"];
  if (path.startsWith("/admin/crm/reports") || path.startsWith("/admin/crm/compare")) return ["Compare Q4 vs Q3 bookings by product line", "Create a report of open Archiving deals in EMEA over $100k"];
  if (path.startsWith("/admin/crm/data")) return ["How complete and well linked is our CRM data?", "Which deals still need an account?"];
  if (path.startsWith("/admin/crm/accounts")) return ["Which accounts have the most open pipeline?", "Which customers are up for renewal this quarter?"];
  if (path.startsWith("/admin/crm/contacts")) return ["Who are the decision makers on our biggest open deals?"];
  if (path.startsWith("/admin/crm/tasks") || path.startsWith("/admin/crm/activity")) return ["What should I do first today?", "Which deals have gone quiet?"];
  if (path.startsWith("/admin/crm")) return ["What should I focus on this week?", "Who is behind quota?", "Which deals slipped this month and why?"];
  if (path.startsWith("/admin/outbound")) return ["How do I approve drafted openers?", "Where do I see replies waiting on a person?"];
  if (path.startsWith("/admin/radar")) return ["How do I review a deep dive?", "Which open deals do we have with accounts in Radar?"];
  if (path.startsWith("/admin/leads")) return ["How do I hand a lead to sales?", "Which deals came from marketing this quarter?"];
  return ["What needs my attention today?", "How is the quarter tracking against quota?", "Where do I find the forecast?"];
};

/** The Sol mark: a soft orb with a slow-turning rim. */
const Orb = ({ size = 40, busy }) => (
  <span className="relative grid shrink-0 place-items-center rounded-full" style={{ width: size, height: size }} aria-hidden="true">
    <span className={cn("absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,#0088cf,#14b8a6,#8b7cf6,#ee2424,#0088cf)]", busy ? "animate-[spin_1.6s_linear_infinite]" : "animate-[spin_9s_linear_infinite]")} />
    <span className="absolute inset-[2px] rounded-full bg-[radial-gradient(120%_120%_at_30%_20%,#1c2b45,#0b1220_70%)]" />
    <span className="absolute inset-[30%] rounded-full bg-[radial-gradient(circle_at_40%_35%,#ffffff,#9fe8ff_45%,#0088cf_100%)] opacity-90 blur-[0.5px]" />
  </span>
);

export const SolDock = ({ pageTitle }) => {
  const { user } = useAdmin();
  const location = useLocation();
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [unread, setUnread] = useState(false);
  const [greet, setGreet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [prompt, setPrompt] = useState(null);
  const [chatKey, setChatKey] = useState(0);
  const inputRef = useRef(null);
  const openRef = useRef(open);
  openRef.current = open;

  const allowed = canAccess(user, "crm");
  const onFullPage = location.pathname.startsWith("/admin/crm/copilot");
  const focus = useMemo(() => focusFromPath(location.pathname), [location.pathname]);
  const page = useMemo(() => ({ path: location.pathname, title: pageTitle || "" }), [location.pathname, pageTitle]);
  const suggestions = useMemo(() => suggestionsFor(location.pathname, focus), [location.pathname, focus]);

  const show = useCallback((text) => {
    setMounted(true);
    setOpen(true);
    setGreet(false);
    setUnread(false);
    try { sessionStorage.setItem(SEEN_KEY, "1"); } catch { /* private mode */ }
    if (text) setPrompt({ text, at: Date.now() });
    else setTimeout(() => inputRef.current?.focus(), 160);
  }, []);

  useEffect(() => {
    if (!allowed) return undefined;
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "j") {
        e.preventDefault();
        if (onFullPage) document.querySelector("[data-testid=sol-input]")?.focus();
        else if (openRef.current) setOpen(false);
        else show();
      } else if (e.key === "Escape" && openRef.current) {
        setOpen(false);
      }
    };
    const onOpen = (e) => { if (onFullPage) document.querySelector("[data-testid=sol-input]")?.focus(); else show(e.detail?.text); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("solix:sol-open", onOpen);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("solix:sol-open", onOpen); };
  }, [allowed, onFullPage, show]);

  // A short hello once a session, so people know Sol is there.
  useEffect(() => {
    if (!allowed || onFullPage) return undefined;
    let seen = false;
    try { seen = sessionStorage.getItem(SEEN_KEY) === "1"; } catch { /* private mode */ }
    if (seen) return undefined;
    const t1 = setTimeout(() => setGreet(true), 2200);
    const t2 = setTimeout(() => setGreet(false), 14000);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [allowed, onFullPage]);
  useEffect(() => { if (onFullPage) setOpen(false); }, [onFullPage]);

  if (!allowed || onFullPage) return null;
  const first = (user?.name || "").split(" ")[0];

  return (
    <div className="pointer-events-none fixed inset-0 z-50" data-testid="sol-dock">
      {/* The panel stays mounted once opened, so the conversation survives moving between screens. */}
      {mounted && (
        <motion.section
          role="dialog" aria-label="Sol" aria-hidden={!open}
          initial={false}
          animate={open ? { opacity: 1, scale: 1, y: 0, pointerEvents: "auto" } : { opacity: 0, scale: reduce ? 1 : 0.94, y: reduce ? 0 : 16, pointerEvents: "none" }}
          transition={reduce ? { duration: 0.12 } : SPRING}
          style={{ transformOrigin: "bottom right", visibility: open ? "visible" : "hidden" }}
          className="sol-dock-panel absolute bottom-0 right-0 flex h-full w-full flex-col overflow-hidden border-line/10 bg-background/95 shadow-[0_40px_120px_-30px_rgba(2,8,23,0.55)] backdrop-blur-2xl sm:bottom-[92px] sm:right-6 sm:h-[min(700px,calc(100vh-8.5rem))] sm:w-[440px] sm:rounded-[22px] sm:border"
          data-testid="sol-panel"
        >
          <header className="flex items-center gap-3 border-b border-line/[0.07] px-4 py-3">
            <Orb size={30} busy={busy} />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold leading-tight tracking-tight">Sol</p>
              <p className="flex items-center gap-1.5 truncate text-[11.5px] text-muted-foreground">
                <span className="relative inline-flex h-1.5 w-1.5"><span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/60" /><span className="relative h-1.5 w-1.5 rounded-full bg-emerald-400" /></span>
                Live CRM · {pageTitle || "MarkHub"}
              </p>
            </div>
            <button type="button" onClick={() => { setPrompt(null); setChatKey((k) => k + 1); setTimeout(() => inputRef.current?.focus(), 60); }} className="sol-icon-btn" aria-label="New conversation" title="New conversation"><MessageSquarePlus className="h-4 w-4" /></button>
            <Link to="/admin/crm/copilot" onClick={() => setOpen(false)} className="sol-icon-btn" aria-label="Open full page" title="Open full page"><Maximize2 className="h-4 w-4" /></Link>
            <button type="button" onClick={() => setOpen(false)} className="sol-icon-btn" aria-label="Minimise" title="Minimise (Esc)" data-testid="sol-minimise"><Minus className="h-4 w-4" /></button>
          </header>
          <div className="min-h-0 flex-1 px-4 pb-4 pt-3">
            <SolChat key={chatKey} compact dock focus={focus} page={page} inputRef={inputRef} contextSuggestions={suggestions} prompt={prompt}
              onAnswer={() => { setBusy(false); if (!openRef.current) setUnread(true); }} onAsk={() => setBusy(true)} />
          </div>
        </motion.section>
      )}

      {/* The hello bubble. */}
      <AnimatePresence>
        {greet && !open && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.98 }} transition={SPRING}
            className="pointer-events-auto absolute bottom-[96px] right-6 w-[300px] rounded-2xl border border-line/10 bg-background/95 p-4 shadow-[0_24px_70px_-28px_rgba(2,8,23,0.55)] backdrop-blur-xl"
            style={{ transformOrigin: "bottom right" }} data-testid="sol-greeting"
          >
            <button type="button" onClick={() => { setGreet(false); try { sessionStorage.setItem(SEEN_KEY, "1"); } catch { /* */ } }} className="absolute right-2.5 top-2.5 rounded-full p-1 text-muted-foreground hover:text-foreground" aria-label="Dismiss"><X className="h-3.5 w-3.5" /></button>
            <p className="pr-5 text-sm font-medium">Hi{first ? ` ${first}` : ""}, I'm Sol.</p>
            <p className="mt-1 text-[13px] leading-snug text-muted-foreground">Ask me about your deals, accounts and forecast, or where to find anything in MarkHub.</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {suggestions.slice(0, 2).map((s) => (
                <button key={s} type="button" onClick={() => show(s)} className="rounded-full border border-line/10 bg-line/[0.03] px-2.5 py-1 text-left text-xs transition-colors hover:bg-line/[0.07]">{s}</button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* The launcher. */}
      <motion.button
        type="button"
        onClick={() => (open ? setOpen(false) : show())}
        whileHover={reduce ? undefined : { scale: 1.05 }} whileTap={reduce ? undefined : { scale: 0.95 }}
        transition={SPRING}
        className={cn("sol-launcher pointer-events-auto absolute bottom-6 right-6 grid h-14 w-14 place-items-center rounded-full", open && "max-sm:hidden")}
        aria-label={open ? "Minimise Sol" : "Ask Sol (Ctrl+J)"} aria-expanded={open} title={open ? "Minimise Sol" : "Ask Sol · Ctrl+J"}
        data-testid="sol-launcher"
      >
        <AnimatePresence mode="wait" initial={false}>
          {open ? (
            <motion.span key="x" initial={{ rotate: -90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 90, opacity: 0 }} transition={{ duration: 0.18 }}
              className="grid h-14 w-14 place-items-center rounded-full bg-foreground text-background shadow-[0_18px_40px_-12px_rgba(2,8,23,0.55)]">
              <X className="h-5 w-5" />
            </motion.span>
          ) : (
            <motion.span key="orb" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }} transition={{ duration: 0.2 }}
              className="grid place-items-center rounded-full shadow-[0_18px_44px_-10px_rgba(0,136,207,0.55)]">
              <Orb size={56} busy={busy} />
            </motion.span>
          )}
        </AnimatePresence>
        {unread && !open && <span className="absolute right-0.5 top-0.5 h-3 w-3 rounded-full border-2 border-background bg-primary" aria-label="New answer" />}
      </motion.button>
    </div>
  );
};

export default SolDock;
