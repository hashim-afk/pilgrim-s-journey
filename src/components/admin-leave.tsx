import { createContext, useContext, useEffect } from "react";

/**
 * Unsaved changes in the invoice, ticket, agency and quote forms (approved 16 Nov).
 * A form reports whether it has changes nobody has saved yet; leaving it by the menu, a section tab, the form's
 * Back arrow, the browser's Back button, a reload or signing out then asks first: "Keep editing" (first, focused)
 * or "Leave without saving". Nothing is ever saved automatically, and "Keep editing" leaves every change in place.
 * The form's own Save, Cancel and Close buttons work exactly as before.
 * (The website editors and hotels keep their own drafts and prompts; they don't use this.)
 */
export type LeaveGuardApi = {
  /** Called by a form whenever its "has unsaved changes" state changes; `false` on unmount. */
  set: (key: string, dirty: boolean) => void;
  /** Is any form holding unsaved changes right now? */
  isDirty: () => boolean;
  /** Run `go` now if nothing is unsaved; otherwise ask first and run it only on "Leave without saving". */
  attempt: (go: () => void) => void;
};

export const LeaveGuard = createContext<LeaveGuardApi>({ set: () => {}, isDirty: () => false, attempt: (go) => go() });

/** Report this form's unsaved state to the guard (cleared when the form closes). */
export function useUnsavedChanges(key: string, dirty: boolean) {
  const g = useContext(LeaveGuard);
  useEffect(() => { g.set(key, dirty); }, [g, key, dirty]);
  useEffect(() => () => g.set(key, false), [g, key]);
}

/** Wrap a "leave this form" action so it asks first when there are unsaved changes. */
export function useLeave() {
  return useContext(LeaveGuard).attempt;
}
