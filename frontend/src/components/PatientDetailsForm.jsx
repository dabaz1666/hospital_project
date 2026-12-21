import { useState } from "react";

const INITIAL_DETAILS = {
  patientName: "",
  hospital: "",
  department: "",
  room: "",
  preferredLanguage: "",
};

export function PatientDetailsForm({ initial, onSave }) {
  const [details, setDetails] = useState(initial ?? INITIAL_DETAILS);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const updateField = (field, value) => {
    setDetails((current) => ({ ...current, [field]: value }));
    setError("");
    setSaved(false);
  };

  const submit = async (event) => {
    event.preventDefault();
    setError("");

    if (details.patientName.trim().length < 2) {
      setError("יש להזין שם מטופל באורך של שני תווים לפחות.");
      return;
    }

    if (details.hospital.trim().length < 2) {
      setError("יש להזין את שם בית החולים.");
      return;
    }

    if (details.department.trim().length < 2) {
      setError("יש להזין את שם המחלקה.");
      return;
    }

    if (!details.room.trim()) {
      setError("יש להזין מספר חדר.");
      return;
    }

    if (!details.preferredLanguage) {
      setError("יש לבחור שפה מועדפת.");
      return;
    }

    setSaving(true);
    setSaved(false);
    try {
      await onSave(details);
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
          <p className="eyebrow">פרטי המטופל</p>
          <h2>מידע שיאפשר להתאים את הביקור</h2>
        </div>
        <span className="draft-badge">החשבון שלי</span>
      </div>

      <p className="privacy-note">
        הפרטים מיועדים לתיאום הביקור בלבד. הם יישמרו בחשבון שלך.
      </p>

      <div className="form-grid">
        <label>
          שם המטופל
          <input
            required
            minLength="2"
            maxLength="80"
            value={details.patientName}
            onChange={(event) => updateField("patientName", event.target.value)}
            placeholder="שם מלא"
          />
        </label>

        <label>
          בית חולים
          <input
            required
            minLength="2"
            maxLength="120"
            value={details.hospital}
            onChange={(event) => updateField("hospital", event.target.value)}
            placeholder="לדוגמה: איכילוב"
          />
        </label>

        <label>
          מחלקה
          <input
            required
            minLength="2"
            maxLength="100"
            value={details.department}
            onChange={(event) => updateField("department", event.target.value)}
            placeholder="לדוגמה: פנימית א׳"
          />
        </label>

        <label>
          חדר
          <input
            required
            maxLength="20"
            value={details.room}
            onChange={(event) => updateField("room", event.target.value)}
            placeholder="לדוגמה: 214"
          />
        </label>

        <label className="wide">
          שפה מועדפת
          <select
            required
            value={details.preferredLanguage}
            onChange={(event) => updateField("preferredLanguage", event.target.value)}
          >
            <option value="">בחירת שפה</option>
            <option value="hebrew">עברית</option>
            <option value="english">אנגלית</option>
            <option value="arabic">ערבית</option>
            <option value="russian">רוסית</option>
            <option value="french">צרפתית</option>
          </select>
        </label>
      </div>

      {saving && <p role="status">שומר…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {saved && <p className="success" role="status">פרטי המטופל נשמרו בהצלחה.</p>}

      <button className="profile-submit" type="submit">שמירת פרטי המטופל</button>
      </fieldset>
    </form>
  );
}
