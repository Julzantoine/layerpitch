-- Import par assistant : la porte accepte aussi des IMAGES (png, jpg, jpeg, webp, 10 Mo au plus chacune), à côté des .wav.
-- Elles servent à habiller un AdReel (filigrane, photo, image du lien) ; un import garde toujours au moins un .wav.
-- Le chemin R2 porte l'extension réelle (la porte contrôle ensuite la signature du fichier, voir assistant-import).
create or replace function public.assistant_clean_filename(p_name text)
returns text language sql immutable
as $$
  select case when c ~* '\.(wav|png|jpe?g|webp)$' and length(c) > length(substring(c from '\.[A-Za-z]+$')) then c else null end
  from (select left(btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]/\\]', '', 'g')), 120) as c) s;
$$;

create or replace function public.assistant_begin_import(p_composer uuid, p_token uuid, p_title text, p_plan jsonb, p_files jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limits jsonb := public.assistant_limits();
  v_import uuid := gen_random_uuid();
  v_files jsonb := '[]'::jsonb;
  v_el jsonb; v_name text; v_size bigint; v_id uuid; v_total bigint := 0; v_n int := 0;
  v_pending_count int; v_pending_bytes bigint; v_ext text; v_wavs int := 0;
begin
  if p_composer is null or not exists (select 1 from public.composer_profiles where id = p_composer) then raise exception 'assistant:unknown_composer'; end if;
  if p_plan is null or jsonb_typeof(p_plan) <> 'object' or octet_length(p_plan::text) > (v_limits->>'max_plan_bytes')::int then raise exception 'assistant:bad_plan'; end if;
  if coalesce(p_plan->>'mode', '') not in ('vertical', 'vertical-random', 'sequential', 'embranchement-vertical', 'static') then raise exception 'assistant:bad_plan'; end if;
  if p_files is null or jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) < 1 then raise exception 'assistant:no_files'; end if;
  if jsonb_array_length(p_files) > (v_limits->>'max_files_per_import')::int then raise exception 'assistant:too_many_files'; end if;

  select count(*), coalesce(sum(total_bytes), 0) into v_pending_count, v_pending_bytes
    from public.pending_imports where composer_id = p_composer and status in ('uploading', 'ready') and expires_at > now();
  if v_pending_count >= (v_limits->>'max_pending_imports')::int then raise exception 'assistant:too_many_imports'; end if;

  for v_el in select * from jsonb_array_elements(p_files) loop
    v_n := v_n + 1;
    if jsonb_typeof(v_el) <> 'object' or jsonb_typeof(v_el->'size') <> 'number' then raise exception 'assistant:bad_file'; end if;
    v_name := public.assistant_clean_filename(v_el->>'name');
    v_size := (v_el->>'size')::bigint;
    if v_name is null then raise exception 'assistant:bad_file_name'; end if;
    if v_size < 1 or v_size > (v_limits->>'max_file_bytes')::bigint then raise exception 'assistant:file_too_big'; end if;
    v_ext := lower(substring(v_name from '\.([A-Za-z]+)$'));
    if v_ext <> 'wav' and v_size > 10485760 then raise exception 'assistant:image_too_big'; end if; -- une image : 10 Mo au plus
    v_total := v_total + v_size;
    if v_ext = 'wav' then v_wavs := v_wavs + 1; end if;
    v_id := gen_random_uuid();
    v_files := v_files || jsonb_build_array(jsonb_build_object(
      'id', v_id, 'name', v_name, 'size', v_size, 'status', 'pending',
      'path', 'incoming/' || p_composer || '/' || v_import || '/' || v_id || '.' || case when v_ext = 'jpeg' then 'jpg' else v_ext end));
  end loop;
  if v_total > (v_limits->>'max_import_bytes')::bigint then raise exception 'assistant:import_too_big'; end if;
  if v_wavs = 0 then raise exception 'assistant:no_files'; end if; -- un import garde au moins un son
  if v_pending_bytes + v_total > (v_limits->>'max_account_bytes')::bigint then raise exception 'assistant:account_quota'; end if;

  insert into public.pending_imports (id, composer_id, token_id, title, plan, files, total_bytes, expires_at)
  values (v_import, p_composer, p_token, left(btrim(coalesce(p_title, '')), 120), p_plan, v_files, v_total,
          now() + ((v_limits->>'pending_days')::int || ' days')::interval);
  return jsonb_build_object('import_id', v_import, 'files', v_files);
end;
$$;
