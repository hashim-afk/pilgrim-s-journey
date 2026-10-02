export const business = {
  name: "Karwan-e-Hasnat Travel & TOURS",
  licence: "LHR/7826",
  chiefExecutive: "Safdar Abbasi",
  whatsapp: ["0300-5003232", "0315-4488600"],
  whatsappUrl: "https://wa.me/923005003232",
  phone: "051-4853348",
  email: "karwanehasnattravel@gmail.com",
  office:
    "Flat #2, 1st Floor, Al-Mustafa Plaza, Near Midway Centrum, 6th Road, Rawalpindi",
  directions:
    "https://www.google.com/maps/search/?api=1&query=Al-Mustafa+Plaza+Midway+Centrum+6th+Road+Rawalpindi",
  airlines: ["Saudia (Saudi Arabian Airlines)", "PIA", "airblue", "SereneAir"],
} as const;

export const services = [
  "Umrah visa & insurance",
  "Return flights",
  "Hotels near the Haram in Makkah and Madinah",
  "Jeddah–Makkah–Madinah transport",
  "Guided ziyarat",
  "Group departures through the year",
  "Hajj registration guidance",
] as const;

export const packages = [
  {
    name: "Standard Umrah",
    duration: "15 days",
    price: "Price on enquiry",
    features: [
      "Visa & insurance",
      "Return flights",
      "Shared hotel rooms in Makkah and Madinah",
      "Group transport and ziyarat",
    ],
  },
  {
    name: "Extended Umrah",
    duration: "21 days",
    price: "Price on enquiry",
    badge: "Most requested",
    featured: true,
    features: [
      "Visa & insurance",
      "Return flights",
      "Hotel near the Haram",
      "Longer stay in Madinah",
      "Group transport and ziyarat",
    ],
  },
  {
    name: "Family or private group",
    duration: "Flexible dates",
    price: "Price on enquiry",
    features: [
      "Dates that suit your family",
      "Hotel category of your choice",
      "Private transport option",
      "Help for elderly travellers",
    ],
  },
] as const;

export function packageWhatsApp(name: string) {
  return `${business.whatsappUrl}?text=${encodeURIComponent(`Assalam-o-Alaikum, I would like a current quote for the ${name} package.`)}`;
}