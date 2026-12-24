
import { useState, useEffect, useCallback, useRef } from 'react';
import { hrService } from '../../services/hrService';
import { Attendance, AppConfig, Shift } from '../../types';
import { useToast } from '../../context/ToastContext';
import { formatDateYMDInTimeZone, isoToZonedHHMM } from '../../utils/timezone';

const formatHHMMInTZ = (d: Date, tz?: string): string =>
  isoToZonedHHMM(d.toISOString(), tz);

export const useAttendance = (user: any, onFinish?: () => void) => {
  const { showToast } = useToast();
  const [currentTime, setCurrentTime] = useState(new Date());
  const [activeRecord, setActiveRecord] = useState<Attendance | undefined>(undefined);
  const [appConfig, setAppConfig] = useState<AppConfig | null>(null);
  const [employeeShift, setEmployeeShift] = useState<Shift | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [status, setStatus] = useState<'idle' | 'loading' | 'success'>('idle');
  const isSubmittingRef = useRef(false);
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Clock Timer + finish timer cleanup
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => {
      clearInterval(timer);
      if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
    };
  }, []);

  const refreshData = useCallback(async () => {
    try {
      // Drain any selfie uploads that were queued after a previous failure
      // (see RC#4 in Others/SCALING_IMPLEMENTATION_LOG.md). Fire-and-forget —
      // this runs in the background and doesn't block the UI.
      hrService.retryPendingSelfies?.().catch(() => { /* handled inside */ });

      // Drain the core check-in sync queue (offline/5xx check-ins that
      // never created a record). See Others/CHECKIN_SYNC_QUEUE_RECORD.md.
      // Fire-and-forget — failures are reclassified + rescheduled inside.
      hrService.drainCheckInQueue?.().catch(() => { /* handled inside */ });

      const now = new Date();
      const [reconciled, config, shift] = await Promise.all([
        hrService.getActiveAttendanceWithReconciliation(user.id),
        hrService.getConfig(),
        hrService.resolveShiftForEmployee(user.id, user.shiftId),
      ]);
      const orgTz = config?.timezone;
      const today = formatDateYMDInTimeZone(now, orgTz);
      const yest = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const yesterday = formatDateYMDInTimeZone(yest, orgTz);

      const { active, closedPast } = reconciled;
      const isNightShiftOpen =
        !!active &&
        !active.checkOut &&
        active.date === yesterday &&
        !!shift &&
        !!shift.startTime &&
        !!shift.endTime &&
        shift.endTime < shift.startTime;

      if (active && active.date !== today && !isNightShiftOpen) {
        setActiveRecord(undefined);
      } else {
        setActiveRecord(active);
      }
      setAppConfig(config);
      setEmployeeShift(shift);

      // If the workday session manager just closed any past-date sessions
      // as a client-side fallback, surface a one-time, human-readable toast.
      if (closedPast.length > 0) {
        const dates = closedPast.map(s => s.date).join(', ');
        showToast(
          `We auto-closed your forgotten check-out from ${dates}. Please remember to check out at end of day.`,
          'info'
        );
      }
    } catch (e) {
      console.error('Data sync failed', e);
    }
  }, [user.id, user.shiftId, showToast]);

  useEffect(() => {
    const init = async () => {
      setIsLoading(true);
      await refreshData();
      setIsLoading(false);
    };
    init();
  }, [refreshData]);

  const submitPunch = async (
    dutyType: 'OFFICE' | 'FACTORY',
    remarks: string,
    location: { lat: number; lng: number; address: string },
    selfieData: string
  ) => {
    // Synchronous mutex prevents double-click / rapid-tap duplicate punches
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setStatus('loading');
    try {
      const now = new Date();
      const punchTime = formatHHMMInTZ(now, appConfig?.timezone);
      const today = formatDateYMDInTimeZone(now, appConfig?.timezone);

      if (activeRecord && !activeRecord.checkOut) {
        // Clock Out
        await hrService.updateAttendance(activeRecord.id, { checkOut: punchTime, remarks });
      } else {
        // Clock In
        let punchStatus: Attendance['status'] = 'PRESENT';
        
        // Late Calculation Logic (Strict Mode Enforced)
        // Priority: employee shift > global appConfig
        const shiftStart = employeeShift?.startTime || appConfig?.officeStartTime;
        const shiftGrace = employeeShift?.lateGracePeriod ?? appConfig?.lateGracePeriod ?? 0;

        if (dutyType === 'OFFICE' && shiftStart) {
          const [pH, pM] = punchTime.split(':').map(Number);
          const [sH, sM] = shiftStart.split(':').map(Number);

          const punchMins = pH * 60 + pM;
          const startMins = sH * 60 + sM + shiftGrace;

          if (punchMins > startMins) {
            punchStatus = 'LATE';
          }
        }
        
        await hrService.saveAttendance({
          id: '', 
          employeeId: user.id, 
          employeeName: user.name, 
          date: today,
          checkIn: punchTime, 
          status: punchStatus, 
          location, 
          selfie: selfieData, 
          remarks: dutyType === 'FACTORY' ? `[FACTORY] ${remarks}` : remarks,
          dutyType: dutyType
        });
      }
      
      setStatus('success');
      await refreshData();
      
      // Auto-close after success
      if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
      finishTimerRef.current = setTimeout(() => {
        if (onFinish) onFinish();
      }, 1500);

    } catch (err) {
      console.error(err);
      setStatus('idle');
      showToast("Failed to submit attendance. Please try again.", "error");
    } finally {
      isSubmittingRef.current = false;
    }
  };

  return {
    currentTime,
    activeRecord,
    appConfig,
    isLoading,
    status,
    submitPunch
  };
};
