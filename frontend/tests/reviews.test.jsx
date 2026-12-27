// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PatientReviews, ReviewProfile } from "../src/components/Reviews";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const reply = (body, status=200) => Response.json(body, {status});
const visit = {id:"visit1", visitor_id:"v1", visitor_name:"יוני", visit_date:"2026-01-01", start_time:"12:00:00", reviewed:false};

test("patient submits one review with stars, then sees a completed state", async () => {
  const api = vi.fn(async (url, options) => {
    if (url === "/api/reviews/visits") return reply([visit]);
    if (url === "/api/visitors") return reply([{id:"v1",name:"יוני",verified:true}]);
    if (url === "/api/reviews/visits/visit1") return reply({rating:5,comment:"טוב"},201);
    throw Error(url);
  });
  vi.stubGlobal("fetch",api);
  const user=userEvent.setup();
  render(<PatientReviews/>);
  const submit=await screen.findByRole("button",{name:"שליחת ביקורת"});
  expect(submit.disabled).toBe(true);
  await user.click(screen.getByRole("radio",{name:"5 כוכבים"}));
  await user.type(screen.getByLabelText("ביקורת (לא חובה)"),"טוב");
  await user.click(submit);
  expect(await screen.findByText("הביקורת כבר נשלחה.")).toBeTruthy();
  expect(screen.queryByRole("button",{name:"שליחת ביקורת"})).toBeNull();
  const request=api.mock.calls.find(([path])=>path.endsWith("/visit1"));
  expect(JSON.parse(request[1].body)).toEqual({rating:5,comment:"טוב"});
});

test("review profile shows real average and changes sort on the server", async () => {
  const profile={visitor_id:"v1",name:"יוני",average_rating:4,review_count:2,reviews:[
    {id:"r1",rating:3,comment:"ראשון",created_at:"2026-01-01T12:00:00Z"},
    {id:"r2",rating:5,comment:"שני",created_at:"2026-01-02T12:00:00Z"},
  ]};
  const api=vi.fn(async url=>reply({...profile,reviews:url.includes("rating_high")?[...profile.reviews].reverse():profile.reviews}));
  vi.stubGlobal("fetch",api);
  const user=userEvent.setup();
  render(<ReviewProfile visitorId="v1"/>);
  expect(await screen.findByText("★ 4.00 / 5")).toBeTruthy();
  expect(screen.getByText("2 ביקורות")).toBeTruthy();
  await user.selectOptions(screen.getByLabelText("מיון ביקורות"),"rating_high");
  expect(await screen.findByText("שני")).toBeTruthy();
  expect(within(screen.getAllByRole("listitem")[0]).getByText("שני")).toBeTruthy();
  expect(api.mock.calls.at(-1)[0]).toBe("/api/reviews/visitors/v1?sort=rating_high");
});
