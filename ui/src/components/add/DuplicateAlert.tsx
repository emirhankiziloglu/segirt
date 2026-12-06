import { Button, Typography } from '@mui/material';
import type { Duplicate } from '../../types';
import { t } from '../../lib/i18n';
import { Flex } from '../Flex';

export function duplicateTitle(d: Duplicate): string {
  if (d.previous) return t('Downloaded before');
  if (d.status === 'active' || d.status === 'queued' || d.status === 'paused') return t('This file is already downloading');
  if (d.status === 'completed') return t('This file was already downloaded');
  return t('This file is already in the list');
}

export function duplicateBody(d: Duplicate): string {
  if (d.previous) return t('You downloaded this before ({when}). Download it again?', { when: d.at ? new Date(d.at).toLocaleString() : '' });
  return t('Do you want to download it again?');
}

/** The three answers to "this is already in the list". `onShow` is left out where no list is visible. */
export function DuplicateActions({ d, onAgain, onSkip, onShow }: { d: Duplicate; onAgain: () => void; onSkip: () => void; onShow?: () => void }) {
  return (
    <Flex direction="row" spacing={1} sx={{ flexShrink: 0 }}>
      <Button size="small" color="inherit" onClick={onSkip}>
        {t('Cancel')}
      </Button>
      {onShow && !d.previous && (
        <Button size="small" color="inherit" onClick={onShow}>
          {t('Show existing')}
        </Button>
      )}
      <Button size="small" color="inherit" variant="outlined" onClick={onAgain}>
        {t('Download again')}
      </Button>
    </Flex>
  );
}

export function DuplicateText({ d }: { d: Duplicate }) {
  return (
    <>
      <Typography variant="subtitle2" sx={{ overflowWrap: 'anywhere' }}>
        {d.name}
      </Typography>
      <Typography variant="body2">{duplicateBody(d)}</Typography>
    </>
  );
}
