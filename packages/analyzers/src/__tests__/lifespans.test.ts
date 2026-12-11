import { describe, expect, it } from "vitest";
import { presenceStretches, survivalCurve } from "../lifespans.js";

const THRESHOLDS = { "48h": 48, "30d": 720, "1y": 8760 };

describe("survivalCurve", () => {
  it("steps down as attempts end, and leaves one still in force at its age without a step", () => {
    const curve = survivalCurve(
      [
        { hours: 2, ended: true },
        { hours: 2, ended: true },
        { hours: 10, ended: false },
        { hours: 100, ended: true },
      ],
      THRESHOLDS,
    );
    expect(curve.count).toBe(4);
    expect(curve.ended).toBe(3);
    // Two of four ended at 2 hours; the one still in force at 10 hours leaves one at risk, which ends at 100.
    expect(curve.steps).toEqual([
      { hours: 2, share: 0.5 },
      { hours: 100, share: 0 },
    ]);
    expect(curve.standing).toEqual({ hours: 10, share: 0.5 });
    expect(curve.at).toEqual({ "48h": 0.5, "30d": 0, "1y": 0 });
  });

  it("knows nothing past the oldest attempt still in force", () => {
    const curve = survivalCurve(
      [
        { hours: 5, ended: true },
        { hours: 60, ended: false },
      ],
      THRESHOLDS,
    );
    expect(curve.at).toEqual({ "48h": 0.5, "30d": null, "1y": null });
  });

  it("still knows the share at the oldest attempt's own age", () => {
    const curve = survivalCurve(
      [
        { hours: 5, ended: true },
        { hours: 48, ended: false },
      ],
      THRESHOLDS,
    );
    expect(curve.standing).toEqual({ hours: 48, share: 0.5 });
    expect(curve.at).toEqual({ "48h": 0.5, "30d": null, "1y": null });
  });

  it("gives null shares with no attempts, and the thresholds in their own order", () => {
    const curve = survivalCurve([], { "1y": 8760, "48h": 48 });
    expect(curve).toEqual({ count: 0, ended: 0, steps: [], standing: null, at: { "1y": null, "48h": null } });
    expect(Object.keys(curve.at)).toEqual(["1y", "48h"]);
  });

  it("reads no thresholds when none are given", () => {
    expect(survivalCurve([{ hours: 1, ended: true }]).at).toEqual({});
  });
});

describe("presenceStretches", () => {
  const states = [
    { present: false, from: "2020-01-01T00:00:00Z" },
    { present: true, from: "2020-01-11T00:00:00Z" },
    { present: false, from: "2020-01-21T12:00:00Z" },
    { present: true, from: "2020-02-01T00:00:00Z" },
  ];

  it("runs each present state to the next state, and the last to the end", () => {
    expect(presenceStretches(states, "2020-02-04T00:00:00Z")).toEqual([
      { from: "2020-01-11T00:00:00Z", to: "2020-01-21T12:00:00Z", days: 10.5 },
      { from: "2020-02-01T00:00:00Z", to: "2020-02-04T00:00:00Z", days: 3 },
    ]);
  });

  it("gives a negative length when the end comes before the last state", () => {
    expect(presenceStretches(states, "2020-01-31T00:00:00Z").at(-1)?.days).toBe(-1);
  });

  it("is empty when the page never had it", () => {
    expect(presenceStretches([{ present: false, from: "2020-01-01T00:00:00Z" }], "2021-01-01T00:00:00Z")).toEqual([]);
  });
});
