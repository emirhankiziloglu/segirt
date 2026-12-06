// Named download queues (IDM style): each one has its own number of downloads at the same time
// and its own start and stop times. The main queue keeps the settings of "Queue and schedule".
import { useState } from 'react';
import { Box, Button, Card, IconButton, Switch, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import { CalendarClock, ListOrdered, Play, Plus, Square, Trash2 } from 'lucide-react';
import type { QueueDef } from '../../types';
import { api } from '../../lib/api';
import { t } from '../../lib/i18n';
import { openSettings, patchSettings, run, useApp } from '../../lib/store';
import { Flex } from '../Flex';
import { NumberInput, Row, Section, TextSetting, useSettings } from './kit';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MAX_QUEUES = 16;

function newId(list: QueueDef[]): string {
  let n = list.length + 1;
  while (list.some((q) => q.id === `q${n}`)) n++;
  return `q${n}`;
}

function TimeInput({ value, onChange, label, disabled }: { value: string; onChange: (v: string) => void; label: string; disabled?: boolean }) {
  return <TextField type="time" value={value} disabled={disabled} sx={{ width: 130 }} onChange={(e) => e.target.value && onChange(e.target.value)} slotProps={{ htmlInput: { 'aria-label': label } }} />;
}

function QueueCard({ q, onChange, onRemove, counts }: { q: QueueDef; onChange: (patch: Partial<QueueDef>) => void; onRemove: () => void; counts: { waiting: number; running: number } }) {
  return (
    <Card component="section" sx={{ p: 5, mb: 4 }} aria-label={q.name}>
      <Flex direction="row" alignItems="center" spacing={3}>
        {q.scheduleEnabled ? <CalendarClock size={18} /> : <ListOrdered size={18} />}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <TextSetting value={q.name} width="100%" ariaLabel={t('Queue name')} onCommit={(v) => v.trim() && onChange({ name: v.trim() })} />
        </Box>
        <Typography variant="body2" color="text.secondary" className="tabular-nums" noWrap>
          {t('{running} running · {waiting} waiting', counts)}
        </Typography>
        <Tooltip title={t('Start queue')}>
          <IconButton aria-label={t('Start queue')} onClick={() => run(() => api.queueStart(q.id))}>
            <Play size={17} />
          </IconButton>
        </Tooltip>
        <Tooltip title={t('Stop queue')}>
          <IconButton aria-label={t('Stop queue')} onClick={() => run(() => api.queueStop(q.id))}>
            <Square size={16} />
          </IconButton>
        </Tooltip>
        <Tooltip title={t('Delete queue')}>
          <IconButton aria-label={t('Delete queue')} color="error" onClick={onRemove}>
            <Trash2 size={17} />
          </IconButton>
        </Tooltip>
      </Flex>
      <Box sx={{ mt: 2 }}>
        <Row label={t('Downloads at the same time')} help={t('Runs next to the main queue and the other queues.')}>
          <NumberInput value={q.maxConcurrent} min={1} max={32} width={100} ariaLabel={t('Downloads at the same time')} onCommit={(n) => onChange({ maxConcurrent: n })} />
        </Row>
        <Row label={t('Start on a schedule')} help={t('Starts the paused and failed downloads of this queue at the start time.')}>
          <Flex direction="row" spacing={2} alignItems="center">
            <Switch checked={q.scheduleEnabled} onChange={(e) => onChange({ scheduleEnabled: e.target.checked })} slotProps={{ input: { 'aria-label': t('Start on a schedule') } }} />
            <TimeInput value={q.start} label={t('Start at')} disabled={!q.scheduleEnabled} onChange={(v) => onChange({ start: v })} />
          </Flex>
        </Row>
        <Row label={t('Stop at')} help={t('Pauses the downloads of this queue that are still running.')} disabled={!q.scheduleEnabled}>
          <Flex direction="row" spacing={2} alignItems="center">
            <Switch checked={q.stopEnabled} disabled={!q.scheduleEnabled} onChange={(e) => onChange({ stopEnabled: e.target.checked })} slotProps={{ input: { 'aria-label': t('Stop at') } }} />
            <TimeInput value={q.stop} label={t('Stop at')} disabled={!q.scheduleEnabled || !q.stopEnabled} onChange={(v) => onChange({ stop: v })} />
          </Flex>
        </Row>
        <Row label={t('Days')} disabled={!q.scheduleEnabled}>
          <ToggleButtonGroup size="small" disabled={!q.scheduleEnabled} value={q.days} onChange={(_, v: number[]) => onChange({ days: [...v].sort() })} aria-label={t('Days')}>
            {DAYS.map((d, i) => (
              <ToggleButton key={d} value={i} sx={{ px: 2 }}>
                {t(d)}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </Row>
      </Box>
    </Card>
  );
}

export function QueuesSettings() {
  const s = useSettings();
  const downloads = useApp((x) => x.downloads);
  const [removing, setRemoving] = useState<QueueDef | null>(null);
  if (!s) return null;
  const list = s.queues ?? [];
  const save = (next: QueueDef[]) => patchSettings({ queues: next });
  const update = (id: string, patch: Partial<QueueDef>) => save(list.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  const countsOf = (id: string) => {
    const mine = downloads.filter((d) => d.queue === id);
    return { running: mine.filter((d) => d.status === 'active').length, waiting: mine.filter((d) => d.status === 'queued' || d.status === 'paused').length };
  };
  const add = () => {
    const name = t('Queue {n}', { n: list.length + 1 });
    save([...list, { id: newId(list), name, maxConcurrent: 1, scheduleEnabled: false, start: '02:00', stopEnabled: false, stop: '08:00', days: [0, 1, 2, 3, 4, 5, 6] }]);
  };

  return (
    <>
      <Section
        title={t('Queues')}
        description={t('Put downloads into separate queues, for example one for the night and one for work files. Each queue runs its own number of downloads at the same time and can start and stop on its own schedule. Downloads without a queue are in the main queue.')}
        action={
          <Button variant="contained" startIcon={<Plus size={16} />} disabled={list.length >= MAX_QUEUES} onClick={add}>
            {t('New queue')}
          </Button>
        }
      >
        <Row label={t('Main queue')} help={t('Uses “Downloads at the same time” and the scheduler in Queue and schedule.')}>
          <Button variant="text" onClick={() => openSettings('scheduler')}>
            {t('Open')}
          </Button>
        </Row>
        {list.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ pt: 2 }}>
            {t('No named queues yet. Move a download into a queue from its menu, or choose a queue when you add it.')}
          </Typography>
        )}
      </Section>
      {list.map((q) => (
        <QueueCard key={q.id} q={q} counts={countsOf(q.id)} onChange={(patch) => update(q.id, patch)} onRemove={() => setRemoving(q)} />
      ))}
      {removing && (
        <Card sx={{ p: 5, mb: 4 }} role="alertdialog" aria-label={t('Delete queue')}>
          <Typography variant="subtitle2">{t('Delete the queue “{name}”?', { name: removing.name })}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            {t('Its downloads stay in the list and move to the main queue.')}
          </Typography>
          <Flex direction="row" spacing={2} sx={{ mt: 3 }}>
            <Button onClick={() => setRemoving(null)}>{t('Cancel')}</Button>
            <Button
              variant="contained"
              color="error"
              onClick={async () => {
                const ids = downloads.filter((d) => d.queue === removing.id).map((d) => d.id);
                if (ids.length) await run(() => api.setQueue(ids, null));
                await save(list.filter((q) => q.id !== removing.id));
                setRemoving(null);
              }}
            >
              {t('Delete queue')}
            </Button>
          </Flex>
        </Card>
      )}
    </>
  );
}
