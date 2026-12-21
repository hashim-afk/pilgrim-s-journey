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
// The year runs up to the day the demo is opened, so "today", "this month" and lateness look like real use.
const NOW = new Date();
const TODAY = NOW.toISOString().slice(0, 10);
const THIS_MONTH = TODAY.slice(0, 7);
const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() - 11 + i, 1)); return d.toISOString().slice(0, 7); });
const day = (ym: string, max = 28) => `${ym}-${String(int(1, ym === THIS_MONTH ? Math.max(1, NOW.getUTCDate()) : max)).padStart(2, "0")}`;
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
          db.invoice_payments!.push({ id: `vp${k}-${p}`, invoice_id: iid, receipt_number: `KH-RC-${pd.slice(0, 4)}-${String(++rc).padStart(4, "0")}`, paid_on: pd > TODAY ? TODAY : pd, amount: amt, method: pick(["cash","bank","jazzcash","easypaisa"]), reference: "", created_at: `${pd}T11:00:00Z`, request_id: null });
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
        db.ticket_payments!.push({ id: `vtp${k}-${p}`, ticket_id: tid, paid_on: pd > TODAY ? TODAY : pd, amount: amt, method: pick(["cash","bank","jazzcash"]), note: "", created_at: `${pd}T12:00:00Z` });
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
        db.agency_payments!.push({ id: pid, agency: an, agency_id: aid, agency_contact: "", agency_phone: "", agency_email: "", agency_address: "", invoice_id: null, voucher_number: `KH-PV-${pd.slice(0, 4)}-${String(++pv).padStart(4, "0")}`, paid_on: pd > TODAY ? TODAY : pd, amount, method: "bank", reference: "", paid_from: "Meezan current", description: "", request_id: null, explicit_allocation: true, legacy: false, ticket_id: null, emailed_at: null, emailed_to: null, created_at: `${pd}T09:00:00Z` });
        for (const b of group) db.agency_payment_allocations!.push({ id: `val${pid}-${b.id}`, payment_id: pid, bill_id: b.id, amount: b.amount });
      }
    }
  }

  // Website side: filled-in prices, rates, group dates and a full Hotels page, so every screen shows real-sized content.
  const sc = db.site_content!;
  const setContent = (key: string, value: unknown) => {
    const row = sc.find((r) => r.key === key);
    if (row) row.value = value; else sc.push({ key, value, updated_at: `${TODAY}T08:00:00+00:00` });
  };
  const price = (n: number) => ({ en: `From PKR ${n.toLocaleString("en-US")} per person`, ur: `فی کس ${n.toLocaleString("en-US")} روپے سے` });
  setContent("packages", [
    { id: "standard", name: { en: "Standard Umrah", ur: "اسٹینڈرڈ عمرہ" }, duration: { en: "15 days", ur: "15 دن" }, price: price(285000),
      features: [{ en: "Visa & insurance", ur: "ویزا اور انشورنس" }, { en: "Return flights", ur: "آنے جانے کی پروازیں" }, { en: "Shared hotel rooms in Makkah and Madinah", ur: "مکہ اور مدینہ میں شیئرنگ ہوٹل کمرے" }, { en: "Group transport and ziyarat", ur: "گروپ ٹرانسپورٹ اور زیارات" }] },
    { id: "extended", name: { en: "Extended Umrah", ur: "ایکسٹینڈڈ عمرہ" }, duration: { en: "21 days", ur: "21 دن" }, price: price(365000), badge: { en: "Most requested", ur: "سب سے زیادہ پسندیدہ" }, featured: true,
      features: [{ en: "Visa & insurance", ur: "ویزا اور انشورنس" }, { en: "Return flights", ur: "آنے جانے کی پروازیں" }, { en: "Hotel near the Haram", ur: "حرم کے قریب ہوٹل" }, { en: "Longer stay in Madinah", ur: "مدینہ منورہ میں زیادہ قیام" }, { en: "Group transport and ziyarat", ur: "گروپ ٹرانسپورٹ اور زیارات" }] },
    { id: "family", name: { en: "Family or private group", ur: "فیملی یا پرائیویٹ گروپ" }, duration: { en: "Flexible dates", ur: "حسبِ سہولت تاریخیں" }, price: price(410000),
      features: [{ en: "Dates that suit your family", ur: "آپ کی فیملی کی سہولت کے مطابق تاریخیں" }, { en: "Hotel category of your choice", ur: "اپنی پسند کے ہوٹل کا انتخاب" }, { en: "Private transport option", ur: "پرائیویٹ ٹرانسپورٹ کی سہولت" }, { en: "Help for elderly travellers", ur: "بزرگ مسافروں کے لیے خصوصی معاونت" }] },
  ]);
  setContent("estimator", { currency: "PKR", baseRates: { standard: 285000, extended: 365000, family: 410000 }, hotelMultiplier: { close: 1, walking: 0.92, shuttle: 0.85 }, roomMultiplier: { double: 1, triple: 0.9, quad: 0.85 }, seasonMultiplier: { normal: 1, ramadan: 1.35, winter: 1.1 }, rangeSpread: 0.08 });
  const isb = { en: "Islamabad or Lahore", ur: "اسلام آباد یا لاہور" };
  setContent("departures", [
    { name: { en: "Winter holidays group", ur: "سردیوں کی چھٹیوں کا گروپ" }, season: { en: "Winter holidays", ur: "سردیوں کی چھٹیاں" }, approxMonth: { en: "December 2026 – January 2027", ur: "دسمبر 2026 – جنوری 2027" }, durations: [15, 21], departureCity: isb, status: "Few seats left", exactDate: "28 December 2026", seatsLeft: 6, note: { en: "Popular with families during school holidays.", ur: "اسکول کی چھٹیوں میں فیملیز کا پسندیدہ وقت۔" } },
    { name: { en: "Ramadan group (last ten nights)", ur: "رمضان گروپ (آخری عشرہ)" }, season: { en: "Ramadan", ur: "رمضان المبارک" }, approxMonth: { en: "February – March 2027", ur: "فروری – مارچ 2027" }, durations: [15, 21], departureCity: isb, status: "Booking open", exactDate: "26 February 2027", seatsLeft: 22, note: { en: "The last ten nights fill first, so please register interest early.", ur: "آخری عشرے کی نشستیں سب سے پہلے بھرتی ہیں، اس لیے جلد رابطہ فرمائیں۔" } },
    { name: { en: "Shawwal group", ur: "شوال گروپ" }, season: { en: "Shawwal", ur: "شوال" }, approxMonth: { en: "March 2027", ur: "مارچ 2027" }, durations: [15, 21], departureCity: isb, status: "Booking open", exactDate: "24 March 2027", seatsLeft: 30 },
    { name: { en: "Summer family group", ur: "گرمیوں کا فیملی گروپ" }, season: { en: "Summer holidays", ur: "گرمیوں کی چھٹیاں" }, approxMonth: { en: "June 2027", ur: "جون 2027" }, durations: [15, 21], departureCity: isb, status: "Dates to be announced" },
    { name: { en: "12 Rabi ul-Awwal in Madinah", ur: "12 ربیع الاول، مدینہ منورہ میں" }, season: { en: "Rabi ul-Awwal", ur: "ربیع الاول" }, approxMonth: { en: "August 2027", ur: "اگست 2027" }, durations: [15, 21], departureCity: isb, status: "Full" },
  ]);
  const siteHotels = [
    ["Swissotel Al Maqam", "makkah", "5_star", 150, false], ["Hilton Suites Makkah", "makkah", "5_star", 250, false], ["Al Kiswah Towers", "makkah", "4_star", 1200, true],
    ["Elaf Ajyad", "makkah", "4_star", 400, false], ["Snood Ajyad", "makkah", "3_star", 700, false], ["Rayaheen Al Misfalah", "makkah", "economy_plus", 900, true],
    ["Dar Al Taqwa", "madina", "5_star", 100, false], ["Al Haram Hotel", "madina", "4_star", 150, false], ["Golden Tulip Al Zahabi", "madina", "4_star", 300, false],
    ["Taiba Front", "madina", "4_star", 200, false], ["Odst Al Madinah", "madina", "3_star", 450, false], ["Rawdat Al Safwa", "madina", "economy", 650, true],
  ] as const;
  siteHotels.forEach(([n, city, category, d, shuttle], i) => db.site_hotels!.push({ id: `dsh${i}`, name: n, city, category, distance_m: d, shuttle, images: [], cover: null, sort_order: 10 + i, created_at: `${TODAY}T08:00:00+00:00`, updated_at: `${TODAY}T08:00:00+00:00` }));
  const rateHotels = [["makkah","Swissotel Al Maqam","150 m",2400],["makkah","Hilton Suites","250 m",1900],["makkah","Al Kiswah Towers","1.2 km · shuttle",520],["makkah","Snood Ajyad","700 m",780],["madinah","Al Haram Hotel","150 m",1500],["madinah","Taiba Front","200 m",1100],["madinah","Odst Al Madinah","450 m",640]] as const;
  rateHotels.forEach(([city, n, dist, r], i) => db.hotels!.push({ id: `dh${i}`, city, name: n, distance: dist, rate_basis: "room", rates: { "5": Math.round(r * 1.35), "4": Math.round(r * 1.15), "3": r, "2": Math.round(r * 0.85) }, notes: "" }));
}
