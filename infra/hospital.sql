-- Runs once on a new cluster, before the server accepts network connections.
-- Only the application role can log in over TCP. Keep admin access local.
BEGIN;
SET LOCAL log_statement = 'none';
SET LOCAL log_min_error_statement = 'panic';
\getenv hospital_key POSTGRES_PASSWORD
CREATE ROLE hapi LOGIN PASSWORD :'hospital_key';
ALTER DATABASE hapi OWNER TO hapi;
ALTER ROLE postgres PASSWORD NULL;
COMMIT;
