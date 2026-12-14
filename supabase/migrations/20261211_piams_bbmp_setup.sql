-- ============================================================
-- PIAMS / STILL POINT — Complete Idempotent Schema + Bengaluru BBMP Seed
-- Run this entire script in the Supabase SQL Editor to resolve:
--   PGRST205: Could not find table 'public.*' in the schema cache
--   PGRST202: Could not find function public.route_issue_to_authority
--   NoSuchBucket: infrastructure-media
-- ============================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS vector;

-- 2. CUSTOM ENUMS (idempotent)
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('user', 'official');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE asset_type AS ENUM ('road', 'bus_stop', 'footpath', 'overbridge');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE issue_status AS ENUM ('Reported', 'In Progress', 'Repair Claimed', 'Escalated', 'Verified Closed');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE media_stage AS ENUM ('before', 'progress', 'after');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE defect_category AS ENUM (
    'Pothole',
    'Broken Footpath Slab',
    'Damaged Bus Shelter',
    'Missing Railing',
    'Lighting Failure',
    'Drainage Blockage'
  );
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE audit_verdict AS ENUM ('Resolved', 'Partially Patched', 'Unresolved');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

-- 3. CORE TABLES
CREATE TABLE IF NOT EXISTS public.authorities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department_name text NOT NULL,
  ward_name text NOT NULL,
  ward_polygon geometry(Polygon, 4326),
  contact_name text NOT NULL,
  email text NOT NULL,
  phone text,
  portal_url text,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  role user_role NOT NULL DEFAULT 'user',
  authority_id uuid REFERENCES public.authorities(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  asset_type asset_type NOT NULL,
  geom geometry(Point, 4326) NOT NULL,
  authority_id uuid REFERENCES public.authorities(id) ON DELETE SET NULL,
  condition_score int CHECK (condition_score BETWEEN 1 AND 100) DEFAULT 100,
  status text DEFAULT 'Active',
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id uuid REFERENCES public.assets(id) ON DELETE SET NULL,
  reported_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  authority_id uuid REFERENCES public.authorities(id) ON DELETE SET NULL,
  category defect_category NOT NULL,
  severity int NOT NULL CHECK (severity BETWEEN 1 AND 4),
  status issue_status NOT NULL DEFAULT 'Reported',
  ai_raw_json jsonb,
  human_final_json jsonb,
  geom geometry(Point, 4326),
  sla_due_at timestamptz,
  escalation_count int DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id uuid REFERENCES public.issues(id) ON DELETE CASCADE,
  file_url text NOT NULL,
  stage media_stage NOT NULL DEFAULT 'before',
  captured_at timestamptz DEFAULT now(),
  exif_geom geometry(Point, 4326),
  embedding vector(512),
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.status_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id uuid REFERENCES public.issues(id) ON DELETE CASCADE,
  prev_status issue_status,
  new_status issue_status NOT NULL,
  audit_verdict audit_verdict,
  audit_confidence float CHECK (audit_confidence BETWEEN 0 AND 1),
  notes text,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id uuid REFERENCES public.issues(id) ON DELETE CASCADE,
  to_email text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  sent_at timestamptz,
  status text DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  resend_id text,
  created_at timestamptz DEFAULT now()
);

-- 4. INDEXES
CREATE INDEX IF NOT EXISTS idx_assets_geom ON public.assets USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_authorities_polygon ON public.authorities USING GIST (ward_polygon);
CREATE INDEX IF NOT EXISTS idx_issues_geom ON public.issues USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_issues_status ON public.issues (status);
CREATE INDEX IF NOT EXISTS idx_issues_authority ON public.issues (authority_id);
CREATE INDEX IF NOT EXISTS idx_issues_reported_by ON public.issues (reported_by);
CREATE INDEX IF NOT EXISTS idx_media_issue ON public.media (issue_id);
CREATE INDEX IF NOT EXISTS idx_status_updates_issue ON public.status_updates (issue_id);

