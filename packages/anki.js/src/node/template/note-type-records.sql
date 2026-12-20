SELECT json_object('kind',kind,'ordinal',ordinal,'name',name,'mtime',mtime,'usn',usn,'config',hex(config)) AS record
FROM (
WITH requested(id) AS (VALUES (?)),
records(kind, ordinal, name, mtime, usn, config) AS (
  SELECT 'model', id, name, mtime_secs, usn, config FROM notetypes WHERE id IN requested
  UNION ALL
  SELECT 'field', ord, name, 0, 0, config FROM fields WHERE ntid IN requested
  UNION ALL
  SELECT 'template', ord, name, mtime_secs, usn, config FROM templates WHERE ntid IN requested
)
  SELECT * FROM records
) ORDER BY kind, ordinal
