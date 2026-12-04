import { createFileRoute } from "@tanstack/react-router";
import { Truck } from "lucide-react";
import hero from "@/assets/truck_hero.png";
import { PageHero } from "@/components/site/PageHero";
import { CtaBand } from "@/components/site/CtaBand";
import { services } from "@/lib/site";

export const Route = createFileRoute("/services")({
  head: () => ({ meta: [{ title: "Services | Chirex Logistics" }, { name: "description", content: "General freight, long-distance, heavy-duty, bulk, contract and cross-border transportation." }, { property: "og:title", content: "Chirex Logistics Services" }, { property: "og:description", content: "Road transportation and logistics solutions." }] }),
  component: Services,
});

function Services() {
  return (
    <>
      <PageHero title="Our Services" subtitle="Road transportation and logistics solutions for commercial, industrial and general freight." image={hero} />
      <section className="mx-auto grid max-w-7xl gap-6 px-4 py-20 md:grid-cols-2">
        {services.map((s, i) => (
          <article key={s.slug} id={s.slug} className="scroll-mt-28 rounded-md border border-border bg-card p-8 shadow-sm transition-shadow hover:shadow-md">
            <div className="flex items-center gap-4">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-sm bg-primary text-primary-foreground"><Truck className="h-6 w-6" /></span>
              <div><span className="text-xs font-bold text-brand-red">0{i + 1}</span><h2 className="text-lg font-bold uppercase text-primary">{s.title}</h2></div>
            </div>
            <p className="mt-4 text-muted-foreground">{s.body}</p>
          </article>
        ))}
      </section>
      <CtaBand />
    </>
  );
}
