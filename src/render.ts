import type { Component, Group, Incident, Maintenance, StatusPayload } from "./types";
import {
  PHASE_LABEL,
  SEVERITY_LABEL,
  STATE_LABEL,
  day,
  dayAt,
  dayOfMonth,
  dayShort,
  dayTime,
  duration,
  monthShort,
  overallHeadline,
  snapshotStamp,
  outdatedData,
  time,
  visualState,
} from "./format";
import { componentUptime, formatPct, overallUptime, pctTone, type Uptime } from "./uptime";
import { PALETTES, PALETTE_GROUPS, type PaletteId } from "./palettes";
import { THEME_TOOLTIP, currentMode } from "./theme";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const BASE_URL = import.meta.env.BASE_URL;
const HUB = "https://isc.hevs.ch/";
const REPO = "https://github.com/ISC-HEI/isc-uptime";

/* Display order of the upstream groups: the services people actually use come
   first, the plumbing behind them last. Upstream only sorts components *within*
   a group, so the order between groups has to be decided here. Groups this list
   does not name keep their upstream order, after the named ones. */
const GROUP_ORDER = ["Web and services", "Infrastructure"];

function orderedGroups(groups: Group[]): Group[] {
  const rank = (g: Group) => {
    const i = g.name ? GROUP_ORDER.indexOf(g.name) : -1;
    return i < 0 ? GROUP_ORDER.length : i;
  };
  // Array.prototype.sort is stable, so unnamed/unknown groups stay in order.
  return [...groups].sort((a, b) => rank(a) - rank(b));
}

export interface RenderOptions {
  /** Origin of the uptimepage page, used for incident permalinks and the RSS feed. */
  base: string;
  /** Whether the data on screen came from the build snapshot (true) or a live fetch (false). */
  fromSnapshot: boolean;
}

export function renderPage(data: StatusPayload, opts: RenderOptions): string {
  const state = visualState(data.overall.state);
  const generated = new Date(data.generated_at);
  const age = outdatedData(data.generated_at, new Date())
  const incidents = dedupe([...data.active_incidents, ...data.recent_incidents]);
  const groups = orderedGroups(data.groups);
  const uptimes = new Map<string, Uptime | null>();
  for (const g of groups) for (const c of g.components) uptimes.set(c.id, componentUptime(c, incidents, generated));
  const overall = overallUptime([...uptimes.values()]);

  return `
    ${renderHeader(opts.base)}
    <main class="content">
      <section class="hero state-${state}">
        <h1><span class="hero-dot ${state}" aria-hidden="true"></span>${esc(overallHeadline(data.overall.state, data.active_incidents.length))}</h1>
        <p class="stamp">
          Relevé ${esc(snapshotStamp(data.generated_at))} (heure de Sion)${opts.fromSnapshot ? ", mis à jour chaque 10 à 20 minutes" : ", en direct"}.
        </p>
      </section>

      ${age !== null ? renderOutdatedDataBanner(age) : ""}
      ${data.active_incidents.length ? renderActive(data.active_incidents, opts.base) : ""}
      ${data.active_maintenance.length ? renderMaintenanceBlock("Maintenance en cours", data.active_maintenance) : ""}

      <section class="services" aria-labelledby="services-h">
        <div class="section-head">
          <h2 id="services-h">Services, 90 derniers jours</h2>
          ${overall ? renderOverallUptime(overall, data.recent_incidents_has_more) : ""}
        </div>
        ${renderAxis(generated)}
        ${groups.map((g) => renderGroup(g, generated, uptimes, data.recent_incidents_has_more)).join("")}
        <p class="legend" aria-hidden="true">
          ${(["ok", "degraded", "outage", "maintenance", "nodata"] as const)
      .map((k) => `<span class="key"><span class="sw ${k}"></span>${STATE_LABEL[k]}</span>`)
      .join("")}
        </p>
      </section>

      ${data.upcoming_maintenance.length ? renderMaintenanceBlock("Maintenances planifiées", data.upcoming_maintenance) : ""}

      <section class="incidents" aria-labelledby="incidents-h">
        <h2 id="incidents-h">Incidents récents</h2>
        ${data.recent_incidents.length
      ? renderRecent(data.recent_incidents, opts.base)
      : `<p class="empty">Aucun incident sur la période.</p>`
    }
        ${data.recent_incidents_has_more ? `<p class="more"><a href="${esc(opts.base)}/status">Incidents plus anciens</a></p>` : ""}
      </section>
    </main>

    ${renderFooter(opts.base)}
  `;
}

