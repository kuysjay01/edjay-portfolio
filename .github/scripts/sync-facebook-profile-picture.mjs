import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

const accessToken = process.env.FACEBOOK_ACCESS_TOKEN;
if (!accessToken) {
  throw new Error("FACEBOOK_ACCESS_TOKEN is required to sync the Facebook profile picture.");
}

const repositoryRoot = process.cwd();
const currentPhotoPath = path.join(repositoryRoot, "assets", "profile-photo.jpg");
const pagePath = path.join(repositoryRoot, "index.html");
const sitemapPath = path.join(repositoryRoot, "sitemap.xml");
const siteBase = "https://kuysjay01.github.io/edjay-portfolio/";
const maximumImageBytes = 15 * 1024 * 1024;

function replaceRequired(content, pattern, replacement, description, expectedMatches = 1) {
  const matches = pattern.global
    ? Array.from(content.matchAll(pattern)).length
    : Number(pattern.test(content));
  if (matches !== expectedMatches) {
    throw new Error(`Expected ${expectedMatches} ${description} match(es), found ${matches}.`);
  }
  return content.replace(pattern, replacement);
}

function assertTrustedFacebookUrl(value) {
  const url = new URL(value);
  const trustedHost = url.protocol === "https:"
    && (url.hostname.endsWith(".fbcdn.net")
      || url.hostname.endsWith(".fbsbx.com")
      || url.hostname === "facebook.com"
      || url.hostname.endsWith(".facebook.com"));

  if (!trustedHost) {
    throw new Error("Facebook returned an unexpected profile picture URL.");
  }

  return url;
}

async function fetchWithTimeout(url, options = {}) {
  try {
    return await fetch(url, { ...options, signal: AbortSignal.timeout(30_000) });
  } catch (error) {
    if (error.name === "TimeoutError") {
      throw new Error("Facebook picture request timed out.");
    }
    throw new Error(`Facebook picture request failed (${error.name ?? "network error"}).`);
  }
}

async function getFacebookPictureUrl() {
  const endpoint = new URL("https://graph.facebook.com/v27.0/me/picture");
  endpoint.searchParams.set("redirect", "false");
  endpoint.searchParams.set("type", "large");
  endpoint.searchParams.set("width", "1200");
  endpoint.searchParams.set("height", "1200");
  endpoint.searchParams.set("access_token", accessToken);

  const response = await fetchWithTimeout(endpoint, {
    headers: { Accept: "application/json" },
  });
  let payload;

  try {
    payload = await response.json();
  } catch {
    throw new Error(`Facebook Graph API returned invalid JSON (HTTP ${response.status}).`);
  }

  if (!response.ok || payload.error) {
    const message = payload.error?.message
      ?.replaceAll(accessToken, "[redacted]")
      ?? `HTTP ${response.status}`;
    throw new Error(`Facebook Graph API request failed: ${message}`);
  }

  if (payload.data?.is_silhouette || !payload.data?.url) {
    throw new Error("Facebook did not provide a non-silhouette profile picture.");
  }

  return assertTrustedFacebookUrl(payload.data.url);
}

async function downloadPicture(url) {
  const response = await fetchWithTimeout(url, {
    headers: { Accept: "image/jpeg" },
  });
  assertTrustedFacebookUrl(response.url);
  if (!response.ok) {
    throw new Error(`Facebook profile picture download failed (HTTP ${response.status}).`);
  }

  const contentType = response.headers.get("content-type")?.split(";")[0].trim();
  if (contentType !== "image/jpeg") {
    throw new Error(`Expected a JPEG profile picture; Facebook returned ${contentType ?? "an unknown content type"}.`);
  }

  if (!response.body) {
    throw new Error("Facebook returned an empty profile picture response.");
  }
  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    totalBytes += value.length;
    if (totalBytes > maximumImageBytes) {
      await reader.cancel();
      throw new Error("Facebook profile picture exceeds the 15 MB safety limit.");
    }
    chunks.push(Buffer.from(value));
  }
  reader.releaseLock();

  const image = Buffer.concat(chunks, totalBytes);
  if (image.length < 3 || image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) {
    throw new Error("Facebook profile picture response is not a valid JPEG.");
  }

  let offset = 2;
  let dimensions;
  const startOfFrameMarkers = new Set([
    0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
  ]);
  while (offset + 3 < image.length) {
    if (image[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = image[offset + 1];
    offset += 2;
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      continue;
    }
    const segmentLength = image.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > image.length) {
      throw new Error("Facebook returned a malformed JPEG profile picture.");
    }
    if (startOfFrameMarkers.has(marker)) {
      dimensions = {
        height: image.readUInt16BE(offset + 3),
        width: image.readUInt16BE(offset + 5),
      };
      break;
    }
    offset += segmentLength;
  }
  if (!dimensions?.width || !dimensions?.height) {
    throw new Error("Could not read the Facebook profile picture dimensions.");
  }

  return { image, dimensions };
}

