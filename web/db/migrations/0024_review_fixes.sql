-- 0024_review_fixes: what the independent review of the ordering release asked
-- the database to do.

-- An online order nobody accepted for 12 hours is cancelled by the worker's
-- hourly job: its promo use goes back and the shop's own system is told.
create policy worker_release on promo_codes for select to nidaa_worker using (true);
create policy worker_release_write on promo_codes for update to nidaa_worker using (true) with check (true);
grant select (establishment_id, code, uses), update (uses) on promo_codes to nidaa_worker;
grant insert on webhook_deliveries to nidaa_worker;

-- One shop per call, so a large one cannot run into the worker's time limit
-- together with others and stop them from being erased.
create or replace function leaving_shops() returns table (id uuid)
  language sql stable
  set search_path = public
  as $$ select e.id from establishments e where e.deletion_requested_at < now() - interval '30 days' order by e.deletion_requested_at limit 1 $$;

-- A demo shop is open to everyone, so its log goes with its orders: a visitor's
-- words must not stay in it for the next visitor. Real shops' logs stay untouchable.
create or replace function reset_demo_activity(p_establishment uuid) returns void
  language plpgsql security definer
  set search_path = public
  as $$
begin
  perform set_config('app.establishment_id', p_establishment::text, true);
  if not exists (select 1 from establishments where id = p_establishment and is_demo) then
    raise exception 'not a demo shop' using errcode = '42501';
  end if;
  perform erase_shop_activity(p_establishment);
  delete from audit_events where establishment_id = p_establishment;
end $$;

-- Entering a demo shop is counted per visitor like the other public actions.
alter table public_rate drop constraint public_rate_action_check;
alter table public_rate add constraint public_rate_action_check check (action in ('order', 'call', 'card', 'promo', 'demo'));
