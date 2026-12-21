import { useEffect, useState } from "react";
import { loadProfile, saveProfile } from "../api";
import { PatientDetailsForm } from "./PatientDetailsForm";
import { VisitorProfileForm } from "./VisitorProfileForm";

export function ProfileEditor({ kind }) {
  const [record, setRecord] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    loadProfile(kind, controller.signal)
      .then(setRecord)
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, [kind, attempt]);

  if (error) {
    return <div role="alert">{error} <button type="button" onClick={() => setAttempt(attempt + 1)}>ניסיון נוסף</button></div>;
  }
  if (!record) return <p role="status">טוען את הפרטים…</p>;

  const save = async (details) => setRecord(await saveProfile(kind, details));
  if (kind === "patient") return <PatientDetailsForm initial={record.details} onSave={save} />;

  const initial = record.details && {
    ...record.details,
    interests: record.details.interests.join(", "),
  };
  return (
    <>
      {record.review_required && <p role="status">פרטי הזיהוי השתנו ונדרש אישור מחדש של שירות הלקוחות.</p>}
      <VisitorProfileForm initial={initial} onSave={save} />
    </>
  );
}
