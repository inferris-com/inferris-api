import { type Kysely, sql } from "kysely";

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    -- Do not silently discard or rewrite conflicting pre-existing requests.
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM friend_requests r JOIN friendships f
          ON f.player_low_id = LEAST(r.requester_id, r.recipient_id)
          AND f.player_high_id = GREATEST(r.requester_id, r.recipient_id)
        WHERE r.status = 'pending'
      ) THEN
        RAISE EXCEPTION 'Cannot migrate: a pending request already has an accepted friendship';
      END IF;
    END $$;

    CREATE UNIQUE INDEX uq_friend_requests_pending_pair ON friend_requests (
      LEAST(requester_id, recipient_id),
      GREATEST(requester_id, recipient_id)
    )
    WHERE
      status = 'pending';

    CREATE INDEX idx_friend_requests_pending_recipient ON friend_requests (recipient_id, created_at_ms DESC)
    WHERE
      status = 'pending';

    CREATE INDEX idx_friend_requests_pending_requester ON friend_requests (requester_id, created_at_ms DESC)
    WHERE
      status = 'pending';

    CREATE INDEX idx_friendships_high ON friendships (player_high_id);

    -- Older manually-created friendships may have no identifiable origin request.
    ALTER TABLE friendships
    ADD COLUMN request_id UUID NULL UNIQUE REFERENCES friend_requests (id) ON DELETE SET NULL;

    -- Reattach provenance only when exactly one accepted request matches the pair and timestamp.
    WITH
      matching_requests AS (
        SELECT
          f.player_low_id,
          f.player_high_id,
          (array_agg(r.id)) [1] AS request_id
        FROM
          friendships f
          JOIN friend_requests r ON f.player_low_id = LEAST(r.requester_id, r.recipient_id)
          AND f.player_high_id = GREATEST(r.requester_id, r.recipient_id)
          AND r.status = 'accepted'
          AND r.responded_at_ms = f.created_at_ms
        GROUP BY
          f.player_low_id,
          f.player_high_id
        HAVING
          count(*) = 1
      )
    UPDATE friendships f
    SET
      request_id = m.request_id
    FROM
      matching_requests m
    WHERE
      f.player_low_id = m.player_low_id
      AND f.player_high_id = m.player_high_id;
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    ALTER TABLE friendships
    DROP COLUMN request_id;

    DROP INDEX idx_friendships_high;

    DROP INDEX idx_friend_requests_pending_requester;

    DROP INDEX idx_friend_requests_pending_recipient;

    DROP INDEX uq_friend_requests_pending_pair;
  `.execute(db);
}
