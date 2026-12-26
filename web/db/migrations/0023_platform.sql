-- 0023_platform: running the platform itself. Suspending a shop, plans and
-- manual invoices, leaving (transfer, delete), and shops made for demos.

alter table establishments
  add column suspended_at          timestamptz,
  add column suspended_reason      text check (suspended_reason is null or length(suspended_reason) <= 200),
  -- The owner asked to delete the shop: hidden at once, erased after 30 days unless they change their mind.
  add column deletion_requested_at timestamptz,
  -- A shop for showing the product: made-up data, some actions switched off, put back to its start by a reset.
  add column is_demo               boolean not null default false,
  add column demo_reset_at         timestamptz;

-- Every public page finds the shop through this policy, so a suspended or
-- leaving shop disappears from all of them here, whatever the page checks.
drop policy public_by_slug on establishments;
create policy public_by_slug on establishments
  for select
  using (slug = app_public_slug() and suspended_at is null and deletion_requested_at is null);

-- ---- Platform administrators ----

create table platform_admins (
  user_id     uuid primary key references app_users (id) on delete cascade,
  created_at  timestamptz not null default now()
);
alter table platform_admins enable row level security;
create policy own_row on platform_admins for select using (user_id = app_current_user());
grant select on platform_admins to nidaa_app;

-- True only when the server asked for platform mode in this transaction AND the
-- signed-in user is an administrator. An administrator's ordinary pages never set it.
create function app_platform_mode() returns boolean
  language sql stable
  as $$
    select coalesce(current_setting('app.platform', true), '') = '1'
       and exists (select 1 from platform_admins where user_id = app_current_user())
  $$;
grant execute on function app_platform_mode() to nidaa_app;

create table plans (
  id             uuid primary key default gen_random_uuid(),
  name_ar        text not null check (length(btrim(name_ar)) between 1 and 60),
  name_en        text check (name_en is null or length(btrim(name_en)) between 1 and 60),
  monthly_price  numeric(10, 2) not null check (monthly_price >= 0),
  yearly_price   numeric(10, 2) check (yearly_price is null or yearly_price >= 0),
  max_branches   integer check (max_branches is null or max_branches between 1 and 20),
  -- One feature per line, as written by the administrator.
  features_ar    text not null default '' check (length(features_ar) <= 2000),
  features_en    text not null default '' check (length(features_en) <= 2000),
  position       integer not null default 0,
  -- Shown on the public pricing page.
  published      boolean not null default false,
  archived_at    timestamptz,
  created_at     timestamptz not null default now()
);

create table subscriptions (
  establishment_id  uuid primary key references establishments (id) on delete cascade,
  plan_id           uuid references plans (id) on delete restrict,
  status            text not null default 'trial' check (status in ('trial', 'active', 'past_due', 'cancelled')),
  period_ends_on    date,
  updated_at        timestamptz not null default now()
);

-- A record of what a shop was asked to pay and paid. Not a tax invoice.
create table platform_invoices (
  id                uuid primary key default gen_random_uuid(),
  number            bigint generated always as identity unique,
  establishment_id  uuid not null references establishments (id) on delete cascade,
  description       text not null check (length(btrim(description)) between 1 and 200),
  amount            numeric(10, 2) not null check (amount > 0),
  issued_on         date not null default current_date,
  due_on            date,
  paid_at           timestamptz,
  void_at           timestamptz,
  created_at        timestamptz not null default now(),
  check (paid_at is null or void_at is null)
);
create index platform_invoices_establishment on platform_invoices (establishment_id, number desc);

alter table plans enable row level security;
alter table plans force row level security;
create policy public_read on plans for select using (published and archived_at is null);
create policy platform_all on plans using ((select app_platform_mode())) with check ((select app_platform_mode()));
-- A shop sees the plan it is on, published or not.
create policy own_plan on plans for select using (id in (select plan_id from subscriptions));

alter table subscriptions enable row level security;
alter table subscriptions force row level security;
create policy tenant_read on subscriptions for select using (establishment_id = app_current_establishment());
create policy platform_all on subscriptions using ((select app_platform_mode())) with check ((select app_platform_mode()));

alter table platform_invoices enable row level security;
alter table platform_invoices force row level security;
create policy tenant_read on platform_invoices for select using (establishment_id = app_current_establishment());
create policy platform_all on platform_invoices using ((select app_platform_mode())) with check ((select app_platform_mode()));

grant select, insert, update on plans, subscriptions, platform_invoices to nidaa_app;

-- The administrator's list of shops: counts only, never customers' names or
-- what they ordered. The function runs as the owner role, which reads the rows
-- through policies of its own that open in platform mode alone.
do $$
declare
  t text;
begin
  foreach t in array array['establishments', 'branches', 'memberships', 'tickets'] loop
    execute format('create policy platform_counts on %I for select to current_user using ((select app_platform_mode()))', t);
  end loop;
