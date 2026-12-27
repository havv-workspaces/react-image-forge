import { describe, expect, it } from "vitest";
import { makeT } from "../i18n";
import { ERROR_KEYS } from "./AiWorkbench";

describe("messages of the AI and sticker tabs", () => {
  it("do not point to options those tabs do not have", () => {
    for (const code of ["worker_crashed", "worker_timeout"]) {
      expect(makeT("en")(ERROR_KEYS[code]!)).not.toMatch(/resize|convert/i);
      expect(makeT("vi")(ERROR_KEYS[code]!)).not.toMatch(/Đổi kích thước|chuyển đổi/);
    }
  });
});
