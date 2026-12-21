import { useState } from "react";
import { loginUser, registerUser } from "./api";

const ROLES = [
  { value: "visitor", label: "מבקר" },
  { value: "patient", label: "מאושפז" },
];

export default function AuthScreens({ onAuthSuccess }) {
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [role, setRole] = useState("visitor");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [department, setDepartment] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");

    if (!email.trim() || !password.trim()) {
      setError("יש למלא אימייל וסיסמה.");
      return;
    }
    if (mode === "register" && !fullName.trim()) {
      setError("יש למלא שם מלא.");
      return;
    }

    setLoading(true);
    try {
      const payload =
        mode === "login"
          ? { email: email.trim(), password }
          : {
              full_name: fullName,
              email: email.trim(),
              password,
              role,
              ...(role === "patient" ? { department } : {}),
            };

      const data =
        mode === "login"
          ? await loginUser(payload)
          : await registerUser(payload);

      if (data.confirmation_required) {
        setMode("login");
        setPassword("");
        setSuccessMsg("בדקו את תיבת המייל ואשרו את הכתובת לפני ההתחברות. אם כבר נרשמתם, אפשר להתחבר.");
        return;
      }
      onAuthSuccess(data);
    } catch (err) {
      setError(err.message || "אירעה שגיאה בעת הפעולה.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div dir="rtl" style={{ maxWidth: 420, margin: "40px auto", padding: 24, border: "1px solid #ddd", borderRadius: 8 }}>
      <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
        <button
          type="button"
          onClick={() => { setMode("login"); setError(""); setSuccessMsg(""); }}
          style={{ flex: 1, padding: 10, fontWeight: mode === "login" ? "bold" : "normal" }}
        >
          התחברות
        </button>
        <button
          type="button"
          onClick={() => { setMode("register"); setError(""); setSuccessMsg(""); }}
          style={{ flex: 1, padding: 10, fontWeight: mode === "register" ? "bold" : "normal" }}
        >
          הרשמה
        </button>
      </div>

      <h2>{mode === "login" ? "התחברות למערכת" : "הרשמה למערכת"}</h2>

      <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {mode === "register" && (
        <label>
          תפקיד:
          <select
            value={role}
            onChange={(e) => setRole(e.target.value)}
            style={{ width: "100%", padding: 8, marginTop: 4 }}
          >
            {ROLES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        )}

        {mode === "register" && (
          <label>
            שם מלא:
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              style={{ width: "100%", padding: 8, marginTop: 4 }}
            />
          </label>
        )}

        {mode === "register" && role === "patient" && (
          <label>
            מחלקה (אופציונלי):
            <input
              type="text"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              style={{ width: "100%", padding: 8, marginTop: 4 }}
            />
          </label>
        )}

        <label>
          אימייל:
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={{ width: "100%", padding: 8, marginTop: 4 }}
          />
        </label>

        <label>
          סיסמה:
          <input
            type="password"
            minLength={mode === "register" ? 6 : 1}
            autoComplete={mode === "register" ? "new-password" : "current-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{ width: "100%", padding: 8, marginTop: 4 }}
          />
        </label>

        {error && <p style={{ color: "crimson", margin: 0 }}>{error}</p>}
        {successMsg && <p style={{ color: "seagreen", margin: 0 }}>{successMsg}</p>}

        <button type="submit" disabled={loading} style={{ padding: 10, marginTop: 6 }}>
          {loading ? "שולח..." : mode === "login" ? "התחבר" : "הירשם"}
        </button>
      </form>
    </div>
  );
}