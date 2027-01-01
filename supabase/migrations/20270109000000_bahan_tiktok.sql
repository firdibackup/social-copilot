-- What a TikTok film gives a reel to tell, read once by the video worker before the film is offered. Until now a film
-- was offered on its caption alone, and whoever chose a silent one found out after the wait that it can't be made.
alter table public.tiktok_trends
  -- Null: not read yet, so not on the list. The film itself is still never stored.
  add column material text check (char_length(material) <= 4000),
  -- What its subject is looked up under in an encyclopedia; '' for none.
  add column subject text not null default '' check (char_length(subject) <= 80),
  -- Times it couldn't be fetched or read; after a few it is turned down.
  add column read_tries smallint not null default 0;
