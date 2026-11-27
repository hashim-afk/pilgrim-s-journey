// @ts-nocheck – DEMO BRANCH ONLY: generated demo data.
import type { FakeBackend } from "./fake-backend";
// A year of records shaped like the staging seed (about 100 a month of each kind). Demo branch only (ux/admin-demo); never merged.
let s = 42;
const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]!;
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const first = ["Ahmed","Ali","Hamza","Usman","Bilal","Fatima","Ayesha","Sana","Zainab","Hira","Imran","Tariq","Naveed","Asma","Rabia","Kashif","Faisal","Mariam","Saima","Waqas","Adeel","Noor","Iqra","Shahid","Rizwan","Amina","Khadija","Yasir","Zubair","Mehwish"];
const last = ["Khan","Malik","Qureshi","Abbasi","Raja","Butt","Chaudhry","Siddiqui","Sheikh","Hussain","Ahmed","Mirza","Awan","Satti","Janjua","Bhatti","Rana","Gill","Hashmi","Javed"];
const name = () => `${pick(first)} ${pick(last)}`;
const phone = () => `03${int(0, 4)}${int(0, 9)}-${int(1000000, 9999999)}`;
const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(2025, 11 + i, 1)); return d.toISOString().slice(0, 7); });
const day = (ym: string, max = 28) => `${ym}-${String(int(1, ym === "2026-11" ? 26 : max)).padStart(2, "0")}`;
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);

