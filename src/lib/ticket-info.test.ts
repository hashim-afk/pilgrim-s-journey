import { describe, expect, it } from "vitest";
import { airport, outboundRoute, returnRoute, buildTicketRows, checkPayment, emptyFilters, filterRows, normaliseStops, outboundCities, overMessage, payState, returnCities, routeOf, rs, sortRows, summarize, type TicketPayment, type TicketRecord } from "./ticket-info";

const ali: TicketRecord = {
  id: "t1", customer_name: "Ali Ahmed", customer_phone: "0300-1234567", tickets: 5, purchase_date: "2026-10-01",
  flight_from: "Islamabad", flight_to: "Jeddah", travel_date: "2026-11-10", sell_price: 100000, buy_price: 90000,
  agency: "Sky Travels", agency_id: "a1", invoice_id: null, notes: "", created_at: "2026-10-01T10:00:00Z",
  trip_type: "oneway", stops: [], return_date: null, return_stops: [], return_from: "", return_to: "",
};
const pay = (id: string, amount: number): TicketPayment => ({ id, ticket_id: "t1", paid_on: "2026-10-02", amount, method: "cash", note: "", created_at: "", updated_at: "" });
const rows = (payments: TicketPayment[], agencyPaid: number, t: TicketRecord = ali) => buildTicketRows([t], payments, new Map([["t1", agencyPaid]]), (x) => x.agency);

