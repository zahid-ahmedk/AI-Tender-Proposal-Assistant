import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  User,
  type LucideIcon,
} from 'lucide-react';
import { useCountUp } from '../hooks/useCountUp';

interface LoginScreenProps {
  onAuthenticated: () => void;
  /**
   * Real sign-in against the server. When given, the form signs in with it (it throws with a readable message on
   * failure) and the demo-only paths (Google button, sign-up, e-mailed reset link) are not shown.
   */
  onSignIn?: (email: string, password: string) => Promise<void>;
  /** A line shown above the form, e.g. "Your session has expired." */
  notice?: string;
}

type Mode = 'signin' | 'signup' | 'forgot';

const INPUT_CLASS =
  'w-full min-h-[42px] bg-white border border-[#E2E8F0] hover:border-[#CBD5E1] focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/20 rounded-lg pl-10 pr-3 py-2 text-base sm:text-sm text-[#0F172A] outline-none transition';

interface LabeledInputProps {
  id: string;
  label: string;
  icon: LucideIcon;
  type?: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  inputMode?: 'email' | 'text';
  labelAside?: React.ReactNode;
  trailing?: React.ReactNode;
}

function LabeledInput({
  id,
  label,
  icon: Icon,
  type = 'text',
  value,
  onChange,
  autoComplete,
  inputMode,
  labelAside,
  trailing,
}: LabeledInputProps) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <label htmlFor={id} className="block text-[13px] font-medium text-[#0F172A]">
          {label}
        </label>
        {labelAside}
      </div>
      <div className="relative">
        <Icon
          className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          id={id}
          type={type}
          required
          autoComplete={autoComplete}
          inputMode={inputMode}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`${INPUT_CLASS} ${trailing ? 'pr-11' : ''}`}
        />
        {trailing}
      </div>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

function StatTile({ label, target, tone, delayMs }: { label: string; target: number; tone: string; delayMs: number }) {
  const value = useCountUp(target, delayMs);
  return (
    <div className="rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-1.5">
      <p className="text-[11px] text-[#64748B]">{label}</p>
      <p className={`text-[18px] font-semibold tabular-nums leading-tight ${tone}`}>{value}</p>
    </div>
  );
}

