"use client";

import type Link from "next/link";
import type { ComponentProps } from "react";
import { SubsiteLink } from "@/lib/subsite";
import { VRF_SITE } from "@/lib/vrfbricks/seo";

/** A next/link for VRF Bricks hrefs written clean ("/bricks/"). See lib/subsite. */
export default function VRFLink(props: ComponentProps<typeof Link>) {
  return <SubsiteLink site={VRF_SITE} {...props} />;
}
