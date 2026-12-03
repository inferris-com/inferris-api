import { type Kysely, sql } from "kysely";

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    CREATE TABLE player_friend_preferences (
      player_id UUID PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
      accepts_requests BOOLEAN NOT NULL DEFAULT TRUE
    );

    INSERT INTO
      permission_nodes (key, description, category)
    VALUES
      (
        'inferris.vanish.see',
        'See vanished players in social interactions',
        'moderation'
      ),
      (
        'inferris.nickname.see',
        'See the true identity of nicked players',
        'moderation'
      ),
      (
        'inferris.friends.bypass',
        'Bypass incoming friend request preferences',
        'moderation'
      )
    ON CONFLICT (key) DO NOTHING;
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DROP TABLE player_friend_preferences`.execute(db);
  // Permission catalog entries may have acquired independent policy assignments.
}
