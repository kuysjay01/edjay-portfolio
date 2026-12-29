import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const mobileDir = path.resolve(scriptDir, "..");
const repositoryDir = path.resolve(mobileDir, "..");
const webDir = path.join(mobileDir, "www");

await rm(webDir, { recursive: true, force: true });
await mkdir(webDir, { recursive: true });

for (const directory of ["auth", "assets", "profiles"]) {
  await cp(path.join(repositoryDir, directory), path.join(webDir, directory), { recursive: true });
}

for (const file of ["manifest.webmanifest", "service-worker.js"]) {
  await cp(path.join(repositoryDir, file), path.join(webDir, file));
}

const mobileLoginPath = path.join(webDir, "auth", "login.html");
const loginHtml = await readFile(mobileLoginPath, "utf8");
const nativeLoginHtml = loginHtml.replace(
  /    <aside id="pwa-install-prompt"[\s\S]*?<\/aside>\r?\n/,
  ""
);
if (nativeLoginHtml === loginHtml) {
  throw new Error("The PWA install prompt was not found in the copied login page.");
}
await writeFile(mobileLoginPath, nativeLoginHtml, "utf8");

await writeFile(
  path.join(webDir, "index.html"),
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="0; url=auth/login.html"><title>Fanyawan &amp; Davi Fam</title></head><body><a href="auth/login.html">Open Fanyawan &amp; Davi Fam</a></body></html>\n',
  "utf8"
);
