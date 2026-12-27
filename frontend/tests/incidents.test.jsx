// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IncidentsPage } from "../src/components/Incidents";
import App from "../src/App";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const reply = (body,status=200) => Response.json(body,{status});
const visit={id:"v1",visitor_name:"מבקר בדיקה",visit_date:"2026-12-01",start_time:"10:00:00",status:"completed",has_open_report:false};
const ticket={id:"ticket-1",visit_id:"v1",visitor_name:"מבקר בדיקה",reporter_role:"patient",category:"mismatch",
  description:"לא התאים לביקור",status:"open",created_at:"2026-12-02T12:00:00Z",resolved_at:null,resolution:null,release_blocked:true};

test("report submits a category and details, opens a ticket, and displays the release hold", async () => {
  let created=false;
  const api=vi.fn(async (url,options) => {
    if(url==="/api/incidents") return reply(created?[ticket]:[]);
    if(url==="/api/incidents/visits") return reply([{...visit,has_open_report:created}]);
    if(url==="/api/incidents/visits/v1"){
      expect(JSON.parse(options.body)).toEqual({category:"mismatch",description:"לא התאים לביקור"});
      created=true;return reply({status:"created",ticket_id:ticket.id,release_blocked:true},201);
    }
    return reply({detail:"not found"},404);
  });
  vi.stubGlobal("fetch",api);
  const user=userEvent.setup();
  render(<IncidentsPage/>);
  const send=await screen.findByRole("button",{name:"שליחת דיווח"});
  expect(send.disabled).toBe(true);
  await user.selectOptions(screen.getByLabelText("בחירת ביקור"),"v1");
  await user.selectOptions(screen.getByLabelText("סיבת הדיווח"),"mismatch");
  await user.type(screen.getByLabelText("תיאור האירוע"),"לא התאים לביקור");
  await user.click(send);
  expect(await screen.findByText(/פנייה נפתחה לשירות הלקוחות/)).toBeTruthy();
  expect(await screen.findByText("שחרור כספי הנאמנות חסום במערכת.")).toBeTruthy();
  expect(screen.getByText("לא התאים לביקור")).toBeTruthy();
  expect(screen.queryByRole("button",{name:"שליחת דיווח"})).toBeNull();
});

test("support closes a ticket with a resolution and sees if another hold remains",async()=>{
  let resolved=false;
  const api=vi.fn(async (url,options)=>{
    if(url==="/api/incidents") return reply([{...ticket,status:resolved?"resolved":"open",
      resolution:resolved?"הבירור הסתיים":null,release_blocked:true}]);
    if(url==="/api/incidents/ticket-1/resolve"){
      expect(JSON.parse(options.body)).toEqual({resolution:"הבירור הסתיים"});
      resolved=true;return reply({status:"resolved",ticket_id:ticket.id,release_blocked:true});
    }
    return reply({detail:"not found"},404);
  });
  vi.stubGlobal("fetch",api);
  const user=userEvent.setup();
  render(<IncidentsPage admin/>);
  const close=await screen.findByRole("button",{name:"סגירת פנייה"});
  expect(close.disabled).toBe(true);
  await user.type(screen.getByLabelText("סיכום בירור"),"הבירור הסתיים");
  await user.click(close);
  expect(await screen.findByText(/עדיין חסום בגלל פנייה נוספת/)).toBeTruthy();
  expect(await screen.findByText("נסגרה")).toBeTruthy();
  expect(screen.queryByRole("button",{name:"סגירת פנייה"})).toBeNull();
});

test("failed report preserves text and shows an error without opening a ticket",async()=>{
  const api=vi.fn(async url=>{
    if(url==="/api/incidents") return reply([]);
    if(url==="/api/incidents/visits") return reply([visit]);
    return reply({detail:"שירות אינו זמין"},502);
  });
  vi.stubGlobal("fetch",api);
  const user=userEvent.setup();
  render(<IncidentsPage/>);
  await user.selectOptions(await screen.findByLabelText("בחירת ביקור"),"v1");
  await user.selectOptions(screen.getByLabelText("סיבת הדיווח"),"inappropriate_behavior");
  const field=screen.getByLabelText("תיאור האירוע");
  await user.type(field,"תיאור לבדיקה");
  await user.click(screen.getByRole("button",{name:"שליחת דיווח"}));
  expect((await screen.findByRole("alert")).textContent).toContain("שירות אינו זמין");
  expect(field.value).toBe("תיאור לבדיקה");
  expect(screen.queryByText(/פנייה נפתחה לשירות/)).toBeNull();
});

test("patient navigation preserves directory and reviews and exposes reports, not support administration",async()=>{
  vi.stubGlobal("fetch",vi.fn(async url=>{
    if(url==="/api/auth/session") return reply({user:{id:"p",role:"patient",email:"test@example.com"}});
    if(url==="/api/me/patient") return reply({details:null,review_required:false});
    if(url.startsWith("/api/incidents")) return reply([]);
    return reply({detail:"not found"},404);
  }));
  const user=userEvent.setup();
  render(<App/>);
  await user.click(await screen.findByRole("button",{name:"דיווח על חריגות"}));
  expect(await screen.findByRole("heading",{level:1,name:"דיווח על חריגות"})).toBeTruthy();
  expect(screen.getByRole("button",{name:"רשימת מבקרים"})).toBeTruthy();
  expect(screen.getByRole("button",{name:"דירוגים וביקורות"})).toBeTruthy();
  expect(screen.queryByRole("button",{name:"פניות שירות"})).toBeNull();
});
