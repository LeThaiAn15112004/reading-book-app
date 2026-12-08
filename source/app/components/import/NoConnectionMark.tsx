/** Spec 021: the "needs an internet connection" icon shown beside "Waiting for connection" (never colour alone). */
export function NoConnectionMark({ className = 'size-3.5 shrink-0' }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className={className} aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.17-2.83M19 13a10 10 0 0 0-2.4-1.73M2 9.5a15 15 0 0 1 4.2-2.73M22 9.5A15 15 0 0 0 10.7 5.06M12 20h.01"
      />
    </svg>
  )
}
