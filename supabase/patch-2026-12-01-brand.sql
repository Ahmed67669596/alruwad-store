-- إضافة عمود العلامة التجارية (brand) لجدول products (2026-12-01).
-- آمن لإعادة التشغيل: if not exists + UPDATE حسب slug (الخدمات العامة تبقى NULL = «أخرى»).
-- طبّقه في SQL Editor بمشروع Supabase قبل/بعد نشر الكود — الواجهة تتحمل غياب العمود.

alter table public.products add column if not exists brand text;

update public.products set brand = 'ChatGPT' where slug = 'chatgpt-plus';
update public.products set brand = 'Claude' where slug = 'claude-pro';
update public.products set brand = 'Google AI' where slug = 'google-ai-pro';
update public.products set brand = 'Perplexity' where slug = 'perplexity-pro';
update public.products set brand = 'Starlink' where slug = 'starlink-residential';
update public.products set brand = 'Starlink' where slug = 'starlink-roam';
update public.products set brand = 'Free Fire' where slug = 'freefire-direct';
update public.products set brand = 'Free Fire' where slug = 'freefire-manual';
update public.products set brand = 'Free Fire' where slug = 'freefire-vouchers';
update public.products set brand = 'PUBG' where slug = 'pubg-mobile';
update public.products set brand = 'PUBG' where slug = 'pubg-mobile-p';
update public.products set brand = 'Free Fire' where slug = 'freefire-memberships';
update public.products set brand = 'Likee' where slug = 'likee-topup';
update public.products set brand = 'YahlAn' where slug = 'yahlan-chat';
update public.products set brand = 'Clash Royale' where slug = 'clash-royale';
update public.products set brand = 'FC Mobile' where slug = 'fc-mobile';
update public.products set brand = 'Clash of Clans' where slug = 'clash-of-clans';
update public.products set brand = 'eFootball' where slug = 'efootball-coins';
update public.products set brand = 'Free Fire' where slug = 'freefire-airdrop';
update public.products set brand = 'Play Store' where slug = 'play-store-balance';
update public.products set brand = 'Mastercard' where slug = 'mastercard';
update public.products set brand = 'iTunes' where slug = 'itunes-usa';
update public.products set brand = 'Bybit' where slug = 'bybit-topup';
update public.products set brand = 'TikTok' where slug = 'tiktok-coins';

-- تحقق: عدد المنتجات حسب العلامة (الخدمات العامة brand = NULL).
select brand, count(*) from public.products group by brand order by brand;
