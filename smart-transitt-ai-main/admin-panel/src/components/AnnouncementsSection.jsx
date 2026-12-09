import { useCallback, useEffect, useState } from "react";
import { api } from "../api";

export default function AnnouncementsSection({ notify }) {
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api("/api/v1/admin/announcements");
      setItems(res.announcements);
    } catch (error) {
      notify(error.message, true);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const raw = Object.fromEntries(new FormData(form));
    setBusy(true);
    try {
      await api("/api/v1/admin/announcements", {
        method: "POST",
        body: JSON.stringify({ ...raw, active: true }),
      });
      notify("সিস্টেম নোটিশ প্রকাশিত হয়েছে।");
      form.reset();
      await load();
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function toggle(item) {
    try {
      await api(`/api/v1/admin/announcements/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ active: !item.active }),
      });
      notify("নোটিশের অবস্থা আপডেট হয়েছে।");
      await load();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function remove(id) {
    try {
      await api(`/api/v1/admin/announcements/${id}`, { method: "DELETE" });
      notify("নোটিশ মুছে ফেলা হয়েছে।");
      await load();
    } catch (error) {
      notify(error.message, true);
    }
  }

  return (
    <div className="main-area">
      <div className="section-header">
        <div>
          <div className="section-kicker">SYSTEM BROADCASTS / LIVE ALERTS</div>
          <h1>সিস্টেম নোটিশ ও সতর্কবার্তা</h1>
        </div>
        <button className="button button-outline" onClick={load}>রিফ্রেশ ↻</button>
      </div>

      <div className="grid-2">
        <section className="panel">
          <div className="section-kicker">PUBLISH ANNOUNCEMENT</div>
          <h2>নতুন সতর্কবার্তা প্রকাশ</h2>
          <p className="muted">এই নোটিশগুলো সরাসরি মূল ইউজার পোর্টালের (URL 1) নির্দিষ্ট বা সকল ব্যবহারকারীর ড্যাশবোর্ডে দেখাবে।</p>
          <form className="form-stack" onSubmit={submit}>
            <label>শিরোনাম<input name="title" required minLength="3" placeholder="যেমন: ফার্মগেটে ট্রাফিক ডাইভারশন চলছে" /></label>
            <label>বিস্তারিত বার্তা<textarea name="message" required minLength="3" placeholder="সকল বাস চালক ও যাত্রীদের বিকল্প সড়ক ব্যবহারের অনুরোধ করা হলো।" /></label>
            <div className="form-row-2">
              <label>গুরুত্ব (Severity)
                <select name="severity" defaultValue="WARNING">
                  <option value="INFO">INFO (সাধারণ তথ্য)</option>
                  <option value="WARNING">WARNING (সতর্কতা)</option>
                  <option value="URGENT">URGENT (জরুরি)</option>
                </select>
              </label>
              <label>টার্গেট পোর্টাল
                <select name="target_role" defaultValue="ALL">
                  <option value="ALL">সকল পোর্টাল (ALL)</option>
                  <option value="CITIZEN">নাগরিক (CITIZEN)</option>
                  <option value="POLICE">ট্রাফিক পুলিশ (POLICE)</option>
                  <option value="DRIVER">বাস চালক (DRIVER)</option>
                  <option value="AMBULANCE">অ্যাম্বুলেন্স (AMBULANCE)</option>
                </select>
              </label>
            </div>
            <button className="button button-primary full-button" disabled={busy}>
              {busy ? "প্রকাশ হচ্ছে…" : "সিস্টেম নোটিশ প্রকাশ করুন →"}
            </button>
          </form>
        </section>

        <section className="panel">
          <div className="panel-top"><h2>প্রকাশিত নোটিশসমূহ</h2><span className="badge badge-teal">{items.length} টি</span></div>
          <div className="item-list">
            {items.map((item) => (
              <div className="item-card" key={item.id}>
                <div>
                  <span className={`badge ${item.severity === "URGENT" ? "badge-red" : item.severity === "WARNING" ? "badge-amber" : "badge-blue"}`}>
                    {item.severity}
                  </span>{" "}
                  <span className="badge badge-teal">{item.target_role}</span>{" "}
                  {!item.active && <span className="badge badge-red">HIDDEN</span>}
                  <h3>{item.title}</h3>
                  <p>{item.message}</p>
                </div>
                <div className="item-actions">
                  <button className="button button-outline button-sm" onClick={() => toggle(item)}>
                    {item.active ? "লুকান" : "প্রকাশ করুন"}
                  </button>
                  <button className="button button-danger button-sm" onClick={() => remove(item.id)}>মুছুন</button>
                </div>
              </div>
            ))}
            {!items.length && <p className="muted">এখনো কোনো নোটিশ প্রকাশ করা হয়নি।</p>}
          </div>
        </section>
      </div>
    </div>
  );
}
