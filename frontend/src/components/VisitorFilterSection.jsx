import { useState, useEffect, useCallback } from "react";
import { getVisitors } from "../api";

function matchesSearchTerm(visitor, term) {
  const query = term.trim().toLowerCase();
  if (!query) return true;

  const haystack = [
    visitor.name,
    visitor.full_name,
    visitor.hospital,
    ...(Array.isArray(visitor.languages) ? visitor.languages : []),
    ...(Array.isArray(visitor.interests) ? visitor.interests : []),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return haystack.includes(query);
}

export function VisitorFilterSection() {
  const [hospital, setHospital] = useState("");
  const [interest, setInterest] = useState("");
  const [search, setSearch] = useState("");
  const [visitors, setVisitors] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const fetchVisitors = useCallback(
    async (nextHospital, nextInterest, nextSearch, signal) => {
      setLoading(true);
      setError("");
      try {
        const data = await getVisitors(
          {
            hospital: nextHospital.trim(),
            interest: nextInterest.trim(),
          },
          signal,
        );
        if (signal?.aborted) return;

        const list = Array.isArray(data) ? data : data?.visitors || [];
        const filtered = list.filter((visitor) =>
          matchesSearchTerm(visitor, nextSearch),
        );
        setVisitors(filtered);
      } catch (err) {
        if (signal?.aborted) return;
        setVisitors([]);
        setError(err?.message || "טעינת המבקרים נכשלה.");
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchVisitors("", "", "", controller.signal);
    return () => controller.abort();
  }, [fetchVisitors]);

  const handleSubmit = (e) => {
    e.preventDefault();
    fetchVisitors(hospital, interest, search);
  };

  const handleReset = () => {
    setHospital("");
    setInterest("");
    setSearch("");
    fetchVisitors("", "", "");
  };

  const hasFilters = Boolean(
    hospital.trim() || interest.trim() || search.trim(),
  );

  return (
    <section
      className="shell visitor-filter-section"
      aria-label="סינון מבקרים"
    >
      <h2>סינון מבקרים</h2>

      <form onSubmit={handleSubmit} className="filter-form">
        <input
          type="text"
          placeholder="חיפוש חופשי (שם, שפה, תחום עניין)..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <input
          type="text"
          placeholder="סינון לפי בית חולים..."
          value={hospital}
          onChange={(e) => setHospital(e.target.value)}
        />
        <input
          type="text"
          placeholder="תחום עניין (למשל: מוזיקה)..."
          value={interest}
          onChange={(e) => setInterest(e.target.value)}
        />
        <button type="submit" className="nav-button active" disabled={loading}>
          סנן
        </button>
        {hasFilters && (
          <button
            type="button"
            className="nav-button"
            onClick={handleReset}
            disabled={loading}
          >
            איפוס
          </button>
        )}
      </form>

      {loading && <p role="status">טוען מבקרים…</p>}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}

      {!loading && !error && (
        <ul className="visitor-list">
          {visitors.length === 0 ? (
            <li>
              {hasFilters
                ? "לא נמצאו מבקרים התואמים לסינון שבחרת."
                : "אין מבקרים להצגה כרגע."}
            </li>
          ) : (
            visitors.map((visitor, idx) => (
              <li key={visitor.id ?? idx}>
                <strong>{visitor.name || visitor.full_name || "מבקר"}</strong>
                {visitor.hospital ? ` · ${visitor.hospital}` : ""}
                {Array.isArray(visitor.interests) && visitor.interests.length > 0
                  ? ` · ${(Array.isArray(visitor?.interests) ? visitor.interests : []).join(", ")}`
                  : ""}
              </li>
            ))
          )}
        </ul>
      )}
    </section>
  );
}
