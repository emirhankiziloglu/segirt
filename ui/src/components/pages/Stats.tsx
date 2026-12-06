import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Box, LinearProgress, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { api } from '../../lib/api';
import { locale, t } from '../../lib/i18n';
import { bytes, count as fmtCount } from '../../lib/format';
import { categoryInfo } from '../../lib/model';
import { useApp } from '../../lib/store';
import type { Download, HistoryItem } from '../../types';
import { shadow } from '../../theme';
import { Flex } from '../Flex';

const DAY = 24 * 3600 * 1000;
type Range = 7 | 30 | 90;

interface Done {
  id: string;
  url: string;
  size: number;
  at: number;
  kind: string;
}

function host(u: string): string {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u.startsWith('magnet:') ? 'magnet' : '—';
  }
}

function startOfToday(): number {
  return new Date(new Date().toDateString()).getTime();
}

function shortDate(ms: number): string {
  return new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short' }).format(new Date(ms));
}

function Card({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Box
      component="section"
      sx={(th) => ({
        borderRadius: '16px',
        bgcolor: th.vars.palette.background.paper,
        boxShadow: shadow.card,
        p: 5,
        minWidth: 0,
        ...th.applyStyles('dark', { boxShadow: 'none', outline: `1px solid ${th.vars.palette.line.main}` })
      })}
    >
      {(title || action) && (
        <Flex direction="row" alignItems="center" spacing={3} sx={{ mb: 4 }}>
          <Typography variant="subtitle1" component="h2" sx={{ flex: 1 }}>
            {title}
          </Typography>
          {action}
        </Flex>
      )}
      {children}
    </Box>
  );
}

function Summary({ label, bytesTotal, n }: { label: string; bytesTotal: number; n: number }) {
  return (
    <Card>
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="h5" component="p" className="tabular-nums" sx={{ mt: 1 }}>
        {bytes(bytesTotal)}
      </Typography>
      <Typography variant="body2" color="text.secondary" className="tabular-nums">
        {t('{count} downloads', { count: fmtCount(n) })}
      </Typography>
    </Card>
  );
}

/** Effective category key: a chosen one if it still exists, else a custom category matched by extension, else the built-in. */
function categoryKey(d: Download, custom: { name: string; extensions: string[] }[]): string {
  const chosen = d.categoryOverride;
  if (chosen && (chosen.startsWith('custom:') ? custom.some((c) => `custom:${c.name}` === chosen) : true)) return chosen;
  const dot = d.name.lastIndexOf('.');
  const ext = dot > 0 ? d.name.slice(dot + 1).toLowerCase() : '';
  if (ext) {
    const c = custom.find((x) => x.extensions.includes(ext));
    if (c) return `custom:${c.name}`;
  }
  return d.category;
}

const HUES = [175, 205, 35, 280, 340, 95, 15, 250];
const hue = (i: number) => `hsl(${HUES[i % HUES.length]} 55% 48%)`;

