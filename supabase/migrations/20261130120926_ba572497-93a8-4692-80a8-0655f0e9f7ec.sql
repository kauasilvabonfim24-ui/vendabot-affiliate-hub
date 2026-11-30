ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS min_price numeric,
  ADD COLUMN IF NOT EXISTS product_condition text,
  ADD COLUMN IF NOT EXISTS sale_details text,
  ADD COLUMN IF NOT EXISTS sale_city text,
  ADD COLUMN IF NOT EXISTS contact_phone text,
  ADD COLUMN IF NOT EXISTS sale_status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS sold_at timestamp with time zone;

COMMENT ON COLUMN public.products.min_price IS 'Preço mínimo privado para negociação de venda direta';
COMMENT ON COLUMN public.products.sale_status IS 'Situação da venda direta: active, paused ou sold';