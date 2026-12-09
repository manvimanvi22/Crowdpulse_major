"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getToken, login } from "@/services/auth";
import styles from "./login.module.css";

function CrowdPulseMark() {
  return (
    <svg className={styles.mark} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <rect x="4" y="4" width="40" height="40" rx="13" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M9 25h6c2 0 2.4-8 5-8s3 14 5.5 14 3.1-13 5.5-13 2.7 7 5 7h3"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function MailIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m4 7 8 6 8-6" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
    </svg>
  );
}

function EyeIcon({ hidden }: { hidden: boolean }) {
  return hidden ? (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 3 21 21M10.6 10.6a2 2 0 0 0 2.8 2.8" />
      <path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c5.2 0 8.8 4.7 9.8 6.2a1.4 1.4 0 0 1 0 1.6 16 16 0 0 1-3.1 3.3M6.2 6.3a16.7 16.7 0 0 0-4 4.9 1.4 1.4 0 0 0 0 1.6C3.2 14.3 6.8 19 12 19c.9 0 1.8-.2 2.6-.5" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2.2 12s3.6-7 9.8-7 9.8 7 9.8 7-3.6 7-9.8 7-9.8-7-9.8-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (getToken()) router.replace("/");
  }, [router]);

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError("Enter your username and password to continue.");
      return;
    }

    setError(null);
    setLoading(true);
    try {
      await login(username.trim(), password);
      router.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className={styles.page}>
      <div className={styles.ambient} aria-hidden="true">
        <span className={styles.glow} />
      </div>

      <section className={styles.loginShell} aria-label="CrowdPulse sign in">
        <div className={styles.brandPanel}>
          <div className={styles.brandCopy}>
            <p className={styles.eyebrow}>CROWDPULSE INTELLIGENCE</p>
            <h1>
              Crowds,<br />
              <span>understood.</span>
            </h1>
            <p className={styles.brandDescription}>
              See movement patterns sooner. Understand emerging risks. Make safer decisions with
              real-time crowd intelligence.
            </p>
          </div>
          <div className={styles.panelFoot}>
            <span className={styles.statusDot} />
            REAL-TIME CROWD ANALYTICS
          </div>
        </div>

        <div className={styles.formPanel}>
          <div className={styles.formContent}>
            <div className={styles.brandMarkWrap}>
              <CrowdPulseMark />
            </div>

            <header className={styles.welcome}>
              <h2>Welcome to <span>CrowdPulse</span></h2>
              <p>Sign in to continue to your workspace</p>
            </header>

            <form onSubmit={onSubmit} className={styles.form}>
              <label className={styles.field}>
                <span className={styles.srOnly}>Email or Username</span>
                <span className={styles.fieldIcon}><MailIcon /></span>
                <input
                  id="username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Email or Username"
                  required
                  autoFocus
                />
              </label>

              <label className={styles.field}>
                <span className={styles.srOnly}>Password</span>
                <span className={styles.fieldIcon}><LockIcon /></span>
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  required
                />
                <button
                  type="button"
                  className={styles.visibility}
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                >
                  <EyeIcon hidden={showPassword} />
                </button>
              </label>

              {error && <p className={styles.error} role="alert">{error}</p>}

              <button type="submit" className={styles.submit} disabled={loading}>
                {loading ? (
                  <><span className={styles.spinner} /> Signing in…</>
                ) : (
                  <>Sign in <span aria-hidden="true">→</span></>
                )}
              </button>
            </form>

            <p className={styles.securityNote}>
              <span className={styles.securityIcon}>⌑</span>
              Secure access to your crowd intelligence workspace
            </p>
          </div>
          <div className={styles.formFooter}>CROWDPULSE <span>•</span> INTELLIGENT CROWD ANALYTICS</div>
        </div>
      </section>
    </main>
  );
}