const pictureUrl = await getFacebookPictureUrl();
const { image, dimensions } = await downloadPicture(pictureUrl);
const digest = createHash("sha256").update(image).digest("hex");
let currentImage;

try {
  currentImage = await readFile(currentPhotoPath);
} catch (error) {
  if (error.code !== "ENOENT") {
    throw error;
  }
}

if (currentImage && createHash("sha256").update(currentImage).digest("hex") === digest) {
  console.log("The Facebook profile picture has not changed.");
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT, "changed=false\n");
  }
  process.exit(0);
}

const archiveDirectory = path.join(repositoryRoot, "Pictures");
await mkdir(archiveDirectory, { recursive: true });

async function archiveImage(bytes, hash, date) {
  const filename = `Edjay-Galaw-Tiana-profile-${date}-${hash.slice(0, 12)}.jpg`;
  const archivePath = path.join(archiveDirectory, filename);
  try {
    await writeFile(archivePath, bytes, { flag: "wx" });
    console.log(`Archived profile picture as Pictures/${filename}`);
  } catch (error) {
    if (error.code !== "EEXIST") {
      throw error;
    }
  }
}

const today = new Date().toISOString().slice(0, 10);
const version = `?sha256=${digest}`;
const absoluteImageUrl = `${siteBase}assets/profile-photo.jpg${version}`;
const relativeImageUrl = `assets/profile-photo.jpg${version}`;
let page = await readFile(pagePath, "utf8");
page = replaceRequired(
  page,
  /https:\/\/kuysjay01\.github\.io\/edjay-portfolio\/assets\/profile-photo\.jpg(?:\?[^"'\s<]*)?/g,
  absoluteImageUrl,
  "absolute profile image URL",
  5,
);
page = replaceRequired(
  page,
  /(<img\s+src=")assets\/profile-photo\.jpg(?:\?[^"]*)?(")/,
  `$1${relativeImageUrl}$2`,
  "profile image element",
);
page = replaceRequired(
  page,
  /("primaryImageOfPage"\s*:\s*\{[\s\S]*?"width"\s*:\s*)\d+(\s*,[\s\S]*?"height"\s*:\s*)\d+/,
  `$1${dimensions.width}$2${dimensions.height}`,
  "structured-data image dimensions",
);
page = replaceRequired(
  page,
  /(<img\s+src="assets\/profile-photo\.jpg\?sha256=[^"]+"\s+alt="Portrait of Edjay Galaw Tiana"\s+width=")\d+("\s+height=")\d+/,
  `$1${dimensions.width}$2${dimensions.height}`,
  "profile image element dimensions",
);
page = replaceRequired(
  page,
  /(<meta property="og:image:width" content=")\d+(")/,
  `$1${dimensions.width}$2`,
  "Open Graph image width",
);
page = replaceRequired(
  page,
  /(<meta property="og:image:height" content=")\d+(")/,
  `$1${dimensions.height}$2`,
  "Open Graph image height",
);
let sitemap = await readFile(sitemapPath, "utf8");
sitemap = replaceRequired(
  sitemap,
  /https:\/\/kuysjay01\.github\.io\/edjay-portfolio\/assets\/profile-photo\.jpg(?:\?[^<]*)?/,
  absoluteImageUrl,
  "sitemap profile image URL",
);
sitemap = replaceRequired(
  sitemap,
  /(<lastmod>)\d{4}-\d{2}-\d{2}(<\/lastmod>)/g,
  `$1${today}$2`,
  "sitemap last-modified date",
  8,
);

if (currentImage) {
  const previousDigest = createHash("sha256").update(currentImage).digest("hex");
  await archiveImage(currentImage, previousDigest, today);
}
await archiveImage(image, digest, today);
await writeFile(currentPhotoPath, image);
await writeFile(pagePath, page);
for (const filename of await readdir(repositoryRoot)) {
  if (!filename.endsWith(".html") || filename === "index.html") {
    continue;
  }
  const otherPagePath = path.join(repositoryRoot, filename);
  let otherPage = await readFile(otherPagePath, "utf8");
  otherPage = replaceRequired(
    otherPage,
    /https:\/\/kuysjay01\.github\.io\/edjay-portfolio\/assets\/profile-photo\.jpg(?:\?[^"'\s<]*)?/g,
    absoluteImageUrl,
    `${filename} profile image URL`,
    2,
  );
  await writeFile(otherPagePath, otherPage);
}
await writeFile(sitemapPath, sitemap);

if (process.env.GITHUB_OUTPUT) {
  await appendFile(process.env.GITHUB_OUTPUT, "changed=true\n");
}
console.log("Updated the current profile picture and page image metadata.");
