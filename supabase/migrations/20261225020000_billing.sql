-- ค่าบริการเลขาแม่ค้า (ต่อร้าน): แม่ค้าตั้งร้าน/ใส่สินค้าได้ฟรี แต่ต้องชำระก่อนเปิดรับออเดอร์.
-- ผู้ดูแลระบบ (platform_admins) ตั้งราคา ช่องทางรับเงิน และโปรโมชันได้ในหน้า #/admin.

-- ---------------------------------------------------------------------
-- Platform tables
-- ---------------------------------------------------------------------
create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
create policy "admins see themselves" on public.platform_admins for select to authenticated using (user_id = auth.uid());

create table if not exists public.platform_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.platform_settings enable row level security;   -- service_role only

create table if not exists public.platform_secrets (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table public.platform_secrets enable row level security;    -- service_role only

alter table public.shops
  add column if not exists paid_until timestamptz,
  add column if not exists billing_months int,
  add column if not exists promo jsonb,
  add column if not exists stripe_customer text,
  add column if not exists stripe_sub text,
  add column if not exists stripe_sub_status text;

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  method text not null check (method in ('qr', 'card', 'auto', 'admin', 'free')),
  months int not null default 0,
  days int not null default 0,
  price numeric(10,2) not null default 0,
  amount numeric(10,2) not null default 0,
  status text not null default 'pending' check (status in ('pending', 'paid', 'rejected', 'failed')),
  period_from timestamptz,
  period_to timestamptz,
  slip_path text,
  stripe_ref text,
  stripe_sub text,
  promo jsonb,
  note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists payments_shop on public.payments (shop_id, created_at desc);
create unique index if not exists payments_stripe_ref on public.payments (stripe_ref) where stripe_ref is not null;
alter table public.payments enable row level security;
create policy "owner reads own payments" on public.payments for select to authenticated using (owner_id = auth.uid());

insert into storage.buckets (id, name, public) values ('billing-slips', 'billing-slips', false) on conflict (id) do nothing;

grant select, insert, update, delete on public.platform_admins, public.platform_settings, public.platform_secrets, public.payments to service_role;

-- Owners may not change their own billing fields (only service_role functions do).
create or replace function public.shops_billing_protect() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(auth.role(), '') = 'authenticated' then
    new.paid_until := old.paid_until; new.billing_months := old.billing_months; new.promo := old.promo;
    new.stripe_customer := old.stripe_customer; new.stripe_sub := old.stripe_sub; new.stripe_sub_status := old.stripe_sub_status;
  end if;
  return new;
end $$;
drop trigger if exists shops_billing_protect on public.shops;
create trigger shops_billing_protect before update on public.shops for each row execute function public.shops_billing_protect();

-- ---------------------------------------------------------------------
-- Rules
-- ---------------------------------------------------------------------
create or replace function public.billing_cfg() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select value from public.platform_settings where key = 'billing'), '{}'::jsonb)
$$;

create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid())
$$;

