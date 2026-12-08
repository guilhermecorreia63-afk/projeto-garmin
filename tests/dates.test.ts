import { describe, expect, it } from "vitest";
import { dayKey, shiftDay } from "../src/lib/dates";

describe("datas locais do atleta", () => {
  it("calcula o dia em America/Sao_Paulo, inclusive nas bordas GMT", () => {
    expect(dayKey(new Date("2026-11-13T02:30:00.000Z"))).toBe("2026-11-12");
    expect(dayKey(new Date("2026-11-13T03:00:00.000Z"))).toBe("2026-11-13");
  });

  it("desloca datas sem depender do fuso local do processo", () => {
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
  });
});