export function StatsPage() {
  const downloads = useApp((s) => s.downloads);
  const customCategories = useApp((s) => s.settings?.customCategories ?? []);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [range, setRange] = useState<Range>(30);

  useEffect(() => {
    api
      .downloadHistory()
      .then(setHistory)
      .catch(() => {});
  }, []);

  const done = useMemo(() => {
    const map = new Map<string, Done>();
    for (const h of history) map.set(h.id, { id: h.id, url: h.url, size: h.size ?? 0, at: h.at, kind: h.kind });
    for (const d of downloads) {
      if (d.status === 'completed' && d.completedAt) map.set(d.id, { id: d.id, url: d.url, size: d.total ?? d.downloaded, at: d.completedAt, kind: d.kind });
    }
    return [...map.values()];
  }, [history, downloads]);

  const sums = useMemo(() => {
    const sum = (from: number) => {
      const list = done.filter((d) => d.at >= from);
      return { n: list.length, bytes: list.reduce((a, d) => a + d.size, 0) };
    };
    const now = Date.now();
    return { today: sum(startOfToday()), week: sum(now - 7 * DAY), month: sum(now - 30 * DAY), all: sum(0) };
  }, [done]);

  const days = useMemo(() => {
    const start = startOfToday() - (range - 1) * DAY;
    const out = Array.from({ length: range }, (_, i) => ({ at: start + i * DAY, bytes: 0, n: 0 }));
    for (const d of done) {
      const i = Math.floor((d.at - start) / DAY);
      if (i >= 0 && i < range) {
        out[i].bytes += d.size;
        out[i].n += 1;
      }
    }
    return out;
  }, [done, range]);
  const maxDay = Math.max(1, ...days.map((d) => d.bytes));

  const sites = useMemo(() => {
    const m = new Map<string, { bytes: number; n: number }>();
    for (const d of done) {
      const h = host(d.url);
      const e = m.get(h) ?? { bytes: 0, n: 0 };
      e.bytes += d.size;
      e.n += 1;
      m.set(h, e);
    }
    return [...m.entries()].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 8);
  }, [done]);
  const maxSite = Math.max(1, ...sites.map(([, s]) => s.bytes));

  const kinds = useMemo(() => {
    const m: Record<string, number> = {};
    for (const d of done) m[d.kind] = (m[d.kind] ?? 0) + d.size;
    return m;
  }, [done]);

  const categories = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of downloads) {
      if (d.status !== 'completed') continue;
      const c = categoryKey(d, customCategories);
      m.set(c, (m.get(c) ?? 0) + (d.total ?? d.downloaded));
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [downloads, customCategories]);
  const catTotal = Math.max(1, categories.reduce((a, [, v]) => a + v, 0));
  const catLabel = (c: string) => (c.startsWith('custom:') ? c.slice(7) : t(categoryInfo(c as Download['category']).label));

  return (
    <>
      <Box sx={{ px: 6, pt: 5, pb: 4 }}>
        <Typography variant="h4" component="h1">
          {t('Statistics')}
        </Typography>
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 6, pb: 5 }}>
        <Flex spacing={4} sx={{ maxWidth: 1100 }}>
          <Box sx={{ display: 'grid', gap: 4, gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))' } }}>
            <Summary label={t('Today')} bytesTotal={sums.today.bytes} n={sums.today.n} />
            <Summary label={t('Last 7 days')} bytesTotal={sums.week.bytes} n={sums.week.n} />
            <Summary label={t('Last 30 days')} bytesTotal={sums.month.bytes} n={sums.month.n} />
            <Summary label={t('All time')} bytesTotal={sums.all.bytes} n={sums.all.n} />
          </Box>

          <Card
            title={t('Downloaded per day')}
            action={
              <ToggleButtonGroup size="small" exclusive value={range} onChange={(_, v: Range | null) => v && setRange(v)} aria-label={t('Downloaded per day')}>
                {([7, 30, 90] as Range[]).map((r) => (
                  <ToggleButton key={r} value={r}>
                    {t('{count} days', { count: r })}
                  </ToggleButton>
                ))}
              </ToggleButtonGroup>
            }
          >
            <Box sx={{ display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 2 }}>
              {/* y axis: data amount per day */}
              <Flex justifyContent="space-between" sx={{ height: 180, textAlign: 'right' }} aria-hidden>
                <Typography variant="caption" color="text.secondary" className="tabular-nums" sx={{ lineHeight: 1 }}>
                  {bytes(maxDay)}
                </Typography>
                <Typography variant="caption" color="text.secondary" className="tabular-nums" sx={{ lineHeight: 1 }}>
                  {bytes(maxDay / 2)}
                </Typography>
                <Typography variant="caption" color="text.secondary" className="tabular-nums" sx={{ lineHeight: 1 }}>
                  0
                </Typography>
              </Flex>
              <Box
                role="img"
                aria-label={t('Downloaded per day')}
                sx={(th) => ({
                  position: 'relative',
                  height: 180,
                  display: 'flex',
                  alignItems: 'flex-end',
                  gap: range > 30 ? '1px' : '3px',
                  borderBottom: `1px solid ${th.vars.palette.line.strong}`,
                  backgroundImage: `linear-gradient(${th.vars.palette.line.main} 1px, transparent 1px)`,
                  backgroundSize: '100% 50%',
                  backgroundPosition: 'top'
                })}
              >
                {days.map((d) => (
                  <Box key={d.at} title={`${shortDate(d.at)} · ${bytes(d.bytes)} · ${t('{count} downloads', { count: d.n })}`} sx={{ flex: 1, height: '100%', display: 'flex', alignItems: 'flex-end', minWidth: 0 }}>
                    <Box
                      sx={(th) => ({
                        width: '100%',
                        borderRadius: '3px 3px 0 0',
                        bgcolor: th.vars.palette.brand.main,
                        height: d.bytes ? `${Math.max(2, (d.bytes / maxDay) * 100)}%` : '2px',
                        opacity: d.bytes ? 1 : 0.25
                      })}
                    />
                  </Box>
                ))}
              </Box>
              <span />
              <Flex direction="row" justifyContent="space-between" sx={{ mt: 1.5 }}>
                <Typography variant="caption" color="text.secondary">
                  {shortDate(days[0]?.at ?? Date.now())}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {t('Today')}
                </Typography>
              </Flex>
            </Box>
          </Card>

          <Box sx={{ display: 'grid', gap: 4, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' } }}>
            <Card title={t('Most used sites')}>
              {sites.length ? (
                <Flex spacing={3}>
                  {sites.map(([h, s]) => (
                    <Box key={h}>
                      <Flex direction="row" justifyContent="space-between" spacing={2} sx={{ mb: 1 }}>
                        <Typography variant="body2" noWrap>
                          {h}
                        </Typography>
                        <Typography variant="body2" color="text.secondary" className="tabular-nums" noWrap sx={{ flexShrink: 0 }}>
                          {bytes(s.bytes)} · {fmtCount(s.n)}
                        </Typography>
                      </Flex>
                      <LinearProgress variant="determinate" color="brand" value={(s.bytes / maxSite) * 100} aria-label={h} />
                    </Box>
                  ))}
                </Flex>
              ) : (
                <Typography variant="body2" color="text.secondary">
                  {t('Nothing downloaded yet.')}
                </Typography>
              )}
            </Card>

            <Card title={t('Space by category')}>
              {categories.length ? (
                <>
                  <Box sx={{ height: 12, borderRadius: 999, overflow: 'hidden', display: 'flex', mb: 4 }} role="img" aria-label={t('Space by category')}>
                    {categories.map(([c, v], i) => (
                      <Box key={c} title={`${catLabel(c)} · ${bytes(v)}`} sx={{ width: `${(v / catTotal) * 100}%`, bgcolor: hue(i) }} />
                    ))}
                  </Box>
                  <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: 4, rowGap: 1.5 }}>
                    {categories.map(([c, v], i) => (
                      <Flex key={c} direction="row" alignItems="center" spacing={2} sx={{ minWidth: 0 }}>
                        <Box sx={{ width: 9, height: 9, borderRadius: '50%', flexShrink: 0, bgcolor: hue(i) }} />
                        <Typography variant="body2" noWrap sx={{ flex: 1 }}>
                          {catLabel(c)}
                        </Typography>
                        <Typography variant="body2" color="text.secondary" className="tabular-nums">
                          {bytes(v)}
                        </Typography>
                      </Flex>
                    ))}
                  </Box>
                </>
              ) : (
                <Typography variant="body2" color="text.secondary">
                  {t('Nothing downloaded yet.')}
                </Typography>
              )}
              <Flex direction="row" spacing={4} sx={{ mt: 4, flexWrap: 'wrap', rowGap: 1 }}>
                {[
                  [t('Direct links'), kinds.http],
                  [t('Media'), kinds.media],
                  [t('Torrents'), kinds.torrent]
                ].map(([label, v]) => (
                  <Typography key={label as string} variant="body2" color="text.secondary">
                    {label}:{' '}
                    <Box component="b" className="tabular-nums" sx={{ color: 'text.primary', fontWeight: 600 }}>
                      {bytes((v as number | undefined) ?? 0)}
                    </Box>
                  </Typography>
                ))}
              </Flex>
            </Card>
          </Box>
        </Flex>
      </Box>
    </>
  );
}
