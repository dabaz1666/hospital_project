const API_BASE = "";

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...options.headers },
    ...options,
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail || "הבקשה נכשלה. נסו שוב.");
  }

  return response.json();
}

export const getVisitors = (filters = "", signal) => {
  const params = new URLSearchParams();
  if (typeof filters === "string") {
    if (filters) params.set("hospital", filters);
  } else if (filters && typeof filters === "object") {
    for (const key of ["hospital", "language", "interest", "max_rate", "min_rating"]) {
      const value = filters[key];
      if (value !== undefined && value !== null && String(value).trim() !== "") {
        params.set(key, String(value).trim());
      }
    }
    if (filters.sort && filters.sort !== "rating_desc") {
      params.set("sort", filters.sort);
    }
  }
  const query = params.toString();
  return request(`/api/visitors${query ? `?${query}` : ""}`, { signal });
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
  export const getFilteredVisitors = ({ hospital = "", search = "" } = {}) => {
  const params = new URLSearchParams();
  if (hospital.trim()) params.set("hospital", hospital.trim());
  if (search.trim()) params.set("search", search.trim());
  const query = params.toString() ? `?${params.toString()}` : "";
  return request(`/api/visitors${query}`);
};

export const loadProfile = (kind, signal) => request(`/api/me/${kind}`, { signal });
export const saveProfile = (kind, details) =>
  request(`/api/me/${kind}`, { method: "PUT", body: JSON.stringify(details) });

export const getReviewableVisits = (signal) => request("/api/reviews/visits", { signal });
export const submitVisitReview = (visitId, rating, comment) =>
  request(`/api/reviews/visits/${encodeURIComponent(visitId)}`, {
    method: "POST",
    body: JSON.stringify({ rating, comment }),
  });
export const getVisitorReviews = (visitorId, sort, signal) =>
  request(`/api/reviews/visitors/${encodeURIComponent(visitorId)}?sort=${encodeURIComponent(sort)}`, { signal });
export const getMyReviews = (sort, signal) =>
  request(`/api/reviews/mine?sort=${encodeURIComponent(sort)}`, { signal });
export const getAdminVisits = (signal) => request("/api/visit-requests", { signal });
export const completeVisit = (visitId) =>
  request(`/api/visit-requests/${encodeURIComponent(visitId)}/complete`, { method: "POST" });


const AVAILABILITY_DAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

const AVAILABILITY_STATES = new Set(["available", "partial", "unavailable"]);

function buildApiError(response, body) {
  const detail = body?.detail || body?.message || `HTTP ${response.status}`;
  const err = new Error(detail);
  err.status = response.status;
  return err;
}

export async function getAvailability() {
  const res = await fetch("/api/me/availability", {
    method: "GET",
    credentials: "include",
    cache: "no-store",
    headers: { Accept: "application/json" },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw buildApiError(res, body);
  return body;
}

export async function updateAvailability(availability) {
  const payload = {};
  for (const day of AVAILABILITY_DAYS) {
    const val = availability?.[day];
    if (AVAILABILITY_STATES.has(val)) {
      payload[day] = val;
    }
  }

  const res = await fetch("/api/me/availability", {
    method: "PUT",
    credentials: "include",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw buildApiError(res, body);
  return body;
}

export const getSession = () => request("/api/auth/session");

export const logoutUser = () => request("/api/auth/logout", { method: "POST" });

export const getIncidentVisits = (signal) => request("/api/incidents/visits", { signal });
export const getIncidentTickets = (signal) => request("/api/incidents", { signal });
export const submitIncident = (visitId, category, description) =>
  request(`/api/incidents/visits/${encodeURIComponent(visitId)}`, {
    method: "POST", body: JSON.stringify({ category, description }),
  });
export const resolveIncident = (ticketId, resolution) =>
  request(`/api/incidents/${encodeURIComponent(ticketId)}/resolve`, {
    method: "POST", body: JSON.stringify({ resolution }),
  });
export async function getChatMessages(visitRequestId) {
  const res = await fetch(`/api/visits/${visitRequestId}/messages`);
  if (!res.ok) {
    throw new Error("טעינת הודעות הצ'אט נכשלה");
  }
  return res.json();
}

export async function sendChatMessage(visitRequestId, payload) {
  const res = await fetch(`/api/visits/${visitRequestId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error("שליחת ההודעה נכשלה");
  }
  return res.json();
}