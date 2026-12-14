-- Signed SPY paper holdings for John and Aurora only. No data deletion or portfolio reset.
alter table public.technical_paper_books drop constraint if exists technical_paper_books_shares_check;
alter table public.technical_paper_books drop constraint if exists technical_paper_books_target_range;
alter table public.technical_paper_books add constraint technical_paper_books_shares_check check (shares >= 0 or strategy in ('john','aurora'));
alter table public.technical_paper_books add constraint technical_paper_books_target_range check (target <= 1 and (target >= 0 or (strategy in ('john','aurora') and target >= -0.2)));
