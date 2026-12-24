INSERT INTO tasks(id,owner_id,title,status,created_at,due_date,priority)
SELECT gen_random_uuid(),u.id,'Informe ' || n,
       CASE WHEN n%4 = 0 THEN 'COMPLETED' ELSE 'PENDING' END,
       now()-n*interval '1 minute', current_date + n%61 - 30,
       CASE WHEN n%10 = 0 THEN 'HIGH' ELSE 'NORMAL' END
FROM users u CROSS JOIN generate_series(1,10000) n;
ANALYZE tasks;
EXPLAIN (ANALYZE, BUFFERS)
SELECT id,title FROM tasks WHERE owner_id=(SELECT id FROM users)
AND deleted_at IS NULL AND priority='HIGH' ORDER BY created_at DESC,id LIMIT 31;
EXPLAIN (ANALYZE, BUFFERS)
SELECT id,title FROM tasks WHERE owner_id=(SELECT id FROM users)
AND deleted_at IS NULL AND status='PENDING' AND due_date>current_date
ORDER BY due_date,created_at DESC,id LIMIT 31;
