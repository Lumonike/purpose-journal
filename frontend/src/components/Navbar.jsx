import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import InfoPopup from "./InfoPopup";
import "./Navbar.css";

export default function Navbar({ user, onThemeToggle, onLogout }) {
  const [showInfo, setShowInfo] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = useNavigate();

  async function handleLogout() {
    await onLogout();
    navigate("/login");
  }

  return (
    <>
      <nav className="navbar">
        <Link to="/" className="navbar-brand">purpose journal</Link>

        <div className="navbar-actions">
          <button
            className="btn-icon"
            onClick={() => setShowInfo(true)}
            title="About this journal"
            aria-label="About"
          >?</button>

          <button
            className="btn-icon"
            onClick={onThemeToggle}
            title="Toggle theme"
            aria-label="Toggle light/dark theme"
          >
            {user?.theme === "dark" ? "☀" : "◐"}
          </button>

          <div className="navbar-menu-wrap">
            <button
              className="btn-icon navbar-user"
              onClick={() => setMenuOpen((o) => !o)}
              aria-haspopup="true"
              aria-expanded={menuOpen}
              title="Account menu"
            >
              {user?.username?.[0]?.toUpperCase() ?? "?"}
            </button>

            {menuOpen && (
              <div className="navbar-dropdown" role="menu">
                <span className="navbar-username">{user?.username}</span>
                <Link
                  to="/ffts"
                  className="navbar-dropdown-item"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                >My Fruits for Thoughts</Link>
                <Link
                  to="/settings"
                  className="navbar-dropdown-item"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                >Settings</Link>
                <hr />
                <button
                  className="navbar-dropdown-item navbar-logout"
                  role="menuitem"
                  onClick={handleLogout}
                >Sign out</button>
              </div>
            )}
          </div>
        </div>
      </nav>

      {showInfo && <InfoPopup onClose={() => setShowInfo(false)} />}
    </>
  );
}
