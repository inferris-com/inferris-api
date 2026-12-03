# Network direct messages

Direct messages share `chat_messages` with public chat, using the reserved hidden `direct` channel and a required `recipient_actor_id`. The database prohibits recipients on public messages. Direct messages are persisted before delivery; ordinary chat ingestion, history and metrics exclude them. Rollback refuses to discard existing private history.

All player routes under `/chat-messages/direct` require the existing authenticated Minecraft session and actor. Sender and origin are derived from that session. The API checks fresh current network sessions, recipient vanish state, mutual ignores, incoming-message preferences, accepted friendship when required, sender mute/ban state, actor rate limits and normalized content moderation. Unavailable recipients return a generic error. Preferences default to `everyone`; `friends` and `nobody` are supported. Configure the direct-message blacklist and domain allowlist through `CHAT_DIRECT_BLACKLIST` and `CHAT_DIRECT_ADVERTISEMENT_WHITELIST`.

- POST `/`: send with a UUID producerMessageId, message, and optional recipientPlayerId (omit for reply).
- GET/PUT `/preferences`: own messaging policy.
- GET `/ignores`, PUT/DELETE `/ignores/:otherPlayerId`: own ignore list.
- POST `/:messageId/claim` and `/:messageId/ack`: recipient session delivery protocol.
- GET `/history`: explicitly scoped, audited private moderation history (`chat:direct:read` or wildcard service scope).

The API persists first, then publishes a short-lived Redis notification on `direct-message.events` containing the message ID, target proxy ID and recipient Mojang UUID, never the text. The authenticated target session claims content once; policy and mute checks run again at claim time. The proxy acknowledges after submitting the message to the connected player. Acknowledgement records the last correspondent for both players (24-hour TTL). A send waits approximately two seconds for confirmation and returns `delivered`, `unconfirmed`, or `blocked`. Repeated producer IDs cannot dispatch again. No offline queue or read receipt is promised: transport failure can leave a persisted message without confirmed delivery. Redis delivery envelopes expire after 30 seconds; receipts after five minutes. The conservative vanish rule disallows messaging vanished recipients even for staff.
