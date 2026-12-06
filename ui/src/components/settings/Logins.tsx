// Owner: settings-network agent. Section: logins (saved site logins, basic or bearer).
import { useMemo, useState } from 'react';
import { Box, Button, Card, Checkbox, Chip, FormControlLabel, IconButton, Switch, TextField, Typography } from '@mui/material';
import { Eye, EyeOff, KeyRound, Pencil, Plus, Trash2 } from 'lucide-react';
import type { SiteLogin } from '../../types';
import { api, errorText } from '../../lib/api';
import { t } from '../../lib/i18n';
import { patchSettings } from '../../lib/store';
import { IconBox } from '../common';
import { Flex } from '../Flex';
import { cleanHost } from './Connection';
import { Section, TextSetting, Toggle, useSettings } from './kit';

type Tone = 'ok' | 'bad' | 'muted';
const toneColor = (tone: Tone) => (tone === 'ok' ? 'success.main' : tone === 'bad' ? 'error.main' : 'text.secondary');

const KINDS: { id: SiteLogin['kind']; title: string; desc: string }[] = [
  { id: 'basic', title: 'User name and password', desc: 'The usual login of a site or file server.' },
  { id: 'bearer', title: 'Access token', desc: 'A key the site gives you, sent as Bearer token.' }
];

const blank = { host: '', user: '', password: '', kind: 'basic' as SiteLogin['kind'], subdomains: true };

function KindPicker({ value, onChange }: { value: SiteLogin['kind']; onChange: (k: SiteLogin['kind']) => void }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }} role="radiogroup" aria-label={t('Type')}>
      {KINDS.map((k) => {
        const on = value === k.id;
        return (
          <Box
            key={k.id}
            component="button"
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(k.id)}
            sx={(th) => ({
              textAlign: 'start',
              cursor: 'pointer',
              font: 'inherit',
              color: 'inherit',
              bgcolor: on ? th.vars.palette.background.muted : 'transparent',
              border: `1px solid ${on ? th.vars.palette.primary.main : th.vars.palette.line.main}`,
              borderRadius: '10px',
              px: 3,
              py: 2.5
            })}
          >
            <Typography variant="subtitle2" component="span" sx={{ display: "block" }}>
              {t(k.title)}
            </Typography>
            <Typography variant="caption" color="text.secondary" component="span" sx={{ display: "block" }}>
              {t(k.desc)}
            </Typography>
          </Box>
        );
      })}
    </Box>
  );
}

function Field({ label, children, grow }: { label: string; children: React.ReactNode; grow?: boolean }) {
  return (
    <Box sx={{ flex: grow ? 1 : undefined, minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 0.75 }}>
        {label}
      </Typography>
      {children}
    </Box>
  );
}

