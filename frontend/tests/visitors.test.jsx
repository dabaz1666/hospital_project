// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../src/App";
import { VisitorsList } from "../src/components/VisitorsList";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const reply = (body, status = 200) => Response.json(body, { status });

const AUTHORIZED_VISITOR = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "יוני כהן",
  hospital: "שיבא תל השומר",
  languages: ["עברית", "אנגלית"],
  interests: ["שיחה", "מוזיקה"],
  hourly_rate: 65,
  rating: 4.9,
  verified: true,
};

const SECOND_VISITOR = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "נועה לוי",
  hospital: "איכילוב",
  languages: ["עברית", "רוסית"],
  interests: ["קריאה", "שחמט"],
  hourly_rate: 70,
  rating: 4.8,
  verified: true,
};

test("family member can navigate to visitors list and back to patient details", async () => {
  const api = vi.fn(async (url) => {
    if (url === "/api/auth/session") {
      return reply({ user: { id: "p1", email: "family@example.com", full_name: "שרה", role: "patient" } });
    }
    if (url === "/api/me/patient") {
      return reply({ details: null, review_required: false });
    }
    if (url === "/api/visitors") {
      return reply([AUTHORIZED_VISITOR]);
    }
    return reply({ detail: "not found" }, 404);
  });
  vi.stubGlobal("fetch", api);

  const user = userEvent.setup();
  render(<App />);

  const visitorsNav = await screen.findByRole("button", { name: "רשימת מבקרים" });
  expect(screen.getByRole("button", { name: "פרטי מטופל" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "פרופיל מבקר" })).toBeNull();

  await user.click(visitorsNav);
  expect(await screen.findByRole("heading", { level: 1, name: "רשימת מבקרים" })).toBeTruthy();
  expect(await screen.findByRole("heading", { level: 3, name: AUTHORIZED_VISITOR.name })).toBeTruthy();
  expect(api.mock.calls.some(([url]) => url === "/api/visitors")).toBe(true);

  await user.click(screen.getByRole("button", { name: "פרטי מטופל" }));
  expect(await screen.findByRole("heading", { level: 1, name: "ניהול פרטי המטופל" })).toBeTruthy();
});

test("visitor account does not see visitors list navigation", async () => {
  const api = vi.fn(async (url) => {
    if (url === "/api/auth/session") {
      return reply({ user: { id: "v1", email: "visitor@example.com", full_name: "דני", role: "visitor" } });
    }
    if (url === "/api/me/visitor") {
      return reply({ details: null, review_required: false });
    }
    return reply({ detail: "not found" }, 404);
  });
  vi.stubGlobal("fetch", api);

  render(<App />);

  expect(await screen.findByRole("button", { name: "פרופיל מבקר" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "רשימת מבקרים" })).toBeNull();
  expect(api.mock.calls.some(([url]) => url.startsWith("/api/visitors"))).toBe(false);
});

test("admin account can navigate to visitors list", async () => {
  const api = vi.fn(async (url) => {
    if (url === "/api/auth/session") {
      return reply({ user: { id: "a1", email: "admin@example.com", full_name: "מנהל", role: "admin" } });
    }
    if (url === "/api/me/visitor") {
      return reply({ details: null, review_required: false });
    }
    if (url === "/api/visitors") {
      return reply([SECOND_VISITOR]);
    }
    return reply({ detail: "not found" }, 404);
  });
  vi.stubGlobal("fetch", api);

  const user = userEvent.setup();
  render(<App />);

  await user.click(await screen.findByRole("button", { name: "רשימת מבקרים" }));
  expect(await screen.findByRole("heading", { level: 3, name: SECOND_VISITOR.name })).toBeTruthy();
});

