import { useEffect, useState } from "react";
import { api } from "../api";

export default function ChatBox({ role, notify }) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [stations, setStations] = useState([]);
  const [showHotlines, setShowHotlines] = useState(false);
  const [hotlines, setHotlines] = useState([]);
  const [hotlinesLoaded, setHotlinesLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    api("/api/v1/chat/history")
      .then((result) => {
        if (active) setMessages(result.messages);
      })
      .catch((error) => {
        if (active) notify(error.message, true);
      });
    return () => {
      active = false;
    };
  }, [role, notify]);

  useEffect(() => {
    if (role !== "CITIZEN" || !showHotlines || hotlinesLoaded) return undefined;
    let active = true;
    api("/api/v1/emergency/contacts")
      .then(({ contacts }) => {
        if (active) {
          setHotlines(contacts);
          setHotlinesLoaded(true);
        }
      })
      .catch((error) => {
        if (active) notify(error.message, true);
      });
    return () => {
      active = false;
    };
  }, [role, showHotlines, hotlinesLoaded, notify]);

  async function send(text, location = null) {
    const content = text.trim();
    if (!content || sending) return;
    setSending(true);
    setMessages((current) => [...current, { id: `pending-${Date.now()}`, role: "USER", content }]);
    setDraft("");
    try {
      const response = await api("/api/v1/chat/messages", {
        method: "POST",
        body: JSON.stringify({ message: content, ...(location || {}) }),
      });
      setMessages((current) => [...current, { id: `answer-${Date.now()}`, role: "ASSISTANT", content: response.reply }]);
      setStations(response.nearby_stations || []);
    } catch (error) {
      setMessages((current) => current.filter((message) => !String(message.id).startsWith("pending-")));
      setDraft(content);
      notify(error.message, true);
    } finally {
      setSending(false);
    }
  }

  function askNearby() {
    if (!navigator.geolocation) {
      notify("এই ব্রাউজারে অবস্থান-সুবিধা নেই।", true);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => send("আমার নিকটস্থ থানা কোথায়?", {
        latitude: coords.latitude,
        longitude: coords.longitude,
      }),
      () => notify("অবস্থান শেয়ার করা যায়নি। permission দিন অথবা পরে চেষ্টা করুন।", true),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  }

  function submit(event) {
    event.preventDefault();
    send(draft);
  }

  const suggestions = role === "CITIZEN"
    ? [
        "জরুরি অবস্থায় কী করব?",
        "আমার মোবাইল ফোন চুরি হয়েছে। কী করব?",
        "অনলাইনে ব্ল্যাকমেইল করলে কী করব?",
        "থানায় অনলাইনে জিডি করতে পারব?",
        "আগুন লাগলে কী করব?",
      ]
    : role === "POLICE"
      ? ["রিপোর্ট যাচাইয়ের সময় কী খেয়াল রাখব?", "জরুরি পরিস্থিতিতে কী করব?"]
      : role === "AMBULANCE"
        ? ["দুর্ঘটনা হলে কী করব?", "জরুরি পরিস্থিতিতে কী করব?"]
        : ["দুর্ঘটনা হলে কী করব?", "নিরাপদে বাস চালানোর পরামর্শ দিন।"];

  return (
    <section className="panel chat-panel" id="help-chat">
      <div className="panel-heading">
        <div><div className="section-kicker">PRIVATE ASSISTANT / {role}</div><h2>সুরক্ষা সহায়তা চ্যাট</h2></div>
        <span className="ai-badge"><i /> LOCAL AI</span>
      </div>
      <div className="chat-privacy">
        <span>🔐</span>
        <p>চ্যাট আপনার এই পোর্টাল ও অ্যাকাউন্টেই সীমিত; ডেটাবেসে এনক্রিপ্ট করে রাখা হয়। AI উত্তর স্থানীয় জরুরি-তথ্য থেকে আসে — বাইরের AI-কে আপনার প্রশ্ন পাঠানো হয় না।</p>
      </div>
      <div className="chat-transcript" aria-live="polite">
        {messages.length === 0 && (
          <div className="assistant-message">
            <span className="assistant-avatar">AI</span>
            <p>আমি জরুরি যোগাযোগ, থানায় অভিযোগ জানানোর সাধারণ ধাপ এবং যাতায়াত-নিরাপত্তার বিষয়ে সাহায্য করতে পারি। জরুরি বিপদে সরাসরি ৯৯৯-এ কল করুন।</p>
          </div>
        )}
        {messages.map((message) => (
          <div className={`chat-message ${message.role === "USER" ? "chat-message-user" : "assistant-message"}`} key={message.id}>
            {message.role === "ASSISTANT" && <span className="assistant-avatar">AI</span>}
            <p>{message.content}</p>
          </div>
        ))}
        {sending && <div className="typing-indicator"><i /><i /><i /> সহকারী উত্তর তৈরি করছে</div>}
      </div>
      {stations.length > 0 && (
        <div className="station-results">
          {stations.map((station) => (
            <article key={`${station.name}-${station.area}`}>
              <strong>{station.name}</strong><span>{station.address} · {station.distance_km} km</span>
              {station.phone && <a href={`tel:${station.phone}`}>{station.phone}</a>}
            </article>
          ))}
        </div>
      )}
      <div className="chat-suggestions">
        {role === "CITIZEN" && <button onClick={askNearby}>◉ নিকটস্থ থানা খুঁজুন</button>}
        {suggestions.map((suggestion) => <button key={suggestion} onClick={() => send(suggestion)}>{suggestion}</button>)}
      </div>
      {role === "CITIZEN" && (
        <div className="emergency-directory">
          <button
            type="button"
            className="directory-toggle"
            aria-expanded={showHotlines}
            onClick={() => setShowHotlines((visible) => !visible)}
          >
            {showHotlines ? "জরুরি নম্বর লুকান" : "বাংলাদেশের জরুরি নম্বর দেখুন"}
          </button>
          {showHotlines && (
            <div className="hotline-list">
              <p>যাচাই বাকি নম্বর বর্তমান নাও হতে পারে। তাৎক্ষণিক বিপদে ৯৯৯-এ কল করুন।</p>
              {hotlines.map((hotline) => (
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
          )}
        </div>
      )}
      <form className="chat-compose" onSubmit={submit}>
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength="2000"
          placeholder="আপনার প্রশ্ন লিখুন…"
          aria-label="সহকারীকে প্রশ্ন করুন"
        />
        <button className="button button-primary" disabled={sending || !draft.trim()} aria-label="পাঠান">↑</button>
      </form>
      <p className="chat-disclaimer">সাধারণ তথ্য মাত্র — এটি জরুরি সেবা বা আইনি পরামর্শের বিকল্প নয়।</p>
    </section>
  );
}
