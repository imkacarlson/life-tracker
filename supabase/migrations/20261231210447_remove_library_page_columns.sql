-- Last leftovers of the retired Library feature: its two bookkeeping columns on pages
-- (dropping them also drops pages_library_role_check, pages_library_role_idx and
-- pages_one_section_index_per_section_idx), and its notebook type. Nothing reads any of them.
--
-- Page titles, text and locations are not touched. The Library notebook stays, as an
-- ordinary notebook.
alter table public.pages
  drop column if exists library_role,
  drop column if exists library_rebuilt_at;

update public.notebooks set type = 'tracker' where type = 'library';
alter table public.notebooks drop constraint if exists notebooks_type_check;
alter table public.notebooks add constraint notebooks_type_check check (type in ('tracker', 'recipes'));

notify pgrst, 'reload schema';
