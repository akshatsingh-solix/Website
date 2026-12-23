// Two-step sign-in being compulsory, and "Confirm it's you" on the riskiest buttons (the server's two_step.py).
//  - ConfirmItsYou: mounted once by the layout. When a risky button's request answers confirm_required, it asks for
//    a passkey or an authenticator code (or the password, for someone with neither yet); the request then runs again.
//  - TwoStepNotice: the countdown banner while two-step isn't set up and its date is coming.
//  - TwoStepWall: after that date, the only thing someone without it can do is set it up.
//  - TwoStepOwnerCard: the owner's switch, admins first and then everyone, each with 7 days' notice.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Fingerprint, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAdmin } from "@/components/admin/AdminAuth";
import { Panel, ROLE_LABELS, fmtDate } from "@/components/admin/kit";
import { SecurityCard } from "@/components/admin/SettingsCards";
import { confirmItsYou, confirmPasskeyOptions, fetchTwoStepPolicy, formatApiError, saveTwoStepPolicy, setConfirmAsk } from "@/lib/adminApi";
import { getPasskey, passkeyCancelled, passkeysSupported } from "@/lib/passkey";

export function ConfirmItsYou() {
  const { user } = useAdmin();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const settle = useRef(null);

  useEffect(() => {
    setConfirmAsk(() => new Promise((resolve) => {
      settle.current = resolve;
      setCode(""); setPassword(""); setError(""); setOpen(true);
    }));
    return () => setConfirmAsk(null);
  }, []);

  const finish = useCallback((result) => {
    setOpen(false);
    settle.current?.(result);
    settle.current = null;
  }, []);
  const attempt = async (fn) => {
    setBusy(true); setError("");
    try { finish(await fn()); } catch (err) { if (!passkeyCancelled(err)) setError(formatApiError(err)); } finally { setBusy(false); }
  };
  const st = user?.two_step || {};
  const withPasskey = () => attempt(async () => {
    const { challenge_id, options } = await confirmPasskeyOptions();
    return confirmItsYou({ challenge_id, credential: await getPasskey(options) });
  });
  const submit = (e) => {
    e.preventDefault();
    attempt(() => confirmItsYou(st.totp ? { code: code.trim() } : { password }));
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) finish(null); }}>
      <DialogContent className="max-w-sm" onInteractOutside={(e) => e.preventDefault()} data-testid="confirm-its-you">
        <DialogTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-teal" /> Confirm it's you</DialogTitle>
        <DialogDescription>This is a sensitive action, such as making a key or deleting data. It stays confirmed for 5 minutes.</DialogDescription>
        <div className="mt-2 space-y-4">
          {st.passkeys > 0 && passkeysSupported() && (
            <Button type="button" className="w-full" onClick={withPasskey} disabled={busy} data-testid="confirm-passkey">
              {busy ? <Loader2 className="animate-spin" /> : <Fingerprint />} Use your passkey
            </Button>
          )}
          {(st.totp || !st.has) && (
            <form onSubmit={submit} className="space-y-3">
              {st.totp ? (
                <Input autoFocus inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code or a recovery code" value={code}
                  onChange={(e) => setCode(e.target.value)} data-testid="confirm-code" />
              ) : (
                <Input autoFocus type="password" autoComplete="current-password" placeholder="Your password" value={password}
                  onChange={(e) => setPassword(e.target.value)} data-testid="confirm-password" />
              )}
              <Button type="submit" variant={st.passkeys > 0 ? "outline" : "default"} className="w-full" disabled={busy || !(code.trim() || password)}>
                {busy && <Loader2 className="animate-spin" />} Confirm
              </Button>
            </form>
          )}
          {error && <p className="text-xs text-red-400" role="alert">{error}</p>}
          {!st.has && <p className="text-xs text-muted-foreground">Add a passkey or an authenticator app in Settings, and this will ask for it instead of your password.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const daysLeft = (iso) => Math.max(0, Math.ceil((new Date(iso) - Date.now()) / 86400000));

export function TwoStepNotice() {
  const { user } = useAdmin();
  const st = user?.two_step;
  if (!st?.deadline || st.has || st.required) return null;
  const n = daysLeft(st.deadline);
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm" data-testid="two-step-notice">
      <span><ShieldCheck className="mr-2 inline h-4 w-4 text-amber-300" />Two-step sign-in becomes compulsory on <strong>{fmtDate(st.deadline)}</strong> ({n === 1 ? "1 day" : `${n} days`} left). Add a passkey or an authenticator app now.</span>
      <Link to="/admin/settings?tab=account" className="rounded-full bg-amber-300 px-3 py-1 text-xs font-medium text-black">Set it up</Link>
    </div>
  );
}

