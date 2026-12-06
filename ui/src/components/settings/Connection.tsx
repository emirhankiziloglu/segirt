// Owner: settings-network agent. Sections: connection, sitelimits.
import { useState } from 'react';
import { Button, IconButton, Switch, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { Plus, Trash2 } from 'lucide-react';
import type { ServerException, SiteLimit } from '../../types';
import { t } from '../../lib/i18n';
import { patchSettings } from '../../lib/store';
import { NumberField, NumberInput, Row, Section, TextKey, TextSetting, Toggle, useSettings } from './kit';

/** Host as typed or pasted: no scheme, path, credentials or leading www. */
export const cleanHost = (h: string) =>
  h
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .split(/[/?#]/)[0]
    .replace(/^.*@/, '')
    .replace(/^www\./, '');

export function SiteLimitsSettings() {
  const s = useSettings();
  const [draft, setDraft] = useState({ host: '', speedKb: 0, maxConnections: 0 });
  if (!s) return null;
  const list = s.siteLimits ?? [];
  const save = (next: SiteLimit[]) => patchSettings({ siteLimits: next });
  const update = (i: number, patch: Partial<SiteLimit>) => save(list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const add = () => {
    const host = cleanHost(draft.host);
    if (!host) return;
    save([...list, { host, speedKb: draft.speedKb, maxConnections: draft.maxConnections, enabled: true }]);
    setDraft({ host: '', speedKb: 0, maxConnections: 0 });
  };
  return (
    <Section
      title={t('Limits per server')}
      description={t(
        'Give a site its own speed limit or a maximum number of connections, for example to keep a slow host from being overloaded or to leave room for other downloads. A speed set on the download itself always wins. Subdomains are included.'
      )}
    >
      {list.length === 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          {t('No site limits yet.')}
        </Typography>
      )}
      <Table size="small" sx={{ tableLayout: 'fixed', mb: 3 }}>
        <TableHead>
          <TableRow>
            <TableCell>{t('Site')}</TableCell>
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
                <TextSetting value={r.host} placeholder="files.example.com" width="100%" mono ariaLabel={t('Site')} onCommit={(v) => update(i, { host: cleanHost(v) })} />
              </TableCell>
              <TableCell>
                <NumberInput value={r.maxConnections} min={0} max={100} width={110} placeholder={t('No cap')} ariaLabel={t('Connections')} onCommit={(n) => update(i, { maxConnections: n })} />
              </TableCell>
              <TableCell>
                <NumberInput value={r.speedKb} min={0} max={10_000_000} width={130} placeholder={t('No limit')} ariaLabel={t('Speed (KB/s)')} onCommit={(n) => update(i, { speedKb: n })} />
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
          <TableRow>
            <TableCell>
              <TextSetting value={draft.host} placeholder={t('Site, for example files.example.com')} width="100%" mono ariaLabel={t('Site')} onCommit={(v) => setDraft({ ...draft, host: v })} />
            </TableCell>
            <TableCell>
              <NumberInput value={draft.maxConnections} min={0} max={100} width={110} placeholder={t('No cap')} ariaLabel={t('Connections')} onCommit={(n) => setDraft({ ...draft, maxConnections: n })} />
            </TableCell>
            <TableCell>
              <NumberInput value={draft.speedKb} min={0} max={10_000_000} width={130} placeholder={t('No limit')} ariaLabel={t('Speed (KB/s)')} onCommit={(n) => setDraft({ ...draft, speedKb: n })} />
            </TableCell>
            <TableCell colSpan={2}>
              <Button variant="outlined" startIcon={<Plus size={16} />} disabled={!cleanHost(draft.host)} onClick={add}>
                {t('Add site')}
              </Button>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
      <Typography variant="caption" color="text.secondary">
        {t('0 = no limit. The limits apply to direct downloads.')}
      </Typography>
    </Section>
  );
}

function ServerExceptions() {
  const s = useSettings();
  const [host, setHost] = useState('');
  const [connections, setConnections] = useState(16);
  if (!s) return null;
  const list = s.serverExceptions ?? [];
  const save = (next: ServerException[]) => patchSettings({ serverExceptions: next });
  const update = (i: number, patch: Partial<ServerException>) => save(list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const add = () => {
    const h = cleanHost(host);
    if (!h) return;
    save([...list, { host: h, connections: Math.min(100, Math.max(1, connections || 8)), enabled: true }]);
    setHost('');
    setConnections(16);
  };
  return (
    <Section
      title={t('Server exceptions')}
      description={t(
        'Downloads from these servers always use their own number of connections instead of the one above: more for a fast mirror, fewer for a host that allows only a few. Subdomains are included.'
      )}
    >
      {list.length === 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          {t('No server exceptions yet.')}
        </Typography>
      )}
      <Table size="small" sx={{ tableLayout: 'fixed', mb: 3 }}>
        <TableHead>
          <TableRow>
            <TableCell>{t('Server')}</TableCell>
            <TableCell sx={{ width: 170 }}>{t('Connections')}</TableCell>
            <TableCell sx={{ width: 90 }}>{t('On')}</TableCell>
            <TableCell sx={{ width: 56 }} />
          </TableRow>
        </TableHead>
        <TableBody>
          {list.map((e, i) => (
            <TableRow key={i}>
              <TableCell>
                <TextSetting value={e.host} width="100%" mono ariaLabel={t('Server')} onCommit={(v) => update(i, { host: cleanHost(v) })} />
              </TableCell>
              <TableCell>
                <NumberInput value={e.connections} min={1} max={100} width={110} ariaLabel={t('Connections')} onCommit={(n) => update(i, { connections: n })} />
              </TableCell>
              <TableCell>
                <Switch checked={e.enabled} onChange={(ev) => update(i, { enabled: ev.target.checked })} slotProps={{ input: { 'aria-label': t('On') } }} />
              </TableCell>
              <TableCell>
                <IconButton size="small" aria-label={t('Remove')} onClick={() => save(list.filter((_, j) => j !== i))}>
                  <Trash2 size={16} />
                </IconButton>
              </TableCell>
            </TableRow>
          ))}
          <TableRow>
            <TableCell>
              <TextSetting value={host} placeholder={t('Server, for example mirror.example.com')} width="100%" mono ariaLabel={t('Server')} onCommit={setHost} />
            </TableCell>
            <TableCell>
              <NumberInput value={connections} min={1} max={100} width={110} ariaLabel={t('Connections')} onCommit={setConnections} />
            </TableCell>
            <TableCell colSpan={2}>
              <Button variant="outlined" startIcon={<Plus size={16} />} disabled={!cleanHost(host)} onClick={add}>
                {t('Add server')}
              </Button>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Section>
  );
}

export function ConnectionSettings() {
  const s = useSettings();
  if (!s) return null;
  return (
    <>
      <Section title={t('Connections')}>
        <Row
          label={t('Connections per download')}
          help={t(
            'Each download is split into this many parallel connections (default 8). Idle connections take over the slowest ranges so the line stays saturated until the end. You can also change it per download while it runs.'
          )}
          htmlFor="set-threads"
        >
          <NumberField k="threads" min={1} max={100} width={110} />
        </Row>
        <Toggle
          k="replaceSlowConnections"
          label={t('Reconnect slow connections')}
          help={t(
            'On by default. A connection that stays far slower than the others of the same download is closed and opened again, often to a faster server of the site. Not used while a speed limit is on.'
          )}
        />
        <Toggle
          k="spreadConnections"
          label={t('Use every server of a site')}
          help={t(
            'On by default. Many download sites answer from several servers. The connections of a download are spread over all of them instead of all going to the first one, which is faster when one server is busy. Not used with the Tor proxy.'
          )}
        />
        <Toggle
          k="autoConnections"
          label={t('Add connections automatically')}
          help={t('On by default. Adds more connections, up to 64, as long as each step makes the download clearly faster. Uses fewer if the site refuses them.')}
        />
        {s.autoConnections && (
          <>
            <Toggle
              k="fastStartBigFiles"
              label={t('Start big files with 16 connections')}
              help={t(
                'On by default. Files at least as big as the size below start with 16 connections instead of the number above, so they reach full speed sooner. Only when the number above is lower than 16, the server allows resuming and no speed limit, site limit or server exception applies.'
              )}
            />
            {s.fastStartBigFiles && (
              <Row label={t('Big files from (MB)')} help={t('Default 32 MB.')} htmlFor="set-fastStartMinMb">
                <NumberField k="fastStartMinMb" min={1} max={102400} width={120} />
              </Row>
            )}
          </>
        )}
        <Row label={t('Retries per connection')} htmlFor="set-retries">
          <NumberField k="retries" min={0} max={50} width={100} />
        </Row>
      </Section>
      <ServerExceptions />
      <Section title={t('Disk space')}>
        <Row
          label={t('Pause downloads when free space drops below (GB)')}
          help={t('Default 1 GB. Running downloads are paused before the drive fills up, and you get a warning. 0 = off.')}
          htmlFor="set-minFreeGb"
        >
          <NumberField k="minFreeGb" min={0} max={10000} width={100} />
        </Row>
        <Row label={t('User-Agent')} help={t('Sent with direct downloads unless the browser extension provides its own.')} htmlFor="set-userAgent">
          <TextKey k="userAgent" width={380} mono />
        </Row>
      </Section>
    </>
  );
}
