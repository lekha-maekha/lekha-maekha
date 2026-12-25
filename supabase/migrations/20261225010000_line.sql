-- เลขาแม่ค้า × LINE OA ของร้าน: เชื่อม OA, ลูกค้าในแชท, ออเดอร์ผูกกับลูกค้า LINE, เปิดบิล
create table public.shop_line (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  token text not null,
  bot_user_id text not null,
  basic_id text,
  bot_name text,
  picture_url text,
  notify_users jsonb not null default '[]'::jsonb,
  reg_code text,
  reg_code_at timestamptz,
  push_customer boolean not null default true,
  connected_at timestamptz not null default now()
);
alter table public.shop_line enable row level security;
revoke all on public.shop_line from anon, authenticated;
grant select, insert, update, delete on public.shop_line to service_role;

create table public.line_users (
  shop_id uuid not null references public.shops(id) on delete cascade,
  user_id text not null,
  display_name text,
  picture_url text,
  last_text text,
  last_seen_at timestamptz not null default now(),
  primary key (shop_id, user_id)
);
create index line_users_seen on public.line_users(shop_id, last_seen_at desc);
alter table public.line_users enable row level security;
create policy line_users_owner on public.line_users for select to authenticated using (shop_id = public.my_shop_id());
grant select on public.line_users to authenticated;
grant select, insert, update, delete on public.line_users to service_role;

alter table public.orders
  add column line_user_id text,
  add column confirm_code text not null default upper(substr(md5(random()::text), 1, 4)),
  add column source text not null default 'web' check (source in ('web','bill')),
  add column seller_notified_at timestamptz,
  alter column phone drop not null;
create index orders_line_user on public.orders(shop_id, line_user_id, created_at desc);

create or replace function public.orders_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated','anon') then
    if new.shop_id <> old.shop_id or new.no <> old.no or new.token <> old.token
       or new.items <> old.items or new.total <> old.total or new.subtotal <> old.subtotal
       or new.ship_fee <> old.ship_fee or new.created_at <> old.created_at
       or coalesce(new.slip_path,'') <> coalesce(old.slip_path,'')
       or coalesce(new.line_user_id,'') <> coalesce(old.line_user_id,'')
       or new.confirm_code <> old.confirm_code or new.source <> old.source then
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
      update public.products p set stock = p.stock + (i->>'qty')::int
        from jsonb_array_elements(old.items) i
        where p.id = (i->>'product_id')::uuid and p.stock is not null;
    end if;
  end if;
  return new;
end $$;

-- แกนกลางการสร้างออเดอร์ (ใช้ทั้งลูกค้าสั่งเอง และแม่ค้าเปิดบิล)
create or replace function public._make_order(s public.shops, p_items jsonb, p_name text, p_phone text,
  p_address text, p_delivery text, p_note text, p_line_user text, p_source text, p_ship_fee numeric)
returns public.orders language plpgsql security definer set search_path = public as $$
declare it jsonb; p public.products; q int; lines jsonb := '[]'::jsonb; sub numeric := 0; fee numeric := 0; o public.orders;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'ยังไม่ได้เลือกสินค้า'; end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'สินค้ามากเกินไป'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    q := (it->>'qty')::int;
    if q is null or q < 1 or q > 999 then raise exception 'จำนวนสินค้าไม่ถูกต้อง'; end if;
    select * into p from public.products where id = (it->>'id')::uuid and shop_id = s.id and (active or p_source = 'bill') for update;
    if not found then raise exception 'มีสินค้าที่ร้านปิดขายไปแล้ว กรุณาเปิดหน้าร้านใหม่'; end if;
    if p.stock is not null then
      if p.stock < q then raise exception 'สินค้า "%" เหลือเพียง % ชิ้น', p.name, p.stock; end if;
      update public.products set stock = stock - q where id = p.id;
    end if;
    lines := lines || jsonb_build_object('product_id', p.id, 'name', p.name, 'price', p.price, 'qty', q, 'amount', p.price * q);
    sub := sub + p.price * q;
  end loop;
  if p_delivery = 'ship' then
    fee := coalesce(p_ship_fee, case when s.free_ship_min is not null and sub >= s.free_ship_min then 0 else s.ship_fee end);
  end if;
  update public.shops set order_seq = order_seq + 1 where id = s.id returning order_seq into s.order_seq;
  insert into public.orders (shop_id, no, customer_name, phone, address, delivery, note, items, subtotal, ship_fee, total, line_user_id, source)
    values (s.id, s.order_seq, left(trim(p_name),80), nullif(p_phone,''), nullif(left(trim(coalesce(p_address,'')),500),''),
            p_delivery, nullif(left(trim(coalesce(p_note,'')),300),''), lines, sub, fee, sub + fee, p_line_user, p_source)
    returning * into o;
  return o;
end $$;
revoke all on function public._make_order(public.shops,jsonb,text,text,text,text,text,text,text,numeric) from public, anon, authenticated;

