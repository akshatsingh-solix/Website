// Where the reset link in the email lands (/admin/reset-password?token=...): choose a new password. The server
// (sign_in.py) checks the token once; every old session ends, and an authenticator app stays on.
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MarkHubLockup, useMarkHubChrome } from "@/components/admin/MarkHubBrand";
import { formatApiError, resetPassword } from "@/lib/adminApi";

export default function AdminResetPassword() {
  useMarkHubChrome();
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);
  const strong = pw.length >= 10 && /[a-z]/i.test(pw) && /\d/.test(pw);
  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (pw !== again) { setError("The two passwords don't match."); return; }
    setBusy(true);
    try { setDone(await resetPassword(token, pw)); } catch (err) { setError(formatApiError(err)); } finally { setBusy(false); }
  };
  const cls = "h-11 rounded-xl border-line/15 bg-background/60 px-4";
  return (
    <div className="relative grid min-h-screen place-items-center px-4 text-foreground" data-testid="admin-reset-page">
      <div className="w-full max-w-md">
        <div className="mb-8"><MarkHubLockup /></div>
        <div className="admin-glass rounded-3xl p-8 sm:p-10">
          {done ? (
            <div className="space-y-4" data-testid="admin-reset-done">
              <p className="flex items-center gap-2 text-lg font-medium"><CheckCircle2 className="h-5 w-5 text-teal" /> Password changed</p>
              <p className="text-sm text-muted-foreground">Every device that was signed in has been signed out.{done.two_step ? " You'll still need a code from your authenticator app." : ""}</p>
              <Button asChild className="w-full rounded-full"><Link to="/admin/login">Sign in <ArrowRight /></Link></Button>
            </div>
          ) : !token ? (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">This page needs the link from your reset email. Ask for a new one on the sign-in page.</p>
              <Button asChild variant="outline" className="w-full rounded-full"><Link to="/admin/login">Back to sign in</Link></Button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-5">
              <h1 className="font-display text-2xl font-medium">Choose a new password</h1>
              <div className="space-y-2">
                <Label htmlFor="new-pw" className="text-xs uppercase tracking-[0.12em] text-muted-foreground">New password</Label>
                <Input id="new-pw" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} className={cls} required data-testid="admin-reset-password" />
                <p className={`text-xs ${strong ? "text-teal" : "text-muted-foreground"}`}>At least 10 characters, with letters and numbers.</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-pw2" className="text-xs uppercase tracking-[0.12em] text-muted-foreground">Type it again</Label>
                <Input id="new-pw2" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={cls} required data-testid="admin-reset-password2" />
              </div>
              {error && <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
              <Button type="submit" className="w-full rounded-full" disabled={busy || !strong} data-testid="admin-reset-submit">
                {busy ? <Loader2 className="animate-spin" /> : <>Set new password <ArrowRight /></>}
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