-- 5. POSTGIS WARD ROUTING RPC
CREATE OR REPLACE FUNCTION public.route_issue_to_authority(lat double precision, lng double precision)
RETURNS TABLE (
  authority_id uuid,
  department_name text,
  ward_name text,
  contact_name text,
  email text,
  phone text,
  portal_url text
) LANGUAGE sql STABLE AS $$
  SELECT
    a.id AS authority_id,
    a.department_name,
    a.ward_name,
    a.contact_name,
    a.email,
    a.phone,
    a.portal_url
  FROM public.authorities a
  WHERE ST_Contains(
    a.ward_polygon,
    ST_SetSRID(ST_MakePoint(lng, lat), 4326)
  )
  LIMIT 1;
$$;

-- 6. SAFE TRIGGERS (NULLIF guards empty authority_id during Citizen sign-up)
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS issues_updated_at ON public.issues;
CREATE TRIGGER issues_updated_at
  BEFORE UPDATE ON public.issues
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  -- Security: self-signup always creates a 'user' (Public Citizen) profile.
  -- Official accounts must be provisioned by an administrator via service role.
  INSERT INTO public.profiles (id, full_name, role, authority_id)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(NEW.raw_user_meta_data->>'full_name', ''), NEW.email, 'Civic Citizen'),
    'user'::user_role,
    NULL
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- 7. ROW-LEVEL SECURITY POLICIES (idempotent)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.authorities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.status_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbox ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public profiles are viewable by everyone" ON public.profiles;
CREATE POLICY "Public profiles are viewable by everyone"
  ON public.profiles FOR SELECT USING (true);

DROP POLICY IF EXISTS "Users can insert their own profile" ON public.profiles;
CREATE POLICY "Users can insert their own profile"
  ON public.profiles FOR INSERT WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE USING (auth.uid() = id);

DROP POLICY IF EXISTS "Authorities are viewable by everyone" ON public.authorities;
CREATE POLICY "Authorities are viewable by everyone"
  ON public.authorities FOR SELECT USING (true);

DROP POLICY IF EXISTS "Assets are viewable by everyone" ON public.assets;
CREATE POLICY "Assets are viewable by everyone"
  ON public.assets FOR SELECT USING (true);

DROP POLICY IF EXISTS "Issues are viewable by everyone" ON public.issues;
CREATE POLICY "Issues are viewable by everyone"
  ON public.issues FOR SELECT USING (true);

DROP POLICY IF EXISTS "Authenticated users can report issues" ON public.issues;
CREATE POLICY "Authenticated users can report issues"
  ON public.issues FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Users can update their own reported issues" ON public.issues;
CREATE POLICY "Users can update their own reported issues"
  ON public.issues FOR UPDATE USING (reported_by = auth.uid());

DROP POLICY IF EXISTS "Officials can update any issue" ON public.issues;
CREATE POLICY "Officials can update any issue"
  ON public.issues FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid() AND profiles.role = 'official'
    )
  );

DROP POLICY IF EXISTS "Media is viewable by everyone" ON public.media;
CREATE POLICY "Media is viewable by everyone"
  ON public.media FOR SELECT USING (true);

DROP POLICY IF EXISTS "Authenticated users can upload media" ON public.media;
CREATE POLICY "Authenticated users can upload media"
  ON public.media FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Status updates are viewable by everyone" ON public.status_updates;
CREATE POLICY "Status updates are viewable by everyone"
  ON public.status_updates FOR SELECT USING (true);

DROP POLICY IF EXISTS "Authenticated users can add status updates" ON public.status_updates;
CREATE POLICY "Authenticated users can add status updates"
  ON public.status_updates FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Authenticated users can queue outbox notices" ON public.outbox;
CREATE POLICY "Authenticated users can queue outbox notices"
  ON public.outbox FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Users can view outbox for own issues" ON public.outbox;
CREATE POLICY "Users can view outbox for own issues"
  ON public.outbox FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.issues
      WHERE issues.id = outbox.issue_id AND issues.reported_by = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid() AND profiles.role = 'official'
    )
  );

-- 8. STORAGE BUCKET
INSERT INTO storage.buckets (id, name, public)
VALUES ('infrastructure-media', 'infrastructure-media', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public Access to infrastructure-media" ON storage.objects;
CREATE POLICY "Public Access to infrastructure-media"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'infrastructure-media');

