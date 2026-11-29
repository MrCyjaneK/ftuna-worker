import { document } from "./html.ts";

export function parseHash(hash: string): { version: string; name: string } {
  let raw = hash.startsWith("#") ? hash.slice(1) : hash;
  try {
    raw = decodeURIComponent(raw);
  } catch {
    return { version: "", name: "" };
  }
  const slash = raw.indexOf("/");
  const version = slash === -1 ? raw : raw.slice(0, slash);
  const name = slash === -1 ? "" : raw.slice(slash + 1);
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(version)) return { version: "", name: "" };
  return { version, name };
}

export function findRecipe(recipes: unknown, name: string): unknown {
  if (typeof name !== "string" || name === "" || !Array.isArray(recipes)) return undefined;
  for (const recipe of recipes) {
    if (recipe && typeof recipe === "object" && "name" in recipe && recipe.name === name) return recipe;
  }
  return undefined;
}

export function httpURL(value: unknown): string {
  if (typeof value !== "string" || value === "") return "";
  try {
    const url = new URL(value);
    if (url.protocol === "https:" || url.protocol === "http:") return url.href;
  } catch {
    return "";
  }
  return "";
}

export function archOrder(recipe: unknown, rpms: unknown): string[] {
  const keys = rpms && typeof rpms === "object" ? Object.keys(rpms) : [];
  const listed =
    recipe && typeof recipe === "object" && "arches" in recipe && Array.isArray(recipe.arches) ? recipe.arches : [];
  const preferred: string[] = [];
  for (const arch of listed) {
    if (typeof arch !== "string" || arch === "src" || arch === "" || keys.indexOf(arch) === -1) continue;
    if (preferred.indexOf(arch) === -1) preferred.push(arch);
  }
  const rest = keys.filter(function (arch) {
    return arch !== "src" && preferred.indexOf(arch) === -1;
  });
  if (keys.indexOf("src") !== -1) rest.push("src");
  return preferred.concat(rest);
}

export function archLabel(arch: unknown): string {
  return arch === "src" ? "source" : typeof arch === "string" ? arch : "";
}

// arch_state is written by the builder, one state per architecture. A catalog
// from before that field repeats the recipe state for each architecture.
export function archStates(recipe: unknown): { arch: string; state: string }[] {
  if (!recipe || typeof recipe !== "object") return [];
  const fallback = "state" in recipe && typeof recipe.state === "string" ? recipe.state : "";
  const listed = "arches" in recipe && Array.isArray(recipe.arches) ? recipe.arches : [];
  const recorded = new Map<string, string>();
  if ("arch_state" in recipe && recipe.arch_state && typeof recipe.arch_state === "object" && !Array.isArray(recipe.arch_state)) {
    for (const [key, value] of Object.entries(recipe.arch_state)) {
      if (typeof value === "string" && value !== "") recorded.set(key, value);
    }
  }
  const out: { arch: string; state: string }[] = [];
  for (const arch of listed) {
    if (typeof arch !== "string" || arch === "" || out.some((item) => item.arch === arch)) continue;
    out.push({ arch, state: recorded.get(arch) || fallback });
  }
  return out;
}

export function screenshotURLs(recipe: unknown): string[] {
  if (!recipe || typeof recipe !== "object" || !("screenshots" in recipe) || !Array.isArray(recipe.screenshots)) {
    return [];
  }
  const urls: string[] = [];
  for (const shot of recipe.screenshots) {
    const url = httpURL(shot);
    if (url) urls.push(url);
  }
  return urls;
}

export async function readCatalog(
  response: Response,
  onProgress?: (loaded: number, total: number | null) => void,
): Promise<unknown> {
  const header = response.headers.get("content-length");
  const parsed = header == null || header === "" ? NaN : Number(header);
  const total = Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  if (!response.body) throw new Error("empty body");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const step = await reader.read();
    if (step.done) break;
    chunks.push(step.value);
    loaded += step.value.byteLength;
    if (onProgress) onProgress(loaded, total);
  }
  let size = 0;
  for (const chunk of chunks) size += chunk.byteLength;
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

