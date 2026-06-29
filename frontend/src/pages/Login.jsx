import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import "./Login.css";

// ─── Forgot password flow ─────────────────────────────────────────────────────
function ForgotPassword({ onBack }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      await api.requestPasswordReset(email.trim());
      setSent(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  if (sent) {
    return (
      <div className="login-card">
        <div className="login-header">
          <h1 className="login-title">Check your email</h1>
          <p className="login-sub">If that address is on an account, a reset link was sent.</p>
        </div>
        <button className="btn-ghost w-full" onClick={onBack}>Back to sign in</button>
      </div>
    );
  }

  return (
    <div className="login-card">
      <div className="login-header">
        <h1 className="login-title">Forgot password</h1>
        <p className="login-sub">Enter the email on your account.</p>
      </div>
      <form onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="fp-email">Email</label>
          <input
            id="fp-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoFocus
            required
          />
        </div>
        {error && <p className="field-error login-error" role="alert">{error}</p>}
        <button type="submit" className="btn-primary w-full login-submit" disabled={loading}>
          {loading ? "Sending…" : "Send reset link"}
        </button>
      </form>
      <p className="login-support">
        <button className="login-text-btn" onClick={onBack}>Back to sign in</button>
      </p>
    </div>
  );
}

// ─── 2FA code entry ───────────────────────────────────────────────────────────
function TwoFAStep({ pendingToken, onVerify, onCancel }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      await onVerify(pendingToken, code.trim());
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-card">
      <div className="login-header">
        <h1 className="login-title">Check your email</h1>
        <p className="login-sub">A 6-digit code was sent to your email address.</p>
      </div>
      <form onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="twofa-code">Code</label>
          <input
            id="twofa-code"
            type="text"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            placeholder="123456"
            autoFocus
            required
          />
        </div>
        {error && <p className="field-error login-error" role="alert">{error}</p>}
        <button type="submit" className="btn-primary w-full login-submit" disabled={loading || code.length !== 6}>
          {loading ? "Verifying…" : "Verify"}
        </button>
      </form>
      <p className="login-support">
        <button className="login-text-btn" onClick={onCancel}>Cancel</button>
      </p>
    </div>
  );
}

// ─── Main login/register card ─────────────────────────────────────────────────
export default function Login({ onLogin, onVerify2fa, onRegister }) {
  const [mode, setMode] = useState("login"); // "login" | "register" | "forgot" | "2fa"
  const [pendingToken, setPendingToken] = useState(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [showOptional, setShowOptional] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (mode === "login") {
        const result = await onLogin(username.trim(), password);
        if (result?.requires_2fa) {
          setPendingToken(result.pending_token);
          setMode("2fa");
          return;
        }
      } else {
        await onRegister({
          username: username.trim(),
          password,
          email: email.trim() || undefined,
          phone: phone.trim() || undefined,
        });
      }
      navigate("/");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handle2faVerify(token, code) {
    await onVerify2fa(token, code);
    navigate("/");
  }

  if (mode === "forgot") {
    return (
      <div className="login-page">
        <ForgotPassword onBack={() => setMode("login")} />
      </div>
    );
  }

  if (mode === "2fa") {
    return (
      <div className="login-page">
        <TwoFAStep
          pendingToken={pendingToken}
          onVerify={handle2faVerify}
          onCancel={() => { setMode("login"); setPendingToken(null); }}
        />
      </div>
    );
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-header">
          <h1 className="login-title">purpose journal</h1>
          <p className="login-sub">write first. understand later.</p>
        </div>

        <div className="login-tabs">
          <button
            className={`login-tab ${mode === "login" ? "login-tab--active" : ""}`}
            onClick={() => { setMode("login"); setError(""); }}
          >Sign in</button>
          <button
            className={`login-tab ${mode === "register" ? "login-tab--active" : ""}`}
            onClick={() => { setMode("register"); setError(""); }}
          >Create account</button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="username">Username</label>
            <input
              id="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete={mode === "login" ? "username" : "new-username"}
              autoFocus
              required
            />
          </div>

          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              required
            />
          </div>

          {mode === "register" && (
            <>
              <button
                type="button"
                className="login-optional-toggle"
                onClick={() => setShowOptional((o) => !o)}
              >
                {showOptional ? "− Hide" : "+ Add"} email / phone (optional)
              </button>

              {showOptional && (
                <div className="login-optional">
                  <div className="field">
                    <label htmlFor="email">Email</label>
                    <input
                      id="email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="required for 2FA and inactivity export"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="phone">Phone</label>
                    <input
                      id="phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="for support calls only"
                    />
                  </div>
                  <p className="text-faint mt-1">
                    Neither is used for marketing. Email is used for 2FA codes,
                    password reset links, and to export your journals if your account
                    is deleted for inactivity.
                  </p>
                </div>
              )}
            </>
          )}

          {error && <p className="field-error login-error" role="alert">{error}</p>}

          <button type="submit" className="btn-primary w-full login-submit" disabled={loading}>
            {loading ? "…" : mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>

        {mode === "login" && (
          <p className="login-support">
            <button className="login-text-btn" onClick={() => setMode("forgot")}>
              Forgot password?
            </button>
          </p>
        )}
      </div>
    </div>
  );
}
