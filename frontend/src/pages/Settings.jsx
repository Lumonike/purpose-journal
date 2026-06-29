import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import "./Settings.css";

export default function Settings({ user, onLogout, onThemeToggle, onUpdateUser }) {
  const [email, setEmail] = useState(user?.email ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [contactMsg, setContactMsg] = useState("");
  const [contactLoading, setContactLoading] = useState(false);

  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwMsg, setPwMsg] = useState("");
  const [pwError, setPwError] = useState("");
  const [pwLoading, setPwLoading] = useState(false);

  const [twoFaLoading, setTwoFaLoading] = useState(false);
  const [twoFaMsg, setTwoFaMsg] = useState("");

  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const navigate = useNavigate();

  // ── Contact info ──────────────────────────────────────────────────────────
  async function handleSaveContact(e) {
    e.preventDefault();
    setContactLoading(true);
    setContactMsg("");
    try {
      await api.setContact({ email: email.trim() || null, phone: phone.trim() || null });
      onUpdateUser({ email: email.trim() || null, phone: phone.trim() || null });
      setContactMsg("Saved.");
    } catch (err) {
      setContactMsg(err.message);
    } finally {
      setContactLoading(false);
    }
  }

  // ── Change password ───────────────────────────────────────────────────────
  async function handleChangePassword(e) {
    e.preventDefault();
    setPwError("");
    setPwMsg("");
    if (newPw !== confirmPw) { setPwError("New passwords don't match."); return; }
    setPwLoading(true);
    try {
      await api.changePassword(currentPw, newPw);
      setPwMsg("Password updated. Other sessions have been signed out.");
      setCurrentPw("");
      setNewPw("");
      setConfirmPw("");
    } catch (err) {
      setPwError(err.message);
    } finally {
      setPwLoading(false);
    }
  }

  // ── 2FA toggle ────────────────────────────────────────────────────────────
  async function handleToggle2fa() {
    setTwoFaMsg("");
    setTwoFaLoading(true);
    const enabling = !user?.two_fa_enabled;
    try {
      await api.set2fa(enabling);
      onUpdateUser({ two_fa_enabled: enabling });
      setTwoFaMsg(enabling
        ? "Two-factor authentication enabled. You'll get a code by email each time you sign in."
        : "Two-factor authentication disabled."
      );
    } catch (err) {
      setTwoFaMsg(err.message);
    } finally {
      setTwoFaLoading(false);
    }
  }

  // ── Delete account ────────────────────────────────────────────────────────
  async function handleDeleteAccount() {
    try {
      await api.deleteAccount();
      await onLogout();
      navigate("/login");
    } catch (err) {
      alert(err.message);
    }
  }

  return (
    <div className="settings-page">
      <div className="settings-inner">
      <h2>Settings</h2>

      {/* ── Appearance ── */}
      <section className="settings-section">
        <h3>Appearance</h3>
        <div className="settings-row">
          <span>Theme</span>
          <button className="btn-ghost" onClick={onThemeToggle}>
            Switch to {user?.theme === "dark" ? "light" : "dark"} mode
          </button>
        </div>
      </section>

      {/* ── Contact info ── */}
      <section className="settings-section">
        <h3>Contact info</h3>
        <p className="text-muted settings-note">
          Your email is used for password reset links, two-factor authentication codes,
          and to export your journals before your account is deleted for inactivity.
          Your phone number is only ever shared with you via email from support.
        </p>
        <form onSubmit={handleSaveContact}>
          <div className="field">
            <label htmlFor="s-email">Email</label>
            <input
              id="s-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="optional"
            />
          </div>
          <div className="field">
            <label htmlFor="s-phone">Phone</label>
            <input
              id="s-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="optional"
            />
          </div>
          {contactMsg && <p className="settings-msg">{contactMsg}</p>}
          <button type="submit" className="btn-primary" disabled={contactLoading}>
            {contactLoading ? "Saving…" : "Save"}
          </button>
        </form>
      </section>

      {/* ── Change password ── */}
      <section className="settings-section">
        <h3>Change password</h3>
        <form onSubmit={handleChangePassword}>
          <div className="field">
            <label htmlFor="s-cur-pw">Current password</label>
            <input
              id="s-cur-pw"
              type="password"
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="s-new-pw">New password</label>
            <input
              id="s-new-pw"
              type="password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="s-confirm-pw">Confirm new password</label>
            <input
              id="s-confirm-pw"
              type="password"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              autoComplete="new-password"
              required
            />
          </div>
          {pwError && <p className="field-error mb-1">{pwError}</p>}
          {pwMsg && <p className="settings-msg">{pwMsg}</p>}
          <button type="submit" className="btn-primary" disabled={pwLoading}>
            {pwLoading ? "Saving…" : "Update password"}
          </button>
        </form>
      </section>

      {/* ── Two-factor authentication ── */}
      <section className="settings-section">
        <h3>Two-factor authentication</h3>
        <p className="text-muted settings-note">
          When enabled, signing in also requires a 6-digit code sent to your email.
          You need an email address on file to use this.
        </p>
        {!user?.email && !email.trim() && (
          <p className="settings-warn">Add an email address above before enabling 2FA.</p>
        )}
        <div className="settings-row">
          <span className={user?.two_fa_enabled ? "settings-2fa-on" : ""}>
            {user?.two_fa_enabled ? "Enabled" : "Disabled"}
          </span>
          <button
            className={user?.two_fa_enabled ? "btn-ghost" : "btn-primary"}
            onClick={handleToggle2fa}
            disabled={twoFaLoading || (!user?.email && !email.trim())}
          >
            {twoFaLoading ? "…" : user?.two_fa_enabled ? "Disable 2FA" : "Enable 2FA"}
          </button>
        </div>
        {twoFaMsg && <p className="settings-msg mt-1">{twoFaMsg}</p>}
      </section>

      {/* ── Delete account ── */}
      <section className="settings-section settings-section--danger">
        <h3>Account</h3>
        <p className="text-muted settings-note">
          Deleting your account is permanent and immediate. All your journals and data
          will be erased. If you have an email on file, your entries will be sent to
          you first.
        </p>
        {!deleteConfirm ? (
          <button className="btn-danger" onClick={() => setDeleteConfirm(true)}>
            Delete my account
          </button>
        ) : (
          <div className="settings-delete-confirm">
            <p>Are you sure? This cannot be undone.</p>
            <div className="flex gap-1 mt-1">
              <button className="btn-danger" onClick={handleDeleteAccount}>
                Yes, delete everything
              </button>
              <button className="btn-ghost" onClick={() => setDeleteConfirm(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>
      </div>
    </div>
  );
}