/* ---------- header (ISCHeader port) & footer (Footer port) ---------- */

function renderHeader(base: string): string {
  const mode = currentMode();
  return `
    <header class="isc-header">
      <div class="isc-header__main">
        <div class="isc-header__bar"></div>
        <div class="isc-header__inner">
          <a href="${HUB}" class="isc-header__brand" data-tooltip="ISC Hub">
            <img src="${BASE_URL}isc-logo-black.svg" class="isc-header__full-logo isc-header__full-logo--light" alt="ISC">
            <img src="${BASE_URL}isc-logo-white.svg" class="isc-header__full-logo isc-header__full-logo--dark" alt="ISC">
          </a>
          <div class="isc-header__divider"></div>
          <div class="isc-header__titles">
            <div class="isc-header__surtitle isc-mono-label">
              <a href="${HUB}">ISC Hub</a><span class="isc-header__surtitle-sep" aria-hidden="true">/</span>Statut
            </div>
            <div class="isc-header__title">État des services</div>
          </div>
          <div class="isc-header__meta">
            <a class="isc-fab topbar__meta-fab" href="${esc(base)}/api/public/v1/incidents.rss"
               data-tooltip="Flux RSS des incidents" data-tooltip-pos="bottom" aria-label="Flux RSS des incidents">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1" fill="currentColor"/>
              </svg>
            </a>
            <button type="button" class="isc-fab topbar__meta-fab topbar__theme-fab" data-action="theme"
              data-tooltip="${esc(THEME_TOOLTIP[mode])}" data-tooltip-pos="bottom" aria-label="${esc(THEME_TOOLTIP[mode])}">
              <svg class="icon-sun" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <circle cx="12" cy="12" r="4"/>
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>
              </svg>
              <svg class="icon-moon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
              </svg>
            </button>
          </div>
        </div>
      </div>
    </header>`;
}

function renderFooter(base: string): string {
  const year = new Date().getFullYear();
  return `
    <footer class="isc-footer">
      <span class="isc-footer__note">
        Filière ISC, HES-SO Valais-Wallis · surveillance par <a href="${esc(base)}/status">uptimepage</a> · heures suisses
      </span>
      <span class="isc-footer__credit">
        Made with <button type="button" class="isc-footer__heart" data-action="secret-heart" aria-label="Choisir un thème (trois clics)"><svg class="isc-footer__heart-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21s-6.7-4.35-9.33-8.07C.9 10.27 1.4 6.6 4.2 5.07c2.06-1.12 4.5-.45 5.92 1.2L12 8.05l1.88-1.78c1.42-1.65 3.86-2.32 5.92-1.2 2.8 1.53 3.3 5.2 1.53 7.86C18.7 16.65 12 21 12 21z"/></svg></button> — mui ${year}
      </span>
      <a class="isc-footer__gh" href="${REPO}" target="_blank" rel="noopener noreferrer" aria-label="Code source sur GitHub">
        <svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>
        <span>github.com/ISC-HEI/isc-uptime</span>
      </a>
    </footer>`;
}

/* ---------- theme menu ---------- */

/* A few days of history, enough for a card to show the status colours. */
const PREVIEW_CELLS = ["ok", "ok", "ok", "degraded", "ok", "ok", "outage", "ok", "maintenance", "ok", "nodata", "ok"];

/**
 * The theme menu. It is rendered once and lives outside #app (main.ts), so
 * the 30 s refresh does not close it. Each card carries its own data-palette:
 * the preview is drawn with the real tokens of themes.css.
 */
