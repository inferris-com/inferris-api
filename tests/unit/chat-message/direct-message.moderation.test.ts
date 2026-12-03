import { expect, test } from "@jest/globals";
import { moderateDirectMessage } from "@/module/chat-message/direct-message.moderation.js";

test("direct messages enforce normalized blacklist and allowed domains", () => {
  expect(moderateDirectMessage("ＢＡＤ", ["bad"], [])).toMatchObject({
    verdict: "deny",
    reason: "blacklist",
  });
  expect(moderateDirectMessage("play.example.com", [], ["inferris.com"])).toMatchObject({
    verdict: "deny",
    reason: "advertisement",
  });
  expect(moderateDirectMessage("play.inferris.com", [], ["inferris.com"])).toMatchObject({
    verdict: "allow",
  });
  expect(moderateDirectMessage("8.8.8.8", [], [])).toMatchObject({ verdict: "deny" });
  expect(moderateDirectMessage("192.168.1.1", [], [])).toMatchObject({ verdict: "allow" });
});
