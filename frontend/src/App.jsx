import { getSession, logoutUser } from "./api";
import { useState, useEffect } from "react";
import AuthScreens from "./AuthScreens";
import { PatientDetailsForm } from "./components/PatientDetailsForm";
import { VisitorProfileForm } from "./components/VisitorProfileForm";
import { VisitorFilterSection } from "./components/VisitorFilterSection";
import { ProfileEditor } from "./components/ProfileEditor";
import { VisitorsList } from "./components/VisitorsList";
import { PatientReviews, ReviewProfile, AdminCompletion } from "./components/Reviews";
import AvailabilityEditor from "./components/AvailabilityEditor";
import { IncidentsPage } from "./components/Incidents";

const ROLE_LABELS = {
  visitor: "מבקר",
  patient: "מאושפז או בן משפחה",
  admin: "מנהל מערכת",
};

const VIEW_CONTENT = {
  incidents: {
    eyebrow: "הביקורים שלי",
    title: "דיווח על חריגות",
    description: "דווחו באופן פרטי על אי התאמה או התנהגות לא הולמת ועקבו אחר הפנייה.",
    workspaceLabel: "דיווח על חריגות",
    footer: "VisitMe · דיווח על חריגות",
  },
  support: {
    eyebrow: "שירות לקוחות",
    title: "ניהול פניות שירות",
    description: "בררו פניות על ביקורים וסגרו אותן רק לאחר השלמת הבירור.",
    workspaceLabel: "פניות שירות",
    footer: "VisitMe · שירות לקוחות",
  },
  reviews: {
    eyebrow: "הביקורים שלי",
    title: "דירוגים וביקורות",
    description: "דרגו ביקור שהושלם וצפו בביקורות על מבקרים.",
    workspaceLabel: "דירוגים וביקורות",
    footer: "VisitMe · דירוגים וביקורות",
  },
  availability: {
    eyebrow: "זמינות שבועית",
    title: "זמינות שבועית",
    description: "עדכנו את הזמינות השבועית שלכם לביקורים.",
    workspaceLabel: "זמינות שבועית",
    footer: "VisitMe - זמינות שבועית",
  },
  completion: {
    eyebrow: "ניהול ביקורים",
    title: "השלמת ביקורים",
    description: "אשרו ביקורים שהתקיימו בפועל.",
    workspaceLabel: "השלמת ביקורים",
    footer: "VisitMe · השלמת ביקורים",
  },
  "visitor-profile": {
    eyebrow: "הפרופיל שלי",
    title: "ניהול פרופיל מבקר",
    description: "עדכנו פרטים וזמינות כדי שמשפחות יוכלו למצוא התאמה מדויקת.",
    workspaceLabel: "ניהול פרופיל",
    footer: "VisitMe · ניהול פרופיל",
  },
  "patient-details": {
    eyebrow: "הפרופיל שלי",
    title: "ניהול פרטי המטופל",
    description: "רכזו את פרטי האשפוז והעדפות השפה לצורך תיאום הביקור.",
    workspaceLabel: "ניהול פרופיל",
    footer: "VisitMe · ניהול פרופיל",
  },
  "visitors-list": {
    eyebrow: "מבקרים מאומתים",
    title: "רשימת מבקרים",
    description: "צפו במבקרים המאומתים הזמינים לפי בית חולים, שפות ותחומי עניין.",
    workspaceLabel: "רשימת מבקרים",
    footer: "VisitMe · רשימת מבקרים",
  },
};

// Keep account-specific views separate from administration.
const VIEWS_BY_ROLE = {
  patient: ["patient-details", "visitors-list", "reviews", "incidents"],
  visitor: ["visitor-profile", "availability", "incidents"],
  admin: ["support", "completion"],
};

function defaultViewForRole(role) {
  return (VIEWS_BY_ROLE[role] ?? VIEWS_BY_ROLE.visitor)[0];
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
  const allowedViews = VIEWS_BY_ROLE[role] ?? VIEWS_BY_ROLE.visitor;
  const canViewVisitorProfile = allowedViews.includes("visitor-profile");
  const canViewPatientDetails = allowedViews.includes("patient-details");
  const canViewVisitorsList = allowedViews.includes("visitors-list");
  const effectiveView = allowedViews.includes(activeView) ? activeView : defaultViewForRole(role);
  const viewContent = VIEW_CONTENT[effectiveView];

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
                className={effectiveView === "visitor-profile" ? "nav-button active" : "nav-button"}
                type="button"
                onClick={() => setActiveView("visitor-profile")}
              >
                פרופיל מבקר
              </button>
            )}

            {canViewPatientDetails && (
              <button
                className={effectiveView === "patient-details" ? "nav-button active" : "nav-button"}
                type="button"
                onClick={() => setActiveView("patient-details")}
              >
                פרטי מטופל
              </button>
            )}

            {canViewVisitorsList && (
              <button
                className={effectiveView === "visitors-list" ? "nav-button active" : "nav-button"}
                type="button"
                onClick={() => setActiveView("visitors-list")}
              >
                רשימת מבקרים
              </button>
            )}

            {role === "patient" && <button className={effectiveView === "reviews" ? "nav-button active" : "nav-button"} type="button" onClick={() => setActiveView("reviews")}>דירוגים וביקורות</button>}
            {role === "visitor" && (<button className={effectiveView === "availability" ? "nav-button active" : "nav-button"} type="button" onClick={() => setActiveView("availability")}>זמינות שבועית</button>)}
            {role === "admin" && <button className={effectiveView === "completion" ? "nav-button active" : "nav-button"} type="button" onClick={() => setActiveView("completion")}>השלמת ביקורים</button>}
            {["patient", "visitor"].includes(role) && <button className={effectiveView === "incidents" ? "nav-button active" : "nav-button"} type="button" onClick={() => setActiveView("incidents")}>דיווח על חריגות</button>}
            {role === "admin" && <button className={effectiveView === "support" ? "nav-button active" : "nav-button"} type="button" onClick={() => setActiveView("support")}>פניות שירות</button>}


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
          <p className="eyebrow">{viewContent.eyebrow}</p>
          <h1>{viewContent.title}</h1>
          <p>{viewContent.description}</p>
        </section>
      </header>

      <section className="shell profile-workspace" aria-label={viewContent.workspaceLabel}>
        {effectiveView === "visitors-list" && canViewVisitorsList ? (
          <VisitorsList />
        ) : effectiveView === "reviews" && role === "patient" ? (
          <PatientReviews />
        ) : effectiveView === "availability" && role === "visitor" ? (<AvailabilityEditor />
        ) : effectiveView === "completion" && role === "admin" ? (
          <AdminCompletion />
        ) : effectiveView === "incidents" ? (
          <IncidentsPage key="incidents" />
        ) : effectiveView === "support" ? (
          <IncidentsPage key="support" admin />
        ) : (
          <>
            <ProfileEditor key={effectiveView} kind={effectiveView === "visitor-profile" ? "visitor" : "patient"} />
            {effectiveView === "visitor-profile" && role === "visitor" && <ReviewProfile mine />}
          </>
        )}
      </section>

      {canViewVisitorsList && effectiveView !== "visitor-profile" && effectiveView !== "visitors-list" &&
        effectiveView !== "incidents" && effectiveView !== "support" && (
        <VisitorFilterSection />
      )}

      <footer>
        <div className="shell">{viewContent.footer}</div>
      </footer>
    </main>
  );
}