create or replace function public.place_order(p_slug text, p_items jsonb, p_name text, p_phone text,
  p_address text, p_delivery text, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.shops; o public.orders; ph text;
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
  if (select count(*) from public.orders where shop_id = s.id and phone = ph and created_at > now() - interval '1 minute') >= 3 then
    raise exception 'สั่งถี่เกินไป กรุณารอสักครู่';
  end if;
  o := public._make_order(s, p_items, p_name, ph, case when p_delivery = 'ship' then p_address end, p_delivery, p_note, null, 'web', null);
  return jsonb_build_object('id', o.id, 'token', o.token, 'no', o.no, 'total', o.total);
end $$;

-- แม่ค้าเปิดบิล (ส่งเข้าแชทลูกค้า หรือคัดลอกลิงก์ไปส่งเอง)
create or replace function public.create_bill(p_items jsonb, p_line_user text, p_name text, p_phone text,
  p_address text, p_delivery text, p_ship_fee numeric, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.shops; o public.orders; nm text; ph text;
begin
  select * into s from public.shops where owner_id = auth.uid() for update;
  if not found then raise exception 'กรุณาเข้าสู่ระบบก่อน'; end if;
  if p_delivery not in ('ship','pickup') then raise exception 'กรุณาเลือกวิธีรับสินค้า'; end if;
  if p_line_user is not null and not exists (select 1 from public.line_users where shop_id = s.id and user_id = p_line_user) then
    raise exception 'ไม่พบลูกค้าคนนี้ในแชท';
  end if;
  nm := nullif(trim(coalesce(p_name,'')),'');
  if nm is null and p_line_user is not null then select display_name into nm from public.line_users where shop_id = s.id and user_id = p_line_user; end if;
  if nm is null then nm := 'ลูกค้า'; end if;
  ph := nullif(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'),'');
  if ph is not null and ph !~ '^0[0-9]{8,9}$' then raise exception 'เบอร์โทรไม่ถูกต้อง'; end if;
  if p_ship_fee is not null and p_ship_fee < 0 then raise exception 'ค่าส่งไม่ถูกต้อง'; end if;
  o := public._make_order(s, p_items, nm, ph, case when p_delivery = 'ship' then p_address end, p_delivery, p_note, p_line_user, 'bill', p_ship_fee);
  return jsonb_build_object('id', o.id, 'token', o.token, 'no', o.no, 'total', o.total);
end $$;
revoke all on function public.create_bill(jsonb,text,text,text,text,text,numeric,text) from public, anon;
grant execute on function public.create_bill(jsonb,text,text,text,text,text,numeric,text) to authenticated;

-- ลูกค้าเติมชื่อ/เบอร์/ที่อยู่ในบิลที่ร้านเปิดให้ (ก่อนร้านยืนยันรับเงิน)
create or replace function public.update_order_contact(p_id uuid, p_token text, p_name text, p_phone text, p_address text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders; ph text;
begin
  select * into o from public.orders where id = p_id and token = p_token for update;
  if not found then raise exception 'ไม่พบออเดอร์นี้'; end if;
  if o.status not in ('pending','slip') then raise exception 'ร้านยืนยันออเดอร์แล้ว ติดต่อร้านเพื่อแก้ไข'; end if;
  ph := regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
  if char_length(trim(coalesce(p_name,''))) < 1 then raise exception 'กรุณากรอกชื่อ'; end if;
  if ph !~ '^0[0-9]{8,9}$' then raise exception 'เบอร์โทรไม่ถูกต้อง'; end if;
  if o.delivery = 'ship' and char_length(trim(coalesce(p_address,''))) < 10 then raise exception 'กรุณากรอกที่อยู่จัดส่งให้ครบ'; end if;
  update public.orders set customer_name = left(trim(p_name),80), phone = ph,
    address = case when o.delivery = 'ship' then left(trim(p_address),500) else address end
    where id = p_id;
end $$;
grant execute on function public.update_order_contact(uuid,text,text,text,text) to anon, authenticated;

create or replace function public.get_order(p_id uuid, p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'no', o.no, 'status', o.status, 'customer_name', o.customer_name, 'phone', o.phone,
    'address', o.address, 'delivery', o.delivery, 'note', o.note, 'items', o.items,
    'subtotal', o.subtotal, 'ship_fee', o.ship_fee, 'total', o.total, 'tracking', o.tracking,
    'has_slip', o.slip_path is not null, 'created_at', o.created_at, 'source', o.source,
    'confirm_code', o.confirm_code, 'in_line', o.line_user_id is not null,
    'shop', jsonb_build_object('name', s.name, 'slug', s.slug, 'phone', s.phone, 'logo_url', s.logo_url,
      'promptpay', s.promptpay, 'bank_name', s.bank_name, 'bank_account', s.bank_account,
      'bank_account_name', s.bank_account_name, 'line_basic_id', l.basic_id))
  from public.orders o join public.shops s on s.id = o.shop_id
  left join public.shop_line l on l.shop_id = s.id
  where o.id = p_id and o.token = p_token
$$;

create or replace function public.get_shop(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'slug', s.slug, 'name', s.name, 'phone', s.phone, 'logo_url', s.logo_url,
    'promptpay', s.promptpay, 'bank_name', s.bank_name, 'bank_account', s.bank_account,
    'bank_account_name', s.bank_account_name, 'allow_ship', s.allow_ship, 'allow_pickup', s.allow_pickup,
    'ship_fee', s.ship_fee, 'free_ship_min', s.free_ship_min, 'note', s.note, 'open', s.open,
    'line_basic_id', (select basic_id from public.shop_line where shop_id = s.id),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'price', p.price,
        'stock', p.stock, 'image_url', p.image_url, 'detail', p.detail) order by p.sort, p.created_at)
      from public.products p where p.shop_id = s.id and p.active), '[]'::jsonb))
  from public.shops s where s.slug = lower(p_slug)
$$;
