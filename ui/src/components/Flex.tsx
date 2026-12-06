import { forwardRef, type CSSProperties, type ElementType } from 'react';
import { Stack, type StackProps } from '@mui/material';

/** Stack with alignment props (MUI v9 removed system props from Stack). */
export type FlexProps = StackProps & {
  alignItems?: CSSProperties['alignItems'];
  justifyContent?: CSSProperties['justifyContent'];
  component?: ElementType;
  htmlFor?: string;
};

export const Flex = forwardRef<HTMLDivElement, FlexProps>(function Flex({ alignItems, justifyContent, sx, ...rest }, ref) {
  return <Stack ref={ref} sx={[{ alignItems, justifyContent }, ...(Array.isArray(sx) ? sx : [sx])]} {...(rest as StackProps)} />;
});
