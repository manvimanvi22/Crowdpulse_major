"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getToken, login } from "@/services/auth";
import { CrowdPulseMark } from "@/components/auth/CrowdPulseMark";

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" } as const;

function MailIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden {...stroke}>
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="m4 7 8 6 8-6" />
    </svg>
  );
}
function LockIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden {...stroke}>
      <rect x="5" y="11" width="14" height="9" rx="2.5" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}
function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden {...stroke}>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M4 4l16 16" />}
    </svg>
  );
}
function ShieldIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden {...stroke}>
      <path d="M12 3 4.5 6v5.5c0 4.6 3.1 8 7.5 9.5 4.4-1.5 7.5-4.9 7.5-9.5V6L12 3z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

export function LoginForm() {
  const router = useRouter();
  const userRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => {
    if (getToken()) router.replace("/");
  }, [router]);

  const userErr = submitted && !username.trim() ? "Enter your email or username" : null;
  const passErr = submitted && !password ? "Enter your password" : null;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setApiError(null);
    if (!username.trim()) return userRef.current?.focus();
    if (!password) return passRef.current?.focus();

    setLoading(true);
    try {
      await login(username.trim(), password);
      router.replace("/"); // keep the loading state until the console takes over
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "Sign-in failed. Please try again.");
      setLoading(false);
    }
  };

  return (
    <section className="cp-card" aria-labelledby="cp-welcome">
      <div className="cp-card-brand">
        <CrowdPulseMark size={44} />
        <div>
          <div className="cp-card-name">CrowdPulse</div>
          <div className="cp-card-sub">Intelligent Crowd Analytics</div>
        </div>
      </div>

      <h2 id="cp-welcome" className="cp-welcome">Welcome Back</h2>
      <p className="cp-welcome-sub">Sign in to your command center</p>

      <form onSubmit={onSubmit} noValidate className="cp-form">
        <div className="cp-field">
          <label htmlFor="cp-username">Email or Username</label>
          <div className={`cp-input ${userErr ? "is-invalid" : ""}`}>
            <span className="cp-input-icon"><MailIcon /></span>
            <input
              ref={userRef}
              id="cp-username"
              name="username"
              type="text"
              autoComplete="username"
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter your email or username"
              aria-invalid={!!userErr}
              aria-describedby={userErr ? "cp-username-err" : undefined}
              disabled={loading}
            />
          </div>
          <p id="cp-username-err" className="cp-field-err" role="alert">{userErr}</p>
        </div>

        <div className="cp-field">
          <label htmlFor="cp-password">Password</label>
          <div className={`cp-input ${passErr ? "is-invalid" : ""}`}>
            <span className="cp-input-icon"><LockIcon /></span>
            <input
              ref={passRef}
              id="cp-password"
              name="password"
              type={show ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              aria-invalid={!!passErr}
              aria-describedby={passErr ? "cp-password-err" : undefined}
              disabled={loading}
            />
            <button
              type="button"
              className="cp-eye"
              onClick={() => setShow((s) => !s)}
              aria-label={show ? "Hide password" : "Show password"}
              aria-pressed={show}
              tabIndex={0}
            >
              <EyeIcon off={!show} />
            </button>
          </div>
          <p id="cp-password-err" className="cp-field-err" role="alert">{passErr}</p>
        </div>

        <div className="cp-api-err" aria-live="polite">
          {apiError && <span>{apiError}</span>}
        </div>

        <button type="submit" className="cp-submit" disabled={loading}>
          {loading ? (
            <>
              <span className="cp-spinner" aria-hidden /> Signing in…
            </>
          ) : (
            <>
              Sign In
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden {...stroke} strokeWidth={2}>
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </>
          )}
        </button>
      </form>

      <ul className="cp-security">
        <li><ShieldIcon /> Secure Access</li>
        <li>Role-Based Control</li>
        <li>Protected Data</li>
      </ul>
    </section>
  );
}
