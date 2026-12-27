import React, { useEffect, useState } from "react";
import { getAvailability, updateAvailability } from "../api";

const DAYS = [
  { key: "sunday", label: "ראשון" },
  { key: "monday", label: "שני" },
  { key: "tuesday", label: "שלישי" },
  { key: "wednesday", label: "רביעי" },
  { key: "thursday", label: "חמישי" },
  { key: "friday", label: "שישי" },
  { key: "saturday", label: "שבת" },
];

const STATES = ["available", "partial", "unavailable"];

const DEFAULT_WEEK = {
  sunday: "unavailable",
  monday: "unavailable",
  tuesday: "unavailable",
  wednesday: "unavailable",
  thursday: "unavailable",
  friday: "unavailable",
  saturday: "unavailable",
};

function mapErrorMessage(err) {
  const status = err?.status;
  if (status === 401) return "יש להתחבר מחדש כדי לצפות או לעדכן זמינות.";
  if (status === 403) return "אין לך הרשאה לעדכן זמינות זו.";
  if (status === 422) return "חלק מערכי הזמינות אינם תקינים.";
  if (status === 502) return "שירות הזמינות אינו זמין כרגע. נסה שוב מאוחר יותר.";
  return err?.message || "שגיאת רשת בעת תקשורת עם השרת.";
}

export default function AvailabilityEditor() {
  const [week, setWeek] = useState(DEFAULT_WEEK);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedMsg, setSavedMsg] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const data = await getAvailability();
        if (!active) return;
        const next = { ...DEFAULT_WEEK };
        for (const { key } of DAYS) {
          if (STATES.includes(data?.[key])) {
            next[key] = data[key];
          }
        }
        setWeek(next);
      } catch (err) {
        if (!active) return;
        setError(mapErrorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  function handleDayChange(dayKey, value) {
    setSavedMsg("");
    setError("");
    setWeek((prev) => ({ ...prev, [dayKey]: value }));
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    setSavedMsg("");
    try {
      const updated = await updateAvailability(week);
      const next = { ...DEFAULT_WEEK };
      for (const { key } of DAYS) {
        if (STATES.includes(updated?.[key])) {
          next[key] = updated[key];
        } else if (STATES.includes(week?.[key])) {
          next[key] = week[key];
        }
      }
      setWeek(next);
      setSavedMsg("הזמינות נשמרה.");
    } catch (err) {
      setError(mapErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <section className="availability-card">טוען זמינות שבועית...</section>;
  }

  return (
    <form className="availability-card" onSubmit={handleSave}>
      <h2>זמינות שבועית</h2>
      {error && <div className="availability-error" role="alert">{error}</div>}
      {savedMsg && <div className="availability-success" role="status">{savedMsg}</div>}
      <div className="availability-grid">
        {DAYS.map(({ key, label }) => (
          <label key={key} className="availability-row">
            <span>{label}</span>
            <select
              value={week[key]}
              disabled={saving}
              onChange={(e) => handleDayChange(key, e.target.value)}
            >
              <option value="available">זמין</option>
              <option value="partial">חלקי</option>
              <option value="unavailable">לא זמין</option>
            </select>
          </label>
        ))}
      </div>
      <button type="submit" disabled={saving}>
        {saving ? "שומר..." : "שמור זמינות"}
      </button>
    </form>
  );
}
