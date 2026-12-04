import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHero } from "@/components/site/PageHero";
import { PublicTrackingPanel } from "@/components/site/PublicTrackingPanel";

export const Route = createFileRoute("/track")({
  validateSearch: (search: Record<string, unknown>) => ({
    id: typeof search["id"] === "string" ? search["id"] : "",
  }),
  head: () => ({
    meta: [
      { title: "Track Your Goods | Chirex Logistics" },
      {
        name: "description",
        content:
          "Check your Chirex Logistics delivery progress with your tracking number. No sign-in required.",
      },
      { property: "og:title", content: "Track your goods" },
      { property: "og:description", content: "Follow your Chirex Logistics deliveries." },
    ],
  }),
  component: Track,
});

function Track() {
  const { id } = Route.useSearch();

  return (
    <>
      <PageHero
        title="Track Your Goods"
        subtitle="Enter your tracking number to check delivery progress. No sign-in is required."
      />
      <section className="mx-auto max-w-3xl space-y-5 px-4 py-12 md:py-16">
        <PublicTrackingPanel initialTrackingId={id} />
        <p className="text-center text-sm text-muted-foreground">
          Need to manage your account?{" "}
          <Link
            to="/management"
            className="font-semibold text-primary underline underline-offset-4"
          >
            Account access
          </Link>
        </p>
      </section>
    </>
  );
}
