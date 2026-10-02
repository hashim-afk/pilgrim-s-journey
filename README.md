# Pilgrim's Journey

Build a polished, mobile-first marketing website for "Karwan-e-Hasnat Travel & Tours", a government-licensed Umrah & Hajj travel agency in Rawalpindi, Pakistan. Static content site (no login, no database), 4 pages with real routes: Home (/), About (/about), Packages (/packages), Contact Us (/contact). Shared header and footer on every page.

## Brand
- Logo: a circular badge showing an aeroplane over a blue globe, two green palm trees, the black Kaaba with gold band, a white minaret, and the curved words "KARWAN-e-HASNAT" in bold navy. The owner will upload the real logo file next; for now use a clean placeholder at /src/assets/logo.png sized for the header (about 56px tall) and footer, and make it trivial to swap.
- Colours taken from the logo: deep navy #0D2340 (primary), gold #D9952B (accent / main buttons), globe blue #3B8FD0 (secondary), palm green #2F7A4A (small accents only), white and a soft off-white background.
- Tone: trustworthy, warm, respectful and modern. Premium but not flashy. Avoid generic SaaS templates and purple gradients.
- Typography: an elegant classical display serif for headings (e.g. Marcellus or Cormorant) with a clean readable sans for body (e.g. Mulish or Manrope). Include one Urdu line in Noto Nastaliq Urdu where noted.

## Imagery (important)
Use high-resolution, photographic, full-quality images throughout. Generate them if you can: Kaaba and Masjid al-Haram at golden hour with pilgrims in ihram (Home hero), Masjid an-Nabawi in Madinah with the green dome (About), a comfortable hotel room with a window view of the Haram and Clock Tower (Packages / hotels), a group of pilgrims in ihram at an airport with luggage (group departures). No text baked into images, no pixelation, proper object-fit cover and lazy loading.

## Business details (use exactly)
- Name: Karwan-e-Hasnat Travel & TOURS
- Government licence no: LHR/7826
- Chief Executive: Safdar Abbasi
- WhatsApp: 0300-5003232 and 0315-4488600
- Phone: 051-4853348
- Email: karwanehasnattravel@gmail.com
- Office: Flat #2, 1st Floor, Al-Mustafa Plaza, Near Midway Centrum, 6th Road, Rawalpindi
- Airlines booked: Saudia (Saudi Arabian Airlines), PIA, airblue, SereneAir
- Services: Umrah visa & insurance, flights, hotels near the Haram in Makkah and Madinah, Jeddah-Makkah-Madinah transport, guided ziyarat, group departures through the year, Hajj registration guidance.

## Header
Logo + "Karwan-e-Hasnat / Travel & Tours" wordmark, nav links (Home, About, Packages, Contact Us) with active state, and a gold "WhatsApp Us" button linking to https://wa.me/923005003232. Sticky, collapses to a hamburger menu on mobile.

## Home
1. Full-width photographic hero (Kaaba at golden hour) with a navy gradient overlay for legibility. Small Urdu line above the headline: "عمرہ اور حج کی بکنگ جاری ہے". Headline: "Umrah and Hajj from Rawalpindi, arranged from start to finish". Subtext: "Visa, flights, hotels near the Haram and ziyarat, with group departures through the year." Buttons: "See packages" (gold) and "WhatsApp 0300-5003232" (outline). A small badge: "Govt. Licence LHR/7826".
2. Trust strip: licence number, airlines we book (Saudia, PIA, airblue, SereneAir), "Group departures all year".
3. Services grid (4 items with icons): Visa processing, Flights, Hotels near the Haram, Transport & ziyarat.
4. "How booking works" 4 numbered steps: Tell us your dates -> Choose a package -> Submit documents (passport, photos, CNIC) -> Travel with the group.
5. Featured packages preview (3 cards linking to /packages).
6. Group departures section with the airport photo and the busy seasons: Ramadan (last ten nights fill first), Shawwal (straight after Eid ul-Fitr), December-January winter holidays, 12 Rabi ul-Awwal in Madinah.
7. Testimonials section with 3 placeholder cards clearly marked as sample text to be replaced with real customer reviews.
8. FAQ accordion: How long does the Umrah visa take? Can we pay in instalments? What documents are needed? Can elderly parents travel with the group? Do you arrange Hajj? (Write short, sensible answers and keep them easy to edit.)
9. Gold call-to-action band: "Ready to book your Umrah?" with WhatsApp and Call buttons.

## About
Hero with the Madinah photo. Our story: a licensed Umrah and Hajj agency on 6th Road, Rawalpindi, planning pilgrimages for families, first-time travellers and community groups, reachable on WhatsApp from booking until you are home. Led by Chief Executive Safdar Abbasi, who oversees every group departure personally. Three value cards: A licensed agency (LHR/7826), Straight answers on price (every quote lists hotel, flight and transfers), Someone to call (a named contact before departure and in Saudi Arabia).

## Packages
Intro: prices vary by season, airline and hotel distance; send your month and group size for a current quote.
Three package cards (data in a single editable array/file so prices can be added later):
- Standard Umrah, 15 days: visa & insurance, return flights, shared hotel rooms in Makkah and Madinah, group transport and ziyarat. Price: "Price on enquiry".
- Extended Umrah, 21 days (badge "Most requested", highlighted): visa & insurance, return flights, hotel near the Haram, longer stay in Madinah, group transport and ziyarat. Price on enquiry.
- Family or private group, flexible dates: dates that suit your family, hotel category of your choice, private transport option, help for elderly travellers. Price on enquiry.
Each card has an "Enquire on WhatsApp" button that opens https://wa.me/923005003232 with a pre-filled message naming that package.
Below: a "Typical 21-day itinerary" timeline (Islamabad/Lahore flight to Jeddah -> Makkah ~12 nights near the Haram -> Madinah ~8 nights with ziyarat -> return flight) and a "Hotel distance" guide (Close: under 5 minutes walk; Walking: 10-15 minutes, lower price; Shuttle: hotel bus, lowest price) with the hotel photo. A note on Hajj: places are allocated each year under the government scheme, contact early for registration.
Also a "Documents checklist": passport valid 6+ months, 2 passport photos (white background), CNIC copy, vaccination certificate if required.

## Contact Us
Two columns: contact details card (both WhatsApp numbers, phone, email, office address, each with a copy-to-clipboard button; a "Get directions" link to Google Maps search for "Al-Mustafa Plaza, Midway Centrum, 6th Road, Rawalpindi") and an enquiry form (name, phone/WhatsApp, package select, number of travellers, preferred month, message). On submit, validate and open WhatsApp https://wa.me/923005003232 with all fields pre-filled as a message (no backend). Show a success toast.

## Footer
Navy footer with logo, licence LHR/7826, address, phone and WhatsApp numbers, email, quick links, and "© Karwan-e-Hasnat Travel & Tours".

## Global
- Floating round WhatsApp button bottom-right on every page.
- Fully responsive, accessible (alt text, focus states, good contrast), fast.
- SEO: page titles and meta descriptions, e.g. "Umrah Packages from Rawalpindi | Karwan-e-Hasnat Travel & Tours", Open Graph tags, LocalBusiness/TravelAgency JSON-LD with the address and phone.
- Keep all business details and package data in one config file so they are easy to update.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/5c52c4da-eb7c-4c63-8958-119d26042254).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
