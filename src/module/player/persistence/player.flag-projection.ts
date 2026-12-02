import { sql } from "kysely";

/**
 * Relationally derived flags are owned by their source tables, not players.flags.
 * VANISHED is still an explicitly stored runtime toggle until a separate runtime
 * state source exists. Do not infer it from a session or staff rank.
 */
export const projectedFlagKeys = ["STAFF", "NICKED", "MUTED", "BANNED", "WATCHLISTED"] as const;

function managedFlagMask() {
  return sql<string>`
    (
      SELECT
        coalesce(bit_or(1::bigint << bit_position), 0::bigint)
      FROM
        player_flag_definitions
      WHERE
        flag_key IN (${sql.join(projectedFlagKeys)})
    )
  `;
}

/** Ignore derived bits on writes, including when clients round-trip a response. */
export function storedPlayerFlags(value: string) {
  return sql<string>`
    (
      ${value}::bigint & ~ ${managedFlagMask()}
    )
  `;
}

/**
 * Select against a relation named players exposing id, actor_id, and flags.
 * The mask removes all managed bits
 * first (even inactive definitions), then projects currently true, active flags.
 * Other bits survive unchanged; absent definitions do not invent bit positions.
 */
export function effectivePlayerFlags() {
  return sql<string>`
    (
      SELECT
        (
          players.flags & ~ coalesce(bit_or(1::bigint << d.bit_position), 0::bigint)
        ) | coalesce(
          bit_or(1::bigint << d.bit_position) FILTER (
            WHERE
              d.is_active
              AND CASE d.flag_key
                WHEN 'STAFF' THEN EXISTS (
                  SELECT
                    1
                  FROM
                    player_ranks pr
                    JOIN ranks r ON r.key = pr.rank_key
                    JOIN groups g ON g.key = pr.group_key
                  WHERE
                    pr.player_id = players.id
                    AND r.group_key = pr.group_key
                    AND r.is_active
                    AND (
                      r.is_staff
                      OR g.is_staff
                    )
                )
                WHEN 'NICKED' THEN EXISTS (
                  SELECT
                    1
                  FROM
                    player_nicknames n
                  WHERE
                    n.player_id = players.id
                    AND n.is_active
                )
                WHEN 'MUTED' THEN EXISTS (
                  SELECT
                    1
                  FROM
                    punishments p
                  WHERE
                    p.subject_actor_id = players.actor_id
                    AND p.type = 'mute'
                    AND p.is_active
                    AND p.lifted_cause IS NULL
                    AND (
                      p.ends_at_ms IS NULL
                      OR p.ends_at_ms > get_unix_ms ()
                    )
                )
                WHEN 'BANNED' THEN EXISTS (
                  SELECT
                    1
                  FROM
                    punishments p
                  WHERE
                    p.subject_actor_id = players.actor_id
                    AND p.type = 'ban'
                    AND p.is_active
                    AND p.lifted_cause IS NULL
                    AND (
                      p.ends_at_ms IS NULL
                      OR p.ends_at_ms > get_unix_ms ()
                    )
                )
                WHEN 'WATCHLISTED' THEN EXISTS (
                  SELECT
                    1
                  FROM
                    actor_watchlist_entries w
                  WHERE
                    w.subject_actor_id = players.actor_id
                    AND w.cleared_at_ms IS NULL
                    AND (
                      w.expires_at_ms IS NULL
                      OR w.expires_at_ms > get_unix_ms ()
                    )
                )
                ELSE FALSE
              END
          ),
          0::bigint
        )
      FROM
        player_flag_definitions d
      WHERE
        d.flag_key IN (${sql.join(projectedFlagKeys)})
    )
  `;
}
