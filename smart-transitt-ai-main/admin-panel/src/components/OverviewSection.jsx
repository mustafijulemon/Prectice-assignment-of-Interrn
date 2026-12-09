import { useCallback, useEffect, useState } from "react";
import { api } from "../api";

export default function OverviewSection({ notify, onNavigate }) {
  const [data, setData] = useState(null);
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [overview, healthRes] = await Promise.all([
        api("/api/v1/admin/overview"),
        api("/api/v1/health"),
      ]);
      setData(overview);
      setHealth(healthRes);
    } catch (error) {
      notify(error.message, true);
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading || !data) {
    return <div className="panel"><p className="muted">সিস্টেমের তথ্য লোড হচ্ছে…</p></div>;
  }

  const m = data.metrics;
  return (
    <div className="main-area">
      <div className="section-header">
        <div>
          <div className="section-kicker">COMMAND CENTER / LIVE OVERVIEW</div>
          <h1>SmartTransit সিস্টেম নিয়ন্ত্রণ কেন্দ্র</h1>
        </div>
        <button className="button button-outline" onClick={load}>রিফ্রেশ ↻</button>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <small>মোট নাগরিক (Citizens)</small>
          <strong>{m.citizens}</strong>
          <span>সক্রিয় জনসাধারণ</span>
        </div>
        <div className="kpi-card">
          <small>ট্রাফিক পুলিশ (Police)</small>
          <strong>{m.police}</strong>
          <span>নিবন্ধিত কর্মকর্তা</span>
        </div>
        <div className="kpi-card">
          <small>বাস চালক (Bus Drivers)</small>
          <strong>{m.drivers}</strong>
          <span>{m.completed_driver_trips} সম্পন্ন প্রশিক্ষণ ট্রিপ</span>
        </div>
        <div className="kpi-card">
          <small>অ্যাম্বুলেন্স বহর (Ambulances)</small>
          <strong>{m.ambulances_available} / {m.ambulances_total}</strong>
          <span>উপলব্ধ · {m.ambulances_on_duty} ডিউটিতে · {m.ambulance_drivers} চালক</span>
        </div>
        <div className={`kpi-card ${m.sos_requested > 0 ? "danger" : ""}`}>
          <small>জরুরি SOS / অ্যাম্বুলেন্স কল</small>
          <strong>{m.sos_requested} অপেক্ষমাণ</strong>
          <span>{m.sos_active} চলমান · {m.sos_completed} সম্পন্ন</span>
        </div>
        <div className={`kpi-card ${m.reports_pending > 0 ? "warn" : ""}`}>
          <small>যাতায়াত রিপোর্ট (Reports)</small>
          <strong>{m.reports_pending} পেন্ডিং</strong>
          <span>{m.reports_verified} যাচাইকৃত · ৳{m.total_fines_bdt.toLocaleString()} জরিমানা</span>
        </div>
        <div className="kpi-card">
          <small>সক্রিয় বাস রুট</small>
          <strong>{m.active_routes}</strong>
          <span>ঢাকা মেট্রো রুট</span>
        </div>
        <div className="kpi-card">
          <small>যাচাইকৃত থানা ও নোটিশ</small>
          <strong>{m.verified_stations} থানা</strong>
          <span>{m.active_announcements} সক্রিয় সিস্টেম নোটিশ</span>
        </div>
      </div>

      <div className="grid-2">
        <section className="panel">
          <div className="panel-top">
            <div>
              <div className="section-kicker">RECENT SOS</div>
              <h2>সাম্প্রতিক জরুরি ও অ্যাম্বুলেন্স অনুরোধ</h2>
            </div>
            <button className="button button-outline button-sm" onClick={() => onNavigate("operations")}>
              ডিসপ্যাচ দেখুন →
            </button>
          </div>
          {data.recent_emergencies.length ? (
            <div className="item-list">
              {data.recent_emergencies.map((item) => (
                <div className="item-card" key={item.id}>
                  <div>
                    <span className={`badge ${item.status === "REQUESTED" ? "badge-red" : "badge-teal"}`}>
                      {item.status}
                    </span>
                    <h3>{item.emergency_type} · {item.pickup_address}</h3>
                    <p>{item.requester_name} · {item.contact_phone} {item.ambulance_reg ? `· 🚑 ${item.ambulance_reg}` : ""}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">এখন কোনো জরুরি SOS অনুরোধ নেই।</p>
          )}
        </section>

        <section className="panel">
          <div className="panel-top">
            <div>
              <div className="section-kicker">RECENT STAFF & HEALTH</div>
              <h2>সাম্প্রতিক স্টাফ ও সিস্টেম স্ট্যাটাস</h2>
            </div>
            <span className="badge badge-teal">
              API: {health?.status?.toUpperCase()} · DB: {health?.database?.toUpperCase()}
            </span>
          </div>
          {data.recent_staff.length ? (
            <div className="item-list">
              {data.recent_staff.map((staff) => (
                <div className="item-card" key={staff.id}>
                  <div>
                    <span className="badge badge-blue">{staff.user_role}</span>{" "}
                    {!staff.is_active && <span className="badge badge-red">SUSPENDED</span>}
                    <h3>{staff.full_name}</h3>
                    <p>{staff.email} · {staff.phone}</p>
                    {(staff.assigned_zone || staff.assigned_vehicle || staff.badge_number) && (
                      <p>
                        {staff.badge_number ? `ব্যাজ: ${staff.badge_number} · ` : ""}
                        {staff.assigned_vehicle ? `গাড়ি: ${staff.assigned_vehicle} · ` : ""}
                        {staff.assigned_zone || ""}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">এখনো কোনো স্টাফ নিবন্ধন করা হয়নি।</p>
          )}
        </section>
      </div>
    </div>
  );
}
