-- ความปลอดภัยข้อมูลลูกค้า
--  1) เบอร์ + ที่อยู่ เข้ารหัส (AES-256) กุญแจอยู่ใน Supabase Vault ไม่อยู่ในตาราง/ไฟล์ dump
--  2) ลบเบอร์ ที่อยู่ สลิป อัตโนมัติ เมื่อส่งของ/ยกเลิกครบ 90 วัน (pg_cron + edge function "purge")
--  3) ลิงก์ออเดอร์ปิดบังเบอร์/ที่อยู่ หลังร้านยืนยันรับเงิน
--  4) ผู้ดูแลระบบต้องผ่านการยืนยัน 2 ชั้น (aal2)
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'lekha_contact_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'lekha_contact_key', 'encrypts orders.contact_enc');
  end if;
  if not exists (select 1 from vault.secrets where name = 'lekha_cron_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'lekha_cron_key', 'pg_cron -> purge edge function');
  end if;
end $$;

-- ------------------------------------------------------------ private helpers (nobody but the owner may call them)
create or replace function public._contact_key() returns text
language plpgsql stable security definer set search_path = '' as $$
declare k text;
begin
  select decrypted_secret into k from vault.decrypted_secrets where name = 'lekha_contact_key';
  if k is null then raise exception 'ระบบเข้ารหัสไม่พร้อม ติดต่อทีมงาน'; end if;
  return k;
end $$;
-- s2k-mode=1: the key is already 256 random bits, so slow key stretching adds nothing but delay
create or replace function public._contact_enc(p_phone text, p_address text) returns bytea
language sql volatile security definer set search_path = '' as $$
  select case when p_phone is null and p_address is null then null else
    extensions.pgp_sym_encrypt(jsonb_build_object('p', p_phone, 'a', p_address)::text, public._contact_key(), 'cipher-algo=aes256, s2k-mode=1') end
$$;
create or replace function public._contact_dec(p_enc bytea, p_key text) returns jsonb
language sql immutable security definer set search_path = '' as $$
  select case when p_enc is null then '{}'::jsonb else extensions.pgp_sym_decrypt(p_enc, p_key)::jsonb end
$$;
create or replace function public._phone_hash(p_phone text) returns text
language sql stable security definer set search_path = '' as $$
  select encode(extensions.hmac(p_phone, public._contact_key(), 'sha256'), 'hex')
$$;
revoke all on function public._contact_key() from public, anon, authenticated, service_role;
revoke all on function public._contact_enc(text, text) from public, anon, authenticated, service_role;
revoke all on function public._contact_dec(bytea, text) from public, anon, authenticated, service_role;
revoke all on function public._phone_hash(text) from public, anon, authenticated, service_role;

-- ------------------------------------------------------------ columns: encrypt, check, then drop the plain text
alter table public.orders
  add column contact_enc bytea,
  add column phone_hash text,
  add column has_phone boolean not null default false,
  add column has_address boolean not null default false,
  add column purged_at timestamptz;

update public.orders set contact_enc = public._contact_enc(phone, address), phone_hash = public._phone_hash(phone),
  has_phone = phone is not null, has_address = address is not null;
do $$ begin
  if exists (select 1 from public.orders o, lateral public._contact_dec(o.contact_enc, public._contact_key()) c
             where (c ->> 'p') is distinct from o.phone or (c ->> 'a') is distinct from o.address) then
    raise exception 'encryption check failed, nothing changed';
  end if;
end $$;
alter table public.orders drop column phone, drop column address;
create index orders_purge on public.orders (status) where purged_at is null;

create or replace function public.orders_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated','anon') then
    if new.shop_id <> old.shop_id or new.no <> old.no or new.token <> old.token
       or new.items <> old.items or new.total <> old.total or new.subtotal <> old.subtotal
       or new.ship_fee <> old.ship_fee or new.created_at <> old.created_at
       or coalesce(new.slip_path,'') <> coalesce(old.slip_path,'')
       or coalesce(new.line_user_id,'') <> coalesce(old.line_user_id,'')
       or new.confirm_code <> old.confirm_code or new.source <> old.source
       or new.contact_enc is distinct from old.contact_enc or new.phone_hash is distinct from old.phone_hash
       or new.has_phone <> old.has_phone or new.has_address <> old.has_address
       or new.purged_at is distinct from old.purged_at then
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

create or replace function public._make_order(s public.shops, p_items jsonb, p_name text, p_phone text,
  p_address text, p_delivery text, p_note text, p_line_user text, p_source text, p_ship_fee numeric)
returns public.orders language plpgsql security definer set search_path = public as $$
declare it jsonb; p public.products; q int; lines jsonb := '[]'::jsonb; sub numeric := 0; fee numeric := 0; o public.orders;
  ph text := nullif(p_phone, ''); ad text := nullif(left(trim(coalesce(p_address, '')), 500), '');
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
  insert into public.orders (shop_id, no, customer_name, contact_enc, phone_hash, has_phone, has_address, delivery, note, items, subtotal, ship_fee, total, line_user_id, source)
    values (s.id, s.order_seq, left(trim(p_name),80), public._contact_enc(ph, ad), public._phone_hash(ph), ph is not null, ad is not null,
            p_delivery, nullif(left(trim(coalesce(p_note,'')),300),''), lines, sub, fee, sub + fee, p_line_user, p_source)
    returning * into o;
  return o;
end $$;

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
  if (select count(*) from public.orders where shop_id = s.id and created_at > now() - interval '1 minute' and phone_hash = public._phone_hash(ph)) >= 3 then
    raise exception 'สั่งถี่เกินไป กรุณารอสักครู่';
  end if;
  o := public._make_order(s, p_items, p_name, ph, case when p_delivery = 'ship' then p_address end, p_delivery, p_note, null, 'web', null);
  return jsonb_build_object('id', o.id, 'token', o.token, 'no', o.no, 'total', o.total);
end $$;

create or replace function public.update_order_contact(p_id uuid, p_token text, p_name text, p_phone text, p_address text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders; ph text; ad text;
begin
  select * into o from public.orders where id = p_id and token = p_token for update;
  if not found then raise exception 'ไม่พบออเดอร์นี้'; end if;
  if o.status not in ('pending','slip') then raise exception 'ร้านยืนยันออเดอร์แล้ว ติดต่อร้านเพื่อแก้ไข'; end if;
  ph := regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
  if char_length(trim(coalesce(p_name,''))) < 1 then raise exception 'กรุณากรอกชื่อ'; end if;
  if ph !~ '^0[0-9]{8,9}$' then raise exception 'เบอร์โทรไม่ถูกต้อง'; end if;
  if o.delivery = 'ship' then
    ad := left(trim(coalesce(p_address,'')), 500);
    if char_length(ad) < 10 then raise exception 'กรุณากรอกที่อยู่จัดส่งให้ครบ'; end if;
  end if;
  update public.orders set customer_name = left(trim(p_name),80), contact_enc = public._contact_enc(ph, ad),
    phone_hash = public._phone_hash(ph), has_phone = true, has_address = ad is not null where id = p_id;
end $$;

-- ลิงก์ลูกค้า: เห็นเบอร์/ที่อยู่เต็มเฉพาะก่อนร้านยืนยันรับเงิน หลังจากนั้นปิดบัง
create or replace function public.get_order(p_id uuid, p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o public.orders; c jsonb := '{}'; ph text; opened boolean;
begin
  select * into o from public.orders where id = p_id and token = p_token;
  if not found then return null; end if;
  opened := o.status in ('pending','slip');
  if o.contact_enc is not null then c := public._contact_dec(o.contact_enc, public._contact_key()); end if;
  ph := c ->> 'p';
  return (select jsonb_build_object(
    'id', o.id, 'no', o.no, 'status', o.status, 'customer_name', o.customer_name,
    'phone', case when opened or ph is null then ph else left(ph, 3) || '-xxx-' || right(ph, 4) end,
    'address', case when opened then c ->> 'a' end,
    'address_hidden', not opened and o.has_address, 'purged', o.purged_at is not null,
    'delivery', o.delivery, 'note', o.note, 'items', o.items,
    'subtotal', o.subtotal, 'ship_fee', o.ship_fee, 'total', o.total, 'tracking', o.tracking,
    'has_slip', o.slip_path is not null, 'created_at', o.created_at, 'source', o.source,
    'confirm_code', o.confirm_code, 'in_line', o.line_user_id is not null,
    'shop', jsonb_build_object('name', s.name, 'slug', s.slug, 'phone', s.phone, 'logo_url', s.logo_url,
      'promptpay', s.promptpay, 'bank_name', s.bank_name, 'bank_account', s.bank_account,
      'bank_account_name', s.bank_account_name, 'line_basic_id', l.basic_id))
  from public.shops s left join public.shop_line l on l.shop_id = s.id where s.id = o.shop_id);
end $$;

-- แม่ค้า: ออเดอร์ของร้านตัวเอง พร้อมเบอร์/ที่อยู่ที่ถอดรหัสแล้ว
create or replace function public.my_orders(p_since timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare k text := public._contact_key(); sid uuid := public.my_shop_id();
begin
  if sid is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) - 'contact_enc' - 'phone_hash' || jsonb_build_object('phone', c ->> 'p', 'address', c ->> 'a') order by x.created_at desc)
    from (select * from public.orders where shop_id = sid and created_at >= p_since order by created_at desc limit 2000) x,
    lateral public._contact_dec(x.contact_enc, k) c), '[]'::jsonb);
