import { getSession, logoutUser } from "./api";
import { useState, useEffect } from "react";
import AuthScreens from "./AuthScreens";
import { PatientDetailsForm } from "./components/PatientDetailsForm";
import { VisitorProfileForm } from "./components/VisitorProfileForm";
import { VisitorFilterSection } from "./components/VisitorFilterSection";

const ROLE_LABELS = {
  visitor: "מבקר",
  patient: "מאושפז או בן משפחה",
  admin: "מנהל מערכת",
};

function defaultViewForRole(role) {
  return role === "patient" ? "patient-details" : "visitor-profile";
}

export default function App() {
  const [authData, setAuthData] = useState(null);
  const [activeView, setActiveView] = useState("visitor-profile");

  const handleAuthSuccess = (data) => {
    const role = data?.user?.role ?? "visitor";
    setAuthData(data);
    setActiveView(defaultViewForRole(role));
  };

  const [checking, setChecking] = useState(true);
  useEffect(() => {
    let active = true;
    getSession()
      .then((data) => {
        if (active && data.user) handleAuthSuccess(data);
      })
      .catch(() => {
        if (active) setAuthData(null);
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (checking) return <main dir="rtl">בודק התחברות…</main>;
  if (!authData) {
    return <AuthScreens onAuthSuccess={handleAuthSuccess} />;
  }

  const user = authData.user ?? {};
  const role = user.role ?? "visitor";
  const canViewVisitorProfile = role === "visitor" || role === "admin";
  const canViewPatientDetails = role === "patient" || role === "admin";

  return (
    <main>
      <header className="hero">
        <nav className="nav shell" aria-label="ניווט ראשי">
          <a className="brand" href="#top" aria-label="VisitMe פרופיל">
            <span className="brand-mark">V</span>
            <span>VisitMe</span>
          </a>

          <div className="nav-actions">
            <span className="trust-note">
              {user.full_name || user.email} · {ROLE_LABELS[role] || role}
            </span>

            {canViewVisitorProfile && (
              <button
                className={activeView === "visitor-profile" ? "nav-button active" : "nav-button"}
                type="button"
                onClick={() => setActiveView("visitor-profile")}
              >
                פרופיל מבקר
              </button>
            )}

            {canViewPatientDetails && (
              <button
                className={activeView === "patient-details" ? "nav-button active" : "nav-button"}
                type="button"
                onClick={() => setActiveView("patient-details")}
              >
                פרטי מטופל
              </button>
            )}

            <button
              className="nav-button"
              type="button"
              onClick={async () => {
                try {
                  await logoutUser();
                } catch {
                  window.alert("היציאה נכשלה. נסו שוב.");
                  return;
                }
                setAuthData(null);
                setActiveView("visitor-profile");
              }}
            >
              יציאה
            </button>
          </div>
        </nav>

        <section className="profile-hero shell" id="top">
          <p className="eyebrow">הפרופיל שלי</p>
          <h1>{activeView === "visitor-profile" ? "ניהול פרופיל מבקר" : "ניהול פרטי המטופל"}</h1>
          <p>
            {activeView === "visitor-profile"
              ? "עדכנו פרטים וזמינות כדי שמשפחות יוכלו למצוא התאמה מדויקת."
              : "רכזו את פרטי האשפוז והעדפות השפה לצורך תיאום הביקור."}
          </p>
        </section>
      </header>

      <section className="shell profile-workspace" aria-label="ניהול פרופיל">
        {activeView === "visitor-profile" ? <VisitorProfileForm /> : <PatientDetailsForm />}
      </section>

      <VisitorFilterSection />

      <footer>
        <div className="shell">VisitMe · ניהול פרופיל</div>
      </footer>
    </main>
  );
}