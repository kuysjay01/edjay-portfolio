import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sitemapPath = path.join(repositoryRoot, "sitemap.xml");
const configPath = path.join(repositoryRoot, "assets", "supabase-config.js");
const siteUrl = "https://kuysjay01.github.io/edjay-portfolio";
const sitemapUrlPattern = /<url>[\s\S]*?<\/url>/g;

const [sitemap, configSource] = await Promise.all([
  readFile(sitemapPath, "utf8"),
  readFile(configPath, "utf8")
]);
const projectUrl = configSource.match(/\burl:\s*"([^"]+)"/)?.[1];
const publishableKey = configSource.match(/\bpublishableKey:\s*"([^"]+)"/)?.[1];
if (!projectUrl || !publishableKey) {
  throw new Error("The Supabase project URL or publishable key is missing from the public config.");
}

const endpoint = new URL("/rest/v1/family_profiles", projectUrl);
endpoint.search = new URLSearchParams({
  select: "slug,updated_at",
  role: "eq.member",
  account_status: "eq.active",
  order: "slug.asc"
});
const response = await fetch(endpoint, {
  headers: { apikey: publishableKey, Accept: "application/json" }
});
if (!response.ok) {
  throw new Error(`Could not fetch active member profiles for the sitemap (HTTP ${response.status}).`);
}
const profiles = await response.json();
if (!Array.isArray(profiles) || profiles.some((profile) =>
  typeof profile.slug !== "string" || typeof profile.updated_at !== "string"
)) {
  throw new Error("Supabase returned an invalid active member list for the sitemap.");
}

const staticEntries = [...sitemap.matchAll(sitemapUrlPattern)]
  .map(([entry]) => entry)
  .filter((entry) => !entry.includes("/auth/profile.html?slug="));
if (!sitemap.includes("<urlset") || !sitemap.includes("</urlset>")) {
  throw new Error("The existing sitemap.xml is malformed.");
}

const memberEntries = profiles.map((profile) => {
  const lastModified = new Date(profile.updated_at);
  if (Number.isNaN(lastModified.getTime())) {
    throw new Error(`Invalid updated_at value for profile ${profile.slug}.`);
  }
  return [
    "  <url>",
    `    <loc>${siteUrl}/auth/profile.html?slug=${encodeURIComponent(profile.slug)}</loc>`,
    `    <lastmod>${lastModified.toISOString().slice(0, 10)}</lastmod>`,
    "    <changefreq>monthly</changefreq>",
    "    <priority>0.8</priority>",
    "  </url>"
  ].join("\n");
});

const opening = sitemap.slice(0, sitemap.indexOf("<url>"));
const output = `${opening}${[...staticEntries, ...memberEntries].join("\n")}\n</urlset>\n`;
await writeFile(sitemapPath, output, "utf8");
console.log(`Generated sitemap with ${profiles.length} active member profile${profiles.length === 1 ? "" : "s"}.`);
