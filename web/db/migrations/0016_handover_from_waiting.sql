-- A cashier may hand an order over straight from "waiting" when the customer
-- is already at the counter: no "ready" step and so no ring. Everything else is
-- unchanged: orders still only move forward, and a cancelled or collected order
-- never moves again.
create or replace function tickets_check_transition() returns trigger
  language plpgsql
  as $$
begin
  if new.status = old.status then
    return new;
  end if;
  if not (
    (old.status = 'waiting' and new.status in ('ready', 'handed_over', 'cancelled')) or
    (old.status = 'ready'   and new.status in ('seen', 'handed_over', 'cancelled')) or
    (old.status = 'seen'    and new.status in ('handed_over', 'cancelled'))
  ) then
    raise exception 'invalid ticket transition % -> %', old.status, new.status
      using errcode = '23514';
  end if;
  return new;
end $$;