test("displays only verified visitors and allowlisted public fields", async () => {
  const payload = [
    {
      ...AUTHORIZED_VISITOR,
      phone: "050-9999999",
      email: "private@example.com",
      age: 34,
      notes: "private-note-secret",
      account_id: "secret-account-uuid",
      room: "404",
      department: "secret-ward",
    },
    {
      id: "33333333-3333-4333-8333-333333333333",
      name: "מבקר לא מאומת",
      hospital: "הדסה עין כרם",
      languages: ["עברית"],
      interests: ["קריאה"],
      hourly_rate: 55,
      rating: 4.5,
      verified: false,
    },
  ];
  vi.stubGlobal("fetch", vi.fn(async () => reply(payload)));

  const { container } = render(<VisitorsList />);

  expect(await screen.findByRole("heading", { level: 3, name: AUTHORIZED_VISITOR.name })).toBeTruthy();
  expect(screen.getByText(AUTHORIZED_VISITOR.hospital)).toBeTruthy();
  expect(screen.getByText("★ 4.9")).toBeTruthy();
  expect(screen.getByText("עברית")).toBeTruthy();
  expect(screen.getByText("אנגלית")).toBeTruthy();
  expect(screen.getByText("שיחה")).toBeTruthy();
  expect(screen.getByText("מוזיקה")).toBeTruthy();
  expect(screen.getByText(/₪65/)).toBeTruthy();
  expect(screen.getByText("מבקר מאומת")).toBeTruthy();

  expect(screen.queryByText("מבקר לא מאומת")).toBeNull();
  for (const forbidden of [
    "050-9999999",
    "private@example.com",
    "private-note-secret",
    "secret-account-uuid",
    "404",
    "secret-ward",
  ]) {
    expect(container.textContent).not.toContain(forbidden);
  }
});

test("shows clear empty messages and supports hospital filter and reset", async () => {
  const api = vi
    .fn()
    .mockResolvedValueOnce(reply([]))
    .mockResolvedValueOnce(reply([]))
    .mockResolvedValueOnce(reply([SECOND_VISITOR]));
  vi.stubGlobal("fetch", api);

  const user = userEvent.setup();
  render(<VisitorsList />);

  expect(await screen.findByText("אין כרגע מבקרים זמינים להצגה.")).toBeTruthy();

  await user.type(screen.getByLabelText("סינון לפי בית חולים"), "סורוקה");
  await user.click(screen.getByRole("button", { name: "חיפוש מבקר" }));

  expect(await screen.findByText("לא נמצאו מבקרים בבית החולים שבחרתם.")).toBeTruthy();
  expect(api.mock.calls[1][0]).toBe(`/api/visitors?hospital=${encodeURIComponent("סורוקה")}`);

  await user.click(screen.getByRole("button", { name: "ניקוי סינון" }));
  expect(await screen.findByRole("heading", { level: 3, name: SECOND_VISITOR.name })).toBeTruthy();
  expect(api.mock.calls[2][0]).toBe("/api/visitors");
});

test("shows loading state, handles API errors, and retries cleanly", async () => {
  let resolveInitial;
  const initialPromise = new Promise((resolve) => {
    resolveInitial = resolve;
  });
  const api = vi
    .fn()
    .mockImplementationOnce(() => initialPromise)
    .mockResolvedValueOnce(reply([AUTHORIZED_VISITOR]));
  vi.stubGlobal("fetch", api);

  const user = userEvent.setup();
  render(<VisitorsList />);

  expect(screen.getByRole("status").textContent).toBe("טוען מבקרים…");

  resolveInitial(reply({ detail: "שירות המבקרים אינו זמין." }, 502));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("שירות המבקרים אינו זמין.");

  await user.click(screen.getByRole("button", { name: "ניסיון נוסף" }));
  expect(await screen.findByRole("heading", { level: 3, name: AUTHORIZED_VISITOR.name })).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("treats a malformed non-array API response as an error", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => reply({ unexpected: true })));

  render(<VisitorsList />);

  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("טעינת רשימת המבקרים נכשלה.");
  expect(screen.queryByText("אין כרגע מבקרים זמינים להצגה.")).toBeNull();
});
