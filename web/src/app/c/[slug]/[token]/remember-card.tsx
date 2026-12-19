"use client";

import { useEffect } from "react";

/** Opening the card link on a phone keeps the card there, so its next orders get stamps. */
export function RememberCard({ slug, token }: { slug: string; token: string }) {
  useEffect(() => {
    localStorage.setItem(`nidaa_card:${slug}`, token);
  }, [slug, token]);
  return null;
}
