// Owner: settings-network agent. Section: network (proxy, DNS, network adapter).
import { useEffect, useMemo, useState } from 'react';
import { Box, Button, IconButton, MenuItem, Radio, Select, Typography } from '@mui/material';
import { Plus, Trash2 } from 'lucide-react';
import type { DnsPreset, DnsTestResult } from '../../types';
import { api, errorText } from '../../lib/api';
import { t } from '../../lib/i18n';
import { patchSettings, toast } from '../../lib/store';
import { Flex } from '../Flex';
import { NumberField, Row, Section, SelectKey, TextKey, TextSetting, useSettings } from './kit';

type Tone = 'ok' | 'bad' | 'muted';
const toneColor = (tone: Tone) => (tone === 'ok' ? 'success.main' : tone === 'bad' ? 'error.main' : 'text.secondary');

function ProxySection() {
  const s = useSettings();
  const [state, setState] = useState<{ busy: boolean; text: string; tone: Tone }>({ busy: false, text: '', tone: 'muted' });
  if (!s) return null;
  const manual = s.proxyMode === 'manual';

  async function test() {
    if (!s) return;
    setState({ busy: true, text: t('Checking the connection…'), tone: 'muted' });
    try {
      const r = await api.proxyTest(s);
      const where = [r.ip, r.country].filter(Boolean).join(', ');
      setState({ busy: false, text: t('Connected in {ms} ms. Sites see {address}.', { ms: r.ms, address: where || '?' }), tone: 'ok' });
    } catch (e) {
      setState({ busy: false, text: errorText(e), tone: 'bad' });
    }
  }

  return (
    <Section title={t('Proxy')}>
      <Row
        label={t('Proxy for downloads')}
        help={t('Used for direct downloads and videos. Torrents have their own proxy under Torrent → Privacy. While Download through Tor is on, Tor is used instead.')}
        htmlFor="set-proxyMode"
      >
        <SelectKey
          k="proxyMode"
          width={300}
          options={[
            { value: 'off', label: t('No proxy, connect directly') },
            { value: 'system', label: t('Use the Windows proxy settings') },
            { value: 'manual', label: t('Use this proxy') }
          ]}
        />
      </Row>
      {manual && (
        <>
          <Row label={t('Type')} htmlFor="set-proxyType">
            <SelectKey
              k="proxyType"
              width={300}
              options={[
                { value: 'http', label: 'HTTP' },
                { value: 'https', label: 'HTTPS' },
                { value: 'socks5', label: 'SOCKS5' },
                { value: 'socks5h', label: t('SOCKS5, names looked up by the proxy') },
                { value: 'socks4', label: 'SOCKS4' }
              ]}
            />
          </Row>
          <Row label={t('Address')} htmlFor="set-proxyHost">
            <TextKey k="proxyHost" width={300} mono placeholder="proxy.example.com" />
          </Row>
          <Row label={t('Port')} htmlFor="set-proxyPort">
            <NumberField k="proxyPort" min={1} max={65535} width={120} />
          </Row>
          <Row label={t('User name (optional)')} htmlFor="set-proxyUser">
            <TextKey k="proxyUser" width={300} />
          </Row>
          <Row label={t('Password (optional)')} htmlFor="set-proxyPassword">
            <TextKey k="proxyPassword" width={300} password />
          </Row>
          <Row label={t('Connect directly to')} help={t('Sites listed here skip the proxy, separated by commas. Subdomains are included.')} htmlFor="set-proxyBypass">
            <TextKey k="proxyBypass" width={300} mono />
          </Row>
        </>
      )}
      {s.proxyMode !== 'off' && (
        <Flex direction="row" alignItems="center" spacing={3} sx={{ mt: 2 }}>
          <Button variant="outlined" disabled={state.busy || (manual && !s.proxyHost.trim())} onClick={test}>
            {t('Test')}
          </Button>
          {state.text && (
            <Typography variant="body2" role="status" sx={{ color: toneColor(state.tone) }}>
              {state.text}
            </Typography>
          )}
        </Flex>
      )}
    </Section>
  );
}

