// --- Detailfenster ---------------------------------------

import { categoryLabels } from "./datenkopie.js";

export function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function museumNameHtml(museum) {
  return escapeHtml(museum.name || "Ohne Namen");
}

export function detailButtonHtml(museum, text, className) {
  return `<button type="button" class="${className}" data-detail="${escapeHtml(museum.id)}">${text}</button>`;
}

function safeHttpUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch (_error) {
    return "";
  }
}

function licenseLabel(url) {
  const text = String(url || "").trim();
  const cc = /creativecommons\.org\/licenses\/([a-z-]+)\/(\d+\.\d+)/i.exec(text);
  if (cc) return `CC ${cc[1].toUpperCase()} ${cc[2]}`;
  const zero = /creativecommons\.org\/publicdomain\/zero\/(\d+\.\d+)/i.exec(text);
  if (zero) return `CC0 ${zero[1]}`;
  const mark = /creativecommons\.org\/publicdomain\/mark\/(\d+\.\d+)/i.exec(text);
  if (mark) return `Public Domain Mark ${mark[1]}`;
  return text;
}

// Veröffentlichte Länderfassungen von CC BY und BY-SA: https://creativecommons.org/licenses/list.en
const ccJurisdictions = {
  "1.0": "fi il nl".split(" "),
  "2.0": "at au be br ca cl de es fr hr it jp kr nl pl tw uk za".split(" "),
  "2.1": "au ca es jp".split(" "),
  "2.5": "ar au bg br ca ch cn co dk es hr hu il in it mk mt mx my nl pe pl pt scotland se si tw za".split(" "),
  "3.0": "am at au az br ca ch cl cn cr cz de ec ee eg es fr ge gr gt hk hr ie igo it lu nl no nz ph pl pr pt ro rs sg th tw ug us ve vn za".split(" "),
};

export function photoLicenseUrl(value) {
  const path = String(value || "").trim().toLowerCase().replace(/\/(?:deed|legalcode)(?:\.[a-z-]+)?\/?$/, "");
  const match = /^https?:\/\/(?:www\.)?creativecommons\.org\/(publicdomain\/zero|licenses\/by(?:-sa)?)\/(1\.0|2\.0|2\.1|2\.5|3\.0|4\.0)(?:\/([a-z]+))?\/?$/.exec(path);
  if (!match) return "";
  const [, family, version, jurisdiction] = match;
  if (family === "publicdomain/zero" && (version !== "1.0" || jurisdiction)) return "";
  if (jurisdiction ? !ccJurisdictions[version]?.includes(jurisdiction) : version === "2.1") return "";
  return `https://creativecommons.org/${family}/${version}/${jurisdiction ? jurisdiction + "/" : ""}`;
}

function hasPhotoCredit(value) {
  // Lizenztext, Platzhalter oder Satzzeichen allein benennen niemanden.
  const name = String(value || "").replace(/https?:\/\/\S+|\b(?:creative commons|cc(?:0)?|by|sa|international|lizenz|copyright|foto|fotograf(?:in)?|urheber(?:in)?)\b/gi, "")
    .replace(/^[\s\d\p{P}\p{S}]+|[\s\d\p{P}\p{S}]+$/gu, "");
  if (/schema:(?:author|creator)/i.test(name)) return false;
  return /\p{L}/u.test(name) && !/^(?:unbekannt|unknown|nicht (?:bekannt|angegeben)|(?:ohne|keine) angabe[n]?|n\s*\/\s*a|k\.?\s*a)$/i.test(name);
}

// Manche Datensätze nennen im Freitext eine andere Lizenz als im Lizenzfeld.
function conflictingPhotoNotice(notice, license) {
  if (/alle rechte vorbehalten|all rights reserved|nicht[-\s]?kommerziell|non[-\s]?commercial/i.test(notice)) return true;
  for (const [url] of notice.matchAll(/https?:\/\/(?:www\.)?creativecommons\.org\/[\w./-]+/gi)) {
    if (photoLicenseUrl(url.replace(/[.,]+$/, "")) !== license) return true;
  }
  const label = licenseLabel(license);
  for (const [, kind, version] of notice.matchAll(/\bCC[ -]*(0|BY(?:[ -]+(?:SA|NC|ND))*)\b(?:[ -]+(\d\.\d))?/gi)) {
    const type = kind === "0" ? "CC0" : "CC " + kind.toUpperCase().replace(/[ -]+/g, "-");
    if (!label.startsWith(type + " ") || (version && label !== type + " " + version)) return true;
  }
  return false;
}

function photoHtml(image, museumName) {
  const license = photoLicenseUrl(image?.license);
  const url = safeHttpUrl(image?.url);
  if (!license || !url) return "";
  const notice = image.notice || "";
  if (conflictingPhotoNotice(notice, license)) return "";
  const author = hasPhotoCredit(image.author) ? image.author : "";
  if (!license.includes("/zero/") && !author && !hasPhotoCredit(notice)) return "";
  const source = safeHttpUrl(image.source) || url;
  const credit = [image.title, notice, author && author !== notice ? "Foto: " + author : "",
    image.holder && image.holder !== notice && image.holder !== image.author ? "Rechte: " + image.holder : ""]
    .filter(Boolean).map(escapeHtml);
  credit.push(licenseHtml(license), `<a href="${escapeHtml(source)}" target="_blank" rel="noopener noreferrer">Bildquelle</a>`);
  return `<figure class="ml-photo"><img src="${escapeHtml(url)}" alt="${escapeHtml(image.title || museumName)}" loading="lazy" referrerpolicy="no-referrer">
    <figcaption class="small text-muted">${credit.join(" · ")}</figcaption></figure>`;
}

