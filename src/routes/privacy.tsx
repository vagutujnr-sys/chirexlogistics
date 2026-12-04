import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/site/LegalPage";
import { site } from "@/lib/site";

export const Route = createFileRoute("/privacy")({
  head: () => ({ meta: [{ title: "Privacy Policy | Chirex Logistics" }, { name: "description", content: "How Chirex Logistics handles your personal information." }, { property: "og:title", content: "Privacy Policy" }, { property: "og:description", content: "Chirex Logistics privacy policy." }] }),
  component: () => (
    <LegalPage title="Privacy Policy" sections={[
      { h: "Information we collect", p: "When you request a quote, contact us or use the customer portal we collect details such as your name, phone number, email address, company and shipment information." },
      { h: "How we use it", p: "We use your information to provide quotations, arrange and track transportation, communicate about deliveries, and improve our services. We do not sell your personal information." },
      { h: "Sharing", p: "We share information only where needed to deliver your shipment, such as with drivers, border authorities or customs agents, or where required by law." },
      { h: "Website analytics", p: "Our hosting provider may count basic visit statistics such as pages visited, time on page, page speed and errors. This uses no cookies and doesn't identify you. Our hosting provider sets one strictly necessary cookie that makes sure every page you load comes from the same version of the site; it holds no information about you and expires within 7 days." },
      { h: "Security & retention", p: "We take reasonable measures to protect your information and keep it only as long as necessary for business and legal purposes." },
      { h: "Your rights", p: `You may request access to, correction of or deletion of your personal information by contacting ${site.email}.` },
    ]} />
  ),
});