end $$;
create policy platform_suspend on establishments for update to current_user
  using ((select app_platform_mode())) with check ((select app_platform_mode()));

create function platform_shops()
  returns table (id uuid, name text, slug text, business_kind text, created_at timestamptz, is_demo boolean, suspended_at timestamptz,
                 suspended_reason text, deletion_requested_at timestamptz, owner_email text, branches integer, orders_30d integer, last_order_at timestamptz)
  language sql stable security definer
  set search_path = public
  as $$
    select e.id, e.name, e.slug, e.business_kind, e.created_at, e.is_demo, e.suspended_at, e.suspended_reason, e.deletion_requested_at,
           (select min(u.email) from memberships m join app_users u on u.id = m.user_id where m.establishment_id = e.id and m.role = 'owner'),
           (select count(*)::int from branches b where b.establishment_id = e.id and b.closed_at is null),
           (select count(*)::int from tickets t where t.establishment_id = e.id and not t.is_test and t.created_at > now() - interval '30 days'),
           (select max(t.created_at) from tickets t where t.establishment_id = e.id and not t.is_test)
    from establishments e
    where app_platform_mode()
    order by e.created_at desc
    limit 1000
  $$;
revoke execute on function platform_shops() from public;
grant execute on function platform_shops() to nidaa_app;

create function platform_set_suspended(p_establishment uuid, p_reason text) returns boolean
  language plpgsql security definer
  set search_path = public
  as $$
begin
  if not app_platform_mode() then
    raise exception 'platform mode required' using errcode = '42501';
  end if;
  update establishments
     set suspended_at = case when p_reason is null then null else coalesce(suspended_at, now()) end, suspended_reason = p_reason
   where id = p_establishment;
  return found;
end $$;
revoke execute on function platform_set_suspended(uuid, text) from public;
grant execute on function platform_set_suspended(uuid, text) to nidaa_app;

-- ---- Audit ----

alter table audit_events drop constraint audit_events_action_check;
alter table audit_events add constraint audit_events_action_check check (action in (
  'staff.added', 'staff.removed', 'staff.role_changed', 'item.price_changed', 'reward.redeemed',
  'shop.renamed', 'shop.deletion_requested', 'shop.deletion_cancelled', 'branch.closed', 'branch.reopened', 'campaign.sent', 'order.payment_changed'));

create function audit_membership_change() returns trigger
  language plpgsql
  as $$
begin
  insert into audit_events (establishment_id, actor_user_id, action, target_id, details)
  values (new.establishment_id, app_current_user(), 'staff.role_changed', new.user_id,
          jsonb_build_object('email', (select email from app_users where id = new.user_id), 'from', old.role, 'to', new.role));
  return new;
end $$;
create trigger memberships_audit_update after update on memberships
  for each row when (old.role is distinct from new.role) execute function audit_membership_change();

create function audit_shop_change() returns trigger
  language plpgsql
  as $$
begin
  if new.name is distinct from old.name then
    insert into audit_events (establishment_id, actor_user_id, action, target_id, details)
    values (new.id, app_current_user(), 'shop.renamed', new.id, jsonb_build_object('from', old.name, 'to', new.name));
  end if;
  if (new.deletion_requested_at is null) is distinct from (old.deletion_requested_at is null) then
    insert into audit_events (establishment_id, actor_user_id, action, target_id)
    values (new.id, app_current_user(), case when new.deletion_requested_at is null then 'shop.deletion_cancelled' else 'shop.deletion_requested' end, new.id);
  end if;
  return new;
end $$;
create trigger establishments_audit after update of name, deletion_requested_at on establishments
  for each row execute function audit_shop_change();

create function audit_branch_closed() returns trigger
  language plpgsql
  as $$
begin
  insert into audit_events (establishment_id, actor_user_id, action, target_id, details)
  values (new.establishment_id, app_current_user(), case when new.closed_at is null then 'branch.reopened' else 'branch.closed' end, new.id,
          jsonb_build_object('name', new.name));
  return new;
end $$;
create trigger branches_audit_closed after update of closed_at on branches
  for each row when ((old.closed_at is null) is distinct from (new.closed_at is null)) execute function audit_branch_closed();

create function audit_payment() returns trigger
  language plpgsql
  as $$
begin
  insert into audit_events (establishment_id, actor_user_id, action, target_id, details)
  values (new.establishment_id, app_current_user(), 'order.payment_changed', new.id,
          jsonb_build_object('number', new.number, 'from', old.paid_method, 'to', new.paid_method, 'total', new.total::text));
  return new;
end $$;
-- The first payment is the ordinary case; what is worth a record is changing or clearing it afterwards.
create trigger tickets_audit_payment after update of paid_method on tickets
  for each row when (old.paid_method is not null and old.paid_method is distinct from new.paid_method) execute function audit_payment();

