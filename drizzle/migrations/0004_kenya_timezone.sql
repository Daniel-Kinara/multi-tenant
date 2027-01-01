-- Align existing timezone metadata with the Kenyan operating region. Booking
-- instants remain UTC; this changes only their displayed local timezone.
ALTER TABLE public.organization DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking DISABLE ROW LEVEL SECURITY;

UPDATE public.organization
SET default_timezone = 'Africa/Nairobi'
WHERE default_timezone <> 'Africa/Nairobi';

UPDATE public.staff
SET timezone = 'Africa/Nairobi'
WHERE timezone <> 'Africa/Nairobi';

UPDATE public.booking
SET customer_timezone = 'Africa/Nairobi',
    provider_timezone = 'Africa/Nairobi'
WHERE customer_timezone <> 'Africa/Nairobi'
   OR provider_timezone <> 'Africa/Nairobi';

ALTER TABLE public.organization ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff FORCE ROW LEVEL SECURITY;
ALTER TABLE public.booking ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking FORCE ROW LEVEL SECURITY;
