import { describe, expect, it } from "vitest";
import { toResendPayload, type EmailMessage } from "../provider";

const message: EmailMessage = {
  to: "client@example.com",
  subject: "example.com SEO report",
  html: "<p>Report</p>",
  text: "Report",
};

describe("toResendPayload", () => {
  it("omits the attachments field entirely when there are none", () => {
    const payload = toResendPayload(message, "teChia SEO <reports@example.com>");

    expect(payload).not.toHaveProperty("attachments");
    expect(payload.to).toEqual(["client@example.com"]);
    expect(payload.tags).toEqual([{ name: "category", value: "transactional" }]);
  });

  it("passes a base64 attachment through with its filename", () => {
    const payload = toResendPayload(
      {
        ...message,
        attachments: [
          {
            filename: "teChia-SEO-example.com-2026-11-05.pdf",
            content: "JVBERi0xLjc=",
          },
        ],
      },
      "teChia SEO <reports@example.com>",
    );

    expect(payload.attachments).toEqual([
      {
        filename: "teChia-SEO-example.com-2026-11-05.pdf",
        content: "JVBERi0xLjc=",
      },
    ]);
  });
});
