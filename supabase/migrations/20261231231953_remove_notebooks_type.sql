-- Last leftover of the removed Paste Recipe feature: the 'tracker' / 'recipes' notebook type.
-- Nothing reads it any more. Dropping it also drops notebooks_type_check.
--
-- No notebooks, sections or pages are touched. The Recipes notebook stays, as an
-- ordinary notebook.
alter table public.notebooks drop column if exists type;

notify pgrst, 'reload schema';
