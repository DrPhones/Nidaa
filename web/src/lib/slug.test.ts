import { describe, expect, it } from "vitest";
import { newEstablishmentSchema } from "@/server/establishments";
import { suggestSlug } from "./slug";

describe("suggestSlug", () => {
  it("turns a typed name into a valid menu link", () => {
    expect(suggestSlug("Ward Cafe")).toBe("ward-cafe");
    expect(suggestSlug("  Nour_Mahal  ")).toBe("nour-mahal");
    expect(suggestSlug("Café Ward 2")).toBe("cafe-ward-2");
    expect(suggestSlug("ward--cafe!!")).toBe("ward-cafe");
    expect(suggestSlug("-ward-")).toBe("ward");
    expect(suggestSlug("مقهى ١٢٣")).toBe("123");
  });

  it("gives nothing when no usable link is left", () => {
    expect(suggestSlug("مقهى ورد")).toBeNull();
    expect(suggestSlug("ab")).toBeNull();
    expect(suggestSlug("")).toBeNull();
  });

  it("only suggests links the server accepts", () => {
    for (const typed of ["Ward Cafe", "A".repeat(60) + " b", "x y z 1"]) {
      const slug = suggestSlug(typed);
      if (slug === null) continue;
      expect(newEstablishmentSchema.shape.slug.safeParse(slug).success).toBe(true);
    }
  });
});
