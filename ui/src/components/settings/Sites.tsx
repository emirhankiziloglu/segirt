// Owner: settings-network agent. Section: siterules (how LinkGrabber finds links on a site).
import { useState } from 'react';
import { Box, Button, Card, Checkbox, FormControlLabel, IconButton, Switch, Tooltip, Typography } from '@mui/material';
import { ChevronDown, ChevronUp, ClipboardCopy, ClipboardPaste, Play, Plus, Trash2, X } from 'lucide-react';
import type { SiteRule } from '../../types';
import { api, errorText } from '../../lib/api';
import { t } from '../../lib/i18n';
import { patchSettings, toast } from '../../lib/store';
import { Flex } from '../Flex';
import { Section, TextSetting, useSettings } from './kit';

const blankRule = (): SiteRule => ({ enabled: true, name: '', host: '', pattern: '', onlyRule: true, follow: false, onAdd: false });

interface RuleTest {
  index: number;
  url: string;
  busy: boolean;
  result: string[] | null;
  error: string | null;
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Flex direction="row" alignItems="center" spacing={3}>
      <Typography variant="body2" color="text.secondary" sx={{ width: 110, flexShrink: 0 }}>
        {label}
      </Typography>
      <Box sx={{ flex: 1, minWidth: 0 }}>{children}</Box>
    </Flex>
  );
}

