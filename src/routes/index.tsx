import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Boxes, Building2, Globe2, Route as RouteIcon, ShieldCheck, Truck, Weight, FileSignature } from "lucide-react";
import hero from "@/assets/truck_hero.png";
import fleetBackground from "@/assets/fleet.jpg";
import { SectionTitle } from "@/components/site/PageHero";
import { CtaBand } from "@/components/site/CtaBand";
import { AndroidButton } from "@/components/site/AndroidButton";
import { PublicTrackingPanel } from "@/components/site/PublicTrackingPanel";
import { steps } from "@/lib/site";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Chirex Logistics | Trusted Road Freight in Zimbabwe" },
      { name: "description", content: "Reliable general freight, long-distance, heavy-duty, bulk and cross-border trucking from Zimbabwe across Southern Africa." },
      { property: "og:title", content: "Chirex Logistics | Trusted Road Freight in Zimbabwe" },
      { property: "og:description", content: "Moving business. Connecting opportunities. Delivering reliability." },
    ],
  }),
  component: Index,
});

const tiles = [
  { icon: Truck, label: "General Freight" },
  { icon: RouteIcon, label: "Long Distance" },
  { icon: Weight, label: "Heavy-Duty" },
  { icon: Boxes, label: "Bulk Cargo" },
  { icon: FileSignature, label: "Contract" },
  { icon: Globe2, label: "Cross-Border" },
];

function Index() {
  return (
    <>
      <section className="relative overflow-hidden">
        <img src={hero} alt="Chirex truck on the highway" className="hero-background absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-linear-to-r from-background via-background/80 to-transparent" />
        <div className="hero-content relative mx-auto max-w-7xl px-4 pb-24 pt-32 md:pb-28 md:pt-44">
          <p className="font-display text-sm font-bold uppercase tracking-[0.2em] text-brand-red">Driving Africa Forward</p>
          <h1 className="mt-3 max-w-xl text-4xl font-extrabold uppercase leading-tight text-primary md:text-6xl">The company <span className="text-brand-red">you can trust</span></h1>
          <p className="mt-5 max-w-lg text-lg text-foreground/80">Moving business. Connecting opportunities. Delivering reliability. Dependable road transportation across Zimbabwe and Southern Africa.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/contact" className="inline-flex items-center gap-2 rounded-full bg-brand-red px-6 py-3 font-display text-sm font-bold uppercase text-brand-red-foreground shadow-md hover:opacity-90">Get a Quote <ArrowRight className="h-4 w-4" /></Link>
            <Link to="/services" className="rounded-full border-2 border-primary px-6 py-3 font-display text-sm font-bold uppercase text-primary hover:bg-primary hover:text-primary-foreground">Our Services</Link>
          </div>
          <div className="mt-10 max-w-xl rounded-2xl bg-background/85 p-2 shadow-lg backdrop-blur">
            <PublicTrackingPanel />
          </div>
        </div>
      </section>

      <section className="grid lg:grid-cols-2">
        <div className="bg-card px-6 py-14 md:px-12">
          <h2 className="text-2xl font-extrabold uppercase text-primary">Welcome to Chirex Logistics</h2>
          <p className="mt-5 text-muted-foreground">Chirex Logistics is a Zimbabwe-based logistics and transportation company committed to providing dependable, efficient and professional transport solutions to businesses, organisations and individuals.</p>
          <p className="mt-4 text-muted-foreground">Transportation is more than moving cargo. It is about protecting your goods, respecting delivery schedules, maintaining communication and building relationships founded on trust.</p>
          <Link to="/about" className="mt-7 inline-block rounded-full bg-primary px-6 py-3 font-display text-xs font-bold uppercase text-primary-foreground hover:bg-brand-red">Read More</Link>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3">
          {tiles.map((t, i) => (
            <Link key={t.label} to="/services" className={`group flex flex-col items-center justify-center gap-3 p-8 text-center text-primary-foreground transition-colors hover:bg-brand-red ${i % 2 ? "bg-primary" : "bg-navy-deep"}`}>
              <span className="grid h-16 w-16 place-items-center rounded-full border-2 border-primary-foreground/70"><t.icon className="h-7 w-7" /></span>
              <span className="font-display text-xs font-bold uppercase tracking-wider">{t.label}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="relative">
        <img src={fleetBackground} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
        <div className="absolute inset-0 bg-navy-deep/75" />
        <div className="relative mx-auto max-w-3xl px-4 py-24 text-center text-primary-foreground">
          <h2 className="text-2xl font-extrabold uppercase md:text-3xl">Making transportation fast and safe</h2>
          <p className="mt-6 opacity-90">Our truck fleet is the foundation of our operations. Regular inspections, responsible driver management, smart route planning and safe loading practices keep every assignment on schedule and every load secure.</p>
          <Link to="/fleet" className="mt-8 inline-block rounded-full bg-brand-red px-6 py-3 font-display text-xs font-bold uppercase text-brand-red-foreground">Our Fleet</Link>
        </div>
      </section>

      <CtaBand />

      <section className="grid lg:grid-cols-2">
        <div className="bg-secondary px-6 py-14 md:px-12">
          {[{ icon: Truck, t: "Trucking & Freight Services" }, { icon: Building2, t: "Commercial & Industrial Logistics" }, { icon: ShieldCheck, t: "Safe, Compliant Operations" }].map((x) => (
            <div key={x.t} className="mb-6 flex items-center gap-4 last:mb-0">
              <span className="grid h-14 w-14 shrink-0 place-items-center rounded-sm bg-brand-red text-brand-red-foreground"><x.icon className="h-6 w-6" /></span>
              <span className="font-display text-lg font-bold uppercase text-primary">{x.t}</span>
            </div>
          ))}
        </div>
        <img src={hero} alt="Chirex truck on the highway" className="h-full min-h-72 w-full object-cover" loading="lazy" />
      </section>

      <section className="mx-auto max-w-7xl px-4 py-20">
        <SectionTitle title="How we work" subtitle="Planning, coordination and accountability at every stage of your delivery." />
        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
          {steps.map((s) => (
            <div key={s.n} className="rounded-md border border-border bg-card p-6 shadow-sm">
              <span className="font-display text-3xl font-extrabold text-brand-red">{s.n}</span>
              <h3 className="mt-2 font-bold text-primary">{s.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-secondary">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-6 px-4 py-12 md:flex-row">
          <div>
            <h2 className="text-2xl font-extrabold uppercase text-primary">Track your goods anytime</h2>
            <p className="mt-2 text-muted-foreground">Sign in to your customer portal or get our Android app to follow every delivery.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link to="/track" search={{ id: "" }} className="rounded-full bg-primary px-6 py-3 font-display text-xs font-bold uppercase text-primary-foreground hover:bg-brand-red">Track a Delivery</Link>
            <AndroidButton />
          </div>
        </div>
      </section>
    </>
  );
}
