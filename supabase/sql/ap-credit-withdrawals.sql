begin;

alter table public.credit_applications
  drop constraint credit_applications_status_check,
  add constraint credit_applications_status_check
    check (status in ('pending','approved','rejected','correction_required','cancelled')),
  add column cancelled_at timestamptz;

create function ap_credit_corrections_private.withdraw(
  application_id uuid, expected_status text, expected_review timestamptz
) returns uuid language plpgsql security definer set search_path=''
as $$
declare actor uuid := auth.uid(); withdrawn uuid;
begin
  if actor is null then raise exception 'Debes iniciar sesión.'; end if;
  update public.credit_applications a set status='cancelled',cancelled_at=now(),updated_at=now()
    from public.customers c
    where c.id=a.customer_id and c.user_id=actor and a.id=application_id
      and a.status in ('pending','correction_required') and a.status=expected_status
      and a.reviewed_at is not distinct from expected_review
    returning a.id into withdrawn;
  if withdrawn is null then
    raise exception 'La solicitud cambió y no se pudo cancelar. Actualiza la pantalla.';
  end if;
  return withdrawn;
end
$$;
revoke all on function ap_credit_corrections_private.withdraw(uuid,text,timestamptz) from public,anon;
grant execute on function ap_credit_corrections_private.withdraw(uuid,text,timestamptz) to authenticated;

create function public.ap_cliente_cancelar_solicitud(
  p_application_id uuid, p_expected_status text, p_expected_review timestamptz
) returns uuid language sql security invoker set search_path=''
as $$ select ap_credit_corrections_private.withdraw($1,$2,$3) $$;
revoke all on function public.ap_cliente_cancelar_solicitud(uuid,text,timestamptz) from public,anon;
grant execute on function public.ap_cliente_cancelar_solicitud(uuid,text,timestamptz) to authenticated;
commit;
