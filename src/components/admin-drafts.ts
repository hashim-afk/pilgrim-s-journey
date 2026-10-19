import { createContext } from "react";

/**
 * Unsaved edits kept by the admin dashboard, by section key (the website editors' content keys and "hotels").
 * A draft stays while the user looks at another section, so switching never loses it; the dashboard warns before
 * the browser closes or reloads the page, and before signing out, while any draft is left (audit P2, I19).
 * Saving, "Undo changes" or "Leave without saving" removes a section's draft.
 */
export const DraftStore = createContext<Map<string, unknown>>(new Map());
