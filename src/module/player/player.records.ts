import type { Selectable } from "kysely";

import type {
  PlayerBadges,
  PlayerNicknames,
  PlayerProfiles,
  PlayerRanks,
  Players,
  PlayerVanishes,
} from "@/db/types.js";
export type PlayerIdentityRecord = Pick<
  Selectable<Players>,
  "id" | "mojang_id" | "actor_id" | "username"
>;

export type VanishedPlayerRecord = PlayerIdentityRecord &
  Pick<Selectable<PlayerVanishes>, "vanished_at_ms">;

export type PlayerSummaryRecord = PlayerIdentityRecord &
  Pick<Selectable<Players>, "orbs" | "active_channel_key"> & { flags: string };

export type PlayerSearchRecord = PlayerIdentityRecord & Pick<Selectable<Players>, "deleted_at_ms">;

export type PlayerRecord = PlayerSummaryRecord &
  Pick<Selectable<Players>, "last_server_id" | "created_at_ms" | "last_seen_at_ms">;

export type PlayerProfileRecord = Pick<
  Selectable<PlayerProfiles>,
  "bio" | "pronouns" | "featured_badge_id" | "locale" | "preferences"
>;

export type PlayerRankAssignmentRecord = Pick<Selectable<PlayerRanks>, "group_key" | "rank_key">;

export type PlayerBadgeAssignmentRecord = Pick<Selectable<PlayerBadges>, "badge_id">;
export type PlayerNicknameRecord = Selectable<PlayerNicknames>;

export type PlayerDetailsRecord = {
  player: PlayerRecord;
  profile: PlayerProfileRecord | null;
  rankAssignments: PlayerRankAssignmentRecord[];
  badgeAssignments: PlayerBadgeAssignmentRecord[];
};

export type PlayerRankRow = Selectable<PlayerRanks>;
export type PlayerBadgeRow = Selectable<PlayerBadges>;
export type PlayerProfileRow = Selectable<PlayerProfiles>;
