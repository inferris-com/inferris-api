# Player visibility and social privacy

The player visibility service uses active nickname assignments, persistent vanish state, current network sessions and the existing Minecraft permission evaluator. Presence requires a current network session and a live proxy instance; no plugin-maintained presence list is authoritative.

The presented name is the active nickname or the player's username. Ordinary viewers cannot resolve a nicked player's actual username or UUID for messaging. They cannot resolve vanished players at all. Ambiguous names fail closed. Visible-target completion is session-owned and does not return persistent IDs. A vanished sender may initiate a DM, but this does not enable discovery or replies to their hidden presence. Delivery rechecks visibility, and reply state binds the displayed name to the underlying identity rather than following nickname changes or alias reassignment.

Permission nodes (assign using the existing permission policy system):
- `inferris.vanish.see`: reveal vanished presence and permit addressing vanished players.
- `inferris.nickname.see`: reveal underlying nicked identities, permit addressing their real names and permit persistent friendships involving nicked players.
- `inferris.friends.bypass`: bypass disabled incoming friend requests, not identity visibility.

The migration registers these nodes but does not grant roles privileges automatically.

## Player-facing endpoints

All `/social` endpoints use the authenticated Minecraft session; they do not accept a caller-supplied viewer. `GET /social/targets` provides names suitable for live completion. `GET /social/friends` returns the existing friendship page with a real-identity username and viewer-relative online state. A nicked or vanished friend appears offline unless the viewer holds the relevant permissions. The cached friendship relation is independent of its uncached presence projection.

`POST /social/friends/request` resolves a name, enforces incoming request preferences, and rejects a concealed nickname with the same error as a disabled inbox. A nicked sender cannot create a persistent relationship that would disclose their real identity to the recipient. Existing relationships can be accepted, declined, cancelled or removed using their known persistent ID. `GET/PUT /social/preferences` control incoming friend requests (default accepting). Administrative `/friends/{playerId}` routes remain trusted service-key operations.

The existing DM endpoint accepts `recipientName`; the legacy UUID target remains supported subject to the same visibility checks. DM responses expose an actual username only to authorized viewers. The raw UUID is omitted for concealed nicknames. Existing persisted ignores remain identity-based and are not a nickname-resolution mechanism.

Redis notifications are internal, trusted proxy routing data. This is a social visibility policy, not a general anonymization boundary for privileged administrative data or all possible behavioral inference.
