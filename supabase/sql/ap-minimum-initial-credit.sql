-- Raise only the minimum for approving an application. Existing accounts and
-- applications are not rewritten. Accept legacy requests from cached builds:
-- they still go through the same $200,000 approval floor on the server.
alter table public.credit_applications
  drop constraint credit_applications_requested_limit_check,
  add constraint credit_applications_requested_limit_check
  check (requested_limit in (100000, 200000));

alter policy "Cliente crea solicitud propia" on public.credit_applications
  with check (
    status = 'pending'
    and approved_limit is null
    and reviewed_by is null
    and reviewed_at is null
    and requested_limit in (100000, 200000)
    and exists (
      select 1 from public.customers c
      where c.id = credit_applications.customer_id and c.user_id = auth.uid()
    )
  );

-- Preserve the existing RPC's authorization, grants, configuration, and logic.
do $migration$
declare
  v_old text := pg_get_functiondef('public.admin_revisar_solicitud_credito(uuid,text,numeric,text)'::regprocedure);
  v_new text;
begin
  v_new := replace(
    v_old,
    'OR p_approved_limit <= 0 THEN',
    'OR p_approved_limit < 200000 OR p_approved_limit::text IN (''NaN'', ''Infinity'', ''-Infinity'') OR p_approved_limit <> trunc(p_approved_limit) THEN'
  );
  if v_new = v_old or position('Debes establecer un cupo aprobado válido.' in v_old) = 0 then
    raise exception 'La función de aprobación cambió; no se aplicó esta migración.';
  end if;
  execute replace(v_new, 'Debes establecer un cupo aprobado válido.',
    'El cupo mínimo para aprobar es $200.000 COP y debe ingresarse en pesos enteros.');
end;
$migration$;
