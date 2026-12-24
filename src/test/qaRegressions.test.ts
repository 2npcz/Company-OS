import { describe, it, expect, beforeEach } from 'vitest';
import { calculateDuration, getDateRangeFromPreset } from '../utils/attendanceUtils';
import { classifySyncError, createCheckInSyncQueue } from '../services/attendance/syncQueue';
import { zonedHHMMToISO, isoToZonedHHMM, formatDateYMDInTimeZone } from '../utils/timezone';

describe('QA Regression Tests', () => {
  describe('attendanceUtils night shift and local dates', () => {
    it('calculates regular shift durations accurately', () => {
      expect(calculateDuration('09:00', '17:30')).toBe('8.5');
      expect(calculateDuration('-', '17:00')).toBe('0.0');
      expect(calculateDuration('', '')).toBe('0.0');
    });

    it('handles overnight night shifts crossing midnight', () => {
      expect(calculateDuration('22:00', '06:00')).toBe('8.0');
      expect(calculateDuration('23:30', '01:00')).toBe('1.5');
    });

    it('returns local YYYY-MM-DD bounds for THIS_MONTH without UTC off-by-one', () => {
      // Early morning on the 1st in UTC+ timezones would shift to prior month with toISOString()
      const firstOfMonthLocal = new Date(2026, 6, 1, 0, 30, 0);
      const range = getDateRangeFromPreset('THIS_MONTH', firstOfMonthLocal);
      expect(range).toEqual({ startDate: '2026-07-01', endDate: '2026-07-31' });

      const lastMonth = getDateRangeFromPreset('LAST_MONTH', firstOfMonthLocal);
      expect(lastMonth).toEqual({ startDate: '2026-06-01', endDate: '2026-06-30' });
    });
  });

  describe('checkInSyncQueue error classification & stale IN_FLIGHT recovery', () => {
    const KEY = 'qa_test_sync_queue';

    beforeEach(() => {
      localStorage.removeItem(KEY);
    });

    it('classifies Postgres and PostgREST deterministic errors as non-retryable', () => {
      expect(classifySyncError({ code: '42501', message: 'row-level security violation' }).retryable).toBe(false);
      expect(classifySyncError({ code: '23505', message: 'duplicate key' }).retryable).toBe(false);
      expect(classifySyncError({ code: '23P01', message: 'overlapping leave' }).retryable).toBe(false);
      expect(classifySyncError({ code: 'PGRST116', message: 'no rows' }).retryable).toBe(false);
    });

    it('classifies network failures and 429/503 as retryable', () => {
      expect(classifySyncError({ message: 'Failed to fetch' }).retryable).toBe(true);
      expect(classifySyncError({ status: 429, message: 'Too Many Requests' }).retryable).toBe(true);
      expect(classifySyncError({ status: 503, message: 'Unavailable' }).retryable).toBe(true);
      expect(classifySyncError({ status: 403, message: 'Forbidden' }).retryable).toBe(false);
    });

    it('recovers stale IN_FLIGHT entries after timeout back to PENDING', () => {
      const q = createCheckInSyncQueue({ storageKey: KEY, maxAttempts: 3 });
      const t0 = Date.now();
      const inserted = q.enqueue({
        kind: 'CHECK_IN',
        payload: { employeeId: 'u1', employeeName: 'Alice', date: '2026-12-24', checkIn: '09:00', status: 'PRESENT', location: { lat: 0, lng: 0, address: 'HQ' }, dutyType: 'OFFICE' },
        occurredAt: t0,
      });

      const picked = q.pickNext(inserted.queuedAt);
      expect(picked?.id).toBe(inserted.id);
      expect(q.list({ status: 'IN_FLIGHT' }).length).toBe(1);

      // Still fresh at +60s → stays IN_FLIGHT
      expect(q.pickNext(inserted.queuedAt + 60_000)).toBeNull();

      // Stale at +6m → recovered and picked again
      const recovered = q.pickNext(inserted.queuedAt + 6 * 60_000);
      expect(recovered?.id).toBe(inserted.id);
      expect(recovered?.attempts).toBe(2);
    });

    it('moves stale IN_FLIGHT entry to DEAD_LETTER when maxAttempts reached', () => {
      const q = createCheckInSyncQueue({ storageKey: KEY, maxAttempts: 1 });
      const t0 = Date.now();
      const inserted = q.enqueue({
        kind: 'CHECK_IN',
        payload: { employeeId: 'u1', employeeName: 'Alice', date: '2026-12-24', checkIn: '09:00', status: 'PRESENT', location: { lat: 0, lng: 0, address: 'HQ' }, dutyType: 'OFFICE' },
        occurredAt: t0,
      });

      expect(q.pickNext(inserted.queuedAt)).not.toBeNull();
      expect(q.pickNext(inserted.queuedAt + 6 * 60_000)).toBeNull();
      expect(q.list({ status: 'DEAD_LETTER' }).length).toBe(1);
    });
  });

  describe('organization timezone helpers', () => {
    it('converts Asia/Dhaka wall clock times accurately to UTC ISO and back', () => {
      const iso = zonedHHMMToISO('09:30', '2026-12-24', 'Asia/Dhaka');
      expect(iso).toBe('2026-12-24T03:30:00.000Z');
      expect(isoToZonedHHMM(iso, 'Asia/Dhaka')).toBe('09:30');
      expect(isoToZonedHHMM(iso, 'UTC')).toBe('03:30');
    });

    it('rolls over overnight night-shift check-out to next day in org timezone', () => {
      const checkOutIso = zonedHHMMToISO('06:15', '2026-12-24', 'Asia/Dhaka', '22:00');
      expect(checkOutIso).toBe('2026-12-25T00:15:00.000Z');
      expect(isoToZonedHHMM(checkOutIso, 'Asia/Dhaka')).toBe('06:15');
    });

    it('formats YYYY-MM-DD in target org timezone across midnight UTC', () => {
      const instant = new Date('2026-12-24T20:00:00.000Z'); // 02:00 AM next day in Dhaka
      expect(formatDateYMDInTimeZone(instant, 'UTC')).toBe('2026-12-24');
      expect(formatDateYMDInTimeZone(instant, 'Asia/Dhaka')).toBe('2026-12-25');
    });

    it('leaves legacy bare HH:mm strings untouched', () => {
      expect(isoToZonedHHMM('08:45', 'Asia/Dhaka')).toBe('08:45');
    });
  });
});
