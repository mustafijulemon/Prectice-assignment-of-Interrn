import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import ChatBox from "./ChatBox";

export default function AmbulancePortal({ user, notify }) {
  const [section, setSection] = useState("dispatch");
  const [dispatchSub, setDispatchSub] = useState("queue");
  const [infoSub, setInfoSub] = useState("hotlines");

  const [vehicle, setVehicle] = useState(null);
  const [operator, setOperator] = useState(null);
  const [requests, setRequests] = useState([]);
  const [hotlines, setHotlines] = useState([]);
  const [busyId, setBusyId] = useState(null);

  const loadData = useCallback(async () => {
    try {
      const [meRes, reqRes, hotRes] = await Promise.all([
        api("/api/v1/ambulance/me"),
        api("/api/v1/ambulance/requests"),
        api("/api/v1/emergency/contacts"),
      ]);
      setVehicle(meRes.ambulance);
      setOperator(meRes.operator);
      setRequests(reqRes.requests);
      setHotlines(hotRes.contacts);
    } catch (error) {
      notify(error.message, true);
    }
  }, [notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function changeVehicleStatus(status) {
    try {
      await api("/api/v1/ambulance/status", {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      notify(`অ্যাম্বুলেন্স স্ট্যাটাস ${status} করা হয়েছে।`);
      await loadData();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function updateRequest(reqId, newStatus) {
    setBusyId(reqId);
    try {
      await api(`/api/v1/ambulance/requests/${reqId}/status?new_status=${encodeURIComponent(newStatus)}`, {
        method: "POST",
      });
      notify(`অনুরোধ ${newStatus} হিসেবে আপডেট হয়েছে।`);
      await loadData();
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusyId(null);
    }
  }

  const activeQueue = requests.filter((r) => ["REQUESTED", "DISPATCHED", "EN_ROUTE"].includes(r.status));
  const completedQueue = requests.filter((r) => ["COMPLETED", "CANCELLED"].includes(r.status));

  return (
    <>
      <nav className="portal-section-nav" aria-label="Ambulance Sections">
        <button className={`section-tab ${section === "dispatch" ? "active" : ""}`} onClick={() => setSection("dispatch")}>
          ০১ · ডিসপ্যাচ ও ডিউটি ({activeQueue.length} সক্রিয়)
        </button>
        <button className={`section-tab ${section === "info" ? "active" : ""}`} onClick={() => setSection("info")}>
          ০২ · জরুরি নম্বর ও সমন্বয়
        </button>
        <button className={`section-tab ${section === "ai" ? "active" : ""}`} onClick={() => setSection("ai")}>
          ০৩ · অ্যাম্বুলেন্স সহায়তা AI
        </button>
      </nav>

      {section === "dispatch" && (
        <div className="section-block">
          <div className="subsection-pills">
            <button className={`sub-pill ${dispatchSub === "queue" ? "active" : ""}`} onClick={() => setDispatchSub("queue")}>
              সক্রিয় ডিসপ্যাচ কিউ ({activeQueue.length})
            </button>
            <button className={`sub-pill ${dispatchSub === "duty" ? "active" : ""}`} onClick={() => setDispatchSub("duty")}>
              আমার অ্যাম্বুলেন্স ও স্ট্যাটাস
            </button>
            <button className={`sub-pill ${dispatchSub === "log" ? "active" : ""}`} onClick={() => setDispatchSub("log")}>
              সম্পন্ন ট্রিপ লগ ({completedQueue.length})
            </button>
          </div>

          {dispatchSub === "queue" && (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">AMBULANCE DISPATCH QUEUE</div><h2>জরুরি অ্যাম্বুলেন্স কল</h2></div>
                <button className="button button-outline" onClick={loadData}>রিফ্রেশ ↻</button>
              </div>
              {activeQueue.length ? (
                <div className="staff-list">
                  {activeQueue.map((req) => (
                    <article className="staff-report staff-report-col" key={req.id}>
                      <div className="staff-report-main">
                        <span className="case-label">{req.emergency_type} · {req.status}</span>
                        <h3>{req.pickup_address} {req.zone ? `(${req.zone})` : ""}</h3>
                        <p>অনুরোধকারী: {req.requester_name} · 📞 <a className="call-link" href={`tel:${req.contact_phone}`}>{req.contact_phone}</a></p>
                        {req.patient_note && <p className="card-note">{req.patient_note}</p>}
                        {req.admin_note && <p className="card-note">অ্যাডমিন নোট: {req.admin_note}</p>}
                        <small>GPS: {Number(req.latitude).toFixed(5)}, {Number(req.longitude).toFixed(5)}</small>
                      </div>
                      <div className="review-actions">
                        {req.status === "REQUESTED" && (
                          <button className="button button-approve" disabled={busyId === req.id} onClick={() => updateRequest(req.id, "DISPATCHED")}>
                            কল গ্রহণ করুন (DISPATCH)
                          </button>
                        )}
                        {req.status === "DISPATCHED" && (
                          <button className="button button-primary" disabled={busyId === req.id} onClick={() => updateRequest(req.id, "EN_ROUTE")}>
                            রওনা হয়েছি (EN ROUTE)
                          </button>
                        )}
                        {(req.status === "DISPATCHED" || req.status === "EN_ROUTE") && (
                          <button className="button button-approve" disabled={busyId === req.id} onClick={() => updateRequest(req.id, "COMPLETED")}>
                            সম্পন্ন হয়েছে (COMPLETED)
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              ) : <div className="empty-state"><span>🚑</span><p>এই মুহূর্তে কোনো অপেক্ষমাণ অ্যাম্বুলেন্স কল নেই।</p></div>}
            </section>
          )}

          {dispatchSub === "duty" && (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">ASSIGNED VEHICLE & DUTY</div><h2>আপনার অ্যাম্বুলেন্স নিয়ন্ত্রণ</h2></div>
              </div>
              {vehicle ? (
                <>
                  <div className="mini-stats-grid">
                    <div className="mini-stat"><small>রেজিস্ট্রেশন নম্বর</small><strong>{vehicle.registration_number}</strong></div>
                    <div className="mini-stat"><small>ধরন</small><strong>{vehicle.ambulance_type}</strong></div>
                    <div className="mini-stat"><small>হাসপাতাল / বেস</small><strong>{vehicle.hospital_name}</strong></div>
                    <div className="mini-stat"><small>বর্তমান অবস্থা</small><strong>{vehicle.status}</strong></div>
                  </div>
                  <div className="toolbar-row" style={{ marginTop: "16px" }}>
                    <button className="button button-approve" onClick={() => changeVehicleStatus("AVAILABLE")}>প্রস্তুত (AVAILABLE)</button>
                    <button className="button button-outline" onClick={() => changeVehicleStatus("ON_DUTY")}>ডিউটিতে (ON_DUTY)</button>
                    <button className="button button-reject" onClick={() => changeVehicleStatus("MAINTENANCE")}>মেরামত (MAINTENANCE)</button>
                  </div>
                </>
              ) : (
                <div className="empty-state">
                  <span>!</span>
                  <p>আপনার অ্যাকাউন্টের সাথে এখনো কোনো অ্যাম্বুলেন্স গাড়ি সংযুক্ত নেই ({operator?.full_name})। অ্যাডমিন প্যানেল থেকে সংযুক্ত করুন।</p>
                </div>
              )}
            </section>
          )}

          {dispatchSub === "log" && (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">COMPLETED DISPATCHES</div><h2>সম্পন্ন অ্যাম্বুলেন্স ট্রিপ</h2></div>
              </div>
              {completedQueue.length ? (
                <ul className="detail-list">
                  {completedQueue.map((item) => (
                    <li key={item.id} className="detail-card">
                      <div className="detail-card-top">
                        <span className="status-pill status-verified">{item.status}</span>
                        <small className="muted-mono">{item.emergency_type}</small>
                      </div>
                      <h3>{item.pickup_address}</h3>
                      <p className="muted">{item.requester_name} · {item.contact_phone}</p>
                    </li>
                  ))}
                </ul>
              ) : <div className="empty-state"><span>✓</span><p>এখনো কোনো সম্পন্ন ডিসপ্যাচ লগ নেই।</p></div>}
            </section>
          )}
        </div>
      )}

      {section === "info" && (
        <div className="section-block">
          <div className="subsection-pills">
            <button className={`sub-pill ${infoSub === "hotlines" ? "active" : ""}`} onClick={() => setInfoSub("hotlines")}>
              জরুরি সমন্বয় নম্বর
            </button>
          </div>
          <section className="panel">
            <div className="panel-heading"><div><div className="section-kicker">COORDINATION</div><h2>জরুরি হটলাইন</h2></div></div>
            <div className="hotline-list">
              {hotlines.map((h) => (
                <article key={h.code}>
                  <span><strong>{h.service_name}</strong><small>{h.situations}</small></span>
                  <span className="hotline-contact"><a href={`tel:${h.phone_number}`}>{h.phone_number}</a></span>
                </article>
              ))}
            </div>
          </section>
        </div>
      )}

      {section === "ai" && <ChatBox role={user.user_role} notify={notify} />}
    </>
  );
}
