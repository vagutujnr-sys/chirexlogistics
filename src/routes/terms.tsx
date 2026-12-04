import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/site/LegalPage";
import { site } from "@/lib/site";

export const Route = createFileRoute("/terms")({
  head: () => ({ meta: [{ title: "Terms & Conditions | Chirex Logistics" }, { name: "description", content: "Terms and conditions of carriage and website use." }, { property: "og:title", content: "Terms & Conditions" }, { property: "og:description", content: "Chirex Logistics terms." }] }),
  component: () => (
    <LegalPage title="Terms & Conditions" sections={[
      { h: "1. Introduction", p: "These terms govern the use of the Chirex Logistics website, customer portal and transportation services. By booking a service or using this website you agree to these terms." },
      { h: "2. Quotations & Bookings", p: "Quotations are based on information provided by the customer, including cargo type, weight, dimensions, collection and delivery points. Quotes may be revised if the actual cargo or requirements differ." },
      { h: "3. Customer Obligations", p: "Customers must accurately describe cargo, ensure goods are properly packaged, and provide all documentation, permits and customs paperwork required for lawful transportation." },
      { h: "4. Prohibited Goods", p: "We do not transport illegal, undeclared hazardous or otherwise restricted goods unless agreed in writing and permitted by applicable law." },
      { h: "5. Delivery Times", p: "Delivery schedules are estimates. We work towards dependable timelines but are not liable for delays caused by road conditions, border processes, weather, or other events beyond our reasonable control." },
      { h: "6. Liability & Insurance", p: "Our liability for loss or damage is limited as set out in the applicable transport agreement. Customers are encouraged to arrange suitable cargo insurance." },
      { h: "7. Payment", p: "Payment terms are as stated on the quotation or invoice. Late payments may attract charges and suspension of services." },
      { h: "8. Governing Law", p: "These terms are governed by the laws of Zimbabwe." },
      { h: "9. Contact", p: `Questions about these terms can be sent to ${site.email} or ${site.phone}.` },
    ]} />
  ),
});
