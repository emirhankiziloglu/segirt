import { Box } from '@mui/material';
import { speed } from '../../lib/format';
import { t } from '../../lib/i18n';

/** Small speed line chart for the details drawer: one or two series, scaled to the larger peak. */
export function MiniChart({ values, secondary, height = 120 }: { values: number[]; secondary?: number[]; height?: number }) {
  const W = 400;
  const n = Math.max(values.length, secondary?.length ?? 0, 2);
  const max = Math.max(1, ...values, ...(secondary ?? []));
  const x = (i: number, len: number) => ((i + (n - len)) / (n - 1)) * W;
  const y = (v: number) => height - 4 - (v / max) * (height - 12);
  const line = (vs: number[]) => vs.map((v, i) => `${i ? 'L' : 'M'}${x(i, vs.length).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const area = (vs: number[]) => (vs.length ? `${line(vs)} L${x(vs.length - 1, vs.length).toFixed(1)} ${height} L${x(0, vs.length).toFixed(1)} ${height} Z` : '');
  return (
    <Box
      sx={(th) => ({ position: 'relative', borderRadius: '12px', bgcolor: th.vars.palette.background.muted, overflow: 'hidden' })}
      role="img"
      aria-label={t('Speed')}
    >
      <Box component="svg" viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" sx={{ display: 'block', width: '100%', height }}>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1={0} x2={W} y1={height * f} y2={height * f} stroke="currentColor" strokeOpacity={0.08} />
        ))}
        {values.length > 1 && <Box component="path" d={area(values)} sx={(th) => ({ fill: th.vars.palette.brand.main, fillOpacity: 0.14 })} />}
        {values.length > 1 && <Box component="path" d={line(values)} fill="none" strokeWidth={1.6} vectorEffect="non-scaling-stroke" sx={(th) => ({ stroke: th.vars.palette.brand.main })} />}
        {secondary && secondary.length > 1 && (
          <Box component="path" d={line(secondary)} fill="none" strokeWidth={1.4} vectorEffect="non-scaling-stroke" sx={(th) => ({ stroke: th.vars.palette.info.main })} />
        )}
      </Box>
      <Box sx={(th) => ({ position: 'absolute', top: 6, left: 10, fontSize: 11, color: th.vars.palette.text.secondary })} className="tabular-nums">
        {speed(max)}
      </Box>
    </Box>
  );
}