-- The shop may take orders: billing switched off, or paid (+ grace days).
create or replace function public.shop_active(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case when coalesce((c ->> 'enabled')::boolean, false) = false then true
              else s.paid_until is not null
                   and now() < s.paid_until + make_interval(days => coalesce((c ->> 'graceDays')::int, 1)) end
    from public.shops s cross join (select public.billing_cfg() as c) x
   where s.id = p_shop
$$;

create or replace function public.shop_billing_json(p_shop uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'enabled', coalesce((c ->> 'enabled')::boolean, false),
    'until', s.paid_until,
    'grace_until', s.paid_until + make_interval(days => coalesce((c ->> 'graceDays')::int, 1)),
    'state', case when coalesce((c ->> 'enabled')::boolean, false) = false then 'off'
                  when s.paid_until is null then 'unpaid'
                  when now() >= s.paid_until + make_interval(days => coalesce((c ->> 'graceDays')::int, 1)) then 'blocked'
                  when now() >= s.paid_until then 'grace'
                  when now() >= s.paid_until - make_interval(days => coalesce((c ->> 'remindDays')::int, 3)) then 'soon'
                  else 'ok' end,
    'months', s.billing_months, 'promo', s.promo, 'created_at', s.created_at,
    'auto', s.stripe_sub is not null and coalesce(s.stripe_sub_status, '') in ('active', 'trialing', 'past_due'),
    'auto_status', s.stripe_sub_status)
    from public.shops s cross join (select public.billing_cfg() as c) x
   where s.id = p_shop
$$;

create or replace function public.my_billing() returns jsonb
language sql stable security definer set search_path = public as $$
  select public.shop_billing_json(id) || jsonb_build_object('shop_id', id, 'name', name)
    from public.shops where owner_id = auth.uid()
$$;

-- Apply a payment: extend paid_until (paid within the grace days = keep the cycle, later = from now).
create or replace function public.billing_apply(p_payment uuid, p_ref text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pay public.payments; s public.shops; c jsonb := public.billing_cfg(); v_base timestamptz; v_to timestamptz;
begin
  select * into pay from public.payments where id = p_payment for update;
  if not found then raise exception 'payment not found'; end if;
  if pay.status = 'paid' then return jsonb_build_object('ok', true, 'already', true, 'until', pay.period_to); end if;
  if pay.status not in ('pending', 'failed') then raise exception 'payment is %', pay.status; end if;
  select * into s from public.shops where id = pay.shop_id for update;
  v_base := s.paid_until;
  if v_base is null or v_base + make_interval(days => coalesce((c ->> 'graceDays')::int, 1)) < now() then v_base := now(); end if;
  v_to := v_base + make_interval(months => pay.months, days => pay.days);
  update public.payments set status = 'paid', paid_at = now(), period_from = v_base, period_to = v_to,
         stripe_ref = coalesce(p_ref, stripe_ref) where id = p_payment;
  if pay.promo is not null and s.promo is null then
    update public.shops set promo = pay.promo || jsonb_build_object('start', v_base,
      'until', case when pay.promo ->> 'kind' = 'free' then v_to
                    else v_base + make_interval(months => coalesce((pay.promo ->> 'months')::int, 0)) end)
     where id = s.id;
  end if;
  update public.shops set paid_until = v_to, billing_months = case when pay.months > 0 then pay.months else billing_months end where id = s.id;
  return jsonb_build_object('ok', true, 'from', v_base, 'until', v_to);
end $$;

create or replace function public.billing_reject(p_payment uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pay public.payments; v_until timestamptz;
begin
  select * into pay from public.payments where id = p_payment for update;
  if not found then raise exception 'payment not found'; end if;
  if pay.status = 'rejected' then return jsonb_build_object('ok', true, 'already', true); end if;
  if pay.status = 'paid' and (pay.months > 0 or pay.days > 0) then
    update public.shops set paid_until = paid_until - make_interval(months => pay.months, days => pay.days)
     where id = pay.shop_id and paid_until is not null returning paid_until into v_until;
    update public.shops set promo = null
     where id = pay.shop_id and promo is not null and pay.period_from is not null
       and (promo ->> 'start')::timestamptz = pay.period_from;
  end if;
  update public.payments set status = 'rejected', reviewed_at = now(),
         note = left(concat_ws(' · ', note, nullif(trim(p_note), '')), 500) where id = p_payment;
  return jsonb_build_object('ok', true, 'until', v_until);
end $$;

create or replace function public.admin_shops() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'เฉพาะผู้ดูแลระบบ'; end if;
  return coalesce((select jsonb_agg(public.shop_billing_json(s.id) || jsonb_build_object(
      'id', s.id, 'name', s.name, 'slug', s.slug, 'phone', s.phone, 'email', u.email,
      'products', (select count(*) from public.products p where p.shop_id = s.id),
      'orders', (select count(*) from public.orders o where o.shop_id = s.id)) order by s.created_at desc)
    from public.shops s join auth.users u on u.id = s.owner_id), '[]'::jsonb);
end $$;

revoke all on function public.billing_apply(uuid, text) from public, anon, authenticated;
revoke all on function public.billing_reject(uuid, text) from public, anon, authenticated;
grant execute on function public.billing_apply(uuid, text) to service_role;
grant execute on function public.billing_reject(uuid, text) to service_role;
revoke all on function public.billing_cfg() from public, anon;
grant execute on function public.billing_cfg() to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Orders only for active shops
-- ---------------------------------------------------------------------
create or replace function public.orders_shop_active() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.shop_active(new.shop_id) then
    if new.source = 'bill' then raise exception 'ร้านยังไม่ได้ชำระค่าบริการเลขาแม่ค้า — ชำระก่อนจึงจะเปิดบิลได้ (เมนู ร้านค้า → ค่าบริการ)'; end if;
    raise exception 'ร้านนี้ยังไม่เปิดรับออเดอร์ทางเว็บ ติดต่อร้านโดยตรงนะคะ';
  end if;
  return new;
end $$;
drop trigger if exists orders_shop_active on public.orders;
create trigger orders_shop_active before insert on public.orders for each row execute function public.orders_shop_active();

create or replace function public.get_shop(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'slug', s.slug, 'name', s.name, 'phone', s.phone, 'logo_url', s.logo_url,
    'promptpay', s.promptpay, 'bank_name', s.bank_name, 'bank_account', s.bank_account,
    'bank_account_name', s.bank_account_name, 'allow_ship', s.allow_ship, 'allow_pickup', s.allow_pickup,
    'ship_fee', s.ship_fee, 'free_ship_min', s.free_ship_min, 'note', s.note, 'open', s.open,
    'active', public.shop_active(s.id),
    'line_basic_id', (select basic_id from public.shop_line where shop_id = s.id),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'price', p.price,
        'stock', p.stock, 'image_url', p.image_url, 'detail', p.detail) order by p.sort, p.created_at)
      from public.products p where p.shop_id = s.id and p.active), '[]'::jsonb))
  from public.shops s where s.slug = lower(p_slug)
$$;
