-- D: the customer taps "on my way" after the ready ring; staff see it.
alter table tickets add column coming_at timestamptz;

-- E: a counter screen facing the customer at the register shows the QR code of
-- the order just created, so they can scan it without a printed receipt.
alter table screens drop constraint screens_kind_check;
alter table screens add constraint screens_kind_check check (kind in ('kitchen', 'waiting', 'counter'));
