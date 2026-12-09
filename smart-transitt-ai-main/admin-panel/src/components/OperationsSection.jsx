import { useCallback, useEffect, useState } from "react";
import { api } from "../api";

export default function OperationsSection({ notify }) {
  const [subtab, setSubtab] = useState("sos");
  const [requests, setRequests] = useState([]);
  const [ambulances, setAmbulances] = useState([]);
  const [observations, setObservations] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [obsFilter, setObsFilter] = useState("ALL");
  const [sosFilter, setSosFilter] = useState("ALL");
  const [dispatchSelection, setDispatchSelection] = useState({});
  const [adminNotes, setAdminNotes] = useState({});
  const [fineInputs, setFineInputs] = useState({});

  const loadAll = useCallback(async () => {
    try {
      const [sosRes, ambRes, obsRes, routeRes] = await Promise.all([
        api(`/api/v1/admin/emergency-requests?status_filter=${sosFilter}`),
        api("/api/v1/admin/ambulances"),
        api(`/api/v1/admin/observations?status_filter=${obsFilter}`),
        api("/api/v1/admin/routes"),
      ]);
      setRequests(sosRes.requests);
      setAmbulances(ambRes.ambulances);
      setObservations(obsRes.observations);
      setRoutes(routeRes.routes);
    } catch (error) {
      notify(error.message, true);
    }
  }, [sosFilter, obsFilter, notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function dispatchEmergency(reqItem, status) {
    try {
      await api(`/api/v1/admin/emergency-requests/${reqItem.id}/dispatch`, {
        method: "POST",
        body: JSON.stringify({
          status,
          assigned_ambulance_id: dispatchSelection[reqItem.id] || reqItem.assigned_ambulance_id || null,
          admin_note: adminNotes[reqItem.id] ?? reqItem.admin_note ?? "",
        }),
      });
      notify(`SOS অনুরোধ ${status} অবস্থায় আপডেট হয়েছে।`);
      await loadAll();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function reviewObservation(obs, decision) {
    try {
      await api(`/api/v1/admin/observations/${obs.id}/review`, {
        method: "POST",
        body: JSON.stringify({
          decision,
          fine_amount_bdt: decision === "VERIFIED" ? Number(fineInputs[obs.id] || 0) : 0,
          review_note: adminNotes[`obs-${obs.id}`] || "",
        }),
      });
      notify(`রিপোর্ট ${decision} হিসেবে সংরক্ষিত হয়েছে।`);
      await loadAll();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function addRoute(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const raw = Object.fromEntries(new FormData(form));
    try {
      await api("/api/v1/admin/routes", {
        method: "POST",
        body: JSON.stringify({
          ...raw,
          distance_km: Number(raw.distance_km),
          checkpoints: Number(raw.checkpoints || 3),
          active: true,
        }),
      });
      notify("নতুন বাস রুট যোগ হয়েছে।");
      form.reset();
      await loadAll();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function toggleRoute(route) {
    try {
      await api(`/api/v1/admin/routes/${route.id}`, {
        method: "PATCH",
        body: JSON.stringify({ active: !route.active }),
      });
      notify("রুটের অবস্থা আপডেট হয়েছে।");
      await loadAll();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function deleteRoute(id) {
    try {
      await api(`/api/v1/admin/routes/${id}`, { method: "DELETE" });
      notify("রুট মুছে ফেলা হয়েছে।");
      await loadAll();
    } catch (error) {
      notify(error.message, true);
    }
  }

  return (
    <div className="main-area">
      <div className="section-header">
        <div>
          <div className="section-kicker">OPERATIONS / DISPATCH · REPORTS · ROUTES</div>
          <h1>অপারেশন ও লাইভ নিয়ন্ত্রণ</h1>
        </div>
        <button className="button button-outline" onClick={loadAll}>রিফ্রেশ ↻</button>
      </div>

      <div className="subnav" role="tablist">
        <button className={`subtab ${subtab === "sos" ? "active" : ""}`} onClick={() => setSubtab("sos")}>
          ১. অ্যাম্বুলেন্স ও SOS ডিসপ্যাচ ({requests.length})
        </button>
        <button className={`subtab ${subtab === "reports" ? "active" : ""}`} onClick={() => setSubtab("reports")}>
          ২. যাতায়াত রিপোর্ট তদারকি ({observations.length})
        </button>
        <button className={`subtab ${subtab === "routes" ? "active" : ""}`} onClick={() => setSubtab("routes")}>
          ৩. ঢাকা বাস রুট ব্যবস্থাপনা ({routes.length})
        </button>
      </div>

      {subtab === "sos" && (
        <section className="panel">
          <div className="panel-top">
            <div><div className="section-kicker">EMERGENCY DISPATCH</div><h2>জরুরি অ্যাম্বুলেন্স ও SOS অনুরোধ</h2></div>
            <select className="inline-input" style={{ width: "auto" }} value={sosFilter} onChange={(e) => setSosFilter(e.target.value)}>
              <option value="ALL">সব</option>
              <option value="REQUESTED">REQUESTED (অপেক্ষমাণ)</option>
              <option value="DISPATCHED">DISPATCHED</option>
              <option value="EN_ROUTE">EN_ROUTE</option>
              <option value="COMPLETED">COMPLETED</option>
            </select>
          </div>
          <div className="item-list">
            {requests.map((reqItem) => (
              <div className="item-card" key={reqItem.id}>
                <div style={{ flex: "1 1 300px" }}>
                  <span className={`badge ${reqItem.status === "REQUESTED" ? "badge-red" : reqItem.status === "COMPLETED" ? "badge-teal" : "badge-amber"}`}>
                    {reqItem.status}
                  </span>{" "}
                  <span className="badge badge-blue">{reqItem.emergency_type}</span>
                  <h3>{reqItem.pickup_address} {reqItem.zone ? `(${reqItem.zone})` : ""}</h3>
                  <p>অনুরোধকারী: {reqItem.requester_name} · ফোন: {reqItem.contact_phone}</p>
                  {reqItem.patient_note && <p>নোট: {reqItem.patient_note}</p>}
                  <p>GPS: {Number(reqItem.latitude).toFixed(5)}, {Number(reqItem.longitude).toFixed(5)}</p>
                  {reqItem.ambulance_reg && (
                    <p>🚑 নির্ধারিত: {reqItem.ambulance_reg} ({reqItem.ambulance_hospital}) {reqItem.driver_name ? `· চালক: ${reqItem.driver_name}` : ""}</p>
                  )}
                </div>
                <div className="form-stack" style={{ minWidth: "260px", flex: "0 1 320px" }}>
                  <select
                    value={dispatchSelection[reqItem.id] ?? reqItem.assigned_ambulance_id ?? ""}
                    onChange={(e) => setDispatchSelection((s) => ({ ...s, [reqItem.id]: e.target.value }))}
                  >
                    <option value="">-- অ্যাম্বুলেন্স নির্বাচন --</option>
                    {ambulances.map((amb) => (
                      <option key={amb.id} value={amb.id}>
                        {amb.registration_number} ({amb.ambulance_type} · {amb.status}) - {amb.zone}
                      </option>
                    ))}
                  </select>
                  <input
                    placeholder="অ্যাডমিন নির্দেশনা / নোট"
                    value={adminNotes[reqItem.id] ?? reqItem.admin_note ?? ""}
                    onChange={(e) => setAdminNotes((n) => ({ ...n, [reqItem.id]: e.target.value }))}
                  />
                  <div className="item-actions">
                    <button className="button button-primary button-sm" onClick={() => dispatchEmergency(reqItem, "DISPATCHED")}>
                      ডিসপ্যাচ করুন
                    </button>
                    <button className="button button-outline button-sm" onClick={() => dispatchEmergency(reqItem, "EN_ROUTE")}>
                      পথে আছে
                    </button>
                    <button className="button button-outline button-sm" onClick={() => dispatchEmergency(reqItem, "COMPLETED")}>
                      সম্পন্ন
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {!requests.length && <p className="muted">এই ফিল্টারে কোনো জরুরি অনুরোধ নেই।</p>}
          </div>
        </section>
      )}

      {subtab === "reports" && (
        <section className="panel">
          <div className="panel-top">
            <div><div className="section-kicker">OBSERVATION OVERSIGHT</div><h2>নাগরিকদের যাতায়াত রিপোর্ট</h2></div>
            <select className="inline-input" style={{ width: "auto" }} value={obsFilter} onChange={(e) => setObsFilter(e.target.value)}>
              <option value="ALL">সব রিপোর্ট</option>
              <option value="PENDING">PENDING</option>
              <option value="VERIFIED">VERIFIED</option>
              <option value="REJECTED">REJECTED</option>
            </select>
          </div>
          <div className="item-list">
            {observations.map((obs) => (
              <div className="item-card" key={obs.id}>
                <div style={{ flex: "1 1 320px" }}>
                  <span className={`badge ${obs.status === "VERIFIED" ? "badge-teal" : obs.status === "PENDING" ? "badge-amber" : "badge-red"}`}>
                    {obs.status}
                  </span>{" "}
                  <span className="badge badge-blue">{obs.issue_type}</span>
                  <h3>{obs.bus_number} · {obs.route_name}</h3>
                  <p>রিপোর্টকারী: {obs.reporter_name} · GPS: {Number(obs.latitude).toFixed(4)}, {Number(obs.longitude).toFixed(4)}</p>
                  {obs.description && <p>বিবরণ: {obs.description}</p>}
                  {obs.status !== "PENDING" && (
                    <p>জরিমানা: ৳{obs.fine_amount_bdt} · পর্যালোচক: {obs.reviewer_name || "Admin"} {obs.review_note ? `· নোট: ${obs.review_note}` : ""}</p>
                  )}
                </div>
                {obs.status === "PENDING" && (
                  <div className="form-stack" style={{ minWidth: "240px" }}>
                    <input
                      type="number"
                      min="0"
                      placeholder="জরিমানা (BDT)"
                      value={fineInputs[obs.id] ?? ""}
                      onChange={(e) => setFineInputs((f) => ({ ...f, [obs.id]: e.target.value }))}
                    />
                    <input
                      placeholder="পর্যালোচনা নোট"
                      value={adminNotes[`obs-${obs.id}`] ?? ""}
                      onChange={(e) => setAdminNotes((n) => ({ ...n, [`obs-${obs.id}`]: e.target.value }))}
                    />
                    <div className="item-actions">
                      <button className="button button-primary button-sm" onClick={() => reviewObservation(obs, "VERIFIED")}>
                        যাচাই (+10 XP)
                      </button>
                      <button className="button button-danger button-sm" onClick={() => reviewObservation(obs, "REJECTED")}>
                        প্রত্যাখ্যান
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
            {!observations.length && <p className="muted">কোনো রিপোর্ট পাওয়া যায়নি।</p>}
          </div>
        </section>
      )}

      {subtab === "routes" && (
        <div className="grid-2">
          <section className="panel">
            <div className="section-kicker">ADD BUS ROUTE</div>
            <h2>নতুন ঢাকা বাস রুট যোগ করুন</h2>
            <p className="muted">এখানে যোগ করা সক্রিয় রুটগুলো Driver Portal ও Citizen Report ফর্মে স্বয়ংক্রিয়ভাবে দেখাবে।</p>
            <form className="form-stack" onSubmit={addRoute}>
              <label>রুটের নাম<input name="route_name" required placeholder="যেমন: Banani – Motijheel" /></label>
              <div className="form-row-2">
                <label>শুরুর স্থান<input name="start_point" required placeholder="Banani" /></label>
                <label>শেষের স্থান<input name="end_point" required placeholder="Motijheel" /></label>
              </div>
              <div className="form-row-2">
                <label>নির্ধারিত ভাড়া পরিসীমা<input name="fare_range_bdt" defaultValue="20 - 45 BDT" required /></label>
                <label>দূরত্ব (কিমি)<input name="distance_km" type="number" step="0.5" min="1" defaultValue="12" required /></label>
              </div>
              <button className="button button-primary full-button">রুট যোগ করুন →</button>
            </form>
          </section>

          <section className="panel">
            <div className="panel-top">
              <div><div className="section-kicker">ACTIVE ROUTES</div><h2>নিবন্ধিত বাস রুটসমূহ</h2></div>
              <span className="badge badge-teal">{routes.length} টি</span>
            </div>
            <div className="item-list">
              {routes.map((r) => (
                <div className="item-card" key={r.id}>
                  <div>
                    <span className={`badge ${r.active ? "badge-teal" : "badge-red"}`}>
                      {r.active ? "ACTIVE" : "INACTIVE"}
                    </span>
                    <h3>{r.route_name}</h3>
                    <p>{r.start_point} → {r.end_point} · {r.distance_km} km · ভাড়া: {r.fare_range_bdt}</p>
                  </div>
                  <div className="item-actions">
                    <button className="button button-outline button-sm" onClick={() => toggleRoute(r)}>
                      {r.active ? "নিষ্ক্রিয় করুন" : "সক্রিয় করুন"}
                    </button>
                    <button className="button button-danger button-sm" onClick={() => deleteRoute(r.id)}>মুছুন</button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
