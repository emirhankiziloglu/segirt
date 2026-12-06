import { useEffect, useState, type ReactNode } from 'react';
import {
  Box,
  Button,
  Divider,
  Drawer,
  IconButton,
  LinearProgress,
  MenuItem,
  Select,
  TextField,
  Tooltip,
  Typography
} from '@mui/material';
import { ExternalLink, FolderOpen, Trash2, X } from 'lucide-react';
import type { Download } from '../types';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { bytes, dateTime, duration, percent, percentText, speed } from '../lib/format';
import { categoryInfo, priorityLabel, statusOf } from '../lib/model';
import { run } from '../lib/store';
import { Field, IconBox, StatusBadge } from './common';
import { primaryAction } from './DownloadTable';
import { Flex } from './Flex';

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Flex direction="row" spacing={4} sx={{ py: 1.75 }}>
      <Typography variant="body2" color="text.secondary" sx={{ width: 132, flexShrink: 0 }}>
        {label}
      </Typography>
      <Typography variant="body2" component="div" className="selectable tabular-nums" sx={{ minWidth: 0, flex: 1, overflowWrap: 'anywhere' }}>
        {children}
      </Typography>
    </Flex>
  );
}

/** Each segment of the preallocated file, so the user sees parallel ranges fill in. */
function Segments({ d }: { d: Download }) {
  if (!d.total || d.segments.length < 2) return null;
  return (
    <Box
      role="img"
      aria-label={t('{n} parts', { n: d.segments.length })}
      sx={(t) => ({ position: 'relative', height: 10, borderRadius: 999, overflow: 'hidden', bgcolor: t.vars.palette.background.muted })}
    >
      {d.segments.map((s, i) => (
        <Box
          key={i}
          sx={(t) => ({
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: `${(s.start / d.total!) * 100}%`,
            width: `${(Math.max(0, s.pos - s.start) / d.total!) * 100}%`,
            bgcolor: t.vars.palette.brand.main,
            borderRight: `1px solid ${t.vars.palette.background.paper}`
          })}
        />
      ))}
    </Box>
  );
}

