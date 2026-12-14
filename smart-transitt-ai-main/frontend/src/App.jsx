import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { PORTALS } from "./constants";
import CitizenPortal from "./components/CitizenPortal";
import PolicePortal from "./components/PolicePortal";
import DriverPortal from "./components/DriverPortal";
import AmbulancePortal from "./components/AmbulancePortal";

const ADMIN_PORTAL_URL = import.meta.env.VITE_ADMIN_PORTAL_URL || "http://127.0.0.1:5174";

function useNotice() {
  const [notice, setNotice] = useState(null);
  const notify = useCallback((message, isError = false) => {
    setNotice({ message, isError });
    window.clearTimeout(notify.timeout);
    notify.timeout = window.setTimeout(() => setNotice(null), 5000);
  }, []);
  return [notice, notify];
}

function AnnouncementBanner({ announcements }) {
  if (!announcements.length) return null;
  return (
    <div className="announcement-stack" aria-live="polite">
      {announcements.map((item) => (
        <div key={item.id} className={`announcement-bar severity-${item.severity?.toLowerCase()}`}>
          <span className="announcement-tag">{item.severity}</span>
          <div>
            <strong>{item.title}</strong>
            <p>{item.message}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [portal, setPortal] = useState("CITIZEN");
  const [authMode, setAuthMode] = useState("login");
  const [loading, setLoading] = useState(true);
  const [announcements, setAnnouncements] = useState([]);
  const [publicOverview, setPublicOverview] = useState(null);
  const [notice, notify] = useNotice();

  const refreshSession = useCallback(async () => {
    try {
      const { user: account } = await api("/api/v1/auth/session");
      if (account) {
        setUser(account);
        setPortal(account.user_role);
      }
      return account;
    } catch (error) {
      if (error.status !== 401) notify(error.message, true);
      return null;
    }
  }, [notify]);

  useEffect(() => {
    let active = true;
    Promise.all([
      api("/api/v1/auth/session").catch(() => ({ user: null })),
      api("/api/v1/public/overview").catch(() => null),
    ]).then(([sessionRes, overviewRes]) => {
      if (!active) return;
      if (sessionRes?.user) {
        setUser(sessionRes.user);
        setPortal(sessionRes.user.user_role);
      }
      if (overviewRes) setPublicOverview(overviewRes);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const targetRole = user ? user.user_role : "ALL";
    api(`/api/v1/announcements?role=${encodeURIComponent(targetRole)}`)
      .then((res) => setAnnouncements(res.announcements || []))
      .catch(() => {});
  }, [user]);

  async function signOut() {
    try {
      await api("/api/v1/auth/logout", { method: "POST" });
    } catch (error) {
      notify(error.message, true);
    } finally {
      setUser(null);
      setPortal("CITIZEN");
      setAuthMode("login");
    }
  }

  if (loading) {
    return <main className="loading-screen"><span className="loader" />SmartTransit খুলছে…</main>;
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="SmartTransit home">
          <span className="brand-mark">ST</span>
          <span><strong>SMART<span>TRANSIT</span></strong><small>নিরাপদ শহর, সচেতন যাত্রা</small></span>
        </a>
        <div className="topbar-actions">
          <span className="security-label"><i /> ব্যক্তিগত ও সুরক্ষিত</span>
          {user ? (
            <>
              <span className="user-chip"><b>{user.full_name?.slice(0, 1)}</b>{user.full_name} · {PORTALS[user.user_role]?.label}</span>
              <button className="button button-quiet" onClick={signOut}>লগ আউট</button>
            </>
          ) : (
            <a className="button button-quiet" href="#login">অ্যাকাউন্টে প্রবেশ</a>
          )}
        </div>
      </header>

      <main>
        <AnnouncementBanner announcements={announcements} />
        {!user ? (
          <Landing
            portal={portal}
            setPortal={setPortal}
            authMode={authMode}
            setAuthMode={setAuthMode}
            publicOverview={publicOverview}
            onSignedIn={(account) => {
              setUser(account);
              setPortal(account.user_role);
            }}
            notify={notify}
          />
        ) : (
          <PortalHome user={user} notify={notify} onUserRefresh={refreshSession} />
        )}
      </main>

      <footer className="footer">
        <span>SMARTTRANSIT · নাগরিক, পুলিশ, চালক ও অ্যাম্বুলেন্স পোর্টাল (URL 1)</span>
        <span>
          জরুরি বিপদে <a href="tel:999">৯৯৯</a>-এ কল করুন ·{" "}
          <a href={ADMIN_PORTAL_URL} target="_blank" rel="noreferrer">অ্যাডমিন কন্ট্রোল প্যানেল (URL 2) ↗</a>
        </span>
      </footer>
      {notice && (
        <div className={`notice ${notice.isError ? "notice-error" : ""}`} role="status">
          {notice.message}
        </div>
      )}
    </div>
  );
}

function Landing({ portal, setPortal, authMode, setAuthMode, publicOverview, onSignedIn, notify }) {
  const [resetToken, setResetToken] = useState(
    () => new URLSearchParams(window.location.search).get("reset_token"),
  );
  const [recoveryMode, setRecoveryMode] = useState(false);

  return (
    <div className="landing-grid">
      <section className="welcome-panel">
        <div className="eyebrow"><span className="pulse-dot" /> DHAKA · CIVIC MOBILITY</div>
        <h1>যাত্রাপথে<br /><em>নিরাপত্তা</em> আপনার অধিকার।</h1>
        <p className="welcome-copy">
          জরুরি অ্যাম্বুলেন্স SOS, যাচাইকৃত থানার তথ্য এবং যাতায়াতের সমস্যা জানানোর জন্য
          আপনার নিজস্ব সুরক্ষিত পোর্টাল।
        </p>
        <a className="emergency-card" href="tel:999">
          <span className="emergency-icon">!</span>
          <span><small>বাংলাদেশের জাতীয় জরুরি সেবা</small><strong>৯৯৯-এ কল করুন</strong></span>
          <span className="arrow">↗</span>
        </a>
        {publicOverview && (
          <div className="public-pulse-grid">
            <div><strong>{publicOverview.available_ambulances}</strong><small>প্রস্তুত অ্যাম্বুলেন্স</small></div>
            <div><strong>{publicOverview.active_routes}</strong><small>সক্রিয় বাস রুট</small></div>
            <div><strong>{publicOverview.verified_stations}</strong><small>যাচাইকৃত থানা</small></div>
          </div>
        )}
        <div className="welcome-foot">
          <span><b>01</b> পোর্টাল নির্বাচন</span><span><b>02</b> নিরাপদে প্রবেশ</span><span><b>03</b> সহায়তা নিন</span>
        </div>
      </section>

      <section className="auth-card" id="login">
        <div className="section-kicker">SECURE ACCESS / 01</div>
        <h2>{authMode === "login" ? "আপনার পোর্টালে প্রবেশ" : "নাগরিক অ্যাকাউন্ট তৈরি"}</h2>
        <p className="muted">আপনার অ্যাকাউন্টের তথ্য ও সহায়তা আলাদা করে সুরক্ষিত রাখা হয়।</p>

        <div className="portal-selector portal-selector-4" role="tablist" aria-label="পোর্টাল নির্বাচন">
          {Object.entries(PORTALS).map(([key, item]) => (
            <button
              key={key}
              role="tab"
              aria-selected={portal === key}
              className={portal === key ? "portal-option selected" : "portal-option"}
              onClick={() => {
                setPortal(key);
                if (key !== "CITIZEN") setAuthMode("login");
              }}
            >
              <small>{item.icon}</small>{item.label}
            </button>
          ))}
        </div>
        <div className="selected-portal-note"><span className="mini-shield">✓</span>{PORTALS[portal].description}</div>

        {resetToken ? (
          <ResetPasswordForm
            token={resetToken}
            notify={notify}
            onComplete={() => {
              window.history.replaceState({}, "", "/#login");
              setResetToken(null);
              setRecoveryMode(false);
              setAuthMode("login");
            }}
          />
        ) : recoveryMode ? (
          <PasswordRecoveryForm notify={notify} />
        ) : authMode === "login" ? (
          <LoginForm portal={portal} onSignedIn={onSignedIn} notify={notify} />
        ) : (
          <RegisterForm onSignedIn={onSignedIn} notify={notify} />
        )}
        <div className="auth-switch">
          {recoveryMode ? (
            <>মনে পড়েছে? <button onClick={() => setRecoveryMode(false)}>প্রবেশ করুন</button></>
          ) : !resetToken && portal === "CITIZEN" && (
            authMode === "login" ? (
              <>
                <button onClick={() => setRecoveryMode(true)}>পাসওয়ার্ড ভুলে গেছেন?</button>
                {" · "}নতুন নাগরিক? <button onClick={() => setAuthMode("register")}>অ্যাকাউন্ট খুলুন</button>
              </>
            ) : (
              <>আগে থেকেই অ্যাকাউন্ট আছে? <button onClick={() => setAuthMode("login")}>প্রবেশ করুন</button></>
            )
          )}
        </div>
        <div className="privacy-note">
          <span>🔒</span> Police, Bus Driver ও Ambulance অ্যাকাউন্ট শুধুমাত্র স্বতন্ত্র Admin Panel থেকে নিবন্ধিত হয়।
        </div>
      </section>
    </div>
  );
}

function LoginForm({ portal, onSignedIn, notify }) {
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const result = await api("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify(values),
      });
      if (result.user.user_role !== portal) {
        await api("/api/v1/auth/logout", { method: "POST" });
        throw new Error(`এই অ্যাকাউন্টটি ${PORTALS[result.user.user_role]?.label || "অন্য"} পোর্টালের।`);
      }
      onSignedIn(result.user);
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form-stack" onSubmit={submit}>
      <label>ইমেইল
        <input name="email" type="email" autoComplete="username" required maxLength="255" placeholder="name@example.com" />
      </label>
      <label>পাসওয়ার্ড
        <input name="password" type="password" autoComplete="current-password" required maxLength="128" placeholder="আপনার পাসওয়ার্ড" />
      </label>
      <button className="button button-primary full-button" disabled={busy}>
        {busy ? "যাচাই হচ্ছে…" : `${PORTALS[portal].label} পোর্টালে প্রবেশ`}
        <span>→</span>
      </button>
    </form>
  );
}

function PasswordRecoveryForm({ notify }) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const result = await api("/api/v1/auth/password-reset/request", {
        method: "POST",
        body: JSON.stringify(values),
      });
      setSent(true);
      notify(result.message);
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form-stack" onSubmit={submit}>
      <p className="muted">আপনার অ্যাকাউন্টের ইমেইল দিন। নিবন্ধিত হলে ৩০ মিনিটের জন্য বৈধ একটি রিসেট লিংক পাঠানো হবে।</p>
      <label>ইমেইল
        <input name="email" type="email" required maxLength="255" autoComplete="email" />
      </label>
      <button className="button button-primary full-button" disabled={busy || sent}>
        {busy ? "পাঠানো হচ্ছে…" : sent ? "অনুরোধ পাঠানো হয়েছে" : "রিসেট লিংক পাঠান"}
      </button>
    </form>
  );
}

function ResetPasswordForm({ token, notify, onComplete }) {
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (values.password !== values.confirm_password) {
      notify("দুইবার দেওয়া পাসওয়ার্ড এক নয়।", true);
      return;
    }
    setBusy(true);
    try {
      const result = await api("/api/v1/auth/password-reset/complete", {
        method: "POST",
        body: JSON.stringify({ token, password: values.password }),
      });
      notify(result.message);
      onComplete();
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form-stack" onSubmit={submit}>
      <p className="muted">নতুন পাসওয়ার্ড কমপক্ষে ১২ অক্ষরের হতে হবে।</p>
      <label>নতুন পাসওয়ার্ড
        <input name="password" type="password" required minLength="12" maxLength="128" autoComplete="new-password" />
      </label>
      <label>পাসওয়ার্ড নিশ্চিত করুন
        <input name="confirm_password" type="password" required minLength="12" maxLength="128" autoComplete="new-password" />
      </label>
      <button className="button button-primary full-button" disabled={busy}>
        {busy ? "আপডেট হচ্ছে…" : "পাসওয়ার্ড আপডেট করুন"}
      </button>
    </form>
  );
}

function RegisterForm({ onSignedIn, notify }) {
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (values.password !== values.confirm_password) {
      notify("দুইবার দেওয়া পাসওয়ার্ড এক নয়।", true);
      return;
    }
    delete values.confirm_password;
    setBusy(true);
    try {
      const result = await api("/api/v1/auth/register", {
        method: "POST",
        body: JSON.stringify(values),
      });
      onSignedIn(result.user);
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form-stack" onSubmit={submit}>
      <label>পুরো নাম
        <input name="full_name" required minLength="2" maxLength="150" autoComplete="name" placeholder="আপনার নাম" />
      </label>
      <label>ইমেইল
        <input name="email" type="email" required maxLength="255" autoComplete="email" placeholder="name@example.com" />
      </label>
      <label>মোবাইল নম্বর
        <input name="phone" type="tel" required minLength="7" maxLength="30" autoComplete="tel" placeholder="+8801XXXXXXXXX" />
      </label>
      <label>পাসওয়ার্ড <span className="field-hint">কমপক্ষে ১২ অক্ষর</span>
        <input name="password" type="password" required minLength="12" maxLength="128" autoComplete="new-password" placeholder="শক্তিশালী পাসওয়ার্ড দিন" />
      </label>
      <label>পাসওয়ার্ড নিশ্চিত করুন
        <input name="confirm_password" type="password" required minLength="12" maxLength="128" autoComplete="new-password" placeholder="আবার পাসওয়ার্ড লিখুন" />
      </label>
      <button className="button button-primary full-button" disabled={busy}>
        {busy ? "অ্যাকাউন্ট তৈরি হচ্ছে…" : "নাগরিক অ্যাকাউন্ট তৈরি"}<span>→</span>
      </button>
      <p className="form-footnote">নিবন্ধনে NID বা পাসপোর্ট নম্বর চাওয়া হয় না।</p>
    </form>
  );
}

function PortalHome({ user, notify, onUserRefresh }) {
  const portal = PORTALS[user.user_role] || PORTALS.CITIZEN;
  return (
    <div className="dashboard">
      <section className="dashboard-heading">
        <div>
          <div className="section-kicker">SMARTTRANSIT / {user.user_role}</div>
          <h1>স্বাগতম, {user.full_name?.split(" ")[0]}।</h1>
          <p>{portal.description} — আপনার তথ্য আপনার অ্যাকাউন্টেই সীমাবদ্ধ।</p>
        </div>
        <div className="level-card">
          <small>{user.user_role === "CITIZEN" ? "আপনার পয়েন্ট" : "পোর্টাল অবস্থা"}</small>
          <strong>{user.user_role === "CITIZEN" ? (user.total_points || 0) : portal.icon}</strong>
          <span>{user.user_role === "CITIZEN" ? `LEVEL ${user.current_level || 1}` : user.assigned_zone || user.user_role}</span>
        </div>
      </section>

      {user.user_role === "CITIZEN" && <CitizenPortal user={user} notify={notify} onUserRefresh={onUserRefresh} />}
      {user.user_role === "POLICE" && <PolicePortal user={user} notify={notify} />}
      {user.user_role === "DRIVER" && <DriverPortal user={user} notify={notify} onUserRefresh={onUserRefresh} />}
      {user.user_role === "AMBULANCE" && <AmbulancePortal user={user} notify={notify} />}
    </div>
  );
}
