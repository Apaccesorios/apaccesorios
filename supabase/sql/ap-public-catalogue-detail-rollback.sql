begin;
-- The client can use the old exact catalogue endpoint without an availability
-- assertion if this additive endpoint is unavailable during rollback.
drop function public.ap_public_catalogue_detail(uuid);
commit;
