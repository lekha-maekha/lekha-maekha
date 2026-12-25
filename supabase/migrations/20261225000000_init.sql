-- เลขาแม่ค้า: ร้าน สินค้า ออเดอร์ (เวอร์ชันแรก)
create extension if not exists pgcrypto;

create table public.shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,29}$'),
  name text not null check (char_length(name) between 1 and 80),
  phone text check (phone is null or phone ~ '^0[0-9]{8,9}$'),
  promptpay text check (promptpay is null or promptpay ~ '^([0-9]{10}|[0-9]{13})$'),
  bank_name text check (bank_name is null or char_length(bank_name) <= 60),
  bank_account text check (bank_account is null or bank_account ~ '^[0-9]{10,15}$'),
  bank_account_name text check (bank_account_name is null or char_length(bank_account_name) <= 80),
  logo_url text,
  allow_ship boolean not null default true,
  allow_pickup boolean not null default false,
  ship_fee numeric(10,2) not null default 0 check (ship_fee >= 0),
  free_ship_min numeric(10,2) check (free_ship_min is null or free_ship_min > 0),
  note text check (note is null or char_length(note) <= 500),
  open boolean not null default true,
  order_seq int not null default 0,
  created_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  price numeric(10,2) not null check (price >= 0),
  stock int check (stock is null or stock >= 0),
  image_url text,
  detail text check (detail is null or char_length(detail) <= 1000),
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index products_shop on public.products(shop_id, sort, created_at);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  no int not null,
  token text not null default encode(gen_random_bytes(12), 'hex'),
  customer_name text not null,
  phone text not null,
  address text,
  delivery text not null check (delivery in ('ship','pickup')),
  note text,
  items jsonb not null,
  subtotal numeric(10,2) not null,
  ship_fee numeric(10,2) not null default 0,
  total numeric(10,2) not null,
  status text not null default 'pending' check (status in ('pending','slip','paid','shipped','cancelled')),
  slip_path text,
  slip_at timestamptz,
  tracking text,
  paid_at timestamptz,
  shipped_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (shop_id, no)
);
create index orders_shop_time on public.orders(shop_id, created_at desc);

alter table public.shops enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;

create or replace function public.my_shop_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.shops where owner_id = auth.uid()
$$;

create policy shops_owner on public.shops for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy products_owner on public.products for all to authenticated
  using (shop_id = public.my_shop_id()) with check (shop_id = public.my_shop_id());
create policy orders_owner_select on public.orders for select to authenticated
  using (shop_id = public.my_shop_id());
create policy orders_owner_update on public.orders for update to authenticated
  using (shop_id = public.my_shop_id()) with check (shop_id = public.my_shop_id());

-- เจ้าของร้านแก้ได้แค่บางช่องของออเดอร์ และกันไม่ให้เปลี่ยนเลข/ยอด
create or replace function public.orders_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated','anon') then
    if new.shop_id <> old.shop_id or new.no <> old.no or new.token <> old.token
       or new.items <> old.items or new.total <> old.total or new.subtotal <> old.subtotal
       or new.ship_fee <> old.ship_fee or new.created_at <> old.created_at
       or coalesce(new.slip_path,'') <> coalesce(old.slip_path,'') then
      raise exception 'แก้ไขข้อมูลนี้ไม่ได้';
    end if;
    if old.status = 'cancelled' and new.status <> 'cancelled' then
      raise exception 'ออเดอร์ที่ยกเลิกแล้วเปิดใหม่ไม่ได้';
    end if;
  end if;
  if new.status <> old.status then
    if new.status = 'paid' and new.paid_at is null then new.paid_at := now(); end if;
    if new.status = 'shipped' then
      new.shipped_at := coalesce(new.shipped_at, now());
      new.paid_at := coalesce(new.paid_at, now());
    end if;
    if new.status = 'cancelled' then
      new.cancelled_at := now();
      -- คืนสต๊อก
      update public.products p set stock = p.stock + (i->>'qty')::int
        from jsonb_array_elements(old.items) i
        where p.id = (i->>'product_id')::uuid and p.stock is not null;
    end if;
  end if;
  return new;
