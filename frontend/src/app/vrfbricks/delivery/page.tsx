import VRFDeliveryPage from "@/components/vrfbricks/VRFDeliveryPage";
import VRFJsonLd from "@/components/vrfbricks/VRFJsonLd";
import { vrfMetadata, breadcrumbLd, faqLdFor } from "@/lib/vrfbricks/seo";
import { confirmed, fmtHours } from "@/data/vrfbricks/business";

// "Nellore District" names a delivery area, so it waits for the owner to confirm it.
const districtWide = confirmed("districtWideDelivery");

export const metadata = vrfMetadata({
  path: "/vrfbricks/delivery",
  title: `Brick Delivery in Kavali${districtWide ? " and Nellore District" : ""}`,
  description: `Fly ash brick delivery from our yard in Kavali, usually within one to two days. About 400 or 500 bricks per truck load depending on size. Self pick-up welcome, ${fmtHours("en", "to")} daily.`,
  keywords: [
    "brick delivery Kavali", ...(districtWide ? ["brick delivery Nellore"] : []), "bricks per truck load",
    "fly ash brick delivery", ...(districtWide ? ["brick transport Nellore district"] : []),
  ],
});

export default function Page() {
  return (
    <>
      <VRFJsonLd data={[breadcrumbLd("/delivery", "Delivery"), faqLdFor("delivery") ?? {}]} />
      <VRFDeliveryPage />
    </>
  );
}
