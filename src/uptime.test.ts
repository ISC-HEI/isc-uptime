// Unit tests for src/uptime.ts. Run them with `bun test` (or `bun test --watch`).
//
// A test file sits next to the file it tests and ends in `.test.ts`.
// `describe` groups the tests of one function, `test` states one expected
// behaviour in plain words, `expect(...)` compares a result with what we want.
import { describe, expect, test } from "bun:test";
import type { Component, Incident } from "./types";
import { componentUptime, formatPct, overallUptime, pctTone } from "./uptime";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

// A fixed "now": tests must give the same result whenever they run.
const NOW = new Date("2026-11-20T12:00:00Z");

/** A component observed for `days` days, with no data before that. */
function component(days: number): Component {
  return {
    id: "web",
    name: "Website",
    description: null,
    current_status: "operational",
    history: [...Array(90 - days).fill("no_data"), ...Array(days).fill("operational")],
  };
}

/** An incident on the test component, from `startHoursAgo` to `endHoursAgo` before NOW (null = still open). */
function incident(startHoursAgo: number, endHoursAgo: number | null, componentId = "web"): Incident {
  return {
    id: `inc-${startHoursAgo}`,
    component_id: componentId,
    component_name: null,
    title: "Test incident",
    started_at: new Date(NOW.getTime() - startHoursAgo * HOUR_MS).toISOString(),
    ended_at: endHoursAgo === null ? null : new Date(NOW.getTime() - endHoursAgo * HOUR_MS).toISOString(),
    severity: "major",
    status_phase: "resolved",
    updates: [],
    postmortem: null,
  };
}

describe("overallUptime", () => {
  test("calculate average of percentage", () => {
    const up1 = componentUptime(component(32), [incident(24, 10)], NOW);
    const up2 = componentUptime(component(90), [], NOW);
    const overall = overallUptime([up1, up2]);

    expect(overall).not.toBeNull();
    expect(overall?.days).toBe(90);
    // ! est un opérateur quand on sait que ça ne va pas être null
    expect(overall?.pct).toBeCloseTo((up1!.pct + up2!.pct) / 2, 2)
  });
});

describe("componentUptime", () => {
  test("is 100 % without any incident", () => {
    const u = componentUptime(component(90), [], NOW);
    expect(u).toEqual({ pct: 100, days: 90 });
  });

  test("returns null when the component has no monitoring data yet", () => {
    expect(componentUptime(component(0), [], NOW)).toBeNull();
  });

  test("counts an incident for its real duration", () => {
    // 24 h of downtime over a 10-day window: 90 % available.
    const u = componentUptime(component(10), [incident(48, 24)], NOW);
    expect(u?.days).toBe(10);
    expect(u?.pct).toBeCloseTo(90, 6);
  });

  test("counts an open incident until the snapshot time", () => {
    // Started 12 h ago, not ended: 12 h of downtime over 10 days.
    const u = componentUptime(component(10), [incident(12, null)], NOW);
    expect(u?.pct).toBeCloseTo(100 * (1 - (12 * HOUR_MS) / (10 * DAY_MS)), 6);
  });

  test("ignores the incidents of other components", () => {
    const u = componentUptime(component(10), [incident(48, 24, "another-service")], NOW);
    expect(u?.pct).toBe(100);
  });

  test("exclue le temps de l'incident commencé avant la période d'observation", () => {
    const u = componentUptime(component(10), [incident(300, 120)], NOW);
    expect(u?.pct).toBe(50); // Comme un incident à démarrer avant la fenêtre de données
  });

  // Ce test à d'abord échouer
  test("ne compte pas deux fois les périodes d'incidents qui se chevauchent", () => {
    // 100 * (1 - 36 / 240) = 100 * (1 - 0.15) = 85%
    const u = componentUptime(component(10), [incident(48, 24), incident(36, 12)], NOW);
    expect(u?.pct).toBe(85)
  });

  test("vérifie que le .sort est correctement effectué et que le résultat fonctionne également", () => {
    // 100 * (1 - 36 / 240) = 100 * (1 - 0.15) = 85%
    const u = componentUptime(component(10), [incident(36, 12), incident(48, 24)], NOW);
    expect(u?.pct).toBe(85)
  });

  test("enchaîne 3 incidents dont des dépassements et un incdient en cours", () => {
    // 100 * (1 - 48 / 240) = 100 * (1 - 0.20) = 80%
    const u = componentUptime(component(10), [incident(48, 30), incident(36, 18), incident(24, null)], NOW);
    expect(u?.pct).toBe(80);
  });

  test("calcule correctement des incidents qui se chevauchent et d'autres non", () => {
    // 100 * (1 - 60 / 240) = 100 * (1 - 0.25) = 75%
    const u = componentUptime(component(10), [incident(96, 72), incident(48, 24), incident(36, 12)], NOW);
    expect(u?.pct).toBe(75);
  });

  test("ignore les chevauchements d'incidents avec d'autres composants", () => {
    // 100 * (1 - 24 / 240) = 100 * (1 - 0.10) = 90%
    const u = componentUptime(component(10), [incident(48, 24), incident(60, 12, "another-service")], NOW);
    expect(u?.pct).toBe(90);
  });

  test("gère les incidents qui se chevauchent aux limites de la fenêtre d'observation", () => {
    // 100 * (1 - 84 / 240) = 100 * (1 - 0.35) = 65%
    const u = componentUptime(component(10), [incident(300, 200), incident(220, 180), incident(24, null)], NOW);
    expect(u?.pct).toBeCloseTo(65, 6);
  });
});

