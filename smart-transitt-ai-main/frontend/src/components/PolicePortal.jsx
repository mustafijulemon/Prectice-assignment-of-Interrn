import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { ISSUE_TYPES } from "../constants";
import ChatBox from "./ChatBox";

export default function PolicePortal({ user, notify }) {
  const [section, setSection] = useState("review");
  const [reviewSub, setReviewSub] = useState("pending");
  const [coordSub, setCoordSub] = useState("incidents");

  const [pendingReports, setPendingReports] = useState([]);
  const [reviewedReports, setReviewedReports] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [fines, setFines] = useState({});
  const [notes, setNotes] = useState({});
  const [busyId, setBusyId] = useState(null);

  const loadData = useCallback(async () => {
    try {
      const [pendingRes, reviewedRes, incRes] = await Promise.all([
        api(`/api/v1/police/observations?user_id=${encodeURIComponent(user.id)}&status_filter=PENDING`),
        api(`/api/v1/police/observations?user_id=${encodeURIComponent(user.id)}&status_filter=REVIEWED`),
        api("/api/v1/police/emergency-incidents"),
      ]);
      setPendingReports(pendingRes.observations);
      setReviewedReports(reviewedRes.observations);
      setIncidents(incRes.incidents);
    } catch (error) {
      notify(error.message, true);
    }
  }, [user.id, notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function review(report, decision) {
    setBusyId(report.id);
    try {
      await api(`/api/v1/police/observations/${report.id}/review`, {
        method: "POST",
        body: JSON.stringify({
          reviewer_id: user.id,
          decision,
          review_note: notes[report.id] || "",
          fine_amount_bdt: decision === "VERIFIED" ? Number(fines[report.id] || 0) : 0,
        }),
      });
      notify("রিপোর্টের পর্যালোচনা, জরিমানা ও নোট সংরক্ষিত হয়েছে।");
      await loadData();
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <nav className="portal-section-nav" aria-label="Police Sections">
        <button className={`section-tab ${section === "review" ? "active" : ""}`} onClick={() => setSection("review")}>
          ০১ · রিপোর্ট পর্যালোচনা ({pendingReports.length} অপেক্ষমাণ)
        </button>
        <button className={`section-tab ${section === "coord" ? "active" : ""}`} onClick={() => setSection("coord")}>
          ০২ · জরুরি SOS ও ডিউটি ({incidents.length})
        </button>
        <button className={`section-tab ${section === "ai" ? "active" : ""}`} onClick={() => setSection("ai")}>
          ০৩ · পুলিশ সহায়তা AI
        </button>
      </nav>

      {section === "review" && (
        <div className="section-block">
          <div className="subsection-pills">
            <button className={`sub-pill ${reviewSub === "pending" ? "active" : ""}`} onClick={() => setReviewSub("pending")}>
              অপেক্ষমাণ কিউ ({pendingReports.length})
            </button>
            <button className={`sub-pill ${reviewSub === "history" ? "active" : ""}`} onClick={() => setReviewSub("history")}>
              পর্যালোচিত ইতিহাস ({reviewedReports.length})
            </button>
          </div>

          {reviewSub === "pending" && (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">POLICE / REVIEW QUEUE</div><h2>যাচাইয়ের অপেক্ষায়</h2></div>
                <button className="button button-outline" onClick={loadData}>রিফ্রেশ ↻</button>
              </div>
              {pendingReports.length ? (
                <div className="staff-list">
                  {pendingReports.map((report) => (
                    <article className="staff-report staff-report-col" key={report.id}>
                      <div className="staff-report-main">
                        <span className="case-label">CASE / {String(report.id).slice(0, 8).toUpperCase()}</span>
                        <h3>{ISSUE_TYPES.find(([value]) => value === report.issue_type)?.[1] || report.issue_type}</h3>
                        <p>{report.bus_number} · {report.route_name} · রিপোর্ট করেছেন {report.reporter_name}</p>
                        {report.description && <p className="card-note">{report.description}</p>}
                        <small>অবস্থান: {Number(report.latitude).toFixed(5)}, {Number(report.longitude).toFixed(5)}</small>
                      </div>
                      <div className="police-review-controls">
                        <input
                          type="number"
                          min="0"
                          placeholder="জরিমানা (BDT)"
                          value={fines[report.id] ?? ""}
                          onChange={(e) => setFines((f) => ({ ...f, [report.id]: e.target.value }))}
                        />
                        <input
                          placeholder="যাচাই নোট লিখুন…"
                          value={notes[report.id] ?? ""}
                          onChange={(e) => setNotes((n) => ({ ...n, [report.id]: e.target.value }))}
                        />
                        <div className="review-actions">
                          <button className="button button-approve" disabled={busyId === report.id} onClick={() => review(report, "VERIFIED")}>
                            যাচাই হয়েছে (+10 XP)
                          </button>
                          <button className="button button-reject" disabled={busyId === report.id} onClick={() => review(report, "REJECTED")}>
                            প্রত্যাখ্যান
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : <div className="empty-state"><span>✓</span><p>এখন কোনো pending রিপোর্ট নেই।</p></div>}
            </section>
          )}

          {reviewSub === "history" && (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">REVIEWED ARCHIVE</div><h2>সম্পন্ন পর্যালোচনা তালিকা</h2></div>
                <button className="button button-outline" onClick={loadData}>রিফ্রেশ ↻</button>
              </div>
              {reviewedReports.length ? (
                <ul className="detail-list">
                  {reviewedReports.map((report) => (
                    <li key={report.id} className="detail-card">
                      <div className="detail-card-top">
                        <span className={`status-pill status-${report.status?.toLowerCase()}`}>{report.status}</span>
                        <small className="muted-mono">জরিমানা: ৳{report.fine_amount_bdt}</small>
                      </div>
                      <h3>{report.bus_number} · {ISSUE_TYPES.find(([v]) => v === report.issue_type)?.[1] || report.issue_type}</h3>
                      <p className="muted">{report.route_name} · রিপোর্টকারী: {report.reporter_name}</p>
                      {report.review_note && <p className="card-note">নোট: {report.review_note}</p>}
                    </li>
                  ))}
                </ul>
              ) : <div className="empty-state"><span>ℹ</span><p>এখনো কোনো পর্যালোচিত রিপোর্ট নেই।</p></div>}
            </section>
          )}
        </div>
      )}

      {section === "coord" && (
        <div className="section-block">
          <div className="subsection-pills">
            <button className={`sub-pill ${coordSub === "incidents" ? "active" : ""}`} onClick={() => setCoordSub("incidents")}>
              লাইভ জরুরি SOS ও অ্যাম্বুলেন্স ({incidents.length})
            </button>
            <button className={`sub-pill ${coordSub === "duty" ? "active" : ""}`} onClick={() => setCoordSub("duty")}>
              আমার ডিউটি প্রোফাইল
            </button>
          </div>

          {coordSub === "incidents" && (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">TRAFFIC CLEARANCE & SOS</div><h2>চলমান সড়ক জরুরি ঘটনা</h2></div>
                <button className="button button-outline" onClick={loadData}>রিফ্রেশ ↻</button>
              </div>
              {incidents.length ? (
                <div className="cards-grid-2">
                  {incidents.map((inc) => (
                    <article className="info-card" key={inc.id}>
                      <div className="info-card-top">
                        <strong>{inc.emergency_type}</strong>
                        <span className="badge-soft">{inc.status}</span>
                      </div>
                      <p>{inc.pickup_address} {inc.zone ? `(${inc.zone})` : ""}</p>
                      {inc.patient_note && <p>{inc.patient_note}</p>}
                      <small>GPS: {Number(inc.latitude).toFixed(4)}, {Number(inc.longitude).toFixed(4)}</small>
                      {inc.ambulance_reg && <small>🚑 অ্যাম্বুলেন্স: {inc.ambulance_reg} ({inc.ambulance_hospital})</small>}
                    </article>
                  ))}
                </div>
              ) : (
                <div className="empty-state"><span>✓</span><p>এই মুহূর্তে কোনো চলমান SOS জরুরি ঘটনা নেই।</p></div>
              )}
            </section>
          )}

          {coordSub === "duty" && (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">OFFICER CREDENTIALS</div><h2>কর্মকর্তার তথ্য</h2></div>
              </div>
              <div className="mini-stats-grid">
                <div className="mini-stat"><small>কর্মকর্তা</small><strong>{user.full_name}</strong></div>
                <div className="mini-stat"><small>ব্যাজ নম্বর</small><strong>{user.badge_number || "নির্ধারিত নয়"}</strong></div>
                <div className="mini-stat"><small>দায়িত্বপ্রাপ্ত জোন</small><strong>{user.assigned_zone || "ঢাকা মেট্রো"}</strong></div>
                <div className="mini-stat"><small>যোগাযোগ</small><strong>{user.phone || user.email}</strong></div>
              </div>
            </section>
          )}
        </div>
      )}

      {section === "ai" && <ChatBox role={user.user_role} notify={notify} />}
    </>
  );
}