export function renderThemeDialog(current: PaletteId): string {
  const card = (p: (typeof PALETTES)[number]) => `
    <label class="theme-card" data-palette="${p.id}">
      <input type="radio" name="palette" value="${p.id}"${p.id === current ? " checked" : ""}>
      <span class="theme-card__preview" aria-hidden="true">
        ${PREVIEW_CELLS.map((c) => `<i class="${c}"></i>`).join("")}
      </span>
      <span class="theme-card__name">${esc(p.label)}</span>
      <span class="theme-card__hint">${esc(p.hint)}</span>
    </label>`;

  const groups = PALETTE_GROUPS.map(
    (g) => `
      <fieldset class="theme-group">
        <legend>${esc(g.label)}</legend>
        <div class="theme-grid">${PALETTES.filter((p) => p.group === g.id).map(card).join("")}</div>
      </fieldset>`,
  ).join("");

  return `
    <dialog id="theme-menu" class="theme-dialog" aria-labelledby="theme-menu-h">
      <form method="dialog" class="theme-dialog__inner">
        <h2 id="theme-menu-h">Thèmes</h2>
        <p class="theme-dialog__lede">Chaque thème existe en clair et en sombre. Le choix reste enregistré sur cet appareil.</p>
        ${groups}
        <div class="theme-dialog__actions">
          <button type="button" class="btn" data-action="palette-reset">Réinitialiser</button>
          <button type="submit" class="btn btn--primary">Fermer</button>
        </div>
      </form>
    </dialog>`;
}

/* ---------- services ---------- */

function renderOverallUptime(u: Uptime, isUpperBound: boolean): string {
  const prefix = isUpperBound ? "≤ " : "";

  const tooltip = isUpperBound
    ? `Borne supérieure(historique d'incidents connus), ${u.days} jour${u.days > 1 ? "s" : ""} observé${u.days > 1 ? "s" : ""}`
    : `Moyenne des services, ${u.days} jour${u.days > 1 ? "s" : ""} observé${u.days > 1 ? "s" : ""}`;

  return `<p class="uptime-overall ${pctTone(u.pct)}"
    data-tooltip="${esc(tooltip)}"
    data-tooltip-pos="bottom"><span class="pct">${prefix}${esc(formatPct(u.pct))}</span> de disponibilité</p>`;
}

function renderAxis(generated: Date): string {
  const n = 90;
  const ticks: string[] = [];
  for (let i = 0; i < n; i++) {
    const d = dayAt(generated, n - 1 - i);
    if (dayOfMonth(d) === 1) {
      ticks.push(`<span class="tick" style="left:${((i + 0.5) / n) * 100}%">${esc(monthShort(d))}</span>`);
    }
  }
  return `<div class="row axis" aria-hidden="true"><div class="axis-track">${ticks.join("")}</div><span class="axis-pct">uptime</span></div>`;
}

function renderGroup(g: Group, generated: Date, uptimes: Map<string, Uptime | null>, isUpperBound: boolean): string {
  const head = g.name ? `<h3 class="group">${esc(g.name)}</h3>` : "";
  return head + g.components.map((c) => renderComponent(c, generated, uptimes.get(c.id) ?? null, isUpperBound)).join("");
}

function renderComponent(c: Component, generated: Date, u: Uptime | null, isUpperBound: boolean): string {
  const cur = visualState(c.current_status);
  const prefix = isUpperBound ? "≤ " : "";
  const tooltip = u
    ? isUpperBound
      ? `Borne supérieure (historique d'incidents connus), ${u.days} jour${u.days > 1 ? "s" : ""} observé${u.days > 1 ? "s" : ""}`
      : `Disponibilité sur ${u.days} jour${u.days > 1 ? "s" : ""} observé${u.days > 1 ? "s" : ""}`
    : "";

  const pct = u
    ? `<span class="uptime ${pctTone(u.pct)}" data-tooltip="${esc(tooltip)}" data-tooltip-pos="top">${prefix}${esc(formatPct(u.pct))}</span>`
    : `<span class="uptime nodata" data-tooltip="Pas encore de donnée" data-tooltip-pos="top">—</span>`;

  return `
    <div class="row component">
      <div class="who">
        <span class="dot ${cur}" aria-hidden="true"></span>
        <span class="name">${esc(c.name)}</span>
        <span class="now sr-only">, ${STATE_LABEL[cur]}</span>
        ${c.description ? `<span class="desc">${esc(c.description)}</span>` : ""}
      </div>
      ${renderStrip(c, generated)}
      ${pct}
    </div>`;
}