const css = `
body { max-width: 46rem; }
.lead { margin-bottom: 1rem; }
progress {
  display: block;
  width: 100%;
  height: 0.35rem;
  margin: 0 0 1rem;
  border: 0;
  border-radius: 999px;
  accent-color: var(--link);
}
progress[hidden] { display: none; }
.versions, .summary { display: flex; flex-wrap: wrap; gap: 0.4rem; }
.versions[hidden], .summary[hidden] { display: none; }
.versions { margin: 0 0 0.9rem; }
.summary { margin: 0 0 1.15rem; }
.versions a, .summary button {
  font: inherit;
  font-size: 0.92rem;
  color: inherit;
  background: transparent;
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 0.15rem 0.7rem;
  text-decoration: none;
}
.summary button { cursor: pointer; }
.versions a[aria-current="page"], .summary button[aria-pressed="true"] {
  background: var(--fg);
  color: var(--bg);
  border-color: var(--fg);
}
.n { font-variant-numeric: tabular-nums; font-weight: 600; margin-right: 0.3rem; }
.recipes { list-style: none; padding: 0; margin: 0; }
.recipes > li { border-top: 1px solid var(--line); }
.recipes > li:last-child { border-bottom: 1px solid var(--line); }
.recipes > li > a {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 0.85rem;
  row-gap: 0.28rem;
  padding: 0.7rem 0.15rem;
  color: inherit;
  text-decoration: none;
}
.recipes > li > a:hover { background: var(--row); }
.name { flex: 1 1 12rem; font-weight: 600; min-width: 0; overflow-wrap: anywhere; }
.archs { display: flex; flex-wrap: wrap; gap: 0.12rem 0.7rem; flex: 1 1 100%; }
.archs .pair { white-space: nowrap; }
.archs .arch-name { color: var(--muted); font-size: 0.75rem; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; margin-right: 0.28rem; }
.icon { width: 1.25rem; height: 1.25rem; margin-right: 0.45rem; border-radius: 0.2rem; vertical-align: -0.2rem; object-fit: cover; }
h2 { display: flex; align-items: center; gap: 0.55rem; font-size: 1.35rem; margin: 0.2rem 0 0.35rem; }
.icon.lg { width: 2.5rem; height: 2.5rem; margin: 0; }
.commit { margin-left: auto; color: var(--muted); font-size: 0.88rem; font-variant-numeric: tabular-nums; }
.state { font-size: 0.75rem; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
.state.failed { color: #9c3412; }
.state.building { color: var(--link); }
.state.built, .state.current { color: #1d6b3a; }
.state.pending { color: #8a5a00; }
.state.skipped { color: var(--muted); }
.back { margin: 0 0 0.8rem; }
.back a, .source a { color: var(--link); }
.source { overflow-wrap: anywhere; }
.more { padding: 0.2rem 0 0.4rem; }
.more p { margin: 0.4rem 0; }
.desc { white-space: pre-wrap; }
.meta, .arch { color: var(--muted); }
.arch { margin: 0.85rem 0 0.1rem; font-size: 0.75rem; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
.error { color: #9c3412; overflow-wrap: anywhere; }
.shots { display: flex; gap: 0.6rem; overflow-x: auto; margin: 0.9rem 0 1rem; }
.shots a { display: block; padding: 0; flex: 0 0 auto; }
.shots a:hover { background: none; }
.shots img { height: 16rem; width: auto; border-radius: 0.4rem; border: 1px solid var(--line); background: var(--row); }
.rpms { list-style: none; padding: 0; margin: 0.1rem 0 0.35rem; }
.rpms li, .rpms li:last-child { border: 0; margin: 0.12rem 0; }
.rpms a { display: inline; padding: 0; color: var(--link); overflow-wrap: anywhere; }
.rpms a:hover { background: none; text-decoration: underline; }
.log {
  font: 0.78rem/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 18rem;
  overflow: auto;
  background: var(--row);
  padding: 0.65rem 0.75rem;
  margin: 0.7rem 0 0;
}
@media (prefers-color-scheme: dark) {
  .state.failed, .error { color: #ffb4a2; }
  .state.built, .state.current { color: #97d8ae; }
  .state.pending { color: #f0c36a; }
}
`;

