import { useCallback, useEffect, useState } from "react";
import { api } from "../api";

export default function DirectorySection({ notify }) {
  const [subtab, setSubtab] = useState("stations");
  const [stations, setStations] = useState([]);
  const [hotlines, setHotlines] = useState([]);
  const [faqs, setFaqs] = useState([]);

  const loadAll = useCallback(async () => {
    try {
      const [sRes, hRes, fRes] = await Promise.all([
        api("/api/v1/admin/stations"),
        api("/api/v1/admin/hotlines"),
        api("/api/v1/admin/faqs"),
      ]);
      setStations(sRes.stations);
      setHotlines(hRes.hotlines);
      setFaqs(fRes.faqs);
    } catch (error) {
      notify(error.message, true);
    }
  }, [notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function addStation(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const raw = Object.fromEntries(new FormData(form));
    try {
      await api("/api/v1/admin/stations", {
        method: "POST",
        body: JSON.stringify({
          ...raw,
          latitude: Number(raw.latitude),
          longitude: Number(raw.longitude),
          verified: true,
        }),
      });
      notify("যাচাইকৃত থানা যোগ হয়েছে।");
      form.reset();
      await loadAll();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function toggleStationVerified(st) {
    try {
      await api(`/api/v1/admin/stations/${st.id}`, {
        method: "PATCH",
        body: JSON.stringify({ verified: !st.verified }),
      });
      notify("থানার যাচাই অবস্থা আপডেট হয়েছে।");
      await loadAll();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function deleteStation(id) {
    try {
      await api(`/api/v1/admin/stations/${id}`, { method: "DELETE" });
      notify("থানা মুছে ফেলা হয়েছে।");
      await loadAll();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function addHotline(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const raw = Object.fromEntries(new FormData(form));
    try {
      await api("/api/v1/admin/hotlines", {
        method: "POST",
        body: JSON.stringify({ ...raw, verified: raw.verified === "on", active: true }),
      });
      notify("জরুরি হটলাইন যোগ হয়েছে।");
      form.reset();
      await loadAll();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function toggleHotline(h, field) {
    try {
      await api(`/api/v1/admin/hotlines/${encodeURIComponent(h.code)}`, {
        method: "PATCH",
        body: JSON.stringify({ [field]: !h[field] }),
      });
      notify("হটলাইন আপডেট হয়েছে।");
      await loadAll();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function addFaq(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const raw = Object.fromEntries(new FormData(form));
    try {
      await api("/api/v1/admin/faqs", {
        method: "POST",
        body: JSON.stringify({ ...raw, verified: true, active: true }),
      });
      notify("সুরক্ষা AI FAQ যোগ হয়েছে।");
      form.reset();
      await loadAll();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function toggleFaq(faq) {
    try {
      await api(`/api/v1/admin/faqs/${faq.id}`, {
        method: "PATCH",
        body: JSON.stringify({ active: !faq.active }),
      });
      notify("FAQ স্ট্যাটাস আপডেট হয়েছে।");
      await loadAll();
    } catch (error) {
      notify(error.message, true);
    }
  }

  return (
    <div className="main-area">
      <div className="section-header">
        <div>
          <div className="section-kicker">SAFETY DIRECTORY / STATIONS · HOTLINES · AI FAQS</div>
          <h1>থানা, হটলাইন ও AI তথ্যভাণ্ডার</h1>
        </div>
        <button className="button button-outline" onClick={loadAll}>রিফ্রেশ ↻</button>
      </div>

      <div className="subnav" role="tablist">
        <button className={`subtab ${subtab === "stations" ? "active" : ""}`} onClick={() => setSubtab("stations")}>
          ১. যাচাইকৃত থানা ({stations.length})
        </button>
        <button className={`subtab ${subtab === "hotlines" ? "active" : ""}`} onClick={() => setSubtab("hotlines")}>
          ২. জরুরি হটলাইন ({hotlines.length})
        </button>
        <button className={`subtab ${subtab === "faqs" ? "active" : ""}`} onClick={() => setSubtab("faqs")}>
          ৩. সুরক্ষা AI FAQ ({faqs.length})
        </button>
      </div>

      {subtab === "stations" && (
        <div className="grid-2">
          <section className="panel">
            <div className="section-kicker">ADD POLICE STATION</div>
            <h2>যাচাইকৃত থানা যোগ করুন</h2>
            <p className="muted">নাগরিকদের "নিকটস্থ থানা খুঁজুন" ফিচারে শুধুমাত্র এখানে যাচাইকৃত থানাগুলো দেখানো হয়।</p>
            <form className="form-stack" onSubmit={addStation}>
              <label>থানার নাম<input name="name" required placeholder="যেমন: শাহবাগ থানা" /></label>
              <label>এলাকা<input name="area" required placeholder="শাহবাগ, ঢাকা" /></label>
              <label>ঠিকানা<input name="address" required placeholder="শাহবাগ মোড়, ঢাকা-১০০০" /></label>
              <label>ফোন নম্বর<input name="phone" placeholder="+8801320039520" /></label>
              <div className="form-row-2">
                <label>Latitude<input name="latitude" type="number" step="0.0001" defaultValue="23.7389" required /></label>
                <label>Longitude<input name="longitude" type="number" step="0.0001" defaultValue="90.3958" required /></label>
              </div>
              <button className="button button-primary full-button">যাচাইকৃত থানা সংরক্ষণ →</button>
            </form>
          </section>
          <section className="panel">
            <div className="panel-top"><h2>থানা তালিকা</h2><span className="badge badge-teal">{stations.length} টি</span></div>
            <div className="item-list">
              {stations.map((st) => (
                <div className="item-card" key={st.id}>
                  <div>
                    <span className={`badge ${st.verified ? "badge-teal" : "badge-amber"}`}>
                      {st.verified ? "VERIFIED" : "UNVERIFIED"}
                    </span>
                    <h3>{st.name} ({st.area})</h3>
                    <p>{st.address} {st.phone ? `· 📞 ${st.phone}` : ""}</p>
                    <p>GPS: {st.latitude}, {st.longitude}</p>
                  </div>
                  <div className="item-actions">
                    <button className="button button-outline button-sm" onClick={() => toggleStationVerified(st)}>
                      {st.verified ? "অযাচাইকৃত করুন" : "যাচাই করুন"}
                    </button>
                    <button className="button button-danger button-sm" onClick={() => deleteStation(st.id)}>মুছুন</button>
                  </div>
                </div>
              ))}
              {!stations.length && <p className="muted">এখনো কোনো থানা যোগ করা হয়নি।</p>}
            </div>
          </section>
        </div>
      )}

      {subtab === "hotlines" && (
        <div className="grid-2">
          <section className="panel">
            <div className="section-kicker">ADD HOTLINE</div>
            <h2>নতুন জরুরি হটলাইন</h2>
            <form className="form-stack" onSubmit={addHotline}>
              <div className="form-row-2">
                <label>কোড (Slug)<input name="code" required placeholder="ambulance-national" /></label>
                <label>ফোন নম্বর<input name="phone_number" required placeholder="16263" /></label>
              </div>
              <label>সেবার নাম<input name="service_name" required placeholder="স্বাস্থ্য বাতায়ন / অ্যাম্বুলেন্স" /></label>
              <label>কোন পরিস্থিতিতে ব্যবহারযোগ্য<input name="situations" required placeholder="চিকিৎসা পরামর্শ ও অ্যাম্বুলেন্স সহায়তা" /></label>
              <label>কীওয়ার্ড (| দিয়ে আলাদা)<input name="keywords" placeholder="health|ambulance|16263|ডাক্তার" /></label>
              <label className="checkbox-row"><input type="checkbox" name="verified" /> যাচাইকৃত (Verified) হিসেবে চিহ্নিত করুন</label>
              <button className="button button-primary full-button">হটলাইন যোগ করুন →</button>
            </form>
          </section>
          <section className="panel">
            <div className="panel-top"><h2>জরুরি হটলাইনসমূহ</h2></div>
            <div className="item-list">
              {hotlines.map((h) => (
                <div className="item-card" key={h.code}>
                  <div>
                    <span className={`badge ${h.verified ? "badge-teal" : "badge-amber"}`}>
                      {h.verified ? "যাচাইকৃত" : "যাচাই বাকি"}
                    </span>{" "}
                    {!h.active && <span className="badge badge-red">নিষ্ক্রিয়</span>}
                    <h3>{h.service_name} · {h.phone_number}</h3>
                    <p>{h.situations}</p>
                  </div>
                  <div className="item-actions">
                    <button className="button button-outline button-sm" onClick={() => toggleHotline(h, "verified")}>
                      {h.verified ? "যাচাই বাতিল" : "যাচাই করুন"}
                    </button>
                    <button className="button button-outline button-sm" onClick={() => toggleHotline(h, "active")}>
                      {h.active ? "লুকান" : "চালু করুন"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {subtab === "faqs" && (
        <div className="grid-2">
          <section className="panel">
            <div className="section-kicker">ADD AI KNOWLEDGE</div>
            <h2>সুরক্ষা AI প্রশ্নোত্তর যোগ করুন</h2>
            <form className="form-stack" onSubmit={addFaq}>
              <label>ক্যাটাগরি<input name="category" required placeholder="bus-safety" /></label>
              <label>প্রশ্ন<input name="question" required placeholder="বাসে অতিরিক্ত ভাড়া চাইলে কী করব?" /></label>
              <label>উত্তর<textarea name="answer" required placeholder="নির্ধারিত চার্ট দেখে ভাড়া দিন এবং SmartTransit পোর্টালে রিপোর্ট জমা দিন।" /></label>
              <label>কীওয়ার্ড (| দিয়ে আলাদা)<input name="keywords" required placeholder="অতিরিক্ত ভাড়া|ভাড়া|fare|overcharge" /></label>
              <button className="button button-primary full-button">FAQ যোগ করুন →</button>
            </form>
          </section>
          <section className="panel">
            <div className="panel-top"><h2>সক্রিয় AI FAQ সমূহ</h2></div>
            <div className="item-list">
              {faqs.map((f) => (
                <div className="item-card" key={f.id}>
                  <div>
                    <span className={`badge ${f.active ? "badge-teal" : "badge-red"}`}>
                      {f.active ? "ACTIVE" : "INACTIVE"}
                    </span>{" "}
                    <span className="badge badge-blue">{f.category}</span>
                    <h3>{f.question}</h3>
                    <p>{f.answer}</p>
                  </div>
                  <button className="button button-outline button-sm" onClick={() => toggleFaq(f)}>
                    {f.active ? "নিষ্ক্রিয়" : "সক্রিয়"}
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
