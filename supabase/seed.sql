insert into public.family_profiles (slug, full_name, role)
values ('super-admin', 'Super Admin', 'super_admin')
on conflict (slug) do nothing;

insert into public.family_profiles (
  slug, full_name, nickname, relationship, birth_date, birthplace,
  school, course, certificate, talents, experience, bio, photo_url, role
) values
  ('edjay', 'Edjay Galaw Tiana', 'EL2x', 'Son', '1999-05-19',
   'Barangay Eday, Columbio, Sultan Kudarat',
   'South East Asian Institute of Technology, Inc. (SEAIT)',
   'Bachelor of Science in Information Technology (BSIT)',
   'NC II in Cookery', 'Singing and coding',
   'Edjay''s talents include singing and coding. He has experience in web and mobile development using PHP, MySQL, JavaScript, Flutter, and Dart. He is also interested in hardware and networking.',
   'Edjay Galaw Tiana, also known as EL2x, is a web and mobile developer currently pursuing a Bachelor of Science in Information Technology (BSIT) degree at South East Asian Institute of Technology, Inc. (SEAIT). He was born on May 19, 1999, in Barangay Eday, Columbio, Sultan Kudarat.',
   'assets/profile-photo.jpg', 'member'),
  ('cherry', 'Cherry Galaw Tiana', 'Chen2x', 'Married', '1993-09-30',
   'Eday, Columbio, Sultan Kudarat',
   'Columbio National High School', null, null, 'Singing',
   null,
   'Cherry Galaw Tiana was born on September 30, 1993. She attended Eday Elementary School and later studied through Grade 7 at Columbio National High School. Her talent is singing. She currently works in Reyad; this is her second time working abroad.',
   'profiles/cherry-galaw-tiana/cherry-galaw-tiana.jpg', 'member')
on conflict (slug) do update set
  full_name = excluded.full_name,
  nickname = excluded.nickname,
  relationship = excluded.relationship,
  birth_date = excluded.birth_date,
  birthplace = excluded.birthplace,
  school = excluded.school,
  course = excluded.course,
  certificate = excluded.certificate,
  talents = excluded.talents,
  experience = excluded.experience,
  bio = excluded.bio,
  photo_url = excluded.photo_url;

insert into public.family_profile_relations (profile_slug, related_slug, related_name, relation_type) values
  ('edjay', null, 'Miguel Gusanan Tiana', 'parent'),
  ('edjay', null, 'Elizabeth Galaw Tiana', 'parent'),
  ('edjay', null, 'Randy Galaw Tiana', 'sibling'),
  ('edjay', null, 'Cherry Galaw Tiana', 'sibling'),
  ('edjay', null, 'Angelie Galaw Tiana', 'sibling'),
  ('edjay', null, 'Johnfry Galaw Tiana', 'sibling'),
  ('cherry', null, 'Miguel Gusanan Tiana', 'parent'),
  ('cherry', null, 'Elizabeth Galaw Tiana', 'parent'),
  ('cherry', null, 'Randy Galaw Tiana', 'sibling'),
  ('cherry', null, 'Angelie Galaw Tiana', 'sibling'),
  ('cherry', null, 'Edjay Galaw Tiana', 'sibling'),
  ('cherry', null, 'Johnfry Galaw Tiana', 'sibling'),
  ('cherry', null, 'Adonis Sakuling Tampungan', 'spouse'),
  ('cherry', null, 'Lovy Joy Tiana Tampungan', 'child'),
  ('cherry', null, 'Inie Joy Tiana Tampungan', 'child')
on conflict (profile_slug, relation_type, related_name) do nothing;

update public.family_profiles as p
set auth_user_id = u.id
from auth.users as u
where p.auth_user_id is null
  and lower(u.email) = lower(p.slug || '.fanyawan-davi-fam@gmail.com');

update public.family_profile_relations as r
set related_slug = p.slug
from public.family_profiles as p
where r.related_slug is null
  and lower(btrim(p.full_name)) = lower(btrim(r.related_name))
  and (
    select count(*)
    from public.family_profiles matching_profile
    where lower(btrim(matching_profile.full_name)) = lower(btrim(r.related_name))
  ) = 1;
