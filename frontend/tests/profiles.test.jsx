// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ProfileEditor } from "../src/components/ProfileEditor";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const reply = (body, status = 200) => Response.json(body, { status });
const patient = {
  patientName: "שם בדיקה", hospital: "בית חולים לדוגמה", department: "פנימית",
  room: "203", preferredLanguage: "hebrew",
};
const visitor = {
  age: 31, gender: "other", community: "general", modestDress: false, transport: "car",
  languages: ["עברית"], interests: ["שחמט", "מוזיקה"], hourlyRate: 60,
  availability: Object.fromEntries(
    "sunday monday tuesday wednesday thursday friday saturday".split(" ").map(day => [day, "unavailable"])
  ),
};

function setup(kind, details = null) {
  const api = vi.fn(async () => reply({ details, review_required: false }));
  vi.stubGlobal("fetch", api);
  const user = userEvent.setup();
  const view = render(<ProfileEditor kind={kind} />);
  return { api, user, view };
}

test("create patient details, edit room and reload the saved record", async () => {
  const { api, user, view } = setup("patient");
  const save = await screen.findByRole("button", { name: "שמירת פרטי המטופל" });
  await user.click(save);
  expect(screen.getByRole("alert").textContent).toContain("שם מטופל");
  expect(api).toHaveBeenCalledTimes(1);
  for (const [label, value] of [["שם המטופל", patient.patientName], ["בית חולים", patient.hospital],
    ["מחלקה", patient.department], ["חדר", patient.room]]) {
    await user.type(screen.getByLabelText(label), value);
  }
  await user.selectOptions(screen.getByLabelText(/שפה מועדפת/), "hebrew");
  api.mockResolvedValueOnce(reply({ details: patient }));
  await user.click(save);
  expect(await screen.findByText(/פרטי המטופל נשמרו בהצלחה/)).toBeTruthy();
  expect(api.mock.calls[1][0]).toBe("/api/me/patient");
  expect(api.mock.calls[1][1].method).toBe("PUT");
  expect(JSON.parse(api.mock.calls[1][1].body)).toEqual(patient);

  const room = screen.getByLabelText("חדר");
  await user.clear(room);
  await user.type(room, "305");
  expect(screen.queryByText(/נשמרו בהצלחה/)).toBeNull();
  const edited = { ...patient, room: "305" };
  api.mockResolvedValueOnce(reply({ details: edited }));
  await user.click(save);
  expect(JSON.parse(api.mock.calls[2][1].body)).toEqual(edited);
  view.unmount();
  api.mockResolvedValueOnce(reply({ details: edited }));
  render(<ProfileEditor kind="patient" />);
  expect((await screen.findByLabelText("חדר")).value).toBe("305");
  expect(screen.getByLabelText(/שפה מועדפת/).value).toBe("hebrew");
});

test("visitor edits preserve weekly availability and display the server review decision", async () => {
  const { api, user } = setup("visitor", visitor);
  const age = await screen.findByLabelText("גיל");
  const save = screen.getByRole("button", { name: "שמירת פרופיל מבקר" });
  expect(screen.getByLabelText(/תחומי עניין/).value).toBe("שחמט, מוזיקה");
  await user.clear(age);
  await user.type(age, "17");
  await user.click(save);
  expect(screen.getByRole("alert").textContent).toContain("גיל");
  expect(api).toHaveBeenCalledTimes(1);
  await user.clear(age);
  await user.type(age, "32");
  await user.click(screen.getByLabelText("ראשון: לא זמין"));
  const updated = { ...visitor, age: 32, availability: { ...visitor.availability, sunday: "available" } };
  const scroll = vi.fn();
  // jsdom does not implement layout or scrolling.
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { value: scroll, configurable: true });
  try {
    api.mockResolvedValueOnce(reply({ details: updated, review_required: true }));
    await user.click(save);
    expect(api.mock.calls[1][0]).toBe("/api/me/visitor");
    expect(api.mock.calls[1][1].method).toBe("PUT");
    expect(JSON.parse(api.mock.calls[1][1].body)).toEqual(updated);
    expect(screen.getByRole("status").textContent).toContain("שירות הלקוחות");
    expect(scroll).toHaveBeenCalled();
  } finally {
    delete HTMLElement.prototype.scrollIntoView;
  }
});

test("a failed save keeps the edit and allows retry without a false success", async () => {
  const { api, user } = setup("patient", patient);
  const room = await screen.findByLabelText("חדר");
  await user.type(room, "א");
  const save = screen.getByRole("button", { name: "שמירת פרטי המטופל" });
  api.mockResolvedValueOnce(reply({ detail: "השמירה נכשלה" }, 502));
  await user.click(save);
  expect(screen.getByRole("alert").textContent).toBe("השמירה נכשלה");
  expect(room.value).toBe("203א");
  expect(screen.queryByText(/נשמרו בהצלחה/)).toBeNull();
  api.mockResolvedValueOnce(reply({ details: { ...patient, room: "203א" } }));
  await user.click(save);
  expect(await screen.findByText(/נשמרו בהצלחה/)).toBeTruthy();
  expect(api.mock.calls[2][1].body).toBe(api.mock.calls[1][1].body);
});

test("a load failure blocks editing until retry restores the existing record", async () => {
  const api = vi.fn().mockResolvedValueOnce(reply({ detail: "שגיאה" }, 502))
    .mockResolvedValueOnce(reply({ details: patient }));
  vi.stubGlobal("fetch", api);
  render(<ProfileEditor kind="patient" />);
  const retry = await screen.findByRole("button", { name: "ניסיון נוסף" });
  expect(screen.queryByLabelText("חדר")).toBeNull();
  await userEvent.setup().click(retry);
  expect((await screen.findByLabelText("חדר")).value).toBe(patient.room);
});
