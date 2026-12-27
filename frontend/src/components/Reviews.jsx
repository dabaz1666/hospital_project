import { useEffect, useState } from "react";
import { completeVisit, getAdminVisits, getMyReviews, getReviewableVisits, getVisitorReviews, getVisitors, submitVisitReview } from "../api";

const SORTS = [
  ["newest", "החדשות תחילה"], ["oldest", "הישנות תחילה"],
  ["rating_high", "דירוג גבוה תחילה"], ["rating_low", "דירוג נמוך תחילה"],
];

function useResource(load, deps) {
  const [record, setRecord] = useState({ data: null, error: "", loading: true });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setRecord({ data: null, error: "", loading: true });
    load(abort.signal).then(data => {
      if (!abort.signal.aborted) setRecord({ data, error: "", loading: false });
    }).catch(err => {
      if (!abort.signal.aborted) setRecord({ data: null, error: err.message || "הטעינה נכשלה.", loading: false });
    });
    return () => abort.abort();
  }, [...deps, attempt]);
  return { ...record, reload: () => setAttempt(n => n + 1) };
}

function LoadState({ resource }) {
  if (resource.loading) return <p role="status">טוען…</p>;
  if (resource.error) return <div role="alert" className="error review-feedback">{resource.error} <button type="button" onClick={resource.reload}>ניסיון נוסף</button></div>;
  return null;
}

function Stars({ rating }) {
  return <span className="rating" aria-label={`${rating} מתוך 5 כוכבים`}><span aria-hidden="true">{"★".repeat(rating)}{"☆".repeat(5 - rating)}</span></span>;
}

