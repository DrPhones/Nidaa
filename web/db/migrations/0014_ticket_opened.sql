-- The counter screen shows the QR code of the newest open order so its customer
-- can scan it. Once that customer has opened the order page, the code no longer
-- needs to be on the screen; keeping it there lets anyone nearby scan it too.
-- opened_at records the first time the order page (or its status poll) loaded.
alter table tickets add column opened_at timestamptz;

-- The counter screen's query: newest waiting, unopened, non-test order of a branch.
-- Opened orders leave the index, so it holds only the few orders awaiting a scan.
create index tickets_counter_idx on tickets (branch_id, created_at desc)
  where status = 'waiting' and not is_test and opened_at is null;
