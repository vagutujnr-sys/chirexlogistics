import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, Eye, Target } from "lucide-react";
import aboutUsImage from "@/assets/aboutus.jpeg";
import { PageHero, SectionTitle } from "@/components/site/PageHero";
import { CtaBand } from "@/components/site/CtaBand";
import { values } from "@/lib/site";

export const Route = createFileRoute("/about")({
  head: () => ({ meta: [{ title: "About Us | Chirex Logistics" }, { name: "description", content: "Who we are, our vision, mission and core values." }, { property: "og:title", content: "About Chirex Logistics" }, { property: "og:description", content: "A trusted Zimbabwean logistics partner." }] }),
  component: About,
});

const why = ["A dedicated transportation partner", "Truck-based transportation capacity", "Flexible service arrangements", "Business-focused solutions", "Commitment to professionalism", "Zimbabwean presence, regional reach"];
const commit = ["Understanding our customers' transportation needs", "Clear communication throughout assignments", "Treating cargo with care and responsibility", "Maintaining professional relationships", "Working towards dependable delivery schedules", "Continuously improving our service delivery"];

function About() {
  return (
    <>
      <PageHero title="About Us" subtitle="Moving business. Connecting opportunities. Delivering reliability." />
      <section className="mx-auto grid max-w-7xl gap-12 px-4 py-20 lg:grid-cols-2">
        <div>
          <SectionTitle title="Who we are" center={false} />
          <p className="mt-6 text-muted-foreground">Chirex Logistics is a Zimbabwe-based logistics and transportation company committed to providing dependable, efficient and professional transport solutions to businesses, organisations and individuals.</p>
          <p className="mt-4 text-muted-foreground">With a focus on road transportation, freight movement and logistics management, we support the movement of goods across different industries and geographical locations, helping keep businesses moving, supply chains operating and commerce progressing.</p>
          <p className="mt-4 text-muted-foreground">Our approach is built around reliability, operational efficiency, safety and customer satisfaction. We aim to be the trusted logistics partner for businesses in Zimbabwe and the wider Southern African region.</p>
        </div>
        <img src={aboutUsImage} alt="Chirex Logistics trucks parked outside the company headquarters" className="h-full min-h-72 w-full rounded-md object-cover shadow-lg" />
      </section>
      <section className="bg-secondary">
        <div className="mx-auto grid max-w-7xl gap-6 px-4 py-16 md:grid-cols-2">
          <div className="rounded-md bg-card p-8 shadow-sm"><Eye className="h-8 w-8 text-brand-red" /><h3 className="mt-4 text-xl font-bold uppercase text-primary">Our Vision</h3><p className="mt-3 text-muted-foreground">To become a recognised and trusted logistics and transportation company in Zimbabwe and Southern Africa, distinguished by operational excellence, reliable service delivery and long-term business partnerships.</p></div>
          <div className="rounded-md bg-card p-8 shadow-sm"><Target className="h-8 w-8 text-brand-red" /><h3 className="mt-4 text-xl font-bold uppercase text-primary">Our Mission</h3><p className="mt-3 text-muted-foreground">To deliver dependable, efficient and cost-effective logistics solutions through professional transportation services, responsible fleet management and a customer-focused approach.</p></div>
        </div>
      </section>
      <section className="mx-auto max-w-7xl px-4 py-20">
        <SectionTitle title="Our core values" />
        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {values.map((v) => <div key={v.title} className="border-l-4 border-brand-red bg-card p-6 shadow-sm"><h3 className="font-bold uppercase text-primary">{v.title}</h3><p className="mt-2 text-sm text-muted-foreground">{v.body}</p></div>)}
        </div>
      </section>
      <section className="bg-secondary">
        <div className="mx-auto grid max-w-7xl gap-12 px-4 py-20 lg:grid-cols-2">
          <div><SectionTitle title="Why choose us" center={false} /><ul className="mt-6 space-y-3">{why.map((w) => <li key={w} className="flex gap-3"><CheckCircle2 className="h-5 w-5 shrink-0 text-brand-red" />{w}</li>)}</ul></div>
          <div><SectionTitle title="Our commitment" center={false} /><ul className="mt-6 space-y-3">{commit.map((w) => <li key={w} className="flex gap-3"><CheckCircle2 className="h-5 w-5 shrink-0 text-brand-red" />{w}</li>)}</ul></div>
        </div>
      </section>
      <CtaBand />
    </>
  );
}