describe("componentUptime with the availability measured upstream", () => {
  test("uses uptime_pct even when no incident is listed any more", () => {
    // An outage older than the recent_incidents window: red cell, empty incident list.
    const c = { ...component(90), uptime_pct: 99.988 };
    expect(componentUptime(c, [], NOW)).toEqual({ pct: 99.988, days: 90 });
  });

  test("prefers uptime_pct to the incident timeline", () => {
    const c = { ...component(10), uptime_pct: 99.5 };
    expect(componentUptime(c, [incident(48, 24)], NOW)).toEqual({ pct: 99.5, days: 10 });
  });

  test("falls back to the incident timeline when uptime_pct is null", () => {
    const c = { ...component(10), uptime_pct: null };
    expect(componentUptime(c, [incident(48, 24)], NOW)?.pct).toBeCloseTo(90, 6);
  });

  test("clamps an out-of-range uptime_pct to 0–100", () => {
    expect(componentUptime({ ...component(90), uptime_pct: 100.2 }, [], NOW)?.pct).toBe(100);
    expect(componentUptime({ ...component(90), uptime_pct: -1 }, [], NOW)?.pct).toBe(0);
  });

  test("still returns null without monitoring data", () => {
    expect(componentUptime({ ...component(0), uptime_pct: 100 }, [], NOW)).toBeNull();
  });
});

describe("formatPct", () => {
  // The decimal separator of fr-CH depends on the runtime's ICU data ("," or "."),
  // so the tests accept both instead of pinning one.
  test("rounds down, so that 99.9996 is never shown as 100 %", () => {
    expect(formatPct(99.9996)).toMatch(/^99[.,]999\u00a0%$/);
  });

  test("drops trailing zeros", () => {
    expect(formatPct(100)).toBe("100\u00a0%");
    expect(formatPct(99.5)).toMatch(/^99[.,]5\u00a0%$/);
  });
});

describe("pctTone", () => {
  test("turns to degraded below 99 % and to outage below 95 %", () => {
    expect(pctTone(99)).toBe("ok");
    expect(pctTone(98.9)).toBe("degraded");
    expect(pctTone(95)).toBe("degraded");
    expect(pctTone(94.9)).toBe("outage");
  });
});