export function addVolume(be: FakeBackend) {
  const db = be.db as Record<string, Array<Record<string, unknown>>>;
  const pkgAg = [["sa1","Al Safa Hotels & Visa"],["sa2","Makkah Gateway Tours"],["sa3","Madinah Link Services"],["sa4","Zamzam Ground Handling"]];
  const tkAg = [["st1","Sky Ticketing Desk"],["st2","Fly Jinnah Travel Point"],["st3","PIA Sales Agent Saddar"]];
  for (const [id, n] of pkgAg) db.agencies!.push({ id, name: n, kind: "package", contact: name(), phone: phone(), email: "", address: "Rawalpindi", notes: "", created_at: "2025-11-20T00:00:00Z" });
  for (const [id, n] of tkAg) db.agencies!.push({ id, name: n, kind: "ticketing", contact: name(), phone: phone(), email: "", address: "", notes: "", created_at: "2025-11-20T00:00:00Z" });
  let inv = 12, rc = 30, pv = 30, k = 0;
  const statuses = ["new","contacted","quoted","booked","closed"];
  const pkgs = ["Standard Umrah","Extended Umrah","Family or private group"];
  for (const ym of months) {
    const age = months.length - 1 - months.indexOf(ym); // 0 = this month
    for (let i = 0; i < 100; i++) {
      k++;
      const d = day(ym);
      db.enquiries!.push({ id: `ve${k}`, created_at: `${d}T${String(int(8, 20)).padStart(2, "0")}:${String(int(10, 59))}:00Z`, name: name(), phone: phone(), package: pick(pkgs), travellers: int(1, 9), preferred_month: months[Math.min(11, months.indexOf(ym) + int(0, 3))], message: pick(["", "Family group", "Need wheelchair help for mother", "Ramadan last ten nights?", "Price for 4 people please"]), language: rnd() < 0.3 ? "ur" : "en", status: age === 0 ? pick(["new","new","contacted","quoted"]) : age < 2 ? pick(statuses) : pick(["booked","closed","closed","quoted"]), admin_note: null });
      // invoice
      const people = int(1, 6), unit = pick([285000, 320000, 365000, 410000, 485000, 560000]);
      const disc = rnd() < 0.2 ? pick([5000, 10000, 25000]) : 0;
      const total = people * unit - disc, iid = `vi${k}`, cancelled = rnd() < 0.03;
      const cust = name();
      db.invoices!.push({ id: iid, number: `KH-${ym.slice(0, 4)}-${String(++inv).padStart(4, "0")}`, enquiry_id: null, customer_name: cust, customer_phone: phone(), customer_email: "", group_name: rnd() < 0.4 ? pick(["Winter group","Ramadan group","Shawwal group","Rabi ul Awal group"]) : "", issue_date: d, due_date: rnd() < 0.7 ? addDays(d, pick([14, 30, 45])) : null, items: [{ description: `${pick([15, 21])}-day Umrah`, qty: people, unit_price: unit }], discount: disc, total, notes: "", cancelled, created_at: `${d}T10:00:00Z`, last_reminded_at: null });
      if (!cancelled) {
        const share = age >= 3 ? (rnd() < 0.9 ? 1 : 0.5) : age >= 1 ? pick([1, 1, 0.5, 0.3]) : pick([0, 0.3, 0.5, 1]);
        let left = Math.round((total * share) / 1000) * 1000;
        const parts = left === total && rnd() < 0.6 ? 2 : 1;
        for (let p = 0; p < parts && left > 0; p++) {
          const amt = p === parts - 1 ? left : Math.round(left / 2 / 1000) * 1000;
          left -= amt;
          const pd = addDays(d, int(0, 20) + p * 10);
          db.invoice_payments!.push({ id: `vp${k}-${p}`, invoice_id: iid, receipt_number: `KH-RC-${pd.slice(0, 4)}-${String(++rc).padStart(4, "0")}`, paid_on: pd > "2026-11-26" ? "2026-11-26" : pd, amount: amt, method: pick(["cash","bank","jazzcash","easypaisa"]), reference: "", created_at: `${pd}T11:00:00Z`, request_id: null });
        }
        if (rnd() < 0.4) { // package bill for hotels + visa
          const [aid] = pick(pkgAg);
          db.agency_bills!.push({ id: `vb${k}`, agency_id: aid, source: "manual", ticket_id: null, quote_id: null, invoice_id: iid, bill_date: addDays(d, 1), description: `Hotels + visa · ${cust} · ${people} people`, amount: Math.round(total * 0.72 / 1000) * 1000, created_at: "" });
        }
      }
      // ticket
      const n = int(1, 5), sell = pick([165000, 175000, 182000, 195000]), buy = sell - pick([8000, 12000, 15000]);
      const [ta] = pick(tkAg), tid = `vt${k}`, tc = name();
      const from = pick(["ISB","LHE","KHI","PEW"]), to = pick(["JED","MED"]);
      db.tickets!.push({ id: tid, customer_name: tc, customer_phone: phone(), tickets: n, purchase_date: d, flight_from: from, flight_to: to, trip_type: rnd() < 0.6 ? "return" : "oneway", travel_date: addDays(d, int(7, 60)), return_date: null, stops: [], return_stops: [], return_from: "", return_to: "", sell_price: sell, buy_price: buy, total_sell: n * sell, total_buy: n * buy, agency_id: ta, agency: tkAg.find((x) => x[0] === ta)![1], notes: "", invoice_id: null, created_at: `${d}T12:00:00Z` });
      db.agency_bills!.push({ id: `vbt${k}`, agency_id: ta, source: "ticket", ticket_id: tid, quote_id: null, invoice_id: null, bill_date: d, description: `${n} ticket(s) · ${tc} · ${from.toLowerCase()} → ${to.toLowerCase()}`, amount: n * buy, created_at: "" });
      const tShare = age >= 2 ? (rnd() < 0.92 ? 1 : 0.5) : pick([0, 0.5, 1, 1]);
      let tl = Math.round(n * sell * tShare / 1000) * 1000;
      for (let p = 0; tl > 0 && p < 2; p++) {
        const amt = p === 0 && rnd() < 0.5 ? Math.round(tl / 2 / 1000) * 1000 : tl;
        tl -= amt;
        const pd = addDays(d, p * 7);
        db.ticket_payments!.push({ id: `vtp${k}-${p}`, ticket_id: tid, paid_on: pd > "2026-11-26" ? "2026-11-26" : pd, amount: amt, method: pick(["cash","bank","jazzcash"]), note: "", created_at: `${pd}T12:00:00Z` });
      }
    }
    // agency payments: settle older bills per agency
    for (const [aid, an] of [...pkgAg, ...tkAg]) {
      const bills = db.agency_bills!.filter((b) => b.agency_id === aid && String(b.bill_date).slice(0, 7) === ym);
      const settle = age >= 2 ? 0.95 : age === 1 ? 0.6 : 0.2;
      const chosen = bills.filter(() => rnd() < settle);
      for (let c = 0; c < chosen.length; c += 4) {
        const group = chosen.slice(c, c + 4);
        const amount = group.reduce((a, b) => a + Number(b.amount), 0);
        const pd = addDays(String(group[0]!.bill_date), int(3, 25));
        const pid = `vap${aid}-${ym}-${c}`;
        db.agency_payments!.push({ id: pid, agency: an, agency_id: aid, agency_contact: "", agency_phone: "", agency_email: "", agency_address: "", invoice_id: null, voucher_number: `KH-PV-${pd.slice(0, 4)}-${String(++pv).padStart(4, "0")}`, paid_on: pd > "2026-11-26" ? "2026-11-26" : pd, amount, method: "bank", reference: "", paid_from: "Meezan current", description: "", request_id: null, explicit_allocation: true, legacy: false, ticket_id: null, emailed_at: null, emailed_to: null, created_at: `${pd}T09:00:00Z` });
        for (const b of group) db.agency_payment_allocations!.push({ id: `val${pid}-${b.id}`, payment_id: pid, bill_id: b.id, amount: b.amount });
      }
    }
  }
}
