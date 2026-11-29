import { Eye, EyeOff, MailCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Notice } from "../components/ui";
import {
  SOCIAL_PROVIDERS,
  accountsEnabled,
  sendPasswordReset,
  signInWithEmail,
  signInWithProvider,
  signUpWithEmail,
  updatePassword,
  useAuth,
  type SocialProvider,
} from "../lib/auth";
import { Link, navigate, useRoute } from "../lib/router";
import { tr } from "../lib/i18n";
import { BubbleLogo } from "../components/BubbleLogo";

const MIN_PASSWORD = 8;

function ProviderMark({ id }: { id: SocialProvider }) {
  if (id === "azure") {
    return (
      <svg width="14" height="14" viewBox="0 0 21 21" aria-hidden>
        <rect x="1" y="1" width="9" height="9" fill="#f25022" />
        <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
        <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
        <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
      </svg>
    );
  }
  const color = id === "google" ? "#4285f4" : "#5865f2";
  return <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} aria-hidden />;
}

function PasswordInput({ value, onChange, autoComplete }: { value: string; onChange: (v: string) => void; autoComplete: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        className="input h-9 pr-9"
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        required
        minLength={autoComplete === "new-password" ? MIN_PASSWORD : undefined}
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute right-2 top-1/2 -translate-y-1/2 text-faint hover:text-fg"
        aria-label={show ? tr("Hide password") : tr("Show password")}
      >
        {show ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </div>
  );
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-sm pt-4 sm:pt-10">
      <div className="mb-6 text-center">
        <BubbleLogo size={44} className="mx-auto mb-3 block" />
        <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-[13px] text-muted">{subtitle}</p>}
      </div>
      <div className="panel p-5">{children}</div>
    </div>
  );
}

export function SignIn() {
  const { query } = useRoute();
  const auth = useAuth();
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">(query.get("mode") === "signup" ? "signup" : "signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<"confirm" | "reset" | null>(null);

  if (!accountsEnabled) {
    return (
      <Card title={tr("Sign in")}>
        <Notice>{tr("Accounts aren't switched on for this copy of Neptune yet. Your profile and collections are still saved in this browser.")}</Notice>
      </Card>
    );
  }

  if (auth.status === "signed-in") {
    return (
      <Card title={tr("You're signed in")} subtitle={auth.user?.email ?? undefined}>
        <Link to="/profile" className="btn btn-primary w-full">
          {tr("Go to your profile")}</Link>
      </Card>
    );
  }

  if (sent) {
    return (
      <Card title={tr("Check your email")}>
        <div className="space-y-3 text-center text-[13px] text-muted">
          <MailCheck size={28} className="mx-auto text-accent" strokeWidth={1.5} />
          <p>
            {tr("We sent a link to")}{" "}<span className="text-fg">{email}</span>.{" "}
            {sent === "confirm" ? tr("Open it to confirm your account and you'll be signed in.") : tr("Open it to choose a new password.")}
          </p>
          <p className="text-faint">{tr("Nothing there after a few minutes? Check spam, or try again.")}</p>
          <button className="btn w-full" onClick={() => setSent(null)}>
            {tr("Back")}</button>
        </div>
      </Card>
    );
  }

  const go = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : tr("Something went wrong."));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    go(async () => {
      if (mode === "forgot") {
        await sendPasswordReset(email.trim());
        setSent("reset");
      } else if (mode === "signup") {
        if (password.length < MIN_PASSWORD) throw new Error(tr("Use at least {a} characters for your password.", { a: MIN_PASSWORD }));
        const ready = await signUpWithEmail(email.trim(), password);
        if (!ready) setSent("confirm");
      } else {
        await signInWithEmail(email.trim(), password);
      }
    });
  };

  const titles = {
    signin: [tr("Sign in to Neptune"), tr("Your profile and collections follow you to any device.")],
    signup: [tr("Create your account"), tr("Free. Your profile and collections follow you to any device.")],
    forgot: [tr("Reset your password"), tr("We'll email you a link to choose a new one.")],
  } as const;

  return (
    <Card title={titles[mode][0]} subtitle={titles[mode][1]}>
      {mode !== "forgot" && (
        <>
          <div className="space-y-2">
            {SOCIAL_PROVIDERS.map((p) => (
              <button key={p.id} type="button" className="btn h-9 w-full" disabled={busy} onClick={() => go(() => signInWithProvider(p.id))}>
                <ProviderMark id={p.id} /> {" "}{tr("Continue with")}{" "}{p.label}
              </button>
            ))}
          </div>
          <div className="my-4 flex items-center gap-3 text-[11px] uppercase tracking-wider text-faint">
            <span className="h-px flex-1 bg-line" /> {" "}{tr("or")}{" "}<span className="h-px flex-1 bg-line" />
          </div>
        </>
      )}

      <form onSubmit={submit} className="space-y-3">
        <label className="block">
          <span className="label">{tr("Email")}</span>
          <input className="input h-9" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </label>
        {mode !== "forgot" && (
          <label className="block">
            <span className="label flex justify-between">
              {tr("Password")}{mode === "signin" && (
                <button type="button" className="text-accent hover:underline" onClick={() => setMode("forgot")}>
                  {tr("Forgot?")}</button>
              )}
            </span>
            <PasswordInput value={password} onChange={setPassword} autoComplete={mode === "signup" ? "new-password" : "current-password"} />
            {mode === "signup" && <span className="mt-1 block text-[12px] text-faint">{tr("At least")}{" "}{MIN_PASSWORD} {" "}{tr("characters.")}</span>}
          </label>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        <button className="btn btn-primary h-9 w-full" disabled={busy}>
          {busy ? tr("One moment…") : mode === "signup" ? tr("Create account") : mode === "forgot" ? tr("Send reset link") : tr("Sign in")}
        </button>
      </form>

      <p className="mt-4 text-center text-[13px] text-muted">
        {mode === "signup" ? (
          <>
            {tr("Already have an account?")}{" "}
            <button className="text-accent hover:underline" onClick={() => setMode("signin")}>
              {tr("Sign in")}</button>
          </>
        ) : mode === "forgot" ? (
          <button className="text-accent hover:underline" onClick={() => setMode("signin")}>
            {tr("Back to sign in")}</button>
        ) : (
          <>
            {tr("New to Neptune?")}{" "}
            <button className="text-accent hover:underline" onClick={() => setMode("signup")}>
              {tr("Create an account")}</button>
          </>
        )}
      </p>
    </Card>
  );
}

export function ResetPassword() {
  const auth = useAuth();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (auth.status !== "signed-in") {
    return (
      <Card title={tr("Reset your password")}>
        <Notice>{tr("Open this page from the link in your reset email. Links expire after an hour.")}</Notice>
        <Link to="/signin" className="btn mt-3 w-full">
          {tr("Back to sign in")}</Link>
      </Card>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < MIN_PASSWORD) return setError(tr("Use at least {a} characters.", { a: MIN_PASSWORD }));
    setBusy(true);
    setError("");
    try {
      await updatePassword(password);
      navigate("/profile");
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("Couldn't change your password."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={tr("Choose a new password")} subtitle={auth.user?.email ?? undefined}>
      <form onSubmit={submit} className="space-y-3">
        <label className="block">
          <span className="label">{tr("New password")}</span>
          <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" />
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <button className="btn btn-primary h-9 w-full" disabled={busy}>
          {busy ? tr("Saving…") : tr("Save password")}
        </button>
      </form>
    </Card>
  );
}
