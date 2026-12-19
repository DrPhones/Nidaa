-- Audit log of owner and staff actions (plan section 8): adding or removing a
-- team member, changing a price, redeeming a reward. Triggers write it in the
-- same transaction as the change, so no code path can skip it. The app role can
-- read and add rows of its own establishment but never change or delete them.

create table audit_events (
  id                bigint generated always as identity primary key,
  establishment_id  uuid not null references establishments (id) on delete restrict,
  -- The signed-in user who made the change (app.user_id); null if none was set.
  actor_user_id     uuid,
  action            text not null check (action in ('staff.added', 'staff.removed', 'item.price_changed', 'reward.redeemed')),
  target_id         uuid,
  details           jsonb not null default '{}'::jsonb check (octet_length(details::text) <= 2000),
  created_at        timestamptz not null default now()
);
create index audit_events_recent_idx on audit_events (establishment_id, created_at desc, id desc);

alter table audit_events enable row level security;
alter table audit_events force row level security;
create policy tenant_read on audit_events
  for select
  using (establishment_id = app_current_establishment());
create policy tenant_insert on audit_events
  for insert
  with check (establishment_id = app_current_establishment());

grant select, insert on audit_events to nidaa_app;

-- Team: the email is read while the membership still exists (before delete),
-- so the log keeps who it was after they leave.
create function audit_membership() returns trigger
  language plpgsql
  as $$
declare
  m memberships;
begin
  if tg_op = 'INSERT' then m := new; else m := old; end if;
  insert into audit_events (establishment_id, actor_user_id, action, target_id, details)
  values (
    m.establishment_id,
    app_current_user(),
    case tg_op when 'INSERT' then 'staff.added' else 'staff.removed' end,
    m.user_id,
    jsonb_build_object('email', (select email from app_users where id = m.user_id), 'role', m.role, 'branch_id', m.branch_id)
  );
  if tg_op = 'INSERT' then return new; else return old; end if;
end $$;

create trigger memberships_audit_insert after insert on memberships
  for each row execute function audit_membership();
create trigger memberships_audit_delete before delete on memberships
  for each row execute function audit_membership();

create function audit_price_change() returns trigger
  language plpgsql
  as $$
begin
  insert into audit_events (establishment_id, actor_user_id, action, target_id, details)
  values (new.establishment_id, app_current_user(), 'item.price_changed', new.id,
          jsonb_build_object('name', new.name_ar, 'from', old.price::text, 'to', new.price::text));
  return new;
end $$;

create trigger menu_items_price_audit after update of price on menu_items
  for each row when (old.price is distinct from new.price) execute function audit_price_change();

create function audit_redemption() returns trigger
  language plpgsql
  as $$
begin
  insert into audit_events (establishment_id, actor_user_id, action, target_id, details)
  values (new.establishment_id, coalesce(app_current_user(), new.redeemed_by), 'reward.redeemed', new.card_id,
          jsonb_build_object('reward', new.reward, 'stamps_used', new.stamps_used));
  return new;
end $$;

create trigger loyalty_redemptions_audit after insert on loyalty_redemptions
  for each row execute function audit_redemption();
