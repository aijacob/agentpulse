import type { MetadataRoute } from "next";

/** Only the public landing and about pages may be indexed; dashboards and APIs never. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: ["/$", "/about"], disallow: ["/p/", "/api/", "/login", "/signup", "/invite/", "/onboarding", "/projects"] }],
  };
}
