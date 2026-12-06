// Owner: settings-network agent. Sections: connection, sitelimits.
import { Button, IconButton, MenuItem, Select, Switch, Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material';
import { Plus, Trash2 } from 'lucide-react';
import type { SiteLimit } from '../../types';
import { t } from '../../lib/i18n';
import { patchSettings } from '../../lib/store';
import { NumberField, Row, Section, TextSetting, Toggle, useSettings } from './kit';

export function SiteLimitsSettings() {
  const s = useSettings();
  if (!s) return null;
  const list = s.siteLimits ?? [];
  const save = (next: SiteLimit[]) => patchSettings({ siteLimits: next });
  const update = (i: number, patch: Partial<SiteLimit>) => save(list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <Section title={t('Limits per server')} description={t('Some servers block or slow down many parallel connections. A row caps connections and speed for that host and its subdomains.')}>
      {list.length > 0 && (
        <Table size="small" sx={{ tableLayout: 'fixed', mb: 3 }}>
          <TableHead>
            <TableRow>
              <TableCell>{t('Server')}</TableCell>
              <TableCell sx={{ width: 150 }}>{t('Connections')}</TableCell>
              <TableCell sx={{ width: 170 }}>{t('Speed (KB/s)')}</TableCell>
              <TableCell sx={{ width: 90 }}>{t('On')}</TableCell>
              <TableCell sx={{ width: 56 }} />
            </TableRow>
          </TableHead>
          <TableBody>
            {list.map((r, i) => (
              <TableRow key={i}>
                <TableCell>
                  <TextSetting value={r.host} placeholder="files.example.com" width="100%" onCommit={(v) => update(i, { host: v.trim().toLowerCase() })} />
                </TableCell>
                <TableCell>
                  <TextSetting value={String(r.maxConnections || '')} placeholder={t('No cap')} width={110} onCommit={(v) => update(i, { maxConnections: Number(v) || 0 })} />
                </TableCell>
                <TableCell>
                  <TextSetting value={String(r.speedKb || '')} placeholder={t('No limit')} width={130} onCommit={(v) => update(i, { speedKb: Number(v) || 0 })} />
                </TableCell>
                <TableCell>
                  <Switch checked={r.enabled} onChange={(e) => update(i, { enabled: e.target.checked })} slotProps={{ input: { 'aria-label': t('On') } }} />
                </TableCell>
                <TableCell>
                  <IconButton size="small" aria-label={t('Remove')} onClick={() => save(list.filter((_, j) => j !== i))}>
                    <Trash2 size={16} />
                  </IconButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Button variant="outlined" startIcon={<Plus size={16} />} onClick={() => save([...list, { host: '', maxConnections: 4, speedKb: 0, enabled: true }])}>
        {t('Add server')}
      </Button>
    </Section>
  );
}

export function ConnectionSettings() {
  const s = useSettings();
  if (!s) return null;
  return (
    <>
      <Section title={t('Connections')}>
        <Row label={t('Connection cap per file')} help={t('Segirt uses fewer when the file is small or the server refuses ranges.')} htmlFor="set-threads">
          <Select id="set-threads" value={[1, 2, 4, 8, 16, 32].includes(s.threads) ? s.threads : 8} onChange={(e) => patchSettings({ threads: Number(e.target.value) })} sx={{ width: 120 }}>
            {[1, 2, 4, 8, 16, 32].map((n) => (
              <MenuItem key={n} value={n}>
                {n}
              </MenuItem>
            ))}
          </Select>
        </Row>
        <Toggle k="autoConnections" label={t('Add connections while it helps')} help={t('Measures the speed and only keeps extra connections that make the download faster.')} />
        <Toggle k="fastStartBigFiles" label={t('Start big files with more connections')} />
        <Toggle k="replaceSlowConnections" label={t('Replace slow connections')} />
        <Row label={t('Retries per connection')} htmlFor="set-retries">
          <NumberField k="retries" min={0} max={50} />
        </Row>
      </Section>
      <Section title={t('Speed')}>
        <Row label={t('Overall speed limit')} help={t('0 = no limit.')} htmlFor="set-speedLimit">
          <NumberField k="speedLimit" min={0} max={10_000_000} width={170} suffix="KB/s" />
        </Row>
      </Section>
    </>
  );
}
