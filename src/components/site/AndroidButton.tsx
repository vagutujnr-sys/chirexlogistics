import { site } from "@/lib/site";

export function AndroidButton({ className = "" }: { className?: string }) {
  return (
    <a href={site.androidUrl} className={`inline-flex items-center gap-3 rounded-full bg-foreground px-4 py-2 text-background transition-opacity hover:opacity-90 ${className}`}>
      <svg viewBox="0 0 24 24" className="h-6 w-6 fill-current" aria-hidden>
        <path d="M3.6 2.3 13.3 12l-9.7 9.7c-.4-.2-.6-.6-.6-1.1V3.4c0-.5.2-.9.6-1.1Zm10.7 10.7 2.6 2.6-11 6.3 8.4-8.9Zm3.6-3.6 3 1.7c.8.5.8 1.3 0 1.8l-3 1.7-2.8-2.6 2.8-2.6ZM5.9 2.1l11 6.3-2.6 2.6-8.4-8.9Z" />
      </svg>
      <span className="text-left leading-tight"><span className="block text-[10px] uppercase">Get it on</span><span className="block text-sm font-semibold">Android App</span></span>
    </a>
  );
}
