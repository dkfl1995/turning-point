import { describe, expect, it } from "vitest";
import { AppError, isAppError } from "@/domain/errors";

describe("isAppError", () => {
  it("recognizes errors thrown by another copy of the class (separate Next.js bundle)", () => {
    // Simulates an AppError created by a duplicated module: same brand, different constructor.
    const brand = Symbol.for("turning-point.AppError");
    class ForeignAppError extends Error {
      readonly [brand] = true;
      code = "NOT_FOUND";
      status = 404;
    }
    const foreign = new ForeignAppError("Story not found.");
    expect(foreign instanceof AppError).toBe(false);
    expect(isAppError(foreign)).toBe(true);
  });

  it("rejects plain errors and non-objects", () => {
    expect(isAppError(new Error("x"))).toBe(false);
    expect(isAppError({ code: "NOT_FOUND" })).toBe(false);
    expect(isAppError(null)).toBe(false);
    expect(isAppError("NOT_FOUND")).toBe(false);
  });

  it("maps codes to HTTP statuses", () => {
    expect(new AppError("UNKNOWN_LEADER", "x").status).toBe(422);
    expect(new AppError("RATE_LIMITED", "x").status).toBe(429);
    expect(new AppError("AI_UNAVAILABLE", "x").status).toBe(503);
  });
});
