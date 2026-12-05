export interface AppointmentReminder {
  appointmentId: string;
  startsAt: Date;
  status: 'scheduled' | 'completed' | 'cancelled';
  smsOptIn: boolean;
}
export function reminderTimes(a: AppointmentReminder, now = new Date()): Date[] {
  if (!a.smsOptIn || a.status !== 'scheduled') return [];
  if (!Number.isFinite(a.startsAt.getTime())) throw new Error('Invalid appointment date');
  return [24, 2].map(hours => new Date(a.startsAt.getTime() - hours * 3600000))
    .filter(d => d.getTime() > now.getTime());
}
export interface ClaimedReminder {
  id: string;
  phone: string;
  startsAt: Date;
}
export interface ReminderStore {
  // Implement atomically: claim pending due reminders only, recheck consent and appointment status.
  claimDue(now: Date, limit: number): Promise<ClaimedReminder[]>;
  finish(id: string, state: 'submitted' | 'unknown' | 'failed', reference?: string): Promise<void>;
}
export interface SmsTransport {
  send(message: {to: string; text: string; idempotencyKey: string}): Promise<{reference: string}>;
}
export function appointmentMessage(startsAt: Date): string {
  const date = new Intl.DateTimeFormat('en-GH', {dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Accra'}).format(startsAt);
  return 'Reminder: You have an appointment on ' + date + '. Please contact your healthcare facility if you need to reschedule.';
}
export async function dispatchDue(store: ReminderStore, transport: SmsTransport, now = new Date(), limit = 50): Promise<number> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid batch size');
  const jobs = await store.claimDue(now,limit);
  for (const job of jobs) {
    if (!/^\+[1-9][0-9]{7,14}$/.test(job.phone)) { await store.finish(job.id,'failed'); continue; }
    let result: {reference:string};
    try {
      result = await transport.send({to:job.phone,text:appointmentMessage(job.startsAt),idempotencyKey:job.id});
    } catch {
      // A timeout can occur after submission. Do not blindly resend.
      await store.finish(job.id,'unknown');
      continue;
    }
    await store.finish(job.id,'submitted',result.reference);
  }
  return jobs.length;
}