end $$;
create trigger orders_guard before update on public.orders
  for each row execute function public.orders_guard();

-- สร้างร้าน (สร้างชื่อลิงก์ให้อัตโนมัติ)
create or replace function public.create_shop(p_name text, p_phone text, p_promptpay text)
returns public.shops language plpgsql security definer set search_path = public as $$
declare s public.shops; base text; cand text; n int := 0;
begin
  if auth.uid() is null then raise exception 'กรุณาเข้าสู่ระบบก่อน'; end if;
  select * into s from public.shops where owner_id = auth.uid();
  if found then return s; end if;
  base := lower(regexp_replace(split_part(coalesce((select email from auth.users where id = auth.uid()),''),'@',1), '[^a-z0-9]', '', 'gi'));
  if char_length(base) < 3 then base := 'shop'; end if;
  base := left(base, 20);
  cand := base;
  while exists (select 1 from public.shops where slug = cand) loop
    n := n + 1;
    cand := base || (floor(random() * 900) + 100)::int;
    if n > 20 then cand := 'shop' || substr(md5(random()::text), 1, 8); end if;
  end loop;
  insert into public.shops (owner_id, slug, name, phone, promptpay)
    values (auth.uid(), cand, trim(p_name), nullif(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'),''),
            nullif(regexp_replace(coalesce(p_promptpay,''),'[^0-9]','','g'),''))
    returning * into s;
  return s;
end $$;

-- หน้าร้าน (ลูกค้าเปิดได้โดยไม่ต้องล็อกอิน)
create or replace function public.get_shop(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'slug', s.slug, 'name', s.name, 'phone', s.phone, 'logo_url', s.logo_url,
    'promptpay', s.promptpay, 'bank_name', s.bank_name, 'bank_account', s.bank_account,
    'bank_account_name', s.bank_account_name, 'allow_ship', s.allow_ship, 'allow_pickup', s.allow_pickup,
    'ship_fee', s.ship_fee, 'free_ship_min', s.free_ship_min, 'note', s.note, 'open', s.open,
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'price', p.price,
        'stock', p.stock, 'image_url', p.image_url, 'detail', p.detail) order by p.sort, p.created_at)
      from public.products p where p.shop_id = s.id and p.active), '[]'::jsonb))
  from public.shops s where s.slug = lower(p_slug)
$$;