function renderStrip(c: Component, generated: Date): string {
  const hist = c.history.slice(-90);
  // On compte uniquement les jours qui ne sont pas "nodata"
  const n = hist.filter((s) => visualState(s) !== "nodata").length;

  // Préparation d'un dictionnaire vide pour regrouper les dates d'incident par type
  const byState: Record<string, string[]> = {};

  const cells = hist
    .map((s, i) => {
      const v = visualState(s);
      const d = dayAt(generated, hist.length - 1 - i);
      const label = `${day(d)} : ${STATE_LABEL[v]}`;

      if (v !== "ok" && v !== "nodata") {
        if (byState[v] === undefined) {
          byState[v] = [];
        }
        // Correction : utiliser hist.length (et non n) pour ne pas décaler la date
        byState[v].push(day(dayAt(generated, hist.length - 1 - i)));
      }

      const tabIndex = i === hist.length - 1 ? "0" : "-1";

      return `<rect class="${v}" x="${i * 4}" y="0" width="3" height="12" tabindex="${tabIndex}" role="img" aria-label="${esc(label)}" data-tip="${esc(label)}"></rect>`;
    })
    .join("");

  const parts = Object.entries(byState).map(
    ([v, dates]) =>
      `${STATE_LABEL[v as keyof typeof STATE_LABEL]} : ${dates.length} jour${dates.length > 1 ? "s" : ""} (${dates.join(", ")})`
  );

  const summary = parts.length
    ? `Historique ${n} jour${n > 1 ? "s" : ""} de ${c.name} : ${parts.join(" ; ")}`
    : `Historique ${n} jour${n > 1 ? "s" : ""} de ${c.name} : aucun incident`;

  return `<svg class="strip" viewBox="0 0 ${hist.length * 4 - 1} 12" preserveAspectRatio="none" role="group" aria-label="${esc(summary)}">${cells}</svg>`;
}

/* ---------- incidents ---------- */

function dedupe(list: Incident[]): Incident[] {
  const seen = new Set<string>();
  return list.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));
}

function renderActive(list: Incident[], base: string): string {
  return `
    <section class="active" aria-labelledby="active-h">
      <h2 id="active-h">En cours</h2>
      <ol class="incident-list">${list.map((i) => renderIncident(i, base, true)).join("")}</ol>
    </section>`;
}

function renderIncident(i: Incident, base: string, open = false): string {
  const updates = [...i.updates].sort((a, b) => Date.parse(a.posted_at) - Date.parse(b.posted_at));
  const last = updates.at(-1);
  const sev = i.severity === "minor" ? "degraded" : "outage";
  const phase = i.ended_at && !open ? "resolved" : i.status_phase;
  const end = i.ended_at ? (sameDayIso(i.started_at, i.ended_at) ? time(i.ended_at) : dayTime(i.ended_at)) : null;
  return `
    <li class="incident ${open ? "open" : ""} sev-${sev}">
      <div class="incident-head">
        <a class="title" href="${esc(base)}/status/incidents/${esc(i.id)}">${esc(i.title)}</a>
        <span class="pill pill-sev sev-${esc(i.severity)}">${esc(SEVERITY_LABEL[i.severity] ?? i.severity)}</span>
        <span class="pill pill-phase phase-${esc(phase)}">${esc(PHASE_LABEL[phase] ?? phase)}</span>
      </div>
      <p class="incident-meta">
        ${i.component_name ? `<span>${esc(i.component_name)}</span><span class="sep">·</span>` : ""}
        <span class="range">${esc(dayTime(i.started_at))}${end ? ` → ${esc(end)}` : ""}</span>
        <span class="sep">·</span>
        <span class="dur">${esc(duration(i.started_at, i.ended_at))}${i.ended_at ? " (résolu)" : ", en cours"}</span>
      </p>
      ${last ? `<p class="incident-msg">${esc(last.message)}</p>` : ""}
    </li>`;
}

/** Rows shown before the "older" fold. */
const RECENT_VISIBLE = 5;

/**
 * Ids of the <details> the reader opened. The page is re-rendered on every
 * refresh, so the open state lives here and main.ts keeps it in sync.
 */
export const openDetails = new Set<string>();

const openAttr = (id: string) => (openDetails.has(id) ? " open" : "");

