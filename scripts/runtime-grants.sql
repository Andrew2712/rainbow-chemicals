-- Run with psql as the migration owner in a dedicated application database.
-- psql -v runtime_role=rainbow_app -f scripts/runtime-grants.sql
BEGIN;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO :"runtime_role";
GRANT SELECT ON ALL TABLES IN SCHEMA public TO :"runtime_role";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"runtime_role";
GRANT INSERT, UPDATE ON users, tickets, charges, counters, documents, notifications TO :"runtime_role";
GRANT INSERT, UPDATE, DELETE ON sessions, invitations, rate_windows, drafts TO :"runtime_role";
GRANT INSERT ON files, activity, versions, deliveries TO :"runtime_role";
GRANT INSERT, UPDATE ON workflow_settings TO :"runtime_role";
GRANT INSERT, UPDATE, DELETE ON workflow_drafts, workflow_import_sessions TO :"runtime_role";
GRANT INSERT ON templates, workflow_publications TO :"runtime_role";
COMMIT;

