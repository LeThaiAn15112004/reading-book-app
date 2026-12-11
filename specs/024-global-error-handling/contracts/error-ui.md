# Contract — error UI

| Surface | When | Content | Actions |
|---|---|---|---|
| Toast (`AppToast`) | L2 userStarted, L4 feature failure, recoveries | one sentence + advice | ✕, ≤ 1 action; 6 s |
| InlineErrorBox | L1 panel / dialog / card / reading surface | icon, one sentence | Try again, Details |
| ErrorPage | L1 screen | title, 1–2 sentences | Try again (primary), Go back, Go to Library; Details |
| ErrorPage (phone) | same | content area, tab bar visible, stacked full-width | Android Back = Go back |
| StartupErrorPage | before App mounts / phone 3rd WebView death | title, advice | Try again |
| MinimalErrorFallback | error inside an error UI | plain text, no styling | Reload |
| Desktop dialog | Main fatal / 2nd renderer crash / unresponsive 10 s | tMain texts | Restart\|Quit, Reload\|Quit, Wait\|Reload |
| Phone "Recovering…" | WebView died (1st, 2nd within 2 min) | native overlay | — |

Accessibility: ErrorPage / InlineErrorBox / StartupErrorPage have `role="alert"`, focus moves to the primary action on
mount, buttons use the `focus-ring` utility; toasts use `role="status"`.

"Reopen the book" = navigate to `/reader/:bookId` of the book that was open (Reader places only).
Reader fallbacks show "Your latest change was saved" / "Your latest change could not be saved" after the flush.

Details: collapsed; code + local time + Copy. Never paths / user content. Theme tokens only.
