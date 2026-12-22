-- حلقة القرآن: نفّذ الملف كاملا في Supabase > SQL Editor
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null default '',
  phone text not null default '',
  role text not null default 'student' check (role in ('student','sheikh')),
  start_date date not null default ((now() at time zone 'Africa/Algiers')::date),
  wird_count int not null default 1 check (wird_count between 1 and 16),
  memorized int[] not null default '{}',
  current_thumn int check (current_thumn between 0 and 479),
  current_unit int not null default 1 check (current_unit in (1,2,4,8)),
  current_fixed int[] not null default '{}',
  wird_fixed int[] not null default '{}',
  wird_from date,
  direction text not null default 'desc' check (direction in ('asc','desc')),
  sheikh_note text not null default ''
);
create table public.entries (
  student_id uuid not null references public.profiles on delete cascade,
  kind text not null check (kind in ('wird','ard')),
  due date not null,
  status text not null check (status in ('done','missed','excused')),
  done_on date,
  thumns int[] not null default '{}',
  verdict text check (verdict in ('excellent','good','repeat')),
  note text not null default '',
  primary key (student_id, kind, due)
);

create function public.is_sheikh() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where id = auth.uid() and role = 'sheikh') $$;

create table public.halaqa_invitations (
  code text primary key,
  used_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
alter table public.halaqa_invitations enable row level security;

create function public.new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare requested_role text := coalesce(new.raw_user_meta_data->>'role','student');
declare invitation text := coalesce(new.raw_user_meta_data->>'invitation_code','');
begin
  if requested_role='sheikh' then
    if invitation='' or not exists (
      select 1 from public.halaqa_invitations
      where code=invitation and used_by is null
    ) then raise exception 'رمز دعوة الشيخ غير صحيح أو مستعمل'; end if;
  else
    requested_role := 'student';
  end if;

  insert into public.profiles (id, name, phone, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'name',''),
    coalesce(new.raw_user_meta_data->>'phone',''),
    requested_role
  );

  if requested_role='sheikh' then
    update public.halaqa_invitations set used_by=new.id where code=invitation;
  end if;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.new_user();

-- الطالب لا يستطيع ترقية نفسه ولا تغيير تاريخ بدايته (حتى لا يمحو دينه)
create function public.guard_profile() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.is_sheikh() then
    new.id := old.id; new.role := old.role; new.start_date := old.start_date; new.sheikh_note := old.sheikh_note;
  end if;
  return new;
end $$;
create trigger guard_profile before update on public.profiles for each row execute function public.guard_profile();

-- الطالب لا يعطي نفسه تقييما ولا عذرا، ولا يغير ما حكم فيه الشيخ
create function public.guard_entry() returns trigger language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'Africa/Algiers')::date;
begin
  if auth.uid() is null or public.is_sheikh() then return new; end if;
  if new.status = 'excused' then raise exception 'العذر من الشيخ فقط'; end if;
  if new.due > today or new.due < (select start_date from public.profiles where id = new.student_id) then
    raise exception 'تاريخ غير صالح'; end if;
  if new.kind = 'ard' and extract(isodow from new.due) not in (1,4) then raise exception 'العرض الاثنين والخميس'; end if;
  if tg_op = 'INSERT' then
    -- الإدراج ضمن upsert على سجل موجود: تكمل عملية التحديث الفحص
    new.verdict := null; new.note := '';
  else
    if old.status = 'excused' or old.verdict in ('excellent','good') then raise exception 'سجل معتمد من الشيخ'; end if;
    new.verdict := null; new.note := old.note;
  end if;
  new.done_on := case when new.status = 'done' then today end;
  return new;
end $$;
create trigger guard_entry before insert or update on public.entries for each row execute function public.guard_entry();

alter table public.profiles enable row level security;
alter table public.entries enable row level security;
create policy p_read on public.profiles for select to authenticated
  using (id = auth.uid() or role = 'sheikh' or public.is_sheikh());
create policy p_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_sheikh()) with check (id = auth.uid() or public.is_sheikh());
create policy e_read on public.entries for select to authenticated using (student_id = auth.uid() or public.is_sheikh());
create policy e_insert on public.entries for insert to authenticated with check (student_id = auth.uid() or public.is_sheikh());
create policy e_update on public.entries for update to authenticated
  using (student_id = auth.uid() or public.is_sheikh()) with check (student_id = auth.uid() or public.is_sheikh());

-- موعد حصة العرض (الاثنين والخميس): يقرؤه الجميع ولا يغيّره إلا الشيخ
create table public.halaqa_settings (
  id int primary key default 1 check (id = 1),
  mon_time text not null default '' check (mon_time = '' or mon_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  thu_time text not null default '' check (thu_time = '' or thu_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);
insert into public.halaqa_settings (id) values (1);
alter table public.halaqa_settings enable row level security;
create policy s_read on public.halaqa_settings for select to authenticated using (true);
create policy s_insert on public.halaqa_settings for insert to authenticated with check (public.is_sheikh());
create policy s_update on public.halaqa_settings for update to authenticated using (public.is_sheikh()) with check (public.is_sheikh());

-- بعد أن ينشئ الشيخ حسابه من التطبيق، اجعله شيخا (غيّر البريد):
-- update public.profiles set role = 'sheikh' where id = (select id from auth.users where email = 'sheikh@example.com');

-- للمشاريع التي أُنشئت قبل ميزتي تثبيت الورد واختيار أثمان العرض: نفّذ هذه الأسطر مرة واحدة
-- alter table public.profiles add column if not exists current_fixed int[] not null default '{}';
-- alter table public.profiles add column if not exists wird_fixed int[] not null default '{}';
-- alter table public.profiles add column if not exists wird_from date;

-- للمشاريع التي أُنشئت قبل ميزة موعد العرض: انسخ كتلة halaqa_settings أعلاه (من create table حتى آخر create policy) ونفّذها مرة واحدة

-- أنشئ دعوة لكل شيخ قبل تسجيله. استبدل الرمز بقيمة قوية ثم أعطه للشيخ:
-- insert into public.halaqa_invitations (code) values ('رمز-دعوة-قوي');
