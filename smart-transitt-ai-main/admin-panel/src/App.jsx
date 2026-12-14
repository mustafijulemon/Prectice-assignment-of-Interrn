import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import OverviewSection from "./components/OverviewSection";
import RegistrationSection from "./components/RegistrationSection";
import OperationsSection from "./components/OperationsSection";
import DirectorySection from "./components/DirectorySection";
import AnnouncementsSection from "./components/AnnouncementsSection";

const USER_PORTAL_URL = import.meta.env.VITE_USER_PORTAL_URL || "http://127.0.0.1:5173";

function useNotice() {
  const [notice, setNotice] = useState(null);
  const notify = useCallback((message, isError = false) => {
    setNotice({ message, isError });
    window.clearTimeout(notify.timeout);
    notify.timeout = window.setTimeout(() => setNotice(null), 5000);
  }, []);
  return [notice, notify];
}

export default function App() {
  const [adminEmail, setAdminEmail] = useState(null);
  const [configured, setConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [section, setSection] = useState("overview");
  const [notice, notify] = useNotice();

  useEffect(() => {
    let active = true;
    api("/api/v1/admin/session")
      .then((res) => {
        if (active) {
          setConfigured(res.configured);
          setAdminEmail(res.admin_email);
        }
      })
      .catch((err) => {
        if (active) notify(err.message, true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [notify]);

  async function signIn(event) {
    event.preventDefault();
    setBusy(true);
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const res = await api("/api/v1/admin/login", {
        method: "POST",
        body: JSON.stringify(values),
      });
      setAdminEmail(res.admin_email);
      notify("Admin Control Center-এ প্রবেশ সফল হয়েছে।");
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    try {
      await api("/api/v1/admin/logout", { method: "POST" });
    } catch (error) {
      notify(error.message, true);
    } finally {
      setAdminEmail(null);
    }
  }

  if (loading) {
    return <main className="loading-screen">SmartTransit Admin Control Center লোড হচ্ছে…</main>;
  }

  return (
    <div className="admin-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">ADM</span>
          <div>
            <strong>SMART<span>TRANSIT</span> ADMIN</strong>
            <small>স্বতন্ত্র সিস্টেম কন্ট্রোল প্যানেল · URL 2</small>
          </div>
        </div>
        <div className="topbar-actions">
          <a className="url-pill" href={USER_PORTAL_URL} target="_blank" rel="noreferrer">
            মূল ইউজার পোর্টাল (URL 1) ↗
          </a>
          {adminEmail && (
            <>
              <span className="user-chip">{adminEmail}</span>
              <button className="button button-outline button-sm" onClick={signOut}>লগ আউট</button>
            </>
          )}
        </div>
      </header>

      {!configured ? (
        <main className="auth-wrap">
          <section className="auth-card">
            <div className="section-kicker">ADMIN / SETUP REQUIRED</div>
            <h1>Admin পাসওয়ার্ড সেটআপ করুন</h1>
            <p className="muted">প্রথমে প্রজেক্ট ফোল্ডারে নিচের কমান্ডটি চালিয়ে গোপন Admin পাসওয়ার্ড সেট করুন, তারপর Backend রিস্টার্ট করুন:</p>
            <pre className="admin-command">.\.venv\Scripts\python.exe backend\configure_admin.py</pre>
          </section>
        </main>
      ) : !adminEmail ? (
        <main className="auth-wrap">
          <section className="auth-card">
            <div className="section-kicker">SECURE ACCESS / SYSTEM ADMIN</div>
            <h1>প্রশাসক প্রবেশ</h1>
            <p className="muted">এখান থেকে পুলিশ, বাস চালক, অ্যাম্বুলেন্স নিবন্ধন এবং পুরো SmartTransit সিস্টেম নিয়ন্ত্রণ করা হয়।</p>
            <form className="form-stack" onSubmit={signIn}>
              <label>Admin Email
                <input name="email" type="email" required placeholder="admin@example.com" autoComplete="username" />
              </label>
              <label>Password
                <input name="password" type="password" required autoComplete="current-password" />
              </label>
              <label>Authenticator code
                <input
                  name="totp_code"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  minLength="6"
                  maxLength="6"
                  required
                  autoComplete="one-time-code"
                  placeholder="6-digit code"
                />
              </label>
              <p className="muted">Use the current code from your authenticator app.</p>
              <p className="muted">
                Lost your password or device? On .env-based deployments, run
                backend\configure_admin.py to rotate credentials and enroll a new
                authenticator. For hosted deployments, rotate the admin environment values.
              </p>
              <button className="button button-primary full-button" disabled={busy}>
                {busy ? "যাচাই হচ্ছে…" : "Admin Control Center-এ প্রবেশ →"}
              </button>
            </form>
          </section>
        </main>
      ) : (
        <div className="admin-layout">
          <aside className="sidebar" aria-label="Admin Navigation">
            <button className={`nav-item ${section === "overview" ? "active" : ""}`} onClick={() => setSection("overview")}>
              <span>📊 ড্যাশবোর্ড অভারভিউ</span>
            </button>
            <button className={`nav-item ${section === "registration" ? "active" : ""}`} onClick={() => setSection("registration")}>
              <span>🪪 পুলিশ · ড্রাইভার · অ্যাম্বুলেন্স</span>
            </button>
            <button className={`nav-item ${section === "operations" ? "active" : ""}`} onClick={() => setSection("operations")}>
              <span>🚑 SOS ডিসপ্যাচ ও অপারেশন</span>
            </button>
            <button className={`nav-item ${section === "directory" ? "active" : ""}`} onClick={() => setSection("directory")}>
              <span>🗺️ থানা, হটলাইন ও AI</span>
            </button>
            <button className={`nav-item ${section === "announcements" ? "active" : ""}`} onClick={() => setSection("announcements")}>
              <span>📢 সিস্টেম নোটিশ</span>
            </button>
          </aside>

          <main>
            {section === "overview" && <OverviewSection notify={notify} onNavigate={setSection} />}
            {section === "registration" && <RegistrationSection notify={notify} />}
            {section === "operations" && <OperationsSection notify={notify} />}
            {section === "directory" && <DirectorySection notify={notify} />}
            {section === "announcements" && <AnnouncementsSection notify={notify} />}
          </main>
        </div>
      )}

      <footer className="footer">
        <span>SMARTTRANSIT · Standalone Admin Control Center (Port 5174)</span>
        <span>Decoupled Backend API (Port 8000) · User Portal (Port 5173)</span>
      </footer>

      {notice && (
        <div className={`notice ${notice.isError ? "notice-error" : ""}`} role="status">
          {notice.message}
        </div>
      )}
    </div>
  );
}
