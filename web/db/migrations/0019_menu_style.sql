-- 0019_menu_style: how the shop's menu page looks. The owner picks a layout and
-- a light or dark look; the logo, tagline and colour apply to every one of them.
alter table establishments
  add column menu_layout text not null default 'cards' check (menu_layout in ('cards', 'list', 'photos')),
  add column menu_theme  text not null default 'light' check (menu_theme in ('light', 'dark'));

-- nidaa_app already reads and updates establishments within row level security (0001_init, 0012_branding);
-- table grants cover the new columns.
