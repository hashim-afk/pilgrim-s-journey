/* Smaller WebP copies of the site photos (Dec 2026 audit: the JPGs were 200–290 KB each). Browsers pick the width
   they need from srcSet; the JPG stays as the src fallback. */
import hero800 from "@/assets/haram-hero-800.webp";
import hero1280 from "@/assets/haram-hero-1280.webp";
import hero1920 from "@/assets/haram-hero-1920.webp";
import group800 from "@/assets/group-departure-800.webp";
import group1600 from "@/assets/group-departure-1600.webp";
import hotel800 from "@/assets/hotel-800.webp";
import hotel1600 from "@/assets/hotel-1600.webp";
import madinah800 from "@/assets/madinah-800.webp";
import madinah1600 from "@/assets/madinah-1600.webp";

export const heroSrcSet = `${hero800} 800w, ${hero1280} 1280w, ${hero1920} 1920w`;
export const groupSrcSet = `${group800} 800w, ${group1600} 1600w`;
export const hotelSrcSet = `${hotel800} 800w, ${hotel1600} 1600w`;
export const madinahSrcSet = `${madinah800} 800w, ${madinah1600} 1600w`;
/** A photo in the half of the page beside the text (hero, page headers, split sections). */
export const halfSizes = "(min-width: 1024px) 50vw, 100vw";
