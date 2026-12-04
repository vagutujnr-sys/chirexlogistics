import { Link } from "@tanstack/react-router";
import { Mail, MapPin, Phone } from "lucide-react";
import { services, site } from "@/lib/site";
import { nav } from "./Header";
import { SocialIcons } from "./Social";
import { AndroidButton } from "./AndroidButton";

export function Footer() {
  return (
    <footer className="bg-navy-deep text-primary-foreground">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <h3 className="text-lg font-bold">Chirex Logistics</h3>
          <p className="mt-3 text-sm opacity-80">Dependable road transportation and logistics solutions from Zimbabwe to Southern Africa. Driving Africa Forward.</p>
          <p className="mt-5 text-sm font-semibold">Track on the go</p>
          <AndroidButton className="mt-2 bg-background text-foreground" />
        </div>
        <div>
          <h4 className="font-bold uppercase tracking-wide">Quick Links</h4>
          <ul className="mt-4 space-y-2 text-sm opacity-80">
            {nav.map((n) => <li key={n.to}><Link to={n.to} className="hover:text-brand-red">{n.label}</Link></li>)}
            <li><Link to="/track" search={{ id: "" }} className="hover:text-brand-red">Track Goods</Link></li>
          </ul>
        </div>
        <div>
          <h4 className="font-bold uppercase tracking-wide">Services</h4>
          <ul className="mt-4 space-y-2 text-sm opacity-80">
            {services.slice(0, 6).map((s) => <li key={s.slug}><Link to="/services" hash={s.slug} className="hover:text-brand-red">{s.title}</Link></li>)}
          </ul>
        </div>
        <div>
          <h4 className="font-bold uppercase tracking-wide">Contacts</h4>
          <ul className="mt-4 space-y-3 text-sm opacity-90">
            <li className="flex gap-2"><MapPin className="h-4 w-4 shrink-0" />{site.location}</li>
            <li><a href={site.phoneHref} className="flex gap-2 hover:text-brand-red"><Phone className="h-4 w-4 shrink-0" />{site.phone}</a></li>
            <li><a href={`mailto:${site.email}`} className="flex gap-2 hover:text-brand-red"><Mail className="h-4 w-4 shrink-0" />{site.email}</a></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-primary-foreground/10">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-4 text-xs opacity-80 sm:flex-row">
          <p>© {new Date().getFullYear()} Chirex Logistics. All rights reserved.</p>
          <div className="flex items-center gap-4"><Link to="/terms">Terms</Link><Link to="/privacy">Privacy</Link><SocialIcons /></div>
        </div>
      </div>
    </footer>
  );
}
