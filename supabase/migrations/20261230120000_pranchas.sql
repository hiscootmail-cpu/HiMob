-- =============================================================================
-- Pranchas de surf e de wakeboard (decisão de 30/12/2026)
-- -----------------------------------------------------------------------------
-- - Novos tipos: 'surfboard' (prancha de surf) e 'wakeboard' (prancha de wakeboard).
-- - Só para maiores de 21 anos, como o jetboard (o banco confere na reserva).
-- - Sem preço mínimo por hora: o Host define (o mínimo de R$ 30 vale para os outros tipos).
-- - Wakeboard: o anúncio é só da prancha (lancha ou cabo não incluídos), aviso no site.
-- =============================================================================

alter table public.equipment drop constraint equipment_type_check;
alter table public.equipment
  add constraint equipment_type_check
    check (type in ('scooter', 'ebike', 'eskate', 'jetboard', 'surfboard', 'wakeboard'));

alter table public.equipment drop constraint equipment_hourly_min;
alter table public.equipment
  add constraint equipment_hourly_min
    check (hourly_price is null or hourly_price >= 30 or type in ('surfboard', 'wakeboard'));

/** Maiores de 21 anos: jetboard e pranchas (vale para qualquer forma de criar a reserva). */
create or replace function public.bookings_jetboard_age()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  born date;
begin
  if (select type from public.equipment where id = new.equipment_id) in ('jetboard', 'surfboard', 'wakeboard') then
    select birth_date into born from public.profile_private where id = new.rider_id;
    if born is null then raise exception 'birth_date_required'; end if;
    if born > (new.start_date - interval '21 years')::date then raise exception 'too_young'; end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.bookings_jetboard_age() from public, anon, authenticated;

alter table public.rider_trips drop constraint rider_trips_wants_check;
alter table public.rider_trips
  add constraint rider_trips_wants_check
    check (cardinality(wants) between 1 and 6
           and wants <@ array['scooter', 'ebike', 'eskate', 'jetboard', 'surfboard', 'wakeboard']);

-- Painel → Operação com os seis tipos.
create or replace function public.admin_operations(p_city text default null, p_state text default null, p_country text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_city text := nullif(btrim(coalesce(p_city, '')), '');
  v_state text := nullif(btrim(coalesce(p_state, '')), '');
  v_country text := upper(nullif(btrim(coalesce(p_country, '')), ''));
  result jsonb;
begin
  if not public.is_admin() then raise exception 'not_allowed'; end if;

  with region as (
    -- Cidades do estado/país escolhido (sem filtro de região: null = todas).
    select r.city_key from public.city_regions r
    where (v_state is not null or v_country is not null)
      and (v_state is null or lower(r.state) = lower(v_state))
      and (v_country is null or r.country = v_country)
  ), eq as (
    select e.* from public.equipment e
    where e.review_status = 'approved' and e.is_available
      and (v_city is null or public.same_city(e.city, v_city))
      and ((v_state is null and v_country is null) or public.city_key(e.city) in (select city_key from region))
  ), people as (
    select p.* from public.profiles p
    where p.deleted_at is null
      and (v_city is null or public.same_city(p.city, v_city))
      and ((v_state is null and v_country is null) or public.city_key(p.city) in (select city_key from region))
  ), in_use as (
    select e.type, count(distinct b.equipment_id) as n from public.bookings b
      join public.equipment e on e.id = b.equipment_id
     where b.status = 'active'
       and (v_city is null or public.same_city(e.city, v_city))
       and ((v_state is null and v_country is null) or public.city_key(e.city) in (select city_key from region))
     group by e.type
  )
  select jsonb_build_object(
    'riders', (select count(*) from people),
    'riders_verified', (select count(*) from people where identity_status = 'approved'),
    'hosts', (select count(distinct eq.host_id) from eq join public.profiles p on p.id = eq.host_id and p.deleted_at is null),
    'equipment', (
      select jsonb_object_agg(t.type, jsonb_build_object(
        'published', (select count(*) from eq where eq.type = t.type),
        'with_days', (select count(*) from eq where eq.type = t.type
                        and exists (select 1 from public.equipment_available_days d
                                    where d.equipment_id = eq.id and d.day >= public.today_sp())),
        'in_use', coalesce((select n from in_use where in_use.type = t.type), 0)
      ))
      from (values ('scooter'), ('ebike'), ('eskate'), ('jetboard'), ('surfboard'), ('wakeboard')) as t(type)
    ),
    'pickups_today', (
      select count(*) from public.bookings b join public.equipment e on e.id = b.equipment_id
       where b.status in ('confirmed', 'active') and b.start_date = public.today_sp()
         and (v_city is null or public.same_city(e.city, v_city))
         and ((v_state is null and v_country is null) or public.city_key(e.city) in (select city_key from region))
    ),
    'queue_listings', (select count(*) from public.equipment where review_status = 'pending'),
    'queue_edits', (select count(*) from public.equipment_edits where status = 'pending'),
    'queue_identity', (select count(*) from public.identity_submissions where status = 'pending')
  ) into result;
  return result;
end;
$$;

drop function public.admin_trip_demand(text, text, text);
create function public.admin_trip_demand(p_city text default null, p_state text default null, p_country text default null)
returns table (city text, city_state text, next7 bigint, next30 bigint, next90 bigint,
               wants_scooter bigint, wants_ebike bigint, wants_eskate bigint, wants_jetboard bigint, wants_surfboard bigint, wants_wakeboard bigint, equipment bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_city text := nullif(btrim(coalesce(p_city, '')), '');
  v_state text := nullif(btrim(coalesce(p_state, '')), '');
  v_country text := upper(nullif(btrim(coalesce(p_country, '')), ''));
  today date := public.today_sp();
begin
  if not public.is_admin() then raise exception 'not_allowed'; end if;
  return query
  with trips as (
    select t.* from public.rider_trips t
    join public.profiles p on p.id = t.rider_id and p.deleted_at is null
    where t.until_day >= today and t.from_day <= today + 90
      and (v_city is null or public.same_city(t.city, v_city))
      and (v_state is null or exists (select 1 from public.city_regions r
             where r.city_key = public.city_key(t.city) and lower(r.state) = lower(v_state)))
      and (v_country is null or exists (select 1 from public.city_regions r
             where r.city_key = public.city_key(t.city) and r.country = v_country))
  )
  select min(btrim(t.city)), min(t.city_state),
         count(*) filter (where t.from_day <= today + 7),
         count(*) filter (where t.from_day <= today + 30),
         count(*),
         count(*) filter (where 'scooter' = any (t.wants)),
         count(*) filter (where 'ebike' = any (t.wants)),
         count(*) filter (where 'eskate' = any (t.wants)),
         count(*) filter (where 'jetboard' = any (t.wants)),
         count(*) filter (where 'surfboard' = any (t.wants)),
         count(*) filter (where 'wakeboard' = any (t.wants)),
         (select count(*) from public.equipment e
           where e.review_status = 'approved' and e.is_available and public.city_key(e.city) = public.city_key(min(t.city)))
  from trips t
  group by public.city_key(t.city)
  order by count(*) filter (where t.from_day <= today + 30) desc, count(*) desc, min(t.city)
  limit 50;
end;
$$;

revoke execute on function public.admin_trip_demand(text, text, text) from public, anon;
grant execute on function public.admin_trip_demand(text, text, text) to authenticated;

