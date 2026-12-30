-- Testes: pranchas de surf e de wakeboard (decisão de 30/12/2026).
-- Rodar num banco novo, depois de todas as migrações.
\set ON_ERROR_STOP 1
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(cond, false) then raise exception 'FALHOU: %', msg; end if; raise notice 'OK  %', msg; end $$;
create or replace function pg_temp.fails(sql text, expected text, msg text) returns void language plpgsql as $$
begin execute sql; raise exception 'FALHOU: % (não deu erro)', msg;
exception when others then
  if sqlerrm like 'FALHOU%' then raise; end if;
  if expected is not null and sqlerrm <> expected and sqlstate <> expected then raise exception 'FALHOU: % (erro %: %)', msg, sqlstate, sqlerrm; end if;
  raise notice 'OK  %', msg;
end $$;
set client_min_messages = notice;
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin
  if u is null then perform set_config('role', 'anon', false); perform set_config('request.jwt.claim.sub', '', false);
  else perform set_config('role', 'authenticated', false); perform set_config('request.jwt.claim.sub', u, false); end if;
end $$;

insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'host@exemplo.com', '{"full_name":"Pedro Host","phone":"11955550101"}'),
 ('00000000-0000-0000-0000-00000000000b', 'ana@exemplo.com', '{"full_name":"Ana Rider","phone":"11955550102"}'),
 ('00000000-0000-0000-0000-00000000000c', 'leo@exemplo.com', '{"full_name":"Leo Jovem","phone":"11955550103"}');
update public.profiles set identity_status = 'approved';
-- Pedro também é da equipe (para conferir o Painel → Operação no fim).
update public.profile_private set is_admin = true where id = '00000000-0000-0000-0000-00000000000a';
update public.profile_private set birth_date = '1990-01-01' where id = '00000000-0000-0000-0000-00000000000b';
update public.profile_private set birth_date = (public.today_sp() - interval '19 years')::date where id = '00000000-0000-0000-0000-00000000000c';
create or replace function public.mp_required() returns boolean language sql as $$ select false $$;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.become_host();
-- Prancha de surf por R$ 20/h (sem mínimo) e wakeboard por R$ 25/h.
insert into public.equipment (id, host_id, type, title, description, daily_price, hourly_price, city, area, pickup_time, return_time)
  values ('20000000-0000-0000-0000-000000000001', auth.uid(), 'surfboard', 'Prancha 6''2', 'Ok.', 100, 20, 'Rio de Janeiro', 'Recreio', '08:00', '18:00'),
         ('20000000-0000-0000-0000-000000000002', auth.uid(), 'wakeboard', 'Wake 140', 'Ok.', 120, 25, 'Rio de Janeiro', 'Barra', '08:00', '18:00');
insert into public.equipment_available_days select '20000000-0000-0000-0000-000000000001', public.today_sp() + n from generate_series(1, 6) n;
reset role;
select pg_temp.ok((select count(*) = 2 from public.equipment where type in ('surfboard', 'wakeboard')), 'Host anuncia prancha de surf e de wakeboard, abaixo de R$ 30/h');
update public.equipment set review_status = 'approved';
select pg_temp.fails($$update public.equipment set type = 'canoa' where id = '20000000-0000-0000-0000-000000000001'$$, '23514', 'Tipo fora da lista é recusado');
select pg_temp.fails($$insert into public.equipment (host_id, type, title, description, daily_price, hourly_price, city, area, pickup_time, return_time)
  values ('00000000-0000-0000-0000-00000000000a', 'scooter', 'P', 'Ok.', 100, 20, 'Rio de Janeiro', 'Recreio', '08:00', '18:00')$$, '23514', 'Patinete continua com mínimo de R$ 30/h');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.fails($$select public.request_booking('20000000-0000-0000-0000-000000000001', public.today_sp() + 1, '10:00', public.today_sp() + 1, '12:00')$$, 'too_young', 'Prancha de surf: menor de 21 não reserva');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
create temp table ids (id uuid);
insert into ids values (public.request_booking('20000000-0000-0000-0000-000000000001', public.today_sp() + 1, '10:00', public.today_sp() + 1, '12:00'));
reset role;
select pg_temp.ok((select host_amount = 40 from public.bookings where id = (select id from ids)), 'Maior de 21 reserva a prancha: 2 x R$ 20');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into public.rider_trips (rider_id, city, city_state, from_day, until_day, wants)
  values (auth.uid(), 'Rio de Janeiro', 'RJ', public.today_sp() + 1, public.today_sp() + 5, array['surfboard', 'wakeboard', 'scooter']);
reset role;
select pg_temp.ok((select count(*) = 1 from public.rider_trips where 'wakeboard' = any (wants)), 'Viagem com prancha de surf e de wakeboard');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok((select (public.admin_operations() -> 'equipment' -> 'surfboard' ->> 'published')::int = 1), 'Painel → Operação conta pranchas de surf');
select pg_temp.ok((select wants_surfboard = 1 and wants_wakeboard = 1 from public.admin_trip_demand() where city = 'Rio de Janeiro'), 'Demanda por cidade conta pranchas');
reset role;
