// Site grabber dialog: start URL, how deep to go, limits and file types; shows progress while it runs.
import { useState } from 'react';
import { Alert, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, LinearProgress, MenuItem, Select, TextField, Typography } from '@mui/material';
import { Globe } from 'lucide-react';
import { t } from '../../../lib/i18n';
import { count } from '../../../lib/format';
import { Field } from '../../common';
import { Flex } from '../../Flex';
import { NumberInput } from '../../settings/kit';
import { TYPE_LABELS } from './FiltersPanel';
import { crawlSite, stopCrawl, useCrawl } from './crawl';
import type { FileType } from './store';

const PICKABLE: FileType[] = ['archive', 'video', 'audio', 'document', 'image', 'program', 'other'];

export function SiteGrabberDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const crawl = useCrawl((s) => s);
  const [url, setUrl] = useState('');
  const [depth, setDepth] = useState(2);
  const [maxPages, setMaxPages] = useState(100);
  const [sameSite, setSameSite] = useState(true);
  const [samePath, setSamePath] = useState(false);
  const [types, setTypes] = useState<FileType[]>([]);
  const valid = /^https?:\/\/[^/\s]+/i.test(url.trim());
  const toggle = (k: FileType) => setTypes((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));

  return (
    <Dialog open={open} onClose={crawl.running ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="site-grabber-title">
      <DialogTitle id="site-grabber-title">
        <Flex direction="row" alignItems="center" spacing={2}>
          <Globe size={18} />
          <span>{t('Site grabber')}</span>
        </Flex>
      </DialogTitle>
      <DialogContent>
        <Flex spacing={4}>
          <Typography variant="body2" color="text.secondary">
            {t('Follows the links of a site from a start page and collects the files it finds into the link grabber. You choose what to download there.')}
          </Typography>
          <Field label={t('Start page')} htmlFor="site-url">
            <TextField id="site-url" value={url} disabled={crawl.running} placeholder="https://example.com/downloads/" onChange={(e) => setUrl(e.target.value)} autoFocus />
          </Field>
          <Flex direction="row" spacing={4}>
            <Field label={t('Depth')} help={t('Link levels below the start page.')} htmlFor="site-depth">
              <Select id="site-depth" value={depth} disabled={crawl.running} onChange={(e) => setDepth(Number(e.target.value))}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <MenuItem key={n} value={n}>
                    {n}
                  </MenuItem>
                ))}
              </Select>
            </Field>
            <Field label={t('Pages at most')} help={t('Stops after this many pages.')} htmlFor="site-max">
              <NumberInput id="site-max" value={maxPages} min={1} max={2000} width="100%" disabled={crawl.running} onCommit={setMaxPages} />
            </Field>
          </Flex>
          <Flex>
            <FormControlLabel control={<Checkbox checked={sameSite} disabled={crawl.running} onChange={(e) => setSameSite(e.target.checked)} />} label={t('Stay on this site')} />
            <FormControlLabel control={<Checkbox checked={samePath} disabled={crawl.running} onChange={(e) => setSamePath(e.target.checked)} />} label={t('Only pages under the start page’s folder')} />
          </Flex>
          <Field label={t('File types')} help={types.length ? undefined : t('None chosen: every file is collected.')}>
            <Flex direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
              {PICKABLE.map((k) => {
                const Icon = TYPE_LABELS[k].icon;
                return <Chip key={k} icon={<Icon size={14} />} label={t(TYPE_LABELS[k].label)} color={types.includes(k) ? 'primary' : 'default'} variant={types.includes(k) ? 'filled' : 'outlined'} disabled={crawl.running} onClick={() => toggle(k)} />;
              })}
            </Flex>
          </Field>
          {(crawl.running || crawl.done) && (
            <Flex spacing={1.5} aria-live="polite">
              {crawl.running && <LinearProgress variant={maxPages ? 'determinate' : 'indeterminate'} value={Math.min(100, (crawl.scanned / maxPages) * 100)} />}
              <Typography variant="body2" className="tabular-nums">
                {t('{pages} pages read · {files} files found', { pages: count(crawl.running ? crawl.scanned : crawl.done!.pages), files: count(crawl.running ? crawl.found : crawl.done!.files) })}
                {(crawl.running ? crawl.failed : crawl.done!.failed) > 0 && ' · ' + t('{n} pages could not be read', { n: count(crawl.running ? crawl.failed : crawl.done!.failed) })}
              </Typography>
              {crawl.running && crawl.current && (
                <Typography variant="caption" color="text.secondary" noWrap title={crawl.current}>
                  {crawl.current}
                </Typography>
              )}
              {!crawl.running && crawl.done && (
                <Alert severity={crawl.done.files ? 'success' : 'info'}>
                  {crawl.done.files ? t('The files are in the link grabber under “{site}”.', { site: (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } })() }) : t('No matching files were found.')}
                </Alert>
              )}
            </Flex>
          )}
        </Flex>
      </DialogContent>
      <DialogActions>
        {crawl.running ? (
          <Button color="error" onClick={stopCrawl}>
            {t('Stop')}
          </Button>
        ) : (
          <>
            <Button onClick={onClose}>{crawl.done ? t('Close') : t('Cancel')}</Button>
            <Button variant="contained" disabled={!valid} onClick={() => void crawlSite({ url, depth, maxPages, sameSite, samePath, types })}>
              {t('Start scanning')}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
