-- =============================================================================
-- Migration 005: DTMF Keypad Routing for CallColleague Departments
-- Adds optional keypad_digit (e.g. '1', '2', '3', '0', '#') to cc_departments
-- =============================================================================

ALTER TABLE public.cc_departments
    ADD COLUMN IF NOT EXISTS keypad_digit VARCHAR(4);

-- Backfill demo departments with default keypad digits 1 and 2 where null
WITH numbered AS (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY tenant_id ORDER BY id) AS rn
    FROM public.cc_departments
    WHERE keypad_digit IS NULL
)
UPDATE public.cc_departments d
SET keypad_digit = CAST(n.rn AS VARCHAR(4))
FROM numbered n
WHERE d.id = n.id AND n.rn <= 9;