export function DetailsDrawer({
  d,
  onClose,
  onRemove,
  onOpen
}: {
  d: Download | null;
  onClose: () => void;
  onRemove: (d: Download) => void;
  onOpen: (d: Download) => void;
}) {
  const [limit, setLimit] = useState('');
  const [hash, setHash] = useState('');
  useEffect(() => {
    setLimit(d && d.speedLimit > 0 ? String(d.speedLimit) : '');
    setHash(d?.sha256Expected ?? '');
  }, [d?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = !!d;
  const st = d ? statusOf(d) : null;
  const primary = d ? primaryAction(d) : null;
  const p = d ? percent(d.downloaded, d.total) : 0;

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      slotProps={{
        paper: {
          sx: { width: 460, maxWidth: '100vw', borderTopLeftRadius: 16, borderBottomLeftRadius: 16 },
          'aria-label': t('Download details')
        } as object
      }}
    >
      {d && st && (
        <Flex sx={{ height: '100%' }}>
          <Flex direction="row" spacing={3} alignItems="flex-start" sx={{ p: 6, pb: 4 }}>
            <IconBox icon={categoryInfo(d.category).icon} size={40} />
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography variant="h6" sx={{ overflowWrap: 'anywhere' }} className="selectable">
                {d.name}
              </Typography>
              <Box sx={{ mt: 1.5 }}>
                <StatusBadge tone={st.tone} label={st.label} />
              </Box>
            </Box>
            <IconButton aria-label={t('Close')} onClick={onClose} size="small">
              <X size={18} />
            </IconButton>
          </Flex>

          <Box sx={{ flex: 1, overflowY: 'auto', px: 6, pb: 4 }}>
            {d.status !== 'completed' && (
              <Flex spacing={2} sx={{ mb: 5 }}>
                <Flex direction="row" justifyContent="space-between">
                  <Typography variant="h5" className="tabular-nums">
                    {d.total ? percentText(p) : bytes(d.downloaded)}
                  </Typography>
                  <Flex alignItems="flex-end">
                    <Typography variant="subtitle2" className="tabular-nums">
                      {d.status === 'active' ? speed(d.speed) : '—'}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" className="tabular-nums">
                      {d.status === 'active' && d.eta != null ? t('{time} left', { time: duration(d.eta) }) : ' '}
                    </Typography>
                  </Flex>
                </Flex>
                <LinearProgress variant={d.total ? 'determinate' : 'indeterminate'} value={p} color={d.status === 'failed' ? 'error' : 'brand'} aria-label={t('Progress')} />
                <Segments d={d} />
              </Flex>
            )}

            {d.status === 'failed' && d.error && (
              <Box sx={(t) => ({ p: 3, mb: 4, borderRadius: '12px', bgcolor: t.vars.palette.status.danger.bg, color: t.vars.palette.status.danger.fg })}>
                <Typography variant="body2" className="selectable" sx={{ overflowWrap: 'anywhere' }}>
                  {d.error}
                </Typography>
              </Box>
            )}

            <Info label={t('Source')}>{d.url}</Info>
            <Info label={t('Folder')}>{d.dir}</Info>
            <Info label={t('Size')}>{d.total ? bytes(d.total) : t('Unknown')}</Info>
            <Info label={t('Downloaded')}>{bytes(d.downloaded)}</Info>
            <Info label={t('Resumable')}>{d.resumable ? t('Yes') : t('No (single stream)')}</Info>
            {d.status === 'active' && <Info label={t('Connections')}>{d.connections}</Info>}
            <Info label={t('Added')}>{dateTime(d.createdAt)}</Info>
            {d.completedAt && <Info label={t('Completed')}>{dateTime(d.completedAt)}</Info>}
            {d.sha256Actual && <Info label="SHA-256">{d.sha256Actual}</Info>}
            {d.hashState === 'mismatch' && (
              <Info label={t('Check')}>
                <Typography color="error" variant="body2">
                  {t('SHA-256 does not match the expected value')}
                </Typography>
              </Info>
            )}

            {d.status !== 'completed' && d.kind !== 'torrent' && (
              <>
                <Divider sx={{ my: 5 }} />
                <Typography variant="subtitle2" sx={{ mb: 3 }}>
                  {t('This download')}
                </Typography>
                <Flex spacing={4}>
                  <Flex direction="row" spacing={3}>
                    <Field label={t('Connection cap')}>
                      <Select value={d.threads} onChange={(e) => run(() => api.setThreads(d.id, Number(e.target.value)))}>
                        {[1, 2, 4, 8, 16, 32].map((n) => (
                          <MenuItem key={n} value={n}>
                            {n}
                          </MenuItem>
                        ))}
                      </Select>
                    </Field>
                    <Field label={t('Priority')}>
                      <Select value={d.priority ?? 0} onChange={(e) => run(() => api.setPriority([d.id], Number(e.target.value)))}>
                        {[1, 0, -1].map((n) => (
                          <MenuItem key={n} value={n}>
                            {priorityLabel(n)}
                          </MenuItem>
                        ))}
                      </Select>
                    </Field>
                  </Flex>
                  <Field label={t('Speed limit (KB/s)')} help={t('Empty means no limit for this download.')}>
                    <TextField
                      value={limit}
                      inputMode="numeric"
                      onChange={(e) => setLimit(e.target.value.replace(/[^0-9]/g, ''))}
                      onBlur={() => run(() => api.setSpeedLimit(d.id, Number(limit) || 0))}
                      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                    />
                  </Field>
                  <Field label={t('Expected SHA-256')} help={t('Segirt checks the file when it finishes.')}>
                    <TextField
                      value={hash}
                      onChange={(e) => setHash(e.target.value.trim())}
                      onBlur={() => hash !== (d.sha256Expected ?? '') && run(() => api.setExpectedHash(d.id, hash || null))}
                      slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12.5 } } }}
                    />
                  </Field>
                </Flex>
              </>
            )}
          </Box>

          <Flex direction="row" spacing={2} sx={(t) => ({ p: 4, px: 6, borderTop: `1px solid ${t.vars.palette.line.main}` })}>
            {primary ? (
              <Button variant="contained" startIcon={<primary.icon size={16} />} onClick={() => run(primary.run)}>
                {primary.label}
              </Button>
            ) : (
              <Button variant="contained" startIcon={<ExternalLink size={16} />} onClick={() => onOpen(d)}>
                {t('Open file')}
              </Button>
            )}
            <Button variant="outlined" startIcon={<FolderOpen size={16} />} onClick={() => run(() => api.showInFolder(d.id))}>
              {t('Show in folder')}
            </Button>
            <Box sx={{ flex: 1 }} />
            <Tooltip title={t('Remove…')}>
              <IconButton aria-label={t('Remove…')} onClick={() => onRemove(d)} sx={{ color: 'error.main' }}>
                <Trash2 size={18} />
              </IconButton>
            </Tooltip>
          </Flex>
        </Flex>
      )}
    </Drawer>
  );
}
