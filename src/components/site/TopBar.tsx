import { Link } from "@tanstack/react-router";
import { Mail, Phone } from "lucide-react";
import { site } from "@/lib/site";
import { SocialIcons } from "./Social";

export function TopBar() {
  return (
    <div className="bg-navy-deep text-xs text-primary-foreground">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-2 sm:flex-row">
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1">
          <a href={site.phoneHref} className="flex items-center gap-1.5 hover:text-brand-red"><Phone className="h-3.5 w-3.5" />{site.phone}</a>
          <a href={`mailto:${site.email}`} className="flex items-center gap-1.5 hover:text-brand-red"><Mail className="h-3.5 w-3.5" />{site.email}</a>
        </div>
        <div className="flex items-center gap-5">
          <Link to="/terms" className="hover:underline">Terms & Conditions</Link>
          <Link to="/privacy" className="hover:underline">Privacy Policy</Link>
          <SocialIcons />
        </div>
      </div>
    </div>
  );
}
