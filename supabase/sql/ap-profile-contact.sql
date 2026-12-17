-- Update only the signed-in customer's contact and future delivery defaults.
-- Existing sales and their snapshots are never updated or backfilled.
create function public.ap_profile_update_contact(p_phone text,p_address text,p_city text,p_barrio text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  phone_clean text := btrim(p_phone);
  address_clean text := btrim(p_address);
  city_clean text := btrim(p_city);
  barrio_clean text := btrim(p_barrio);
begin
  if uid is null or not exists (select 1 from public.profiles p where p.id=uid and p.role='customer') then
    raise exception 'No autorizado.' using errcode='42501';
  end if;
  if phone_clean is null or phone_clean !~ '^\+?[0-9 ()-]{7,26}$'
     or length(regexp_replace(phone_clean,'[^0-9]','','g')) not between 7 and 15 then
    raise exception 'Escribe un teléfono válido de 7 a 15 dígitos.' using errcode='22023';
  end if;
  if address_clean is null or length(address_clean) not between 1 and 300 or address_clean ~ '[[:cntrl:]]'
     or city_clean is null or length(city_clean) not between 1 and 120 or city_clean ~ '[[:cntrl:]]'
     or barrio_clean is null or length(barrio_clean) not between 1 and 120 or barrio_clean ~ '[[:cntrl:]]' then
    raise exception 'Completa la dirección, el barrio y la ciudad sin saltos de línea.' using errcode='22023';
  end if;
  update public.customers c set phone=phone_clean,address=address_clean,city=city_clean,barrio=barrio_clean
    where c.user_id=uid;
  if not found then raise exception 'No encontramos el perfil del cliente.' using errcode='P0002'; end if;
end
$$;
revoke all on function public.ap_profile_update_contact(text,text,text,text) from public,anon,authenticated;
grant execute on function public.ap_profile_update_contact(text,text,text,text) to authenticated;

-- A request updates only Auth's pending fields. Mirror the actual sign-in email only
-- when Auth has committed a changed, confirmed email. No API caller chooses a UID.
create schema ap_profile_private;
revoke all on schema ap_profile_private from public,anon,authenticated;
create function ap_profile_private.sync_confirmed_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email is distinct from old.email and new.email_confirmed_at is not null
      and nullif(btrim(new.email),'') is not null then
    update public.customers c set email=new.email where c.user_id=new.id and c.email is distinct from new.email;
  end if;
  return new;
end
$$;
revoke all on function ap_profile_private.sync_confirmed_email() from public,anon,authenticated;
create trigger ap_profile_confirmed_email after update of email on auth.users
for each row when (old.email is distinct from new.email)
execute function ap_profile_private.sync_confirmed_email();
