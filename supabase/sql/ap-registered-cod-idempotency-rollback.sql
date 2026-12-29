-- Emergency halt of new v94 COD submissions; retain prior request records,
-- status and abandonment for cached clients. Restore authenticated grant to resume.
begin;
revoke execute on function public.ap_registered_cod_create(uuid,jsonb,text,jsonb,boolean,numeric,numeric,boolean,text) from authenticated;
notify pgrst,'reload schema';
commit;
