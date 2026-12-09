import { useCallback, useEffect, useState } from "react";
import { api } from "../api";

export default function RegistrationSection({ notify }) {
  const [subtab, setSubtab] = useState("police");
  const [users, setUsers] = useState([]);
  const [ambulances, setAmbulances] = useState([]);
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [createAmbDriver, setCreateAmbDriver] = useState(true);

  const loadDirectory = useCallback(async () => {
    try {
      const [userRes, ambRes] = await Promise.all([
        api(`/api/v1/admin/users?role=${encodeURIComponent(roleFilter)}&q=${encodeURIComponent(search)}`),
        api("/api/v1/admin/ambulances"),
      ]);
      setUsers(userRes.users);
      setAmbulances(ambRes.ambulances);
    } catch (error) {
      notify(error.message, true);
    }
  }, [roleFilter, search, notify]);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory]);

  async function submitStaff(event, role) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    if (values.password !== values.confirm_password) {
      notify("দুইবার দেওয়া পাসওয়ার্ড এক নয়।", true);
      return;
    }
    delete values.confirm_password;
    values.user_role = role;
    setBusy(true);
    try {
      const res = await api("/api/v1/admin/staff", {
        method: "POST",
        body: JSON.stringify(values),
      });
      notify(`${res.user.full_name} (${role}) সফলভাবে নিবন্ধিত হয়েছেন।`);
      form.reset();
      await loadDirectory();
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function submitAmbulance(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const raw = Object.fromEntries(new FormData(form));
    if (createAmbDriver && raw.driver_password !== raw.driver_confirm_password) {
      notify("অ্যাম্বুলেন্স চালকের দুইবার দেওয়া পাসওয়ার্ড এক নয়।", true);
      return;
    }
    const payload = {
      registration_number: raw.registration_number,
      ambulance_type: raw.ambulance_type,
      hospital_name: raw.hospital_name,
      zone: raw.zone,
      contact_phone: raw.contact_phone,
      status: raw.status,
      create_driver_account: createAmbDriver,
      driver_user_id: !createAmbDriver && raw.driver_user_id ? raw.driver_user_id : null,
      driver_full_name: createAmbDriver ? raw.driver_full_name : null,
      driver_email: createAmbDriver ? raw.driver_email : null,
      driver_phone: createAmbDriver ? raw.driver_phone : null,
      driver_license_number: createAmbDriver ? raw.driver_license_number : null,
      driver_password: createAmbDriver ? raw.driver_password : null,
    };
    setBusy(true);
    try {
      const res = await api("/api/v1/admin/ambulances", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      notify(`অ্যাম্বুলেন্স ${res.ambulance.registration_number} নিবন্ধিত হয়েছে।`);
      form.reset();
      await loadDirectory();
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function toggleUserActive(user) {
    try {
      await api(`/api/v1/admin/users/${user.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !user.is_active }),
      });
      notify(`${user.full_name}-এর স্ট্যাটাস আপডেট হয়েছে।`);
      await loadDirectory();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function toggleGovLicense(user) {
    try {
      await api(`/api/v1/admin/users/${user.id}`, {
        method: "PATCH",
        body: JSON.stringify({ has_gov_license: !user.has_gov_license }),
      });
      notify(`${user.full_name}-এর ড্রাইভিং লাইসেন্স অনুমোদন আপডেট হয়েছে।`);
      await loadDirectory();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function updateAmbulanceStatus(ambId, status) {
    try {
      await api(`/api/v1/admin/ambulances/${ambId}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      notify("অ্যাম্বুলেন্স স্ট্যাটাস আপডেট হয়েছে।");
      await loadDirectory();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function deleteAmbulance(ambId) {
    try {
      await api(`/api/v1/admin/ambulances/${ambId}`, { method: "DELETE" });
      notify("অ্যাম্বুলেন্স মুছে ফেলা হয়েছে।");
      await loadDirectory();
    } catch (error) {
      notify(error.message, true);
    }
  }

  const ambulanceDrivers = users.filter((u) => u.user_role === "AMBULANCE");

  return (
    <div className="main-area">
      <div className="section-header">
        <div>
          <div className="section-kicker">REGISTRATION / POLICE · DRIVER · AMBULANCE</div>
          <h1>স্টাফ ও অ্যাম্বুলেন্স নিবন্ধন কেন্দ্র</h1>
        </div>
        <button className="button button-outline" onClick={loadDirectory}>তালিকা রিফ্রেশ ↻</button>
      </div>

      <div className="subnav" role="tablist">
        <button className={`subtab ${subtab === "police" ? "active" : ""}`} onClick={() => setSubtab("police")}>
          ১. ট্রাফিক পুলিশ নিবন্ধন
        </button>
        <button className={`subtab ${subtab === "driver" ? "active" : ""}`} onClick={() => setSubtab("driver")}>
          ২. বাস চালক নিবন্ধন
        </button>
        <button className={`subtab ${subtab === "ambulance" ? "active" : ""}`} onClick={() => setSubtab("ambulance")}>
          ৩. অ্যাম্বুলেন্স ও চালক নিবন্ধন ({ambulances.length})
        </button>
        <button className={`subtab ${subtab === "directory" ? "active" : ""}`} onClick={() => setSubtab("directory")}>
          ৪. সকল নিবন্ধিত তালিকা ({users.length})
        </button>
      </div>

      {subtab === "police" && (
        <div className="grid-2">
          <section className="panel">
            <div className="section-kicker">NEW TRAFFIC POLICE</div>
            <h2>ট্রাফিক পুলিশ অ্যাকাউন্ট তৈরি</h2>
            <p className="muted">কর্মকর্তার পরিচয় যাচাই করে ব্যাজ নম্বর ও দায়িত্বপ্রাপ্ত জোনসহ অ্যাকাউন্ট তৈরি করুন।</p>
            <form className="form-stack" onSubmit={(e) => submitStaff(e, "POLICE")}>
              <label>কর্মকর্তার পুরো নাম<input name="full_name" required minLength="2" placeholder="ইন্সপেক্টর মাহবুব আলম" /></label>
              <div className="form-row-2">
                <label>ব্যাজ / বিপি নম্বর<input name="badge_number" required maxLength="64" placeholder="DMP-TR-2045" /></label>
                <label>দায়িত্বপ্রাপ্ত থানা / জোন<input name="assigned_zone" required maxLength="150" placeholder="ফার্মগেট ট্রাফিক জোন" /></label>
              </div>
              <div className="form-row-2">
                <label>অফিসিয়াল ইমেইল<input name="email" type="email" required placeholder="police@smarttransit.bd" /></label>
                <label>ফোন নম্বর<input name="phone" type="tel" required minLength="7" placeholder="+88017XXXXXXXX" /></label>
              </div>
              <div className="form-row-2">
                <label>পাসওয়ার্ড (কমপক্ষে ১০ অক্ষর)<input name="password" type="password" required minLength="10" /></label>
                <label>পাসওয়ার্ড নিশ্চিত করুন<input name="confirm_password" type="password" required minLength="10" /></label>
              </div>
              <button className="button button-primary full-button" disabled={busy}>
                {busy ? "নিবন্ধন হচ্ছে…" : "পুলিশ অ্যাকাউন্ট নিবন্ধন করুন →"}
              </button>
            </form>
          </section>

          <section className="panel">
            <div className="panel-top">
              <div><div className="section-kicker">REGISTERED POLICE</div><h2>নিবন্ধিত ট্রাফিক পুলিশ</h2></div>
              <span className="badge badge-blue">{users.filter((u) => u.user_role === "POLICE").length} জন</span>
            </div>
            <div className="item-list">
              {users.filter((u) => u.user_role === "POLICE").map((p) => (
                <div className="item-card" key={p.id}>
                  <div>
                    <span className={`badge ${p.is_active ? "badge-teal" : "badge-red"}`}>
                      {p.is_active ? "ACTIVE" : "SUSPENDED"}
                    </span>
                    <h3>{p.full_name} {p.badge_number ? `(${p.badge_number})` : ""}</h3>
                    <p>{p.email} · {p.phone}</p>
                    {p.assigned_zone && <p>জোন: {p.assigned_zone}</p>}
                  </div>
                  <button className="button button-outline button-sm" onClick={() => toggleUserActive(p)}>
                    {p.is_active ? "স্থগিত করুন" : "সক্রিয় করুন"}
                  </button>
                </div>
              ))}
              {!users.some((u) => u.user_role === "POLICE") && (
                <p className="muted">এখনো কোনো ট্রাফিক পুলিশ নিবন্ধিত নেই।</p>
              )}
            </div>
          </section>
        </div>
      )}

      {subtab === "driver" && (
        <div className="grid-2">
          <section className="panel">
            <div className="section-kicker">NEW BUS DRIVER</div>
            <h2>বাস চালক অ্যাকাউন্ট তৈরি</h2>
            <p className="muted">সরকারি ড্রাইভিং লাইসেন্স যাচাই করে নির্ধারিত বাস ও জোনসহ বাস চালক নিবন্ধন করুন।</p>
            <form className="form-stack" onSubmit={(e) => submitStaff(e, "DRIVER")}>
              <label>চালকের পুরো নাম<input name="full_name" required minLength="2" placeholder="মোঃ রফিকুল ইসলাম" /></label>
              <div className="form-row-2">
                <label>সরকারি লাইসেন্স নম্বর<input name="license_number" required maxLength="100" placeholder="BRTA-DL-884210" /></label>
                <label>নির্ধারিত বাস নম্বর<input name="assigned_vehicle" required maxLength="64" placeholder="ঢাকা মেট্রো-ব ১১-২৩৪৫" /></label>
              </div>
              <label>প্রাথমিক রুট / জোন<input name="assigned_zone" maxLength="150" placeholder="মিরপুর ১ – ফার্মগেট" /></label>
              <div className="form-row-2">
                <label>ইমেইল<input name="email" type="email" required placeholder="driver@smarttransit.bd" /></label>
                <label>ফোন নম্বর<input name="phone" type="tel" required minLength="7" placeholder="+88018XXXXXXXX" /></label>
              </div>
              <div className="form-row-2">
                <label>পাসওয়ার্ড (কমপক্ষে ১০ অক্ষর)<input name="password" type="password" required minLength="10" /></label>
                <label>পাসওয়ার্ড নিশ্চিত করুন<input name="confirm_password" type="password" required minLength="10" /></label>
              </div>
              <button className="button button-primary full-button" disabled={busy}>
                {busy ? "নিবন্ধন হচ্ছে…" : "বাস চালক নিবন্ধন করুন →"}
              </button>
            </form>
          </section>

          <section className="panel">
            <div className="panel-top">
              <div><div className="section-kicker">REGISTERED DRIVERS</div><h2>নিবন্ধিত বাস চালক</h2></div>
              <span className="badge badge-teal">{users.filter((u) => u.user_role === "DRIVER").length} জন</span>
            </div>
            <div className="item-list">
              {users.filter((u) => u.user_role === "DRIVER").map((d) => (
                <div className="item-card" key={d.id}>
                  <div>
                    <span className={`badge ${d.is_active ? "badge-teal" : "badge-red"}`}>
                      {d.is_active ? "ACTIVE" : "SUSPENDED"}
                    </span>{" "}
                    <span className={`badge ${d.has_gov_license ? "badge-blue" : "badge-amber"}`}>
                      {d.has_gov_license ? "লাইসেন্স অনুমোদিত" : "লাইসেন্স নেই"}
                    </span>
                    <h3>{d.full_name}</h3>
                    <p>{d.email} · {d.phone}</p>
                    <p>
                      {d.assigned_vehicle ? `বাস: ${d.assigned_vehicle} · ` : ""}
                      {d.license_number ? `লাইসেন্স: ${d.license_number}` : ""}
                    </p>
                  </div>
                  <div className="item-actions">
                    <button className="button button-outline button-sm" onClick={() => toggleGovLicense(d)}>
                      {d.has_gov_license ? "লাইসেন্স বাতিল" : "লাইসেন্স দিন"}
                    </button>
                    <button className="button button-outline button-sm" onClick={() => toggleUserActive(d)}>
                      {d.is_active ? "স্থগিত" : "সক্রিয়"}
                    </button>
                  </div>
                </div>
              ))}
              {!users.some((u) => u.user_role === "DRIVER") && (
                <p className="muted">এখনো কোনো বাস চালক নিবন্ধিত নেই।</p>
              )}
            </div>
          </section>
        </div>
      )}

      {subtab === "ambulance" && (
        <div className="grid-2">
          <section className="panel">
            <div className="section-kicker">AMBULANCE FLEET REGISTRATION</div>
            <h2>নতুন অ্যাম্বুলেন্স ও চালক নিবন্ধন</h2>
            <p className="muted">জরুরি ডিসপ্যাচের জন্য অ্যাম্বুলেন্স গাড়ি ও এর চালক/অপারেটর পোর্টাল অ্যাকাউন্ট একসাথে নিবন্ধন করুন।</p>
            <form className="form-stack" onSubmit={submitAmbulance}>
              <div className="form-row-2">
                <label>অ্যাম্বুলেন্স রেজিস্ট্রেশন নম্বর<input name="registration_number" required minLength="3" placeholder="ঢাকা মেট্রো-ছ ৭১-০৯১১" /></label>
                <label>অ্যাম্বুলেন্স ধরন
                  <select name="ambulance_type" defaultValue="ICU">
                    <option value="BASIC">Basic Life Support</option>
                    <option value="ICU">ICU Ambulance</option>
                    <option value="TRAUMA">Trauma / Accident</option>
                    <option value="NICU">NICU Ambulance</option>
                  </select>
                </label>
              </div>
              <div className="form-row-2">
                <label>হাসপাতাল / বেস স্টেশন<input name="hospital_name" required placeholder="ঢাকা মেডিকেল কলেজ হাসপাতাল" /></label>
                <label>এলাকা / জোন<input name="zone" required placeholder="শাহবাগ / পল্টন" /></label>
              </div>
              <div className="form-row-2">
                <label>জরুরি হটলাইন ফোন<input name="contact_phone" required minLength="7" placeholder="+88017XXXXXXXX" /></label>
                <label>প্রাথমিক অবস্থা
                  <select name="status" defaultValue="AVAILABLE">
                    <option value="AVAILABLE">Available (প্রস্তুত)</option>
                    <option value="ON_DUTY">On Duty (ডিউটিতে)</option>
                    <option value="MAINTENANCE">Maintenance (মেরামত)</option>
                  </select>
                </label>
              </div>

              <label className="checkbox-row">
                <input type="checkbox" checked={createAmbDriver} onChange={(e) => setCreateAmbDriver(e.target.checked)} />
                নতুন অ্যাম্বুলেন্স চালক (AMBULANCE Portal) অ্যাকাউন্ট একসাথে তৈরি করুন
              </label>

              {createAmbDriver ? (
                <>
                  <div className="form-row-2">
                    <label>চালকের নাম<input name="driver_full_name" required placeholder="করিম উদ্দিন" /></label>
                    <label>চালকের লাইসেন্স নম্বর<input name="driver_license_number" placeholder="BRTA-AMB-5521" /></label>
                  </div>
                  <div className="form-row-2">
                    <label>চালকের ইমেইল<input name="driver_email" type="email" required placeholder="amb@smarttransit.bd" /></label>
                    <label>চালকের ফোন<input name="driver_phone" type="tel" required minLength="7" placeholder="+88019XXXXXXXX" /></label>
                  </div>
                  <div className="form-row-2">
                    <label>চালকের পাসওয়ার্ড (১০+ অক্ষর)<input name="driver_password" type="password" required minLength="10" /></label>
                    <label>পাসওয়ার্ড নিশ্চিত করুন<input name="driver_confirm_password" type="password" required minLength="10" /></label>
                  </div>
                </>
              ) : (
                <label>আগের নিবন্ধিত অ্যাম্বুলেন্স চালক নির্বাচন (ঐচ্ছিক)
                  <select name="driver_user_id" defaultValue="">
                    <option value="">-- চালক নির্বাচন করুন --</option>
                    {ambulanceDrivers.map((d) => (
                      <option key={d.id} value={d.id}>{d.full_name} ({d.phone})</option>
                    ))}
                  </select>
                </label>
              )}

              <button className="button button-primary full-button" disabled={busy}>
                {busy ? "সংরক্ষণ হচ্ছে…" : "অ্যাম্বুলেন্স নিবন্ধন সম্পন্ন করুন →"}
              </button>
            </form>
          </section>

          <section className="panel">
            <div className="panel-top">
              <div><div className="section-kicker">AMBULANCE FLEET</div><h2>নিবন্ধিত অ্যাম্বুলেন্স বহর</h2></div>
              <span className="badge badge-teal">{ambulances.length} টি</span>
            </div>
            <div className="item-list">
              {ambulances.map((amb) => (
                <div className="item-card" key={amb.id}>
                  <div>
                    <span className={`badge ${amb.status === "AVAILABLE" ? "badge-teal" : amb.status === "ON_DUTY" ? "badge-amber" : "badge-red"}`}>
                      {amb.status}
                    </span>{" "}
                    <span className="badge badge-blue">{amb.ambulance_type}</span>
                    <h3>🚑 {amb.registration_number}</h3>
                    <p>{amb.hospital_name} · জোন: {amb.zone}</p>
                    <p>ফোন: {amb.contact_phone} {amb.driver_name ? `· চালক: ${amb.driver_name} (${amb.driver_phone})` : "· চালক সংযুক্ত নেই"}</p>
                  </div>
                  <div className="item-actions">
                    <select
                      className="inline-input"
                      value={amb.status}
                      onChange={(e) => updateAmbulanceStatus(amb.id, e.target.value)}
                    >
                      <option value="AVAILABLE">AVAILABLE</option>
                      <option value="ON_DUTY">ON_DUTY</option>
                      <option value="MAINTENANCE">MAINTENANCE</option>
                    </select>
                    <button className="button button-danger button-sm" onClick={() => deleteAmbulance(amb.id)}>মুছুন</button>
                  </div>
                </div>
              ))}
              {!ambulances.length && <p className="muted">এখনো কোনো অ্যাম্বুলেন্স নিবন্ধিত হয়নি।</p>}
            </div>
          </section>
        </div>
      )}

      {subtab === "directory" && (
        <section className="panel">
          <div className="panel-top">
            <div><div className="section-kicker">ALL ACCOUNTS</div><h2>সকল ব্যবহারকারী ও স্টাফ ডিরেক্টরি</h2></div>
          </div>
          <div className="toolbar">
            <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              <option value="ALL">সকল রোল (All)</option>
              <option value="POLICE">Traffic Police</option>
              <option value="DRIVER">Bus Driver</option>
              <option value="AMBULANCE">Ambulance Operator</option>
              <option value="CITIZEN">Citizen</option>
            </select>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="নাম, ইমেইল, ফোন, ব্যাজ বা গাড়ি খুঁজুন…"
              style={{ minWidth: "250px", flex: 1 }}
            />
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>নাম ও যোগাযোগ</th>
                  <th>রোল</th>
                  <th>বিস্তারিত (জোন/ব্যাজ/গাড়ি)</th>
                  <th>অবস্থা</th>
                  <th>অ্যাকশন</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <strong>{u.full_name}</strong>
                      <div className="muted">{u.email} · {u.phone}</div>
                    </td>
                    <td><span className="badge badge-blue">{u.user_role}</span></td>
                    <td>
                      {u.badge_number && <div>ব্যাজ: {u.badge_number}</div>}
                      {u.assigned_vehicle && <div>গাড়ি: {u.assigned_vehicle}</div>}
                      {u.license_number && <div>লাইসেন্স: {u.license_number}</div>}
                      {u.assigned_zone && <div>জোন: {u.assigned_zone}</div>}
                      {u.user_role === "CITIZEN" && <div>Level {u.current_level} · {u.total_points} XP</div>}
                    </td>
                    <td>
                      <span className={`badge ${u.is_active ? "badge-teal" : "badge-red"}`}>
                        {u.is_active ? "ACTIVE" : "SUSPENDED"}
                      </span>
                    </td>
                    <td>
                      <div className="item-actions">
                        <button className="button button-outline button-sm" onClick={() => toggleUserActive(u)}>
                          {u.is_active ? "স্থগিত" : "সক্রিয়"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
