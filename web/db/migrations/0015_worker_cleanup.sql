-- The hourly clean-up runs as the worker role. It deletes login codes after two
-- days, expired sessions and finished jobs. The worker may delete those rows and
-- read only the time columns its conditions use, never codes or session hashes.
grant select (created_at), delete on login_codes to nidaa_worker;
grant select (expires_at), delete on sessions to nidaa_worker;
grant delete on jobs to nidaa_worker;