function licenseHtml(license) {
  const url = safeHttpUrl(license);
  const label = escapeHtml(licenseLabel(license));
  return url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${label}</a>` : label;
}

// Beschreibung als Text, Absätze getrennt, Zeilen mit „## “ als Zwischenüberschrift.
function descriptionHtml(text) {
  return String(text || "").split(/\n{2,}/).map((block) => {
    const lines = block.split("\n");
    const heading = lines[0].startsWith("## ") ? `<h3 class="h6 mt-3">${escapeHtml(lines.shift().slice(3))}</h3>` : "";
    const body = lines.length ? `<p>${lines.map(escapeHtml).join("<br>")}</p>` : "";
    return heading + body;
  }).join("");
}

export function detailBodyHtml(museum, details, status) {
  const facts = [categoryLabels(museum).join(", "), museum.state && museum.state.name, museum.regions.map((r) => r.name).join(", "), museum.locality]
    .filter(Boolean).map(escapeHtml).join(" · ");
  const mapButton = museum.position
    ? `<button type="button" class="btn btn-outline-primary btn-sm" data-action="show-on-map" data-id="${escapeHtml(museum.id)}">Auf Karte zeigen</button>`
    : "";
  const head = `<p class="text-muted mb-2">${facts}</p><div class="mb-3">${mapButton}</div>`;
  if (status === "loading") {
    return `${head}<div class="d-flex align-items-center gap-2" role="status"><span class="spinner-border spinner-border-sm" aria-hidden="true"></span>Details werden geladen …</div>`;
  }
  if (status === "error" || !details) {
    return `${head}<div class="alert alert-warning" role="alert">Die Details konnten nicht geladen werden.
      <button type="button" class="btn btn-link btn-sm p-0 align-baseline" data-action="detail-retry" data-id="${escapeHtml(museum.id)}">Erneut versuchen</button></div>`;
  }
  const a = details.address;
  const address = [a.street, [a.postalCode, a.locality].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const website = safeHttpUrl(details.website);
  const photos = details.images.map(image => photoHtml(image, museum.name)).join("");
  const publishers = details.publishers.length ? `Herausgeber: ${escapeHtml(details.publishers.join(", "))}` : "Herausgeber nicht angegeben";
  const licenses = details.licenses.length ? ` · Lizenz der Daten: ${details.licenses.map(licenseHtml).join(", ")}` : "";
  return `${head}
    ${address ? `<p class="mb-1"><strong>Adresse:</strong> ${escapeHtml(address)}</p>` : ""}
    ${website ? `<p class="mb-3"><strong>Website:</strong> <a href="${escapeHtml(website)}" target="_blank" rel="noopener noreferrer">${escapeHtml(website)}</a></p>` : ""}
    ${details.description ? `<div class="ml-description">${descriptionHtml(details.description)}</div>` : `<p class="text-muted">Keine Beschreibung vorhanden.</p>`}
    ${photos ? `<div class="ml-photos">${photos}</div>` : ""}
    <p class="small text-muted mt-3 mb-0">Datenquelle: DZT Knowledge Graph · ${publishers}${licenses}<br>Datensatz: ${escapeHtml(museum.id)}</p>`;
}

export async function openDetail(state, id, trigger) {
  const root = document.getElementById("ml-detail");
  if (!state || !root) return;
  const museum = state.museums.find((entry) => entry.id === id);
  if (!museum) return;
  const { signal } = state;
  state.detailTrigger = trigger;
  state.detailToken = (state.detailToken || 0) + 1;
  const token = state.detailToken;
  root.querySelector("#ml-detail-title").textContent = museum.name || "Ohne Namen";
  const body = root.querySelector('[data-region="detail"]');
  body.innerHTML = detailBodyHtml(museum, null, "loading");
  const modal = bootstrap.Modal.getOrCreateInstance(root);
  if (!root.classList.contains("show")) {
    root.addEventListener("hidden.bs.modal", () => {
      // Wurde der Auslöser inzwischen neu gezeichnet, den neuen Knopf für dasselbe Museum nehmen.
      const trigger = state.detailTrigger;
      if (!trigger) return;
      const target = document.contains(trigger) ? trigger : document.querySelector(`[data-detail="${CSS.escape(trigger.dataset.detail || "")}"]`);
      if (target) target.focus();
    }, { once: true });
    modal.show();
  }
  const details = await state.loadDetails(id).catch(() => null);
  if (!signal.aborted && token === state.detailToken) {
    body.innerHTML = detailBodyHtml(museum, details, details ? "ready" : "error");
  }
}