export function ReviewProfile({ visitorId, mine = false, revision = 0 }) {
  const [sort, setSort] = useState("newest");
  const result = useResource(signal => mine ? getMyReviews(sort, signal) : getVisitorReviews(visitorId, sort, signal),
    [visitorId, mine, sort, revision]);
  const profile = result.data;
  return <section className="profile-form reviews-panel" aria-label="דירוגים וביקורות">
    <h2>דירוגים וביקורות {profile?.name ? `– ${profile.name}` : ""}</h2>
    <label>מיון ביקורות
      <select value={sort} onChange={e => setSort(e.target.value)}>
        {SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
    <LoadState resource={result} />
    {!result.loading && !result.error && !profile && <p className="status">עדיין לא קושר פרופיל מבקר לחשבון.</p>}
    {profile && <>
      {profile.review_count ? <p className="review-average"><strong>★ {profile.average_rating.toFixed(2)} / 5</strong><span>{profile.review_count} ביקורות</span></p> :
        <p className="status">עדיין אין ביקורות למבקר זה.</p>}
      <ul className="reviews-list">
        {profile.reviews.map(review => <li key={review.id}>
          <div className="review-line"><Stars rating={review.rating} /><time dateTime={review.created_at}>{new Date(review.created_at).toLocaleDateString("he-IL")}</time></div>
          {review.comment && <p>{review.comment}</p>}
        </li>)}
      </ul>
    </>}
  </section>;
}

function ReviewForm({ visit, onSaved }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async e => {
    e.preventDefault();
    if (busy || !rating) return;
    setBusy(true); setError("");
    try {
      await submitVisitReview(visit.id, rating, comment);
      onSaved(visit.id);
    } catch (err) {
      setError(err.message);
    } finally { setBusy(false); }
  };
  return <form className="review-item" onSubmit={submit}>
    <h3>{visit.visitor_name}</h3>
    <p>{visit.visit_date} · {(visit?.start_time ?? "").slice(0, 5)}</p>
    <fieldset className="star-field">
      <legend>דירוג הביקור</legend>
      <div className="star-options">
        {[1, 2, 3, 4, 5].map(value => <label key={value} className={value <= rating ? "star-selected" : ""}>
          <input type="radio" name={`rating-${visit.id}`} value={value} checked={rating === value} onChange={() => setRating(value)} required aria-label={`${value} כוכבים`} />
          <span aria-hidden="true">★</span>
        </label>)}
      </div>
    </fieldset>
    <label>ביקורת (לא חובה)
      <textarea maxLength={1000} value={comment} onChange={e => setComment(e.target.value)} rows={3} placeholder="כתבו על חוויית הביקור בלבד" />
    </label>
    <p className="field-help">אין לכלול שמות מטופלים, פרטים רפואיים או מידע אישי.</p>
    {error && <p role="alert" className="error review-feedback">{error}</p>}
    <button type="submit" disabled={busy || !rating}>{busy ? "שולח…" : "שליחת ביקורת"}</button>
  </form>;
}

export function PatientReviews() {
  const visits = useResource(getReviewableVisits, []);
  const directory = useResource((signal) => getVisitors("", signal).catch((err) => (err?.status === 403 ? [] : Promise.reject(err))), []);
  const [saved, setSaved] = useState([]);
  const [selected, setSelected] = useState("");
  const verified = (Array.isArray(directory.data) ? directory.data : (directory.data?.visitors ?? [])).filter(v => v.verified);
  return <div className="reviews-workspace">
    <section className="profile-form reviews-panel">
      <h2>ביקורים שהושלמו</h2>
      <LoadState resource={visits}/>
      {visits.data?.length === 0 && <p className="status">אין ביקורים שהושלמו.</p>}
      {(Array.isArray(visits.data) ? visits.data : []).map(visit => visit.reviewed || saved.includes(visit.id) ?
        <article className="review-item" key={visit.id}><h3>{visit.visitor_name}</h3><p>{visit.visit_date} · {(visit?.start_time ?? "").slice(0, 5)}</p><p role="status">הביקורת כבר נשלחה.</p></article> :
        <ReviewForm key={visit.id} visit={visit} onSaved={id => setSaved(current => [...current, id])} />)}
    </section>
    <section className="profile-form reviews-panel">
      <h2>פרופיל מבקר</h2>
      <LoadState resource={directory}/>
      {directory.data && <label>בחרו מבקר
        <select value={selected} onChange={e => setSelected(e.target.value)}>
          <option value="">בחרו מבקר</option>
          {verified.map(v => <option value={v.id} key={v.id}>{v.name}</option>)}
        </select>
      </label>}
      {directory.data && !verified.length && <p className="status">אין מבקרים מאומתים להצגה.</p>}
    </section>
    {selected && <ReviewProfile key={selected} visitorId={selected} revision={saved.length} />}
  </div>;
}

export function AdminCompletion() {
  const visits = useResource(getAdminVisits, []);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState([]);
  const confirmed = (visits.data ?? []).filter(v => v.status === "confirmed" && !done.includes(v.id));
  const markComplete = async id => {
    setBusy(id); setError("");
    try { await completeVisit(id); setDone(current => [...current, id]); }
    catch (err) { setError(err.message); }
    finally { setBusy(""); }
  };
  return <section className="profile-form reviews-panel">
    <h2>אישור השלמת ביקור</h2>
    <p className="field-help">סמנו ביקור שהתקיים בפועל והסתיים. רק לאחר ההשלמה אפשר לדרג אותו.</p>
    <LoadState resource={visits} />
    {error && <p role="alert" className="error review-feedback">{error}</p>}
    {done.length > 0 && <p role="status">השלמת הביקור נשמרה.</p>}
    {visits.data && confirmed.length === 0 && <p className="status">אין ביקורים מאושרים הממתינים להשלמה.</p>}
    {confirmed.map(v => <article className="review-item" key={v.id}>
      <p>{v.visit_date} · {v.start_time.slice(0, 5)} · {v.duration_hours} שעות</p>
      <small>מזהה ביקור: {v.id}</small>
      <button type="button" disabled={!!busy} onClick={() => markComplete(v.id)}>סימון כהושלם</button>
    </article>)}
  </section>;
}


