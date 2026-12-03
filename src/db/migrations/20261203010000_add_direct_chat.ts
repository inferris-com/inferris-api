import { type Kysely, sql } from "kysely";

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    INSERT INTO
      chat_channels (key, description, is_hidden)
    VALUES
      (
        'direct',
        'Private player-to-player communication',
        TRUE
      );

    ALTER TABLE chat_messages
    ADD COLUMN recipient_actor_id UUID NULL REFERENCES actors (id) ON DELETE RESTRICT;

    ALTER TABLE chat_messages
    ADD CONSTRAINT chk_chat_messages_recipient CHECK (
      (
        channel_key = 'direct'
        AND recipient_actor_id IS NOT NULL
        AND actor_id <> recipient_actor_id
      )
      OR (
        channel_key <> 'direct'
        AND recipient_actor_id IS NULL
      )
    );

    CREATE INDEX idx_chat_messages_recipient_created ON chat_messages (recipient_actor_id, created_at_ms DESC)
    WHERE
      recipient_actor_id IS NOT NULL;

    CREATE TABLE player_message_preferences (
      player_id UUID PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
      policy TEXT NOT NULL DEFAULT 'everyone' CHECK (policy IN ('everyone', 'friends', 'nobody')),
      updated_at_ms BIGINT NOT NULL DEFAULT get_unix_ms ()
    );

    CREATE TABLE player_message_ignores (
      player_id UUID NOT NULL REFERENCES players (id) ON DELETE CASCADE,
      ignored_player_id UUID NOT NULL REFERENCES players (id) ON DELETE CASCADE,
      created_at_ms BIGINT NOT NULL DEFAULT get_unix_ms (),
      PRIMARY KEY (player_id, ignored_player_id),
      CHECK (player_id <> ignored_player_id)
    );
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // Refuse to discard existing private communication history.
  await sql`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM chat_messages WHERE channel_key = 'direct') THEN
        RAISE EXCEPTION 'Cannot remove direct chat while private messages exist';
      END IF;
    END $$;

    DROP TABLE player_message_ignores;

    DROP TABLE player_message_preferences;

    DROP INDEX idx_chat_messages_recipient_created;

    ALTER TABLE chat_messages
    DROP CONSTRAINT chk_chat_messages_recipient,
    DROP COLUMN recipient_actor_id;

    DELETE FROM chat_channels
    WHERE
      key = 'direct';
  `.execute(db);
}
