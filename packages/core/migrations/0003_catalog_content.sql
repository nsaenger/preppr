-- Content per counted unit (e.g. 1 can = 400 g), needed to turn per-100 g nutrition into totals.
alter table catalog_item add column content jsonb;
alter table catalog_submission add column content jsonb;
