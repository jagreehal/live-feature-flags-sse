import type { DetailedHTMLProps, HTMLAttributes } from 'react';

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'auto-visualizer': DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & {
        state?: string;
        caption?: string;
        walkthrough?: string | ReadonlyArray<{ event: string; note: string }>;
      };
    }
  }
}
