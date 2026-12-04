import { Link } from "@tanstack/react-router";

export function CtaBand() {
  return (
    <section className="bg-primary">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 py-8 text-center sm:flex-row sm:text-left">
        <p className="font-display text-lg font-bold uppercase text-primary-foreground">Not sure which solution fits your business needs?</p>
        <Link to="/contact" className="rounded-full bg-brand-red px-6 py-3 font-display text-sm font-bold uppercase text-brand-red-foreground shadow hover:opacity-90">Contact Now</Link>
      </div>
    </section>
  );
}
