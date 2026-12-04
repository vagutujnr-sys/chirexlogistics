import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import hero from "@/assets/truck_hero.png";
import fleetManagement from "@/assets/fleet-management-software-features.jpg";
import { PageHero, SectionTitle } from "@/components/site/PageHero";
import { CtaBand } from "@/components/site/CtaBand";

export const Route = createFileRoute("/fleet")({
  head: () => ({ meta: [{ title: "Fleet & Safety | Chirex Logistics" }, { name: "description", content: "Our truck fleet, fleet management priorities and safety commitments." }, { property: "og:title", content: "Chirex Logistics Fleet" }, { property: "og:description", content: "A dependable, well-maintained truck fleet." }] }),
  component: Fleet,
});

const priorities = ["Regular vehicle inspections and maintenance", "Responsible vehicle and driver management", "Vehicle selection matched to cargo requirements", "Fuel and route management", "Compliance with road transportation regulations", "Safe cargo loading and transportation practices", "Operational planning to minimise delays"];
const safety = ["Responsible driving and road safety", "Vehicle inspection and maintenance", "Appropriate cargo loading and securing", "Compliance with transportation regulations", "Responsible fuel consumption", "A safety-conscious working environment"];

function Fleet() {
  return (
    <>
      <PageHero title="Fleet & Safety" subtitle="A dependable fleet is essential to delivery schedules, cargo security and customer confidence." image={fleetManagement} />
      <section className="mx-auto grid max-w-7xl gap-12 px-4 py-20 lg:grid-cols-2">
        <img src={hero} alt="Chirex truck on the highway" className="h-full min-h-72 w-full rounded-md object-cover shadow-lg" />
        <div>
          <SectionTitle title="Fleet management priorities" center={false} />
          <ul className="mt-6 space-y-3">{priorities.map((p) => <li key={p} className="flex gap-3"><CheckCircle2 className="h-5 w-5 shrink-0 text-brand-red" />{p}</li>)}</ul>
          <p className="mt-6 rounded-md bg-secondary p-4 text-sm"><strong className="text-primary">Our commitment:</strong> every transportation assignment receives the attention, planning and professionalism it deserves.</p>
        </div>
      </section>
      <section className="bg-secondary">
        <div className="mx-auto max-w-7xl px-4 py-20">
          <SectionTitle title="Health, safety & environment" subtitle="We promote safe transportation practices that protect our employees, customers, cargo and communities." />
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {safety.map((s) => <div key={s} className="flex items-center gap-3 rounded-md bg-card p-5 shadow-sm"><ShieldCheck className="h-6 w-6 shrink-0 text-primary" />{s}</div>)}
          </div>
        </div>
      </section>
      <CtaBand />
    </>
  );
}
