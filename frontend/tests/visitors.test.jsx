// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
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

test("admin opens customer service and sees only management navigation", async () => {
  const api = vi.fn(async (url) => {
    if (url === "/api/auth/session") {
      return reply({ user: { id: "a1", email: "admin@example.com", full_name: "מנהל", role: "admin" } });
    }
    if (url === "/api/incidents" || url === "/api/visit-requests") return reply([]);
    return reply({ detail: "not found" }, 404);
  });
  vi.stubGlobal("fetch", api);

  const user = userEvent.setup();
  render(<App />);
  expect(await screen.findByRole("heading", { level: 1, name: "ניהול פניות שירות" })).toBeTruthy();
  for (const name of ["פרופיל מבקר", "פרטי מטופל", "רשימת מבקרים", "זמינות שבועית", "דירוגים וביקורות", "דיווח על חריגות"]) {
    expect(screen.queryByRole("button", { name })).toBeNull();
  }
  expect(screen.getByRole("button", { name: "פניות שירות" })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "השלמת ביקורים" }));
  expect(await screen.findByRole("heading", { level: 1, name: "השלמת ביקורים" })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "פניות שירות" }));
  expect(await screen.findByRole("heading", { level: 1, name: "ניהול פניות שירות" })).toBeTruthy();
  expect(api.mock.calls.some(([url]) => url.startsWith("/api/me/") || url.startsWith("/api/visitors"))).toBe(false);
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

  const card = (await screen.findByRole("heading", { level: 3, name: AUTHORIZED_VISITOR.name })).closest("article");
  expect(within(card).getByText(AUTHORIZED_VISITOR.hospital)).toBeTruthy();
  expect(within(card).getByText("★ 4.9")).toBeTruthy();
  expect(within(card).getByText("עברית")).toBeTruthy();
  expect(within(card).getByText("אנגלית")).toBeTruthy();
  expect(within(card).getByText("שיחה")).toBeTruthy();
  expect(within(card).getByText("מוזיקה")).toBeTruthy();
  expect(within(card).getByText(/₪65/)).toBeTruthy();
  expect(within(card).getByText("מבקר מאומת")).toBeTruthy();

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

test("shows clear empty messages and supports multi-field filters, sort, and reset", async () => {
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
  await user.selectOptions(screen.getByLabelText("שפה"), "רוסית");
  await user.type(screen.getByLabelText("תחום עניין"), "שחמט");
  await user.type(screen.getByLabelText("תעריף מרבי לשעה (₪)"), "75");
  await user.selectOptions(screen.getByLabelText("דירוג מינימלי"), "4.5");
  await user.selectOptions(screen.getByLabelText("מיון"), "rate_asc");
  await user.click(screen.getByRole("button", { name: "חיפוש מבקר" }));

  expect(await screen.findByText("לא נמצאו מבקרים התואמים לסינון שבחרתם.")).toBeTruthy();
  const calledUrl = new URL(api.mock.calls[1][0], "http://localhost");
  expect(calledUrl.pathname).toBe("/api/visitors");
  expect(calledUrl.searchParams.get("hospital")).toBe("סורוקה");
  expect(calledUrl.searchParams.get("language")).toBe("רוסית");
  expect(calledUrl.searchParams.get("interest")).toBe("שחמט");
  expect(calledUrl.searchParams.get("max_rate")).toBe("75");
  expect(calledUrl.searchParams.get("min_rating")).toBe("4.5");
  expect(calledUrl.searchParams.get("sort")).toBe("rate_asc");

  await user.click(screen.getByRole("button", { name: "ניקוי סינון" }));
  expect(await screen.findByRole("heading", { level: 3, name: SECOND_VISITOR.name })).toBeTruthy();
  expect(api.mock.calls[2][0]).toBe("/api/visitors");
  expect(screen.getByText("נמצא מבקר אחד")).toBeTruthy();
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

test("opens reviews from a visitor card and returns to the same filtered directory", async () => {
  const profile = {visitor_id: AUTHORIZED_VISITOR.id, name: AUTHORIZED_VISITOR.name,
    average_rating: 4.5, review_count: 2, reviews: [
      {id:"r1",rating:4,comment:"ביקור טוב",created_at:"2026-12-01T10:00:00Z"},
      {id:"r2",rating:5,comment:"ביקור מצוין",created_at:"2026-12-02T10:00:00Z"},
    ]};
  const api = vi.fn(async url => {
    if (url.startsWith("/api/visitors")) return reply([AUTHORIZED_VISITOR]);
    if (url.startsWith("/api/reviews/visitors/")) return reply(profile);
    return reply({detail:"not found"},404);
  });
  vi.stubGlobal("fetch",api);
  const user = userEvent.setup();
  render(<VisitorsList />);
  const hospital = await screen.findByLabelText("סינון לפי בית חולים");
  await user.type(hospital,"שיבא");
  await user.click(screen.getByRole("button",{name:"חיפוש מבקר"}));
  await user.click(await screen.findByRole("button",{name:`דירוגים וביקורות של ${AUTHORIZED_VISITOR.name}`}));
  expect(await screen.findByText("★ 4.50 / 5")).toBeTruthy();
  expect(screen.getByText("ביקור טוב")).toBeTruthy();
  await user.selectOptions(screen.getByLabelText("מיון ביקורות"),"rating_high");
  await screen.findByText("ביקור מצוין");
  expect(api.mock.calls.some(([url])=>url.endsWith("?sort=rating_high"))).toBe(true);
  await user.click(screen.getByRole("button",{name:"חזרה לרשימת המבקרים"}));
  expect(screen.getByLabelText("סינון לפי בית חולים").value).toBe("שיבא");
  expect(screen.getByRole("heading",{level:3,name:AUTHORIZED_VISITOR.name})).toBeTruthy();
});
