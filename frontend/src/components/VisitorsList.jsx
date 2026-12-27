import { useEffect, useState } from "react";
import { getVisitors } from "../api";
import { ReviewProfile } from "./Reviews";

const LANGUAGE_OPTIONS = ["עברית", "אנגלית", "ערבית", "רוסית", "צרפתית"];
const RATING_OPTIONS = [
  { value: "", label: "כל הדירוגים" },
  { value: "4.5", label: "4.5 ומעלה" },
  { value: "4", label: "4.0 ומעלה" },
  { value: "3.5", label: "3.5 ומעלה" },
  { value: "3", label: "3.0 ומעלה" },
];
const SORT_OPTIONS = [
  { value: "rating_desc", label: "דירוג: מהגבוה לנמוך" },
  { value: "rate_asc", label: "תעריף: מהנמוך לגבוה" },
  { value: "rate_desc", label: "תעריף: מהגבוה לנמוך" },
];

const INITIAL_FILTERS = {
  hospital: "",
  language: "",
  interest: "",
  max_rate: "",
  min_rating: "",
  sort: "rating_desc",
};

function hasActiveFilters(filters) {
  return Boolean(
    filters.hospital ||
      filters.language ||
      filters.interest ||
      filters.max_rate !== "" ||
      filters.min_rating !== "" ||
      filters.sort !== "rating_desc",
  );
}

function hasSearchCriteria(filters) {
  return Boolean(
    filters.hospital ||
      filters.language ||
      filters.interest ||
      filters.max_rate !== "" ||
      filters.min_rating !== "",
  );
}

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

function countLabel(count) {
  return count === 1 ? "נמצא מבקר אחד" : `נמצאו ${count} מבקרים`;
}

export function VisitorsList() {
  const [visitors, setVisitors] = useState([]);
  const [selectedVisitor, setSelectedVisitor] = useState(null);
  const [draftFilters, setDraftFilters] = useState(INITIAL_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState(INITIAL_FILTERS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");

    getVisitors(appliedFilters, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(data)) {
          throw new Error("טעינת רשימת המבקרים נכשלה. נסו שוב.");
        }
        setVisitors((Array.isArray(data) ? data : (data?.visitors ?? [])).map(toAuthorizedVisitor).filter(Boolean));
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
  }, [appliedFilters, attempt]);

  const updateFilter = (field, value) => {
    setDraftFilters((current) => ({ ...current, [field]: value }));
  };

  const handleSearch = (event) => {
    event.preventDefault();
    const next = {
      hospital: draftFilters.hospital.trim(),
      language: draftFilters.language.trim(),
      interest: draftFilters.interest.trim(),
      max_rate: draftFilters.max_rate.trim(),
      min_rating: draftFilters.min_rating.trim(),
      sort: draftFilters.sort,
    };
    const unchanged =
      next.hospital === appliedFilters.hospital &&
      next.language === appliedFilters.language &&
      next.interest === appliedFilters.interest &&
      next.max_rate === appliedFilters.max_rate &&
      next.min_rating === appliedFilters.min_rating &&
      next.sort === appliedFilters.sort;
    if (unchanged) {
      setAttempt((current) => current + 1);
      return;
    }
    setAppliedFilters(next);
  };

  const clearFilters = () => {
    setDraftFilters(INITIAL_FILTERS);
    if (!hasActiveFilters(appliedFilters)) {
      setAttempt((current) => current + 1);
      return;
    }
    setAppliedFilters(INITIAL_FILTERS);
  };

  const filtered = hasActiveFilters(appliedFilters);
  const searched = hasSearchCriteria(appliedFilters);

  if (selectedVisitor) {
    return (
      <div className="visitors-panel">
        <button type="button" className="text-button" onClick={() => setSelectedVisitor(null)}>חזרה לרשימת המבקרים</button>
        <ReviewProfile key={selectedVisitor} visitorId={selectedVisitor} />
      </div>
    );
  }

  return (
    <div className="visitors-panel">
      <form className="search-card visitors-filter" onSubmit={handleSearch}>
        <div className="visitors-filters-grid">
          <label htmlFor="visitors-hospital-filter">
            סינון לפי בית חולים
            <input
              id="visitors-hospital-filter"
              value={draftFilters.hospital}
              onChange={(event) => updateFilter("hospital", event.target.value)}
              maxLength={120}
              placeholder="לדוגמה: איכילוב"
            />
          </label>

          <label htmlFor="visitors-language-filter">
            שפה
            <select
              id="visitors-language-filter"
              value={draftFilters.language}
              onChange={(event) => updateFilter("language", event.target.value)}
            >
              <option value="">כל השפות</option>
              {LANGUAGE_OPTIONS.map((language) => (
                <option key={language} value={language}>
                  {language}
                </option>
              ))}
            </select>
          </label>

          <label htmlFor="visitors-interest-filter">
            תחום עניין
            <input
              id="visitors-interest-filter"
              value={draftFilters.interest}
              onChange={(event) => updateFilter("interest", event.target.value)}
              maxLength={100}
              placeholder="לדוגמה: מוזיקה, שחמט"
            />
          </label>

          <label htmlFor="visitors-max-rate-filter">
            תעריף מרבי לשעה (₪)
            <input
              id="visitors-max-rate-filter"
              type="number"
              min="0"
              max="1000"
              step="1"
              value={draftFilters.max_rate}
              onChange={(event) => updateFilter("max_rate", event.target.value)}
              placeholder="לדוגמה: 70"
            />
          </label>

          <label htmlFor="visitors-min-rating-filter">
            דירוג מינימלי
            <select
              id="visitors-min-rating-filter"
              value={draftFilters.min_rating}
              onChange={(event) => updateFilter("min_rating", event.target.value)}
            >
              {RATING_OPTIONS.map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label htmlFor="visitors-sort">
            מיון
            <select
              id="visitors-sort"
              value={draftFilters.sort}
              onChange={(event) => updateFilter("sort", event.target.value)}
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="visitors-filter-actions">
          <button type="submit">חיפוש מבקר</button>
          {(filtered || hasActiveFilters(draftFilters)) && (
            <button className="text-button" type="button" onClick={clearFilters}>
              ניקוי סינון
            </button>
          )}
        </div>
      </form>

      <div className="section-heading">
        <div>
          <p className="eyebrow">אנשים שאפשר לסמוך עליהם</p>
          <h2 id="visitors-list-title">מבקרים זמינים</h2>
        </div>
        {!loading && !error && visitors.length > 0 && (
          <span className="draft-badge results-count">{countLabel(visitors.length)}</span>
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
          {searched
            ? "לא נמצאו מבקרים התואמים לסינון שבחרתם."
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
              <button type="button" className="visitor-review-link" onClick={() => setSelectedVisitor(visitor.id)}>
                דירוגים וביקורות של {visitor.name}
              </button>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