export function LoginsSettings() {
  const s = useSettings();
  const [form, setForm] = useState(blank);
  const [show, setShow] = useState(false);
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<number | null>(null);
  const [reveal, setReveal] = useState<Record<number, boolean>>({});
  const [tests, setTests] = useState<Record<string, { busy: boolean; text: string; tone: Tone }>>({});

  const list = s?.siteLogins ?? [];
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return list.map((l, i) => ({ l, i })).filter(({ l }) => !q || l.host.includes(q) || l.user.toLowerCase().includes(q));
  }, [list, search]);
  if (!s) return null;

  const host = cleanHost(form.host);
  const replaces = !!host && list.some((l) => l.host === host);
  const ready = !!host && !!form.password && (form.kind === 'bearer' || !!form.user.trim());
  const save = (next: SiteLogin[]) => patchSettings({ siteLogins: next });
  const update = (i: number, patch: Partial<SiteLogin>) => save(list.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  function add() {
    if (!ready) return;
    const login: SiteLogin = { host, user: form.kind === 'bearer' ? '' : form.user.trim(), password: form.password, kind: form.kind, subdomains: form.subdomains, enabled: true };
    save([...list.filter((l) => l.host !== login.host), login]);
    setForm(blank);
    setEdit(null);
  }

  async function test(l: SiteLogin, key: string) {
    setTests((x) => ({ ...x, [key]: { busy: true, text: t('Asking the site…'), tone: 'muted' } }));
    let res: { busy: boolean; text: string; tone: Tone };
    try {
      const code = await api.loginTest(l);
      res =
        code === 401 || code === 403
          ? { busy: false, text: t('The site refused this login (HTTP {code}).', { code }), tone: 'bad' }
          : code < 400
            ? { busy: false, text: t('The site accepted the request (HTTP {code}). Some sites only check the login on the file itself.', { code }), tone: 'ok' }
            : { busy: false, text: t('The site answered HTTP {code}. Its front page may not need a login; try a download.', { code }), tone: 'muted' };
    } catch (e) {
      res = { busy: false, text: errorText(e), tone: 'bad' };
    }
    setTests((x) => ({ ...x, [key]: res }));
  }

  return (
    <>
      <Section
        title={t('Sites that need a login')}
        description={t('Save a login once and every download from that site, including several links at once and LinkGrabber, logs in by itself. Logins are only sent over HTTPS, and passwords are encrypted with your Windows account.')}
      >
        <Toggle
          k="loginsAuto"
          label={t('Use saved logins automatically')}
          help={t('On by default. Downloads from a saved site use its login without asking. A login typed in the new download window always wins.')}
        />
      </Section>

      <Section title={t('Add a login')}>
        <Flex spacing={3}>
          <KindPicker value={form.kind} onChange={(kind) => setForm({ ...form, kind })} />
          <Field label={t('Site')}>
            <TextSetting value={form.host} width="100%" mono placeholder="files.example.com" ariaLabel={t('Site')} onCommit={(v) => setForm({ ...form, host: v })} />
          </Field>
          <Flex direction="row" spacing={2}>
            {form.kind === 'basic' && (
              <Field label={t('User name')} grow>
                <TextSetting value={form.user} width="100%" ariaLabel={t('User name')} onCommit={(v) => setForm({ ...form, user: v })} />
              </Field>
            )}
            <Field label={form.kind === 'bearer' ? t('Token') : t('Password')} grow>
              <TextSetting
                value={form.password}
                width="100%"
                mono={form.kind === 'bearer'}
                password={!show}
                ariaLabel={form.kind === 'bearer' ? t('Token') : t('Password')}
                onCommit={(v) => setForm({ ...form, password: v })}
              />
            </Field>
          </Flex>
          <Flex direction="row" alignItems="center" spacing={3} sx={{ flexWrap: 'wrap' }}>
            <FormControlLabel
              sx={{ flex: 1 }}
              control={<Checkbox size="small" checked={form.subdomains} onChange={(e) => setForm({ ...form, subdomains: e.target.checked })} />}
              label={<Typography variant="body2">{t('Also use it for subdomains such as cdn.{site}', { site: host || 'example.com' })}</Typography>}
            />
            {replaces && (
              <Typography variant="body2" sx={{ color: 'warning.main' }}>
                {t('Replaces the saved login of this site.')}
              </Typography>
            )}
            <Button variant="contained" startIcon={<Plus size={16} />} disabled={!ready} onClick={add}>
              {t('Save login')}
            </Button>
          </Flex>
        </Flex>
      </Section>

      <Section
        title={`${t('Saved sites')} · ${list.length}`}
        action={
          <Flex direction="row" alignItems="center" spacing={3}>
            {list.length > 3 && <TextField value={search} sx={{ width: 200 }} placeholder={t('Search')} onChange={(e) => setSearch(e.target.value)} slotProps={{ htmlInput: { 'aria-label': t('Search') } }} />}
            <FormControlLabel control={<Checkbox size="small" checked={show} onChange={(e) => setShow(e.target.checked)} />} label={<Typography variant="body2">{t('Show passwords')}</Typography>} />
          </Flex>
        }
      >
        {shown.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
            {list.length ? t('No saved site matches.') : t('No saved sites yet. Add one above, or tick “Remember for this site” when a download asks for a login.')}
          </Typography>
        )}
        <Flex spacing={2}>
          {shown.map(({ l, i }) => {
            const key = `${l.host}#${i}`;
            const result = tests[key];
            const revealed = show || !!reveal[i];
            return (
              <Card key={i} variant="outlined" sx={{ boxShadow: 'none', opacity: l.enabled ? 1 : 0.6 }}>
                <Flex direction="row" alignItems="center" spacing={3} sx={{ px: 3, py: 2.5 }}>
                  <IconBox icon={KeyRound} />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Flex direction="row" alignItems="center" spacing={2}>
                      <Typography variant="subtitle2" noWrap sx={{ fontFamily: 'ui-monospace, Consolas, monospace' }}>
                        {l.host || t('(no site)')}
                      </Typography>
                      <Chip size="small" variant="outlined" label={l.kind === 'bearer' ? t('Token') : t('Password')} />
                      {l.subdomains && (
                        <Typography variant="caption" color="text.secondary" noWrap>
                          {t('+ subdomains')}
                        </Typography>
                      )}
                    </Flex>
                    <Typography variant="caption" color="text.secondary" component="div" noWrap>
                      {l.kind === 'bearer' ? t('Sent as Bearer token') : l.user || t('(no user name)')}
                      <Box component="span" sx={{ ml: 2, fontFamily: revealed ? 'ui-monospace, Consolas, monospace' : undefined }}>
                        {revealed ? l.password : '••••••••'}
                      </Box>
                    </Typography>
                  </Box>
                  <IconButton size="small" aria-label={reveal[i] ? t('Hide') : t('Show')} onClick={() => setReveal((r) => ({ ...r, [i]: !r[i] }))}>
                    {reveal[i] ? <EyeOff size={16} /> : <Eye size={16} />}
                  </IconButton>
                  <Button variant="outlined" size="small" disabled={result?.busy} onClick={() => test(l, key)}>
                    {t('Test')}
                  </Button>
                  <Button variant="text" size="small" startIcon={<Pencil size={14} />} onClick={() => setEdit(edit === i ? null : i)}>
                    {edit === i ? t('Done') : t('Edit')}
                  </Button>
                  <Switch checked={l.enabled} onChange={(e) => update(i, { enabled: e.target.checked })} slotProps={{ input: { 'aria-label': t('Use this login') } }} />
                  <IconButton
                    size="small"
                    aria-label={t('Remove')}
                    onClick={() => {
                      save(list.filter((_, j) => j !== i));
                      setEdit(null);
                    }}
                  >
                    <Trash2 size={16} />
                  </IconButton>
                </Flex>
                {result?.text && (
                  <Typography variant="caption" component="div" role="status" sx={{ px: 3, pb: 2, color: toneColor(result.tone) }}>
                    {result.text}
                  </Typography>
                )}
                {edit === i && (
                  <Box sx={(th) => ({ borderTop: `1px solid ${th.vars.palette.line.main}`, px: 3, py: 3 })}>
                    <Flex spacing={2}>
                      <Flex direction="row" spacing={2}>
                        <Field label={t('Site')} grow>
                          <TextSetting value={l.host} width="100%" mono ariaLabel={t('Site')} onCommit={(v) => update(i, { host: cleanHost(v) })} />
                        </Field>
                        <Field label={t('Type')} grow>
                          <KindPicker value={l.kind} onChange={(kind) => update(i, { kind })} />
                        </Field>
                      </Flex>
                      <Flex direction="row" spacing={2}>
                        {l.kind === 'basic' && (
                          <Field label={t('User name')} grow>
                            <TextSetting value={l.user} width="100%" ariaLabel={t('User name')} onCommit={(v) => update(i, { user: v.trim() })} />
                          </Field>
                        )}
                        <Field label={l.kind === 'bearer' ? t('Token') : t('Password')} grow>
                          <TextSetting value={l.password} width="100%" password={!revealed} ariaLabel={l.kind === 'bearer' ? t('Token') : t('Password')} onCommit={(v) => update(i, { password: v })} />
                        </Field>
                      </Flex>
                      <FormControlLabel
                        control={<Checkbox size="small" checked={l.subdomains} onChange={(e) => update(i, { subdomains: e.target.checked })} />}
                        label={<Typography variant="body2">{t('Also use it for subdomains such as cdn.{site}', { site: l.host || 'example.com' })}</Typography>}
                      />
                    </Flex>
                  </Box>
                )}
              </Card>
            );
          })}
        </Flex>
      </Section>
    </>
  );
}
