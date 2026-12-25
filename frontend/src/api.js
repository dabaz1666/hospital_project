const API_BASE = "http://localhost:8000";

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...options.headers },
    ...options,
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail || "הבקשה נכשלה. נסו שוב.");
  }

  return response.json();
}

export const getVisitors = (hospital = "") => {
  const query = hospital ? `?hospital=${encodeURIComponent(hospital)}` : "";
  return request(`/api/visitors${query}`);
};

export const createVisitRequest = (payload) =>
  request("/api/visit-requests", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const loginUser = (payload) =>
  request("/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const registerUser = (payload) =>
  request("/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  export const getFilteredVisitors = ({ hospital = "", search = "" } = {}) => {
  const params = new URLSearchParams();
  if (hospital.trim()) params.set("hospital", hospital.trim());
  if (search.trim()) params.set("search", search.trim());
  const query = params.toString() ? `?${params.toString()}` : "";
  return request(`/api/visitors${query}`);
};
export const getSession = () => request("/session");

export const logoutUser = () =>
  request("/logout", {
    method: "POST",
  });