export function TwoStepWall() {
  const { refresh, logout } = useAdmin();
  return (
    <div className="mx-auto max-w-2xl py-10" data-testid="two-step-wall">
      <p className="eyebrow mb-2">One step before you continue</p>
      <h1 className="font-display text-3xl font-medium tracking-tight">Set up two-step sign-in</h1>
      <p className="mt-2 text-sm text-muted-foreground">MarkHub now needs a passkey or an authenticator app for every account, so a leaked password alone can't get in. Add either one below, then continue.</p>
      <div className="mt-6"><SecurityCard /></div>
      <div className="mt-6 flex gap-3">
        <Button onClick={refresh} data-testid="two-step-continue">I've added one: continue</Button>
        <Button variant="outline" onClick={logout}>Sign out</Button>
      </div>
    </div>
  );
}

export function TwoStepOwnerCard() {
  const [p, setP] = useState(null);
  const [busy, setBusy] = useState("");
  const load = () => fetchTwoStepPolicy().then(setP).catch((e) => toast.error(formatApiError(e)));
  useEffect(() => { load(); }, []);
  const set = async (group, on) => {
    const who = group === "admins" ? "admins and you" : "everyone";
    if (!window.confirm(on ? `Make two-step sign-in compulsory for ${who}? They get ${p.notice_days} days' notice on screen.` : `Stop the plan for ${who}?`)) return;
    setBusy(group);
    try { setP(await saveTwoStepPolicy(group, on)); toast.success(on ? "Planned. People see the date from their next page." : "Stopped."); }
    catch (e) { toast.error(formatApiError(e)); } finally { setBusy(""); }
  };
  if (!p) return <Panel title="Two-step sign-in"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></Panel>;
  const row = (group, label, date) => (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line/10 p-4">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">{date ? (new Date(date) > new Date() ? `Compulsory from ${fmtDate(date)}` : `Compulsory since ${fmtDate(date)}`) : "Not compulsory"}</p>
      </div>
      <Button size="sm" variant={date ? "outline" : "default"} disabled={!!busy} onClick={() => set(group, !date)} data-testid={`two-step-${group}`}>
        {busy === group && <Loader2 className="animate-spin" />}{date ? "Stop" : `Start, with ${p.notice_days} days' notice`}
      </Button>
    </div>
  );
  return (
    <Panel title="Two-step sign-in" sub="Everyone signs in with a passkey or an authenticator app. After the date, anyone without one sets it up before they can open anything else." testId="two-step-owner">
      <div className="space-y-3">
        {row("admins", "Admins and you", p.admins_from)}
        {row("everyone", "Everyone else", p.everyone_from)}
        <div>
          <p className="mt-2 text-xs font-medium">{p.missing.length ? `Not set up yet: ${p.missing.length} of ${p.users}` : `Everyone (${p.users}) has set it up.`}</p>
          <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto text-xs text-muted-foreground">
            {p.missing.map((m) => <li key={m.email}>{m.name || m.email} · {ROLE_LABELS[m.role] || m.role}{m.deadline ? ` · due ${fmtDate(m.deadline)}` : ""}</li>)}
          </ul>
        </div>
      </div>
    </Panel>
  );
}
