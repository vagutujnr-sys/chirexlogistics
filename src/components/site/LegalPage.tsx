import { PageHero } from "./PageHero";

export function LegalPage({ title, sections }: { title: string; sections: { h: string; p: string }[] }) {
  return (
    <>
      <PageHero title={title} subtitle="Last updated: December 2026" />
      <article className="mx-auto max-w-3xl space-y-8 px-4 py-16">
        {sections.map((s) => <section key={s.h}><h2 className="text-lg font-bold uppercase text-primary">{s.h}</h2><p className="mt-2 leading-relaxed text-muted-foreground">{s.p}</p></section>)}
      </article>
    </>
  );
}
