import { createFileRoute } from "@tanstack/react-router";
import { Factory, HardHat, Mountain, ShoppingBag, Sprout, Warehouse } from "lucide-react";
import hero from "@/assets/truck_hero.png";
import { PageHero } from "@/components/site/PageHero";
import { CtaBand } from "@/components/site/CtaBand";
import { industries } from "@/lib/site";

export const Route = createFileRoute("/industries")({
  head: () => ({ meta: [{ title: "Industries | Chirex Logistics" }, { name: "description", content: "Agriculture, mining, construction, manufacturing, wholesale and retail transport." }, { property: "og:title", content: "Industries we serve" }, { property: "og:description", content: "Logistics across Zimbabwe's key sectors." }] }),
  component: Industries,
});

const icons = [Sprout, Mountain, HardHat, Factory, Warehouse, ShoppingBag];

function Industries() {
  return (
    <>
      <PageHero title="Industries We Serve" subtitle="Supporting businesses across a broad range of commercial and industrial sectors." image={hero} />
      <section className="mx-auto grid max-w-7xl gap-6 px-4 py-20 sm:grid-cols-2 lg:grid-cols-3">
        {industries.map((ind, i) => {
          const Icon = icons[i] ?? Factory;
          return (
            <div key={ind.title} className="group rounded-md bg-card p-8 text-center shadow-sm ring-1 ring-border transition-colors hover:bg-primary hover:text-primary-foreground">
              <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-brand-red text-brand-red-foreground"><Icon className="h-7 w-7" /></span>
              <h2 className="mt-5 text-lg font-bold uppercase">{ind.title}</h2>
              <p className="mt-2 text-sm opacity-80">{ind.body}</p>
            </div>
          );
        })}
      </section>
      <CtaBand />
    </>
  );
}
