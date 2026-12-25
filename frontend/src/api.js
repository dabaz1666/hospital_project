async function request(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json", ...options.headers },
    ...options,
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(typeof body.detail === "string" ? body.detail : "הבקשה נכשלה. נסו שוב.");
  }

  return response.json();
}

export const getVisitors = (hospital = "", signal) => {
  const query = hospital ? `?hospital=${encodeURIComponent(hospital)}` : "";
  return request(`/api/visitors${query}`, { signal });
};

export const createVisitRequest = (payload) =>
  request("/api/visit-requests", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const loginUser = (payload) =>
  request("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const registerUser = (payload) =>
  request("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const getSession = () => request("/api/auth/session");
export const logoutUser = () => request("/api/auth/logout", { method: "POST" });

export const loadProfile = (kind, signal) => request(`/api/me/${kind}`, { signal });
export const saveProfile = (kind, details) =>
  request(`/api/me/${kind}`, { method: "PUT", body: JSON.stringify(details) });