/** Static product illustration for the right-hand panel (no real data). */
function ShowcasePanel() {
  const rows = [
    { title: 'Liquidated damages for delay', tag: 'High risk', tagClass: 'bg-[#FFE4E6] text-[#BE123C]' },
    { title: 'Performance bond required', tag: 'Pending', tagClass: 'bg-[#FEF3C7] text-[#B45309]' },
    { title: 'Method statement & programme', tag: 'Compliant', tagClass: 'bg-[#DCFCE7] text-[#15803D]' },
    { title: 'Retention & payment terms', tag: 'Pending', tagClass: 'bg-[#FEF3C7] text-[#B45309]' },
  ];

  return (
    <div className="relative h-full w-full rounded-2xl overflow-hidden bg-gradient-to-br from-[#1D4ED8] via-[#2563EB] to-[#1E40AF] text-white p-8 xl:p-10 flex flex-col">
      {/* soft decorative circles */}
      <div className="tiq-drift absolute -top-24 -right-24 w-72 h-72 rounded-full bg-white/10" aria-hidden="true" />
      <div className="tiq-drift absolute -bottom-32 -left-20 w-80 h-80 rounded-full bg-[#1E3A8A]/40" style={{ ["--d" as string]: "-7s" }} aria-hidden="true" />

      <div className="tiq-fade-up relative z-10 max-w-[440px]" style={{ ["--d" as string]: "0.15s" }}>
        <h2 className="text-[26px] xl:text-[30px] leading-[1.15] font-semibold tracking-tight">
          Respond to tenders faster, with fewer surprises.
        </h2>
        <p className="mt-2.5 text-sm leading-relaxed text-blue-50 [@media(max-height:640px)]:hidden">
          Turn complete tender packages into a structured compliance matrix, flag legal and commercial risks, and
          keep your whole bid team on the same page.
        </p>
      </div>

      <div className="relative z-10 flex-1 min-h-0 flex items-center justify-center mt-4 pb-20">
        <div className="relative w-full max-w-[440px]">
          {/* Main card */}
          <div className="tiq-pop-in bg-white text-[#0F172A] rounded-xl shadow-2xl shadow-blue-950/30 p-4" style={{ ["--d" as string]: "0.35s" }}>
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold">Compliance Matrix</span>
              <span className="text-[11px] text-[#64748B]">Sample view</span>
            </div>

            <div className="grid grid-cols-3 gap-2.5 mt-2.5">
              <StatTile label="Requirements" target={42} tone="text-[#0F172A]" delayMs={700} />
              <StatTile label="High risk" target={5} tone="text-[#BE123C]" delayMs={800} />
              <StatTile label="Compliant" target={31} tone="text-[#15803D]" delayMs={900} />
            </div>

            <ul className="mt-2 divide-y divide-[#F1F5F9]">
              {rows.map((r, i) => (
                <li
                  key={r.title}
                  className="tiq-fade-up flex items-center justify-between gap-3 py-1.5"
                  style={{ ["--d" as string]: `${0.7 + i * 0.12}s` }}
                >
                  <span className="text-[12px] text-[#334155] truncate">{r.title}</span>
                  <span className={`shrink-0 text-[10.5px] font-medium px-2 py-0.5 rounded-full ${r.tagClass}`}>
                    {r.tag}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {/* Floating risk note */}
          <div
            className="tiq-float absolute -bottom-[76px] -right-3 xl:-right-6 w-[240px] [@media(max-height:640px)]:hidden"
            style={{ ["--d" as string]: "1.2s" }}
          >
            <div
              className="tiq-pop-in bg-white text-[#0F172A] rounded-xl shadow-xl shadow-blue-950/30 p-3 border border-[#E2E8F0]"
              style={{ ["--d" as string]: "1.1s" }}
            >
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 w-6 h-6 rounded-md bg-[#FFE4E6] text-[#BE123C] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-[12px] font-semibold">Risk flagged</p>
                <p className="text-[11px] text-[#64748B] leading-snug mt-0.5">
                  Delay damages are uncapped. Suggested: cap total damages in negotiation.
                </p>
              </div>
            </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LoginScreen({ onAuthenticated, onSignIn, notice }: LoginScreenProps) {
  const apiMode = Boolean(onSignIn);
  const [busy, setBusy] = useState(false);
  const [signInError, setSignInError] = useState('');
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [resetSent, setResetSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (onSignIn) {
      if (busy) return;
      setBusy(true);
      setSignInError('');
      try {
        await onSignIn(email, password);
      } catch (error) {
        setSignInError(error instanceof Error ? error.message : 'Sign-in failed.');
        setBusy(false);
      }
      return;
    }
    if (mode === 'forgot') {
      setResetSent(true);
      return;
    }
    onAuthenticated();
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    setResetSent(false);
    setShowPassword(false);
  };

  const primaryButtonClass =
    'w-full min-h-[44px] bg-[#2563EB] hover:bg-[#1D4ED8] active:bg-[#1E40AF] hover:-translate-y-px hover:shadow-lg hover:shadow-blue-600/25 active:translate-y-0 text-white font-medium text-sm py-2 px-4 rounded-lg flex items-center justify-center gap-2 transition-all duration-200 group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2';

  return (
    <div className="h-dvh bg-white lg:bg-[#F1F5F9] lg:p-3 flex overflow-hidden">
      <div className="w-full h-full flex bg-white lg:rounded-2xl lg:border lg:border-[#E2E8F0] lg:shadow-sm overflow-hidden">
        {/* Left: form */}
        <div className="flex-1 flex flex-col px-6 py-4 sm:px-10 lg:px-12 lg:py-5 min-w-0 min-h-0">
          <header className="tiq-fade-up flex items-center gap-2.5 shrink-0">
            <div className="w-9 h-9 rounded-lg bg-white border border-[#E2E8F0] flex items-center justify-center overflow-hidden shrink-0">
              <img src="/logo.svg" alt="" className="w-6 h-6 object-contain" />
            </div>
            <span className="text-base font-semibold tracking-tight text-[#0F172A]">TenderIQ</span>
          </header>

          <main className="flex-1 min-h-0 overflow-y-auto flex py-4 [@media(max-height:700px)]:py-2">
            <div key={mode} className="w-full max-w-[380px] m-auto">
              {mode !== 'forgot' ? (
                <>
                  <div className="tiq-fade-up text-center mb-5 [@media(max-height:700px)]:mb-3" style={{ ["--d" as string]: "0.05s" }}>
                    <h1 className="text-[26px] leading-8 font-semibold text-[#0F172A] tracking-tight">
                      {mode === 'signin' ? 'Welcome back' : 'Create your workspace'}
                    </h1>
                    <p className="text-[13px] text-[#64748B] mt-1 leading-relaxed [@media(max-height:620px)]:hidden">
                      {mode === 'signin'
                        ? 'Sign in to access your RFP analyzer, compliance matrix, and bid library.'
                        : 'Set up your team environment for AI-assisted tender responses.'}
                    </p>
                  </div>

                  <form onSubmit={handleSubmit} className="tiq-fade-up space-y-3.5 [@media(max-height:700px)]:space-y-2.5" style={{ ["--d" as string]: "0.12s" }}>
                    {mode === 'signup' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <LabeledInput
                          id="login-name"
                          label="Full Name"
                          icon={User}
                          autoComplete="name"
                          value={fullName}
                          onChange={setFullName}
                        />
                        <LabeledInput
                          id="login-org"
                          label="Organization"
                          icon={Building2}
                          autoComplete="organization"
                          value={orgName}
                          onChange={setOrgName}
                        />
                      </div>
                    )}

                    <LabeledInput
                      id="login-email"
                      label="Work Email"
                      icon={Mail}
                      type="email"
                      autoComplete="email"
                      inputMode="email"
                      value={email}
                      onChange={setEmail}
                    />

                    <LabeledInput
                      id="login-password"
                      label="Password"
                      icon={Lock}
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={setPassword}
                      labelAside={
                        mode === 'signin' && !apiMode ? (
                          <button
                            type="button"
                            onClick={() => switchMode('forgot')}
                            className="text-[13px] font-medium text-[#2563EB] hover:text-[#1D4ED8] transition-colors"
                          >
                            Forgot password?
                          </button>
                        ) : undefined
                      }
                      trailing={
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-[#64748B] hover:text-[#475569] transition-colors"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      }
                    />

                    {(notice || signInError) && (
                      <p
                        role="alert"
                        className={`text-[13px] rounded-lg border px-3 py-2 ${
                          signInError ? 'text-[#BE123C] bg-[#FFF1F2] border-[#FECDD3]' : 'text-[#1E40AF] bg-[#EFF6FF] border-[#BFDBFE]'
                        }`}
                      >
                        {signInError || notice}
                      </p>
                    )}

                    <button type="submit" disabled={busy} className={`${primaryButtonClass} mt-1.5 disabled:opacity-60 disabled:cursor-not-allowed`}>
                      <span>{busy ? 'Signing in…' : mode === 'signin' ? 'Continue to Workspace' : 'Create Workspace'}</span>
                      <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
                    </button>
                  </form>

                  {apiMode ? (
                    <p className="tiq-fade-up text-center text-[13px] text-[#64748B] mt-5">
                      Need an account or forgot your password? Ask your TenderIQ administrator.
                    </p>
                  ) : (
                    <>
                  <div className="tiq-fade-up relative my-4 [@media(max-height:700px)]:my-2.5" style={{ ["--d" as string]: "0.2s" }}>
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-[#E2E8F0]" />
                    </div>
                    <div className="relative flex justify-center text-xs">
                      <span className="bg-white px-3 text-[#64748B]">or</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={onAuthenticated}
                    className="tiq-fade-up w-full min-h-[44px] bg-white hover:bg-[#F8FAFC] hover:-translate-y-px hover:shadow-md border border-[#E2E8F0] text-[#0F172A] font-medium text-sm py-2 px-4 rounded-lg flex items-center justify-center gap-2.5 transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                  >
                    <GoogleIcon />
                    <span>{mode === 'signin' ? 'Sign in with Google' : 'Sign up with Google'}</span>
                  </button>

                  <p className="tiq-fade-up text-center text-[13px] text-[#64748B] mt-4 [@media(max-height:700px)]:mt-2.5" style={{ ["--d" as string]: "0.3s" }}>
                    {mode === 'signin' ? "Don't have an account? " : 'Already have an account? '}
                    <button
                      type="button"
                      onClick={() => switchMode(mode === 'signin' ? 'signup' : 'signin')}
                      className="font-medium text-[#2563EB] hover:text-[#1D4ED8] transition-colors"
                    >
                      {mode === 'signin' ? 'Create one' : 'Sign in'}
                    </button>
                  </p>
                    </>
                  )}
                </>
              ) : (
                <div className="tiq-fade-up">
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="inline-flex items-center gap-1.5 text-[13px] text-[#64748B] hover:text-[#0F172A] py-1 mb-5 transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    Back to Sign In
                  </button>

                  <h1 className="text-[26px] leading-8 font-semibold text-[#0F172A] tracking-tight">
                    Reset your password
                  </h1>
                  <p className="text-[13px] text-[#64748B] mt-1 mb-5 leading-relaxed">
                    Enter your work email and we will send you a password recovery link.
                  </p>

                  {resetSent ? (
                    <div
                      className="p-3.5 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] flex items-start gap-2.5"
                      role="status"
                    >
                      <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" aria-hidden="true" />
                      <div className="text-[13px] text-[#166534] leading-relaxed">
                        Recovery link sent to{' '}
                        <span className="font-semibold">{email || 'your email'}</span>. Check your inbox to set a
                        new password.
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleSubmit} className="space-y-4">
                      <LabeledInput
                        id="reset-email"
                        label="Work Email"
                        icon={Mail}
                        type="email"
                        autoComplete="email"
                        inputMode="email"
                        value={email}
                        onChange={setEmail}
                      />
                      <button type="submit" className={primaryButtonClass}>
                        Send Reset Link
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          </main>

          <footer className="text-center sm:text-left text-xs text-[#64748B] shrink-0">
            TenderIQ • AI-Powered RFP &amp; Proposal Intelligence
          </footer>
        </div>

        {/* Right: showcase (desktop only) */}
        <aside className="hidden lg:block w-[48%] max-w-[760px] p-3 shrink-0" aria-hidden="true">
          <ShowcasePanel />
        </aside>
      </div>
    </div>
  );
}
