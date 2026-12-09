import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { EMERGENCY_TYPES } from "../constants";
import ChatBox from "./ChatBox";

export default function DriverPortal({ user, notify, onUserRefresh }) {
  const [section, setSection] = useState("training");
  const [trainingSub, setTrainingSub] = useState("sim");
  const [vehicleSub, setVehicleSub] = useState("checklist");
  const [supportSub, setSupportSub] = useState("sos");

  const [routes, setRoutes] = useState([]);
  const [trips, setTrips] = useState([]);
  const [checklists, setChecklists] = useState([]);

  const [activeTripId, setActiveTripId] = useState(null);
  const [routeName, setRouteName] = useState("");
  const [busNumber, setBusNumber] = useState(user.assigned_vehicle || "");
  const [checkpoint, setCheckpoint] = useState(0);
  const [actions, setActions] = useState({ safe_actions: 0, hard_brakes: 0, speeding_events: 0 });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const loadDriverData = useCallback(async () => {
    try {
      const [routeRes, tripRes, checkRes] = await Promise.all([
        api("/api/v1/driver/routes"),
        api("/api/v1/driver/trips"),
        api("/api/v1/driver/checklists"),
      ]);
      setRoutes(routeRes.routes);
      if (routeRes.routes.length && !routeName) {
        setRouteName(routeRes.routes[0].route_name);
      }
      setTrips(tripRes.trips);
      const activeTrip = tripRes.trips.find((t) => t.status === "IN_PROGRESS");
      if (activeTrip && !activeTripId) {
        setActiveTripId(activeTrip.id);
      }
      setChecklists(checkRes.checklists);
    } catch (error) {
      notify(error.message, true);
    }
  }, [notify, routeName, activeTripId]);

  useEffect(() => {
    loadDriverData();
  }, [loadDriverData]);

  async function startTrip(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const trip = await api("/api/v1/driver/trips", {
        method: "POST",
        body: JSON.stringify({ user_id: user.id, route_name: routeName, bus_number: busNumber }),
      });
      setActiveTripId(trip.trip_id);
      setCheckpoint(0);
      setActions({ safe_actions: 0, hard_brakes: 0, speeding_events: 0 });
      setResult(null);
      notify("নিরাপত্তা প্রশিক্ষণের যাত্রা শুরু হয়েছে।");
      await loadDriverData();
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  }

  function chooseAction(key) {
    setActions((current) => ({ ...current, [key]: current[key] + 1 }));
    setCheckpoint((current) => current + 1);
  }

  async function finishTrip() {
    setBusy(true);
    try {
      const tripResult = await api(`/api/v1/driver/trips/${activeTripId}/complete`, {
        method: "POST",
        body: JSON.stringify({ user_id: user.id, ...actions }),
      });
      setResult(tripResult);
      setActiveTripId(null);
      notify(`ট্রিপ সম্পন্ন! নিরাপত্তা স্কোর ${tripResult.safety_score}/100`);
      await loadDriverData();
      if (onUserRefresh) onUserRefresh();
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function submitChecklist(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const raw = Object.fromEntries(new FormData(form));
    setBusy(true);
    try {
      await api("/api/v1/driver/checklists", {
        method: "POST",
        body: JSON.stringify({
          bus_number: raw.bus_number,
          route_name: raw.route_name,
          brakes_ok: raw.brakes_ok === "on",
          lights_horn_ok: raw.lights_horn_ok === "on",
          first_aid_ok: raw.first_aid_ok === "on",
          female_seats_clear: raw.female_seats_clear === "on",
          fare_chart_visible: raw.fare_chart_visible === "on",
          notes: raw.notes || "",
        }),
      });
      notify("প্রি-ট্রিপ সেফটি চেকলিস্ট সংরক্ষিত হয়েছে।");
      form.reset();
      await loadDriverData();
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function submitDriverSos(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const raw = Object.fromEntries(new FormData(form));
    setBusy(true);
    try {
      await api("/api/v1/emergency/requests", {
        method: "POST",
        body: JSON.stringify({
          emergency_type: raw.emergency_type,
          pickup_address: raw.pickup_address,
          zone: raw.zone || "",
          contact_phone: raw.contact_phone,
          patient_note: raw.patient_note || "",
          latitude: 23.7561,
          longitude: 90.3872,
        }),
      });
      notify("জরুরি SOS পাঠানো হয়েছে। তাৎক্ষণিক বিপদে ৯৯৯-এ কল করুন।");
      form.reset();
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <nav className="portal-section-nav" aria-label="Driver Sections">
        <button className={`section-tab ${section === "training" ? "active" : ""}`} onClick={() => setSection("training")}>
          ০১ · প্রশিক্ষণ ও ট্রিপ লগ
        </button>
        <button className={`section-tab ${section === "vehicle" ? "active" : ""}`} onClick={() => setSection("vehicle")}>
          ০২ · সেফটি চেকলিস্ট ও প্রোফাইল
        </button>
        <button className={`section-tab ${section === "support" ? "active" : ""}`} onClick={() => setSection("support")}>
          ০৩ · জরুরি SOS ও AI সহায়তা
        </button>
      </nav>

      {section === "training" && (
        <div className="section-block">
          <div className="subsection-pills">
            <button className={`sub-pill ${trainingSub === "sim" ? "active" : ""}`} onClick={() => setTrainingSub("sim")}>
              নিরাপত্তা প্রশিক্ষণ সিমুলেশন
            </button>
            <button className={`sub-pill ${trainingSub === "history" ? "active" : ""}`} onClick={() => setTrainingSub("history")}>
              আমার ট্রিপ ইতিহাস ({trips.length})
            </button>
          </div>

          {trainingSub === "sim" && (
            <section className="panel driver-panel">
              <div className="panel-heading">
                <div><div className="section-kicker">DRIVER / SAFE JOURNEY</div><h2>চালক নিরাপত্তা প্রশিক্ষণ</h2></div>
                <span className="route-icon">↗</span>
              </div>
              {!activeTripId ? (
                <form className="form-stack driver-form" onSubmit={startTrip}>
                  <p className="muted">অ্যাডমিন অনুমোদিত ঢাকার একটি রুটে তিনটি পরিস্থিতির অনুশীলন করুন।</p>
                  <label>বাস নম্বর
                    <input value={busNumber} onChange={(event) => setBusNumber(event.target.value)} required maxLength="50" placeholder="ঢাকা মেট্রো-ব ১১-১২৩৪" />
                  </label>
                  <label>রুট
                    <select value={routeName} onChange={(event) => setRouteName(event.target.value)} required>
                      {routes.map((route) => <option key={route.route_name} value={route.route_name}>{route.route_name}</option>)}
                    </select>
                  </label>
                  <button className="button button-primary" disabled={busy || !routes.length}>প্রশিক্ষণ শুরু করুন →</button>
                  {result && (
                    <p className="success-note">
                      যাত্রা শেষ · নিরাপত্তা স্কোর {result.safety_score}/100 · ট্রিপ রেটিং {result.trip_rating}★ · গড় রেটিং {result.driver_rating}★
                    </p>
                  )}
                </form>
              ) : (
                <div className="checkpoint">
                  <small>পরিস্থিতি {Math.min(checkpoint + 1, 3)} / 3</small>
                  <h3>{[
                    "একজন পথচারী ব্যস্ত বাসস্টপের কাছে।",
                    "ফার্মগেটে যানজট বাড়ছে।",
                    "আপনি একটি জনাকীর্ণ মোড়ের কাছে।",
                  ][checkpoint] || "সব পরিস্থিতি শেষ। আপনার ফলাফল দেখুন।"}</h3>
                  <div className="checkpoint-actions">
                    <button className="button button-approve" disabled={checkpoint >= 3} onClick={() => chooseAction("safe_actions")}>নিরাপদে চালান</button>
                    <button className="button button-outline" disabled={checkpoint >= 3} onClick={() => chooseAction("hard_brakes")}>হঠাৎ ব্রেক</button>
                    <button className="button button-reject" disabled={checkpoint >= 3} onClick={() => chooseAction("speeding_events")}>গতি বাড়ান</button>
                  </div>
                  {checkpoint >= 3 && <button className="button button-primary" disabled={busy} onClick={finishTrip}>ফলাফল দেখুন →</button>}
                </div>
              )}
            </section>
          )}

          {trainingSub === "history" && (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">DRIVER TRIP LOG</div><h2>সম্পন্ন ও চলমান ট্রিপ</h2></div>
                <button className="button button-outline button-sm" onClick={loadDriverData}>রিফ্রেশ ↻</button>
              </div>
              {trips.length ? (
                <ul className="detail-list">
                  {trips.map((t) => (
                    <li key={t.id} className="detail-card">
                      <div className="detail-card-top">
                        <span className={`status-pill status-${t.status === "COMPLETED" ? "verified" : "pending"}`}>{t.status}</span>
                        <small className="muted-mono">{t.bus_number}</small>
                      </div>
                      <h3>{t.route_name}</h3>
                      {t.status === "COMPLETED" && (
                        <p className="muted">নিরাপত্তা স্কোর: {t.safety_score}/100 · রেটিং: {t.rating}★</p>
                      )}
                    </li>
                  ))}
                </ul>
              ) : <div className="empty-state"><span>↗</span><p>এখনো কোনো ট্রিপ রেকর্ড হয়নি।</p></div>}
            </section>
          )}
        </div>
      )}

      {section === "vehicle" && (
        <div className="section-block">
          <div className="subsection-pills">
            <button className={`sub-pill ${vehicleSub === "checklist" ? "active" : ""}`} onClick={() => setVehicleSub("checklist")}>
              প্রি-ট্রিপ সেফটি চেকলিস্ট
            </button>
            <button className={`sub-pill ${vehicleSub === "profile" ? "active" : ""}`} onClick={() => setVehicleSub("profile")}>
              চালক লাইসেন্স ও বাস তথ্য
            </button>
          </div>

          {vehicleSub === "checklist" && (
            <div className="content-grid">
              <section className="panel">
                <div className="panel-heading">
                  <div><div className="section-kicker">DAILY PRE-TRIP CHECK</div><h2>যাত্রাপূর্ব গাড়ি পরীক্ষা</h2></div>
                </div>
                <form className="form-stack report-form" onSubmit={submitChecklist}>
                  <label>বাস নম্বর<input name="bus_number" required defaultValue={user.assigned_vehicle || ""} placeholder="ঢাকা মেট্রো-ব ১১-১২৩৪" /></label>
                  <label>রুট
                    <select name="route_name" required>
                      {routes.map((r) => <option key={r.route_name} value={r.route_name}>{r.route_name}</option>)}
                    </select>
                  </label>
                  <label className="inline-check"><input type="checkbox" name="brakes_ok" defaultChecked /> ব্রেক ও স্টিয়ারিং সচল</label>
                  <label className="inline-check"><input type="checkbox" name="lights_horn_ok" defaultChecked /> হেডলাইট, ইন্ডিকেটর ও হর্ন সচল</label>
                  <label className="inline-check"><input type="checkbox" name="first_aid_ok" defaultChecked /> ফার্স্ট এইড বক্স ও অগ্নিনির্বাপক আছে</label>
                  <label className="inline-check"><input type="checkbox" name="female_seats_clear" defaultChecked /> নারী ও প্রতিবন্ধী সংরক্ষিত আসন নিশ্চিত</label>
                  <label className="inline-check"><input type="checkbox" name="fare_chart_visible" defaultChecked /> সরকারি ভাড়ার তালিকা দৃশ্যমান</label>
                  <label>অতিরিক্ত নোট<input name="notes" placeholder="কোনো যান্ত্রিক ত্রুটি থাকলে লিখুন…" /></label>
                  <button className="button button-primary full-button" disabled={busy}>চেকলিস্ট জমা দিন →</button>
                </form>
              </section>

              <section className="panel">
                <div className="panel-heading">
                  <div><div className="section-kicker">RECENT CHECKLISTS</div><h2>সাম্প্রতিক চেকলিস্ট</h2></div>
                </div>
                {checklists.length ? (
                  <ul className="detail-list">
                    {checklists.map((c) => (
                      <li key={c.id} className="detail-card">
                        <div className="detail-card-top">
                          <span className="status-pill status-verified">SUBMITTED</span>
                          <small className="muted-mono">{c.bus_number}</small>
                        </div>
                        <h3>{c.route_name}</h3>
                        <p className="muted">
                          ব্রেক: {c.brakes_ok ? "✓" : "✗"} · লাইট: {c.lights_horn_ok ? "✓" : "✗"} · ফার্স্ট এইড: {c.first_aid_ok ? "✓" : "✗"} · নারী আসন: {c.female_seats_clear ? "✓" : "✗"}
                        </p>
                        {c.notes && <p className="card-note">{c.notes}</p>}
                      </li>
                    ))}
                  </ul>
                ) : <div className="empty-state"><span>✓</span><p>এখনো কোনো চেকলিস্ট জমা দেওয়া হয়নি।</p></div>}
              </section>
            </div>
          )}

          {vehicleSub === "profile" && (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">DRIVER PROFILE</div><h2>চালকের অনুমোদন ও কর্মদক্ষতা</h2></div>
              </div>
              <div className="mini-stats-grid">
                <div className="mini-stat"><small>চালকের নাম</small><strong>{user.full_name}</strong></div>
                <div className="mini-stat"><small>সরকারি লাইসেন্স</small><strong>{user.license_number || (user.has_gov_license ? "অনুমোদিত" : "বাকি")}</strong></div>
                <div className="mini-stat"><small>নির্ধারিত বাস</small><strong>{user.assigned_vehicle || "যেকোনো নিবন্ধিত"}</strong></div>
                <div className="mini-stat"><small>গড় রেটিং / ট্রিপ</small><strong>{user.driver_rating || "N/A"}★ · {user.completed_trips || 0} ট্রিপ</strong></div>
              </div>
            </section>
          )}
        </div>
      )}

      {section === "support" && (
        <div className="section-block">
          <div className="subsection-pills">
            <button className={`sub-pill ${supportSub === "sos" ? "active" : ""}`} onClick={() => setSupportSub("sos")}>
              জরুরি দুর্ঘটনা / অ্যাম্বুলেন্স SOS
            </button>
            <button className={`sub-pill ${supportSub === "chat" ? "active" : ""}`} onClick={() => setSupportSub("chat")}>
              চালক সুরক্ষা AI চ্যাট
            </button>
          </div>
          {supportSub === "sos" ? (
            <section className="panel">
              <div className="panel-heading">
                <div><div className="section-kicker">DRIVER EMERGENCY SOS</div><h2>রাস্তায় দুর্ঘটনা বা অ্যাম্বুলেন্স সহায়তা</h2></div>
              </div>
              <form className="form-stack report-form" onSubmit={submitDriverSos}>
                <label>জরুরি ধরন
                  <select name="emergency_type" defaultValue="ROAD_ACCIDENT">
                    {EMERGENCY_TYPES.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
                  </select>
                </label>
                <label>ঘটনাস্থলের ঠিকানা<input name="pickup_address" required placeholder="যেমন: বিজয় সরণি সিগন্যাল" /></label>
                <div className="form-grid-2">
                  <label>এলাকা<input name="zone" placeholder="তেজগাঁও" /></label>
                  <label>যোগাযোগের ফোন<input name="contact_phone" required defaultValue={user.phone || ""} /></label>
                </div>
                <label>বিস্তারিত নোট<textarea name="patient_note" placeholder="যাত্রী আহত হয়েছেন কি না বা বাসের অবস্থান লিখুন…" /></label>
                <button className="button button-primary full-button" disabled={busy}>জরুরি SOS পাঠান →</button>
              </form>
            </section>
          ) : (
            <ChatBox role={user.user_role} notify={notify} />
          )}
        </div>
      )}
    </>
  );
}
