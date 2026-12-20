import { useEffect, useMemo, useState } from "react";
import { createVisitRequest, getVisitors } from "./api";

const initialForm = {
  requester_name: "",
  phone: "",
  hospital: "",
  visit_date: "",
  start_time: "",
  duration_hours: 1,
  notes: "",
};

function App() {
  const [visitors, setVisitors] = useState([]);
  const [hospital, setHospital] = useState("");
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState(initialForm);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const minimumDate = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const loadVisitors = async (filter = "") => {
    setLoading(true);
    setError("");
    try {
      setVisitors(await getVisitors(filter));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadVisitors();
  }, []);

  const chooseVisitor = (visitor) => {
    setSelected(visitor);
    setForm((current) => ({ ...current, hospital: visitor.hospital }));
    setMessage("");
    window.setTimeout(() => document.getElementById("request-form")?.scrollIntoView({ behavior: "smooth" }), 0);
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!selected) return;
    setError("");
    setMessage("");
    try {
      await createVisitRequest({
        ...form,
        visitor_id: selected.id,
        duration_hours: Number(form.duration_hours),
      });
      setMessage("הבקשה נשלחה בהצלחה. המבקר יקבל אותה לאישור.");
      setForm({ ...initialForm, hospital: selected.hospital });
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  return (
    <main>
      <header className="hero">
        <nav className="nav shell" aria-label="ניווט ראשי">
          <a className="brand" href="#top" aria-label="VisitMe דף הבית">
            <span className="brand-mark">V</span>
            <span>VisitMe</span>
          </a>
          <span className="trust-note">מבקרים מאומתים · תשלום מאובטח</span>
        </nav>

        <section className="hero-content shell" id="top">
          <div>
            <p className="eyebrow">אף מטופל לא צריך להישאר לבד</p>
            <h1>מוצאים חברה אנושית למי שחשוב לכם</h1>
            <p className="hero-copy">
              בחרו מבקר מאומת לפי בית חולים, שפה ותחומי עניין ושלחו בקשת ביקור בתוך דקות.
            </p>
          </div>

          <form
            className="search-card"
            onSubmit={(event) => {
              event.preventDefault();
              loadVisitors(hospital);
            }}
          >
            <label htmlFor="hospital-search">באיזה בית חולים?</label>
            <div className="search-row">
              <input
                id="hospital-search"
                value={hospital}
                onChange={(event) => setHospital(event.target.value)}
                placeholder="לדוגמה: איכילוב"
              />
              <button type="submit">חיפוש מבקר</button>
            </div>
          </form>
        </section>
      </header>

      <section className="shell visitors-section" aria-labelledby="visitors-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">אנשים שאפשר לסמוך עליהם</p>
            <h2 id="visitors-title">מבקרים זמינים</h2>
          </div>
          {hospital && <button className="text-button" onClick={() => { setHospital(""); loadVisitors(); }}>ניקוי סינון</button>}
        </div>

        {loading && <p className="status">טוענים מבקרים…</p>}
        {!loading && visitors.length === 0 && <p className="status">לא נמצאו מבקרים בבית החולים שבחרתם.</p>}
        <div className="visitor-grid">
          {visitors.map((visitor) => (
            <article className="visitor-card" key={visitor.id}>
              <div className="avatar" aria-hidden="true">{visitor.name.charAt(0)}</div>
              <div className="visitor-title">
                <div>
                  <h3>{visitor.name}</h3>
                  <p>{visitor.hospital}</p>
                </div>
                <span className="rating">★ {visitor.rating}</span>
              </div>
              <div className="tags">
                {visitor.languages.map((language) => <span key={language}>{language}</span>)}
                {visitor.interests.map((interest) => <span key={interest}>{interest}</span>)}
              </div>
              <div className="card-footer">
                <strong>₪{visitor.hourly_rate}<small> / שעה</small></strong>
                <button onClick={() => chooseVisitor(visitor)}>בחירת מבקר</button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {selected && (
        <section className="request-section" id="request-form">
          <div className="shell request-layout">
            <div>
              <p className="eyebrow">בקשת ביקור</p>
              <h2>מתאמים ביקור עם {selected.name}</h2>
              <p>הבקשה תישמר במערכת ותישלח למבקר לאישור.</p>
            </div>
            <form className="request-form" onSubmit={submit}>
              <label>שם הפונה<input required minLength="2" value={form.requester_name} onChange={(e) => setForm({ ...form, requester_name: e.target.value })} /></label>
              <label>טלפון<input required inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
              <label>בית חולים<input required value={form.hospital} onChange={(e) => setForm({ ...form, hospital: e.target.value })} /></label>
              <label>תאריך<input required type="date" min={minimumDate} value={form.visit_date} onChange={(e) => setForm({ ...form, visit_date: e.target.value })} /></label>
              <label>שעת התחלה<input required type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} /></label>
              <label>משך הביקור<select value={form.duration_hours} onChange={(e) => setForm({ ...form, duration_hours: e.target.value })}><option value="1">שעה</option><option value="2">שעתיים</option><option value="3">3 שעות</option></select></label>
              <label className="wide">הערות<textarea rows="3" maxLength="500" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="מחלקה, חדר או מידע חשוב למבקר" /></label>
              <button className="wide submit-button" type="submit">שליחת בקשה</button>
              {message && <p className="wide success" role="status">{message}</p>}
              {error && <p className="wide error" role="alert">{error}</p>}
            </form>
          </div>
        </section>
      )}

      {!selected && error && <p className="shell error" role="alert">{error}</p>}

      <footer>
        <div className="shell">VisitMe · תשתית פיתוח ראשונית</div>
      </footer>
    </main>
  );
}

export default App;