function DnsSection() {
  const s = useSettings();
  const [presets, setPresets] = useState<DnsPreset[]>([]);
  const [results, setResults] = useState<Record<string, DnsTestResult>>({});
  const [testing, setTesting] = useState(false);
  const [name, setName] = useState('');
  const [servers, setServers] = useState('');
  useEffect(() => {
    api.dnsPresets().then(setPresets).catch(() => {});
  }, []);

  const custom = s?.dnsCustom ?? [];
  const choices = useMemo(
    () => [
      ...presets.map((p) => ({ id: p.id, name: p.name, servers: p.servers, note: t(p.note), custom: false })),
      ...custom.map((d) => ({ id: d.name, name: d.name, servers: d.servers, note: t('Added by you'), custom: true }))
    ],
    [presets, custom]
  );
  const fastest = useMemo(
    () =>
      Object.values(results)
        .filter((r) => r.ms != null && choices.some((c) => c.id === r.id))
        .sort((a, b) => (a.ms ?? 0) - (b.ms ?? 0))[0] ?? null,
    [results, choices]
  );
  if (!s) return null;

  const choose = (id: string) => patchSettings({ dnsMode: 'custom', dnsProvider: id });
  async function test() {
    setTesting(true);
    try {
      const res = await api.dnsTest(choices.map((c) => ({ id: c.id, servers: c.servers })));
      setResults(Object.fromEntries(res.map((r) => [r.id, r])));
    } catch (e) {
      toast('error', errorText(e));
    } finally {
      setTesting(false);
    }
  }
  function add() {
    const n = name.trim();
    const sv = servers.trim();
    if (!n || !sv) return;
    if (choices.some((c) => c.id.toLowerCase() === n.toLowerCase())) {
      toast('error', t('A DNS server with this name is already in the list.'));
      return;
    }
    patchSettings({ dnsCustom: [...custom, { name: n, servers: sv }] });
    setName('');
    setServers('');
  }
  function remove(id: string) {
    patchSettings({ dnsCustom: custom.filter((d) => d.name !== id), ...(s?.dnsProvider === id ? { dnsProvider: 'cloudflare' } : {}) });
  }

  return (
    <Section title={t('DNS')}>
      <Row
        label={t('Name lookups')}
        help={t('The DNS server finds the address of each download site. A faster one makes downloads start sooner. Used for direct downloads; videos and torrents use the system’s DNS.')}
        htmlFor="set-dnsMode"
      >
        <SelectKey
          k="dnsMode"
          width={300}
          options={[
            { value: 'system', label: t('Use the system’s DNS') },
            { value: 'custom', label: t('Use the DNS server chosen below') }
          ]}
        />
      </Row>
      <Box
        role="radiogroup"
        aria-label={t('DNS')}
        sx={(th) => ({ mt: 2, border: `1px solid ${th.vars.palette.line.main}`, borderRadius: '10px', overflow: 'hidden', opacity: s.dnsMode === 'system' ? 0.7 : 1 })}
      >
        {choices.map((c) => {
          const r = results[c.id];
          const isFastest = fastest?.id === c.id;
          return (
            <Flex
              key={c.id}
              direction="row"
              alignItems="center"
              spacing={2}
              sx={(th) => ({ px: 2, py: 1, '& + &': { borderTop: `1px solid ${th.vars.palette.line.main}` } })}
            >
              <Radio size="small" checked={s.dnsMode === 'custom' && s.dnsProvider === c.id} onChange={() => choose(c.id)} slotProps={{ input: { 'aria-label': c.name } }} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" noWrap>
                  {c.name}
                </Typography>
                <Typography variant="caption" color="text.secondary" noWrap component="div">
                  {c.note}
                </Typography>
              </Box>
              <Typography variant="caption" color="text.secondary" noWrap sx={{ flex: 1, minWidth: 0, fontFamily: 'ui-monospace, Consolas, monospace' }}>
                {c.servers}
              </Typography>
              <Box sx={{ width: 90, textAlign: 'end', flexShrink: 0 }}>
                {r?.ms != null ? (
                  <>
                    <Typography variant="caption" sx={{ color: isFastest ? 'success.main' : 'text.primary', fontWeight: isFastest ? 600 : 400 }}>
                      {Math.round(r.ms)} ms
                    </Typography>
                    {isFastest && (
                      <Typography variant="caption" component="div" sx={{ color: 'success.main' }}>
                        {t('Fastest')}
                      </Typography>
                    )}
                  </>
                ) : r ? (
                  <Typography variant="caption" sx={{ color: 'error.main' }}>
                    {t('No answer')}
                  </Typography>
                ) : null}
              </Box>
              <Box sx={{ width: 34, flexShrink: 0 }}>
                {c.custom && (
                  <IconButton size="small" aria-label={t('Remove')} onClick={() => remove(c.id)}>
                    <Trash2 size={16} />
                  </IconButton>
                )}
              </Box>
            </Flex>
          );
        })}
      </Box>
      <Flex direction="row" alignItems="center" spacing={2} sx={{ mt: 2, flexWrap: 'wrap', rowGap: 1 }}>
        <Button variant="outlined" disabled={testing || !choices.length} onClick={test}>
          {testing ? t('Testing…') : t('Test speed')}
        </Button>
        <Button variant="outlined" disabled={!fastest || testing} onClick={() => fastest && choose(fastest.id)}>
          {t('Use the fastest')}
        </Button>
        {fastest && (
          <Typography variant="body2" color="text.secondary">
            {t('Fastest here: {name}', { name: choices.find((c) => c.id === fastest.id)?.name ?? '' })}
          </Typography>
        )}
      </Flex>
      <Row
        label={t('Add your own DNS server')}
        help={t('For example the one your provider or your company gives you. Several addresses can be separated by commas; IPv6 works too.')}
      >
        <Flex direction="row" alignItems="center" spacing={2}>
          <TextSetting value={name} width={150} placeholder={t('Name')} ariaLabel={t('Name')} onCommit={setName} />
          <TextSetting value={servers} width={220} mono placeholder="192.168.1.1, 2001:db8::53" ariaLabel={t('Add your own DNS server')} onCommit={setServers} />
          <Button variant="outlined" startIcon={<Plus size={16} />} disabled={!name.trim() || !servers.trim()} onClick={add}>
            {t('Add')}
          </Button>
        </Flex>
      </Row>
    </Section>
  );
}

