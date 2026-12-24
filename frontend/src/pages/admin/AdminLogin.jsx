import { useEffect, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Fingerprint, KeyRound, Loader2, MailCheck, ShieldCheck } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { EASE } from "@/components/admin/motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LEAVE, SignInFrame } from "@/components/admin/SignInFrame";
import { useMarkHubChrome } from "@/components/admin/MarkHubBrand";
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
  const [leaving, setLeaving] = useState(false);
  const reduce = useReducedMotion();
  const [mode, setMode] = useState("password");  // password | code | newpw | secure | forgot | sent
  const [changeToken, setChangeToken] = useState("");
  const [pw, setPw] = useState({ one: "", two: "" });
  const [captcha, setCaptcha] = useState(null);   // the solved check
  const [checking, setChecking] = useState(false);
  const [mfaToken, setMfaToken] = useState("");
  const [code, setCode] = useState("");
  useEffect(() => { api.get("/", { noRetry: true }).catch(() => {}); }, []); // wake the API early
  useMarkHubChrome();

  // Signed in already: straight to MarkHub. Signing in right now: the screen opens first (go), and the passkey offer
  // after a first password stays up until the person answers it.
  if (user && !busy && !leaving && mode !== "secure") return <Navigate to={location.state?.from || "/admin"} replace />;

  const go = () => {
    const open = () => navigate(location.state?.from || "/admin", { replace: true });
    if (reduce) { open(); return; }
    setLeaving(true);
    try { sessionStorage.setItem("markhub_enter", "1"); } catch { /* private mode: it opens without the entrance */ }
    setTimeout(open, LEAVE * 1000);
  };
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

  const cls = "h-11 text-[15px]";
  const label = "text-sm font-normal text-foreground";
  const quiet = "inline-flex min-h-[36px] items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground";

  return (
    <SignInFrame leaving={leaving} testId="admin-login-page">
          <h1 className="font-display text-[28px] leading-9">{TITLE[mode] || TITLE.password}</h1>
          {(mode === "password" || mode === "code") && <p className="mt-1 text-[15px] text-muted-foreground">Restricted to Solix administrators.</p>}
          <motion.div key={mode} initial={reduce ? false : { opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.35, ease: EASE }}>
          {mode === "password" && (
          <form onSubmit={onSubmit} className="mt-8 space-y-5" data-testid="admin-login-form">
            <div className="space-y-2">
              <Label htmlFor="admin-email" className={label}>Email</Label>
              <Input id="admin-email" type="email" autoComplete="username webauthn" value={email} onChange={(e) => setEmail(e.target.value)} className={cls} data-testid="admin-email-input" required />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="admin-password" className={label}>Password</Label>
                <button type="button" onClick={() => { setError(""); setMode("forgot"); }} className="text-sm text-primary-ink underline-offset-4 hover:underline" data-testid="admin-forgot-link">Forgot password?</button>
              </div>
              <Input id="admin-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={cls} data-testid="admin-password-input" required />
            </div>
            {error && <LoginError text={error} />}
            <Button type="submit" size="lg" className="h-11 w-full" disabled={busy} data-testid="admin-login-submit">
              {busy ? <Loader2 className="animate-spin" /> : <>Sign in <ArrowRight /></>}
            </Button>
            {passkeysSupported() && (
              <>
                <div className="flex items-center gap-3 text-sm text-muted-foreground"><span className="h-px flex-1 bg-line/10" /> or <span className="h-px flex-1 bg-line/10" /></div>
                <Button type="button" variant="outline" size="lg" className="h-11 w-full" onClick={onPasskey} disabled={busy} data-testid="admin-passkey-login">
                  <Fingerprint /> Sign in with a passkey
                </Button>
              </>
            )}
          </form>
          )}
          {mode === "code" && (
            <form onSubmit={onCode} className="mt-6 space-y-5" data-testid="admin-code-form">
              <p className="flex items-start gap-2 text-sm text-muted-foreground"><KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[var(--t-green)]" /> Enter the 6-digit code from your authenticator app, or one of your recovery codes.</p>
              <Input autoFocus inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123 456" className={cls + " text-center text-lg tabular-nums"} data-testid="admin-code-input" required />
              {error && <LoginError text={error} />}
              <Button type="submit" size="lg" className="h-11 w-full" disabled={busy || code.trim().length < 6} data-testid="admin-code-submit">
                {busy ? <Loader2 className="animate-spin" /> : <>Verify <ArrowRight /></>}
              </Button>
              <button type="button" onClick={back} className={quiet}><ArrowLeft className="h-3 w-3" /> Back</button>
            </form>
          )}
          {mode === "newpw" && (
            <form onSubmit={onNewPassword} className="mt-6 space-y-5" data-testid="admin-newpw-form">
              <p className="flex items-start gap-2 text-sm text-muted-foreground"><KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[var(--t-green)]" /> Welcome. The password you were given works only once: choose your own now. Your browser or password manager can save it.</p>
              {/* For password managers: the account this new password belongs to. */}
              <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
              <div className="space-y-2">
                <Label htmlFor="np1" className={label}>New password</Label>
                <Input id="np1" type="password" autoComplete="new-password" value={pw.one} onChange={(e) => setPw({ ...pw, one: e.target.value })} className={cls} required autoFocus data-testid="admin-newpw-1" />
                <p className={`text-sm ${strong ? "text-[var(--t-green)]" : "text-muted-foreground"}`}>At least 10 characters, with letters and numbers.</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="np2" className={label}>Type it again</Label>
                <Input id="np2" type="password" autoComplete="new-password" value={pw.two} onChange={(e) => setPw({ ...pw, two: e.target.value })} className={cls} required data-testid="admin-newpw-2" />
                {pw.two && pw.one !== pw.two && <p className="text-sm text-red-300">The two passwords don't match yet.</p>}
              </div>
              <button type="button" onClick={runCheck} className="flex w-full items-center gap-3 rounded-lg border border-line/20 bg-card px-4 py-3 text-left" aria-pressed={!!captcha} data-testid="admin-captcha">
                <span className={`grid h-5 w-5 place-items-center rounded border ${captcha ? "border-[var(--t-green)]" : "border-line/30"}`}>
                  {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : captcha ? <ShieldCheck className="h-3.5 w-3.5 text-[var(--t-green)]" /> : null}
                </span>
                {captcha ? "Verified: you're not a robot" : checking ? "Checking…" : "I'm not a robot"}
              </button>
              {error && <LoginError text={error} />}
              <Button type="submit" size="lg" className="h-11 w-full" disabled={busy || !strong || pw.one !== pw.two || !captcha} data-testid="admin-newpw-submit">
                {busy ? <Loader2 className="animate-spin" /> : <>Save my password <ArrowRight /></>}
              </Button>
            </form>
          )}
          {mode === "secure" && (
            <div className="mt-6 space-y-5" data-testid="admin-secure-step">
              <p className="flex items-start gap-2 text-sm"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--t-green)]" /> Your password is saved. Make signing in easier and safer: add a passkey, and next time use your fingerprint, face or PIN instead of typing a password.</p>
              {error && <LoginError text={error} />}
              <Button size="lg" className="h-11 w-full" onClick={addPasskeyNow} disabled={busy} data-testid="admin-secure-passkey">
                {busy ? <Loader2 className="animate-spin" /> : <><Fingerprint /> Add a passkey</>}
              </Button>
              <Button size="lg" variant="ghost" className="h-11 w-full" onClick={go}>Later: go to MarkHub</Button>
              <p className="text-sm text-muted-foreground">You can also add passkeys and an authenticator app any time in Settings › Sign-in &amp; security.</p>
            </div>
          )}
          {mode === "forgot" && (
            <form onSubmit={onForgot} className="mt-6 space-y-5" data-testid="admin-forgot-form">
              <p className="text-sm text-muted-foreground">Enter your work email. We'll email you a link to set a new password. If email isn't available, your MarkHub admin is asked to check it's you and give you a new password.</p>
              <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@solix.com" className={cls} data-testid="admin-forgot-email" required />
              {error && <LoginError text={error} />}
              <Button type="submit" size="lg" className="h-11 w-full" disabled={busy} data-testid="admin-forgot-submit">
                {busy ? <Loader2 className="animate-spin" /> : <>Email me a reset link <ArrowRight /></>}
              </Button>
              <button type="button" onClick={back} className={quiet}><ArrowLeft className="h-3 w-3" /> Back to sign in</button>
            </form>
          )}
          {mode === "sent" && (
            <div className="mt-6 space-y-5" data-testid="admin-forgot-sent">
              <p className="flex items-start gap-2 text-sm"><MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--t-green)]" /> If {email || "that email"} belongs to a MarkHub account, a reset link is on its way (check spam too), or your admin will contact you to check it's you and give you a new password.</p>
              <button type="button" onClick={back} className={quiet}><ArrowLeft className="h-3 w-3" /> Back to sign in</button>
            </div>
          )}
          </motion.div>
    </SignInFrame>
  );
}

const TITLE = { password: "Sign in to the command centre", code: "Enter your code", newpw: "Choose your password", secure: "Add a passkey", forgot: "Forgot your password", sent: "Check your email" };

const LoginError = ({ text }) => (
  <motion.p role="alert" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: EASE }} className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300" data-testid="admin-login-error">{text}</motion.p>
);