export function SiteRulesSettings() {
  const s = useSettings();
  const [test, setTest] = useState<RuleTest | null>(null);
  if (!s) return null;
  const list = s.siteRules ?? [];
  const save = (next: SiteRule[]) => patchSettings({ siteRules: next });
  const update = (i: number, patch: Partial<SiteRule>) => save(list.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...list];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    save(next);
    setTest(null);
  };

  async function runTest(i: number) {
    if (!test) return;
    setTest({ ...test, busy: true, result: null, error: null });
    try {
      const scan = await api.siteRuleTest(list[i], test.url);
      setTest({ ...test, busy: false, result: scan.isFile ? [test.url] : scan.links.map((l) => l.url), error: null });
    } catch (e) {
      setTest({ ...test, busy: false, result: null, error: errorText(e) });
    }
  }

  async function copyRules() {
    await navigator.clipboard.writeText(JSON.stringify({ segirtSiteRules: 1, rules: list }, null, 2)).catch(() => {});
    toast('success', t('Copied to the clipboard'));
  }

  async function pasteRules() {
    try {
      const data = JSON.parse(await navigator.clipboard.readText());
      const raw: unknown[] = Array.isArray(data) ? data : Array.isArray(data?.rules) ? data.rules : [data];
      const rules = raw
        .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && typeof (r as Record<string, unknown>).host === 'string' && typeof (r as Record<string, unknown>).pattern === 'string')
        .map((r) => ({ ...blankRule(), name: String(r.name ?? ''), host: String(r.host), pattern: String(r.pattern), onlyRule: r.onlyRule !== false, follow: r.follow === true, onAdd: r.onAdd === true }));
      if (!rules.length) throw new Error('none');
      save([...list, ...rules]);
      toast('success', t('{count} rules added', { count: rules.length }));
    } catch {
      toast('error', t('The clipboard has no site rules. Copy rules shared as JSON first.'));
    }
  }

  return (
    <Section
      title={t('Site rules')}
      description={t(
        'Teach Segirt how to find the download links on a website. A rule matches a site and picks links from its pages with a pattern (a regular expression; the first group in brackets is the link). LinkGrabber uses the rule when it scans a page of that site, and the rule can also turn a page link you add into its real download link. Rules only read pages; they cannot run code.'
      )}
      action={
        <Flex direction="row" spacing={2}>
          <Button variant="outlined" startIcon={<ClipboardCopy size={16} />} disabled={!list.length} onClick={copyRules}>
            {t('Copy rules')}
          </Button>
          <Button variant="outlined" startIcon={<ClipboardPaste size={16} />} onClick={pasteRules}>
            {t('Paste rules')}
          </Button>
        </Flex>
      }
    >
      {list.length === 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          {t('No site rules yet. Most sites work without one; add a rule for a site whose files LinkGrabber does not find.')}
        </Typography>
      )}
      <Flex spacing={3} sx={{ mb: 3 }}>
        {list.map((r, i) => (
          <Card key={i} variant="outlined" sx={{ p: 4, boxShadow: 'none', opacity: r.enabled ? 1 : 0.6 }}>
            <Flex spacing={3}>
              <Flex direction="row" alignItems="center" spacing={2}>
                <Switch checked={r.enabled} onChange={(e) => update(i, { enabled: e.target.checked })} slotProps={{ input: { 'aria-label': t('Use this rule') } }} />
                <TextSetting value={r.name} width="100%" placeholder={t('Rule name, for example My file host')} ariaLabel={t('Rule name, for example My file host')} onCommit={(v) => update(i, { name: v })} />
                <IconButton size="small" aria-label={t('Move up')} disabled={i === 0} onClick={() => move(i, -1)}>
                  <ChevronUp size={16} />
                </IconButton>
                <IconButton size="small" aria-label={t('Move down')} disabled={i === list.length - 1} onClick={() => move(i, 1)}>
                  <ChevronDown size={16} />
                </IconButton>
                <IconButton
                  size="small"
                  aria-label={t('Remove')}
                  onClick={() => {
                    save(list.filter((_, j) => j !== i));
                    setTest(null);
                  }}
                >
                  <Trash2 size={16} />
                </IconButton>
              </Flex>
              <Labeled label={t('Site')}>
                <TextSetting value={r.host} width="100%" mono placeholder="files.example.com" ariaLabel={t('Site')} onCommit={(v) => update(i, { host: v.trim() })} />
              </Labeled>
              <Labeled label={t('Link pattern')}>
                <TextSetting value={r.pattern} width="100%" mono placeholder={'href="(https://cdn\\.example\\.com/[^"]+)"'} ariaLabel={t('Link pattern')} onCommit={(v) => update(i, { pattern: v })} />
              </Labeled>
              <Flex direction="row" sx={{ flexWrap: 'wrap', columnGap: 4, pl: '122px' }}>
                <Tooltip title={t('Off: the links the rule finds are added to everything LinkGrabber finds on the page.')}>
                  <FormControlLabel control={<Checkbox size="small" checked={r.onlyRule} onChange={(e) => update(i, { onlyRule: e.target.checked })} />} label={<Typography variant="body2">{t('Only the links the rule finds')}</Typography>} />
                </Tooltip>
                <Tooltip title={t('Opens each link the rule finds (up to 20) and uses the pattern again there. For sites with a download page in between.')}>
                  <FormControlLabel control={<Checkbox size="small" checked={r.follow} onChange={(e) => update(i, { follow: e.target.checked })} />} label={<Typography variant="body2">{t('Follow the found links one step')}</Typography>} />
                </Tooltip>
                <Tooltip title={t('When you add a page link of this site as a download, the first link the rule finds is downloaded instead.')}>
                  <FormControlLabel control={<Checkbox size="small" checked={r.onAdd} onChange={(e) => update(i, { onAdd: e.target.checked })} />} label={<Typography variant="body2">{t('Use when adding a download')}</Typography>} />
                </Tooltip>
              </Flex>
              <Box sx={{ pl: '122px' }}>
                {test?.index === i ? (
                  <>
                    <Flex direction="row" alignItems="center" spacing={2}>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <TextSetting
                          value={test.url}
                          width="100%"
                          placeholder={t('A page address of this site to test the rule on')}
                          ariaLabel={t('A page address of this site to test the rule on')}
                          onCommit={(v) => setTest({ ...test, url: v })}
                        />
                      </Box>
                      <Button variant="outlined" startIcon={<Play size={16} />} disabled={!test.url.trim() || test.busy || !r.pattern.trim()} onClick={() => runTest(i)}>
                        {t('Test')}
                      </Button>
                      <IconButton size="small" aria-label={t('Close')} onClick={() => setTest(null)}>
                        <X size={16} />
                      </IconButton>
                    </Flex>
                    {test.error && (
                      <Typography variant="body2" sx={{ color: 'error.main', mt: 1.5 }}>
                        {test.error}
                      </Typography>
                    )}
                    {test.result && (
                      <Box sx={(th) => ({ mt: 1.5, border: `1px solid ${th.vars.palette.line.main}`, borderRadius: '8px', maxHeight: 180, overflowY: 'auto' })}>
                        <Typography variant="caption" color="text.secondary" component="div" sx={(th) => ({ px: 2, py: 1, borderBottom: `1px solid ${th.vars.palette.line.main}` })}>
                          {t('{count} links found', { count: test.result.length })}
                        </Typography>
                        {test.result.slice(0, 200).map((u) => (
                          <Typography key={u} variant="caption" component="div" noWrap title={u} sx={{ px: 2, py: 0.5, fontFamily: 'ui-monospace, Consolas, monospace' }}>
                            {u}
                          </Typography>
                        ))}
                      </Box>
                    )}
                  </>
                ) : (
                  <Button variant="text" size="small" onClick={() => setTest({ index: i, url: r.host ? `https://${r.host}/` : '', busy: false, result: null, error: null })}>
                    {t('Test the rule on a page…')}
                  </Button>
                )}
              </Box>
            </Flex>
          </Card>
        ))}
      </Flex>
      <Button variant="contained" startIcon={<Plus size={16} />} onClick={() => save([...list, blankRule()])}>
        {t('Add a rule')}
      </Button>
    </Section>
  );
}
