import { useState, useEffect } from "react";
import { getFilteredVisitors } from "../api";

export function VisitorFilterSection() {
  const [hospital, setHospital] = useState("");
  const [search, setSearch] = useState("");
  const [visitors, setVisitors] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const fetchVisitors = async (nextHospital = hospital, nextSearch = search) => {
    setLoading(true);
    setError("");
    try {
      const data = await getFilteredVisitors({
        hospital: nextHospital,
        search: nextSearch,
      });
      setVisitors(Array.isArray(data) ? data : data?.visitors || []);
    } catch (err) {
      setError(err?.message || "טעינת המבקרים נכשלה.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchVisitors("", "");
  }, []);

  const handleSubmit = (e) => {
    e.preventDefault();
    fetchVisitors(hospital, search);
  };

  const handleReset = () => {
    setHospital("");
    setSearch("");
    fetchVisitors("", "");
  };

  return (
    <section className="shell visitor-filter-section" aria-label="סינון מבקרים">
      <h2>סינון מבקרים</h2>

      <form onSubmit={handleSubmit} className="filter-form">
        <input
          type="text"
          placeholder="חיפוש לפי שם או פרטים..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <input
          type="text"
          placeholder="סינון לפי בית חולים..."
          value={hospital}
          onChange={(e) => setHospital(e.target.value)}
        />
        <button type="submit" className="nav-button active">
          סנן
        </button>
        <button type="button" className="nav-button" onClick={handleReset}>
          איפוס
        </button>
      </form>

      {loading && <p>טוען מבקרים…</p>}
      {error && <p className="error-text">{error}</p>}

      {!loading && !error && (
        <ul className="visitor-list">
          {visitors.length === 0 ? (
            <li>לא נמצאו מבקרים מתאימים.</li>
          ) : (
            visitors.map((visitor, idx) => (
              <li key={visitor.id ?? idx}>
                <strong>{visitor.full_name || visitor.name || "מבקר"}</strong>
                {visitor.hospital ? ` · ${visitor.hospital}` : ""}
              </li>
            ))
          )}
        </ul>
      )}
    </section>
  );
}