end $$;
revoke all on function public.my_orders(timestamptz) from public, anon;
grant execute on function public.my_orders(timestamptz) to authenticated;

-- ลูกค้าขอลบข้อมูล: แม่ค้ากดลบได้เมื่อออเดอร์จบแล้ว (สลิปถูกลบในรอบกลางคืน)
create or replace function public.forget_customer(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.orders set contact_enc = null, phone_hash = null, has_phone = false, has_address = false, purged_at = coalesce(purged_at, now())
    where id = p_id and shop_id = public.my_shop_id() and status in ('shipped','cancelled');
  if not found then raise exception 'ลบได้เฉพาะออเดอร์ที่ส่งแล้วหรือยกเลิกแล้ว'; end if;
end $$;
revoke all on function public.forget_customer(uuid) from public, anon;
grant execute on function public.forget_customer(uuid) to authenticated;

-- ------------------------------------------------------------ 90-day retention
create or replace function public.purge_contacts() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.orders set contact_enc = null, phone_hash = null, has_phone = false, has_address = false, purged_at = now()
    where purged_at is null and ((status = 'shipped' and shipped_at < now() - interval '90 days')
                              or (status = 'cancelled' and cancelled_at < now() - interval '90 days'));
  get diagnostics n = row_count;
  return n;
end $$;
create or replace function public.check_cron_key(p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'lekha_cron_key' and decrypted_secret = p_key)
$$;
revoke all on function public.purge_contacts() from public, anon, authenticated;
revoke all on function public.check_cron_key(text) from public, anon, authenticated;
grant execute on function public.purge_contacts() to service_role;
grant execute on function public.check_cron_key(text) to service_role;

-- 02:10 น. เวลาไทย: ลบเบอร์/ที่อยู่ แล้วเรียก purge ให้ลบไฟล์สลิป
select cron.schedule('lekha-purge', '10 19 * * *', $cron$
  select public.purge_contacts();
  select net.http_post(url := 'https://ihyhhsqqyyithihafmvw.supabase.co/functions/v1/purge', body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-key', (select decrypted_secret from vault.decrypted_secrets where name = 'lekha_cron_key')));
$cron$);

-- ------------------------------------------------------------ admin = 2-step verified only
create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2' and exists (select 1 from public.platform_admins where user_id = auth.uid())
$$;
create or replace function public.admin_gate() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('admin', exists (select 1 from public.platform_admins where user_id = auth.uid()),
    'verified', coalesce(auth.jwt() ->> 'aal', '') = 'aal2')
$$;

-- ------------------------------------------------------------ close functions that visitors never need
revoke all on function public.admin_gate() from public, anon;
revoke all on function public.is_platform_admin() from public, anon;
revoke all on function public.admin_shops() from public, anon;
revoke all on function public.my_billing() from public, anon;
revoke all on function public.shop_active(uuid) from public, anon, authenticated;
revoke all on function public.shop_billing_json(uuid) from public, anon, authenticated;
revoke all on function public.orders_shop_active() from public, anon, authenticated;
grant execute on function public.admin_gate(), public.is_platform_admin(), public.admin_shops(), public.my_billing() to authenticated, service_role;
grant execute on function public.shop_active(uuid), public.shop_billing_json(uuid) to service_role;
