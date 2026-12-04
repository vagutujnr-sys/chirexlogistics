import hero from "@/assets/truck_hero.png";

export function PageHero({ title, subtitle, image = hero }: { title: string; subtitle?: string; image?: string }) {
  return (
    <section className="relative overflow-hidden">
      <img src={image} alt="" className="hero-background absolute inset-0 h-full w-full object-cover" />
      <div className="absolute inset-0 bg-linear-to-r from-navy-deep/90 to-navy-deep/50" />
      <div className="relative mx-auto max-w-7xl px-4 py-20 text-primary-foreground">
        <h1 className="text-3xl font-extrabold uppercase md:text-5xl">{title}</h1>
        {subtitle && <p className="mt-4 max-w-2xl opacity-90">{subtitle}</p>}
      </div>
    </section>
  );
}

export function SectionTitle({ title, subtitle, center = true }: { title: string; subtitle?: string; center?: boolean }) {
  return (
    <div className={center ? "mx-auto max-w-2xl text-center" : "max-w-2xl"}>
      <h2 className="text-2xl font-extrabold uppercase text-primary md:text-3xl">{title}</h2>
      {subtitle && <p className="mt-4 text-muted-foreground">{subtitle}</p>}
    </div>
  );
}
