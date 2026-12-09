-- Simpan keputusan admin saat anomali tahunan telah diverifikasi sebagai kejadian yang benar.
BEGIN;

CREATE TABLE IF NOT EXISTS public.ph_lahan_validation_ack (
 kode_wilayah varchar(20) NOT NULL REFERENCES public.kecamatan(kode_wilayah) ON UPDATE CASCADE ON DELETE CASCADE,
 tahun int NOT NULL CHECK(tahun BETWEEN 1900 AND 9999),
 fingerprint text NOT NULL CHECK(length(fingerprint) BETWEEN 1 AND 4096),
 confirmed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
 confirmed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(kode_wilayah,tahun)
);

ALTER TABLE public.ph_lahan_validation_ack ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ph_lahan_validation_ack FROM anon,authenticated;

CREATE OR REPLACE FUNCTION public.ph_lahan_validation_ack_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
 PERFORM public.ph_assert_admin();
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'kode_wilayah',a.kode_wilayah,'tahun',a.tahun,'fingerprint',a.fingerprint,
  'confirmed_at',a.confirmed_at,'confirmed_by_name',p.name
 ) ORDER BY a.tahun DESC,a.kode_wilayah),'[]'::jsonb)
 INTO result
 FROM public.ph_lahan_validation_ack a
 LEFT JOIN public.profiles p ON p.id=a.confirmed_by;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.ph_lahan_validation_ack_save(p_code text,p_year int,p_fingerprint text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=public.ph_assert_admin(); result jsonb; region_name text;
BEGIN
 IF length(trim(coalesce(p_code,''))) NOT BETWEEN 1 AND 20 OR p_year IS NULL OR p_year NOT BETWEEN 1900 AND 9999
  OR length(coalesce(p_fingerprint,'')) NOT BETWEEN 1 AND 4096 THEN
  RAISE EXCEPTION 'Konfirmasi validasi tidak valid.' USING ERRCODE='22023';
 END IF;
 SELECT nama_kecamatan INTO region_name FROM public.kecamatan WHERE kode_wilayah=trim(p_code);
 IF NOT FOUND THEN RAISE EXCEPTION 'Kecamatan tidak ditemukan.' USING ERRCODE='P0002'; END IF;
 INSERT INTO public.ph_lahan_validation_ack(kode_wilayah,tahun,fingerprint,confirmed_by,confirmed_at)
 VALUES(trim(p_code),p_year,p_fingerprint,actor,now())
 ON CONFLICT(kode_wilayah,tahun) DO UPDATE SET
  fingerprint=EXCLUDED.fingerprint,confirmed_by=EXCLUDED.confirmed_by,confirmed_at=EXCLUDED.confirmed_at
 RETURNING jsonb_build_object('kode_wilayah',kode_wilayah,'tahun',tahun,'fingerprint',fingerprint,
  'confirmed_at',confirmed_at,'confirmed_by_name',(SELECT name FROM public.profiles WHERE id=confirmed_by))
 INTO result;
 PERFORM public.ph_log('land_validation_confirm','Mengonfirmasi anomali luas tanam '||region_name||' tahun '||p_year||' sebagai kejadian yang benar.',
  jsonb_build_object('kode_wilayah',trim(p_code),'tahun',p_year,'fingerprint',p_fingerprint));
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.ph_lahan_validation_ack_delete(p_code text,p_year int) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE region_name text; deleted_count int:=0;
BEGIN
 PERFORM public.ph_assert_admin();
 IF length(trim(coalesce(p_code,''))) NOT BETWEEN 1 AND 20 OR p_year IS NULL OR p_year NOT BETWEEN 1900 AND 9999 THEN
  RAISE EXCEPTION 'Konfirmasi validasi tidak valid.' USING ERRCODE='22023';
 END IF;
 DELETE FROM public.ph_lahan_validation_ack WHERE kode_wilayah=trim(p_code) AND tahun=p_year;
 GET DIAGNOSTICS deleted_count=ROW_COUNT;
 IF deleted_count>0 THEN
  SELECT nama_kecamatan INTO region_name FROM public.kecamatan WHERE kode_wilayah=trim(p_code);
  PERFORM public.ph_log('land_validation_unconfirm','Membatalkan konfirmasi anomali luas tanam '||coalesce(region_name,trim(p_code))||' tahun '||p_year||'.',
   jsonb_build_object('kode_wilayah',trim(p_code),'tahun',p_year));
 END IF;
END $$;

DO $$ DECLARE f record; BEGIN
 FOR f IN
  SELECT p.oid::regprocedure signature
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname IN (
   'ph_lahan_validation_ack_list','ph_lahan_validation_ack_save','ph_lahan_validation_ack_delete'
  )
 LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.signature);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f.signature);
 END LOOP;
END $$;

NOTIFY pgrst,'reload schema';
COMMIT;
