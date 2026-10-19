"use client";

import { useMemo } from "react";
import useSWR from "swr";
import LabList from "@/components/lab/LabList";
import {
  LAB_ENTRIES_KEY,
  fetchLabEntries,
  normalizeLabEntry,
  type ApiLabEntry,
} from "@/lib/api/content";
import type { LabMeta } from "@/lib/content/lab";
import { sortLabEntries } from "@/lib/content/sort";

interface Props {
  staticEntries: LabMeta[];
}

const fetcher = () => fetchLabEntries();

/**
 * Wraps LabList with SWR so newly added lab entries (from the admin API)
 * appear without a site rebuild.
 */
export default function LabSectionDynamic({ staticEntries }: Props) {
  const { data: apiEntries } = useSWR<ApiLabEntry[]>(LAB_ENTRIES_KEY, fetcher, {
    fallbackData: undefined,
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  });

  // Built entries are the baseline; a live copy overrides by slug and adds
  // entries written since — never replaces the list outright, so an API that
  // is behind (or empty) can't hide an MDX entry.
  const entries: LabMeta[] = useMemo(() => {
    if (!apiEntries?.length) return staticEntries;
    const merged = new Map(staticEntries.map((e) => [e.slug, e]));
    for (const e of apiEntries) merged.set(e.slug, normalizeLabEntry(e));
    return sortLabEntries([...merged.values()]);
  }, [staticEntries, apiEntries]);

  return <LabList entries={entries} />;
}
