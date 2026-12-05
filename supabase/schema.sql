create extension if not exists "pgcrypto";

create table if not exists public.shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete cascade,
  shop_name text not null,
  address text,
  gstin text,
  phone text,
  created_at timestamptz not null default now()
);

alter table public.shops
  add column if not exists owner_id uuid references auth.users(id) on delete cascade;

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null,
  category text,
  hsn_code text,
  created_at timestamptz not null default now()
);

create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  size text,
  color text,
  barcode text,
  sku text,
  purchase_price numeric(12, 2) not null default 0,
  selling_price numeric(12, 2) not null default 0,
  stock_qty integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  customer_phone text,
  payment_mode text not null default 'CASH',
  subtotal numeric(12, 2) not null default 0,
  discount_amount numeric(12, 2) not null default 0,
  gst_rate numeric(5, 2) not null default 5,
  gst_amount numeric(12, 2) not null default 0,
  grand_total numeric(12, 2) not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  shop_id uuid not null references public.shops(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  qty integer not null default 1,
  unit_price numeric(12, 2) not null default 0,
  line_total numeric(12, 2) not null default 0
);

create index if not exists idx_shops_owner_id on public.shops(owner_id);
create index if not exists idx_products_shop_id on public.products(shop_id);
create index if not exists idx_variants_shop_id on public.product_variants(shop_id);
create index if not exists idx_variants_barcode on public.product_variants(shop_id, barcode);
create index if not exists idx_invoices_shop_id on public.invoices(shop_id);
create index if not exists idx_invoice_items_invoice_id on public.invoice_items(invoice_id);

alter table public.shops enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;

drop policy if exists "shops_owner_all" on public.shops;
create policy "shops_owner_all" on public.shops
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "products_shop_owner_all" on public.products;
create policy "products_shop_owner_all" on public.products
  for all using (
    exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = auth.uid())
  ) with check (
    exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = auth.uid())
  );

drop policy if exists "variants_shop_owner_all" on public.product_variants;
create policy "variants_shop_owner_all" on public.product_variants
  for all using (
    exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = auth.uid())
  ) with check (
    exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = auth.uid())
  );

drop policy if exists "invoices_shop_owner_all" on public.invoices;
create policy "invoices_shop_owner_all" on public.invoices
  for all using (
    exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = auth.uid())
  ) with check (
    exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = auth.uid())
  );

drop policy if exists "invoice_items_shop_owner_all" on public.invoice_items;
create policy "invoice_items_shop_owner_all" on public.invoice_items
  for all using (
    exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = auth.uid())
  ) with check (
    exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = auth.uid())
  );