function AdapterSection() {
  const s = useSettings();
  const [adapters, setAdapters] = useState<{ name: string; ip: string }[]>([]);
  const load = () => api.networkAdapters().then(setAdapters).catch(() => {});
  useEffect(() => {
    load();
  }, []);
  if (!s) return null;
  const missing = !!s.bindAddress && adapters.length > 0 && !adapters.some((a) => a.ip === s.bindAddress);
  return (
    <Section title={t('Network adapter')}>
      <Row
        label={t('Send downloads through')}
        help={
          <>
            {t('Direct and video downloads use only this network adapter. If it is not connected, for example while the VPN is off, they stop instead of going out another way. Torrents have their own setting.')}
            {missing && (
              <Typography variant="body2" component="div" sx={{ color: 'warning.main', mt: 1 }}>
                {t('This adapter is not connected now, so downloads cannot start.')}
              </Typography>
            )}
          </>
        }
        htmlFor="set-bindAddress"
      >
        <Flex direction="row" alignItems="center" spacing={2}>
          <Select id="set-bindAddress" value={s.bindAddress} onChange={(e) => patchSettings({ bindAddress: String(e.target.value) })} displayEmpty sx={{ width: 300 }}>
            <MenuItem value="">{t('Any adapter (the system decides)')}</MenuItem>
            {adapters.map((a) => (
              <MenuItem key={a.name + a.ip} value={a.ip}>
                {a.name} — {a.ip}
              </MenuItem>
            ))}
            {missing && (
              <MenuItem value={s.bindAddress}>
                {s.bindAddress} — {t('Not connected')}
              </MenuItem>
            )}
          </Select>
          <Button variant="outlined" onClick={load}>
            {t('Refresh')}
          </Button>
        </Flex>
      </Row>
    </Section>
  );
}

export function NetworkSettings() {
  return (
    <>
      <ProxySection />
      <DnsSection />
      <AdapterSection />
    </>
  );
}
