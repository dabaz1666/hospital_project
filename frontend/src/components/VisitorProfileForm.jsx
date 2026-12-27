import { useEffect, useRef, useState } from "react";
import { AvailabilitySelector, INITIAL_AVAILABILITY } from "./AvailabilitySelector";

const LANGUAGE_OPTIONS = ["עברית", "אנגלית", "ערבית", "רוסית", "צרפתית"];

const INITIAL_PROFILE = {
  age: "",
  gender: "",
  languages: [],
  community: "",
  modestDress: false,
  transport: "",
  interests: "",
  hourlyRate: "",
  availability: INITIAL_AVAILABILITY,
};

export function VisitorProfileForm({ initial, onSave, reviewRequired }) {
  const [profile, setProfile] = useState(initial ?? INITIAL_PROFILE);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const reviewNotice = useRef(null);

  useEffect(() => {
    if (saved && reviewRequired) {
      reviewNotice.current?.scrollIntoView({ block: "nearest" });
    }
  }, [saved, reviewRequired]);

  const updateField = (field, value) => {
    setProfile((current) => ({ ...current, [field]: value }));
    setError("");
    setSaved(false);
  };

  const toggleLanguage = (language) => {
    setProfile((current) => ({
      ...current,
      languages: (Array.isArray(current?.languages) ? current.languages : []).includes(language)
        ? current.languages.filter((item) => item !== language)
        : [...current.languages, language],
    }));
    setError("");
    setSaved(false);
  };

  const submit = async (event) => {
    event.preventDefault();
    setError("");

    if (!profile.age || Number(profile.age) < 18 || Number(profile.age) > 100) {
      setError("יש להזין גיל תקין בין 18 ל־100.");
      return;
    }

    if (!profile.gender) {
      setError("יש לבחור מגדר.");
      return;
    }

    if (!profile.community) {
      setError("יש לבחור מגזר.");
      return;
    }

    if (!profile.transport) {
      setError("יש לבחור אופן הגעה.");
      return;
    }

    if (profile.languages.length === 0) {
      setError("יש לבחור לפחות שפה אחת.");
      return;
    }

    if (!profile.interests.trim()) {
      setError("יש להזין לפחות תחום עניין אחד.");
      return;
    }

    if (profile.hourlyRate === "" || Number(profile.hourlyRate) < 0 || Number(profile.hourlyRate) > 1000) {
      setError("יש להזין תעריף תקין בין 0 ל־1,000 ₪.");
      return;
    }

    const normalizedProfile = {
      ...profile,
      age: Number(profile.age),
      hourlyRate: Number(profile.hourlyRate),
      interests: profile.interests
        .split(",")
        .map((interest) => interest.trim())
        .filter(Boolean),
    };

    setSaving(true);
    setSaved(false);
    try {
      await onSave(normalizedProfile);
      setSaved(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="profile-form" onSubmit={submit} noValidate>
      <fieldset className="profile-fields" disabled={saving}>
      <div className="profile-form-heading">
        <div>
          <p className="eyebrow">פרופיל מבקר</p>
          <h2>פרטים שיעזרו למשפחה לבחור נכון</h2>
        </div>
        {reviewRequired ? (
          <span className="review-badge">נדרש אישור מחדש</span>
        ) : (
          <span className="draft-badge">החשבון שלי</span>
        )}
      </div>

      <div className="form-grid">
        <label>
          גיל
          <input
            required
            type="number"
            min="18"
            max="100"
            value={profile.age}
            onChange={(event) => updateField("age", event.target.value)}
            placeholder="לדוגמה: 28"
          />
        </label>

        <label>
          מגדר
          <select required value={profile.gender} onChange={(event) => updateField("gender", event.target.value)}>
            <option value="">בחירת מגדר</option>
            <option value="female">אישה</option>
            <option value="male">גבר</option>
            <option value="other">אחר</option>
            <option value="prefer-not-to-say">מעדיפ/ה לא לציין</option>
          </select>
        </label>

        <label>
          מגזר
          <select required value={profile.community} onChange={(event) => updateField("community", event.target.value)}>
            <option value="">בחירת מגזר</option>
            <option value="general">כללי</option>
            <option value="religious">דתי</option>
            <option value="haredi">חרדי</option>
            <option value="arab">ערבי</option>
            <option value="other">אחר</option>
          </select>
        </label>

        <label>
          אופן הגעה
          <select required value={profile.transport} onChange={(event) => updateField("transport", event.target.value)}>
            <option value="">בחירת אופן הגעה</option>
            <option value="car">רכב פרטי</option>
            <option value="public">תחבורה ציבורית</option>
            <option value="walking">הליכה</option>
            <option value="other">אחר</option>
          </select>
        </label>

        <label className="wide">
          תחומי עניין
          <input
            required
            value={profile.interests}
            onChange={(event) => updateField("interests", event.target.value)}
            placeholder="לדוגמה: מוזיקה, שחמט, ספורט"
          />
          <span className="field-help">הפרידו בין תחומים באמצעות פסיק.</span>
        </label>

        <label>
          תעריף לשעה (₪)
          <input
            required
            type="number"
            min="0"
            max="1000"
            step="1"
            value={profile.hourlyRate}
            onChange={(event) => updateField("hourlyRate", event.target.value)}
            placeholder="לדוגמה: 65"
          />
        </label>

        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={profile.modestDress}
            onChange={(event) => updateField("modestDress", event.target.checked)}
          />
          אפשרות להגיע בלבוש צנוע לפי בקשת המשפחה
        </label>
      </div>

      <fieldset className="language-options">
        <legend>שפות</legend>
        <div className="checkbox-list">
          {LANGUAGE_OPTIONS.map((language) => (
            <label key={language} className="checkbox-field compact">
              <input
                type="checkbox"
                checked={(Array.isArray(profile?.languages) ? profile.languages : []).includes(language)}
                onChange={() => toggleLanguage(language)}
              />
              {language}
            </label>
          ))}
        </div>
      </fieldset>

      <AvailabilitySelector
        value={profile.availability}
        onChange={(availability) => updateField("availability", availability)}
      />

      {saving && <p role="status">שומר…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {reviewRequired ? (
        <div className="review-notice" ref={reviewNotice} role="status" aria-atomic="true">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor"
               strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <path d="M12 7v6M12 17h.01" />
          </svg>
          <div>
            <strong>נדרש אישור מחדש של שירות הלקוחות</strong>
            <p>{saved && "השינויים נשמרו. "}שינוי בגיל או במגדר מחייב אישור מחדש של הפרופיל.</p>
          </div>
        </div>
      ) : saved && <p className="success" role="status">הפרופיל נשמר בהצלחה.</p>}

      <button className="profile-submit" type="submit">שמירת פרופיל מבקר</button>
      </fieldset>
    </form>
  );
}

