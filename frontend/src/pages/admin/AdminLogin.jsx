import { useEffect, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Fingerprint, KeyRound, Loader2, MailCheck, ShieldCheck } from "lucide-react";
import { motion } from "framer-motion";
import { EASE, LiveDot } from "@/components/admin/motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MarkHubLockup, useMarkHubChrome } from "@/components/admin/MarkHubBrand";
import { useAdmin } from "@/components/admin/AdminAuth";
import {
  adminLoginSecondStep, fetchCaptcha, formatApiError, loginNewPassword, passkeyLoginOptions, passkeyLoginVerify, passkeyRegisterOptions,
  passkeyRegisterVerify, requestPasswordReset,
} from "@/lib/adminApi";
import { createPasskey, getPasskey, passkeyCancelled, passkeysSupported, solveCaptcha } from "@/lib/passkey";
import { api } from "@/lib/api";

export default function AdminLogin() {
  const { user, login, start } = useAdmin();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState("password");  // password | code | newpw | secure | forgot | sent
  const [changeToken, setChangeToken] = useState("");
  const [pw, setPw] = useState({ one: "", two: "" });
  const [captcha, setCaptcha] = useState(null);   // the solved check
  const [checking, setChecking] = useState(false);
  const [mfaToken, setMfaToken] = useState("");
  const [code, setCode] = useState("");
  useEffect(() => { api.get("/", { noRetry: true }).catch(() => {}); }, []); // wake the API early
  useMarkHubChrome();

  if (user) return <Navigate to={location.state?.from || "/admin"} replace />;

  const go = () => navigate(location.state?.from || "/admin", { replace: true });
  const attempt = async (fn) => {
    setError("");
    setBusy(true);
    try { await fn(); } catch (err) { if (!passkeyCancelled(err)) setError(formatApiError(err)); } finally { setBusy(false); }
  };
  const onSubmit = (e) => {
    e.preventDefault();
    attempt(async () => {
      const r = await login(email.trim(), password);
      if (r?.password_change_required) { setChangeToken(r.change_token); setPw({ one: "", two: "" }); setCaptcha(null); setPassword(""); setMode("newpw"); return; }
      if (r?.mfa_required) { setMfaToken(r.mfa_token); setCode(""); setPassword(""); setMode("code"); return; }
      if (r?.passkey_required) { setPassword(""); setError("Your account signs in with a passkey. Choose \"Sign in with a passkey\" below."); return; }
      go();
    });
  };
  const onCode = (e) => {
    e.preventDefault();
    attempt(async () => {
      try {
        start(await adminLoginSecondStep(mfaToken, code.trim()));
        go();
      } catch (err) {
        if (/sign in again|too long/i.test(formatApiError(err))) setMode("password");
        throw err;
      }
    });
  };
  const onPasskey = () => attempt(async () => {
    const { challenge_id, options } = await passkeyLoginOptions();
    start(await passkeyLoginVerify(challenge_id, await getPasskey(options)));
    go();
  });
  const onForgot = (e) => {
    e.preventDefault();
    attempt(async () => { await requestPasswordReset(email.trim()); setMode("sent"); });
  };
  const back = () => { setError(""); setMode("password"); };
  const strong = pw.one.length >= 10 && /[a-z]/i.test(pw.one) && /\d/.test(pw.one);
  const runCheck = async () => {
    if (captcha || checking) return;
    setChecking(true);
    setError("");
    try { setCaptcha(await solveCaptcha(await fetchCaptcha())); } catch (err) { setError(formatApiError(err)); } finally { setChecking(false); }
  };
  const onNewPassword = (e) => {
    e.preventDefault();
    if (pw.one !== pw.two) { setError("The two passwords don't match."); return; }
    attempt(async () => {
      try {
        const r = await loginNewPassword({ change_token: changeToken, password: pw.one, password_again: pw.two, captcha });
        if (r.mfa_required) { setMfaToken(r.mfa_token); setCode(""); setMode("code"); return; }
        start(r);
        setMode(passkeysSupported() ? "secure" : "done");
        if (!passkeysSupported()) go();
      } catch (err) {
        setCaptcha(null);  // each check is used once
        if (/sign in again|too long/i.test(formatApiError(err))) setMode("password");
        throw err;
      }
    });
  };
  const addPasskeyNow = () => attempt(async () => {
    const { challenge_id, options } = await passkeyRegisterOptions();
    await passkeyRegisterVerify(challenge_id, await createPasskey(options), "This device");
    go();
  });

  const cls = "h-11 rounded-xl border-line/15 bg-background/60 px-4 focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-0";

  const rise = (i) => ({ initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.6, ease: EASE, delay: 0.08 * i } });

  return (
    <div className="relative grid min-h-screen place-items-center overflow-hidden px-4 text-foreground" data-testid="admin-login-page">
      <motion.div className="relative w-full max-w-md" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.7, ease: EASE }}>
        <motion.div className="mb-8 flex items-center justify-between" {...rise(0)}>
          <MarkHubLockup />
          <span className="inline-flex items-center gap-2 rounded-full border border-line/10 bg-line/[0.04] px-3 py-1 font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground"><ShieldCheck className="h-3.5 w-3.5 text-teal" /> Admin</span>
        </motion.div>
        <div className="spot admin-glass relative overflow-hidden rounded-3xl p-8 sm:p-10">
          <span className="pointer-events-none absolute -right-24 -top-24 h-56 w-56 rounded-full bg-primary/25 blur-3xl" aria-hidden="true" />
          <motion.p className="relative mb-4 inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground" {...rise(1)}><LiveDot /> Leads, Radar and outbound, live</motion.p>
          <motion.h1 className="relative font-display text-3xl font-medium tracking-tight sm:text-4xl" {...rise(2)}>
            Sign in to the <span className="bg-gradient-to-r from-[#38bdf8] via-[var(--s1)] to-[#ee2424] bg-clip-text text-transparent">command centre</span>.
          </motion.h1>
          <motion.p className="relative mt-2 text-sm text-muted-foreground" {...rise(3)}>Restricted to Solix administrators.</motion.p>
          {mode === "password" && (
          <motion.form onSubmit={onSubmit} className="relative mt-8 space-y-5" data-testid="admin-login-form" {...rise(4)}>
            <div className="space-y-2">
              <Label htmlFor="admin-email" className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">Email</Label>
              <Input id="admin-email" type="email" autoComplete="username webauthn" value={email} onChange={(e) => setEmail(e.target.value)} className={cls} data-testid="admin-email-input" required />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="admin-password" className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">Password</Label>
                <button type="button" onClick={() => { setError(""); setMode("forgot"); }} className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" data-testid="admin-forgot-link">Forgot password?</button>
              </div>
              <Input id="admin-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={cls} data-testid="admin-password-input" required />
            </div>
            {error && <LoginError text={error} />}
            <Button type="submit" size="lg" className="btn-sheen w-full rounded-full shadow-[0_12px_40px_-12px_rgba(238,36,36,0.8)]" disabled={busy} data-testid="admin-login-submit">
              {busy ? <Loader2 className="animate-spin" /> : <>Sign in <ArrowRight /></>}
            </Button>
            {passkeysSupported() && (
              <>
                <div className="flex items-center gap-3 text-[11px] uppercase tracking-[0.14em] text-muted-foreground"><span className="h-px flex-1 bg-line/10" /> or <span className="h-px flex-1 bg-line/10" /></div>
                <Button type="button" variant="outline" size="lg" className="w-full rounded-full" onClick={onPasskey} disabled={busy} data-testid="admin-passkey-login">
                  <Fingerprint /> Sign in with a passkey
                </Button>
              </>
            )}
          </motion.form>
          )}
          {mode === "code" && (
            <form onSubmit={onCode} className="relative mt-8 space-y-5" data-testid="admin-code-form">
              <p className="flex items-start gap-2 text-sm text-muted-foreground"><KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-teal" /> Enter the 6-digit code from your authenticator app, or one of your recovery codes.</p>
              <Input autoFocus inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123 456" className={cls + " text-center font-mono text-lg tracking-[0.3em]"} data-testid="admin-code-input" required />
              {error && <LoginError text={error} />}
              <Button type="submit" size="lg" className="w-full rounded-full" disabled={busy || code.trim().length < 6} data-testid="admin-code-submit">
                {busy ? <Loader2 className="animate-spin" /> : <>Verify <ArrowRight /></>}
              </Button>
              <button type="button" onClick={back} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3 w-3" /> Back</button>
            </form>
          )}
          {mode === "newpw" && (
            <form onSubmit={onNewPassword} className="relative mt-8 space-y-5" data-testid="admin-newpw-form">
              <p className="flex items-start gap-2 text-sm text-muted-foreground"><KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-teal" /> Welcome. The password you were given works only once: choose your own now. Your browser or password manager can save it.</p>
              {/* For password managers: the account this new password belongs to. */}
              <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
              <div className="space-y-2">
                <Label htmlFor="np1" className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">New password</Label>
                <Input id="np1" type="password" autoComplete="new-password" value={pw.one} onChange={(e) => setPw({ ...pw, one: e.target.value })} className={cls} required autoFocus data-testid="admin-newpw-1" />
                <p className={`text-xs ${strong ? "text-teal" : "text-muted-foreground"}`}>At least 10 characters, with letters and numbers.</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="np2" className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">Type it again</Label>
                <Input id="np2" type="password" autoComplete="new-password" value={pw.two} onChange={(e) => setPw({ ...pw, two: e.target.value })} className={cls} required data-testid="admin-newpw-2" />
                {pw.two && pw.one !== pw.two && <p className="text-xs text-red-300">The two passwords don't match yet.</p>}
              </div>
              <button type="button" onClick={runCheck} className="flex w-full items-center gap-3 rounded-xl border border-line/15 bg-background/60 px-4 py-3 text-left text-sm" aria-pressed={!!captcha} data-testid="admin-captcha">
                <span className={`grid h-5 w-5 place-items-center rounded border ${captcha ? "border-teal bg-teal/20" : "border-line/30"}`}>
                  {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : captcha ? <ShieldCheck className="h-3.5 w-3.5 text-teal" /> : null}
                </span>
                {captcha ? "Verified: you're not a robot" : checking ? "Checking…" : "I'm not a robot"}
              </button>
              {error && <LoginError text={error} />}
              <Button type="submit" size="lg" className="w-full rounded-full" disabled={busy || !strong || pw.one !== pw.two || !captcha} data-testid="admin-newpw-submit">
                {busy ? <Loader2 className="animate-spin" /> : <>Save my password <ArrowRight /></>}
              </Button>
            </form>
          )}
          {mode === "secure" && (
            <div className="relative mt-8 space-y-5" data-testid="admin-secure-step">
              <p className="flex items-start gap-2 text-sm"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal" /> Your password is saved. Make signing in easier and safer: add a passkey, and next time use your fingerprint, face or PIN instead of typing a password.</p>
              {error && <LoginError text={error} />}
              <Button size="lg" className="w-full rounded-full" onClick={addPasskeyNow} disabled={busy} data-testid="admin-secure-passkey">
                {busy ? <Loader2 className="animate-spin" /> : <><Fingerprint /> Add a passkey</>}
              </Button>
              <Button size="lg" variant="ghost" className="w-full rounded-full" onClick={go}>Later: go to MarkHub</Button>
              <p className="text-xs text-muted-foreground">You can also add passkeys and an authenticator app any time in Settings › Sign-in &amp; security.</p>
            </div>
          )}
          {mode === "forgot" && (
            <form onSubmit={onForgot} className="relative mt-8 space-y-5" data-testid="admin-forgot-form">
              <p className="text-sm text-muted-foreground">Enter your work email. We'll email you a link to set a new password. If email isn't available, your MarkHub admin is asked to check it's you and give you a new password.</p>
              <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@solix.com" className={cls} data-testid="admin-forgot-email" required />
              {error && <LoginError text={error} />}
              <Button type="submit" size="lg" className="w-full rounded-full" disabled={busy} data-testid="admin-forgot-submit">
                {busy ? <Loader2 className="animate-spin" /> : <>Email me a reset link <ArrowRight /></>}
              </Button>
              <button type="button" onClick={back} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3 w-3" /> Back to sign in</button>
            </form>
          )}
          {mode === "sent" && (
            <div className="relative mt-8 space-y-5" data-testid="admin-forgot-sent">
              <p className="flex items-start gap-2 text-sm"><MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal" /> If {email || "that email"} belongs to a MarkHub account, a reset link is on its way (check spam too), or your admin will contact you to check it's you and give you a new password.</p>
              <button type="button" onClick={back} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3 w-3" /> Back to sign in</button>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}

const LoginError = ({ text }) => (
  <motion.p initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: [0, -6, 6, -3, 3, 0] }} transition={{ duration: 0.45 }} className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300" data-testid="admin-login-error">{text}</motion.p>
);