function renderRecent(list: Incident[], base: string): string {
  const rows = (l: Incident[]) => `<ol class="incident-list compact">${l.map((i) => renderIncidentRow(i, base)).join("")}</ol>`;
  const older = list.slice(RECENT_VISIBLE);
  return `
    ${rows(list.slice(0, RECENT_VISIBLE))}
    ${older.length
      ? `<details class="older" data-id="older"${openAttr("older")}>
            <summary>${older.length} incident${older.length > 1 ? "s" : ""} plus ancien${older.length > 1 ? "s" : ""}</summary>
            ${rows(older)}
          </details>`
      : ""
    }`;
}

/** One line per past incident; the message and the permalink open on click. */
function renderIncidentRow(i: Incident, base: string): string {
  const last = [...i.updates].sort((a, b) => Date.parse(a.posted_at) - Date.parse(b.posted_at)).at(-1);
  const sev = i.severity === "minor" ? "degraded" : "outage";
  const phase = i.ended_at ? "resolved" : i.status_phase;
  const end = i.ended_at ? (sameDayIso(i.started_at, i.ended_at) ? time(i.ended_at) : dayTime(i.ended_at)) : null;
  return `
    <li class="incident sev-${sev}">
      <details data-id="${esc(i.id)}"${openAttr(i.id)}>
        <summary>
          <span class="title">${esc(i.title)}</span>
          <span class="row-meta">${esc(dayTime(i.started_at))} · ${esc(duration(i.started_at, i.ended_at))}</span>
          <span class="pill pill-phase phase-${esc(phase)}">${esc(PHASE_LABEL[phase] ?? phase)}</span>
        </summary>
        <div class="incident-body">
          <p class="incident-meta">
            ${i.component_name ? `<span>${esc(i.component_name)}</span><span class="sep">·</span>` : ""}
            <span class="range">${esc(dayTime(i.started_at))}${end ? ` → ${esc(end)}` : ""}</span>
            <span class="sep">·</span>
            <span>${esc(SEVERITY_LABEL[i.severity] ?? i.severity)}</span>
          </p>
          ${last ? `<p class="incident-msg">${esc(last.message)}</p>` : ""}
          <p class="more"><a href="${esc(base)}/status/incidents/${esc(i.id)}">Chronologie complète</a></p>
        </div>
      </details>
    </li>`;
}

const sameDayIso = (a: string, b: string) => day(a) === day(b);

/* ---------- maintenance ---------- */

function renderMaintenanceBlock(title: string, list: Maintenance[]): string {
  const id = `maint-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return `
    <section class="maintenance" aria-labelledby="${id}">
      <h2 id="${id}">${esc(title)}</h2>
      <ol class="incident-list">
        ${list
      .map(
        (m) => `
          <li class="incident sev-maintenance">
            <div class="incident-head">
              <span class="title">${esc(m.title)}</span>
              <span class="pill pill-phase phase-maintenance">Maintenance</span>
            </div>
            <p class="incident-meta">
              ${m.component_names?.length ? `<span>${esc(m.component_names.join(", "))}</span><span class="sep">·</span>` : ""}
              <span class="range">${esc(dayTime(m.starts_at))} → ${esc(sameDay(m) ? time(m.ends_at) : dayTime(m.ends_at))}</span>
              <span class="sep">·</span>
              <span class="dur">${esc(duration(m.starts_at, m.ends_at))}</span>
            </p>
            ${m.description ? `<p class="incident-msg">${esc(m.description)}</p>` : ""}
          </li>`,
      )
      .join("")}
      </ol>
    </section>`;
}

const sameDay = (m: Maintenance) => day(m.starts_at) === day(m.ends_at);

/* ---------- stale banner ---------- */
function renderOutdatedDataBanner(age: string): string {
  return `
    <section class="active" aria-label="Avertissement sur l'âge des données affichées">
      <ol class="incident-list">
        <li class="incident open sev-degraded">
          <div class="incident-head">
            <span class="title">Données de statut plus d'actualité</span>
            <span class="pill pill-sev sev-minor">Avertissement</span>
          </div>
          <p class="incident-msg">
            Le dernier relevé de données date a eu lieu ${esc(age)}. La mise à jour automatique a un problème.
          </p>
        </li>
      </ol>
    </section>
  `
}