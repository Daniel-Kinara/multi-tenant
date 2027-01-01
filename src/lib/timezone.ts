export const KENYA_TIME_ZONE = "Africa/Nairobi" as const;

export function isSupportedTimeZone(value: string): value is typeof KENYA_TIME_ZONE {
  return value === KENYA_TIME_ZONE;
}
