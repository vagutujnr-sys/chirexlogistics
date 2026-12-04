import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import { toast } from "sonner";
import { PageHero } from "@/components/site/PageHero";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { services, site } from "@/lib/site";

export const Route = createFileRoute("/contact")({
  head: () => ({ meta: [{ title: "Contact Us | Chirex Logistics" }, { name: "description", content: "Request a quote or get in touch with Chirex Logistics." }, { property: "og:title", content: "Contact Chirex Logistics" }, { property: "og:description", content: "Request a transport quote today." }] }),
  component: Contact,
});

function Contact() {
  const [service, setService] = useState<string>(services[0].title);
  return (
    <>
      <PageHero title="Contact Us" subtitle="Tell us about your cargo and we'll get back to you with a quote." />
      <section className="mx-auto grid max-w-7xl gap-10 px-4 py-20 lg:grid-cols-[1fr_1.4fr]">
        <div className="space-y-4">
          {[
            { icon: Phone, t: "Call us", v: site.phone, href: site.phoneHref },
            { icon: MessageCircle, t: "WhatsApp", v: site.phone, href: site.whatsapp },
            { icon: Mail, t: "Email", v: site.email, href: `mailto:${site.email}` },
            { icon: MapPin, t: "Headquarters", v: site.location, href: undefined },
          ].map((c) => (
            <a key={c.t} href={c.href} className="flex items-center gap-4 rounded-md bg-card p-5 shadow-sm ring-1 ring-border hover:ring-primary">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-sm bg-primary text-primary-foreground"><c.icon className="h-5 w-5" /></span>
              <span><span className="block text-xs font-bold uppercase text-brand-red">{c.t}</span><span className="font-semibold text-primary">{c.v}</span></span>
            </a>
          ))}
        </div>
        <form className="rounded-md bg-card p-8 shadow-md ring-1 ring-border"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const body = `Name: ${f.get("name")}\nPhone: ${f.get("phone")}\nService: ${service}\nFrom: ${f.get("from")}\nTo: ${f.get("to")}\n\n${f.get("message")}`;
            window.location.href = `mailto:${site.email}?subject=${encodeURIComponent("Quote request")}&body=${encodeURIComponent(body)}`;
            toast.success("Thanks! Your email app is opening so you can send your request.");
            e.currentTarget.reset();
          }}>
          <h2 className="text-xl font-extrabold uppercase text-primary">Request a quote</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="name">Full name</Label><Input id="name" name="name" required /></div>
            <div className="space-y-1.5"><Label htmlFor="phone">Phone</Label><Input id="phone" name="phone" type="tel" required /></div>
            <div className="space-y-1.5"><Label htmlFor="from">Collection point</Label><Input id="from" name="from" /></div>
            <div className="space-y-1.5"><Label htmlFor="to">Destination</Label><Input id="to" name="to" /></div>
            <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="service">Service</Label>
              <select id="service" value={service} onChange={(e) => setService(e.target.value)} className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm">
                {services.map((s) => <option key={s.slug}>{s.title}</option>)}
              </select></div>
            <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="message">Cargo details</Label><Textarea id="message" name="message" rows={5} placeholder="Type of cargo, weight, preferred dates..." /></div>
          </div>
          <button className="mt-6 rounded-sm bg-brand-red px-8 py-3 font-display text-sm font-bold uppercase text-brand-red-foreground hover:opacity-90">Send Request</button>
        </form>
      </section>
    </>
  );
}