create function audit_campaign() returns trigger
  language plpgsql
  as $$
begin
  insert into audit_events (establishment_id, actor_user_id, action, target_id, details)
  values (new.establishment_id, app_current_user(), 'campaign.sent', new.id, jsonb_build_object('title', new.title, 'recipients', new.recipients));
  return new;
end $$;
create trigger campaigns_audit after insert on campaigns
  for each row execute function audit_campaign();

-- ---- Erasing a shop ----

-- Empties one shop in dependency order. Internal: only the two functions below call it.
create function erase_shop_activity(p_establishment uuid) returns void
  language plpgsql
  set search_path = public
  as $$
begin
  perform set_config('app.establishment_id', p_establishment::text, true);
  delete from jobs where establishment_id = p_establishment;
  delete from campaigns where establishment_id = p_establishment;
  delete from ratings where establishment_id = p_establishment;
  delete from loyalty_cards where establishment_id = p_establishment; -- stamps, redemptions and subscriptions go with them
  delete from push_subscriptions where establishment_id = p_establishment;
  delete from tickets where establishment_id = p_establishment; -- items go with them
  delete from service_calls where establishment_id = p_establishment;
  delete from order_counters where establishment_id = p_establishment;
  delete from public_rate where establishment_id = p_establishment;
  delete from item_sold_out where establishment_id = p_establishment;
end $$;
revoke execute on function erase_shop_activity(uuid) from public;

-- The audit log cannot be changed by anyone; only erasing the whole shop removes it.
create policy erase_with_shop on audit_events for delete to current_user using (establishment_id = app_current_establishment());

-- For the worker, hourly: erases shops whose owner asked 30 days ago.
create function erase_leaving_shops() returns integer
  language plpgsql security definer
  set search_path = public
  as $$
declare
  shop uuid;
  erased integer := 0;
begin
  for shop in select id from leaving_shops() loop
    perform erase_shop_activity(shop);
    delete from webhook_endpoints where establishment_id = shop;
    delete from api_keys where establishment_id = shop;
    delete from screens where establishment_id = shop;
    delete from dining_tables where establishment_id = shop;
    delete from promo_codes where establishment_id = shop;
    delete from loyalty_programs where establishment_id = shop;
    delete from menu_imports where establishment_id = shop;
    delete from menu_item_photos where establishment_id = shop;
    delete from menu_items where establishment_id = shop;
    delete from menu_sections where establishment_id = shop;
    delete from memberships where establishment_id = shop;
    delete from branches where establishment_id = shop;
    delete from audit_events where establishment_id = shop;
    delete from establishments where id = shop;
    erased := erased + 1;
  end loop;
  return erased;
end $$;

-- The owner role is bound by row level security like everyone else, so it needs its own narrow view of shops that are due.
create policy leaving on establishments for select to current_user
  using (deletion_requested_at < now() - interval '30 days');
create function leaving_shops() returns table (id uuid)
  language sql stable
  set search_path = public
  as $$ select e.id from establishments e where e.deletion_requested_at < now() - interval '30 days' limit 5 $$;
revoke execute on function leaving_shops() from public;
revoke execute on function erase_leaving_shops() from public;
grant execute on function erase_leaving_shops() to nidaa_worker;

-- Puts a demo shop's orders, cards and ratings back to nothing, before the demo
-- data is written again. Refuses any shop that is not a demo.
create function reset_demo_activity(p_establishment uuid) returns void
  language plpgsql security definer
  set search_path = public
  as $$
begin
  perform set_config('app.establishment_id', p_establishment::text, true);
  if not exists (select 1 from establishments where id = p_establishment and is_demo) then
    raise exception 'not a demo shop' using errcode = '42501';
  end if;
  perform erase_shop_activity(p_establishment);
end $$;
revoke execute on function reset_demo_activity(uuid) from public;
grant execute on function reset_demo_activity(uuid) to nidaa_app, nidaa_worker;

-- A person closes their own account. Refused while they belong to a shop, so no
-- shop loses its last owner this way. The row stays without the email, because
-- a shop's records (who imported a menu, who gave a reward) point to it.
create function close_my_account() returns boolean
  language plpgsql security definer
  set search_path = public
  as $$
declare
  me uuid := app_current_user();
begin
  if me is null or exists (select 1 from memberships where user_id = me) then
    return false;
  end if;
  delete from platform_admins where user_id = me;
  delete from login_codes where email = (select email from app_users where id = me);
  delete from sessions where user_id = me;
  update app_users set email = 'closed-' || me || '@invalid' where id = me;
  return found;
end $$;
revoke execute on function close_my_account() from public;
grant execute on function close_my_account() to nidaa_app;
