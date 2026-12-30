import { describe, expect, it } from "vitest";
import { pushEndpointSchema } from "../../shared/api.js";
import { reminderDue } from "../../shared/reminders.js";

describe("meal reminders", () => {
  it("are due from the meal time until the window closes", () => {
    expect(reminderDue("08:29")).toBeNull();
    expect(reminderDue("08:30")).toBe("breakfast");
    expect(reminderDue("09:59")).toBe("breakfast");
    expect(reminderDue("10:00")).toBeNull();
    expect(reminderDue("13:05")).toBe("lunch");
    expect(reminderDue("17:35")).toBe("snack");
    expect(reminderDue("21:59")).toBe("dinner");
    expect(reminderDue("00:10")).toBeNull();
  });
  it("only go to real notification services", () => {
    const ok = (url: string) => pushEndpointSchema.safeParse(url).success;
    expect(ok("https://web.push.apple.com/abc")).toBe(true);
    expect(ok("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    for (const bad of ["http://web.push.apple.com/a", "https://localhost/a", "https://web.push.apple.com.evil.test/a", "https://web.push.apple.com:8080/a", "https://169.254.169.254/", "x"]) {
      expect(ok(bad), bad).toBe(false);
    }
  });
});
