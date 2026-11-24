# Urdu wording for native-speaker review (admin UX project, Nov 2026)

These Urdu texts need a native speaker to check them before they are relied on. Nothing on this list changes how money
is calculated; it is wording only. Keys are in `src/lib/admin-i18n.ts`.

## 1. Status and money terms that were NOT changed (need a decision)

The project instructions say not to publish an unverified translation for financial or status terms, so these stay
exactly as they were. Each one is a known problem from the audit.

| Key | Current Urdu | English | Problem | Suggestion to check |
| --- | --- | --- | --- | --- |
| `acFilterOverdue` | واجب الادا | Overdue | Means "payable / due", not "late". Staff can't tell late invoices from ones simply due. | تاخیر شدہ · مقررہ تاریخ گزر چکی |
| `acRemOverdue` | {date} سے واجب الادا | Overdue since {date} | Same word as above. | {date} سے تاخیر |
| `acFilterSoon` | اس ہفتے واجب | Due this week | Fine if `acFilterOverdue` changes; otherwise both read alike. | — |
| `agOlderBadge` | پرانی ادائیگی | Older payment | Now shown only on payments saved without choosing bills (no longer on ticket payments). Check the word still fits. | — |
| `agWeOweLabel` *(new)* | ہمارے ذمے باقی | We owe | New label replacing "Balance" on agencies. | — |
| `agWeOweAmount` *(new)* | ہمارے ذمے {amount} باقی | We owe {amount} | As above. | — |
| `tiPaidViaBooking` *(new)* | بکنگ انوائس کے ذریعے | Paid through booking invoices | New totals line on Tickets. | — |
| `tiTotalsExplain` *(new)* | فروخت = کسٹمر نے ادا کیا + ابھی باقی + بکنگ انوائس کے ذریعے۔ | Sales = customer paid + still owed + paid through booking invoices. | New explanation line. | — |

## 2. English wording changed, Urdu left as it was

The English was made clearer; the Urdu may now say something slightly different.

| Key | New English | Urdu (unchanged) |
| --- | --- | --- |
| `dbWaiting` | Enquiries to answer | see file |
| `dbFollowUp` | new or contacted | see file |
| `dbBookedMonth` | Invoices this month | see file |
| `dbBookedHint` | created this month | see file |

## 3. Plural forms added (grammar only)

The admin now picks singular or plural from the count (`{n|one|many}`), so "1 ٹکٹوں" no longer appears. Check the
singular forms: `todoDates` (گروپ / گروپس), `acAgCount` (ادائیگی / ادائیگیاں), `tiCardsBookings` (ٹکٹ / ٹکٹوں),
`tiDeleteCust`, `tiDeleteAgency` (ادائیگی / ادائیگیاں), `rpNoGroupNote` (بکنگ / بکنگز), `enqPeople`, `pbPeople`,
`pbTotalFor` (فرد / افراد).

## 4. New non-financial texts

Added with Urdu written for this project; please read them through: `uiPages`, `uiShowingRange`, `uiPrev`, `uiNext`,
`uiNotFoundRecord`, `uiBackToList`, `uiUndo`, `uiSavedShort`, `acCancelTitle`, `acCancelBody`, `acCancelYes`,
`acCancelKeep`, `acCancelledToast`, `acRestoredToast`, `acDueBeforeIssue`, `acSavedDueWarn`, `acPaySummaryN`,
`acCostsSummaryN`, `acDocsSummaryN`, `acNotFound`, `acRemindMenu`, `agNothingOwed`, `agPaymentsSummaryN`,
`tiTotalsMore`, `tiTotalsLess`, `tiBookingsCount`, `tiSaveChanges`, `tiFiltersN`, `enqStatusSaved`, `enqNoteSaved`,
`pbOpenInvoice`, `dbChartsSummary`.

## 5. Stored text that is English in both languages

Agency bill descriptions are written once when a quote is approved (for example "… · visa · 2 people") and are shown
as saved, so they appear in English in Urdu mode too. Translating stored records is outside this project.
