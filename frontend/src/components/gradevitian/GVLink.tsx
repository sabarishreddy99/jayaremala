"use client";

import type Link from "next/link";
import type { ComponentProps } from "react";
import { SubsiteLink } from "@/lib/subsite";
import { GV_SITE } from "@/lib/gradevitian/seo";

/** A next/link for gradeVITian hrefs written clean ("/gpa"). See lib/subsite. */
export default function GVLink(props: ComponentProps<typeof Link>) {
  return <SubsiteLink site={GV_SITE} {...props} />;
}
