import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { DHAKA_SPOTS, EMERGENCY_TYPES, ISSUE_TYPES } from "../constants";
import ChatBox from "./ChatBox";

export default function CitizenPortal({ user, notify, onUserRefresh }) {
  const [section, setSection] = useState("reports");
  const [reportSub, setReportSub] = useState("submit");
  const [emergencySub, setEmergencySub] = useState("sos");
  const [rewardsSub, setRewardsSub] = useState("profile");
  const [aiSub, setAiSub] = useState("chat");

  const [reports, setReports] = useState([]);
  const [reportFilter, setReportFilter] = useState("ALL");
  const [routes, setRoutes] = useState([]);
  const [sosList, setSosList] = useState([]);
  const [ambulances, setAmbulances] = useState([]);
  const [nearbyStations, setNearbyStations] = useState([]);
  const [hotlines, setHotlines] = useState([]);
  const [hotlineSearch, setHotlineSearch] = useState("");
  const [profileStats, setProfileStats] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);

  const [busy, setBusy] = useState(false);
  const [location, setLocation] = useState(null);
  const [sosLocation, setSosLocation] = useState(null);
  const [selectedSpot, setSelectedSpot] = useState("");
  const [customRoute, setCustomRoute] = useState(false);

  const loadReports = useCallback(async () => {
    try {
      const result = await api("/api/v1/observations?limit=50");
      setReports(result.observations);
    } catch (error) {
      if (error.status !== 401) notify(error.message, true);
    }
  }, [notify]);

  const loadRoutes = useCallback(async () => {
    try {
      const res = await api("/api/v1/routes");
      setRoutes(res.routes);
    } catch (error) {
      notify(error.message, true);
    }
  }, [notify]);

  const loadEmergencyData = useCallback(async () => {
    try {
      const [sosRes, ambRes, hotRes] = await Promise.all([
        api("/api/v1/emergency/requests/my"),
        api("/api/v1/ambulances/available"),
        api("/api/v1/emergency/contacts"),
      ]);
      setSosList(sosRes.requests);
      setAmbulances(ambRes.ambulances);
      setHotlines(hotRes.contacts);
    } catch (error) {
      if (error.status !== 401) notify(error.message, true);
    }
  }, [notify]);

  const loadRewardsData = useCallback(async () => {
    try {
      const [statsRes, lbRes] = await Promise.all([
        api("/api/v1/citizen/profile-stats"),
        api("/api/v1/game/leaderboard"),
      ]);
      setProfileStats(statsRes);
      setLeaderboard(lbRes.leaderboard);
    } catch (error) {
      if (error.status !== 401) notify(error.message, true);
    }
  }, [notify]);

  useEffect(() => {
    loadReports();
    loadRoutes();
    loadEmergencyData();
    loadRewardsData();
  }, [loadReports, loadRoutes, loadEmergencyData, loadRewardsData]);

  function captureGeo(setter) {
    if (!navigator.geolocation) {
      notify("এই ব্রাউজারে অবস্থান-সুবিধা নেই। নিচের এলাকা তালিকা থেকে বেছে নিন।", true);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => setter({ latitude: coords.latitude, longitude: coords.longitude }),
      () => notify("ব্রাউজার GPS অনুমতি দেয়নি — নিচের ঢাকা এলাকা তালিকা ব্যবহার করতে পারেন।", true),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }

  async function submitReport(event) {
    event.preventDefault();
    if (!location) {
      notify("রিপোর্ট পাঠাতে আগে অবস্থান দিন বা ঢাকা এলাকা বেছে নিন।", true);
      return;
    }
    setBusy(true);
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const payload = {
      ...values,
      reporter_id: user.id,
      latitude: Number(location.latitude),
      longitude: Number(location.longitude),
    };
    if (!payload.image_url) delete payload.image_url;
    try {
      await api("/api/v1/observations", { method: "POST", body: JSON.stringify(payload) });
      notify("রিপোর্ট জমা হয়েছে (+20 XP)। Police portal-এ যাচাইয়ের পর অবস্থা দেখা যাবে।");
      form.reset();
      setLocation(null);
      setSelectedSpot("");
      await Promise.all([loadReports(), loadRewardsData()]);
      if (onUserRefresh) onUserRefresh();
      setReportSub("history");
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function submitSos(event) {
    event.preventDefault();
    const loc = sosLocation || { latitude: 23.7389, longitude: 90.3958 };
    setBusy(true);
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    try {
      await api("/api/v1/emergency/requests", {
        method: "POST",
        body: JSON.stringify({
          ...values,
          latitude: Number(loc.latitude),
          longitude: Number(loc.longitude),
        }),
      });
      notify("জরুরি অ্যাম্বুলেন্স / SOS অনুরোধ পাঠানো হয়েছে। তাৎক্ষণিক বিপদে ৯৯৯-এ কল করুন।");
      form.reset();
      await loadEmergencyData();
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function cancelSos(id) {
    try {
      await api(`/api/v1/emergency/requests/${id}/cancel`, { method: "POST" });
      notify("অনুরোধ বাতিল করা হয়েছে।");
      await loadEmergencyData();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function searchStations(lat, lon) {
    try {
      const res = await api(`/api/v1/stations/nearby?latitude=${lat}&longitude=${lon}`);
      setNearbyStations(res.stations);
      if (!res.stations.length) {
        notify("এই মুহূর্তে ডেটাবেসে অ্যাডমিন-যাচাইকৃত থানা নেই।", true);
      }
    } catch (error) {
      notify(error.message, true);
    }
  }

  const filteredReports = reports.filter((r) =>
    reportFilter === "ALL" ? true : r.status === reportFilter
  );
  const filteredHotlines = hotlines.filter((h) =>
    !hotlineSearch.trim()
      ? true
      : `${h.service_name} ${h.phone_number} ${h.situations}`
          .toLowerCase()
          .includes(hotlineSearch.toLowerCase())
  );

  return (
    <>
      <section className="emergency-strip">
        <div className="emergency-icon">!</div>
        <div>
          <small>তাৎক্ষণিক বিপদ?</small>
          <strong>চ্যাটের উত্তরের অপেক্ষা করবেন না — সরাসরি ৯৯৯-এ কল করুন অথবা নিচের অ্যাম্বুলেন্স SOS ব্যবহার করুন।</strong>
        </div>
        <div className="strip-actions">
          <button
            type="button"
            className="button button-outline"
            onClick={() => {
              setSection("emergency");
              setEmergencySub("sos");
            }}
          >
            🚑 অ্যাম্বুলেন্স SOS
          </button>
          <a href="tel:999" className="button emergency-button">৯৯৯ কল <span>↗</span></a>
        </div>
      </section>

      <nav className="portal-section-nav" aria-label="Citizen Sections">
        <button className={`section-tab ${section === "reports" ? "active" : ""}`} onClick={() => setSection("reports")}>
          ০১ · যাতায়াত রিপোর্ট ও রুট
        </button>
        <button className={`section-tab ${section === "emergency" ? "active" : ""}`} onClick={() => setSection("emergency")}>
          ০২ · জরুরি ও অ্যাম্বুলেন্স ({ambulances.length} প্রস্তুত)
        </button>
        <button className={`section-tab ${section === "rewards" ? "active" : ""}`} onClick={() => setSection("rewards")}>
          ০৩ · অর্জন ও লিডারবোর্ড
        </button>
        <button className={`section-tab ${section === "ai" ? "active" : ""}`} onClick={() => setSection("ai")}>
          ০৪ · সুরক্ষা সহায়তা AI
        </button>
      </nav>

      {section === "reports" && (
        <div className="section-block">
          <div className="subsection-pills" role="tablist">
            <button className={`sub-pill ${reportSub === "submit" ? "active" : ""}`} onClick={() => setReportSub("submit")}>
              নতুন রিপোর্ট জমা
            </button>
            <button className={`sub-pill ${reportSub === "history" ? "active" : ""}`} onClick={() => setReportSub("history")}>
              আমার রিপোর্টসমূহ ({reports.length})
            </button>
            <button className={`sub-pill ${reportSub === "routes" ? "active" : ""}`} onClick={() => setReportSub("routes")}>
              রুট ও ভাড়া গাইড ({routes.length})
            </button>
          </div>

          {reportSub === "submit" && (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">CITIZEN / REPORT SUBMISSION</div><h2>বাস যাতায়াতের সমস্যা জানান</h2></div>
                <span className="panel-number">+20 XP</span>
              </div>
              <p className="muted">আপনার রিপোর্ট অন্য নাগরিকদের কাছে প্রকাশ করা হয় না; শুধুমাত্র যাচাইয়ের জন্য ট্রাফিক পুলিশ ও অ্যাডমিন দেখতে পান।</p>
              <form className="form-stack report-form" onSubmit={submitReport}>
                <div className="form-grid-2">
                  <label>বাস নম্বর
                    <input name="bus_number" required maxLength="50" placeholder="যেমন: ঢাকা মেট্রো-ব ১১-১২৩৪" />
                  </label>
                  <label>সমস্যার ধরন
                    <select name="issue_type" required>
                      {ISSUE_TYPES.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                    </select>
                  </label>
                </div>

                <label>রুট নির্বাচন করুন
                  {!customRoute && routes.length > 0 ? (
                    <select name="route_name" required>
                      {routes.map((r) => <option key={r.id} value={r.route_name}>{r.route_name} ({r.fare_range_bdt})</option>)}
                    </select>
                  ) : (
                    <input name="route_name" required maxLength="150" placeholder="যেমন: মিরপুর ১ – ফার্মগেট" />
                  )}
                </label>
                <label className="inline-check">
                  <input type="checkbox" checked={customRoute} onChange={(e) => setCustomRoute(e.target.checked)} />
                  তালিকার বাইরে অন্য রুট লিখুন
                </label>

                <label>বিস্তারিত বিবরণ (ঐচ্ছিক)
                  <textarea name="description" maxLength="1000" placeholder="ঘটনার সংক্ষিপ্ত বিবরণ লিখুন…" />
                </label>

                <label>ছবির লিংক <span className="field-hint">ঐচ্ছিক</span>
                  <input name="image_url" type="url" maxLength="2048" placeholder="https://…" />
                </label>

                <div className="location-row">
                  <div>
                    <strong>রিপোর্টের অবস্থান</strong>
                    <small>
                      {location
                        ? `${Number(location.latitude).toFixed(5)}, ${Number(location.longitude).toFixed(5)}`
                        : "GPS বা নিচের এলাকা থেকে অবস্থান বেছে নিন"}
                    </small>
                  </div>
                  <div className="location-controls">
                    <select
                      value={selectedSpot}
                      onChange={(e) => {
                        setSelectedSpot(e.target.value);
                        const spot = DHAKA_SPOTS.find((s) => s.label === e.target.value);
                        if (spot) setLocation({ latitude: spot.lat, longitude: spot.lon });
                      }}
                    >
                      <option value="">এলাকা বাছাই করুন…</option>
                      {DHAKA_SPOTS.map((s) => <option key={s.label} value={s.label}>{s.label}</option>)}
                    </select>
                    <button className="button button-outline" type="button" onClick={() => captureGeo(setLocation)}>
                      {location ? "অবস্থান নেওয়া হয়েছে" : "GPS ব্যবহার করুন"}
                    </button>
                  </div>
                </div>
                <button className="button button-primary full-button" disabled={busy}>
                  {busy ? "জমা হচ্ছে…" : "নিরাপদে রিপোর্ট জমা দিন"}<span>→</span>
                </button>
              </form>
            </section>
          )}

          {reportSub === "history" && (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">PRIVATE / YOUR REPORTS</div><h2>আপনার জমা দেওয়া রিপোর্ট</h2></div>
                <div className="filter-pills">
                  {[["ALL", "সব"], ["PENDING", "যাচাই চলছে"], ["VERIFIED", "যাচাইকৃত"], ["REJECTED", "প্রত্যাখ্যাত"]].map(([val, lbl]) => (
                    <button key={val} className={`filter-chip ${reportFilter === val ? "active" : ""}`} onClick={() => setReportFilter(val)}>
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              {filteredReports.length ? (
                <ul className="detail-list">
                  {filteredReports.map((report) => (
                    <li key={report.id} className="detail-card">
                      <div className="detail-card-top">
                        <span className={`status-pill status-${report.status?.toLowerCase()}`}>
                          {report.status === "PENDING" ? "যাচাই চলছে" : report.status === "VERIFIED" ? "যাচাইকৃত (+10 XP)" : "প্রত্যাখ্যাত"}
                        </span>
                        <small className="muted-mono">{report.bus_number}</small>
                      </div>
                      <h3>{ISSUE_TYPES.find(([v]) => v === report.issue_type)?.[1] || report.issue_type}</h3>
                      <p className="muted">{report.route_name}</p>
                      {report.description && <p className="card-note">{report.description}</p>}
                      {report.status !== "PENDING" && (
                        <div className="review-meta">
                          {Number(report.fine_amount_bdt) > 0 && <span>জরিমানা: ৳{report.fine_amount_bdt}</span>}
                          {report.review_note && <span>পুলিশ নোট: {report.review_note}</span>}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="empty-state"><span>↗</span><p>এই ফিল্টারে কোনো রিপোর্ট নেই।</p></div>
              )}
            </section>
          )}

          {reportSub === "routes" && (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">DHAKA BUS ROUTES & FARE GUIDE</div><h2>সক্রিয় রুট ও নির্ধারিত ভাড়া</h2></div>
                <span className="count-badge">{routes.length}</span>
              </div>
              <div className="cards-grid-2">
                {routes.map((r) => (
                  <article className="info-card" key={r.id}>
                    <div className="info-card-top">
                      <strong>{r.route_name}</strong>
                      <span className="badge-soft">{r.fare_range_bdt}</span>
                    </div>
                    <p>{r.start_point} → {r.end_point} · দূরত্ব: {r.distance_km} কিমি</p>
                    <small>এই রুটে মোট নাগরিক রিপোর্ট: {r.total_reports} টি</small>
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {section === "emergency" && (
        <div className="section-block">
          <div className="subsection-pills" role="tablist">
            <button className={`sub-pill ${emergencySub === "sos" ? "active" : ""}`} onClick={() => setEmergencySub("sos")}>
              অ্যাম্বুলেন্স ও SOS অনুরোধ
            </button>
            <button className={`sub-pill ${emergencySub === "fleet" ? "active" : ""}`} onClick={() => setEmergencySub("fleet")}>
              উপলব্ধ অ্যাম্বুলেন্স ({ambulances.length})
            </button>
            <button className={`sub-pill ${emergencySub === "stations" ? "active" : ""}`} onClick={() => setEmergencySub("stations")}>
              নিকটস্থ থানা খুঁজুন
            </button>
            <button className={`sub-pill ${emergencySub === "hotlines" ? "active" : ""}`} onClick={() => setEmergencySub("hotlines")}>
              জরুরি হটলাইন ({hotlines.length})
            </button>
          </div>

          {emergencySub === "sos" && (
            <div className="content-grid">
              <section className="panel">
                <div className="panel-heading">
                  <div><div className="section-kicker">AMBULANCE & SOS DISPATCH</div><h2>অ্যাম্বুলেন্স / SOS কল করুন</h2></div>
                </div>
                <form className="form-stack report-form" onSubmit={submitSos}>
                  <label>জরুরি সেবার ধরন
                    <select name="emergency_type" defaultValue="AMBULANCE">
                      {EMERGENCY_TYPES.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
                    </select>
                  </label>
                  <label>পিকআপ ঠিকানা
                    <input name="pickup_address" required minLength="3" placeholder="যেমন: শাহবাগ মোড়, বঙ্গবন্ধু মেডিকেলের সামনে" />
                  </label>
                  <div className="form-grid-2">
                    <label>এলাকা / জোন
                      <input name="zone" placeholder="শাহবাগ" />
                    </label>
                    <label>যোগাযোগের ফোন নম্বর
                      <input name="contact_phone" required defaultValue={user.phone || ""} placeholder="+88017XXXXXXXX" />
                    </label>
                  </div>
                  <label>রোগী বা ঘটনার তথ্য
                    <textarea name="patient_note" placeholder="রোগীর অবস্থা বা দুর্ঘটনার ধরন লিখুন…" />
                  </label>
                  <div className="location-row">
                    <div>
                      <strong>SOS অবস্থান</strong>
                      <small>{sosLocation ? `${sosLocation.latitude.toFixed(5)}, ${sosLocation.longitude.toFixed(5)}` : "ঐচ্ছিক — GPS দিলে দ্রুত পৌঁছানো সহজ হয়"}</small>
                    </div>
                    <button type="button" className="button button-outline" onClick={() => captureGeo(setSosLocation)}>
                      {sosLocation ? "GPS সংযুক্ত ✓" : "GPS নিন"}
                    </button>
                  </div>
                  <button className="button button-primary full-button" disabled={busy}>
                    {busy ? "পাঠানো হচ্ছে…" : "জরুরি অ্যাম্বুলেন্স অনুরোধ পাঠান →"}
                  </button>
                </form>
              </section>

              <section className="panel">
                <div className="panel-heading">
                  <div><div className="section-kicker">YOUR SOS STATUS</div><h2>আপনার অনুরোধ ও লাইভ অবস্থা</h2></div>
                  <button className="button button-outline button-sm" onClick={loadEmergencyData}>রিফ্রেশ ↻</button>
                </div>
                {sosList.length ? (
                  <ul className="detail-list">
                    {sosList.map((item) => (
                      <li key={item.id} className="detail-card">
                        <div className="detail-card-top">
                          <span className={`status-pill status-${item.status === "COMPLETED" ? "verified" : item.status === "CANCELLED" ? "rejected" : "pending"}`}>
                            {item.status}
                          </span>
                          <small className="muted-mono">{item.emergency_type}</small>
                        </div>
                        <h3>{item.pickup_address}</h3>
                        {item.ambulance_reg ? (
                          <div className="assigned-box">
                            <strong>🚑 অ্যাম্বুলেন্স: {item.ambulance_reg} ({item.ambulance_type})</strong>
                            <p>{item.ambulance_hospital} · চালক: {item.driver_name || "নিযুক্ত"}</p>
                            {(item.driver_phone || item.ambulance_phone) && (
                              <a className="call-link" href={`tel:${item.driver_phone || item.ambulance_phone}`}>
                                📞 কল করুন: {item.driver_phone || item.ambulance_phone}
                              </a>
                            )}
                          </div>
                        ) : (
                          <p className="muted">অ্যাডমিন বা অ্যাম্বুলেন্স চালক গ্রহণের অপেক্ষায়…</p>
                        )}
                        {item.admin_note && <p className="card-note">নির্দেশনা: {item.admin_note}</p>}
                        {(item.status === "REQUESTED" || item.status === "DISPATCHED") && (
                          <button className="button button-reject button-sm" onClick={() => cancelSos(item.id)}>
                            অনুরোধ বাতিল করুন
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="empty-state"><span>🚑</span><p>আপনার কোনো সক্রিয় অ্যাম্বুলেন্স অনুরোধ নেই।</p></div>
                )}
              </section>
            </div>
          )}

          {emergencySub === "fleet" && (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">VERIFIED AMBULANCE FLEET</div><h2>বর্তমানে প্রস্তুত অ্যাম্বুলেন্সসমূহ</h2></div>
                <button className="button button-outline button-sm" onClick={loadEmergencyData}>রিফ্রেশ ↻</button>
              </div>
              {ambulances.length ? (
                <div className="cards-grid-2">
                  {ambulances.map((amb) => (
                    <article className="info-card" key={amb.id}>
                      <div className="info-card-top">
                        <strong>🚑 {amb.registration_number}</strong>
                        <span className="badge-soft">{amb.ambulance_type}</span>
                      </div>
                      <p>{amb.hospital_name} · জোন: {amb.zone}</p>
                      <p>{amb.driver_name ? `চালক: ${amb.driver_name}` : "অপারেটর প্রস্তুত"}</p>
                      <a className="call-link" href={`tel:${amb.contact_phone}`}>📞 {amb.contact_phone}</a>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="empty-state"><span>🚑</span><p>এই মুহূর্তে কোনো অ্যাম্বুলেন্স নিবন্ধিত বা প্রস্তুত নেই। জরুরি অবস্থায় ৯৯৯-এ কল করুন।</p></div>
              )}
            </section>
          )}

          {emergencySub === "stations" && (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">VERIFIED POLICE STATIONS</div><h2>নিকটস্থ যাচাইকৃত থানা খুঁজুন</h2></div>
              </div>
              <p className="muted">আপনার বর্তমান GPS অবস্থান দিয়ে অথবা ঢাকার একটি এলাকা বেছে নিকটতম অ্যাডমিন-যাচাইকৃত থানা খুঁজে বের করুন।</p>
              <div className="toolbar-row">
                <button
                  className="button button-primary"
                  onClick={() => {
                    if (!navigator.geolocation) {
                      notify("ব্রাউজারে GPS নেই। নিচের এলাকা বোতাম চাপুন।", true);
                      return;
                    }
                    navigator.geolocation.getCurrentPosition(
                      ({ coords }) => searchStations(coords.latitude, coords.longitude),
                      () => notify("GPS অনুমতি মেলেনি। এলাকা বেছে নিন।", true),
                    );
                  }}
                >
                  ◉ আমার বর্তমান অবস্থান দিয়ে খুঁজুন
                </button>
                {DHAKA_SPOTS.map((spot) => (
                  <button key={spot.label} className="button button-outline button-sm" onClick={() => searchStations(spot.lat, spot.lon)}>
                    {spot.label}
                  </button>
                ))}
              </div>
              {nearbyStations.length > 0 ? (
                <div className="cards-grid-2">
                  {nearbyStations.map((st) => (
                    <article className="info-card" key={st.id || st.name}>
                      <div className="info-card-top">
                        <strong>{st.name}</strong>
                        <span className="badge-soft">{st.distance_km} km</span>
                      </div>
                      <p>{st.address} ({st.area})</p>
                      {st.phone && <a className="call-link" href={`tel:${st.phone}`}>📞 {st.phone}</a>}
                    </article>
                  ))}
                </div>
              ) : (
                <div className="empty-state"><span>◎</span><p>উপরে অবস্থান বা এলাকা নির্বাচন করলে যাচাইকৃত থানার তালিকা এখানে দেখাবে।</p></div>
              )}
            </section>
          )}

          {emergencySub === "hotlines" && (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">NATIONAL HOTLINES</div><h2>বাংলাদেশের জরুরি হটলাইন ডিরেক্টরি</h2></div>
              </div>
              <div className="search-bar">
                <input
                  value={hotlineSearch}
                  onChange={(e) => setHotlineSearch(e.target.value)}
                  placeholder="হটলাইন বা সেবা খুঁজুন (যেমন: আগুন, নারী, ৯৯৯)…"
                />
              </div>
              <div className="hotline-list">
                <p>যাচাই বাকি নম্বর বর্তমান নাও হতে পারে। তাৎক্ষণিক বিপদে ৯৯৯-এ কল করুন।</p>
                {filteredHotlines.map((hotline) => (
                  <article key={hotline.code}>
                    <span><strong>{hotline.service_name}</strong><small>{hotline.situations}</small></span>
                    <span className="hotline-contact">
                      <a href={`tel:${hotline.phone_number}`}>{hotline.phone_number}</a>
                      <small className={hotline.verified ? "verified-label" : "unverified-label"}>
                        {hotline.verified ? "যাচাইকৃত" : "যাচাই বাকি"}
                      </small>
                      <a className="hotline-source" href={hotline.source_url} target="_blank" rel="noreferrer">উৎস</a>
                    </span>
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {section === "rewards" && (
        <div className="section-block">
          <div className="subsection-pills" role="tablist">
            <button className={`sub-pill ${rewardsSub === "profile" ? "active" : ""}`} onClick={() => setRewardsSub("profile")}>
              আমার প্রোফাইল ও ব্যাজ
            </button>
            <button className={`sub-pill ${rewardsSub === "leaderboard" ? "active" : ""}`} onClick={() => setRewardsSub("leaderboard")}>
              নাগরিক লিডারবোর্ড
            </button>
          </div>

          {rewardsSub === "profile" && profileStats && (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">CIVIC PROFILE & BADGES</div><h2>{profileStats.level_title} · Level {profileStats.current_level}</h2></div>
                <span className="panel-number">{profileStats.total_points} XP</span>
              </div>
              <div className="xp-progress-wrap">
                <div className="xp-progress-label">
                  <span>পরবর্তী লেভেলের অগ্রগতি</span>
                  <span>{profileStats.progress_pct}% ({profileStats.total_points} / {profileStats.next_level_points} XP)</span>
                </div>
                <div className="xp-bar"><div style={{ width: `${profileStats.progress_pct}%` }} /></div>
              </div>
              <div className="mini-stats-grid">
                <div className="mini-stat"><small>মোট রিপোর্ট</small><strong>{profileStats.total_reports}</strong></div>
                <div className="mini-stat"><small>যাচাইকৃত রিপোর্ট</small><strong>{profileStats.verified_reports}</strong></div>
                <div className="mini-stat"><small>অপেক্ষমাণ</small><strong>{profileStats.pending_reports}</strong></div>
                <div className="mini-stat"><small>বোনাস পয়েন্ট</small><strong>+{profileStats.bonus_points}</strong></div>
              </div>
              <h3 className="sub-heading">অর্জিত নাগরিক ব্যাজ</h3>
              <div className="badge-grid">
                {profileStats.badges.map((b) => (
                  <div key={b.code} className={`civic-badge ${b.earned ? "earned" : ""}`}>
                    <span>{b.earned ? "★" : "☆"}</span>
                    <strong>{b.label}</strong>
                    <small>{b.earned ? "অর্জিত" : "অপেক্ষমাণ"}</small>
                  </div>
                ))}
              </div>
            </section>
          )}

          {rewardsSub === "leaderboard" && (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">ANONYMIZED LEADERBOARD</div><h2>শীর্ষ সচেতন নাগরিকবৃন্দ</h2></div>
                <button className="button button-outline button-sm" onClick={loadRewardsData}>রিফ্রেশ ↻</button>
              </div>
              <p className="muted">প্রাইভেসি রক্ষায় নাগরিকদের আসল নাম প্রকাশ করা হয় না।</p>
              <ul className="report-list">
                {leaderboard.map((row) => (
                  <li key={row.rank} className={row.is_self ? "highlight-row" : ""}>
                    <span className="rank-chip">#{row.rank}</span>
                    <div>
                      <strong>{row.display_name}</strong>
                      <small>Level {row.current_level} · {row.level_title}</small>
                    </div>
                    <span className="status-text">{row.total_points} XP</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {section === "ai" && (
        <div className="section-block">
          <div className="subsection-pills" role="tablist">
            <button className={`sub-pill ${aiSub === "chat" ? "active" : ""}`} onClick={() => setAiSub("chat")}>
              এনক্রিপ্টেড AI চ্যাট
            </button>
            <button className={`sub-pill ${aiSub === "guides" ? "active" : ""}`} onClick={() => setAiSub("guides")}>
              জরুরি ও জিডি গাইড
            </button>
          </div>
          {aiSub === "chat" ? (
            <ChatBox role={user.user_role} notify={notify} />
          ) : (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">QUICK SAFETY GUIDES</div><h2>সাধারণ জরুরি ও আইনি পদক্ষেপ</h2></div>
              </div>
              <div className="cards-grid-2">
                <article className="info-card">
                  <strong>অনলাইনে জিডি (General Diary)</strong>
                  <p>থানায় না গিয়েও হারানো কাগজ বা সাধারণ বিষয়ে বাংলাদেশ পুলিশের অনলাইন জিডি পোর্টালে আবেদন করা যায়।</p>
                  <a className="call-link" href="https://gd.police.gov.bd/" target="_blank" rel="noreferrer">gd.police.gov.bd ↗</a>
                </article>
                <article className="info-card">
                  <strong>ফোন বা মানিব্যাগ চুরি হলে</strong>
                  <p>নিরাপদ স্থানে গিয়ে সময় ও জায়গা লিখে রাখুন, SIM ও মোবাইল ব্যাংকিং ব্লক করুন এবং IMEI নম্বরসহ থানায় জিডি করুন।</p>
                </article>
                <article className="info-card">
                  <strong>বাসে হয়রানি বা অতিরিক্ত ভাড়া</strong>
                  <p>সরাসরি ঝামেলায় না জড়িয়ে বাস নম্বর ও রুট লিখে SmartTransit-এ রিপোর্ট করুন; তাৎক্ষণিক বিপদে ৯৯৯-এ কল করুন।</p>
                </article>
                <article className="info-card">
                  <strong>সড়ক দুর্ঘটনায় করণীয়</strong>
                  <p>নিজের নিরাপত্তা নিশ্চিত করে ৯৯৯-এ কল করুন এবং উপরের "অ্যাম্বুলেন্স ও SOS" সেকশন থেকে অ্যাম্বুলেন্স কল করুন।</p>
                </article>
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}