describe("ticket information", () => {
  it("works out totals and gross profit (Ali Ahmed example)", () => {
    const [r] = rows([], 0);
    expect(r).toMatchObject({ totalSell: 500000, totalBuy: 450000, profit: 50000, custRemaining: 500000, custStatus: "unpaid", agRemaining: 450000, agStatus: "unpaid" });
  });

  it("follows the customer installments to Paid in Full", () => {
    expect(rows([pay("p1", 200000)], 0)[0]).toMatchObject({ custPaid: 200000, custRemaining: 300000, custStatus: "partial" });
    expect(rows([pay("p1", 200000), pay("p2", 150000)], 0)[0]).toMatchObject({ custPaid: 350000, custRemaining: 150000, custStatus: "partial" });
    expect(rows([pay("p1", 200000), pay("p2", 150000), pay("p3", 150000)], 0)[0]).toMatchObject({ custPaid: 500000, custRemaining: 0, custStatus: "paid" });
  });

  it("follows the agency payments to Paid in Full", () => {
    expect(rows([], 200000)[0]).toMatchObject({ agPaid: 200000, agRemaining: 250000, agStatus: "partial" });
    expect(rows([], 450000)[0]).toMatchObject({ agPaid: 450000, agRemaining: 0, agStatus: "paid" });
  });

  it("refuses payments above the remaining balance with the exact wording", () => {
    // Customer has paid 400,000 of 500,000 and tries to pay 150,000.
    const p = checkPayment(500000, 400000, 150000);
    expect(p).toEqual({ kind: "over", left: 100000 });
    expect(overMessage("customer", 100000)).toBe("Payment cannot exceed the remaining customer balance of PKR 100,000.");
    // 400,000 paid to the agency of 450,000; trying 100,000.
    expect(checkPayment(450000, 400000, 100000)).toEqual({ kind: "over", left: 50000 });
    expect(overMessage("agency", 50000)).toBe("Payment cannot exceed the remaining agency balance of PKR 50,000.");
    expect(checkPayment(500000, 350000, 150000)).toBeNull();
    expect(checkPayment(500000, 0, 0)).toEqual({ kind: "zero" });
    // Editing: the payment being edited is left out of "others".
    expect(checkPayment(500000, 300000, 200000)).toBeNull();
  });

  it("recalculates when the number of tickets changes and keeps the payments", () => {
    const [r] = rows([pay("p1", 200000)], 200000, { ...ali, tickets: 6 });
    expect(r).toMatchObject({ totalSell: 600000, totalBuy: 540000, profit: 60000, custRemaining: 400000, agRemaining: 340000 });
  });

  it("formats money as Rs.", () => {
    expect(rs(100000)).toBe("PKR 100,000");
    expect(rs(1500.5)).toBe("PKR 1,500.50");
    expect(rs(-2000)).toBe("-PKR 2,000");
  });

  it("leaves booking tickets out of customer balances", () => {
    const r = rows([], 0, { ...ali, invoice_id: "inv1" })[0]!;
    expect(r.custStatus).toBe("booking");
    expect(summarize([r])).toMatchObject({ sales: 500000, customerOutstanding: 0, inBookings: 1 });
  });

  it("summarises, filters and sorts", () => {
    const sara: TicketRecord = { ...ali, id: "t2", customer_name: "Sara Khan", customer_phone: "0333 7654321", tickets: 2, flight_from: "Lahore", agency: "Moon Air", agency_id: "a2", purchase_date: "2026-10-03", created_at: "2026-10-03T10:00:00Z" };
    const all = buildTicketRows([ali, sara], [pay("p1", 200000)], new Map([["t1", 450000]]), (x) => x.agency);
    const s = summarize(all);
    expect(s).toMatchObject({ tickets: 7, sales: 700000, purchases: 630000, customerPaid: 200000, customerOutstanding: 500000, agencyPaid: 450000, agencyOutstanding: 180000, profit: 70000 });
    expect(filterRows(all, { ...emptyFilters(), query: "moon" }).map((r) => r.ticket.id)).toEqual(["t2"]);
    expect(filterRows(all, { ...emptyFilters(), query: "03001234567" }).map((r) => r.ticket.id)).toEqual(["t1"]);
    expect(filterRows(all, { ...emptyFilters(), agency: "paid" }).map((r) => r.ticket.id)).toEqual(["t1"]);
    expect(filterRows(all, { ...emptyFilters(), customer: "unpaid" }).map((r) => r.ticket.id)).toEqual(["t2"]);
    expect(filterRows(all, { ...emptyFilters(), route: "Lahore → Jeddah" }).map((r) => r.ticket.id)).toEqual(["t2"]);
    expect(sortRows(all, "purchase", "desc").map((r) => r.ticket.id)).toEqual(["t2", "t1"]);
    expect(sortRows(all, "profit", "desc").map((r) => r.ticket.id)).toEqual(["t1", "t2"]);
    expect(sortRows(all, "name", "asc").map((r) => r.ticket.id)).toEqual(["t1", "t2"]);
    expect(payState(0, 0)).toBe("paid");
  });

  it("handles return tickets and stops", () => {
    const rt: TicketRecord = { ...ali, trip_type: "return", stops: ["Dubai"], return_date: "2026-11-30", return_stops: [] };
    expect(outboundCities(rt)).toEqual(["Islamabad", "Dubai", "Jeddah"]);
    expect(returnCities(rt)).toEqual(["Jeddah", "Islamabad"]);
    expect(returnCities(ali)).toEqual([]);
    expect(routeOf(rt)).toBe("Islamabad ⇄ Jeddah");
    const all = buildTicketRows([rt], [], new Map(), (x) => x.agency);
    expect(filterRows(all, { ...emptyFilters(), query: "dubai" })).toHaveLength(1);
    // The return date counts for the travelling-date filter.
    expect(filterRows(all, { ...emptyFilters(), travelFrom: "2026-11-25", travelTo: "2026-12-05" })).toHaveLength(1);
    expect(filterRows(buildTicketRows([ali], [], new Map(), (x) => x.agency), { ...emptyFilters(), travelFrom: "2026-11-25" })).toHaveLength(0);
    expect(normaliseStops([" Doha ", "", null, "Muscat"])).toEqual(["Doha", "Muscat"]);
    expect(normaliseStops("x")).toEqual([]);
  });

  it("shows full routes as airport codes, in order, without inventing stops", () => {
    expect(airport("Islamabad (ISB)")).toBe("ISB");
    expect(airport(" dxb ")).toBe("DXB");
    expect(airport("Jeddah")).toBe("Jeddah"); // no code typed: shown as entered
    const direct: TicketRecord = { ...ali, flight_from: "Islamabad (ISB)", flight_to: "Jeddah (JED)", trip_type: "return", return_date: "2026-11-30" };
    expect(outboundRoute(direct)).toEqual(["ISB", "JED"]);
    expect(returnRoute(direct)).toEqual(["JED", "ISB"]);
    const multi: TicketRecord = { ...direct, stops: ["DXB", "Riyadh (RUH)"], return_stops: ["DXB"] };
    expect(outboundRoute(multi)).toEqual(["ISB", "DXB", "RUH", "JED"]);
    expect(returnRoute(multi)).toEqual(["JED", "DXB", "ISB"]);
    // Open jaw: back from Madinah to Lahore.
    const openJaw: TicketRecord = { ...direct, return_from: "Madinah (MED)", return_to: "LHE", return_stops: ["AUH"] };
    expect(returnRoute(openJaw)).toEqual(["MED", "AUH", "LHE"]);
    expect(returnRoute({ ...direct, trip_type: "oneway" })).toEqual([]);
  });
});