DROP POLICY IF EXISTS "Authenticated users can upload to infrastructure-media" ON storage.objects;
CREATE POLICY "Authenticated users can upload to infrastructure-media"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'infrastructure-media' AND auth.role() = 'authenticated');

-- 9. BENGALURU BBMP SEED DATA (All 8 Official Non-Overlapping Zones + 8 Assets)
INSERT INTO public.authorities (id, department_name, ward_name, ward_polygon, contact_name, email, phone, portal_url) VALUES
(
  'a1000000-0000-0000-0000-000000000001',
  'BBMP East Zone — Road Infrastructure Division',
  'BBMP East Zone (Indiranagar / MG Road / Halasuru / Shivajinagar)',
  ST_GeomFromText('POLYGON((77.586 12.96, 77.652 12.952, 77.665 12.99, 77.655 13.042, 77.588 13.038, 77.586 12.995, 77.586 12.96))', 4326),
  'Er. K. Ramesh (Executive Engineer - East)',
  'ee.east@bbmp.gov.in',
  '+91-80-2297-5801',
  'https://bbmp.gov.in/zone-east'
),
(
  'a2000000-0000-0000-0000-000000000002',
  'BBMP South Zone — Pedestrian & Corridor Maintenance',
  'BBMP South Zone (Jayanagar / Koramangala / Basavanagudi / BTM Layout)',
  ST_GeomFromText('POLYGON((77.542 12.905, 77.585 12.9, 77.628 12.915, 77.648 12.918, 77.652 12.952, 77.586 12.96, 77.528 12.948, 77.542 12.905))', 4326),
  'Er. Manjunath Swamy (Executive Engineer - South)',
  'ee.south@bbmp.gov.in',
  '+91-80-2297-5802',
  'https://bbmp.gov.in/zone-south'
),
(
  'a3000000-0000-0000-0000-000000000003',
  'BBMP Mahadevapura Zone — Arterial Roads & Skywalks Wing',
  'BBMP Mahadevapura Zone (Whitefield / Bellandur ORR / Marathahalli / KR Puram)',
  ST_GeomFromText('POLYGON((77.648 12.918, 77.675 12.905, 77.71 12.885, 77.77 12.92, 77.785 12.975, 77.755 13.025, 77.705 13.07, 77.655 13.042, 77.665 12.99, 77.652 12.952, 77.648 12.918))', 4326),
  'Er. Venkatesh Murthy (Chief Engineer - Mahadevapura)',
  'ce.mahadevapura@bbmp.gov.in',
  '+91-80-2297-5803',
  'https://bbmp.gov.in/zone-mahadevapura'
),
(
  'a4000000-0000-0000-0000-000000000004',
  'BBMP West Zone — Stormwater Drains & Transit Dept.',
  'BBMP West Zone (Malleshwaram / Rajajinagar / Vijayanagar / Majestic)',
  ST_GeomFromText('POLYGON((77.528 12.948, 77.586 12.96, 77.586 12.995, 77.588 13.038, 77.545 13.04, 77.525 13.005, 77.528 12.948))', 4326),
  'Er. Savitha Gowda (Superintending Engineer - West)',
  'se.west@bbmp.gov.in',
  '+91-80-2297-5804',
  'https://bbmp.gov.in/zone-west'
),
(
  'a5000000-0000-0000-0000-000000000005',
  'BBMP Yelahanka Zone — North Arterial & Lake Corridor Wing',
  'BBMP Yelahanka Zone (Yelahanka / Jakkur / Vidyaranyapura / Hebbal North)',
  ST_GeomFromText('POLYGON((77.545 13.04, 77.588 13.038, 77.655 13.042, 77.705 13.07, 77.66 13.125, 77.595 13.145, 77.54 13.118, 77.51 13.095, 77.545 13.04))', 4326),
  'Er. Raghavendra Rao (Executive Engineer - Yelahanka)',
  'ee.yelahanka@bbmp.gov.in',
  '+91-80-2297-5805',
  'https://bbmp.gov.in/zone-yelahanka'
),
(
  'a6000000-0000-0000-0000-000000000006',
  'BBMP Bommanahalli Zone — South-East Highways & Drainage Wing',
  'BBMP Bommanahalli Zone (HSR Layout / Bommanahalli / Begur / Bannerghatta Rd)',
  ST_GeomFromText('POLYGON((77.545 12.852, 77.59 12.838, 77.665 12.845, 77.71 12.885, 77.675 12.905, 77.648 12.918, 77.628 12.915, 77.585 12.9, 77.542 12.905, 77.545 12.852))', 4326),
  'Er. Prakash Hegde (Executive Engineer - Bommanahalli)',
  'ee.bommanahalli@bbmp.gov.in',
  '+91-80-2297-5806',
  'https://bbmp.gov.in/zone-bommanahalli'
),
(
  'a7000000-0000-0000-0000-000000000007',
  'BBMP Dasarahalli Zone — Industrial & Tumkur Corridor Maintenance',
  'BBMP Dasarahalli Zone (Dasarahalli / Peenya / Jalahalli West / Bagalagunte)',
  ST_GeomFromText('POLYGON((77.475 13.012, 77.525 13.005, 77.545 13.04, 77.51 13.095, 77.478 13.065, 77.475 13.012))', 4326),
  'Er. Chandrashekar N. (Executive Engineer - Dasarahalli)',
  'ee.dasarahalli@bbmp.gov.in',
  '+91-80-2297-5807',
  'https://bbmp.gov.in/zone-dasarahalli'
),
(
  'a8000000-0000-0000-0000-000000000008',
  'BBMP Rajarajeshwari Nagar Zone — Mysore Rd & Outer West Works',
  'BBMP Rajarajeshwari Nagar Zone (RR Nagar / Kengeri / Nagarbhavi / Mysore Rd)',
  ST_GeomFromText('POLYGON((77.46 12.875, 77.545 12.852, 77.542 12.905, 77.528 12.948, 77.525 13.005, 77.475 13.012, 77.458 12.99, 77.445 12.93, 77.46 12.875))', 4326),
  'Er. Deepa Kulkarni (Executive Engineer - Rajarajeshwari Nagar)',
  'ee.rrnagar@bbmp.gov.in',
  '+91-80-2297-5808',
  'https://bbmp.gov.in/zone-rrnagar'
)
ON CONFLICT (id) DO UPDATE SET
  department_name = EXCLUDED.department_name,
  ward_name = EXCLUDED.ward_name,
  ward_polygon = EXCLUDED.ward_polygon,
  contact_name = EXCLUDED.contact_name,
  email = EXCLUDED.email,
  phone = EXCLUDED.phone,
  portal_url = EXCLUDED.portal_url;

