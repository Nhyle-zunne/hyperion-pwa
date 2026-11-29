-- Run as an administrator. Read-only and limited to existing aggregate samples.
-- Set cutover_day to the first UTC sample after the last compaction or major sync
-- change. Restart the observation window after another material change.
-- This covers PostgreSQL growth and writes. Review billed usage and host metrics
-- separately in the Supabase dashboard before approving a plan change.
WITH settings AS (
  SELECT DATE '2026-11-29' AS cutover_day
), daily AS (
  SELECT
    sampled_on,
    measured_at,
    database_bytes,
    storage_bytes,
    measured_at - lag(measured_at) OVER samples AS sample_interval,
    database_bytes - lag(database_bytes) OVER samples AS database_growth_bytes,
    CASE WHEN wal_reset IS NOT DISTINCT FROM lag(wal_reset) OVER samples
      AND wal_bytes >= lag(wal_bytes) OVER samples
      THEN wal_bytes - lag(wal_bytes) OVER samples
    END AS wal_generated_bytes,
    CASE WHEN database_stats_reset IS NOT DISTINCT FROM lag(database_stats_reset) OVER samples
      AND rows_updated >= lag(rows_updated) OVER samples
      THEN rows_updated - lag(rows_updated) OVER samples
    END AS rows_updated_since_previous_sample
  FROM hyperion_ops.free_tier_usage_samples
  CROSS JOIN settings
  WHERE sampled_on >= cutover_day
  WINDOW samples AS (ORDER BY sampled_on)
), scored AS (
  SELECT *, sample_interval BETWEEN interval '23 hours' AND interval '25 hours'
    AND wal_generated_bytes IS NOT NULL
    AND rows_updated_since_previous_sample IS NOT NULL AS full_day
  FROM daily
)
SELECT
  count(*) AS samples,
  count(*) FILTER (WHERE full_day) AS full_days,
  count(*) FILTER (WHERE sample_interval IS NOT NULL AND NOT full_day) AS interrupted_intervals,
  min(sampled_on) AS first_sample,
  max(sampled_on) AS latest_sample,
  round(max(database_bytes) / 1000000.0, 2) AS peak_database_mb,
  round(max(storage_bytes) / 1000000.0, 2) AS peak_storage_mb,
  round(max(database_growth_bytes) FILTER (WHERE full_day) / 1000000.0, 2) AS peak_daily_growth_mb,
  round(avg(database_growth_bytes) FILTER (WHERE full_day) / 1000000.0, 2) AS mean_daily_growth_mb,
  round(max(wal_generated_bytes) FILTER (WHERE full_day) / 1000000.0, 2) AS peak_daily_wal_mb,
  max(rows_updated_since_previous_sample) FILTER (WHERE full_day) AS peak_daily_updates
FROM scored;