-- ลูกค้าสั่งซื้อ (คิดราคาจากฐานข้อมูล ไม่เชื่อราคาจากหน้าเว็บ)
create or replace function public.place_order(p_slug text, p_items jsonb, p_name text, p_phone text,
  p_address text, p_delivery text, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.shops; it jsonb; p public.products; q int; lines jsonb := '[]'::jsonb;
  sub numeric := 0; fee numeric := 0; o public.orders; ph text;
begin
  select * into s from public.shops where slug = lower(p_slug) for update;
  if not found then raise exception 'ไม่พบร้านนี้'; end if;
  if not s.open then raise exception 'ร้านปิดรับออเดอร์ชั่วคราว'; end if;
  if char_length(trim(coalesce(p_name,''))) < 1 then raise exception 'กรุณากรอกชื่อ'; end if;
  ph := regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
  if ph !~ '^0[0-9]{8,9}$' then raise exception 'เบอร์โทรไม่ถูกต้อง'; end if;
  if p_delivery not in ('ship','pickup') then raise exception 'กรุณาเลือกวิธีรับสินค้า'; end if;
  if p_delivery = 'ship' and not s.allow_ship then raise exception 'ร้านนี้ไม่มีบริการส่ง'; end if;
  if p_delivery = 'pickup' and not s.allow_pickup then raise exception 'ร้านนี้ไม่มีบริการรับเอง'; end if;
  if p_delivery = 'ship' and char_length(trim(coalesce(p_address,''))) < 10 then raise exception 'กรุณากรอกที่อยู่จัดส่งให้ครบ'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'ยังไม่ได้เลือกสินค้า'; end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'สินค้ามากเกินไป'; end if;
  if (select count(*) from public.orders where shop_id = s.id and phone = ph and created_at > now() - interval '1 minute') >= 3 then
    raise exception 'สั่งถี่เกินไป กรุณารอสักครู่';
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    q := (it->>'qty')::int;
    if q is null or q < 1 or q > 999 then raise exception 'จำนวนสินค้าไม่ถูกต้อง'; end if;
    select * into p from public.products where id = (it->>'id')::uuid and shop_id = s.id and active for update;
    if not found then raise exception 'มีสินค้าที่ร้านปิดขายไปแล้ว กรุณาเปิดหน้าร้านใหม่'; end if;
    if p.stock is not null then
      if p.stock < q then raise exception 'สินค้า "%" เหลือเพียง % ชิ้น', p.name, p.stock; end if;
      update public.products set stock = stock - q where id = p.id;
    end if;
    lines := lines || jsonb_build_object('product_id', p.id, 'name', p.name, 'price', p.price, 'qty', q, 'amount', p.price * q);
    sub := sub + p.price * q;
  end loop;
  if p_delivery = 'ship' then
    fee := case when s.free_ship_min is not null and sub >= s.free_ship_min then 0 else s.ship_fee end;
  end if;
  update public.shops set order_seq = order_seq + 1 where id = s.id returning order_seq into s.order_seq;
  insert into public.orders (shop_id, no, customer_name, phone, address, delivery, note, items, subtotal, ship_fee, total)
    values (s.id, s.order_seq, left(trim(p_name),80), ph, case when p_delivery='ship' then left(trim(p_address),500) end,
            p_delivery, nullif(left(trim(coalesce(p_note,'')),300),''), lines, sub, fee, sub + fee)
    returning * into o;
  return jsonb_build_object('id', o.id, 'token', o.token, 'no', o.no, 'total', o.total);
end $$;

-- ลูกค้าดูออเดอร์ของตัวเอง (ต้องมีรหัสลับของออเดอร์)
create or replace function public.get_order(p_id uuid, p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'no', o.no, 'status', o.status, 'customer_name', o.customer_name, 'phone', o.phone,
    'address', o.address, 'delivery', o.delivery, 'note', o.note, 'items', o.items,
    'subtotal', o.subtotal, 'ship_fee', o.ship_fee, 'total', o.total, 'tracking', o.tracking,
    'has_slip', o.slip_path is not null, 'created_at', o.created_at,
    'shop', jsonb_build_object('name', s.name, 'slug', s.slug, 'phone', s.phone, 'logo_url', s.logo_url,
      'promptpay', s.promptpay, 'bank_name', s.bank_name, 'bank_account', s.bank_account,
      'bank_account_name', s.bank_account_name))
  from public.orders o join public.shops s on s.id = o.shop_id
  where o.id = p_id and o.token = p_token
$$;

revoke all on function public.create_shop(text,text,text) from public, anon;
revoke all on function public.my_shop_id() from public, anon;
grant execute on function public.create_shop(text,text,text) to authenticated;
grant execute on function public.my_shop_id() to authenticated;
grant execute on function public.get_shop(text) to anon, authenticated;
grant execute on function public.place_order(text,jsonb,text,text,text,text,text) to anon, authenticated;
grant execute on function public.get_order(uuid,text) to anon, authenticated;

grant select, insert, update, delete on public.shops, public.products to authenticated, service_role;
grant select, update on public.orders to authenticated;
grant select, insert, update, delete on public.orders to service_role;
revoke all on public.shops, public.products, public.orders from anon;

-- ที่เก็บรูป
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('products', 'products', true, 3145728, array['image/jpeg','image/png','image/webp']),
       ('slips', 'slips', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy products_img_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'products' and (storage.foldername(name))[1] = public.my_shop_id()::text);
create policy products_img_owner_update on storage.objects for update to authenticated
  using (bucket_id = 'products' and (storage.foldername(name))[1] = public.my_shop_id()::text);
create policy products_img_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'products' and (storage.foldername(name))[1] = public.my_shop_id()::text);
create policy slips_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'slips' and (storage.foldername(name))[1] = public.my_shop_id()::text);
