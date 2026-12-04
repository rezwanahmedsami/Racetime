'use client';

import { useState } from 'react';
import { CalendarDays, Check, MapPin, Pencil, Plus, Route, Trash2, Users } from 'lucide-react';
import { api, errMsg, EventInput, RaceEvent } from '@/lib/api';
import { useStore } from '@/lib/store';
import { fmtDateTime, raceState } from '@/lib/results';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, useUI } from '../ui';
import { DatePicker } from '../Pickers';

export function EventFormModal({ open, onClose, edit }: { open: boolean; onClose: () => void; edit?: RaceEvent | null }) {
  const { events, refresh } = useStore();
  const { toast } = useUI();
  const d0 = new Date();
  const today = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`;
  const [f, setF] = useState<EventInput>({ name: '', eventDate: today, location: '', distanceKm: 10, organizer: '' });
  const [copyFrom, setCopyFrom] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [lastOpen, setLastOpen] = useState(false);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setF(edit ? { name: edit.name, eventDate: edit.eventDate, location: edit.location, distanceKm: edit.distanceKm, organizer: edit.organizer } : { name: '', eventDate: today, location: '', distanceKm: 10, organizer: '' });
      setCopyFrom('');
    }
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const input = { ...f, distanceKm: Number(f.distanceKm) || 10 };
      if (edit) await api.updateEvent(edit.id, input);
      else await api.createEvent(input, copyFrom ? Number(copyFrom) : null);
      await refresh();
      toast('success', edit ? 'Marathon updated' : `“${f.name}” created and selected`);
      onClose();
    } catch (er) {
      toast('error', errMsg(er));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={edit ? 'Edit marathon' : 'New marathon'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="evf" disabled={busy || !f.name.trim()}>
            {edit ? 'Save changes' : 'Create marathon'}
          </Button>
        </>
      }
    >
      <form id="evf" onSubmit={submit} className="grid grid-cols-2 gap-4">
        <Field label="Marathon name" className="col-span-2">
          <Input autoFocus required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Fenchuganj Mini Marathon 2026" />
        </Field>
        <Field label="Date">
          <DatePicker value={f.eventDate} onChange={(eventDate) => setF({ ...f, eventDate })} />
        </Field>
        <Field label="Distance (km)" hint="Used for pace per km">
          <Input type="number" min={0.1} step={0.1} value={f.distanceKm} onChange={(e) => setF({ ...f, distanceKm: e.target.value as unknown as number })} />
        </Field>
        <Field label="Location">
          <Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="City / venue" />
        </Field>
        <Field label="Organizer" hint="Shown on PDF results">
          <Input value={f.organizer} onChange={(e) => setF({ ...f, organizer: e.target.value })} placeholder="Organizing committee" />
        </Field>
        {!edit && events.length > 0 && (
          <Field label="Copy runners from" className="col-span-2" hint="Optional — reuse a runner list from an earlier marathon">
            <Select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
              <option value="">Don’t copy — start with an empty list</option>
              {events.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </form>
    </Modal>
  );
}

export default function EventsPage() {
  const { events, activeId, selectEvent, refresh, setPage } = useStore();
  const { toast, confirm } = useUI();
  const [form, setForm] = useState<{ open: boolean; edit: RaceEvent | null }>({ open: false, edit: null });

  const del = async (ev: RaceEvent) => {
    const ok = await confirm({
      title: 'Delete marathon?',
      danger: true,
      confirmLabel: 'Delete permanently',
      typeToConfirm: 'DELETE',
      text: (
        <>
          This removes <b>{ev.name}</b> with all its runners and finish times. A safety backup is taken first, so it can be restored
          from <b>Settings &amp; Data → Backups</b>.
        </>
      ),
    });
    if (!ok) return;
    try {
      await api.deleteEvent(ev.id);
      await refresh();
      toast('success', 'Marathon deleted (backup saved)');
    } catch (e) {
      toast('error', errMsg(e));
    }
  };

  return (
    <>
      <PageHeader
        title="Marathons"
        subtitle="Create a marathon for each race day. Runners, times and results are kept separately per marathon."
        actions={
          <Button variant="primary" onClick={() => setForm({ open: true, edit: null })}>
            <Plus size={16} /> New marathon
          </Button>
        }
      />
      {events.length === 0 ? (
        <Card>
          <Empty
            icon={<CalendarDays />}
            title="No marathons yet"
            text="Create your first marathon to start adding runners and timing the race."
            action={
              <Button variant="primary" onClick={() => setForm({ open: true, edit: null })}>
                <Plus size={16} /> Create marathon
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {events.map((ev) => {
            const st = raceState(ev);
            const active = ev.id === activeId;
            return (
              <Card key={ev.id} className={active ? 'ring-2 ring-indigo-500' : ''}>
                <div className="p-5">
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-lg font-bold text-slate-900">{ev.name}</div>
                      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-slate-500">
                        {ev.eventDate && (
                          <span className="flex items-center gap-1">
                            <CalendarDays size={13} /> {ev.eventDate}
                          </span>
                        )}
                        {ev.location && (
                          <span className="flex items-center gap-1">
                            <MapPin size={13} /> {ev.location}
                          </span>
                        )}
                        <span className="flex items-center gap-1">
                          <Route size={13} /> {ev.distanceKm} km
                        </span>
                      </div>
                    </div>
                    {st === 'running' && <Badge tone="green">● Live</Badge>}
                    {st === 'closed' && <Badge>Finished</Badge>}
                    {st === 'ready' && <Badge tone="amber">Not started</Badge>}
                  </div>
                  <div className="text-xs text-slate-400">{ev.startMs ? `Started ${fmtDateTime(ev.startMs)}` : `Created ${fmtDateTime(ev.createdMs)}`}</div>
                </div>
                <div className="flex items-center gap-2 border-t border-slate-100 px-5 py-3">
                  {active ? (
                    <Badge tone="indigo">
                      <Check size={12} /> Current
                    </Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() =>
                        selectEvent(ev.id)
                          .then(() => setPage('control'))
                          .catch((e) => toast('error', errMsg(e)))
                      }
                    >
                      Open
                    </Button>
                  )}
                  {active && (
                    <Button size="sm" onClick={() => setPage('runners')}>
                      <Users size={14} /> Runners
                    </Button>
                  )}
                  <div className="flex-1" />
                  <Button size="sm" variant="ghost" onClick={() => setForm({ open: true, edit: ev })}>
                    <Pencil size={14} /> Edit
                  </Button>
                  <Button size="sm" variant="ghost" className="text-rose-600 hover:bg-rose-50" onClick={() => del(ev)}>
                    <Trash2 size={14} />
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <EventFormModal open={form.open} edit={form.edit} onClose={() => setForm({ open: false, edit: null })} />
    </>
  );
}
