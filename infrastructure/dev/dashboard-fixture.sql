-- Run by dashboard-load.mjs after four real registrations in an isolated test project.
-- Keep all constraints, activity and tag triggers enabled. Slot numbers are zero based.
BEGIN;
DO $$
BEGIN
    IF (SELECT count(*) FROM users) <> 4
        OR (SELECT count(DISTINCT name) FROM users WHERE name ~ '^Carga [0-3]$' AND email LIKE 'qa-%@example.org') <> 4
        OR EXISTS (SELECT FROM tasks) OR EXISTS (SELECT FROM projects) THEN
        RAISE EXCEPTION 'La carga requiere el laboratorio vacío y sus cuatro cuentas de prueba';
    END IF;
END $$;
CREATE TEMP TABLE actors ON COMMIT DROP AS
SELECT id, row_number() OVER (ORDER BY name) - 1 AS slot FROM users;
CREATE TEMP TABLE folders ON COMMIT DROP AS
SELECT gen_random_uuid() AS id, a.slot, a.id AS owner_id, kind
FROM actors a CROSS JOIN generate_series(0, 2) kind;
INSERT INTO projects(id, owner_id, name, color, icon)
SELECT id, owner_id, 'Carpeta ' || kind, '#325CC8', 'folder' FROM folders;
INSERT INTO project_members(project_id, user_id, role)
SELECT f.id, a.id, CASE WHEN f.kind = 0 THEN 'EDITOR' ELSE 'VIEWER' END
FROM folders f JOIN actors a ON a.slot = (f.slot + 1 + f.kind) % 4
WHERE f.kind < 2;

-- Interleave owners, tie creation times in groups of twelve, and leave half unassigned.
INSERT INTO tasks(id, owner_id, project_id, title, description, category, tags, status,
                  created_at, deleted_at, priority, due_date)
SELECT lpad(to_hex(n), 32, '0')::uuid, a.id, f.id, 'Informe ' || n,
       CASE WHEN k % 997 = 0 THEN 'Seguimiento zafiro' ELSE 'Revisar los cambios' END,
       CASE WHEN k % 5 = 0 THEN NULL ELSE 'Equipo' END,
       CASE WHEN k % 7 = 0 THEN ARRAY['web','plan'] ELSE ARRAY[]::text[] END,
       CASE WHEN k % 5 = 0 THEN 'COMPLETED' ELSE 'PENDING' END,
       timestamptz '2026-01-01 12:00:00.123456+00' - (k / 3) * interval '1 second',
       CASE WHEN k % 29 = 0 THEN now() END,
       CASE WHEN k % 7 = 0 THEN 'HIGH' WHEN k % 11 = 0 THEN 'LOW' ELSE 'NORMAL' END,
       CASE WHEN k % 13 <> 0 THEN date '2030-05-01' + k % 61 - 30 END
FROM generate_series(0, :rows - 1) n
CROSS JOIN LATERAL (SELECT n / 4 AS k) s
JOIN actors a ON a.slot = n % 4
LEFT JOIN folders f ON f.slot = a.slot AND f.kind = k % 6
ORDER BY n;
COMMIT;
VACUUM ANALYZE tasks;
ANALYZE projects;
ANALYZE project_members;
