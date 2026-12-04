'use client';

import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api, errMsg, FinishRecord } from '@/lib/api';
import { useStore } from '@/lib/store';
import { bibKey, fmtClock, fmtElapsed, parseElapsed } from '@/lib/results';
import { Button, Field, Input, Modal, useUI } from './ui';

/** Edit or delete a single finish record (fix a wrong BIB or a wrong time). */
export function RecordModal({ record, onClose }: { record: FinishRecord | null; onClose: () => void }) {
  const { snap, refresh, results } = useStore();
  const { toast } = useUI();
  const [bib, setBib] = useState('');
  const [time, setTime] = useState('');
  const [cur, setCur] = useState<FinishRecord | null>(null);
  const start = snap?.event.startMs ?? 0;
  if (record !== cur) {
    setCur(record);
    if (record) {
      setBib(record.bib ?? '');
      setTime(fmtElapsed(record.tsMs - start));
    }
  }
  if (!record) return null;
  const runner = results.byBib.get(bibKey(bib));
  const parsed = parseElapsed(time);

  const save = async () => {
    if (parsed == null) return toast('error', 'Time format: HH:MM:SS.t');
    try {
      await api.updateRecord(record.id, bib.trim() || null, start + parsed);
      await refresh();
      toast('success', 'Finish record updated');
      onClose();
    } catch (e) {
      const m = errMsg(e);
      toast('error', m === 'DUPLICATE' ? `BIB ${bib} already has a finish time` : m);
    }
  };
  const del = async () => {
    try {
      await api.deleteRecord(record.id);
      await refresh();
      onClose();
      toast('info', `Finish record ${record.bib ? 'for BIB ' + record.bib : ''} removed`, {
        label: 'Undo',
        run: () => api.restoreRecord(record.id).then(refresh).catch((e) => toast('error', errMsg(e))),
      });
    } catch (e) {
      toast('error', errMsg(e));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Edit finish record"
      width="max-w-md"
      footer={
        <>
          <Button variant="ghost" className="mr-auto text-rose-600 hover:bg-rose-50" onClick={del}>
            <Trash2 size={15} /> Remove
          </Button>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={parsed == null}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="BIB number" hint={bib.trim() ? (runner ? `✓ ${runner.name} (${runner.gender})` : 'Not in runner list — will show as unregistered') : 'Leave empty to keep it as a time without BIB'}>
          <Input autoFocus className="text-lg font-bold" value={bib} onChange={(e) => setBib(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
        </Field>
        <Field label="Finish time (race time)" hint={`Recorded at ${fmtClock(record.tsMs)} (time of day)`}>
          <Input className="tnum text-lg" value={time} onChange={(e) => setTime(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
        </Field>
      </div>
    </Modal>
  );
}
