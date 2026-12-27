import { useEffect, useState } from "react";
import { getIncidentTickets, getIncidentVisits, resolveIncident, submitIncident } from "../api";

const CATEGORIES = {
  mismatch: "אי התאמה",
  inappropriate_behavior: "התנהגות לא הולמת",
};

function useIncidents(admin) {
  const [data, setData] = useState({ visits: [], tickets: [], loading: true, error: "" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(old => ({ ...old, loading: true, error: "" }));
    Promise.all([
      getIncidentTickets(controller.signal),
      admin ? Promise.resolve([]) : getIncidentVisits(controller.signal),
    ]).then(([tickets, visits]) => {
      if (!controller.signal.aborted) setData({ visits, tickets, loading: false, error: "" });
    }).catch(error => {
      if (!controller.signal.aborted) setData({ visits: [], tickets: [], loading: false, error: error.message });
    });
    return () => controller.abort();
  }, [admin, attempt]);
  return { ...data, reload: () => setAttempt(n => n + 1) };
}

function Ticket({ ticket, admin, onResolved }) {
  const [resolution, setResolution] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async event => {
    event.preventDefault();
    if (busy || resolution.trim().length < 5) return;
    setBusy(true); setError("");
    try { onResolved(await resolveIncident(ticket.id, resolution.trim())); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  return <article className="incident-ticket">
    <div className="incident-ticket-heading">
      <h3>{CATEGORIES[ticket.category]}</h3>
      <span className={`incident-badge ${ticket.status === "open" ? "incident-open" : "incident-resolved"}`}>
        {ticket.status === "open" ? "בבירור" : "נסגרה"}
      </span>
    </div>
    <p>{ticket.visitor_name} · {new Date(ticket.created_at).toLocaleDateString("he-IL")}</p>
    {admin && <p className="field-help">מדווח: {ticket.reporter_role === "patient" ? "מטופל / משפחה" : "מבקר"}</p>}
    <p className="incident-description">{ticket.description}</p>
    <p className="incident-reference">מספר פנייה: <bdi>{ticket.id}</bdi></p>
    {admin && <p className="incident-reference">מזהה ביקור: <bdi>{ticket.visit_id}</bdi></p>}
    <p className={ticket.release_blocked ? "incident-hold" : "incident-clear"}>
      {ticket.release_blocked ? "שחרור כספי הנאמנות חסום במערכת." : "חסימת שחרור הכספים הוסרה."}
    </p>
    {ticket.resolution && <div className="incident-resolution"><strong>סיכום הבירור</strong><p>{ticket.resolution}</p></div>}
    {admin && ticket.status === "open" && <form className="incident-resolve-form" onSubmit={submit}>
      <label>סיכום בירור
        <textarea value={resolution} onChange={e => setResolution(e.target.value)}
          maxLength={500} minLength={5} rows={3} required placeholder="תוצאת בירור הפנייה" />
      </label>
      {error && <p role="alert" className="error review-feedback">{error}</p>}
      <button type="submit" disabled={busy || resolution.trim().length < 5}>{busy ? "שומר…" : "סגירת פנייה"}</button>
    </form>}
  </article>;
}

export function IncidentsPage({ admin = false }) {
  const resource = useIncidents(admin);
  const [visitId, setVisitId] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const available = resource.visits.filter(v => !v.has_open_report);
  const canSubmit = available.some(v => v.id === visitId) && !!category && description.trim().length >= 5;
  const submit = async event => {
    event.preventDefault();
    if (busy || !canSubmit) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await submitIncident(visitId, category, description.trim());
      setNotice(`פנייה נפתחה לשירות הלקוחות. שחרור הכספים נחסם במערכת. מספר פנייה: ${response.ticket_id}`);
      setVisitId(""); setCategory(""); setDescription("");
      resource.reload();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  const onResolved = response => {
    setNotice(response.release_blocked
      ? "הפנייה נסגרה. שחרור הכספים עדיין חסום בגלל פנייה נוספת בבירור."
      : "הפנייה נסגרה והחסימה הוסרה.");
    resource.reload();
  };

  return <div className="reviews-workspace">
    {notice && <p role="status" className="incident-notice">{notice}</p>}
    {resource.loading && <p role="status" className="status">טוען פניות…</p>}
    {resource.error && <div role="alert" className="error review-feedback">{resource.error} <button type="button" onClick={resource.reload}>ניסיון נוסף</button></div>}
    {!admin && !resource.loading && !resource.error && <section className="profile-form incidents-panel">
      <h2>דיווח חדש</h2>
      {available.length === 0 ? <p className="status">אין ביקורים זמינים לדיווח חדש. ניתן לדווח על ביקור מאושר או שהושלם שאין עליו פנייה פתוחה שלך.</p> : (
        <form className="incident-form" onSubmit={submit}>
          <label>בחירת ביקור
            <select required value={visitId} onChange={e => setVisitId(e.target.value)}>
              <option value="">בחרו ביקור</option>
              {available.map(visit => <option key={visit.id} value={visit.id}>
                {visit.visitor_name} · {visit.visit_date} · {visit.start_time.slice(0, 5)}
              </option>)}
            </select>
          </label>
          <label>סיבת הדיווח
            <select required value={category} onChange={e => setCategory(e.target.value)}>
              <option value="">בחרו סיבה</option>
              {Object.entries(CATEGORIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>תיאור האירוע
            <textarea required minLength={5} maxLength={1000} rows={4} value={description}
              onChange={e => setDescription(e.target.value)} placeholder="תארו את אי ההתאמה או ההתנהגות" />
          </label>
          <p className="field-help">הדיווח נשלח באופן פרטי לשירות הלקוחות. אל תכללו פרטים רפואיים שלא נחוצים לבירור.</p>
          <div className="incident-hold">פתיחת פנייה תחסום שחרור כספי נאמנות במערכת עד לסיום בירור כל הפניות על הביקור.</div>
          {error && <p role="alert" className="error review-feedback">{error}</p>}
          <button type="submit" disabled={busy || !canSubmit}>{busy ? "שולח…" : "שליחת דיווח"}</button>
        </form>
      )}
    </section>}
    {!resource.loading && !resource.error && <section className="profile-form incidents-panel">
      <h2>{admin ? "פניות שירות לקוחות" : "הפניות שלי"}</h2>
      {resource.tickets.length === 0 && <p className="status">אין פניות להצגה.</p>}
      {resource.tickets.map(ticket => <Ticket key={ticket.id} ticket={ticket} admin={admin} onResolved={onResolved} />)}
    </section>}
  </div>;
}
