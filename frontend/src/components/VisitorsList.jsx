import { useEffect, useState } from "react";
import { getVisitors } from "../api";

function normalizeStringList(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => typeof item === "string" && item.trim().length > 0);
}

// Keep only verified directory entries and allowlisted public fields.
function toAuthorizedVisitor(item) {
  if (!item || typeof item !== "object" || item.verified !== true) return null;
  if (typeof item.id !== "string" || typeof item.name !== "string" || typeof item.hospital !== "string") {
    return null;
  }
  const name = item.name.trim();
  const hospital = item.hospital.trim();
  if (!name || !hospital) return null;

  return {
    id: item.id,
    name,
    hospital,
    languages: normalizeStringList(item.languages),
    interests: normalizeStringList(item.interests),
    hourly_rate:
      typeof item.hourly_rate === "number" && Number.isFinite(item.hourly_rate) && item.hourly_rate >= 0
        ? item.hourly_rate
        : null,
    rating:
      typeof item.rating === "number" && Number.isFinite(item.rating) && item.rating >= 0 && item.rating <= 5
        ? item.rating
        : null,
    verified: true,
  };
}

export function VisitorsList() {
  const [visitors, setVisitors] = useState([]);
  const [hospitalInput, setHospitalInput] = useState("");
  const [hospitalFilter, setHospitalFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");

    getVisitors(hospitalFilter, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(data)) {
          throw new Error("טעינת רשימת המבקרים נכשלה. נסו שוב.");
        }
        setVisitors(data.map(toAuthorizedVisitor).filter(Boolean));
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setVisitors([]);
          setError(err.message || "טעינת רשימת המבקרים נכשלה. נסו שוב.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [hospitalFilter, attempt]);

  const handleSearch = (event) => {
    event.preventDefault();
    const trimmed = hospitalInput.trim();
    if (trimmed === hospitalFilter) {
      setAttempt((current) => current + 1);
      return;
    }
    setHospitalFilter(trimmed);
  };

  const clearFilter = () => {
    setHospitalInput("");
    setHospitalFilter("");
  };

  return (
    <div className="visitors-panel">
      <form className="search-card visitors-filter" onSubmit={handleSearch}>
        <label htmlFor="visitors-hospital-filter">סינון לפי בית חולים</label>
        <div className="search-row">
          <input
            id="visitors-hospital-filter"
            value={hospitalInput}
            onChange={(event) => setHospitalInput(event.target.value)}
            maxLength={120}
            placeholder="לדוגמה: איכילוב"
          />
          <button type="submit">חיפוש מבקר</button>
        </div>
      </form>

      <div className="section-heading">
        <div>
          <p className="eyebrow">אנשים שאפשר לסמוך עליהם</p>
          <h2 id="visitors-list-title">מבקרים זמינים</h2>
        </div>
        {hospitalFilter && (
          <button className="text-button" type="button" onClick={clearFilter}>
            ניקוי סינון
          </button>
        )}
      </div>

      {loading && <p className="status" role="status">טוען מבקרים…</p>}

      {!loading && error && (
        <div className="error visitors-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setAttempt((current) => current + 1)}>
            ניסיון נוסף
          </button>
        </div>
      )}

      {!loading && !error && visitors.length === 0 && (
        <p className="status" role="status">
          {hospitalFilter
            ? "לא נמצאו מבקרים בבית החולים שבחרתם."
            : "אין כרגע מבקרים זמינים להצגה."}
        </p>
      )}

      {!loading && !error && visitors.length > 0 && (
        <div className="visitor-grid" aria-labelledby="visitors-list-title">
          {visitors.map((visitor) => (
            <article className="visitor-card" key={visitor.id}>
              <div className="avatar" aria-hidden="true">{visitor.name.charAt(0)}</div>
              <div className="visitor-title">
                <div>
                  <h3>{visitor.name}</h3>
                  <p>{visitor.hospital}</p>
                </div>
                {visitor.rating !== null && (
                  <span className="rating" aria-label={`דירוג ${visitor.rating.toFixed(1)}`}>
                    ★ {visitor.rating.toFixed(1)}
                  </span>
                )}
              </div>

              {(visitor.languages.length > 0 || visitor.interests.length > 0) && (
                <div className="tags">
                  {visitor.languages.map((language, index) => (
                    <span key={`lang-${index}-${language}`}>{language}</span>
                  ))}
                  {visitor.interests.map((interest, index) => (
                    <span key={`interest-${index}-${interest}`}>{interest}</span>
                  ))}
                </div>
              )}

              <div className="card-footer">
                {visitor.hourly_rate !== null ? (
                  <strong>
                    ₪{visitor.hourly_rate}
                    <small> / שעה</small>
                  </strong>
                ) : (
                  <span />
                )}
                <span className="verified-badge">מבקר מאומת</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