const client = `
const STATES = ["building", "failed", "pending", "built", "current", "skipped"];
const lead = document.querySelector("#lead");
const versionsEl = document.querySelector("#versions");
const summaryEl = document.querySelector("#summary");
const listEl = document.querySelector("#list");
const progressEl = document.querySelector("#progress");
let ticket = 0;
let status = null;
let filter = "";
let version = "";
let name = "";
let versions = [];
let loadingVersion = "";

addEventListener("hashchange", function () { load(); });
load();

async function load() {
  const target = parseHash(location.hash);
  if (status && target.version && target.version === version) {
    name = target.name;
    syncHash();
    render();
    return;
  }
  if (loadingVersion && target.version && target.version === loadingVersion) {
    name = target.name;
    return;
  }
  const mine = ++ticket;
  filter = "";
  status = null;
  version = "";
  name = target.name;
  loadingVersion = "";
  lead.textContent = "Loading…";
  document.title = "Packaging";
  summaryEl.replaceChildren();
  summaryEl.hidden = true;
  listEl.replaceChildren();
  hideProgress();
  let found = [];
  try {
    found = await listVersions();
  } catch (err) {
    found = [];
  }
  if (mine !== ticket) return;
  versions = found;
  let chosen = target.version;
  if (chosen && versions.indexOf(chosen) === -1) versions.unshift(chosen);
  if (!chosen) {
    chosen = versions[0] || "";
    name = "";
  }
  if (!chosen) {
    lead.textContent = "No Sailfish OS versions in the catalog.";
    renderVersions();
    return;
  }
  version = chosen;
  loadingVersion = chosen;
  syncHash();
  renderVersions();
  lead.textContent = "Downloading the " + version + " catalog…";
  showProgress();
  try {
    const response = await fetch("/" + encodeURIComponent(version) + "/status.json");
    if (!response.ok) throw new Error(String(response.status));
    const data = await readCatalog(response, function (loaded, total) {
      if (mine !== ticket) return;
      setProgress(loaded, total);
    });
    if (mine !== ticket) return;
    status = data;
    loadingVersion = "";
    const latest = parseHash(location.hash);
    if (latest.version === version) name = latest.name;
    hideProgress();
    render();
  } catch (err) {
    if (mine !== ticket) return;
    loadingVersion = "";
    hideProgress();
    lead.textContent = "Could not load " + version + "/status.json.";
  }
}

function syncHash() {
  if (!version) return;
  const next = name ? version + "/" + encodeURIComponent(name) : version;
  if (location.hash !== "#" + next) history.replaceState(null, "", "#" + next);
}

function showProgress() {
  progressEl.hidden = false;
  progressEl.removeAttribute("value");
}

function setProgress(loaded, total) {
  if (total == null) return;
  progressEl.max = total;
  progressEl.value = loaded;
}

function hideProgress() {
  progressEl.hidden = true;
  progressEl.removeAttribute("value");
}

async function listVersions() {
  const response = await fetch("/", { headers: { accept: "text/html" } });
  if (!response.ok) throw new Error(String(response.status));
  const html = await response.text();
  const found = new Set();
  const pattern = /href="(\\d+\\.\\d+\\.\\d+\\.\\d+)\\/"/g;
  let match;
  while ((match = pattern.exec(html))) found.add(match[1]);
  return Array.from(found).sort(compareVersions);
}

function compareVersions(a, b) {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  const n = Math.max(left.length, right.length);
  for (let i = 0; i < n; i++) {
    const diff = (right[i] || 0) - (left[i] || 0);
    if (diff) return diff;
  }
  return 0;
}

function renderVersions() {
  versionsEl.replaceChildren();
  versionsEl.hidden = versions.length === 0;
  for (const item of versions) {
    const link = document.createElement("a");
    link.href = "#" + item;
    link.textContent = item;
    if (item === version) link.setAttribute("aria-current", "page");
    versionsEl.append(link);
  }
}

function render() {
  const when = formatTime(status.updated);
  lead.textContent = (status.sfos || version) + (when ? " · updated " + when : "");
  document.title = name ? name + " · Packaging" : "Packaging";
  if (name) {
    summaryEl.replaceChildren();
    summaryEl.hidden = true;
    renderPackage();
    return;
  }
  summaryEl.hidden = false;
  renderSummary();
  renderList();
}

function renderSummary() {
  const counts = countStates(status);
  summaryEl.replaceChildren();
  summaryEl.append(filterButton("", counts[""], "all"));
  for (const state of STATES) summaryEl.append(filterButton(state, counts[state], state));
}

function filterButton(state, count, label) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.state = state;
  button.setAttribute("aria-pressed", String(filter === state));
  const n = document.createElement("span");
  n.className = "n";
  n.textContent = String(count);
  button.append(n, document.createTextNode(label));
  button.addEventListener("click", function () {
    filter = state;
    for (const peer of summaryEl.querySelectorAll("button")) {
      peer.setAttribute("aria-pressed", String(peer.dataset.state === filter));
    }
    renderList();
  });
  return button;
}

function countStates(data) {
  const summary = data.summary || {};
  const recipes = Array.isArray(data.recipes) ? data.recipes : [];
  const counts = { "": summary.recipes != null ? summary.recipes : recipes.length };
  for (const state of STATES) {
    if (summary[state] != null) counts[state] = summary[state];
    else counts[state] = recipes.filter(function (recipe) { return recipe.state === state; }).length;
  }
  return counts;
}

function renderList() {
  listEl.replaceChildren();
  const recipes = (Array.isArray(status.recipes) ? status.recipes : [])
    .filter(function (recipe) { return !filter || recipe.state === filter; })
    .sort(function (a, b) {
      return rank(a.state) - rank(b.state) || String(a.name || "").localeCompare(String(b.name || ""));
    });
  if (recipes.length === 0) {
    const empty = document.createElement("p");
    empty.className = "detail";
    empty.textContent = "Nothing in this state.";
    listEl.append(empty);
    return;
  }
  const ul = document.createElement("ul");
  ul.className = "recipes";
  for (const recipe of recipes) ul.append(recipeItem(recipe));
  listEl.append(ul);
}

function rank(state) {
  const index = STATES.indexOf(state);
  return index === -1 ? STATES.length : index;
}

function recipeItem(recipe) {
  const li = document.createElement("li");
  const link = document.createElement("a");
  link.href = "#" + version + "/" + encodeURIComponent(recipe.name || "");
  const label = document.createElement("span");
  label.className = "name";
  const icon = httpURL(recipe.icon);
  if (icon) {
    const img = document.createElement("img");
    img.className = "icon";
    img.alt = "";
    img.src = icon;
    img.addEventListener("error", function () { img.remove(); });
    label.append(img);
  }
  label.append(document.createTextNode(recipe.name || "recipe"));
  link.append(label);
  const commit = document.createElement("span");
  commit.className = "commit";
  commit.textContent = commitLabel(recipe);
  const arches = archStates(recipe);
  if (arches.length) {
    link.append(commit, archStatesEl(arches));
  } else {
    if (recipe.state) link.append(stateEl(recipe.state));
    link.append(commit);
  }
  li.append(link);
  return li;
}

function archStatesEl(arches) {
  const group = document.createElement("span");
  group.className = "archs";
  for (const item of arches) {
    const pair = document.createElement("span");
    pair.className = "pair";
    const arch = document.createElement("span");
    arch.className = "arch-name";
    arch.textContent = archLabel(item.arch);
    pair.append(arch, stateEl(item.state));
    group.append(pair);
  }
  return group;
}

function stateEl(value) {
  const state = document.createElement("span");
  state.className = "state" + (value ? " " + value : "");
  state.textContent = value || "";
  return state;
}

function renderPackage() {
  listEl.replaceChildren();
  const back = document.createElement("p");
  back.className = "back";
  const backLink = document.createElement("a");
  backLink.href = "#" + version;
  backLink.textContent = "All packages";
  back.append(backLink);
  listEl.append(back);
  const recipe = findRecipe(status.recipes, name);
  if (!recipe) {
    const missing = document.createElement("p");
    missing.className = "detail";
    missing.textContent = "No package named " + name + ".";
    listEl.append(missing);
    return;
  }
  const heading = document.createElement("h2");
  const icon = httpURL(recipe.icon);
  if (icon) {
    const img = document.createElement("img");
    img.className = "icon lg";
    img.alt = "";
    img.src = icon;
    img.addEventListener("error", function () { img.remove(); });
    heading.append(img);
  }
  heading.append(document.createTextNode(recipe.name || name));
  listEl.append(heading);
  listEl.append(stateLine(recipe));
  const source = httpURL(recipe.url);
  if (source) {
    const p = document.createElement("p");
    p.className = "source";
    const link = document.createElement("a");
    link.href = source;
    link.textContent = source;
    p.append(link);
    listEl.append(p);
  }
  if (recipe.description) {
    const desc = document.createElement("p");
    desc.className = "desc";
    desc.textContent = recipe.description;
    listEl.append(desc);
  }
  const shots = screenshotURLs(recipe);
  if (shots.length) {
    const row = document.createElement("div");
    row.className = "shots";
    for (const url of shots) {
      const link = document.createElement("a");
      link.href = url;
      const img = document.createElement("img");
      img.alt = "Screenshot";
      img.src = url;
      img.addEventListener("error", function () { link.remove(); });
      link.append(img);
      row.append(link);
    }
    listEl.append(row);
  }
  listEl.append(recipeDetails(recipe));
}

function stateLine(recipe) {
  const p = document.createElement("p");
  const arches = archStates(recipe);
  if (arches.length) p.append(archStatesEl(arches));
  else p.append(stateEl(recipe.state));
  const commit = commitLabel(recipe);
  if (commit) {
    const span = document.createElement("span");
    span.className = "commit";
    span.textContent = commit;
    p.append(document.createTextNode(" "), span);
  }
  return p;
}

function recipeDetails(recipe) {
  const body = document.createElement("div");
  body.className = "more";
  const bits = [];
  if (recipe.id) bits.push(recipe.id);
  if (recipe.path && recipe.path !== ".") bits.push(recipe.path);
  if (Array.isArray(recipe.arches) && recipe.arches.length) bits.push(recipe.arches.join(", "));
  if (bits.length) {
    const meta = document.createElement("p");
    meta.className = "meta";
    meta.textContent = bits.join(" · ");
    body.append(meta);
  }
  if (recipe.failed_at) {
    const failed = document.createElement("p");
    failed.className = "meta";
    const when = formatTime(recipe.failed_at);
    failed.textContent = when ? "Failed " + when : "Failed " + recipe.failed_at;
    body.append(failed);
  }
  const rpms = recipe.rpms || {};
  const arches = archOrder(recipe, rpms);
  for (const arch of arches) {
    const packages = Array.isArray(rpms[arch]) ? rpms[arch].slice() : [];
    if (packages.length === 0) continue;
    packages.sort(function (a, b) { return rpmRank(a) - rpmRank(b) || String(a.name || "").localeCompare(String(b.name || "")); });
    const heading = document.createElement("p");
    heading.className = "arch";
    heading.textContent = archLabel(arch);
    body.append(heading);
    const ul = document.createElement("ul");
    ul.className = "rpms";
    for (const rpm of packages) {
      const item = document.createElement("li");
      const text = rpmLabel(rpm);
      const href = rpmHref(arch, rpm.file);
      if (href) {
        const link = document.createElement("a");
        link.href = href;
        link.textContent = text;
        item.append(link);
      } else {
        item.textContent = text;
      }
      ul.append(item);
    }
    body.append(ul);
  }
  appendLog(body, recipe.error);
  appendLog(body, recipe.log);
  return body;
}

function appendLog(body, text) {
  if (typeof text !== "string" || !text.trim()) return;
  const pre = document.createElement("pre");
  pre.className = "log";
  pre.textContent = text;
  body.append(pre);
}

function rpmRank(rpm) {
  const pkg = String(rpm.name || "");
  return pkg.endsWith("-debuginfo") || pkg.endsWith("-debugsource") ? 1 : 0;
}

function rpmLabel(rpm) {
  const rpmVersion = rpm.version && rpm.release ? rpm.version + "-" + rpm.release : rpm.version;
  return [rpm.name, rpmVersion].filter(Boolean).join(" ") || rpm.file || "package";
}

function rpmHref(arch, file) {
  if (typeof file !== "string" || file === "") return "";
  const parts = file.split("/");
  if (parts.some(function (part) { return part === "" || part === "." || part === ".."; })) return "";
  return "/" + [version, arch].concat(parts).map(encodeURIComponent).join("/");
}

function commitLabel(recipe) {
  const commit = short(recipe.commit);
  const published = short(recipe.published_commit);
  if (commit && published && recipe.commit !== recipe.published_commit) return commit + " · published " + published;
  return commit || published;
}

function short(value) {
  return typeof value === "string" && value ? value.slice(0, 10) : "";
}

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hours = String(date.getUTCHours()).padStart(2, "0");
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  return day + " " + months[date.getUTCMonth()] + " " + date.getUTCFullYear() + ", " + hours + ":" + minutes + " UTC";
}
`;

const script = [parseHash, findRecipe, httpURL, archOrder, archLabel, archStates, screenshotURLs, readCatalog]
  .map((fn) => fn.toString())
  .join("\n") + client;

export const statusPage = document(
  "Packaging",
  `<p class="brand"><a href="https://ftuna.eu/">FTuna</a></p>
<h1>Packaging</h1>
<p class="lead" id="lead" aria-live="polite">Loading…</p>
<progress id="progress" hidden aria-label="Catalog download"></progress>
<nav id="versions" class="versions" aria-label="Sailfish OS version" hidden></nav>
<div id="summary" class="summary" role="group" aria-label="Recipe state" hidden></div>
<div id="list"></div>
<script>${script}</script>`,
  css,
);

export const statusText =
  [
    "Packaging",
    "Sailfish OS build status for the FTuna OSS catalog.",
    "",
    "Open https://repo-oss.ftuna.eu/status in a browser.",
    "Each version directory has a status.json file.",
  ].join("\n") + "\n";
