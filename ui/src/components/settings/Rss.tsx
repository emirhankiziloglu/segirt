// Owner: settings-torrent-media agent. Section: rss (switch, interval, feeds, download rules).
import { useState } from 'react';
import { Box, Button, Checkbox, FormControlLabel, IconButton, Switch, TextField, Tooltip, Typography } from '@mui/material';
import { FolderOpen, Plus, Trash2 } from 'lucide-react';
import type { RssFeed, RssRule } from '../../types';
import { t } from '../../lib/i18n';
import { patchSettings } from '../../lib/store';
import { Flex } from '../Flex';
import { NumberField, Row, Section, TextSetting, Toggle, pickFolder, useSettings } from './kit';

export function RssSettings() {
  const s = useSettings();
  const [newFeed, setNewFeed] = useState('');
  if (!s) return null;
  const feeds = s.rssFeeds;
  const rules = s.rssRules;

  const setFeeds = (next: RssFeed[]) => patchSettings({ rssFeeds: next });
  const setRules = (next: RssRule[]) => patchSettings({ rssRules: next });
  const editFeed = (i: number, patch: Partial<RssFeed>) => setFeeds(feeds.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const editRule = (i: number, patch: Partial<RssRule>) => setRules(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  function addFeed() {
    const url = newFeed.trim();
    if (!/^https?:\/\//i.test(url) || feeds.some((f) => f.url === url)) return;
    setFeeds([...feeds, { url, name: '', enabled: true }]);
    setNewFeed('');
  }
  function addRule() {
    setRules([...rules, { name: t('New rule'), enabled: true, mustContain: '', mustNotContain: '', useRegex: false, feeds: [], saveDir: '', startPaused: false }]);
  }
  function toggleRuleFeed(i: number, url: string) {
    const rule = rules[i];
    const all = feeds.map((f) => f.url);
    const current = rule.feeds.length ? rule.feeds : all;
    const next = current.includes(url) ? current.filter((f) => f !== url) : [...current, url];
    editRule(i, { feeds: next.length === all.length ? [] : next });
  }
  async function browseRule(i: number) {
    const picked = await pickFolder(rules[i].saveDir);
    if (picked) editRule(i, { saveDir: picked });
  }

  return (
    <>
      <Section title={t('RSS Feeds')}>
        <Toggle k="rssEnabled" label={t('Check RSS feeds automatically')} help={t('New items that match a rule are downloaded on their own.')} />
        <Row label={t('Check every (minutes)')} htmlFor="set-rssInterval">
          <NumberField k="rssInterval" min={5} max={1440} width={120} />
        </Row>
      </Section>

      <Section title={t('Feeds')}>
        {feeds.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            {t('No feeds yet.')}
          </Typography>
        )}
        {feeds.map((f, i) => (
          <Flex key={f.url} direction="row" spacing={3} alignItems="center" sx={(th) => ({ py: 2, '& + &': { borderTop: `1px solid ${th.vars.palette.line.main}` } })}>
            <Switch checked={f.enabled} onChange={(e) => editFeed(i, { enabled: e.target.checked })} slotProps={{ input: { 'aria-label': t('Enabled') } }} />
            <TextSetting value={f.name} placeholder={t('Name')} width={200} ariaLabel={t('Name')} onCommit={(v) => editFeed(i, { name: v })} />
            <Typography variant="body2" color="text.secondary" noWrap title={f.url} sx={{ flex: 1, minWidth: 0, fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12.5 }}>
              {f.url}
            </Typography>
            <Tooltip title={t('Remove')}>
              <IconButton aria-label={t('Remove')} onClick={() => setFeeds(feeds.filter((_, j) => j !== i))}>
                <Trash2 size={16} />
              </IconButton>
            </Tooltip>
          </Flex>
        ))}
        <Flex direction="row" spacing={2} sx={{ mt: 3 }}>
          <TextField
            size="small"
            fullWidth
            placeholder="https://…/rss"
            value={newFeed}
            onChange={(e) => setNewFeed(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addFeed()}
            slotProps={{ htmlInput: { 'aria-label': t('Add feed'), spellCheck: false } }}
          />
          <Button variant="outlined" startIcon={<Plus size={16} />} onClick={addFeed} sx={{ flexShrink: 0 }}>
            {t('Add feed')}
          </Button>
        </Flex>
      </Section>

      <Section title={t('Download rules')} description={t('Words must all appear in the title; “|” separates alternatives (e.g. “1080p linux|ubuntu”). Turn on regex for regular expressions.')}>
        {rules.map((r, i) => (
          <Box key={i} sx={(th) => ({ border: `1px solid ${th.vars.palette.line.main}`, borderRadius: 2, p: 4, mb: 3, display: 'flex', flexDirection: 'column', gap: 3 })}>
            <Flex direction="row" spacing={3} alignItems="center">
              <Switch checked={r.enabled} onChange={(e) => editRule(i, { enabled: e.target.checked })} slotProps={{ input: { 'aria-label': t('Enabled') } }} />
              <TextSetting value={r.name} width="100%" ariaLabel={t('Name')} onCommit={(v) => editRule(i, { name: v })} />
              <Tooltip title={t('Remove')}>
                <IconButton aria-label={t('Remove')} onClick={() => setRules(rules.filter((_, j) => j !== i))}>
                  <Trash2 size={16} />
                </IconButton>
              </Tooltip>
            </Flex>
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 3 }}>
              <Box>
                <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 1 }}>
                  {t('Must contain')}
                </Typography>
                <TextSetting value={r.mustContain} width="100%" ariaLabel={t('Must contain')} onCommit={(v) => editRule(i, { mustContain: v })} />
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 1 }}>
                  {t('Must not contain')}
                </Typography>
                <TextSetting value={r.mustNotContain} width="100%" ariaLabel={t('Must not contain')} onCommit={(v) => editRule(i, { mustNotContain: v })} />
              </Box>
            </Box>
            <Flex direction="row" spacing={4} useFlexGap sx={{ flexWrap: 'wrap' }}>
              <FormControlLabel control={<Checkbox checked={r.useRegex} onChange={(e) => editRule(i, { useRegex: e.target.checked })} />} label={t('Regular expressions')} />
              <FormControlLabel control={<Checkbox checked={r.startPaused} onChange={(e) => editRule(i, { startPaused: e.target.checked })} />} label={t('Add paused')} />
            </Flex>
            {feeds.length > 0 && (
              <Flex direction="row" spacing={3} alignItems="center" useFlexGap sx={{ flexWrap: 'wrap' }}>
                <Typography variant="body2" color="text.secondary">
                  {t('Feeds')}:
                </Typography>
                {feeds.map((f) => (
                  <FormControlLabel
                    key={f.url}
                    control={<Checkbox checked={r.feeds.length === 0 || r.feeds.includes(f.url)} onChange={() => toggleRuleFeed(i, f.url)} />}
                    label={f.name || f.url}
                  />
                ))}
              </Flex>
            )}
            <Flex direction="row" spacing={2} alignItems="center">
              <TextSetting value={r.saveDir} width="100%" placeholder={t('Save to (default folder when empty)')} ariaLabel={t('Save to (default folder when empty)')} onCommit={(v) => editRule(i, { saveDir: v })} />
              <Button variant="outlined" startIcon={<FolderOpen size={16} />} onClick={() => browseRule(i)} sx={{ flexShrink: 0 }}>
                {t('Browse')}
              </Button>
            </Flex>
          </Box>
        ))}
        <Button variant="outlined" startIcon={<Plus size={16} />} onClick={addRule}>
          {t('Add rule')}
        </Button>
      </Section>
    </>
  );
}
