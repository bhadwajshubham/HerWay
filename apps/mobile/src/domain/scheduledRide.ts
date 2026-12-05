export type ScheduledRideCategory = 'standard' | 'premium' | 'accessible';

export const MIN_SCHEDULE_LEAD_MS = 30 * 60 * 1000;
export const MAX_SCHEDULE_LEAD_MS = 30 * 24 * 60 * 60 * 1000;

export const SCHEDULE_QUICK_HUBS = [
  'Mindspace Gate 4, HITEC City',
  'Cyber Towers, HITEC City',
  'Gachibowli DLF',
  'Jubilee Hills Checkpost',
  'RGIA Airport Terminal'
] as const;

export const SCHEDULE_CATEGORIES: readonly {
  id: ScheduledRideCategory;
  label: string;
  sublabel: string;
  visualOptionId: 'calm' | 'comfort' | 'peer';
}[] = [
  {
    id: 'standard',
    label: 'Swift Dzire',
    sublabel: 'Women Captain',
    visualOptionId: 'calm'
  },
  {
    id: 'premium',
    label: 'Comfort EV',
    sublabel: 'Executive Sedan',
    visualOptionId: 'comfort'
  },
  {
    id: 'accessible',
    label: 'Accessible',
    sublabel: 'Extra Cabin Space',
    visualOptionId: 'peer'
  }
];

export interface SchedulePreset {
  id: string;
  label: string;
  value: string;
}

export function formatLocalDateTime(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function parseLocalDateTime(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const [, year, month, day, hour, minute] = match;
  const date = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute)
  );
  if (
    date.getFullYear() !== Number(year) ||
    date.getMonth() !== Number(month) - 1 ||
    date.getDate() !== Number(day) ||
    date.getHours() !== Number(hour) ||
    date.getMinutes() !== Number(minute)
  ) {
    return null;
  }
  return date.toISOString();
}

export function validateScheduleWindow(
  isoString: string,
  nowMs: number = Date.now()
):
  | { ok: true; leadMinutes: number }
  | { ok: false; reason: 'too_soon' | 'too_far'; message: string } {
  const targetMs = Date.parse(isoString);
  if (!Number.isFinite(targetMs)) {
    return {
      ok: false,
      reason: 'too_soon',
      message: 'Enter a valid local date and time (YYYY-MM-DD HH:mm).'
    };
  }
  const delta = targetMs - nowMs;
  if (delta < MIN_SCHEDULE_LEAD_MS - 60_000) {
    return {
      ok: false,
      reason: 'too_soon',
      message: 'Pick a time at least 30 minutes from now.'
    };
  }
  if (delta > MAX_SCHEDULE_LEAD_MS) {
    return {
      ok: false,
      reason: 'too_far',
      message: 'Scheduled requests can be saved up to 30 days ahead.'
    };
  }
  return {
    ok: true,
    leadMinutes: Math.max(1, Math.round(delta / 60_000))
  };
}

export function formatHumanSchedule(isoString: string, nowMs: number = Date.now()): string {
  const target = new Date(isoString);
  if (Number.isNaN(target.getTime())) return 'Invalid date & time';
  const datePart = target.toLocaleDateString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  });
  const timePart = target.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit'
  });
  const diffMin = Math.round((target.getTime() - nowMs) / 60_000);
  if (diffMin < 1) return `${datePart} · ${timePart}`;
  if (diffMin < 60) return `${datePart} · ${timePart} · In ${diffMin} min`;
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hours < 24) {
    return mins > 0
      ? `${datePart} · ${timePart} · In ${hours}h ${mins}m`
      : `${datePart} · ${timePart} · In ${hours}h`;
  }
  const days = Math.round(hours / 24);
  return `${datePart} · ${timePart} · In ${days}d`;
}

export function shiftLocalDateTime(
  currentValue: string,
  deltaMinutes: number,
  nowMs: number = Date.now()
): string {
  const iso = parseLocalDateTime(currentValue);
  const baseMs = iso ? Date.parse(iso) : nowMs + 2 * 60 * 60 * 1000;
  const minMs = nowMs + 35 * 60 * 1000;
  const maxMs = nowMs + 29 * 24 * 60 * 60 * 1000;
  const shifted = Math.min(maxMs, Math.max(minMs, baseMs + deltaMinutes * 60_000));
  return formatLocalDateTime(new Date(shifted));
}

export function getSchedulePresets(nowMs: number = Date.now()): SchedulePreset[] {
  const presets: SchedulePreset[] = [
    {
      id: '45m',
      label: 'In 45 min',
      value: formatLocalDateTime(new Date(nowMs + 45 * 60 * 1000))
    },
    {
      id: '2h',
      label: 'In 2 hours',
      value: formatLocalDateTime(new Date(nowMs + 2 * 60 * 60 * 1000))
    }
  ];

  const tonight = new Date(nowMs);
  tonight.setHours(21, 0, 0, 0);
  if (tonight.getTime() - nowMs >= 45 * 60 * 1000) {
    presets.push({
      id: 'tonight9',
      label: 'Tonight · 9 PM',
      value: formatLocalDateTime(tonight)
    });
  }

  const tomorrow9 = new Date(nowMs);
  tomorrow9.setDate(tomorrow9.getDate() + 1);
  tomorrow9.setHours(9, 0, 0, 0);
  presets.push({
    id: 'tmw9',
    label: 'Tomorrow · 9 AM',
    value: formatLocalDateTime(tomorrow9)
  });

  const tomorrow6pm = new Date(nowMs);
  tomorrow6pm.setDate(tomorrow6pm.getDate() + 1);
  tomorrow6pm.setHours(18, 0, 0, 0);
  presets.push({
    id: 'tmw18',
    label: 'Tomorrow · 6 PM',
    value: formatLocalDateTime(tomorrow6pm)
  });

  return presets;
}

export function validateScheduleAddresses(pickup: string, dropoff: string): string | null {
  const cleanPickup = pickup.trim();
  const cleanDropoff = dropoff.trim();
  if (cleanPickup.length < 5) {
    return 'Enter a pickup address with at least 5 characters (landmark or street).';
  }
  if (cleanDropoff.length < 5) {
    return 'Enter a destination address with at least 5 characters.';
  }
  if (cleanPickup.toLowerCase() === cleanDropoff.toLowerCase()) {
    return 'Pickup and destination addresses cannot be the same.';
  }
  return null;
}

export function mapRideOptionToScheduleCategory(option?: string): ScheduledRideCategory {
  if (option === 'comfort' || option === 'premium') return 'premium';
  if (option === 'accessible') return 'accessible';
  return 'standard';
}
