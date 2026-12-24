import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { EventModal } from '../components/calendar/EventModal';
import { EventDetailModal } from '../components/calendar/EventDetailModal';
import { Department, UnifiedCalendarItem } from '../types';

describe('Calendar Modals regression tests', () => {
  const departments: Department[] = [
    { id: 'dept-1', name: 'Operations' } as Department,
    { id: 'dept-2', name: 'Engineering' } as Department,
  ];

  it('renders real Department id/name options in EventModal', () => {
    const onClose = vi.fn();
    render(
      <EventModal
        mode="create"
        departments={departments}
        defaultDate="2026-12-24"
        onClose={onClose}
        onSaved={vi.fn()}
      />
    );

    const opsOption = screen.getByRole('option', { name: 'Operations' }) as HTMLOptionElement;
    const engOption = screen.getByRole('option', { name: 'Engineering' }) as HTMLOptionElement;
    expect(opsOption.value).toBe('dept-1');
    expect(engOption.value).toBe('dept-2');
  });

  it('validates end time >= start time in EventModal', () => {
    render(
      <EventModal
        mode="create"
        departments={departments}
        defaultDate="2026-12-24"
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />
    );

    fireEvent.change(screen.getByPlaceholderText(/Q4 Export Planning/i), {
      target: { value: 'End before start test' },
    });
    const dateInputs = document.querySelectorAll('input[type="datetime-local"]');
    fireEvent.change(dateInputs[0], { target: { value: '2026-12-24T12:00' } });
    fireEvent.change(dateInputs[1], { target: { value: '2026-12-24T09:00' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Event/i }));

    expect(screen.getByText(/End time cannot be before start time/i)).toBeInTheDocument();
  });

  it('closes EventModal on Escape and backdrop click', () => {
    const onClose = vi.fn();
    render(
      <EventModal
        mode="create"
        departments={departments}
        defaultDate="2026-12-24"
        onClose={onClose}
        onSaved={vi.fn()}
      />
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('closes EventDetailModal on Escape, allows MANAGEMENT edit/delete, and blocks javascript: links', () => {
    const onClose = vi.fn();
    const item: UnifiedCalendarItem = {
      id: 'evt-1',
      entityId: 'evt-1',
      type: 'EVENT',
      title: 'Quarterly Townhall',
      date: '2026-12-24',
      badgeText: 'Event',
      color: '#4f46e5',
      meetingLink: 'javascript:alert(1)',
    };

    render(<EventDetailModal item={item} userRole="MANAGEMENT" onClose={onClose} />);

    expect(screen.queryByText(/Join Video Meeting/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Edit/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Delete/i })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