INSERT INTO public.assets (id, name, asset_type, geom, authority_id, condition_score, status) VALUES
('b1000000-0000-0000-0000-000000000001', 'Shivajinagar BMTC Bus Station & Depot', 'bus_stop', ST_SetSRID(ST_MakePoint(77.6057, 12.9857), 4326), 'a1000000-0000-0000-0000-000000000001', 52, 'Needs Repair'),
('b1000000-0000-0000-0000-000000000002', 'Indiranagar Namma Metro Foot Over Bridge (CMH Rd)', 'overbridge', ST_SetSRID(ST_MakePoint(77.6408, 12.9784), 4326), 'a1000000-0000-0000-0000-000000000001', 76, 'Active'),
('b2000000-0000-0000-0000-000000000001', 'Jayanagar 4th Block Metro Skywalk & Foot Over Bridge', 'overbridge', ST_SetSRID(ST_MakePoint(77.5802, 12.9295), 4326), 'a2000000-0000-0000-0000-000000000002', 84, 'Active'),
('b2000000-0000-0000-0000-000000000002', 'Banashankari Circle BMTC Bus Stand & TTMC', 'bus_stop', ST_SetSRID(ST_MakePoint(77.5736, 12.9154), 4326), 'a2000000-0000-0000-0000-000000000002', 58, 'Needs Repair'),
('b3000000-0000-0000-0000-000000000001', 'KR Puram Cable-Stayed Hanging Bridge & Pedestrian Overbridge', 'overbridge', ST_SetSRID(ST_MakePoint(77.6753, 13.0011), 4326), 'a3000000-0000-0000-0000-000000000003', 38, 'Critical'),
('b3000000-0000-0000-0000-000000000002', 'Sri Sathya Sai Hospital BMTC Bus Stop (Whitefield EPIP)', 'bus_stop', ST_SetSRID(ST_MakePoint(77.7278, 12.9822), 4326), 'a3000000-0000-0000-0000-000000000003', 48, 'Needs Repair'),
('b4000000-0000-0000-0000-000000000001', 'Kempegowda Bus Station (Majestic BMTC Terminal)', 'bus_stop', ST_SetSRID(ST_MakePoint(77.5713, 12.9778), 4326), 'a4000000-0000-0000-0000-000000000004', 45, 'Needs Repair'),
('b4000000-0000-0000-0000-000000000002', 'Yeshwanthpur Metro & Railway Foot Over Bridge', 'overbridge', ST_SetSRID(ST_MakePoint(77.5504, 13.0232), 4326), 'a4000000-0000-0000-0000-000000000004', 79, 'Active'),
('b5000000-0000-0000-0000-000000000001', 'Hebbal Bellary Road Flyover & Foot Over Bridge', 'overbridge', ST_SetSRID(ST_MakePoint(77.5919, 13.0465), 4326), 'a5000000-0000-0000-0000-000000000005', 41, 'Critical'),
('b5000000-0000-0000-0000-000000000002', 'Yelahanka New Town BMTC Bus Stand & Arterial Bay', 'bus_stop', ST_SetSRID(ST_MakePoint(77.5845, 13.0975), 4326), 'a5000000-0000-0000-0000-000000000005', 81, 'Active'),
('b6000000-0000-0000-0000-000000000001', 'Bommanahalli Hosur Road Pedestrian Overbridge (Silk Board Corridor)', 'overbridge', ST_SetSRID(ST_MakePoint(77.6245, 12.9010), 4326), 'a6000000-0000-0000-0000-000000000006', 43, 'Needs Repair'),
('b6000000-0000-0000-0000-000000000002', 'HSR Layout Sector 3 BMTC Bus Stop & Footpath', 'bus_stop', ST_SetSRID(ST_MakePoint(77.6412, 12.9094), 4326), 'a6000000-0000-0000-0000-000000000006', 74, 'Active'),
('b7000000-0000-0000-0000-000000000001', 'Peenya Metro Foot Over Bridge (Tumkur Road)', 'overbridge', ST_SetSRID(ST_MakePoint(77.5194, 13.0329), 4326), 'a7000000-0000-0000-0000-000000000007', 34, 'Critical'),
('b7000000-0000-0000-0000-000000000002', 'Dasarahalli Metro & BMTC Bus Stop (NH-48)', 'bus_stop', ST_SetSRID(ST_MakePoint(77.5125, 13.0436), 4326), 'a7000000-0000-0000-0000-000000000007', 68, 'Needs Repair'),
('b8000000-0000-0000-0000-000000000001', 'Kengeri BMTC Bus Terminal & Metro Skywalk (Mysore Rd)', 'bus_stop', ST_SetSRID(ST_MakePoint(77.4820, 12.9077), 4326), 'a8000000-0000-0000-0000-000000000008', 64, 'Needs Repair'),
('b8000000-0000-0000-0000-000000000002', 'Rajarajeshwari Nagar Metro Foot Over Bridge (Mysore Rd)', 'overbridge', ST_SetSRID(ST_MakePoint(77.5197, 12.9267), 4326), 'a8000000-0000-0000-0000-000000000008', 77, 'Active')
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  asset_type = EXCLUDED.asset_type,
  geom = EXCLUDED.geom,
  authority_id = EXCLUDED.authority_id,
  condition_score = EXCLUDED.condition_score,
  status = EXCLUDED.status;

-- 10. ENABLE SUPABASE REALTIME PUBLICATION FOR LIVE OFFICIALS PORTAL SYNC
ALTER TABLE public.issues REPLICA IDENTITY FULL;
ALTER TABLE public.media REPLICA IDENTITY FULL;
ALTER TABLE public.status_updates REPLICA IDENTITY FULL;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.issues;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.media;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.status_updates;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

-- 11. RELOAD POSTGREST SCHEMA CACHE
NOTIFY pgrst, 'reload schema';
